/**
 * @file checkout-vouchers.spec.ts
 * @description Giữ, chốt và nhả voucher theo kết quả thanh toán của lần đặt.
 * @trace docs/business/promotions/vouchers.md
 * @trace docs/engineering/services/order-service.md
 */
import { UnprocessableEntityException } from '@nestjs/common';
import { DataSource, EntityManager } from 'typeorm';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Campaign } from '@/modules/orders/entities/campaign.entity.js';
import { MerchantCampaignBudget } from '@/modules/orders/entities/merchant-campaign-budget.entity.js';
import { UserVoucher } from '@/modules/orders/entities/user-voucher.entity.js';
import { Voucher } from '@/modules/orders/entities/voucher.entity.js';
import { VoucherUsage } from '@/modules/orders/entities/voucher-usage.entity.js';
import { CampaignSponsor } from '@/modules/orders/enums/campaign-sponsor.enum.js';
import { VoucherCategory } from '@/modules/orders/enums/voucher-category.enum.js';
import { VoucherSponsor } from '@/modules/orders/enums/voucher-sponsor.enum.js';
import {
  CheckoutVouchersService, type CheckoutVoucherInput,
} from '@/modules/orders/services/checkout-vouchers.service.js';
import { VoucherCalculatorService } from '@/modules/orders/services/voucher-calculator.service.js';

const ORDER = 'c0000000-0000-4000-8000-000000000001';
const CUSTOMER = 'c0000000-0000-4000-8000-000000000002';
const RESTAURANT = 'c0000000-0000-4000-8000-000000000003';
const VOUCHER = 'c0000000-0000-4000-8000-000000000004';
const CAMPAIGN = 'c0000000-0000-4000-8000-000000000005';
const WALLET = 'c0000000-0000-4000-8000-000000000006';
const RESERVATION = 'c0000000-0000-4000-8000-000000000007';

const selection = {
  voucher_id: VOUCHER,
  code: 'MEAL200',
  name: 'Ưu đãi tiền món',
  category: VoucherCategory.PLATFORM_DISCOUNT,
  discount_amount: 200,
};
const input: CheckoutVoucherInput = {
  orderId: ORDER,
  customerId: CUSTOMER,
  restaurantId: RESTAURANT,
  expiresAt: new Date('2026-01-01T12:00:00Z'),
  quote: {
    items: [],
    subtotal: 1_000,
    delivery_fee: 100,
    selected_vouchers: [selection],
    food_discount_amount: 200,
    shipping_discount_amount: 0,
    points_requested: 0,
    points_used: 0,
    points_discount: 0,
    points_adjustment: null,
    final_subtotal: 800,
    final_delivery_fee: 100,
    total_amount: 900,
  },
};
const voucher = {
  id: VOUCHER,
  code: selection.code,
  name: selection.name,
  voucher_category: selection.category,
  sponsor_type: VoucherSponsor.PLATFORM,
  is_active: true,
  is_deleted: false,
  restaurant_id: null,
  target_restaurant_id: null,
  campaign_id: CAMPAIGN,
  valid_from: new Date('2000-01-01T00:00:00Z'),
  valid_to: new Date('2099-01-01T00:00:00Z'),
  start_hour: null,
  end_hour: null,
  min_order_amount: '900.00',
  used_quantity: 1,
  total_quantity: 3,
  max_usage_per_user: 2,
};
const campaign = {
  id: CAMPAIGN,
  sponsor_type: CampaignSponsor.CO_FUNDED,
  platform_share_ratio: '60.00',
  merchant_share_ratio: '30.00',
  partner_share_ratio: '10.00',
  current_spent_amount: '100.00',
  total_budget_amount: '400.00',
  start_time: voucher.valid_from,
  end_time: voucher.valid_to,
  emergency_killed: false,
};
const budget = {
  campaign_id: CAMPAIGN,
  restaurant_id: RESTAURANT,
  is_active: true,
  merchant_budget_cap: '150.00',
  current_spent_amount: '20.00',
};
const counts = { held: 1, user_held: 0, user_used: 1 };
const reserved = { campaign_amount: '100.00', merchant_amount: '70.00' };
const snapshot = {
  ...selection,
  sponsor_type: VoucherSponsor.PLATFORM,
  platform_funded: 120,
  merchant_funded: 60,
  partner_funded: 20,
};
const held = {
  id: RESERVATION,
  status: 'CHECKOUT_HELD',
  voucher_id: VOUCHER,
  user_voucher_id: WALLET,
  discount_amount: '200.00',
  checkout_campaign_id: CAMPAIGN,
  checkout_merchant_funded: '60.00',
};

