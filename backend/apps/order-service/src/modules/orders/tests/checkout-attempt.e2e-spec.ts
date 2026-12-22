/**
 * @file checkout-attempt.e2e-spec.ts
 * @description PostgreSQL concurrency, recovery and ownership of checkout attempts.
 * @trace docs/business/ordering/checkout.md
 * @trace docs/engineering/services/order-service.md
 * @trace docs/engineering/testing/README.md
 */
import { randomUUID } from 'node:crypto';
import { checkoutTestDatabase } from '@/common/checkout/tests/checkout-test-database.js';
import { DataSource } from 'typeorm';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { PaymentMethod } from '@/modules/orders/dto/create-order.dto.js';
import { CheckoutAttemptRepository } from '@/modules/orders/repositories/checkout-attempt.repository.js';
import type { CheckoutCommand } from '@/modules/orders/services/checkout-attempt.js';
import { confirmationKey, type CheckoutQuote, type CheckoutSelection } from '@/modules/orders/services/checkout-confirmation.js';
import { ConfirmCheckoutUseCase } from '@/modules/orders/usecases/confirm-checkout.usecase.js';

const itemId = randomUUID();
const quote: CheckoutQuote = {
  items: [{ menu_item_id: itemId, quantity: 1, name: 'Trà', selected_modifiers: [], unit_price: 40000, line_total: 40000 }],
  subtotal: 40000, delivery_fee: 15000, selected_vouchers: [], food_discount_amount: 0,
  shipping_discount_amount: 0, points_requested: 0, points_used: 0, points_discount: 0,
  points_adjustment: null, final_subtotal: 40000, final_delivery_fee: 15000, total_amount: 55000,
};

function command(): CheckoutCommand {
  const selection: CheckoutSelection = {
    restaurant_id: randomUUID(), recipient_name: 'An', recipient_phone: '0901234567',
    delivery_address: '12 Nguyễn Huệ', payment_method: PaymentMethod.MOMO,
    items: [{ menu_item_id: itemId, quantity: 1, notes: 'Ít đá' }],
  };
  return { request_id: randomUUID(), selection, confirmation: confirmationKey(selection, quote) };
}

describe('PostgreSQL checkout attempts', () => {
  const database = checkoutTestDatabase('order');
  let db: DataSource;
  let repo: CheckoutAttemptRepository;

  beforeAll(() => {
    db = database();
    repo = new CheckoutAttemptRepository(db);
  });

  it('converges simultaneous retries and different device keys onto one durable result', async () => {
    const customer = randomUUID();
    const first = command();
    const pricing = { execute: vi.fn(async () => quote) };
    const service = new ConfirmCheckoutUseCase(pricing, repo);
    const requests = Array.from({ length: 16 }, (_, n) =>
      n % 2 ? first : { ...first, request_id: randomUUID() });
    const results = await Promise.all(requests.map((req) => service.execute(customer, req)));
    const original = results[0];
    expect(original.result).toMatchObject({ status: 'READY', quote });
    for (const result of results) expect(result).toEqual(original);

    const restarted = new ConfirmCheckoutUseCase(pricing, new CheckoutAttemptRepository(db));
    pricing.execute.mockClear();
    const alternate = { ...first, request_id: randomUUID(),
      selection: { ...first.selection, payment_method: PaymentMethod.COD, voucher_ids: [randomUUID()] } };
    expect(await restarted.execute(customer, alternate)).toEqual(original);
    expect(await restarted.lookup(customer, alternate.request_id)).toEqual(original);
    expect(await restarted.execute(customer, first)).toEqual(original);
    expect(pricing.execute).not.toHaveBeenCalled();
    const rows = await db.query('SELECT id FROM schema_order.t_checkout_attempt WHERE customer_id=$1', [customer]);
    expect(rows).toEqual([{ id: original.id }]);
    expect(await db.query('SELECT id FROM schema_order.t_order WHERE customer_id=$1', [customer])).toEqual([]);
  });

  it('recovers from interruption before pricing and after commit without replacing the first choice', async () => {
    const customer = randomUUID();
    const input = command();
    const started = await repo.begin(customer, input);
    expect(started.result).toBeNull();
    const another = { ...input, request_id: randomUUID(),
      selection: { ...input.selection, payment_method: PaymentMethod.COD } };
    const resumed = await repo.begin(customer, another);
    expect(resumed).toEqual(started);
    const completed = await repo.complete(customer, started.id, { status: 'READY', order_id: randomUUID(), quote });
    expect(await repo.lookup(customer, another.request_id)).toEqual(completed);
    const late = await repo.complete(customer, started.id, {
      status: 'REJECTED', http_status: 503, error: { errorCode: 'FEE_UNAVAILABLE', message: 'Lỗi phí' },
    });
    expect(late).toEqual(completed);
    expect(await repo.begin(customer, input)).toEqual(completed);
  });

  it('rejects reused keys, isolates customers and permits different deliveries', async () => {
    const owner = randomUUID();
    const outsider = randomUUID();
    const input = command();
    const started = await repo.begin(owner, input);
    expect(await repo.lookup(outsider, input.request_id)).toBeNull();
    const other = await repo.begin(outsider, input);
    expect(other.id).not.toBe(started.id);
    const changed = { ...input, selection: { ...input.selection, note: 'Gọi trước' } };
    await expect(repo.begin(owner, changed)).rejects.toMatchObject({ status: 409 });
    expect((await repo.begin(owner, { ...changed, request_id: randomUUID() })).id).not.toBe(started.id);
  });

  it('closes a stale quote and preserves the old response when the customer confirms again', async () => {
    const customer = randomUUID();
    const input = command();
    const service = new ConfirmCheckoutUseCase({ execute: async () => quote }, repo);
    const previous = { ...quote, delivery_fee: 18000, final_delivery_fee: 18000, total_amount: 58000 };
    const stale = { ...input, confirmation: confirmationKey(input.selection, previous) };
    const rejected = await service.execute(customer, stale);
    expect(rejected.result?.status).toBe('RECONFIRM');
    const accepted = await service.execute(customer, { ...input, request_id: randomUUID() });
    expect(accepted.id).not.toBe(rejected.id);
    expect(accepted.result?.status).toBe('READY');
    expect(await service.execute(customer, stale)).toEqual(rejected);
  });

  it('rolls back both records if writing the request mapping fails', async () => {
    const owner = randomUUID();
    const input = command();
    await db.query(`ALTER TABLE schema_order.t_checkout_request
      ADD CONSTRAINT test_failure CHECK (request_id <> '${input.request_id}'::uuid)`);
    await expect(repo.begin(owner, input)).rejects.toMatchObject({ status: 503 });
    expect(await repo.lookup(owner, input.request_id)).toBeNull();
    expect(await db.query('SELECT id FROM schema_order.t_checkout_attempt WHERE customer_id=$1', [owner])).toEqual([]);
    await db.query('ALTER TABLE schema_order.t_checkout_request DROP CONSTRAINT test_failure');
    expect((await repo.begin(owner, input)).result).toBeNull();
  });
});
