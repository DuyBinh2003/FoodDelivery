/**
 * @file checkout-session.spec.ts
 * @description Decision boundaries for handing an order to the kitchen.
 * @trace docs/business/payment/README.md
 * @trace docs/engineering/services/order-service.md
 * @trace docs/engineering/testing/README.md
 */
import 'reflect-metadata';
import { randomUUID } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import { PaymentMethod } from '@/modules/orders/dto/create-order.dto.js';
import type { CheckoutPaymentCommand, CheckoutPaymentReceipt } from '@/common/checkout/checkout-contract.js';
import type { CheckoutSession } from '@/modules/orders/services/checkout-session.js';
import { CheckoutSessionUseCase } from '@/modules/orders/usecases/checkout-session.usecase.js';

function checkout() {
  const item = randomUUID();
  const restaurant = randomUUID();
  const s: CheckoutSession = {
    order_id: randomUUID(), attempt_id: randomUUID(), customer_id: randomUUID(), restaurant_id: restaurant,
    phase: 'HOLDING', revision: 1, reason: null, vouchers: [], receipt: null, handoff: null,
    payment_request_id: randomUUID(), payment_action: 'START',
    created_at: new Date(Date.now() - 60000), expires_at: new Date(Date.now() + 840000),
    selection: {
      payment_method: PaymentMethod.MOMO, restaurant_id: restaurant, recipient_name: 'An',
      recipient_phone: '0901234567', delivery_address: '12 Nguyễn Huệ',
      items: [{ menu_item_id: item, quantity: 1, notes: 'Ít đá', selected_modifiers: [{ group_id: 'g', choice_id: 'c' }] }],
    },
    quote: {
      subtotal: 40000, delivery_fee: 15000, selected_vouchers: [], food_discount_amount: 0, shipping_discount_amount: 0,
      points_requested: 0, points_used: 0, points_discount: 0, points_adjustment: null,
      final_subtotal: 40000, final_delivery_fee: 15000, total_amount: 55000,
      items: [{ menu_item_id: item, name: 'Trà', quantity: 1, unit_price: 40000, line_total: 40000,
        selected_modifiers: [{ group_id: 'g', choice_id: 'c', group_name: 'Thêm', choice_name: 'Trân châu', price: 5000 }] }],
    },
  };
  const payment = vi.fn(async (c: CheckoutPaymentCommand): Promise<CheckoutPaymentReceipt> =>
    ({ ...c, status: 'PAID', paid_at: new Date().toISOString() }));
  const points = vi.fn();
  const publishCheckoutOnce = vi.fn();
  const publishEvent = vi.fn();
  const service = new CheckoutSessionUseCase({
    execute: vi.fn(),
    lookup: async () => ({
      id: s.attempt_id, selection: s.selection, confirmation: '0'.repeat(64),
      result: { status: 'READY', order_id: s.order_id, quote: s.quote },
    }),
  }, {
    open: async () => s,
    advance: async (before, change, send) => {
      await send?.();
      return { ...before, ...change, revision: before.revision + 1 };
    },
  }, { payment, points }, { publishCheckoutOnce }, { publishEvent });
  return { s, points, payment, publishCheckoutOnce, publishEvent, resume: () => service.resume(s.customer_id, randomUUID()) };
}

describe('Checkout handoff decisions', () => {
  it('takes the verified quote including options and notes and skips the points service for zero points', async () => {
    const t = checkout();
    expect((await t.resume()).phase).toBe('SENT');
    expect(t.points).not.toHaveBeenCalled();
    expect(t.publishCheckoutOnce).toHaveBeenCalledWith(expect.objectContaining({
      total_amount: 55000, items: [expect.objectContaining({ options: ['Thêm: Trân châu'], notes: 'Ít đá', unit_price: 40000 })],
    }));
    expect(t.publishEvent).toHaveBeenCalledOnce();
  });

  it.each(['before creation', 'at deadline', 'missing'] as const)('freezes evidence with payment time %s', async when => {
    const t = checkout();
    const paid_at = when === 'before creation' ? new Date(0).toISOString()
      : when === 'at deadline' ? t.s.expires_at.toISOString() : undefined;
    t.payment.mockImplementationOnce(async c => ({ ...c, status: 'PAID', paid_at }));
    expect(await t.resume()).toMatchObject({ phase: 'REVIEW' });
    expect(t.publishCheckoutOnce).not.toHaveBeenCalled();
  });

  it('keeps contradictory point hold evidence away from Payment and the restaurant', async () => {
    const t = checkout();
    t.s.quote.points_used = 100;
    t.points.mockResolvedValueOnce({ status: 'COMMITTED' });
    expect(await t.resume()).toMatchObject({ phase: 'REVIEW', reason: 'POINTS_CONFLICT' });
    expect(t.payment).not.toHaveBeenCalled();
    expect(t.publishEvent).not.toHaveBeenCalled();
  });
});
