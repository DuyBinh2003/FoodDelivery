/**
 * @file checkout-reconciliation-flow.e2e-spec.ts
 * @description Verifies persisted reconciliation decisions on isolated PostgreSQL.
 * @trace docs/business/payment/README.md
 * @trace docs/engineering/services/order-service.md
 * @trace docs/engineering/testing/README.md
 */
import { randomUUID } from 'node:crypto';
import { ConfigService } from '@nestjs/config';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { checkoutTestDatabase } from '@/common/checkout/tests/checkout-test-database.js';
import { CheckoutSourcesService } from '@/modules/orders/services/checkout-sources.service.js';
import { CheckoutRemoteService } from '@/modules/orders/services/checkout-remote.service.js';
import { CheckoutReconciliationService } from '@/modules/orders/services/checkout-reconciliation.service.js';
import { CheckoutSessionRepository } from '@/modules/orders/repositories/checkout-session.repository.js';
import { CheckoutVouchersService } from '@/modules/orders/services/checkout-vouchers.service.js';
import { VoucherCalculatorService } from '@/modules/orders/services/voucher-calculator.service.js';
import { OrderRedisRepository } from '@/modules/orders/repositories/order.redis.repository.js';
import { SqsService } from '@/common/messaging/sqs.service.js';
import type { ReconciliationAttempt } from '@/modules/orders/services/checkout-reconciliation.js';

