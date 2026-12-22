import {
  HttpException, Inject, Injectable, Logger, NotFoundException, ServiceUnavailableException, UnprocessableEntityException,
} from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, EntityManager } from 'typeorm';
import type { CheckoutSession, SessionChange } from '@/modules/orders/services/checkout-session.js';
import { CheckoutVouchersService } from '@/modules/orders/services/checkout-vouchers.service.js';

const readSession = `
  SELECT s.*, a.selection, a.result->'quote' AS quote
  FROM schema_order.t_checkout_session s
  JOIN schema_order.t_checkout_attempt a ON (a.id, a.customer_id) = (s.attempt_id, s.customer_id)
  WHERE s.attempt_id=$1 AND s.customer_id=$2 AND NOT s.is_deleted AND NOT a.is_deleted`;

function voucherInput(s: CheckoutSession) {
  return {
    orderId: s.order_id, customerId: s.customer_id, restaurantId: s.restaurant_id,
    expiresAt: s.expires_at, quote: s.quote,
  };
}

@Injectable()
export class CheckoutSessionRepository {
  private readonly logger = new Logger(CheckoutSessionRepository.name);
  constructor(
    @InjectDataSource() private readonly db: DataSource,
    @Inject(CheckoutVouchersService) private readonly vouchers: CheckoutVouchersService,
  ) {}

  private async transaction(work: (tx: EntityManager) => Promise<CheckoutSession>) {
    try {
      return await this.db.transaction(work);
    } catch (error: unknown) {
      if (error instanceof HttpException) throw error;
      this.logger.error('Checkout transition interrupted', error instanceof Error ? error.name : 'Unknown error');
      throw new ServiceUnavailableException('Chưa xác minh được trạng thái đơn. Hãy kiểm tra lại.', { cause: error });
    }
  }

  open(customerId: string, attemptId: string) {
    return this.transaction(async tx => {
      // Serialize aliases from different devices. Never replace the original order or restart its clock.
      const key = [attemptId, customerId];
      const rows: { id: string }[] = await tx.query(`
        SELECT id FROM schema_order.t_checkout_attempt
        WHERE id=$1 AND customer_id=$2 AND result->>'status'='READY' AND NOT is_deleted FOR UPDATE`, key);
      if (!rows.length) throw new NotFoundException();
      const [existing] = await tx.query<CheckoutSession[]>(readSession, key);
      if (existing) return existing;
      await tx.query(`
        INSERT INTO schema_order.t_checkout_session
          (attempt_id,customer_id,restaurant_id,order_id,created_at,expires_at,phase,payment_request_id,payment_action)
        SELECT id,customer_id,(selection->>'restaurant_id')::uuid,(result->>'order_id')::uuid,
          updated_at,updated_at + INTERVAL '15 minutes','HOLDING',uuid_generate_v4(),'START'
        FROM schema_order.t_checkout_attempt WHERE id=$1 AND customer_id=$2 AND closed_at IS NULL`, key);
      const [session] = await tx.query<CheckoutSession[]>(readSession, key);
      if (!session) throw new NotFoundException();
      if (session.expires_at.getTime() <= Date.now()) {
        return this.save(tx, session, { phase: 'CANCELLED', reason: 'EXPIRED' });
      }
      // Roll back all partial voucher holds, including wallet reservations, on a business rejection.
      await tx.query('SAVEPOINT before_vouchers');
      try {
        const vouchers = await this.vouchers.hold(tx, voucherInput(session));
        return this.save(tx, session, { phase: 'HOLDING', vouchers });
      } catch (error: unknown) {
        if (!(error instanceof UnprocessableEntityException)) throw error;
        await tx.query('ROLLBACK TO SAVEPOINT before_vouchers');
        return this.save(tx, session, { phase: 'CANCELLED', reason: 'VOUCHER_UNAVAILABLE' });
      }
    });
  }

  // Payment and points calls run outside this lock. A delayed response cannot undo a later decision.
  advance(expected: CheckoutSession, change: SessionChange, publish?: () => Promise<void>) {
    return this.transaction(tx=>this.advanceInTransaction(tx,expected,change,publish));
  }

  async advanceInTransaction(tx:EntityManager,expected:CheckoutSession,change:SessionChange,publish?:()=>Promise<void>) {
      const [current] = await tx.query<CheckoutSession[]>(readSession + ' FOR UPDATE OF s',
        [expected.attempt_id, expected.customer_id]);
      if (!current) throw new NotFoundException();
      if (current.revision !== expected.revision) return current;
      if (change.phase === 'HANDOFF') {
        await this.vouchers.commit(tx, voucherInput(current), current.vouchers);
      } else if (change.phase === 'CANCELLED') {
        await this.vouchers.release(tx, voucherInput(current));
      }
      // Only one publisher can dispatch each stored payload. A failed send leaves the same step retryable.
      if (publish) await publish();
      return this.save(tx, current, change);
  }

  private async save(tx: EntityManager, current: CheckoutSession, change: SessionChange) {
    const next = { ...current, ...change, revision: current.revision + 1 };
    await tx.query(`
      UPDATE schema_order.t_checkout_session SET phase=$2, payment_request_id=$3, payment_action=$4,
        receipt=$5, vouchers=$6, handoff=$7, reason=$8, revision=$9, updated_at=CURRENT_TIMESTAMP
      WHERE attempt_id=$1`, [next.attempt_id, next.phase, next.payment_request_id, next.payment_action,
      next.receipt, JSON.stringify(next.vouchers), next.handoff, next.reason, next.revision]);
    if (next.phase === 'SENT' || next.phase === 'CANCELLED') {
      await tx.query('UPDATE schema_order.t_checkout_attempt SET closed_at=CURRENT_TIMESTAMP WHERE id=$1',
        [next.attempt_id]);
    }
    return next;
  }
}
