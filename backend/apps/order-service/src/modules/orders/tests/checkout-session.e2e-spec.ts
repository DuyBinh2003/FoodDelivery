/**
 * @file checkout-session.e2e-spec.ts
 * @description PostgreSQL checkout handoff and recovery with isolated remote services.
 * @trace docs/business/ordering/checkout.md
 * @trace docs/business/payment/README.md
 * @trace docs/engineering/services/order-service.md
 * @trace docs/engineering/testing/README.md
 */
import { randomUUID } from 'node:crypto';
import { ServiceUnavailableException } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type {
  CheckoutPaymentCommand, CheckoutPaymentReceipt, CheckoutPointsCommand, CheckoutPointsReceipt,
} from '@/common/checkout/checkout-contract.js';
import { checkoutTestDatabase } from '@/common/checkout/tests/checkout-test-database.js';
import { PaymentMethod } from '@/modules/orders/dto/create-order.dto.js';
import { Campaign } from '@/modules/orders/entities/campaign.entity.js';
import { MerchantCampaignBudget } from '@/modules/orders/entities/merchant-campaign-budget.entity.js';
import { UserVoucher } from '@/modules/orders/entities/user-voucher.entity.js';
import { Voucher } from '@/modules/orders/entities/voucher.entity.js';
import { VoucherRule } from '@/modules/orders/entities/voucher-rule.entity.js';
import { VoucherUsage } from '@/modules/orders/entities/voucher-usage.entity.js';
import { VoucherCategory } from '@/modules/orders/enums/voucher-category.enum.js';
import { CheckoutAttemptRepository } from '@/modules/orders/repositories/checkout-attempt.repository.js';
import { CheckoutSessionRepository } from '@/modules/orders/repositories/checkout-session.repository.js';
import { confirmationKey, type CheckoutQuote, type CheckoutSelection } from '@/modules/orders/services/checkout-confirmation.js';
import { CheckoutVouchersService } from '@/modules/orders/services/checkout-vouchers.service.js';
import { VoucherCalculatorService } from '@/modules/orders/services/voucher-calculator.service.js';
import { CheckoutSessionUseCase } from '@/modules/orders/usecases/checkout-session.usecase.js';
import { ConfirmCheckoutUseCase } from '@/modules/orders/usecases/confirm-checkout.usecase.js';

