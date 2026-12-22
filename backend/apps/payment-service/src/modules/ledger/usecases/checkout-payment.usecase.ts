import { randomUUID } from 'node:crypto';
import {
  BadRequestException, ConflictException, Injectable, InternalServerErrorException, Logger, NotFoundException,
} from '@nestjs/common';
import { EntityManager } from 'typeorm';
import type { CheckoutPaymentCommand, CheckoutPaymentReceipt } from '@/common/checkout/checkout-contract.js';
import {
  CHECKOUT_GATEWAY_REFERENCE_PREFIX, CHECKOUT_PAYMENT_KEY_PREFIX, isCheckoutGatewayReference,
} from '@/modules/ledger/constants/payment-flow.js';
import { OnlinePaymentGateway } from '@/modules/ledger/dto/create-gateway-payment-url.dto.js';
import type { MoMoWebhookDto } from '@/modules/ledger/dto/momo-webhook.dto.js';
import { PaymentIntent } from '@/modules/ledger/entities/payment-intent.entity.js';
import { CheckoutPaymentRepository } from '@/modules/ledger/repositories/checkout-payment.repository.js';
import {
  checkoutGatewayOrderInfo, isCheckoutGatewayAmountSupported, PaymentGatewayService,
} from '@/modules/ledger/services/payment-gateway.service.js';
import {
  type CheckoutGatewayNotification, momoCheckoutNotification, vnpayCheckoutNotification,
} from '@/modules/ledger/services/checkout-gateway-notification.js';

@Injectable()
export class CheckoutPaymentUseCase {
  private readonly logger = new Logger(CheckoutPaymentUseCase.name);

  constructor(
    private readonly repository: CheckoutPaymentRepository,
    private readonly gateway: PaymentGatewayService,
  ) {}

  async execute(input: CheckoutPaymentCommand): Promise<CheckoutPaymentReceipt> {
    const command = {
      ...input,
      order_id: input.order_id.toLowerCase(),
      customer_id: input.customer_id.toLowerCase(),
      restaurant_id: input.restaurant_id.toLowerCase(),
      request_id: input.request_id.toLowerCase(),
    };
    const result = await this.repository.withOrderLock(command.order_id, (manager) => this.apply(manager, command));
    if ((command.action === 'START' || command.action === 'RETRY') &&
        result.status === 'PENDING' && !result.payment_url && result.transaction_ref) {
      return this.initializeGateway(command.order_id, result.transaction_ref);
    }
    return result;
  }

  handleVnPayNotification(payload: Record<string, string>): Promise<CheckoutPaymentReceipt> {
    if (!this.gateway.verifyCheckoutVnPaySignature(payload)) {
      throw new BadRequestException('Invalid VNPay checkout notification signature');
    }
    return this.acceptNotification(vnpayCheckoutNotification(payload));
  }

  handleMoMoNotification(payload: MoMoWebhookDto): Promise<CheckoutPaymentReceipt> {
    if (!this.gateway.verifyCheckoutMoMoSignature(payload)) {
      throw new BadRequestException('Invalid MoMo checkout notification signature');
    }
    return this.acceptNotification(momoCheckoutNotification(payload));
  }

  private async apply(manager: EntityManager, command: CheckoutPaymentCommand): Promise<CheckoutPaymentReceipt> {
    const attempts = await this.repository.attempts(manager, command.order_id);
    const [latest] = attempts;
    if (latest) this.assertIdentity(latest, command);
    const now = await this.repository.now(manager);
    await this.freezeExpiredPending(manager, latest, now);
    const review = attempts.find((intent) => intent.status === 'REVIEW');
    if (review) return this.receipt(manager, review, now);

    if (command.action === 'STATUS' || command.action === 'CANCEL') {
      if (!latest) throw new NotFoundException('Checkout payment not found');
      if (command.action === 'CANCEL' && latest.checkout_request_id === command.request_id &&
          latest.status === 'FAILED') {
        latest.status = 'CANCELLED';
        await manager.save(latest);
      }
      return this.receipt(manager, latest, now);
    }

    const replay = attempts.find((intent) => intent.checkout_request_id === command.request_id);
    if (replay) return this.receipt(manager, replay, now);
    if (command.action === 'START' && latest) return this.receipt(manager, latest, now);
    if (command.action === 'RETRY') {
      if (!latest) throw new NotFoundException('Checkout payment not found');
      if (latest.status !== 'FAILED' || latest.expires_at <= now) return this.receipt(manager, latest, now);
    }

    await this.repository.lock(manager, 'request', command.request_id);
    const requestExists = await manager.existsBy(PaymentIntent, { checkout_request_id: command.request_id });
    if (requestExists) throw new ConflictException('Checkout payment request belongs to another order');

    await this.repository.claimOrderFlow(manager, command.order_id, 'CHECKOUT');
    const intent = await this.createIntent(manager, command, (latest?.checkout_attempt ?? 0) + 1);
    return this.receipt(manager, await manager.save(intent), await this.repository.now(manager));
  }

