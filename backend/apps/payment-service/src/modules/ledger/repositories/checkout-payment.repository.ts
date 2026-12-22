import { ConflictException, Injectable, Logger, InternalServerErrorException } from '@nestjs/common';
import { DataSource, EntityManager, IsNull, Not } from 'typeorm';
import { AccountCategory, EntryType, OwnerType, ReferenceType, WalletStatus } from '@/modules/ledger/constants/ledger.enums.js';
import { LedgerTransaction } from '@/modules/ledger/entities/ledger-transaction.entity.js';
import { PaymentIntent } from '@/modules/ledger/entities/payment-intent.entity.js';
import { WalletAccount } from '@/modules/ledger/entities/wallet-account.entity.js';
import { WalletBalance } from '@/modules/ledger/entities/wallet-balance.entity.js';
import { LedgerWriteRepository } from '@/modules/ledger/repositories/ledger.write.repository.js';

const CLEARING_ACCOUNT_CODE = 'SYS_LIABILITY_CHECKOUT_CLEARING';
const PLATFORM_OWNER_ID = '00000000-0000-0000-0000-000000000000';

@Injectable()
export class CheckoutPaymentRepository {
  private readonly logger = new Logger(CheckoutPaymentRepository.name);

  constructor(
    private readonly dataSource: DataSource,
    private readonly ledger: LedgerWriteRepository,
  ) {}

  async withOrderLock<T>(orderId: string, work: (manager: EntityManager) => Promise<T>): Promise<T> {
    try {
      return await this.dataSource.transaction('READ COMMITTED', async (manager) => {
        // Serializes the first insert as well as transitions on already existing attempts.
        await this.lock(manager, 'order', orderId);
        return work(manager);
      });
    } catch (error: unknown) {
      this.logger.debug(`Checkout payment transaction rolled back for order ${orderId}`, { cause: error });
      throw error;
    }
  }

  async claimLegacyOrders(orderIds: string[]): Promise<void> {
    const [first, ...others] = [...new Set(orderIds.map((id) => id.toLowerCase()))].sort();
    if (!first) return;

    // Commit claims before the legacy code calls other transactions or services.
    await this.withOrderLock(first, async (manager) => {
      for (const id of others) await this.lock(manager, 'order', id);
      for (const id of [first, ...others]) await this.claimOrderFlow(manager, id, 'LEGACY');
    });
  }

  async claimOrderFlow(manager: EntityManager, orderId: string, flow: 'CHECKOUT' | 'LEGACY'): Promise<void> {
    const [existing] = await manager.query<Array<{ flow: string }>>(
      'SELECT flow FROM schema_payment.t_payment_order_flow WHERE order_id = $1', [orderId],
    );
    if (existing?.flow === flow) return;
    if (existing) throw new ConflictException('Order is owned by a different payment flow');

    // Older orders can already have activity from before flow claims were persisted.
    const conflictingIntent = await manager.existsBy(PaymentIntent, {
      order_id: orderId,
      checkout_request_id: flow === 'LEGACY' ? Not(IsNull()) : IsNull(),
    });
    const conflictingLedger = flow === 'CHECKOUT' && await manager.existsBy(LedgerTransaction, {
      reference_id: orderId,
      reference_type: ReferenceType.ORDER_SETTLEMENT,
    });
    if (conflictingIntent || conflictingLedger) {
      throw new ConflictException('Order is owned by a different payment flow');
    }

    await manager.query('INSERT INTO schema_payment.t_payment_order_flow (order_id, flow) VALUES ($1, $2)', [orderId, flow]);
  }

  async lock(manager: EntityManager, scope: 'order' | 'charge' | 'request', key: string): Promise<void> {
    await manager.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [`checkout-payment:${scope}:${key}`]);
  }

  async now(manager: EntityManager): Promise<Date> {
    const [{ now }] = await manager.query<{ now: Date }[]>('SELECT clock_timestamp() AS now');
    return now;
  }

  attempts(manager: EntityManager, orderId: string): Promise<PaymentIntent[]> {
    return manager.find(PaymentIntent, {
      where: { order_id: orderId, checkout_attempt: Not(IsNull()), is_deleted: false },
      order: { checkout_attempt: 'DESC' },
    });
  }

  findByReference(transactionRef: string): Promise<PaymentIntent | null> {
    return this.dataSource.manager.findOneBy(PaymentIntent, { gateway_reference: transactionRef, is_deleted: false });
  }

  async lockCustomerBalance(manager: EntityManager, customerId: string): Promise<WalletBalance | null> {
    const wallet = await manager.findOne(WalletAccount, {
      where: {
        owner_id: customerId,
        owner_type: OwnerType.CUSTOMER,
        account_category: AccountCategory.LIABILITY,
        status: WalletStatus.ACTIVE,
        currency: 'VND',
        is_deleted: false,
      },
      order: { created_at: 'ASC', id: 'ASC' },
      lock: { mode: 'pessimistic_read' },
    });
    if (!wallet) return null;

    const balance = await manager.findOne(WalletBalance, {
      where: { wallet_account_id: wallet.id, currency: 'VND', is_deleted: false },
      lock: { mode: 'pessimistic_write' },
    });
    if (!balance) throw new InternalServerErrorException('Customer wallet balance is missing');
    return balance;
  }

  async collectWallet(
    manager: EntityManager,
    intent: PaymentIntent,
    customerBalance: WalletBalance,
    clearingAccountId: string,
  ): Promise<void> {
    const transactionCode = `CHECKOUT-${intent.order_id}`;
    await this.ledger.postJournalTransaction({
      transactionCode,
      referenceType: ReferenceType.CHECKOUT_COLLECTION,
      referenceId: intent.order_id,
      description: `Wallet collection for checkout order ${intent.order_id}`,
      idempotencyKey: transactionCode,
      entries: [
        { walletAccountId: customerBalance.wallet_account_id, entryType: EntryType.DEBIT, amount: intent.amount },
        { walletAccountId: clearingAccountId, entryType: EntryType.CREDIT, amount: intent.amount },
      ],
    }, manager);
    intent.gateway_transaction_id = transactionCode;
  }

  async lockClearingBalance(manager: EntityManager): Promise<string> {
    // Concurrent first collections converge on the account-code uniqueness constraint.
    await manager.createQueryBuilder().insert().into(WalletAccount).values({
      owner_id: PLATFORM_OWNER_ID,
      owner_type: OwnerType.PLATFORM,
      account_category: AccountCategory.LIABILITY,
      account_code: CLEARING_ACCOUNT_CODE,
      currency: 'VND',
      status: WalletStatus.ACTIVE,
    }).orIgnore().execute();
    const account = await manager.findOneByOrFail(WalletAccount, {
      account_code: CLEARING_ACCOUNT_CODE,
      owner_type: OwnerType.PLATFORM,
      owner_id: PLATFORM_OWNER_ID,
      account_category: AccountCategory.LIABILITY,
      currency: 'VND',
      status: WalletStatus.ACTIVE,
      is_deleted: false,
    });
    await manager.createQueryBuilder().insert().into(WalletBalance).values({
      wallet_account_id: account.id,
      currency: 'VND',
    }).orIgnore().execute();
    await manager.findOneOrFail(WalletBalance, {
      where: { wallet_account_id: account.id, currency: 'VND', is_deleted: false },
      lock: { mode: 'pessimistic_write' },
    });
    return account.id;
  }
}
