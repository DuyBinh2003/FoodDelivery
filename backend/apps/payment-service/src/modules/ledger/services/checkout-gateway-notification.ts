import { BadRequestException } from '@nestjs/common';
import { OnlinePaymentGateway } from '@/modules/ledger/dto/create-gateway-payment-url.dto.js';
import type { MoMoWebhookDto } from '@/modules/ledger/dto/momo-webhook.dto.js';

const VNPAY_FAILED_CODES = new Set(['09', '10', '11', '12', '13', '24', '51', '65', '79']);
const MOMO_FAILED_CODES = new Set([1001, 1002, 1003, 1004, 1005, 1006, 1007, 1017, 1026, 4001, 4002, 4100]);

export interface CheckoutGatewayNotification {
  gateway: OnlinePaymentGateway;
  transactionRef: string;
  chargeId: string | null;
  orderInfo: string;
  amount: number;
  outcome: 'PAID' | 'FAILED' | 'UNKNOWN';
  paidAt: Date | null;
  code: string;
}

export function vnpayCheckoutNotification(payload: Record<string, string>): CheckoutGatewayNotification {
  const response = payload.vnp_ResponseCode;
  const status = payload.vnp_TransactionStatus;
  let outcome: CheckoutGatewayNotification['outcome'] = 'UNKNOWN';
  if (response === '00' && status === '00') outcome = 'PAID';
  if (status === '02' && VNPAY_FAILED_CODES.has(response)) outcome = 'FAILED';
  const amount = /^\d{1,12}$/.test(payload.vnp_Amount) ? Number(payload.vnp_Amount) / 100 : NaN;
  return {
    gateway: OnlinePaymentGateway.VNPAY,
    transactionRef: payload.vnp_TxnRef,
    chargeId: /^(?!0+$)\d{1,15}$/.test(payload.vnp_TransactionNo) ? String(Number(payload.vnp_TransactionNo)) : null,
    orderInfo: payload.vnp_OrderInfo,
    amount,
    outcome,
    paidAt: parseVnPayDate(payload.vnp_PayDate),
    code: response,
  };
}

export function momoCheckoutNotification(payload: MoMoWebhookDto): CheckoutGatewayNotification {
  if (payload.requestId !== payload.orderId) throw new BadRequestException('MoMo request identifier mismatch');
  const paidAt = new Date(payload.responseTime);
  return {
    gateway: OnlinePaymentGateway.MOMO,
    transactionRef: payload.orderId,
    chargeId: Number.isSafeInteger(payload.transId) && payload.transId > 0 ? String(payload.transId) : null,
    orderInfo: payload.orderInfo,
    amount: payload.amount,
    outcome: payload.resultCode === 0 ? 'PAID' : MOMO_FAILED_CODES.has(payload.resultCode) ? 'FAILED' : 'UNKNOWN',
    paidAt: Number.isSafeInteger(payload.responseTime) && Number.isFinite(paidAt.getTime()) ? paidAt : null,
    code: String(payload.resultCode),
  };
}

function parseVnPayDate(value: string): Date | null {
  const date = /^(\d{4})(\d\d)(\d\d)(\d\d)(\d\d)(\d\d)$/.exec(value);
  if (!date) return null;
  const [, year, month, day, hours, minutes, seconds] = date;
  const local = year + '-' + month + '-' + day + 'T' + hours + ':' + minutes + ':' + seconds;
  const utc = new Date(local + '+07:00');
  if (!Number.isFinite(utc.getTime())) return null;
  const roundTrip = new Date(utc.getTime() + 7 * 60 * 60 * 1000).toISOString().slice(0, 19);
  return roundTrip === local ? utc : null;
}