  private assertIdentity(intent: PaymentIntent, command: CheckoutPaymentCommand): void {
    if (intent.customer_id !== command.customer_id) throw new NotFoundException('Checkout payment not found');
    if (intent.checkout_restaurant_id !== command.restaurant_id || intent.payment_method !== command.payment_method ||
        Number(intent.amount) !== command.amount || intent.expires_at.getTime() !== Date.parse(command.expires_at)) {
      throw new ConflictException('Checkout payment terms do not match the original order');
    }
  }

  private async createIntent(manager: EntityManager, command: CheckoutPaymentCommand, attempt: number): Promise<PaymentIntent> {
    const intent = manager.create(PaymentIntent, {
      order_id: command.order_id,
      customer_id: command.customer_id,
      checkout_restaurant_id: command.restaurant_id,
      payment_method: command.payment_method,
      amount: String(command.amount),
      currency: 'VND',
      status: 'PENDING',
      idempotency_key: CHECKOUT_PAYMENT_KEY_PREFIX + command.request_id,
      checkout_request_id: command.request_id,
      checkout_attempt: attempt,
      expires_at: new Date(command.expires_at),
    });

    const now = await this.repository.now(manager);
    if (intent.expires_at <= now) return this.fail(intent, 'CHECKOUT_EXPIRED');
    if (command.payment_method === 'COD') {
      intent.status = 'PENDING_COD';
      return intent;
    }

    if (command.payment_method === 'WALLET') return this.collectWallet(manager, intent);

    const gateway = command.payment_method === 'VNPAY' ? OnlinePaymentGateway.VNPAY : OnlinePaymentGateway.MOMO;
    if (!isCheckoutGatewayAmountSupported(gateway, command.amount)) {
      return this.fail(intent, 'GATEWAY_AMOUNT_UNSUPPORTED');
    }
    // Keep provider identifiers independent of public order and wallet identifiers.
    intent.gateway_reference = CHECKOUT_GATEWAY_REFERENCE_PREFIX + randomUUID().replace(/-/g, '');
    return intent;
  }

  private async collectWallet(manager: EntityManager, intent: PaymentIntent): Promise<PaymentIntent> {
    if (intent.amount === '0') {
      intent.paid_at = await this.repository.now(manager);
    } else {
      const balance = await this.repository.lockCustomerBalance(manager, intent.customer_id);
      if (!balance || BigInt(balance.available_balance) < BigInt(intent.amount)) {
        return this.fail(intent, 'INSUFFICIENT_WALLET_BALANCE');
      }
      const clearingAccountId = await this.repository.lockClearingBalance(manager);
      intent.paid_at = await this.repository.now(manager);
      if (intent.expires_at <= intent.paid_at) {
        intent.paid_at = null;
        return this.fail(intent, 'CHECKOUT_EXPIRED');
      }
      await this.repository.collectWallet(manager, intent, balance, clearingAccountId);
    }
    if (intent.expires_at <= intent.paid_at) {
      intent.paid_at = null;
      return this.fail(intent, 'CHECKOUT_EXPIRED');
    }
    intent.status = 'PAID';
    return intent;
  }

  private fail(intent: PaymentIntent, reason: string): PaymentIntent {
    intent.status = 'FAILED';
    intent.error_code = reason;
    return intent;
  }

