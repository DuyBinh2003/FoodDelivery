import { ConflictException, Injectable, Logger, ServiceUnavailableException } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, EntityManager } from 'typeorm';
import type {
  CheckoutAttempt, CheckoutCommand, CheckoutResult, CheckoutStore,
} from '@/modules/orders/services/checkout-attempt.js';
import { deliveryKey, requestKey } from '@/modules/orders/services/checkout-confirmation.js';

type BoundRequest = CheckoutAttempt & { request_key: string };

@Injectable()
export class CheckoutAttemptRepository implements CheckoutStore {
  private readonly logger = new Logger(CheckoutAttemptRepository.name);

  constructor(@InjectDataSource() private readonly db: DataSource) {}

  private async read(manager: EntityManager, customerId: string, requestId: string) {
    const [row] = await manager.query<BoundRequest[]>(`
      SELECT a.id, a.selection, a.confirmation, a.result, r.request_key
      FROM schema_order.t_checkout_request r
      JOIN schema_order.t_checkout_attempt a ON a.id = r.attempt_id AND a.customer_id = r.customer_id
      WHERE r.customer_id = $1 AND r.request_id = $2 AND NOT r.is_deleted AND NOT a.is_deleted
    `, [customerId, requestId]);
    if (!row) return null;
    const { request_key, ...attempt } = row;
    return { requestKey: request_key, attempt };
  }

  async lookup(customerId: string, requestId: string): Promise<CheckoutAttempt | null> {
    try {
      const existing = await this.read(this.db.manager, customerId, requestId);
      return existing?.attempt ?? null;
    } catch (error: unknown) {
      throw this.unavailable(error);
    }
  }

  // Serialize only the short DB writes for one customer. No remote calls under the lock.
  private async write(customerId: string, work: (tx: EntityManager) => Promise<CheckoutAttempt>) {
    try {
      return await this.db.transaction('READ COMMITTED', async (tx) => {
        await tx.query('SELECT pg_advisory_xact_lock(hashtextextended($1::uuid::text, 0))', [customerId]);
        return work(tx);
      });
    } catch (error: unknown) {
      if (error instanceof ConflictException) throw error;
      throw this.unavailable(error);
    }
  }

  begin(customerId: string, command: CheckoutCommand): Promise<CheckoutAttempt> {
    const key = requestKey(command.selection, command.confirmation);
    const delivery = deliveryKey(command.selection);
    return this.write(customerId, async (tx) => {
      const existing = await this.read(tx, customerId, command.request_id);
      if (existing) {
        if (existing.requestKey !== key) {
          throw new ConflictException({
            errorCode: 'CHECKOUT_REQUEST_REUSED',
            message: 'Mã lần đặt đã gắn với một yêu cầu khác.',
          });
        }
        return existing.attempt;
      }

      const [active] = await tx.query<CheckoutAttempt[]>(`
        SELECT id, selection, confirmation, result
        FROM schema_order.t_checkout_attempt
        WHERE customer_id = $1 AND delivery_key = $2 AND closed_at IS NULL AND NOT is_deleted
      `, [customerId, delivery]);

      const attempt = active ?? (await tx.query<CheckoutAttempt[]>(`
        INSERT INTO schema_order.t_checkout_attempt (customer_id, delivery_key, selection, confirmation)
        VALUES ($1, $2, $3, $4)
        RETURNING id, selection, confirmation, result
      `, [customerId, delivery, command.selection, command.confirmation]))[0];

      await tx.query(`
        INSERT INTO schema_order.t_checkout_request (customer_id, request_id, request_key, attempt_id)
        VALUES ($1, $2, $3, $4)
      `, [customerId, command.request_id, key, attempt.id]);
      return attempt;
    });
  }

  complete(customerId: string, id: string, result: CheckoutResult): Promise<CheckoutAttempt> {
    return this.write(customerId, async (tx) => {
      // A concurrent retry may have finished first. Always return the committed winner.
      await tx.query(`
        UPDATE schema_order.t_checkout_attempt
        SET result = $3, updated_at = CURRENT_TIMESTAMP,
            closed_at = CASE WHEN $4 THEN CURRENT_TIMESTAMP ELSE NULL END
        WHERE customer_id = $1 AND id = $2 AND result IS NULL AND closed_at IS NULL AND NOT is_deleted
      `, [customerId, id, result, result.status !== 'READY']);
      const [attempt] = await tx.query<CheckoutAttempt[]>(`
        SELECT id, selection, confirmation, result FROM schema_order.t_checkout_attempt
        WHERE customer_id = $1 AND id = $2 AND NOT is_deleted
      `, [customerId, id]);
      if (!attempt?.result) throw new Error('Checkout attempt unavailable while finalizing');
      return attempt;
    });
  }

  private unavailable(error: unknown) {
    // Database errors can contain the full parameter array, including delivery details.
    this.logger.error('Checkout storage failed', error instanceof Error ? error.name : 'Unknown error');
    return new ServiceUnavailableException({
      errorCode: 'CHECKOUT_STORAGE_UNAVAILABLE',
      message: 'Chưa xác minh được lần đặt. Vui lòng kiểm tra lại với cùng mã.',
    }, { cause: error });
  }
}
