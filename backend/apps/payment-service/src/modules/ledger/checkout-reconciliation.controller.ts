import { Body, Controller, HttpCode, Inject, Injectable, NotFoundException, Post, UseGuards } from '@nestjs/common';
import { IsUUID } from 'class-validator';
import { CheckoutInternalGuard } from '@/common/checkout/checkout-internal.guard.js';
import type { ReconciliationCharge, ReconciliationEvidence, ReconciliationAttempt } from '@/common/checkout/reconciliation-contract.js';
import { CheckoutPaymentRepository } from '@/modules/ledger/repositories/checkout-payment.repository.js';
import { CheckoutProviderQueryService, type ProviderEvidence } from '@/modules/ledger/services/checkout-provider-query.service.js';

class ReconciliationDto {
  @IsUUID()
  order_id: string;

  @IsUUID()
  customer_id: string;
}

@Injectable()
export class CheckoutReconciliationUseCase {
  constructor(
    @Inject(CheckoutPaymentRepository) private readonly repo: CheckoutPaymentRepository,
    @Inject(CheckoutProviderQueryService) private readonly provider: CheckoutProviderQueryService,
  ) {}

  async execute(input: ReconciliationDto): Promise<ReconciliationEvidence> {
    const orderId = input.order_id.toLowerCase();
    const customerId = input.customer_id.toLowerCase();
    const attempts = await this.repo.withOrderLock(orderId, tx => this.repo.attempts(tx, orderId));
    if (!attempts.length || attempts.some(a => a.customer_id !== customerId)) throw new NotFoundException();
    const result: ReconciliationAttempt[] = [];
    let retryAfter = 0;
    for (const attempt of attempts) {
      const queried: ProviderEvidence = ['MOMO', 'VNPAY'].includes(attempt.payment_method)
        ? await this.repo.withOrderLock(orderId, async tx => {
          // Share provider backoff and a short query cache across server processes.
          await tx.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',
            ['checkout-query:' + attempt.payment_method]);
          const cached: Array<{ intent_id: string; result: ProviderEvidence; next_at: Date }> = await tx.query(
            'SELECT intent_id,result,next_at FROM schema_payment.t_checkout_query WHERE method=$1 AND next_at>clock_timestamp() ORDER BY next_at DESC',
            [attempt.payment_method],
          );
          const own = cached.find(row => row.intent_id === attempt.id);
          if (own) return own.result;
          const delayed = cached.find(row => (row.result.retry_after_seconds ?? 0) > 0);
          if (delayed) return { status: 'UNKNOWN', charges: [],
            retry_after_seconds: Math.max(1, Math.ceil((delayed.next_at.getTime() - Date.now()) / 1000)) };
          const evidence = await this.provider.query(attempt);
          await tx.query(`INSERT INTO schema_payment.t_checkout_query (intent_id,method,result,next_at)
            VALUES ($1,$2,$3,clock_timestamp()+($4::text || ' seconds')::interval)
            ON CONFLICT(intent_id) DO UPDATE SET result=EXCLUDED.result,next_at=EXCLUDED.next_at,updated_at=clock_timestamp()`,
          [attempt.id, attempt.payment_method, evidence, Math.max(10, evidence.retry_after_seconds ?? 0)]);
          return evidence;
        }) : { status: 'UNKNOWN', charges: [] };
      if ('retry_after_seconds' in queried) retryAfter = Math.max(retryAfter, queried.retry_after_seconds ?? 0);
      const charges = await this.repo.withOrderLock(orderId, async tx => {
        for (const charge of queried.charges) {
          await this.repo.lock(tx, 'charge', attempt.payment_method + ':' + charge.transaction_id);
          const prior: Array<{ intent_id: string; amount: string; paid_at: Date }> = await tx.query(
            'SELECT intent_id,amount,paid_at FROM schema_payment.t_checkout_charge WHERE method=$1 AND transaction_id=$2',
            [attempt.payment_method, charge.transaction_id],
          );
          if (prior.length && (prior[0].intent_id !== attempt.id || Number(prior[0].amount) !== charge.amount ||
              prior[0].paid_at.toISOString() !== charge.paid_at)) continue;
          await tx.query(`INSERT INTO schema_payment.t_checkout_charge (intent_id,method,transaction_id,amount,paid_at)
            VALUES ($1,$2,$3,$4,$5) ON CONFLICT (method,transaction_id) DO NOTHING`,
          [attempt.id, attempt.payment_method, charge.transaction_id, charge.amount, charge.paid_at]);
        }
        const rows: Array<{ transaction_id: string; amount: string; paid_at: Date }> = await tx.query(
          'SELECT transaction_id,amount,paid_at FROM schema_payment.t_checkout_charge WHERE intent_id=$1 ORDER BY created_at,id',
          [attempt.id],
        );
        const stored: ReconciliationCharge[] = rows.map(c => ({
          transaction_id: c.transaction_id, amount: Number(c.amount), paid_at: c.paid_at.toISOString(),
        }));
        if (!stored.length && attempt.gateway_transaction_id && attempt.paid_at && attempt.status === 'PAID') {
          stored.push({ transaction_id: attempt.gateway_transaction_id, amount: Number(attempt.amount),
            paid_at: attempt.paid_at.toISOString() });
        }
        return stored;
      });
      result.push({
        request_id: attempt.checkout_request_id!, provider_ref: attempt.gateway_reference,
        method: attempt.payment_method, charges,
        status: charges.length ? 'PAID' : attempt.status === 'FAILED' || attempt.status === 'CANCELLED' ||
          queried.status === 'UNPAID' ? 'UNPAID' : 'UNKNOWN',
      });
    }
    return { order_id: orderId, customer_id: customerId, attempts: result,
      ...(retryAfter > 0 ? { retry_after_seconds: retryAfter } : {}) };
  }
}

@Controller('internal/checkout/reconciliation')
@UseGuards(CheckoutInternalGuard)
export class CheckoutReconciliationController {
  constructor(@Inject(CheckoutReconciliationUseCase) private readonly useCase: CheckoutReconciliationUseCase) {}

  @Post()
  @HttpCode(200)
  execute(@Body() dto: ReconciliationDto) {
    return this.useCase.execute(dto);
  }
}