  private async initializeGateway(orderId: string, transactionRef: string): Promise<CheckoutPaymentReceipt> {
    return this.repository.withOrderLock(orderId, async (manager) => {
      const attempts = await this.repository.attempts(manager, orderId);
      const [latest] = attempts;
      if (!latest) throw new NotFoundException('Checkout payment not found');
      const now = await this.repository.now(manager);
      await this.freezeExpiredPending(manager, latest, now);
      const review = attempts.find((intent) => intent.status === 'REVIEW');
      if (review) return this.receipt(manager, review, now);
      if (latest.status !== 'PENDING' || latest.gateway_reference !== transactionRef ||
          latest.payment_url || latest.expires_at <= now) {
        return this.receipt(manager, latest, now);
      }
      const gateway = latest.payment_method === 'VNPAY' ? OnlinePaymentGateway.VNPAY : OnlinePaymentGateway.MOMO;
      try {
        const result = await this.gateway.createCheckoutPaymentUrl({
          gateway,
          amount: Number(latest.amount),
          transactionRef,
          startedAt: now,
          expiresAt: latest.expires_at,
        });
        if (result.gateway !== gateway || result.transactionRef !== transactionRef ||
            result.amount !== Number(latest.amount) || new URL(result.paymentUrl).protocol !== 'https:') {
          throw new Error('Gateway created a URL for different checkout terms');
        }
        latest.payment_url = result.paymentUrl;
      } catch (error: unknown) {
        this.logger.warn('Checkout gateway creation requires reconciliation for order ' + orderId, { cause: error });
        latest.status = 'REVIEW';
        latest.error_code = 'GATEWAY_CREATION_UNCONFIRMED';
      }
      return this.receipt(manager, await manager.save(latest), await this.repository.now(manager));
    });
  }

  private async acceptNotification(notice: CheckoutGatewayNotification): Promise<CheckoutPaymentReceipt> {
    if (!isCheckoutGatewayReference(notice.transactionRef) || !Number.isSafeInteger(notice.amount)) {
      throw new BadRequestException('Invalid checkout gateway notification fields');
    }
    const match = await this.repository.findByReference(notice.transactionRef);
    if (!match) throw new NotFoundException('Checkout gateway reference not found');

    return this.repository.withOrderLock(match.order_id, async (manager) => {
      const attempts = await this.repository.attempts(manager, match.order_id);
      const intent = attempts.find((attempt) => attempt.id === match.id);
      if (!intent) throw new NotFoundException('Checkout gateway reference not found');
      if (intent.payment_method !== notice.gateway ||
          notice.orderInfo !== checkoutGatewayOrderInfo(notice.transactionRef)) {
        throw new ConflictException('Gateway notification does not match the checkout payment');
      }

      const now = await this.repository.now(manager);
      if (notice.outcome === 'PAID' && notice.chargeId && notice.paidAt &&
          notice.paidAt.getTime() >= Math.floor(intent.created_at.getTime() / 1000) * 1000 &&
          notice.paidAt <= now && Number.isSafeInteger(notice.amount) && notice.amount >= 0) {
        await this.repository.lock(manager, 'charge', notice.gateway + ':' + notice.chargeId);
        const existing = await manager.query<Array<{ intent_id: string; amount: string; paid_at: Date }>>(
          'SELECT intent_id, amount, paid_at FROM schema_payment.t_checkout_charge WHERE method=$1 AND transaction_id=$2',
          [notice.gateway, notice.chargeId],
        );
        if (existing.length && (existing[0].intent_id !== intent.id ||
            Number(existing[0].amount) !== notice.amount || existing[0].paid_at.getTime() !== notice.paidAt.getTime())) {
          throw new ConflictException('Gateway charge evidence conflicts with recorded evidence');
        }
        await manager.query(`
          INSERT INTO schema_payment.t_checkout_charge (intent_id,method,transaction_id,amount,paid_at)
          VALUES ($1,$2,$3,$4,$5) ON CONFLICT (method,transaction_id) DO NOTHING`,
        [intent.id, notice.gateway, notice.chargeId, notice.amount, notice.paidAt]);
        if (Number(intent.amount) !== notice.amount ||
            (intent.gateway_transaction_id && intent.gateway_transaction_id !== notice.chargeId)) {
          intent.status = 'REVIEW';
          intent.error_code = 'GATEWAY_PAYMENT_REQUIRES_REVIEW';
          await manager.save(intent);
          return this.receipt(manager, intent, now);
        }
      }
      await this.freezeExpiredPending(manager, attempts[0], now);
      if (notice.outcome === 'FAILED' && intent.status === 'PENDING') {
        this.fail(intent, 'GATEWAY_' + notice.code);
        await manager.save(intent);
      }
      if (notice.outcome === 'PAID') {
        await this.recordGatewayPayment(manager, intent, attempts[0].id, notice, now);
      }
      return this.receipt(manager, intent, now);
    });
  }

