import { randomUUID } from 'node:crypto';
import { ConflictException, Inject, Injectable, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import type { CheckoutPaymentReceipt } from '@/common/checkout/checkout-contract.js';
import { SqsService } from '@/common/messaging/sqs.service.js';
import { OrderEventTypes } from '@/events/index.js';
import { CheckoutSessionRepository } from '@/modules/orders/repositories/checkout-session.repository.js';
import { OrderRedisRepository } from '@/modules/orders/repositories/order.redis.repository.js';
import type { CheckoutCommand } from '@/modules/orders/services/checkout-attempt.js';
import { CheckoutRemoteService } from '@/modules/orders/services/checkout-remote.service.js';
import {
  handoffOrder, paymentCommand, type CheckoutSession, type SessionChange,
} from '@/modules/orders/services/checkout-session.js';
import { ConfirmCheckoutUseCase } from '@/modules/orders/usecases/confirm-checkout.usecase.js';

function expired(s: CheckoutSession) {
  return Date.now() >= s.expires_at.getTime();
}

// Private entry point until checkout clients and reconciliation are ready to switch together.
@Injectable()
export class CheckoutSessionUseCase {
  constructor(
    @Inject(ConfirmCheckoutUseCase) private readonly confirm: Pick<ConfirmCheckoutUseCase, 'execute' | 'lookup'>,
    @Inject(CheckoutSessionRepository) private readonly store: Pick<CheckoutSessionRepository, 'open' | 'advance'>,
    @Inject(CheckoutRemoteService) private readonly remote: Pick<CheckoutRemoteService, 'payment' | 'points'>,
    @Inject(OrderRedisRepository) private readonly orders: Pick<OrderRedisRepository, 'publishCheckoutOnce'>,
    @Inject(SqsService) private readonly queue: Pick<SqsService, 'publishEvent'>,
  ) {}

  async start(customerId: string, command: CheckoutCommand) {
    const attempt = await this.confirm.execute(customerId, command);
    if (attempt.result?.status !== 'READY') return attempt.result;
    return this.run(await this.store.open(customerId, attempt.id));
  }

  async resume(customerId: string, requestId: string) {
    return this.run(await this.find(customerId, requestId));
  }

  private async find(customerId: string, requestId: string) {
    const attempt = await this.confirm.lookup(customerId, requestId);
    if (attempt?.result?.status !== 'READY') throw new NotFoundException('Chưa tìm thấy đơn đã xác nhận.');
    return this.store.open(customerId, attempt.id);
  }

  // The failed receipt is the precondition. Repeating an old click must not start another payment.
  async retry(customerId: string, requestId: string, failedPaymentId: string) {
    const s = await this.find(customerId, requestId);
    if (s.phase !== 'FAILED' || s.payment_request_id !== failedPaymentId || expired(s)) return this.run(s);
    return this.run(await this.store.advance(s, {
      phase: 'CHARGING', payment_action: 'RETRY', payment_request_id: randomUUID(), receipt: null,
    }));
  }

  async cancel(customerId: string, requestId: string, failedPaymentId: string) {
    const s = await this.find(customerId, requestId);
    if (s.phase === 'CANCELLED' || s.phase === 'CANCELLING' || s.phase === 'RELEASING') return this.run(s);
    if (s.phase !== 'FAILED' || s.payment_request_id !== failedPaymentId) {
      throw new ConflictException('Chưa thể hủy khi chưa xác nhận lần thanh toán này thất bại.');
    }
    const next = await this.store.advance(s, { phase: 'CANCELLING', reason: 'CUSTOMER_CANCELLED' });
    return this.run(next);
  }

  private async run(initial: CheckoutSession) {
    let s = initial;
    let checked = false;
    for (;;) {
      switch (s.phase) {
        case 'HOLDING':
          s = await this.hold(s);
          break;
        case 'FAILED':
          if (!expired(s)) return s;
          s = await this.store.advance(s, { phase: 'CANCELLING', reason: 'EXPIRED' });
          break;
        case 'PENDING':
          if (checked) return s;
          s = await this.payment(s);
          checked = true;
          break;
        case 'CHARGING':
        case 'CANCELLING':
          s = await this.payment(s);
          checked = true;
          break;
        case 'RELEASING':
        case 'COMMITTING':
          s = await this.finish(s);
          break;
        case 'HANDOFF':
        case 'NOTIFYING':
          s = await this.publish(s);
          break;
        default:
          return s;
      }
    }
  }

  private async hold(s: CheckoutSession) {
    if (expired(s)) return this.store.advance(s, { phase: 'RELEASING', reason: 'EXPIRED' });
    if (s.quote.points_used) {
      const result = await this.points(s, 'HOLD');
      if (result.status === 'INSUFFICIENT') {
        return this.store.advance(s, { phase: 'CANCELLED', reason: 'POINTS_INSUFFICIENT' });
      }
      if (result.status !== 'HELD') return this.store.advance(s, { phase: 'REVIEW', reason: 'POINTS_CONFLICT' });
    }
    return this.store.advance(s, expired(s) ? { phase: 'RELEASING', reason: 'EXPIRED' } : { phase: 'CHARGING' });
  }

  private points(s: CheckoutSession, action: 'HOLD' | 'COMMIT' | 'RELEASE') {
    return this.remote.points({
      action, customer_id: s.customer_id, order_id: s.order_id, points: s.quote.points_used,
    });
  }

  private async payment(s: CheckoutSession) {
    const action = s.phase === 'PENDING' ? 'STATUS' : s.phase === 'CANCELLING' ? 'CANCEL' : s.payment_action;
    let receipt: CheckoutPaymentReceipt;
    try {
      receipt = await this.remote.payment(paymentCommand(s, action));
    } catch (error: unknown) {
      // The adapter logged the original failure. Missing evidence never authorizes cancellation.
      if (!(error instanceof ServiceUnavailableException) || !expired(s)) throw error;
      return this.store.advance(s, { phase: 'REVIEW', reason: 'PAYMENT_UNCONFIRMED', receipt: null });
    }
    let change: SessionChange;
    switch (receipt.status) {
      case 'FAILED':
        change = action === 'CANCEL' ? { phase: 'REVIEW', reason: 'CANCELLATION_UNCONFIRMED' }
          : { phase: 'FAILED', payment_request_id: receipt.request_id };
        break;
      case 'CANCELLED':
        change = { phase: 'RELEASING' };
        break;
      case 'PENDING':
        change = expired(s) ? { phase: 'REVIEW', reason: 'PAYMENT_UNCONFIRMED' } : { phase: 'PENDING' };
        break;
      case 'PENDING_COD':
      case 'PAID':
        // Delayed confirmation requires a separate availability and reconciliation decision.
        change = expired(s) || action === 'CANCEL' ||
          (receipt.status === 'PAID' && !this.onTime(s, receipt.paid_at))
          ? { phase: 'REVIEW', reason: 'PAYMENT_REQUIRES_REVIEW' } : { phase: 'COMMITTING' };
        break;
      case 'REVIEW':
        change = { phase: 'REVIEW', reason: 'PAYMENT_REQUIRES_REVIEW' };
        break;
    }
    if (change.phase === 'REVIEW') receipt = { ...receipt, payment_url: undefined };
    return this.store.advance(s, { ...change, receipt });
  }

  private onTime(s: CheckoutSession, paidAt: string | undefined) {
    if (!paidAt) return false;
    const paid = Date.parse(paidAt);
    // VNPay timestamps have second precision.
    const created = Math.floor(s.created_at.getTime() / 1000) * 1000;
    return paid >= created && paid <= Date.now() && paid < s.expires_at.getTime();
  }

  private async finish(s: CheckoutSession) {
    const commit = s.phase === 'COMMITTING';
    if (commit && expired(s)) return this.store.advance(s, { phase: 'REVIEW', reason: 'DELAYED_HANDOFF' });
    if (s.quote.points_used) {
      const { status } = await this.points(s, commit ? 'COMMIT' : 'RELEASE');
      if (commit ? status !== 'COMMITTED' : status !== 'RELEASED' && status !== 'INSUFFICIENT') {
        return this.store.advance(s, { phase: 'REVIEW', reason: 'POINTS_CONFLICT' });
      }
    }
    return this.store.advance(s, commit ? { phase: 'HANDOFF', handoff: handoffOrder(s) } : { phase: 'CANCELLED' });
  }

  private async publish(s: CheckoutSession) {
    const payload = s.handoff;
    if (!payload) throw new Error('Missing checkout handoff');
    if (s.phase === 'HANDOFF') {
      if (expired(s)) return this.store.advance(s, { phase: 'REVIEW', reason: 'DELAYED_HANDOFF' });
      return this.store.advance(s, { phase: 'NOTIFYING' }, () => this.orders.publishCheckoutOnce(payload));
    }
    return this.store.advance(s, { phase: 'SENT' }, async () => {
      await this.queue.publishEvent(OrderEventTypes.ORDER_CREATED, payload);
    });
  }
}
