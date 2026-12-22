/**
 * @file checkout-vouchers.e2e-spec.ts
 * @description PostgreSQL contention between checkout voucher holds and existing voucher entry points.
 * @trace docs/business/promotions/vouchers.md
 * @trace docs/engineering/services/order-service.md
 */
import { randomUUID } from 'node:crypto';
import { DataSource } from 'typeorm';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { checkoutTestDatabase } from '@/common/checkout/tests/checkout-test-database.js';
import { Campaign } from '@/modules/orders/entities/campaign.entity.js';
import { MerchantCampaignBudget } from '@/modules/orders/entities/merchant-campaign-budget.entity.js';
import { UserVoucher } from '@/modules/orders/entities/user-voucher.entity.js';
import { Voucher } from '@/modules/orders/entities/voucher.entity.js';
import { VoucherReservation } from '@/modules/orders/entities/voucher-reservation.entity.js';
import { VoucherRule } from '@/modules/orders/entities/voucher-rule.entity.js';
import { VoucherUsage } from '@/modules/orders/entities/voucher-usage.entity.js';
import { UserVoucherStatus } from '@/modules/orders/enums/user-voucher-status.enum.js';
import { VoucherCategory } from '@/modules/orders/enums/voucher-category.enum.js';
import { VoucherRepository } from '@/modules/orders/repositories/voucher.repository.js';
import { CheckoutVouchersService, type CheckoutVoucherInput } from '@/modules/orders/services/checkout-vouchers.service.js';
import { VoucherCalculatorService } from '@/modules/orders/services/voucher-calculator.service.js';
import { CommitVoucherReservationUseCase } from '@/modules/orders/usecases/commit-voucher-reservation.usecase.js';
import { ReserveVouchersUseCase } from '@/modules/orders/usecases/reserve-vouchers.usecase.js';

