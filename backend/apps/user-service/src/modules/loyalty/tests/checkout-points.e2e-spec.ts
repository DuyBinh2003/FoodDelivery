/**
 * @file checkout-points.e2e-spec.ts
 * @description Verifies point holds, release and commit against the PostgreSQL migration.
 * @trace docs/business/promotions/loyalty.md
 * @trace docs/engineering/services/user-service.md # Hợp đồng nội bộ
 */
import { randomUUID } from 'node:crypto';
import { DataSource } from 'typeorm';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import type { CheckoutPointsCommand } from '@/common/checkout/checkout-contract.js';
import { checkoutTestDatabase } from '@/common/checkout/tests/checkout-test-database.js';
import { LoyaltyTransaction } from '@/modules/loyalty/entities/loyalty-transaction.entity.js';
import { LoyaltyWallet } from '@/modules/loyalty/entities/loyalty-wallet.entity.js';
import { CheckoutPointsWriteRepository } from '@/modules/loyalty/repositories/checkout-points.write.repository.js';
import { LoyaltyRepository } from '@/modules/loyalty/repositories/loyalty.repository.js';
import { CheckoutPointsUseCase } from '@/modules/loyalty/usecases/checkout-points.usecase.js';
import { EarnPointsUseCase } from '@/modules/loyalty/usecases/earn-points.usecase.js';
import type { EarnPointsResult } from '@/modules/loyalty/usecases/earn-points.usecase.js';

