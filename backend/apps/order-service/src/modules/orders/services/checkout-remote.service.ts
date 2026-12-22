import { Inject, Injectable, Logger, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { isUUID } from 'class-validator';
import type {
  CheckoutPaymentCommand, CheckoutPaymentReceipt, CheckoutPointsCommand, CheckoutPointsReceipt,
} from '@/common/checkout/checkout-contract.js';

type Command = CheckoutPaymentCommand | CheckoutPointsCommand;

function matches(value: unknown, command: Command): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && 'customer_id' in value && 'order_id' in value &&
    value.customer_id === command.customer_id && value.order_id === command.order_id;
}

function validPayment(value: unknown, command: CheckoutPaymentCommand): value is CheckoutPaymentReceipt {
  if (!matches(value, command) || value.amount !== command.amount || value.payment_method !== command.payment_method ||
      typeof value.request_id !== 'string' || !isUUID(value.request_id)) return false;
  const { status, paid_at: paid, payment_url: url, transaction_ref: ref } = value;
  if (value.request_id !== command.request_id && status !== 'REVIEW' &&
      !(command.action === 'RETRY' && status === 'FAILED')) return false;
  if (ref !== undefined && typeof ref !== 'string') return false;
  if (url !== undefined && (status !== 'PENDING' || typeof url !== 'string' || !URL.canParse(url) ||
      new URL(url).protocol !== 'https:')) return false;
  if (paid !== undefined && (typeof paid !== 'string' || !Number.isFinite(Date.parse(paid)) ||
      new Date(paid).toISOString() !== paid || (status !== 'PAID' && status !== 'REVIEW'))) return false;

  switch (status) {
    case 'PENDING_COD': return command.payment_method === 'COD';
    case 'PENDING': return command.payment_method === 'MOMO' || command.payment_method === 'VNPAY';
    case 'PAID': return command.payment_method !== 'COD' && paid !== undefined;
    case 'CANCELLED': return command.action === 'CANCEL';
    case 'FAILED':
    case 'REVIEW': return true;
    default: return false;
  }
}

@Injectable()
export class CheckoutRemoteService {
  private readonly logger = new Logger(CheckoutRemoteService.name);
  constructor(@Inject(ConfigService) private readonly config: ConfigService) {}

  payment(command: CheckoutPaymentCommand) {
    return this.send('payment', command, (v): v is CheckoutPaymentReceipt => validPayment(v, command));
  }

  points(command: CheckoutPointsCommand) {
    return this.send('points', command, (v): v is CheckoutPointsReceipt =>
      matches(v, command) && v.points === command.points &&
      (v.status === 'HELD' || v.status === 'COMMITTED' || v.status === 'RELEASED' || v.status === 'INSUFFICIENT'));
  }

  private async send<T>(kind: 'points' | 'payment', command: Command, valid: (value: unknown) => value is T): Promise<T> {
    try {
      const url = this.config.getOrThrow<string>(kind === 'points' ? 'services.userUrl' : 'services.paymentUrl');
      const token = this.config.getOrThrow<string>('CHECKOUT_INTERNAL_TOKEN');
      if (!token.trim()) throw new Error('Missing checkout token');
      const response = await fetch(new URL('/internal/checkout/' + kind, url).href, {
        method: 'POST', redirect: 'error', signal: AbortSignal.timeout(10000),
        headers: { 'Content-Type': 'application/json', 'x-checkout-token': token },
        body: JSON.stringify(command),
      });
      if (!response.ok) throw new Error('Checkout HTTP ' + response.status);
      const value: unknown = await response.json();
      if (!valid(value)) throw new Error('Invalid checkout receipt');
      return value;
    } catch (error: unknown) {
      this.logger.error('Checkout ' + kind + ' failed for ' + command.order_id, { cause: error });
      throw new ServiceUnavailableException('Chưa xác minh được kết quả. Hãy kiểm tra lại cùng lần đặt.', { cause: error });
    }
  }
}