  private async recordGatewayPayment(
    manager: EntityManager,
    intent: PaymentIntent,
    latestId: string,
    notice: CheckoutGatewayNotification,
    now: Date,
  ): Promise<void> {
    if (intent.gateway_transaction_id) {
      if (intent.gateway_transaction_id !== notice.chargeId) {
        throw new ConflictException('Checkout already recorded a different gateway charge');
      }
      return;
    }

    if (notice.chargeId) {
      await this.repository.lock(manager, 'charge', notice.gateway + ':' + notice.chargeId);
      const used = await manager.existsBy(PaymentIntent, {
        payment_method: notice.gateway,
        gateway_transaction_id: notice.chargeId,
      });
      if (used) throw new ConflictException('Gateway charge already belongs to a different checkout');
      intent.gateway_transaction_id = notice.chargeId;
    }

    // VNPay reports time at second precision, so the earliest eligible second is the creation second.
    const earliest = notice.gateway === OnlinePaymentGateway.VNPAY
      ? Math.floor(intent.created_at.getTime() / 1000) * 1000
      : intent.created_at.getTime();
    const isVerifiedTime = notice.paidAt !== null && notice.paidAt.getTime() >= earliest && notice.paidAt <= now;
    const isPending = intent.status === 'PENDING';
    const isTimely = now < intent.expires_at && notice.paidAt !== null && notice.paidAt < intent.expires_at;
    intent.paid_at = isVerifiedTime ? notice.paidAt : null;
    intent.status = isPending && intent.id === latestId && notice.chargeId && isVerifiedTime && isTimely ? 'PAID' : 'REVIEW';
    intent.error_code = intent.status === 'REVIEW' ? 'GATEWAY_PAYMENT_REQUIRES_REVIEW' : null;
    await manager.save(intent);
  }

  private async freezeExpiredPending(manager: EntityManager, intent: PaymentIntent | undefined, now: Date): Promise<void> {
    if (intent?.status === 'PENDING' && intent.expires_at <= now) {
      intent.status = 'REVIEW';
      intent.error_code = 'GATEWAY_PAYMENT_DEADLINE_EXPIRED';
      await manager.save(intent);
    }
  }

  private async receipt(manager: EntityManager, intent: PaymentIntent, now: Date): Promise<CheckoutPaymentReceipt> {
    await this.freezeExpiredPending(manager, intent, now);
    const { checkout_request_id: requestId, payment_method: method } = intent;
    if (!requestId || (method !== 'COD' && method !== 'WALLET' && method !== 'VNPAY' && method !== 'MOMO')) {
      throw new InternalServerErrorException('Invalid persisted checkout payment');
    }
    const status = intent.status;
    if (status !== 'PENDING' && status !== 'PENDING_COD' && status !== 'PAID' &&
        status !== 'FAILED' && status !== 'REVIEW' && status !== 'CANCELLED') {
      throw new InternalServerErrorException('Invalid persisted checkout payment status');
    }
    return {
      status,
      order_id: intent.order_id,
      customer_id: intent.customer_id,
      payment_method: method,
      amount: Number(intent.amount),
      request_id: requestId,
      ...(intent.paid_at && { paid_at: intent.paid_at.toISOString() }),
      ...(intent.gateway_reference && { transaction_ref: intent.gateway_reference }),
      ...(status === 'PENDING' && intent.payment_url && { payment_url: intent.payment_url }),
    };
  }
}