describe('PostgreSQL checkout points', () => {
  const database = checkoutTestDatabase('user');
  let useCase: CheckoutPointsUseCase;

  beforeAll(() => {
    useCase = new CheckoutPointsUseCase(new CheckoutPointsWriteRepository(database()));
  });

  async function setup(balance?: number): Promise<CheckoutPointsCommand> {
    const customerId = randomUUID();
    await database().query(`
      INSERT INTO schema_user.m_user (id, email, password_hash, role) VALUES ($1, $2, 'fixture', 'USER')
    `, [customerId, `${customerId}@example.com`]);
    if (balance !== undefined) {
      await database().query('INSERT INTO schema_user.m_loyalty_wallet (user_id, available_points) VALUES ($1, $2)',
        [customerId, balance]);
    }
    return { customer_id: customerId, order_id: randomUUID(), points: 100, action: 'HOLD' };
  }

  async function balance(customerId: string) {
    const [wallet] = await database().query<Array<{ available_points: number }>>(`
      SELECT available_points FROM schema_user.m_loyalty_wallet WHERE user_id = $1
    `, [customerId]);
    return wallet?.available_points;
  }

  function transactions(orderId: string) {
    return database().query(`
      SELECT points, balance_after, transaction_type, idempotency_key
      FROM schema_user.t_loyalty_transaction WHERE reference_id = $1
    `, [orderId]);
  }

  describe('Happy Path', () => {
    it('debits once and records one redemption across concurrent retries and a restart', async () => {
      const request = await setup(100);
      const held = await Promise.all(Array.from({ length: 12 }, () => useCase.execute(request)));
      expect(held.map((receipt) => receipt.status)).toEqual(Array(12).fill('HELD'));
      expect(await balance(request.customer_id)).toBe(0);
      expect(await transactions(request.order_id)).toEqual([]);

      const restarted = new CheckoutPointsUseCase(new CheckoutPointsWriteRepository(database()));
      const committed = await Promise.all(Array.from({ length: 12 }, () => restarted.execute({ ...request, action: 'COMMIT' })));
      expect(committed.map((receipt) => receipt.status)).toEqual(Array(12).fill('COMMITTED'));
      expect(await restarted.execute({ ...request, action: 'RELEASE' })).toMatchObject({ status: 'COMMITTED' });
      expect(await restarted.execute(request)).toMatchObject({ status: 'COMMITTED' });
      expect(await balance(request.customer_id)).toBe(0);
      expect(await transactions(request.order_id)).toEqual([{
        points: -100, balance_after: 0, transaction_type: 'REDEEM_ORDER', idempotency_key: `burn_order_${request.order_id}`,
      }]);
    });
  });

  describe('Edge Cases', () => {
    it('serializes a concurrent earn and its retry with a pending checkout hold', async () => {
      const request = await setup(150);
      const applicationName = 'checkout_legacy_writer';
      const options = database().options;
      if (options.type !== 'postgres') throw new Error('Checkout wallet concurrency test requires PostgreSQL');
      const legacyDb = await new DataSource({
        ...options,
        applicationName,
        entities: [LoyaltyWallet, LoyaltyTransaction],
      }).initialize();
      try {
        const merchandiseOrderId = randomUUID();
        const earn = new EarnPointsUseCase(new LoyaltyRepository(
          legacyDb.getRepository(LoyaltyWallet), legacyDb.getRepository(LoyaltyTransaction), legacyDb,
        ));
        const earnRequest = {
          user_id: request.customer_id, order_id: merchandiseOrderId,
          qualifying_amount: 10000, idempotency_key: `earn_order_${merchandiseOrderId}`,
        };
        const checkoutRepo = new CheckoutPointsWriteRepository(database());
        const checkout = new CheckoutPointsUseCase(checkoutRepo);
        const persistHold = checkoutRepo.insertHold.bind(checkoutRepo);

        let signalDebit!: () => void;
        let finishHold!: () => void;
        const debited = new Promise<void>((resolve) => { signalDebit = resolve; });
        const holdCanFinish = new Promise<void>((resolve) => { finishHold = resolve; });
        vi.spyOn(checkoutRepo, 'insertHold').mockImplementationOnce(async (...args) => {
          signalDebit();
          await holdCanFinish;
          return persistHold(...args);
        });

        const hold = checkout.execute(request);
        const legacyWrites: Promise<EarnPointsResult>[] = [];
        try {
          await Promise.race([debited, hold.then(() => { throw new Error('Expected checkout to wait after debiting'); })]);
          legacyWrites.push(earn.execute(earnRequest), earn.execute(earnRequest));
          await vi.waitFor(async () => {
            const [waiting] = await database().query<Array<{ has_waiter: boolean }>>(`
              SELECT EXISTS (
                SELECT 1 FROM pg_stat_activity WHERE application_name = $1 AND cardinality(pg_blocking_pids(pid)) > 0
              ) AS has_waiter
            `, [applicationName]);
            expect(waiting.has_waiter).toBe(true);
          }, { timeout: 3000 });
        } finally {
          finishHold();
          await Promise.allSettled([hold, ...legacyWrites]);
        }

        expect(await hold).toMatchObject({ status: 'HELD' });
        const [first, retry] = await Promise.all(legacyWrites);
        expect(first).toMatchObject({ points_earned: 10, new_balance: 60 });
        expect(retry.transaction_id).toBe(first.transaction_id);
        expect(await checkout.execute({ ...request, action: 'RELEASE' })).toMatchObject({ status: 'RELEASED' });
        expect(await balance(request.customer_id)).toBe(160);
        expect(await transactions(merchandiseOrderId)).toEqual([{
          points: 10, balance_after: 60, transaction_type: 'EARN', idempotency_key: earnRequest.idempotency_key,
        }]);
      } finally {
        await legacyDb.destroy();
      }
    }, 10000);

    it('prevents overspending across orders and restores a released hold once', async () => {
      const first = await setup(150);
      const second = { ...first, order_id: randomUUID() };
      const receipts = await Promise.all([useCase.execute(first), useCase.execute(second)]);
      expect(receipts.map((receipt) => receipt.status).sort()).toEqual(['HELD', 'INSUFFICIENT']);
      expect(await balance(first.customer_id)).toBe(50);

      const [winner, loser] = receipts[0].status === 'HELD' ? [first, second] : [second, first];
      const release = { ...winner, action: 'RELEASE' as const };
      const released = await Promise.all([useCase.execute(release), useCase.execute(release)]);
      expect(released.map((receipt) => receipt.status)).toEqual(['RELEASED', 'RELEASED']);
      expect(await useCase.execute(loser)).toMatchObject({ status: 'INSUFFICIENT' });
      expect(await useCase.execute(winner)).toMatchObject({ status: 'RELEASED' });
      expect(await balance(first.customer_id)).toBe(150);
      expect(await transactions(winner.order_id)).toEqual([]);
    });

    it('persists release-before-hold and accepts safe integers above the wallet integer range', async () => {
      const request = await setup(100);
      await expect(useCase.execute({ ...request, action: 'RELEASE' })).resolves.toMatchObject({ status: 'RELEASED' });
      await expect(useCase.execute(request)).resolves.toMatchObject({ status: 'RELEASED' });
      expect(await balance(request.customer_id)).toBe(100);

      const oversized = { ...request, order_id: randomUUID(), points: Number.MAX_SAFE_INTEGER };
      const result = { order_id: oversized.order_id, customer_id: request.customer_id, points: oversized.points, status: 'INSUFFICIENT' };
      await expect(useCase.execute(oversized)).resolves.toEqual(result);
      await expect(useCase.execute(oversized)).resolves.toEqual(result);
    });

    it('records insufficient funds for an account without a wallet', async () => {
      const request = await setup();
      await expect(useCase.execute(request)).resolves.toMatchObject({ status: 'INSUFFICIENT' });
      expect(await balance(request.customer_id)).toBeUndefined();
    });
  });

  describe('Error & Rejection Flows', () => {
    it('restores committed points once across concurrent retries and preserves both history records', async () => {
      const request = await setup(150);
      await useCase.execute(request);
      await useCase.execute({ ...request, action: 'COMMIT' });
      expect(await balance(request.customer_id)).toBe(50);
      const restored = await Promise.all(Array.from({ length: 8 }, () => useCase.execute({ ...request, action: 'RESTORE' })));
      expect(restored.every(receipt => receipt.status === 'RELEASED')).toBe(true);
      expect(await balance(request.customer_id)).toBe(150);
      const transactions = await database().query<Array<{ points: number }>>(
        'SELECT points FROM schema_user.t_loyalty_transaction WHERE reference_id=$1 ORDER BY points', [request.order_id]);
      expect(transactions.map(row => row.points)).toEqual([-100, 100]);
      expect(await useCase.execute({ ...request, action: 'COMMIT' })).toMatchObject({ status: 'RELEASED' });
    });

    it('rejects changed points and customer, and preserves the original hold', async () => {
      const request = await setup(150);
      await expect(useCase.execute({ ...request, action: 'COMMIT' })).rejects.toMatchObject({ status: 409 });
      await expect(useCase.execute(request)).resolves.toMatchObject({ status: 'HELD' });
      await expect(useCase.execute({ ...request, points: 101 })).rejects.toMatchObject({ status: 409 });
      const other = await setup(150);
      await expect(useCase.execute({ ...request, customer_id: other.customer_id, action: 'RELEASE' }))
        .rejects.toMatchObject({ status: 409 });
      expect(await balance(request.customer_id)).toBe(50);
      expect(await balance(other.customer_id)).toBe(150);
    });

    it('rolls back the debit if the hold cannot be persisted and allows retry', async () => {
      const request = { ...await setup(150), points: 125 };
      await database().query('ALTER TABLE schema_user.t_checkout_points ADD CONSTRAINT test_hold_failure CHECK (points <> 125)');
      try {
        await expect(useCase.execute(request)).rejects.toMatchObject({ status: 503 });
        expect(await balance(request.customer_id)).toBe(150);
      } finally {
        await database().query('ALTER TABLE schema_user.t_checkout_points DROP CONSTRAINT test_hold_failure');
      }
      await expect(useCase.execute(request)).resolves.toMatchObject({ status: 'HELD' });
      expect(await balance(request.customer_id)).toBe(25);
    });
  });
});
