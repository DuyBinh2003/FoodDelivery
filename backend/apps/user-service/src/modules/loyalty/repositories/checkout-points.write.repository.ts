import { ConflictException, Injectable, Logger, ServiceUnavailableException } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import type { EntityManager } from 'typeorm';
import type { CheckoutPointsReceipt } from '@/common/checkout/checkout-contract.js';
import { LoyaltyReferenceType, LoyaltyTransactionType } from '@/modules/loyalty/enums/loyalty-transaction-type.enum.js';

export interface CheckoutPointsHold extends CheckoutPointsReceipt {
  wallet_id: string | null;
}

@Injectable()
export class CheckoutPointsWriteRepository {
  private readonly logger = new Logger(CheckoutPointsWriteRepository.name);

  constructor(@InjectDataSource() private readonly db: DataSource) {}

  async withOrder(
    orderId: string,
    work: (tx: EntityManager) => Promise<CheckoutPointsReceipt>,
  ): Promise<CheckoutPointsReceipt> {
    try {
      return await this.db.transaction('READ COMMITTED', async (tx) => {
        await tx.query(`SELECT pg_advisory_xact_lock(hashtextextended('checkout-points:' || $1::uuid::text, 0))`, [orderId]);
        return work(tx);
      });
    } catch (error: unknown) {
      if (error instanceof ConflictException) throw error;
      this.logger.error('Checkout points transaction failed', error instanceof Error ? error.message : error);
      throw new ServiceUnavailableException({
        errorCode: 'CHECKOUT_POINTS_UNAVAILABLE',
        message: 'Chưa xác minh được điểm của lần đặt. Vui lòng thử lại với cùng mã đơn.',
      }, { cause: error });
    }
  }

  async findHold(tx: EntityManager, orderId: string): Promise<CheckoutPointsHold | undefined> {
    const [row] = await tx.query<CheckoutPointsHold[]>(`
      SELECT order_id, customer_id, points::double precision AS points, status, wallet_id
      FROM schema_user.t_checkout_points
      WHERE order_id = $1 AND NOT is_deleted
    `, [orderId]);
    return row;
  }

  async debit(tx: EntityManager, customerId: string, points: number): Promise<string | null> {
    const [row] = await tx.query<Array<{ id: string }>>(`
      WITH debited AS (
        UPDATE schema_user.m_loyalty_wallet
        SET available_points = available_points - $2::bigint, updated_at = CURRENT_TIMESTAMP
        WHERE user_id = $1 AND NOT is_deleted AND available_points >= $2::bigint
        RETURNING id
      )
      SELECT id FROM debited
    `, [customerId, points]);
    return row?.id ?? null;
  }

  async insertHold(tx: EntityManager, hold: CheckoutPointsHold): Promise<void> {
    await tx.query(`
      INSERT INTO schema_user.t_checkout_points (order_id, customer_id, points, status, wallet_id)
      VALUES ($1, $2, $3, $4, $5)
    `, [hold.order_id, hold.customer_id, hold.points, hold.status, hold.wallet_id]);
  }

  async recordRedemption(tx: EntityManager, walletId: string, hold: CheckoutPointsReceipt): Promise<void> {
    const [record] = await tx.query<Array<{ id: string }>>(`
      WITH locked_wallet AS (
        SELECT id, available_points FROM schema_user.m_loyalty_wallet WHERE id = $1 FOR NO KEY UPDATE
      )
      INSERT INTO schema_user.t_loyalty_transaction
        (wallet_id, user_id, transaction_type, points, balance_after, reference_type, reference_id,
         idempotency_key, description)
      SELECT id, $2, $3, $4, available_points, $5, $6, $7, $8
      FROM locked_wallet
      RETURNING id
    `, [
      walletId, hold.customer_id, LoyaltyTransactionType.REDEEM_ORDER, -hold.points,
      LoyaltyReferenceType.ORDER, hold.order_id, `burn_order_${hold.order_id}`,
      `Sử dụng ${hold.points} điểm cho đơn hàng #${hold.order_id}`,
    ]);
    if (!record) throw new Error('Checkout points wallet is missing');
  }

  async restoreCommitted(tx:EntityManager,walletId:string,hold:CheckoutPointsReceipt):Promise<void> {
    await this.restore(tx,walletId,hold.points);
    await tx.query(`INSERT INTO schema_user.t_loyalty_transaction
      (wallet_id,user_id,transaction_type,points,balance_after,reference_type,reference_id,idempotency_key,description)
      SELECT id,$2,$3,$4,available_points,$5,$6,$7,'Hoàn điểm checkout đã hủy'
      FROM schema_user.m_loyalty_wallet WHERE id=$1`,
      [walletId,hold.customer_id,LoyaltyTransactionType.REFUND,hold.points,LoyaltyReferenceType.ORDER,hold.order_id,'refund_order_'+hold.order_id]);
  }

  async restore(tx: EntityManager, walletId: string, points: number): Promise<void> {
    await tx.query(`
      UPDATE schema_user.m_loyalty_wallet
      SET available_points = available_points + $2, updated_at = CURRENT_TIMESTAMP
      WHERE id = $1
    `, [walletId, points]);
  }

  async updateStatus(tx: EntityManager, orderId: string, status: 'COMMITTED' | 'RELEASED'): Promise<void> {
    await tx.query(`
      UPDATE schema_user.t_checkout_points SET status = $2, updated_at = CURRENT_TIMESTAMP
      WHERE order_id = $1 AND NOT is_deleted
    `, [orderId, status]);
  }
}