describe('Private checkout sessions on PostgreSQL', () => {
  const database = checkoutTestDatabase('order');
  let db: DataSource;

  beforeAll(async () => {
    const options = database().options;
    if (options.type !== 'postgres') throw new Error('PostgreSQL required');
    db = await new DataSource({
      ...options, entities: [Campaign, MerchantCampaignBudget, Voucher, VoucherRule, VoucherUsage, UserVoucher],
    }).initialize();
  });

  afterAll(async () => {
    if (db?.isInitialized) await db.destroy();
  });

  function setup(method: PaymentMethod, voucher = false) {
    const customer = randomUUID();
    const item = randomUUID();
    const voucherId = 'b0eebc99-9c0b-4ef8-bb6d-6bb9bd380a13';
    const selection: CheckoutSelection = {
      restaurant_id: randomUUID(), items: [{ menu_item_id: item, quantity: 1, notes: 'Ít đá' }],
      delivery_address: '12 Nguyễn Huệ', recipient_name: 'An', recipient_phone: '0901234567',
      payment_method: method, points_to_use: 4000, voucher_ids: voucher ? [voucherId] : [],
    };
    const quote: CheckoutQuote = {
      items: [{ menu_item_id: item, name: 'Trà', selected_modifiers: [], quantity: 1, unit_price: 100000, line_total: 100000 }],
      subtotal: 100000, delivery_fee: 15000,
      selected_vouchers: voucher ? [{
        voucher_id: voucherId, code: 'LUNCH20K', name: 'Bữa trưa vui vẻ giảm 20k',
        category: VoucherCategory.MERCHANT_DISCOUNT, discount_amount: 20000,
      }] : [],
      food_discount_amount: voucher ? 20000 : 0, shipping_discount_amount: 0,
      points_requested: 4000, points_used: 4000, points_discount: 40000, points_adjustment: null,
      final_subtotal: voucher ? 40000 : 60000, final_delivery_fee: 15000, total_amount: voucher ? 55000 : 75000,
    };
    const input = { request_id: randomUUID(), selection, confirmation: confirmationKey(selection, quote) };
    const points = vi.fn(async (command: CheckoutPointsCommand): Promise<CheckoutPointsReceipt> => ({
      ...command, status: command.action === 'HOLD' ? 'HELD' : command.action === 'COMMIT' ? 'COMMITTED' : 'RELEASED',
    }));
    const payment = vi.fn(async (command: CheckoutPaymentCommand): Promise<CheckoutPaymentReceipt> => {
      if (command.action === 'CANCEL') return { ...command, status: 'CANCELLED' };
      if (command.payment_method === 'COD') return { ...command, status: 'PENDING_COD' };
      if (command.payment_method === 'WALLET') return { ...command, status: 'PAID', paid_at: new Date().toISOString() };
      return { ...command, status: 'PENDING' };
    });
    const publishCheckoutOnce = vi.fn(async () => undefined);
    const publishEvent = vi.fn(async () => ({ $metadata: {} }));
    const confirm = new ConfirmCheckoutUseCase({ execute: async () => quote }, new CheckoutAttemptRepository(db));
    const restart = () => new CheckoutSessionUseCase(
      confirm, new CheckoutSessionRepository(db, new CheckoutVouchersService(new VoucherCalculatorService())),
      { points, payment }, { publishCheckoutOnce }, { publishEvent },
    );
    const service = restart();
    const start = () => service.start(customer, input);
    const resume = () => restart().resume(customer, input.request_id);
    const expire = () => db.query(`UPDATE schema_order.t_checkout_session
      SET expires_at = clock_timestamp() - INTERVAL '1 second' WHERE customer_id=$1`, [customer]);
    return { customer, input, service, points, payment, publishCheckoutOnce, publishEvent, start, resume, expire, confirm };
  }

  it.each([PaymentMethod.CASH, PaymentMethod.COD, PaymentMethod.WALLET])(
    'hands off one immutable %s order under repeated concurrent submissions', async method => {
      const t = setup(method);
      await Promise.all(Array.from({ length: 6 }, t.start));
      const sent = await t.resume();
      expect(sent.phase).toBe('SENT');
      expect(sent.receipt?.status).toBe(method === PaymentMethod.WALLET ? 'PAID' : 'PENDING_COD');
      expect(sent.handoff).toMatchObject({
        id: sent.order_id, total_amount: 75000, items: [{ name: 'Trà', notes: 'Ít đá', unit_price: 100000 }],
      });
      expect(new Set(t.payment.mock.calls.map(([c]) => c.request_id)).size).toBe(1);
      expect(t.publishCheckoutOnce).toHaveBeenCalledTimes(1);
      expect(t.publishEvent).toHaveBeenCalledTimes(1);
    });

  it('keeps MoMo private, freezes the voucher, and commits it once after verified success', async () => {
    const t = setup(PaymentMethod.MOMO, true);
    await t.start();
    const pending = await t.resume();
    expect(pending.phase).toBe('PENDING');
    expect(pending.expires_at.getTime() - pending.created_at.getTime()).toBe(900000);
    const reservations = () => db.query('SELECT status FROM schema_order.t_voucher_reservation WHERE order_id=$1', [pending.order_id]);
    expect(await reservations()).toEqual([{ status: 'CHECKOUT_HELD' }]);
    expect(await db.query('SELECT id FROM schema_order.t_order WHERE id=$1', [pending.order_id])).toEqual([]);
    expect(t.publishCheckoutOnce).not.toHaveBeenCalled();
    expect(t.publishEvent).not.toHaveBeenCalled();
    await expect(t.service.cancel(t.customer, t.input.request_id, pending.payment_request_id)).rejects.toMatchObject({ status: 409 });
    await expect(t.service.resume(randomUUID(), t.input.request_id)).rejects.toMatchObject({ status: 404 });
    t.payment.mockImplementation(async command => ({ ...command, status: 'PAID', paid_at: new Date().toISOString() }));
    await Promise.all([t.resume(), t.resume()]);
    const sent = await t.resume();
    expect(sent.phase).toBe('SENT');
    expect(sent.handoff).toMatchObject({ voucher_discount: 20000, total_amount: 55000, points_used: 4000 });
    expect(await reservations()).toEqual([{ status: 'COMMITTED' }]);
    expect(await db.query('SELECT id FROM schema_order.t_voucher_usage WHERE order_id=$1', [sent.order_id])).toHaveLength(1);
    expect(t.publishEvent).toHaveBeenCalledTimes(1);
  });

  it('recovers a lost START and retries only a confirmed failure on the original clock', async () => {
    const t = setup(PaymentMethod.VNPAY);
    t.payment.mockRejectedValueOnce(new Error('response lost'));
    await expect(t.start()).rejects.toThrow('response lost');
    t.payment.mockImplementationOnce(async command => ({ ...command, status: 'FAILED' }));
    const failed = await t.resume();
    expect(failed.phase).toBe('FAILED');
    const retry = () => t.service.retry(t.customer, t.input.request_id, failed.payment_request_id);
    const again = await retry();
    await retry();
    expect(again.phase).toBe('PENDING');
    expect(again.payment_request_id).not.toBe(failed.payment_request_id);
    expect(t.payment.mock.calls[0]).toEqual(t.payment.mock.calls[1]);
    expect(t.payment.mock.calls.map(([c]) => c.action)).toEqual(['START', 'START', 'RETRY', 'STATUS']);
    expect(new Set(t.payment.mock.calls.map(([c]) => c.expires_at)).size).toBe(1);
    expect(t.points).toHaveBeenCalledTimes(1);
  });

  it.each([true, false])('releases once on confirmed failure, expired=%s', async timeout => {
    const t = setup(PaymentMethod.MOMO, true);
    t.payment.mockImplementationOnce(async command => ({ ...command, status: 'FAILED' }));
    await t.start();
    const failed = await t.resume();
    if (timeout) await t.expire();
    const cancel = () => t.service.cancel(t.customer, t.input.request_id, failed.payment_request_id);
    const cancelled = await (timeout ? t.resume() : cancel());
    await cancel();
    expect(cancelled.phase).toBe('CANCELLED');
    expect(t.points.mock.calls.map(([c]) => c.action)).toEqual(['HOLD', 'RELEASE']);
    expect(await db.query('SELECT status FROM schema_order.t_voucher_reservation WHERE order_id=$1', [failed.order_id]))
      .toEqual([{ status: 'RELEASED' }]);
    expect(t.publishCheckoutOnce).not.toHaveBeenCalled();
    const next = await t.service.start(t.customer, { ...t.input, request_id: randomUUID() });
    expect(next).toMatchObject({ phase: 'PENDING', order_id: expect.not.stringMatching(failed.order_id) });
  });

  it.each(['PAID', 'PENDING', 'REVIEW'] as const)('freezes unresolved or delayed %s at expiry', async status => {
    const t = setup(PaymentMethod.VNPAY);
    await t.start();
    await t.expire();
    t.payment.mockImplementationOnce(async command => ({ ...command, status, paid_at: new Date().toISOString() }));
    const review = await t.resume();
    expect(review.phase).toBe('REVIEW');
    const otherDevice = { ...t.input, request_id: randomUUID(), selection: { ...t.input.selection, payment_method: PaymentMethod.COD } };
    expect(await t.service.start(t.customer, otherDevice)).toMatchObject({ phase: 'REVIEW', order_id: review.order_id });
    expect(t.points).toHaveBeenCalledTimes(1);
    expect(t.publishEvent).not.toHaveBeenCalled();
  });

  it('escalates a disconnected gateway at the deadline without releasing benefits', async () => {
    const t = setup(PaymentMethod.MOMO);
    await t.start();
    await t.expire();
    t.payment.mockRejectedValueOnce(new ServiceUnavailableException());
    expect(await t.resume()).toMatchObject({ phase: 'REVIEW', reason: 'PAYMENT_UNCONFIRMED', receipt: null });
    expect(t.points).toHaveBeenCalledTimes(1);
    expect(t.publishCheckoutOnce).not.toHaveBeenCalled();
  });

  it('does not dispatch an old order after an interruption between collection and publication', async () => {
    const t = setup(PaymentMethod.WALLET);
    t.publishCheckoutOnce.mockRejectedValueOnce(new Error('Redis unavailable'));
    await expect(t.start()).rejects.toMatchObject({ status: 503 });
    await t.expire();
    expect(await t.resume()).toMatchObject({ phase: 'REVIEW', reason: 'DELAYED_HANDOFF' });
    expect(t.publishCheckoutOnce).toHaveBeenCalledTimes(1);
    expect(t.publishEvent).not.toHaveBeenCalled();
  });

  it('resumes only the interrupted send without overwriting the kitchen order', async () => {
    const t = setup(PaymentMethod.WALLET);
    t.publishEvent.mockRejectedValueOnce(new Error('SQS unavailable'));
    await expect(t.start()).rejects.toMatchObject({ status: 503 });
    expect((await t.resume()).phase).toBe('SENT');
    expect(t.publishCheckoutOnce).toHaveBeenCalledTimes(1);
    expect(t.payment).toHaveBeenCalledTimes(1);
    expect(t.points).toHaveBeenCalledTimes(2);
  });

  it('does not charge when a voucher or points can no longer be held', async () => {
    const t = setup(PaymentMethod.MOMO, true);
    t.points.mockImplementationOnce(async command => ({ ...command, status: 'INSUFFICIENT' }));
    expect(await t.start()).toMatchObject({ phase: 'CANCELLED', reason: 'POINTS_INSUFFICIENT' });
    expect(t.payment).not.toHaveBeenCalled();
    const other = setup(PaymentMethod.MOMO, true);
    await db.query("UPDATE schema_order.m_voucher SET is_active=false WHERE code='LUNCH20K'");
    expect(await other.start()).toMatchObject({ phase: 'CANCELLED', reason: 'VOUCHER_UNAVAILABLE' });
    expect(other.points).not.toHaveBeenCalled();
    expect(other.payment).not.toHaveBeenCalled();
  });

  it('does not create payment or holds for stale prices and expired unstarted attempts', async () => {
    const t = setup(PaymentMethod.MOMO);
    expect(await t.service.start(t.customer, { ...t.input, request_id: randomUUID(), confirmation: '0'.repeat(64) }))
      .toMatchObject({ status: 'RECONFIRM' });
    await t.confirm.execute(t.customer, t.input);
    await db.query("UPDATE schema_order.t_checkout_attempt SET updated_at=NOW()-INTERVAL '16 minutes' WHERE customer_id=$1", [t.customer]);
    expect(await t.start()).toMatchObject({ phase: 'CANCELLED', reason: 'EXPIRED' });
    expect(t.payment).not.toHaveBeenCalled();
    expect(t.points).not.toHaveBeenCalled();
  });
});