describe('Persisted payment reconciliation', () => {
  const database = checkoutTestDatabase('order');
  afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

  async function setup() {
    const order = randomUUID(), customer = randomUUID(), attempt = randomUUID(), request = randomUUID();
    const selection = { restaurant_id: randomUUID(), items: [], payment_method: 'MOMO' };
    const quote = { total_amount: 55000, points_used: 0, selected_vouchers: [], items: [] };
    await database().query(`INSERT INTO schema_order.t_checkout_attempt
      (id,customer_id,delivery_key,selection,confirmation,result) VALUES($1,$2,$3,$4,'confirmed',$5)`,
    [attempt, customer, randomUUID(), selection, { status: 'READY', order_id: order, quote }]);
    await database().query(`INSERT INTO schema_order.t_checkout_session
      (attempt_id,customer_id,restaurant_id,order_id,created_at,expires_at,phase,payment_request_id,payment_action)
      VALUES($1,$2,$3,$4,NOW()-INTERVAL '23 minutes',NOW()-INTERVAL '8 minutes','REVIEW',$5,'START')`,
    [attempt, customer, selection.restaurant_id, order, request]);
    const config = new ConfigService({ services: { paymentUrl: 'http://payment.test' }, CHECKOUT_INTERNAL_TOKEN: 'fixture',
      redis: { host: '127.0.0.1', port: 6379 }, aws: { region: 'us-east-1', accessKeyId: 'fixture', secretAccessKey: 'fixture' },
      sqs: { endpoint: 'http://127.0.0.1:4566', queueUrl: 'http://127.0.0.1:4566/test' } });
    const sources = new CheckoutSourcesService(config);
    vi.spyOn(sources, 'menu').mockResolvedValue([]);
    const remote = new CheckoutRemoteService(config);
    const orders = new OrderRedisRepository(config);
    const queue = new SqsService(config);
    const publish = vi.spyOn(orders, 'publishCheckoutOnce').mockResolvedValue();
    const enqueue = vi.spyOn(queue, 'publishEvent').mockResolvedValue({ $metadata: {} });
    const sessions = new CheckoutSessionRepository(database(), new CheckoutVouchersService(new VoucherCalculatorService()));
    const service = new CheckoutReconciliationService(database(), config, sources, sessions, remote, orders, queue);
    const evidence: ReconciliationAttempt[] = [{ request_id: request, provider_ref: 'fixture-ref', method: 'MOMO', status: 'UNKNOWN', charges: [] }];
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ order_id: order, customer_id: customer, attempts: evidence })));
    const phase = async () => (await database().query<Array<{ phase: string }>>(
      'SELECT phase FROM schema_order.t_checkout_session WHERE order_id=$1', [order]))[0].phase;
    return { order, customer, request, service, evidence, publish, enqueue, phase };
  }

  it('keeps an unknown attempt open even when another is definitively unpaid', async () => {
    const t = await setup();
    t.evidence.push({ request_id: randomUUID(), provider_ref: 'failed', method: 'MOMO', status: 'UNPAID', charges: [] });
    expect((await t.service.refresh(t.order)).state).toBe('OPEN');
    expect(await t.phase()).toBe('REVIEW');
    expect(t.publish).not.toHaveBeenCalled();
  });

  it('cancels only after every attempt is known and creates each wrong-charge refund once', async () => {
    const t = await setup();
    t.evidence[0].status = 'PAID';
    t.evidence[0].charges = [{ transaction_id: 'wrong-50000', amount: 50000, paid_at: new Date(Date.now() - 10 * 60000).toISOString() }];
    await Promise.all([t.service.refresh(t.order), t.service.refresh(t.order)]);
    expect(await t.phase()).toBe('CANCELLED');
    expect(await database().query('SELECT transaction_id,amount FROM schema_order.t_checkout_refund WHERE order_id=$1', [t.order]))
      .toEqual([{ transaction_id: 'wrong-50000', amount: '50000' }]);
    expect(t.publish).not.toHaveBeenCalled();
    expect(t.enqueue).not.toHaveBeenCalled();
  });

  it('requires customer contact after minute twenty for an on-time sufficient charge', async () => {
    const t = await setup();
    t.evidence[0].status = 'PAID';
    t.evidence[0].charges = [{ transaction_id: 'correct', amount: 55000, paid_at: new Date(Date.now() - 10 * 60000).toISOString() }];
    expect((await t.service.refresh(t.order)).state).toBe('CONTACT');
    expect(await t.phase()).toBe('REVIEW');
    expect(t.publish).not.toHaveBeenCalled();
  });

  it('cancels after ten minutes with no reply and records a full refund', async () => {
    const t = await setup();
    t.evidence[0].status = 'PAID';
    t.evidence[0].charges = [{ transaction_id: 'unanswered', amount: 55000, paid_at: new Date(Date.now() - 10 * 60000).toISOString() }];
    await t.service.refresh(t.order);
    await database().query("UPDATE schema_order.t_checkout_reconciliation SET first_contact_at=NOW()-INTERVAL '11 minutes' WHERE order_id=$1", [t.order]);
    await t.service.process(t.order);
    expect(await t.phase()).toBe('CANCELLED');
    expect(await database().query('SELECT id FROM schema_order.t_checkout_refund WHERE order_id=$1', [t.order])).toHaveLength(1);
  });

  it('dispatches once during grace and refunds only a later duplicate charge', async () => {
    const t = await setup();
    await database().query("UPDATE schema_order.t_checkout_session SET created_at=NOW()-INTERVAL '17 minutes',expires_at=NOW()-INTERVAL '2 minutes' WHERE order_id=$1", [t.order]);
    t.evidence[0].status = 'PAID';
    t.evidence[0].charges = [{ transaction_id: 'accepted', amount: 55000, paid_at: new Date(Date.now() - 3 * 60000).toISOString() }];
    await t.service.refresh(t.order);
    expect(await t.phase()).toBe('SENT');
    t.evidence.push({ request_id: randomUUID(), provider_ref: 'old-attempt', method: 'MOMO', status: 'PAID',
      charges: [{ transaction_id: 'extra', amount: 55000, paid_at: new Date(Date.now() - 4 * 60000).toISOString() }] });
    await Promise.all([t.service.refresh(t.order), t.service.refresh(t.order)]);
    expect(t.publish).toHaveBeenCalledTimes(1);
    expect(t.enqueue).toHaveBeenCalledTimes(1);
    expect(await database().query('SELECT transaction_id FROM schema_order.t_checkout_refund WHERE order_id=$1', [t.order]))
      .toEqual([{ transaction_id: 'extra' }]);
  });
});