describe('Checkout voucher contention on PostgreSQL', () => {
  const database = checkoutTestDatabase('order');
  const checkout = new CheckoutVouchersService(new VoucherCalculatorService());
  const redis = {
    reserveVouchers: vi.fn(async (orderId: string) => ({ success: true, ticketToken: `tkt_${orderId}` })),
    releaseReservation: vi.fn(async () => true),
  };
  let db: DataSource;
  let vouchers: VoucherRepository;
  let reserveLegacy: ReserveVouchersUseCase;
  let commitLegacy: CommitVoucherReservationUseCase;

  beforeAll(async () => {
    const options = database().options;
    if (options.type !== 'postgres') throw new Error('PostgreSQL required');
    const entities = [Campaign, MerchantCampaignBudget, UserVoucher, Voucher, VoucherReservation, VoucherRule, VoucherUsage];
    db = await new DataSource({ ...options, entities }).initialize();
    vouchers = new VoucherRepository(
      db.getRepository(Voucher), db.getRepository(VoucherUsage), db.getRepository(Campaign),
      db.getRepository(VoucherRule), db.getRepository(UserVoucher), db.getRepository(VoucherReservation),
      db.getRepository(MerchantCampaignBudget),
    );
    reserveLegacy = new ReserveVouchersUseCase(vouchers, redis);
    commitLegacy = new CommitVoucherReservationUseCase(vouchers, redis);
  });

  afterAll(async () => {
    if (db?.isInitialized) await db.destroy();
  });

  async function createVoucher(campaignId: string | null = null) {
    const id = randomUUID();
    const code = `V-${id}`.toUpperCase();
    const name = 'Giảm 20.000đ';
    await db.query(
      `INSERT INTO schema_order.m_voucher (id, campaign_id, code, name, voucher_type, voucher_category,
        sponsor_type, discount_value, total_quantity, valid_from, valid_to)
       VALUES ($1, $2, $3, $4, 'FIXED_AMOUNT', 'PLATFORM_DISCOUNT', 'PLATFORM', 20000, 1,
        '2000-01-01T00:00:00Z', '2099-01-01T00:00:00Z')`,
      [id, campaignId, code, name],
    );
    return { id, code, name };
  }

  function checkoutInput(voucher: { id: string; code: string; name: string }): CheckoutVoucherInput {
    return {
      orderId: randomUUID(), customerId: randomUUID(), restaurantId: randomUUID(),
      expiresAt: new Date(Date.now() + 900_000),
      quote: {
        items: [],
        selected_vouchers: [{
          voucher_id: voucher.id, code: voucher.code, name: voucher.name,
          category: VoucherCategory.PLATFORM_DISCOUNT, discount_amount: 20_000,
        }],
        subtotal: 50_000, delivery_fee: 15_000, food_discount_amount: 20_000, shipping_discount_amount: 0,
        points_requested: 0, points_used: 0, points_discount: 0, points_adjustment: null,
        final_subtotal: 30_000, final_delivery_fee: 15_000, total_amount: 45_000,
      },
    };
  }

  function legacyInput(voucherId: string) {
    return { orderId: randomUUID(), userId: randomUUID(), voucherIds: [voucherId], subtotal: 50_000, deliveryFee: 15_000 };
  }

  it('protects the last unit and its wallet row from legacy reserve and wallet updates', async () => {
    const voucher = await createVoucher();
    const input = checkoutInput(voucher);
    const wallet = await db.getRepository(UserVoucher).save({
      user_id: input.customerId, voucher_id: voucher.id, expires_at: input.expiresAt, status: UserVoucherStatus.AVAILABLE,
    });
    const snapshots = await db.transaction((tx) => checkout.hold(tx, input));
    const legacy = legacyInput(voucher.id);

    await expect(reserveLegacy.execute(legacy)).rejects.toMatchObject({ status: 409 });
    expect(redis.releaseReservation).toHaveBeenCalledWith(legacy.orderId, legacy.voucherIds, legacy.userId);
    await vouchers.updateUserVoucherStatus(input.customerId, voucher.id, UserVoucherStatus.AVAILABLE);
    await vouchers.updateUserVoucherStatus(input.customerId, voucher.id, UserVoucherStatus.USED, wallet.id);
    await expect(db.getRepository(UserVoucher).findOneByOrFail({ id: wallet.id }))
      .resolves.toMatchObject({ status: 'RESERVED' });

    await db.transaction((tx) => checkout.commit(tx, input, snapshots));
    await expect(db.getRepository(Voucher).findOneByOrFail({ id: voucher.id })).resolves.toMatchObject({ used_quantity: 1 });
    await expect(db.getRepository(VoucherUsage).countBy({ voucher_id: voucher.id })).resolves.toBe(1);
  });

  it('allows exactly one hold when checkout and legacy reserve race for the last unit', async () => {
    const voucher = await createVoucher();
    const input = checkoutInput(voucher);
    const legacy = legacyInput(voucher.id);

    const results = await Promise.allSettled([
      db.transaction((tx) => checkout.hold(tx, input)),
      reserveLegacy.execute(legacy),
    ]);

    expect(results.filter(({ status }) => status === 'fulfilled')).toHaveLength(1);
    await expect(db.getRepository(VoucherReservation).countBy({ voucher_id: voucher.id })).resolves.toBe(1);
  });

  it('preserves private campaign funding when a legacy hold on another voucher expires and then commits', async () => {
    const campaignId = randomUUID();
    await db.query(
      `INSERT INTO schema_order.m_campaign (id, code, name, sponsor_type, total_budget_amount, start_time, end_time)
       VALUES ($1, $2, 'Campaign', 'PLATFORM', 20000, '2000-01-01T00:00:00Z', '2099-01-01T00:00:00Z')`,
      [campaignId, campaignId],
    );
    const legacyVoucher = await createVoucher(campaignId);
    const checkoutVoucher = await createVoucher(campaignId);
    const legacy = legacyInput(legacyVoucher.id);
    await reserveLegacy.execute(legacy);
    await db.query(`UPDATE schema_order.t_voucher_reservation SET reserved_until = CURRENT_TIMESTAMP - INTERVAL '1 second'
      WHERE order_id = $1`, [legacy.orderId]);
    const input = checkoutInput(checkoutVoucher);
    const snapshots = await db.transaction((tx) => checkout.hold(tx, input));

    await expect(commitLegacy.execute({
      orderId: legacy.orderId, customerId: legacy.userId, restaurantId: input.restaurantId,
    })).rejects.toMatchObject({ status: 409 });
    await expect(db.getRepository(Voucher).findOneByOrFail({ id: legacyVoucher.id }))
      .resolves.toMatchObject({ used_quantity: 0 });
    await db.transaction((tx) => checkout.commit(tx, input, snapshots));
    await expect(db.getRepository(Campaign).findOneByOrFail({ id: campaignId }))
      .resolves.toMatchObject({ current_spent_amount: '20000.00' });
  });

  it('charges two restaurants sharing a campaign only for their own pending holds', async () => {
    const campaignId = randomUUID();
    await db.query(
      `INSERT INTO schema_order.m_campaign (id, code, name, sponsor_type, total_budget_amount,
        platform_share_ratio, merchant_share_ratio, start_time, end_time)
       VALUES ($1, $2, 'Co-funded', 'CO_FUNDED', 100000, 70, 30, '2000-01-01T00:00:00Z', '2099-01-01T00:00:00Z')`,
      [campaignId, campaignId],
    );
    const restaurantA = randomUUID();
    const restaurantB = randomUUID();
    await db.query(
      `INSERT INTO schema_order.m_merchant_campaign_budget (campaign_id, restaurant_id, merchant_budget_cap)
       VALUES ($1, $2, 6000), ($1, $3, 6000)`,
      [campaignId, restaurantA, restaurantB],
    );
    const first = checkoutInput(await createVoucher(campaignId));
    first.restaurantId = restaurantA;
    await db.transaction((tx) => checkout.hold(tx, first));

    const legacyVoucher = await createVoucher(campaignId);
    const legacy = { ...legacyInput(legacyVoucher.id), restaurantId: restaurantB };
    await expect(reserveLegacy.execute({ ...legacy, orderId: randomUUID(), restaurantId: restaurantA }))
      .rejects.toMatchObject({ status: 409 });
    await expect(reserveLegacy.execute(legacy)).resolves.toMatchObject({ success: true });
    await expect(db.getRepository(VoucherReservation).findOneByOrFail({ order_id: legacy.orderId }))
      .resolves.toMatchObject({
        checkout_restaurant_id: restaurantB,
        checkout_campaign_id: campaignId,
        checkout_merchant_funded: '6000.00',
      });

    await db.transaction((tx) => checkout.release(tx, first));
    const second = checkoutInput(await createVoucher(campaignId));
    second.restaurantId = restaurantA;
    const snapshots = await db.transaction((tx) => checkout.hold(tx, second));
    const overBudget = checkoutInput(await createVoucher(campaignId));
    overBudget.restaurantId = restaurantB;
    await expect(db.transaction((tx) => checkout.hold(tx, overBudget))).rejects.toMatchObject({ status: 422 });

    await commitLegacy.execute({ orderId: legacy.orderId, customerId: legacy.userId });
    await db.transaction((tx) => checkout.commit(tx, second, snapshots));
    for (const restaurantId of [restaurantA, restaurantB]) {
      await expect(db.getRepository(MerchantCampaignBudget).findOneByOrFail({
        restaurant_id: restaurantId, campaign_id: campaignId,
      })).resolves.toMatchObject({ current_spent_amount: '6000.00' });
    }
  });
});
