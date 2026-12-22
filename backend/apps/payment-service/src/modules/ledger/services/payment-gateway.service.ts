import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as crypto from 'node:crypto';
import { OnlinePaymentGateway, type CreateGatewayPaymentUrlDto } from '@/modules/ledger/dto/create-gateway-payment-url.dto.js';
import type { MoMoWebhookDto } from '@/modules/ledger/dto/momo-webhook.dto.js';

export interface PaymentUrlResult {
  paymentUrl: string;
  qrPayload: string;
  transactionRef: string;
  gateway: OnlinePaymentGateway;
  amount: number;
}

export interface CheckoutGatewaySession {
  gateway: OnlinePaymentGateway;
  amount: number;
  transactionRef: string;
  startedAt: Date;
  expiresAt: Date;
}

interface CheckoutVnPayConfig {
  session: CheckoutGatewaySession;
  merchantCode: string;
  hashSecret: string;
  endpoint: string;
  returnUrl: string;
}

export const checkoutGatewayOrderInfo = (transactionRef: string): string => 'Checkout' + transactionRef;

export function isCheckoutGatewayAmountSupported(gateway: OnlinePaymentGateway, amount: number): boolean {
  return gateway === OnlinePaymentGateway.VNPAY
    ? amount >= 5000 && amount <= 9_999_999_999
    : amount >= 1000 && amount <= 50_000_000;
}

@Injectable()
export class PaymentGatewayService {
  private readonly logger = new Logger(PaymentGatewayService.name);

  // VNPay Sandbox Config
  private readonly vnpTmnCode: string;
  private readonly vnpHashSecret: string;
  private readonly vnpUrl: string;

  // MoMo Sandbox Config
  private readonly momoPartnerCode: string;
  private readonly momoAccessKey: string;
  private readonly momoSecretKey: string;
  private readonly momoEndpoint: string;

  constructor(private readonly configService: ConfigService) {
    const isProduction = process.env.NODE_ENV === 'production';
    this.vnpTmnCode = this.configService.get<string>('VNPAY_TMN_CODE') || (!isProduction ? 'FOODDELIVNP' : '');
    this.vnpHashSecret = this.configService.get<string>('VNPAY_HASH_SECRET') || (!isProduction ? 'SECRETKEY_VNPAY_SANDBOX_HASH512_DEMO_2026' : '');
    this.vnpUrl = this.configService.get<string>('VNPAY_URL') || 'https://sandbox.vnpayment.vn/paymentv2/vpcpay.html';

    this.momoPartnerCode = this.configService.get<string>('MOMO_PARTNER_CODE') || (!isProduction ? 'MOMO_FOOD_DELIVERY' : '');
    this.momoAccessKey = this.configService.get<string>('MOMO_ACCESS_KEY') || (!isProduction ? 'ACCESS_KEY_MOMO_2026' : '');
    this.momoSecretKey = this.configService.get<string>('MOMO_SECRET_KEY') || (!isProduction ? 'SECRET_KEY_MOMO_DEMO_SHA256_2026' : '');
    this.momoEndpoint = this.configService.get<string>('MOMO_ENDPOINT') || 'https://test-payment.momo.vn/v2/gateway/pay';

    if (isProduction && (!this.vnpHashSecret || !this.momoSecretKey)) {
      throw new Error('[PaymentGatewayService] Thiếu biến môi trường bí mật thanh toán (VNPAY_HASH_SECRET hoặc MOMO_SECRET_KEY) trong môi trường production!');
    }
  }

  createPaymentUrl(dto: CreateGatewayPaymentUrlDto): PaymentUrlResult {
    const transactionRef = `TXN_${Date.now()}_${Math.floor(1000 + Math.random() * 9000)}`;

    if (dto.paymentMethod === OnlinePaymentGateway.VNPAY) {
      return this.generateVnPayUrl(dto, transactionRef);
    } else {
      return this.generateMoMoUrl(dto, transactionRef);
    }
  }

