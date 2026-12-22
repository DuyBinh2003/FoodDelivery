import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import { Inject, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { PaymentIntent } from '@/modules/ledger/entities/payment-intent.entity.js';
import type { ReconciliationCharge } from '@/common/checkout/reconciliation-contract.js';

export interface ProviderEvidence {
  status: 'UNPAID' | 'UNKNOWN';
  charges: ReconciliationCharge[];
  retry_after_seconds?: number;
}

function date(value: Date) {
  return new Date(value.getTime() + 7 * 3600000).toISOString().slice(0, 19).replace(/\D/g, '');
}

@Injectable()
export class CheckoutProviderQueryService {
  private readonly running = new Map<string, Promise<ProviderEvidence>>();
  private readonly cooldown = new Map<string, number>();
  private readonly logger = new Logger(CheckoutProviderQueryService.name);
  constructor(@Inject(ConfigService) private readonly config: ConfigService) {}

  async query(intent: PaymentIntent): Promise<ProviderEvidence> {
    const key = intent.payment_method + ':' + intent.id;
    const pending = this.running.get(key);
    if (pending) return pending;
    const remaining = (this.cooldown.get(intent.payment_method) ?? 0) - Date.now();
    if (remaining > 0) return { status: 'UNKNOWN', charges: [], retry_after_seconds: Math.ceil(remaining / 1000) };
    const work = this.perform(intent);
    this.running.set(key, work);
    try { return await work; } finally { this.running.delete(key); }
  }

  private async perform(intent: PaymentIntent): Promise<ProviderEvidence> {
    try {
      return intent.payment_method === 'MOMO' ? await this.momo(intent) : await this.vnpay(intent);
    } catch (error: unknown) {
      this.logger.warn('Checkout provider query unavailable for ' + intent.id, { cause: error });
      const remaining = (this.cooldown.get(intent.payment_method) ?? 0) - Date.now();
      return { status: 'UNKNOWN', charges: [], ...(remaining > 0 ? { retry_after_seconds: Math.ceil(remaining / 1000) } : {}) };
    }
  }

  private setting(key: string) {
    const value = this.config.get<string>(key)?.trim();
    if (!value) throw new Error('Missing provider query setting ' + key);
    return value;
  }

  private async post(endpoint: string, body: Record<string, string>): Promise<Record<string, unknown>> {
    const url = new URL(endpoint);
    if (url.protocol !== 'https:' || url.username || url.password || url.hash) throw new Error('Invalid provider endpoint');
    const response = await fetch(url, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
      signal: AbortSignal.timeout(30000), redirect: 'error',
    });
    const retry = response.headers.get('Retry-After');
    const seconds = retry && /^\d+$/.test(retry) ? Number(retry)
      : retry ? Math.ceil((Date.parse(retry) - Date.now()) / 1000) : 0;
    if (Number.isFinite(seconds) && seconds > 0) {
      const method = url.hostname.includes('momo') ? 'MOMO' : 'VNPAY';
      this.cooldown.set(method, Date.now() + seconds * 1000);
    }
    if (!response.ok) throw new Error('Provider query HTTP ' + response.status);
    const data: unknown = await response.json();
    if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('Invalid provider query response');
    return data as Record<string, unknown>;
  }

  private async momo(intent: PaymentIntent): Promise<ProviderEvidence> {
    const partnerCode = this.setting('MOMO_PARTNER_CODE');
    const accessKey = this.setting('MOMO_ACCESS_KEY');
    const secret = this.setting('MOMO_SECRET_KEY');
    const endpoint = this.setting('CHECKOUT_MOMO_QUERY_URL');
    const orderId = intent.gateway_reference;
    if (!orderId) return { status: 'UNKNOWN', charges: [] };
    const requestId = randomUUID();
    const signature = createHmac('sha256', secret).update(
      'accessKey=' + accessKey + '&orderId=' + orderId + '&partnerCode=' + partnerCode + '&requestId=' + requestId,
    ).digest('hex');
    const data = await this.post(endpoint, { partnerCode, orderId, requestId, signature, lang: 'vi' });
    if (data.partnerCode !== partnerCode || data.orderId !== orderId || data.requestId !== requestId) {
      throw new Error('MoMo query identity mismatch');
    }
    // Query responseTime describes the response, not the customer's payment time.
    // Successful queries require callback or portal evidence before timely dispatch.
    const failed = [1001, 1002, 1003, 1004, 1005, 1006, 1007, 1017, 1026, 4001, 4002, 4100];
    return { status: failed.includes(Number(data.resultCode)) ? 'UNPAID' : 'UNKNOWN', charges: [] };
  }

  private async vnpay(intent: PaymentIntent): Promise<ProviderEvidence> {
    const merchant = this.setting('VNPAY_TMN_CODE');
    const secret = this.setting('VNPAY_HASH_SECRET');
    const body: Record<string, string> = {
      vnp_RequestId: randomUUID().replaceAll('-', ''), vnp_Version: '2.1.0', vnp_Command: 'querydr',
      vnp_TmnCode: merchant, vnp_TxnRef: intent.gateway_reference ?? '',
      vnp_TransactionDate: date(intent.created_at), vnp_CreateDate: date(new Date()),
      vnp_IpAddr: this.setting('CHECKOUT_QUERY_IP'), vnp_OrderInfo: 'Checkout reconciliation',
    };
    body.vnp_SecureHash = createHmac('sha512', secret).update(Object.values(body).join('|')).digest('hex');
    const data = await this.post(this.setting('CHECKOUT_VNPAY_QUERY_URL'), body);
    const fields = ['ResponseId', 'Command', 'ResponseCode', 'Message', 'TmnCode', 'TxnRef', 'Amount',
      'BankCode', 'PayDate', 'TransactionNo', 'TransactionType', 'TransactionStatus', 'OrderInfo', 'PromotionCode', 'PromotionAmount'];
    const raw = fields.map(key => data['vnp_' + key] ?? '').join('|');
    const hash = createHmac('sha512', secret).update(raw).digest('hex');
    const supplied = data.vnp_SecureHash;
    if (typeof supplied !== 'string' || !/^[a-fA-F0-9]{128}$/.test(supplied) ||
        !timingSafeEqual(Buffer.from(supplied.toLowerCase()), Buffer.from(hash)) ||
        data.vnp_TmnCode !== merchant || data.vnp_TxnRef !== intent.gateway_reference ||
        data.vnp_Command !== 'querydr' || data.vnp_ResponseCode !== '00') {
      throw new Error('VNPay query verification failed');
    }
    const status = data.vnp_TransactionStatus;
    if (status === '02') return { status: 'UNPAID', charges: [] };
    const payDate = String(data.vnp_PayDate);
    const formatted = /^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})$/.exec(payDate);
    const amount = Number(data.vnp_Amount) / 100;
    const transaction = String(data.vnp_TransactionNo);
    if (status !== '00' || !formatted || !Number.isSafeInteger(amount) || amount < 0 || !/^[1-9]\d*$/.test(transaction)) {
      return { status: 'UNKNOWN', charges: [] };
    }
    const [, y, m, d, h, min, sec] = formatted;
    const paid = new Date(y + '-' + m + '-' + d + 'T' + h + ':' + min + ':' + sec + '+07:00');
    if (!Number.isFinite(paid.getTime()) || paid > new Date() ||
        paid.getTime() < Math.floor(intent.created_at.getTime() / 1000) * 1000 ||
        date(paid) !== payDate) return { status: 'UNKNOWN', charges: [] };
    return { status: 'UNKNOWN', charges: [{ transaction_id: transaction, amount, paid_at: paid.toISOString() }] };
  }
}