describe('CheckoutVouchersService', () => {
  const service = new CheckoutVouchersService(new VoucherCalculatorService());
  const dataSource = new DataSource({ type: 'postgres' });
  const queryRunner = dataSource.createQueryRunner();
  const tx = new EntityManager(dataSource, queryRunner);
  const query = vi.spyOn(tx, 'query');
  const insert = vi.spyOn(tx, 'insert');
  const update = vi.spyOn(tx, 'update');
  const increment = vi.spyOn(tx, 'increment');

  beforeEach(() => {
    vi.resetAllMocks();
    Object.assign(queryRunner, { isTransactionActive: true });
    insert.mockResolvedValue({ identifiers: [], generatedMaps: [], raw: [] });
    update.mockResolvedValue({ affected: 1, generatedMaps: [], raw: [] });
    increment.mockResolvedValue({ affected: 1, generatedMaps: [], raw: [] });
  });

  function prepareHold(overrides: {
    voucher?: typeof voucher;
    campaign?: typeof campaign;
    counts?: typeof counts;
    reserved?: typeof reserved;
    walletIds?: Array<{ id: string }>;
  } = {}): void {
    query
      .mockResolvedValueOnce([overrides.voucher ?? voucher])
      .mockResolvedValueOnce([overrides.campaign ?? campaign])
      .mockResolvedValueOnce([budget])
      .mockResolvedValueOnce([overrides.counts ?? counts])
      .mockResolvedValueOnce([overrides.reserved ?? reserved])
      .mockResolvedValueOnce(overrides.walletIds ?? [{ id: WALLET }])
      .mockResolvedValueOnce([]);
  }

  describe('Happy path', () => {
    it('holds the exact quoted discount and retains the funding split at both budget limits', async () => {
      prepareHold();

      await expect(service.hold(tx, input)).resolves.toEqual([snapshot]);
      expect(insert).not.toHaveBeenCalled();
      expect(increment).not.toHaveBeenCalled();
      expect(update).toHaveBeenCalledExactlyOnceWith(UserVoucher, WALLET, { status: 'RESERVED' });
      expect(query).toHaveBeenNthCalledWith(7, expect.stringContaining("'infinity'::timestamptz"), [
        ORDER, VOUCHER, CUSTOMER, WALLET, 'CHECKOUT_HELD', 200, CAMPAIGN, 60, RESTAURANT,
      ]);
    });

    it('posts the held amounts once even when the campaign ratios later change', async () => {
      query.mockResolvedValueOnce([voucher]).mockResolvedValueOnce([held]).mockResolvedValueOnce([
        { ...campaign, platform_share_ratio: '100.00', merchant_share_ratio: '0.00', emergency_killed: true },
      ]).mockResolvedValueOnce([]);

      await service.commit(tx, input, [snapshot]);

      expect(increment.mock.calls).toEqual([
        [Voucher, { id: VOUCHER }, 'used_quantity', 1],
        [Campaign, { id: CAMPAIGN }, 'current_spent_amount', 200],
        [MerchantCampaignBudget, { campaign_id: CAMPAIGN, restaurant_id: RESTAURANT }, 'current_spent_amount', 60],
      ]);
      expect(insert).toHaveBeenCalledExactlyOnceWith(VoucherUsage, {
        order_id: ORDER,
        customer_id: CUSTOMER,
        restaurant_id: RESTAURANT,
        voucher_id: VOUCHER,
        campaign_id: CAMPAIGN,
        discount_amount: 200,
        platform_funded_amount: 120,
        merchant_funded_amount: 60,
        partner_funded_amount: 20,
        status: 'APPLIED',
      });
      expect(update).toHaveBeenCalledWith(
        UserVoucher, { id: WALLET, user_id: CUSTOMER, voucher_id: VOUCHER, status: 'RESERVED' },
        { status: 'USED', used_at: expect.any(Date) },
      );
      expect(query).toHaveBeenLastCalledWith(expect.stringContaining('SET status = $1'), ['COMMITTED', RESERVATION]);

      query.mockResolvedValueOnce([voucher]).mockResolvedValueOnce([{ ...held, status: 'COMMITTED' }]);
      await service.commit(tx, input, [snapshot]);
      expect(increment).toHaveBeenCalledTimes(3);
      expect(insert).toHaveBeenCalledOnce();
      expect(update).toHaveBeenCalledOnce();
    });
  });

  describe('Edges', () => {
    it('leaves a checkout without selected vouchers outside the reservation tables', async () => {
      const withoutVoucher = { ...input, quote: { ...input.quote, selected_vouchers: [] } };

      await expect(service.hold(tx, withoutVoucher)).resolves.toEqual([]);
      await service.commit(tx, withoutVoucher, []);
      await service.release(tx, withoutVoucher);
      expect(query).not.toHaveBeenCalled();
    });

    it('releases only the held wallet record and can repeat the release', async () => {
      query.mockResolvedValueOnce([voucher]).mockResolvedValueOnce([held]).mockResolvedValueOnce([])
        .mockResolvedValueOnce([voucher]).mockResolvedValueOnce([{ ...held, status: 'RELEASED' }]);

      await service.release(tx, input);
      await service.release(tx, input);

      expect(update).toHaveBeenCalledExactlyOnceWith(
        UserVoucher, { id: WALLET, user_id: CUSTOMER, voucher_id: VOUCHER, status: 'RESERVED' },
        { status: 'AVAILABLE', used_at: null },
      );
      expect(query).toHaveBeenNthCalledWith(3, expect.stringContaining('SET status = $1'), ['RELEASED', RESERVATION]);
      expect(increment).not.toHaveBeenCalled();
      expect(insert).not.toHaveBeenCalled();
    });

    it('holds an applicable voucher even when the customer has no claim to reserve', async () => {
      prepareHold({ walletIds: [] });

      await expect(service.hold(tx, input)).resolves.toEqual([snapshot]);
      expect(update).not.toHaveBeenCalled();
      expect(query).toHaveBeenLastCalledWith(expect.stringContaining('INSERT'), [
        ORDER, VOUCHER, CUSTOMER, null, 'CHECKOUT_HELD', 200, CAMPAIGN, 60, RESTAURANT,
      ]);
    });
  });

  describe('Rejections', () => {
    it.each([
      { counts: { ...counts, held: 2 } },
      { counts: { ...counts, user_held: 1 } },
      { reserved: { ...reserved, campaign_amount: '100.01' } },
      { reserved: { ...reserved, merchant_amount: '70.01' } },
      { voucher: { ...voucher, is_active: false } },
      { campaign: { ...campaign, emergency_killed: true } },
    ])('rejects a quote when its voucher capacity or eligibility has changed ($counts $reserved $voucher $campaign)',
      async (overrides) => {
        prepareHold(overrides);

        await expect(service.hold(tx, input)).rejects.toBeInstanceOf(UnprocessableEntityException);
        expect(query.mock.calls.some(([sql]) => String(sql).includes('INSERT'))).toBe(false);
        expect(update).not.toHaveBeenCalled();
      },
    );

    it('cannot commit a definitively released hold', async () => {
      query.mockResolvedValueOnce([voucher]).mockResolvedValueOnce([{ ...held, status: 'RELEASED' }]);

      await expect(service.commit(tx, input, [snapshot])).rejects.toThrow('hold has been released');
      expect(increment).not.toHaveBeenCalled();
      expect(insert).not.toHaveBeenCalled();
    });

    it('propagates persistence errors to the transaction owner', async () => {
      const error = new Error('Database unavailable');
      query.mockRejectedValueOnce(error);

      await expect(service.hold(tx, input)).rejects.toBe(error);
    });

    it('requires an active transaction before taking voucher locks', async () => {
      Object.assign(queryRunner, { isTransactionActive: false });

      await expect(service.hold(tx, input)).rejects.toThrow('require an active transaction');
      expect(query).not.toHaveBeenCalled();
    });
  });
});
