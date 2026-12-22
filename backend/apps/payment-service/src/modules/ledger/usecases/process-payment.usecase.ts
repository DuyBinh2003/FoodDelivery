import { ConflictException, Injectable, Inject, Logger, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { IsNull, Repository } from 'typeorm';
import { CheckoutPaymentRepository } from '@/modules/ledger/repositories/checkout-payment.repository.js';
import { CHECKOUT_PAYMENT_KEY_PREFIX } from '@/modules/ledger/constants/payment-flow.js';
import { WalletReadRepository } from '@/modules/ledger/repositories/wallet.read.repository.js';
import { WalletWriteRepository } from '@/modules/ledger/repositories/wallet.write.repository.js';
import { LedgerWriteRepository, type PostLedgerEntryParam } from '@/modules/ledger/repositories/ledger.write.repository.js';
import { PaymentIntent } from '@/modules/ledger/entities/payment-intent.entity.js';
import { ProcessPaymentDto, PaymentMethodType } from '@/modules/ledger/dto/process-payment.dto.js';
import { AccountCategory, EntryType, OwnerType, ReferenceType } from '@/modules/ledger/constants/ledger.enums.js';

interface OrderSettlementSnapshot {
  subtotal?: number;
  delivery_fee?: number;
  total_amount?: number;
  points_discount?: number;
  platform_voucher_discount?: number;
  merchant_voucher_discount?: number;
  partner_voucher_discount?: number;
  shipping_discount?: number;
  applied_vouchers?: Array<{ voucher_id: string }>;
}

@Injectable()
export class ProcessPaymentUseCase {
  private readonly logger = new Logger(ProcessPaymentUseCase.name);

  constructor(
    @Inject(WalletReadRepository)
    private readonly walletReadRepo: WalletReadRepository,
    @Inject(WalletWriteRepository)
    private readonly walletWriteRepo: WalletWriteRepository,
    @Inject(LedgerWriteRepository)
    private readonly ledgerWriteRepo: LedgerWriteRepository,
    @InjectRepository(PaymentIntent)
    private readonly paymentIntentRepo: Repository<PaymentIntent>,
    @Inject(CheckoutPaymentRepository)
    private readonly checkoutPayments: Pick<CheckoutPaymentRepository, 'claimLegacyOrders'>,
    @Optional() @Inject(ConfigService)
    private readonly configService?: ConfigService,
  ) {}

  private getOrderServiceUrl(): string | undefined {
    return typeof this.configService?.get === 'function'
      ? this.configService.get<string>('services.orderUrl') || process.env.ORDER_SERVICE_URL
      : process.env.ORDER_SERVICE_URL;
  }

  private async fetchOrderBreakdown(orderId: string): Promise<OrderSettlementSnapshot | null> {
    const orderUrl = this.getOrderServiceUrl();
    if (!orderUrl) return null;
    try {
      const res = await fetch(`${orderUrl}/internal/orders/${orderId}`);
      if (!res.ok) return null;
      return (await res.json()) as OrderSettlementSnapshot;
    } catch (error: unknown) {
      this.logger.warn(`Failed to fetch order breakdown for ${orderId}`, { cause: error });
      return null;
    }
  }

  private async commitOrderVouchers(orderId: string, customerId: string, restaurantId: string): Promise<void> {
    const orderUrl = this.getOrderServiceUrl();
    if (!orderUrl) return;
    try {
      const res = await fetch(`${orderUrl}/vouchers/internal/commit`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          order_id: orderId,
          customer_id: customerId,
          restaurant_id: restaurantId,
        }),
      });
      if (!res.ok && res.status !== 404) {
        this.logger.warn(`Commit voucher returned status ${res.status} for order ${orderId}`);
      }
    } catch (error: unknown) {
      this.logger.warn(`Failed to commit voucher reservation for order ${orderId}`, { cause: error });
    }
  }

  async execute(dto: ProcessPaymentDto) {
    if (dto.idempotencyKey.toUpperCase().startsWith(CHECKOUT_PAYMENT_KEY_PREFIX)) {
      throw new ConflictException('Idempotency key is reserved for checkout payment');
    }
    const existingIntent = await this.paymentIntentRepo.findOne({
      where: { idempotency_key: dto.idempotencyKey, checkout_request_id: IsNull() },
    });
    if (existingIntent) {
      return {
        paymentIntent: existingIntent,
        alreadyProcessed: true,
      };
    }

    await this.checkoutPayments.claimLegacyOrders([dto.orderId]);

    if (dto.paymentMethod === PaymentMethodType.COD) {
      const intent = this.paymentIntentRepo.create({
        order_id: dto.orderId,
        customer_id: dto.customerId,
        amount: dto.amount,
        currency: 'VND',
        payment_method: 'COD',
        status: 'PENDING_COD',
        idempotency_key: dto.idempotencyKey,
        expires_at: new Date(Date.now() + 24 * 60 * 60 * 1000),
        metadata: {
          restaurantId: dto.restaurantId,
          type: 'CASH_ON_DELIVERY',
        },
      });
      const savedIntent = await this.paymentIntentRepo.save(intent);
      return {
        paymentIntent: savedIntent,
        transaction: null,
      };
    }

    // WALLET flow:
    // 1. Get or create Customer Wallet
    let customerWallet = await this.walletReadRepo.getWalletByOwner(dto.customerId, OwnerType.CUSTOMER);
    if (!customerWallet) {
      const created = await this.walletWriteRepo.createWalletWithBalance({
        ownerId: dto.customerId,
        ownerType: OwnerType.CUSTOMER,
        accountCategory: AccountCategory.LIABILITY,
        accountCode: `WALLET_CUSTOMER_${dto.customerId}`,
        currency: 'VND',
      });
      customerWallet = created.wallet;
    }

    // 2. Get or create Restaurant Wallet
    let restaurantWallet = await this.walletReadRepo.getWalletByOwner(dto.restaurantId, OwnerType.RESTAURANT);
    if (!restaurantWallet) {
      const created = await this.walletWriteRepo.createWalletWithBalance({
        ownerId: dto.restaurantId,
        ownerType: OwnerType.RESTAURANT,
        accountCategory: AccountCategory.LIABILITY,
        accountCode: `WALLET_RESTAURANT_${dto.restaurantId}`,
        currency: 'VND',
      });
      restaurantWallet = created.wallet;
    }

    // 3. Get or create Platform Revenue Account
    const platformRevenueAccount = await this.walletWriteRepo.getOrCreateSystemAccount(
      'SYS_REVENUE_PLATFORM_COMMISSION',
      AccountCategory.REVENUE,
    );

    // 4. Resolve authoritative order settlement breakdown & sponsorship split
    const orderBreakdown = await this.fetchOrderBreakdown(dto.orderId);
    const totalNum = orderBreakdown?.total_amount !== undefined
      ? Number(orderBreakdown.total_amount)
      : Number(dto.amount);
    const subtotalNum = orderBreakdown?.subtotal !== undefined
      ? Number(orderBreakdown.subtotal)
      : dto.subtotal
        ? Number(dto.subtotal)
        : totalNum;

    const platformVoucherDiscount = Number(
      orderBreakdown?.platform_voucher_discount ?? dto.platformVoucherDiscount ?? 0,
    );
    const merchantVoucherDiscount = Number(
      orderBreakdown?.merchant_voucher_discount ?? dto.merchantVoucherDiscount ?? 0,
    );
    const partnerVoucherDiscount = Number(
      orderBreakdown?.partner_voucher_discount ?? dto.partnerVoucherDiscount ?? 0,
    );
    const pointsDiscount = Number(orderBreakdown?.points_discount ?? dto.pointsDiscount ?? 0);

    const marketingSubsidy = Math.max(0, platformVoucherDiscount + partnerVoucherDiscount + pointsDiscount);
    const grossRestaurantBase = Math.round(subtotalNum * 0.80);
    const restaurantAmountNum =
      marketingSubsidy > 0 || merchantVoucherDiscount > 0
        ? Math.max(0, grossRestaurantBase - merchantVoucherDiscount)
        : Math.min(grossRestaurantBase, totalNum);

    const totalPool = totalNum + marketingSubsidy;
    const platformFeeNum = Math.max(0, totalPool - restaurantAmountNum);

    const entries: PostLedgerEntryParam[] = [];
    if (totalNum > 0) {
      entries.push({
        walletAccountId: customerWallet.id,
        entryType: EntryType.DEBIT,
        amount: totalNum.toString(),
      });
    }

    if (marketingSubsidy > 0) {
      const marketingExpenseAccount = await this.walletWriteRepo.getOrCreateSystemAccount(
        'SYS_EXPENSE_MARKETING_PROMOTION',
        AccountCategory.EXPENSE,
      );
      entries.push({
        walletAccountId: marketingExpenseAccount.id,
        entryType: EntryType.DEBIT,
        amount: marketingSubsidy.toString(),
      });
    }

    if (restaurantAmountNum > 0) {
      entries.push({
        walletAccountId: restaurantWallet.id,
        entryType: EntryType.CREDIT,
        amount: restaurantAmountNum.toString(),
      });
    }

    if (platformFeeNum > 0) {
      entries.push({
        walletAccountId: platformRevenueAccount.id,
        entryType: EntryType.CREDIT,
        amount: platformFeeNum.toString(),
      });
    }

    // 5. Post Journal Transaction (Double-Entry Invariant: SUM(DEBIT) == SUM(CREDIT))
    const transactionCode = `PAY-${dto.orderId.slice(0, 8)}-${Date.now()}`;
    const ledgerResult = await this.ledgerWriteRepo.postJournalTransaction({
      transactionCode,
      referenceType: ReferenceType.ORDER_SETTLEMENT,
      referenceId: dto.orderId,
      description: `Payment for order ${dto.orderId} via FoodPay Wallet`,
      idempotencyKey: dto.idempotencyKey,
      entries,
    });

    // 6. Commit Voucher Reservation in order-service
    if (
      (orderBreakdown?.applied_vouchers && orderBreakdown.applied_vouchers.length > 0) ||
      platformVoucherDiscount > 0 ||
      merchantVoucherDiscount > 0 ||
      partnerVoucherDiscount > 0
    ) {
      await this.commitOrderVouchers(dto.orderId, dto.customerId, dto.restaurantId);
    }

    // 7. Save PaymentIntent as SUCCEEDED
    const intent = this.paymentIntentRepo.create({
      order_id: dto.orderId,
      customer_id: dto.customerId,
      amount: totalNum.toString(),
      currency: 'VND',
      payment_method: 'WALLET',
      gateway_transaction_id: transactionCode,
      status: 'SUCCEEDED',
      idempotency_key: dto.idempotencyKey,
      expires_at: new Date(Date.now() + 24 * 60 * 60 * 1000),
      metadata: {
        restaurantId: dto.restaurantId,
        transactionId: ledgerResult.transaction.id,
        transactionCode,
        restaurantAmount: restaurantAmountNum,
        platformFee: platformFeeNum,
        platformVoucherDiscount,
        merchantVoucherDiscount,
        partnerVoucherDiscount,
        pointsDiscount,
      },
    });
    const savedIntent = await this.paymentIntentRepo.save(intent);

    return {
      paymentIntent: savedIntent,
      transaction: ledgerResult.transaction,
      entries: ledgerResult.entries,
    };
  }
}