  async createCheckoutPaymentUrl(session: CheckoutGatewaySession): Promise<PaymentUrlResult> {
    const returnUrl = this.requireCheckoutUrl('CHECKOUT_PAYMENT_RETURN_URL');
    const orderInfo = checkoutGatewayOrderInfo(session.transactionRef);
    if (session.gateway === OnlinePaymentGateway.VNPAY) {
      const endpoint = this.requireCheckoutUrl('VNPAY_URL');
      if (new URL(endpoint).search) throw new Error('Checkout VNPAY_URL must not contain a query');
      return this.generateVnPayUrl({ paymentMethod: session.gateway, amount: session.amount, orderInfo }, session.transactionRef, {
        session, endpoint, returnUrl,
        merchantCode: this.requireCheckoutConfig('VNPAY_TMN_CODE'),
        hashSecret: this.requireCheckoutConfig('VNPAY_HASH_SECRET'),
      });
    }

    const partnerCode = this.requireCheckoutConfig('MOMO_PARTNER_CODE');
    const accessKey = this.requireCheckoutConfig('MOMO_ACCESS_KEY');
    const secretKey = this.requireCheckoutConfig('MOMO_SECRET_KEY');
    const endpoint = this.requireCheckoutUrl('MOMO_ENDPOINT');
    const ipnUrl = this.requireCheckoutUrl('CHECKOUT_MOMO_IPN_URL');
    const { amount, transactionRef: orderId } = session;
    // A replay sends the same orderId and requestId to MoMo's idempotent create request.
    const requestId = orderId;
    const requestType = 'captureWallet';
    const extraData = '';
    const rawSignature = 'accessKey=' + accessKey + '&amount=' + amount + '&extraData=' + extraData + '&ipnUrl=' + ipnUrl
      + '&orderId=' + orderId + '&orderInfo=' + orderInfo + '&partnerCode=' + partnerCode + '&redirectUrl=' + returnUrl
      + '&requestId=' + requestId + '&requestType=' + requestType;
    const signature = crypto.createHmac('sha256', secretKey).update(rawSignature).digest('hex');
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: AbortSignal.timeout(30000),
      redirect: 'error',
      body: JSON.stringify({
        partnerCode, requestId, amount, orderId, orderInfo, redirectUrl: returnUrl, ipnUrl, extraData,
        requestType, signature, autoCapture: true, lang: 'vi',
      }),
    });
    if (!response.ok) throw new Error('MoMo checkout URL request returned HTTP ' + response.status);
    const payload: unknown = await response.json();
    if (typeof payload !== 'object' || payload === null) throw new Error('MoMo returned an invalid create response');
    const result = payload as Record<string, unknown>;
    if (result.resultCode !== 0 || result.orderId !== orderId || result.requestId !== requestId ||
        result.partnerCode !== partnerCode || result.amount !== amount || typeof result.payUrl !== 'string' ||
        new URL(result.payUrl).protocol !== 'https:') {
      throw new Error('MoMo did not confirm creation of the checkout URL');
    }

    return {
      paymentUrl: result.payUrl,
      qrPayload: result.payUrl,
      transactionRef: orderId,
      gateway: session.gateway,
      amount,
    };
  }

  private readCheckoutConfig(name: string): string | undefined {
    const value = this.configService.get<unknown>(name);
    return typeof value === 'string' && value.trim() ? value.trim() : undefined;
  }

  private requireCheckoutConfig(name: string): string {
    const value = this.readCheckoutConfig(name);
    if (!value) throw new Error('Missing checkout configuration ' + name);
    return value;
  }

  private requireCheckoutUrl(name: string): string {
    const value = this.requireCheckoutConfig(name);
    if (!/^https:\/\//i.test(value) || !URL.canParse(value)) {
      throw new Error('Checkout configuration ' + name + ' must be an absolute HTTPS URL');
    }
    const url = new URL(value);
    if (url.username || url.password || url.hash) {
      throw new Error('Checkout configuration ' + name + ' must not include credentials or a fragment');
    }
    return url.href;
  }

  verifyCheckoutVnPaySignature(payload: Record<string, string>): boolean {
    const merchant = this.readCheckoutConfig('VNPAY_TMN_CODE');
    const hashSecret = this.readCheckoutConfig('VNPAY_HASH_SECRET');
    return Boolean(merchant && hashSecret && payload.vnp_TmnCode === merchant &&
      this.verifyVnPaySignature(payload, hashSecret));
  }

  verifyCheckoutMoMoSignature(payload: MoMoWebhookDto): boolean {
    const merchant = this.readCheckoutConfig('MOMO_PARTNER_CODE');
    const accessKey = this.readCheckoutConfig('MOMO_ACCESS_KEY');
    const secretKey = this.readCheckoutConfig('MOMO_SECRET_KEY');
    return Boolean(merchant && accessKey && secretKey && payload.partnerCode === merchant &&
      this.verifyMoMoSignature(payload, { accessKey, secretKey }));
  }
  private generateVnPayUrl(
    dto: CreateGatewayPaymentUrlDto,
    txnRef: string,
    checkout?: CheckoutVnPayConfig,
  ): PaymentUrlResult {
    const createDate = checkout ? this.formatCheckoutVnPayDate(checkout.session.startedAt) : this.formatDateToYMDHMS(new Date());
    const vnpAmount = dto.amount * 100; // VNPay quy định nhân 100

    const returnUrl = checkout ? checkout.returnUrl : this.legacyVnPayReturnUrl(dto.returnUrl);
    const orderInfo = dto.orderInfo || (dto.walletAccountId ? `Thanh toán nạp tiền ví ${dto.walletAccountId}` : `Thanh toán đơn hàng ${dto.orderId || txnRef}`);

    const vnpParams: Record<string, string> = {
      vnp_Version: '2.1.0',
      vnp_Command: 'pay',
      vnp_TmnCode: checkout ? checkout.merchantCode : this.vnpTmnCode,
      vnp_Locale: 'vn',
      vnp_CurrCode: 'VND',
      vnp_TxnRef: txnRef,
      vnp_OrderInfo: orderInfo,
      vnp_OrderType: 'other',
      vnp_Amount: vnpAmount.toString(),
      vnp_ReturnUrl: returnUrl,
      vnp_IpAddr: '127.0.0.1',
      vnp_CreateDate: createDate,
      ...(checkout && { vnp_ExpireDate: this.formatCheckoutVnPayDate(checkout.session.expiresAt) }),
    };

    // Sắp xếp các tham số theo bảng chữ cái A-Z
    const sortedKeys = Object.keys(vnpParams).sort();
    const signData = sortedKeys
      .map((k) => `${encodeURIComponent(k)}=${encodeURIComponent(vnpParams[k])}`)
      .join('&');

    const hmac = crypto.createHmac('sha512', checkout ? checkout.hashSecret : this.vnpHashSecret);
    const signed = hmac.update(Buffer.from(signData, 'utf-8')).digest('hex');

    const endpoint = checkout ? checkout.endpoint : this.vnpUrl;
    const paymentUrl = endpoint + '?' + signData + '&vnp_SecureHash=' + signed;

    return {
      paymentUrl,
      qrPayload: `vnpay://qr?data=${encodeURIComponent(paymentUrl)}`,
      transactionRef: txnRef,
      gateway: OnlinePaymentGateway.VNPAY,
      amount: dto.amount,
    };
  }

  private legacyVnPayReturnUrl(returnUrl?: string): string {
    const gatewayBaseUrl = (process.env.PUBLIC_GATEWAY_URL || 'http://localhost:8080/api').replace(/\/$/, '');
    return returnUrl || gatewayBaseUrl + '/payment/webhooks/vnpay-return';
  }

  private generateMoMoUrl(dto: CreateGatewayPaymentUrlDto, txnRef: string): PaymentUrlResult {
    const requestId = `REQ_${Date.now()}`;
    const orderInfo = dto.orderInfo || (dto.walletAccountId ? `Thanh toán nạp ví ${dto.walletAccountId}` : `Thanh toán đơn hàng ${dto.orderId || txnRef}`);
    const gatewayBaseUrl = (process.env.PUBLIC_GATEWAY_URL || 'http://localhost:8080/api').replace(/\/$/, '');
    const redirectUrl = dto.returnUrl || `${gatewayBaseUrl}/payment/webhooks/momo-return`;
    const ipnUrl = `${gatewayBaseUrl}/payment/webhooks/momo`;
    const extraData = Buffer.from(JSON.stringify({ walletAccountId: dto.walletAccountId, orderId: dto.orderId })).toString('base64');
    const requestType = 'captureWallet';

    const rawSignature =
      `accessKey=${this.momoAccessKey}&amount=${dto.amount}&extraData=${extraData}&ipnUrl=${ipnUrl}` +
      `&orderId=${txnRef}&orderInfo=${orderInfo}&partnerCode=${this.momoPartnerCode}&redirectUrl=${redirectUrl}` +
      `&requestId=${requestId}&requestType=${requestType}`;

    const signature = crypto
      .createHmac('sha256', this.momoSecretKey)
      .update(rawSignature)
      .digest('hex');

    const paymentUrl = `${this.momoEndpoint}?partnerCode=${this.momoPartnerCode}&orderId=${txnRef}&requestId=${requestId}&amount=${dto.amount}&orderInfo=${encodeURIComponent(orderInfo)}&signature=${signature}`;

    return {
      paymentUrl,
      qrPayload: `momo://payment?orderId=${txnRef}&amount=${dto.amount}`,
      transactionRef: txnRef,
      gateway: OnlinePaymentGateway.MOMO,
      amount: dto.amount,
    };
  }

  verifyVnPaySignature(params: Record<string, string>, hashSecret = this.vnpHashSecret): boolean {
    const secureHash = params['vnp_SecureHash'];
    if (!secureHash) return false;

    // Loại bỏ vnp_SecureHash và vnp_SecureHashType khỏi dữ liệu cần ký
    const signParams: Record<string, string> = {};
    for (const key of Object.keys(params)) {
      if (key !== 'vnp_SecureHash' && key !== 'vnp_SecureHashType' && key.startsWith('vnp_')) {
        signParams[key] = params[key];
      }
    }

    const sortedKeys = Object.keys(signParams).sort();
    const signData = sortedKeys
      .map((k) => `${encodeURIComponent(k)}=${encodeURIComponent(signParams[k])}`)
      .join('&');

    const hmac = crypto.createHmac('sha512', hashSecret);
    const expectedHash = hmac.update(Buffer.from(signData, 'utf-8')).digest('hex');

    const bufSecureHash = Buffer.from(secureHash.toLowerCase(), 'utf-8');
    const bufExpectedHash = Buffer.from(expectedHash.toLowerCase(), 'utf-8');

    if (bufSecureHash.length !== bufExpectedHash.length) {
      return false;
    }

    return crypto.timingSafeEqual(bufSecureHash, bufExpectedHash);
  }

  verifyMoMoSignature(
    payload: MoMoWebhookDto,
    { accessKey, secretKey } = { accessKey: this.momoAccessKey, secretKey: this.momoSecretKey },
  ): boolean {
    const {
      amount,
      extraData = '',
      message,
      orderId,
      orderInfo,
      orderType,
      partnerCode,
      payType = '',
      requestId,
      responseTime,
      resultCode,
      transId,
      signature,
    } = payload;

    if (!signature) return false;

    const rawSignature =
      `accessKey=${accessKey}&amount=${amount}&extraData=${extraData}&message=${message}` +
      `&orderId=${orderId}&orderInfo=${orderInfo}&orderType=${orderType}&partnerCode=${partnerCode}` +
      `&payType=${payType}&requestId=${requestId}&responseTime=${responseTime}&resultCode=${resultCode}&transId=${transId}`;

    const expectedSignature = crypto
      .createHmac('sha256', secretKey)
      .update(rawSignature)
      .digest('hex');

    const bufSignature = Buffer.from(signature, 'utf-8');
    const bufExpectedSignature = Buffer.from(expectedSignature, 'utf-8');

    if (bufSignature.length !== bufExpectedSignature.length) {
      return false;
    }

    return crypto.timingSafeEqual(bufSignature, bufExpectedSignature);
  }

  private formatCheckoutVnPayDate(date: Date): string {
    // VNPay payment requests use UTC+07:00 in a fourteen-digit timestamp.
    return new Date(date.getTime() + 7 * 60 * 60 * 1000).toISOString().slice(0, 19).replace(/\D/g, '');
  }

  private formatDateToYMDHMS(date: Date): string {
    const pad = (n: number) => n.toString().padStart(2, '0');
    const yyyy = date.getFullYear();
    const MM = pad(date.getMonth() + 1);
    const dd = pad(date.getDate());
    const HH = pad(date.getHours());
    const mm = pad(date.getMinutes());
    const ss = pad(date.getSeconds());
    return `${yyyy}${MM}${dd}${HH}${mm}${ss}`;
  }
}
