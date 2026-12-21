/**
 * @file checkout-quote.spec.ts
 * @description Kiểm thử báo giá checkout từ thực đơn, phí giao, voucher và điểm hiện hành.
 * @trace docs/business/ordering/checkout.md
 * @trace docs/business/promotions/loyalty.md
 * @trace docs/engineering/services/order-service.md # 4. API đơn và ưu đãi
 */

import { ConfigService } from '@nestjs/config';
import { Test, type TestingModule } from '@nestjs/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CheckoutQuoteDto } from '@/modules/orders/dto/checkout-quote.dto.js';
import { PaymentMethod } from '@/modules/orders/dto/create-order.dto.js';
import type { Voucher } from '@/modules/orders/entities/voucher.entity.js';
import { DistributionType } from '@/modules/orders/enums/distribution-type.enum.js';
import { RuleType } from '@/modules/orders/enums/rule-type.enum.js';
import { VoucherCategory } from '@/modules/orders/enums/voucher-category.enum.js';
import { VoucherSponsor } from '@/modules/orders/enums/voucher-sponsor.enum.js';
import { VoucherType } from '@/modules/orders/enums/voucher-type.enum.js';
import { OrderReadRepository } from '@/modules/orders/repositories/order.read.repository.js';
import { VoucherRepository } from '@/modules/orders/repositories/voucher.repository.js';
import { CheckoutSourcesService } from '@/modules/orders/services/checkout-sources.service.js';
import { VoucherCalculatorService } from '@/modules/orders/services/voucher-calculator.service.js';
import { VoucherRuleEvaluatorService } from '@/modules/orders/services/voucher-rule-evaluator.service.js';
import { CheckoutQuoteUseCase } from '@/modules/orders/usecases/checkout-quote.usecase.js';
import { EvaluateVoucherSelectionUseCase } from '@/modules/orders/usecases/evaluate-voucher-selection.usecase.js';

const CUSTOMER_ID = '11111111-1111-4111-a111-111111111111';
const RESTAURANT_ID = '22222222-2222-4222-a222-222222222222';
const MENU_ITEM_ID = '33333333-3333-4333-a333-333333333333';
const FOOD_VOUCHER_ID = '44444444-4444-4444-a444-444444444444';
const SHIPPING_VOUCHER_ID = '55555555-5555-4555-a555-555555555555';
const OTHER_VOUCHER_ID = '66666666-6666-4666-a666-666666666666';
const SERVICES = {
  restaurantUrl: 'http://restaurant.test',
  adminUrl: 'http://admin.test',
  userUrl: 'http://user.test',
};
const STATUS_URL = `${SERVICES.restaurantUrl}/internal/restaurants/${RESTAURANT_ID}/operating-status`;
const MENU_URL = `${SERVICES.restaurantUrl}/internal/restaurants/menu-items?restaurantIds=${RESTAURANT_ID}`;
const FEE_URL = `${SERVICES.adminUrl}/internal/checkout/delivery-fee`;
const LOYALTY_URL = `${SERVICES.userUrl}/internal/loyalty/checkout/${CUSTOMER_ID}`;

const MENU_ITEM = {
  id: MENU_ITEM_ID,
  restaurant_id: RESTAURANT_ID,
  category_id: 'pho',
  category: { id: 'pho', name: 'Món nước' },
  name: 'Phở bò',
  price: '45000.00',
  is_available: true,
  options: [{
    id: 'topping',
    name: 'Món thêm',
    required: false,
    max_choices: 1,
    choices: [{ id: 'egg', name: 'Trứng', price: 5000 }],
  }],
};
const QUOTE_INPUT: CheckoutQuoteDto = {
  restaurant_id: RESTAURANT_ID,
  delivery_address: '12 Nguyễn Huệ, TP. Hồ Chí Minh',
  payment_method: PaymentMethod.CASH,
  items: [{
    menu_item_id: MENU_ITEM_ID,
    quantity: 2,
    selected_modifiers: [{ group_id: 'topping', choice_id: 'egg' }],
  }],
};

function makeVoucher(overrides: Partial<Voucher> = {}): Voucher {
  return {
    id: FOOD_VOUCHER_ID,
    campaign_id: null,
    code: 'PHO20K',
    name: 'Giảm món 20.000đ',
    description: null,
    voucher_type: VoucherType.FIXED_AMOUNT,
    voucher_category: VoucherCategory.PLATFORM_DISCOUNT,
    distribution_type: DistributionType.PROMO_CODE,
    sponsor_type: VoucherSponsor.PLATFORM,
    restaurant_id: null,
    target_restaurant_id: null,
    discount_value: 20000,
    max_discount_amount: null,
    min_order_amount: 0,
    total_quantity: 100,
    claimed_quantity: 0,
    used_quantity: 0,
    max_claims_per_user: 1,
    max_usage_per_user: 1,
    valid_from: new Date('2000-01-01T00:00:00Z'),
    valid_to: new Date('2099-01-01T00:00:00Z'),
    start_hour: null,
    end_hour: null,
    is_active: true,
    is_deleted: false,
    created_at: new Date('2000-01-01T00:00:00Z'),
    updated_at: new Date('2000-01-01T00:00:00Z'),
    usages: [],
    ...overrides,
  };
}

function makeVoucherWithRule(ruleType: RuleType, rulePayload: Record<string, unknown>): Voucher {
  const voucher = makeVoucher();
  voucher.rules = [{
    id: '77777777-7777-4777-a777-777777777777',
    voucher_id: voucher.id,
    rule_type: ruleType,
    operator: 'EQUALS',
    rule_payload: rulePayload,
    error_message: 'Tài khoản không đủ điều kiện áp dụng',
    created_at: voucher.created_at,
    voucher,
  }];
  return voucher;
}

describe('CheckoutQuoteUseCase', () => {
  const upstreamResponses = new Map<string, Response>();
  const fetchMock = vi.fn<typeof fetch>();
  const voucherRepo = {
    findByIds: vi.fn<VoucherRepository['findByIds']>(),
    getUserVouchers: vi.fn<VoucherRepository['getUserVouchers']>(),
    countUserUsage: vi.fn<VoucherRepository['countUserUsage']>(),
    countUserActiveReservations: vi.fn<VoucherRepository['countUserActiveReservations']>(),
  };
  const orderReadRepo = {
    findLastOrderDate: vi.fn<OrderReadRepository['findLastOrderDate']>(),
  };
  let testingModule: TestingModule;
  let quote: CheckoutQuoteUseCase;

  function expectUpstreamReads(urls: string[]) {
    const requests = fetchMock.mock.calls.map(([input, init]) => new Request(input, init));
    expect(requests.map(({ method, url }) => `${method} ${url}`).sort())
      .toEqual(urls.map((url) => `GET ${url}`).sort());
  }

  beforeEach(async () => {
    vi.resetAllMocks();
    voucherRepo.findByIds.mockResolvedValue([]);
    voucherRepo.getUserVouchers.mockResolvedValue([]);
    voucherRepo.countUserUsage.mockResolvedValue(0);
    voucherRepo.countUserActiveReservations.mockResolvedValue(0);
    orderReadRepo.findLastOrderDate.mockResolvedValue(null);

    upstreamResponses.clear();
    upstreamResponses.set(STATUS_URL, Response.json({ isOpen: true }));
    upstreamResponses.set(MENU_URL, Response.json([MENU_ITEM]));
    upstreamResponses.set(FEE_URL, Response.json({ delivery_fee: 15000 }));
    upstreamResponses.set(LOYALTY_URL, Response.json({ available_points: 6000, tier: 'GOLD' }));
    fetchMock.mockImplementation(async (input, init) => {
      const request = new Request(input, init);
      const response = upstreamResponses.get(request.url);
      if (request.method !== 'GET' || !response) {
        throw new Error(`Unexpected HTTP request ${request.method} ${request.url}`);
      }
      return response.clone();
    });
    vi.stubGlobal('fetch', fetchMock);

    const config = new ConfigService({ services: SERVICES });
    testingModule = await Test.createTestingModule({
      providers: [
        { provide: VoucherRepository, useValue: voucherRepo },
        { provide: OrderReadRepository, useValue: orderReadRepo },
      ],
    }).compile();
    const vouchers = testingModule.get(VoucherRepository);
    const orders = testingModule.get(OrderReadRepository);
    const evaluator = new EvaluateVoucherSelectionUseCase(
      vouchers,
      new VoucherCalculatorService(),
      new VoucherRuleEvaluatorService(vouchers, orders, config),
    );
    quote = new CheckoutQuoteUseCase(new CheckoutSourcesService(config), evaluator);
  });

  afterEach(async () => {
    vi.unstubAllGlobals();
    await testingModule?.close();
  });

  describe('Happy Path', () => {
    it.each([
      { shippingDiscount: 0, finalFee: 15000, total: 55000 },
      { shippingDiscount: 5000, finalFee: 10000, total: 50000 },
    ])('tính trần điểm trên tiền món sau voucher, với giảm phí giao $shippingDiscount', async ({
      shippingDiscount, finalFee, total,
    }) => {
      const vouchers = [makeVoucher()];
      if (shippingDiscount > 0) {
        vouchers.push(makeVoucher({
          id: SHIPPING_VOUCHER_ID,
          code: 'SHIP5K',
          name: 'Giảm giao 5.000đ',
          voucher_category: VoucherCategory.FREE_SHIPPING,
          discount_value: shippingDiscount,
        }));
      }
      const voucherIds = vouchers.map(({ id }) => id);
      voucherRepo.findByIds.mockResolvedValue(vouchers);

      const result = await quote.execute(CUSTOMER_ID, { ...QUOTE_INPUT, voucher_ids: voucherIds, points_to_use: 5000 });

      expect(result).toMatchObject({
        items: [{
          menu_item_id: MENU_ITEM_ID,
          name: MENU_ITEM.name,
          quantity: 2,
          unit_price: 50000,
          line_total: 100000,
          selected_modifiers: [{ group_id: 'topping', choice_id: 'egg', price: 5000 }],
        }],
        subtotal: 100000,
        delivery_fee: 15000,
        food_discount_amount: 20000,
        shipping_discount_amount: shippingDiscount,
        points_requested: 5000,
        points_used: 4000,
        points_discount: 40000,
        points_adjustment: { code: 'FOOD_LIMIT', message: expect.stringMatching(/\S/) },
        final_subtotal: 40000,
        final_delivery_fee: finalFee,
        total_amount: total,
      });
      expect(result.selected_vouchers.map(({ voucher_id }) => voucher_id)).toEqual(voucherIds);
      expect(voucherRepo.findByIds).toHaveBeenCalledExactlyOnceWith(voucherIds);
      expect(orderReadRepo.findLastOrderDate).not.toHaveBeenCalled();
      expectUpstreamReads([STATUS_URL, MENU_URL, FEE_URL, LOYALTY_URL]);
    });

    it('xét danh mục theo tên từ quán kể cả khi tên món không chứa tên danh mục', async () => {
      voucherRepo.findByIds.mockResolvedValue([makeVoucherWithRule(RuleType.MENU_CATEGORY, { categories: ['Món nước'] })]);
      const result = await quote.execute(CUSTOMER_ID, { ...QUOTE_INPUT, voucher_ids: [FOOD_VOUCHER_ID] });
      expect(result.food_discount_amount).toBe(20000);
    });

    it('dùng ngày đơn gần nhất để phân biệt khách mới và khách quay lại', async () => {
      const input = { ...QUOTE_INPUT, voucher_ids: [FOOD_VOUCHER_ID] };
      voucherRepo.findByIds.mockResolvedValue([makeVoucherWithRule(RuleType.USER_SEGMENT, { segment: 'FIRST_ORDER' })]);
      await expect(quote.execute(CUSTOMER_ID, input)).resolves.toMatchObject({ food_discount_amount: 20000 });
      orderReadRepo.findLastOrderDate.mockResolvedValue(new Date(Date.now() - 31 * 86400000));
      await expect(quote.execute(CUSTOMER_ID, input)).rejects.toMatchObject({ status: 422 });
      voucherRepo.findByIds.mockResolvedValue([makeVoucherWithRule(RuleType.USER_SEGMENT, { segment: 'CHURN_USER' })]);
      await expect(quote.execute(CUSTOMER_ID, input)).resolves.toMatchObject({ food_discount_amount: 20000 });
    });

    it.each([0, 100])('đọc hạng một lần cho voucher yêu cầu GOLD với %i điểm yêu cầu', async (points) => {
      voucherRepo.findByIds.mockResolvedValue([makeVoucherWithRule(RuleType.USER_SEGMENT, { tiers: ['GOLD'] })]);

      const result = await quote.execute(CUSTOMER_ID, {
        ...QUOTE_INPUT, voucher_ids: [FOOD_VOUCHER_ID], points_to_use: points,
      });

      expect(result).toMatchObject({ food_discount_amount: 20000, points_used: points });
      expect(orderReadRepo.findLastOrderDate).not.toHaveBeenCalled();
      expectUpstreamReads([STATUS_URL, MENU_URL, FEE_URL, LOYALTY_URL]);
    });

    it('áp voucher theo bán kính khi tọa độ giao nằm trong phạm vi', async () => {
      voucherRepo.findByIds.mockResolvedValue([makeVoucherWithRule(RuleType.GEO_FENCE, {
        max_radius_km: 1, center_lat: 10.775, center_lng: 106.700,
      })]);

      await expect(quote.execute(CUSTOMER_ID, {
        ...QUOTE_INPUT, voucher_ids: [FOOD_VOUCHER_ID], delivery_lat: 10.776, delivery_lng: 106.701,
      })).resolves.toMatchObject({ food_discount_amount: 20000 });
      expectUpstreamReads([STATUS_URL, MENU_URL, FEE_URL]);
    });
  });

  describe('Edge Cases', () => {
    it('chấp nhận phí giao 0đ và bỏ qua nguồn không cần khi không dùng ưu đãi', async () => {
      upstreamResponses.set(FEE_URL, Response.json({ delivery_fee: 0 }));

      await expect(quote.execute(CUSTOMER_ID, QUOTE_INPUT)).resolves.toMatchObject({
        selected_vouchers: [],
        points_requested: 0,
        points_used: 0,
        points_adjustment: null,
        final_delivery_fee: 0,
        total_amount: 100000,
      });

      expectUpstreamReads([STATUS_URL, MENU_URL, FEE_URL]);
      expect(voucherRepo.findByIds).not.toHaveBeenCalled();
      expect(voucherRepo.getUserVouchers).not.toHaveBeenCalled();
      expect(orderReadRepo.findLastOrderDate).not.toHaveBeenCalled();
    });

    it.each([
      { label: 'số dư dưới tối thiểu', price: 100000, balance: 99, requested: 100, used: 0, code: 'BELOW_MINIMUM' },
      { label: 'yêu cầu dưới tối thiểu', price: 100000, balance: 6000, requested: 99, used: 0, code: 'BELOW_MINIMUM' },
      { label: 'trần thấp hơn giá trị 100 điểm', price: 1800, balance: 6000, requested: 100, used: 0, code: 'BELOW_MINIMUM' },
      { label: 'trần bằng giá trị 100 điểm', price: 2000, balance: 6000, requested: 100, used: 100, code: null },
      { label: 'yêu cầu thấp hơn số dư và trần', price: 100000, balance: 6000, requested: 105, used: 105, code: null },
      { label: 'số dư thấp hơn yêu cầu và trần', price: 100000, balance: 123, requested: 5000, used: 123, code: 'BALANCE_LIMIT' },
    ])('dùng $used điểm khi $label', async ({ price, balance, requested, used, code }) => {
      upstreamResponses.set(MENU_URL, Response.json([{ ...MENU_ITEM, price, options: [] }]));
      upstreamResponses.set(LOYALTY_URL, Response.json({ available_points: balance, tier: 'GOLD' }));

      const result = await quote.execute(CUSTOMER_ID, {
        ...QUOTE_INPUT,
        items: [{ menu_item_id: MENU_ITEM_ID, quantity: 1 }],
        points_to_use: requested,
      });

      expect(result).toMatchObject({
        points_requested: requested,
        points_used: used,
        points_discount: used * 10,
        points_adjustment: code === null ? null : { code, message: expect.stringMatching(/\S/) },
        total_amount: price - used * 10 + 15000,
      });
      if (used === 0) {
        const reason = requested < 100 ? 'đã chọn 99 điểm' : balance < 100 ? 'còn 99 điểm' : 'tối đa 90 điểm';
        expect(result.points_adjustment?.message).toContain(reason);
      }
      const urls = [STATUS_URL, MENU_URL, FEE_URL];
      if (requested >= 100) urls.push(LOYALTY_URL);
      expectUpstreamReads(urls);
    });
  });

  describe('Error & Rejection Flows', () => {
    it.each([
      { label: 'không tìm thấy mã', vouchers: [makeVoucher()] },
      {
        label: 'hai mã cùng nhóm',
        vouchers: [makeVoucher(), makeVoucher({ id: OTHER_VOUCHER_ID, code: 'PHO15K', discount_value: 15000 })],
      },
      {
        label: 'mã hết lượt',
        vouchers: [makeVoucher(), makeVoucher({ id: OTHER_VOUCHER_ID, code: 'PHO15K', used_quantity: 100 })],
      },
    ])('trả VOUCHER_UNAVAILABLE khi $label', async ({ vouchers }) => {
      voucherRepo.findByIds.mockResolvedValue(vouchers);

      await expect(quote.execute(CUSTOMER_ID, { ...QUOTE_INPUT, voucher_ids: [FOOD_VOUCHER_ID, OTHER_VOUCHER_ID] }))
        .rejects.toMatchObject({
          status: 422,
          response: { errorCode: 'VOUCHER_UNAVAILABLE', errors: [{ voucher_id: OTHER_VOUCHER_ID }] },
        });
    });

    it('trả VOUCHER_UNAVAILABLE khi voucher bán kính thiếu tọa độ giao', async () => {
      voucherRepo.findByIds.mockResolvedValue([makeVoucherWithRule(RuleType.GEO_FENCE, {
        max_radius_km: 1, center_lat: 10.775, center_lng: 106.700,
      })]);

      await expect(quote.execute(CUSTOMER_ID, { ...QUOTE_INPUT, voucher_ids: [FOOD_VOUCHER_ID] }))
        .rejects.toMatchObject({
          status: 422,
          response: { errorCode: 'VOUCHER_UNAVAILABLE', message: expect.stringContaining('tọa độ giao hàng') },
        });
    });

    it('trả 503 khi lịch sử cần cho voucher khách mới không đọc được', async () => {
      voucherRepo.findByIds.mockResolvedValue([makeVoucherWithRule(RuleType.USER_SEGMENT, { segment: 'FIRST_ORDER' })]);
      const cause = new Error('DB unavailable');
      orderReadRepo.findLastOrderDate.mockRejectedValue(cause);

      await expect(quote.execute(CUSTOMER_ID, { ...QUOTE_INPUT, voucher_ids: [FOOD_VOUCHER_ID] }))
        .rejects.toMatchObject({ status: 503, response: { errorCode: 'VOUCHER_CHECK_FAILED' }, cause });
      expect(orderReadRepo.findLastOrderDate).toHaveBeenCalledExactlyOnceWith(CUSTOMER_ID);
    });

    it('trả 503 khi kho voucher không đọc được mã đã chọn', async () => {
      const cause = new Error('DB unavailable');
      voucherRepo.findByIds.mockRejectedValue(cause);

      await expect(quote.execute(CUSTOMER_ID, { ...QUOTE_INPUT, voucher_ids: [FOOD_VOUCHER_ID] }))
        .rejects.toMatchObject({ status: 503, response: { errorCode: 'VOUCHER_CHECK_FAILED' }, cause });
    });

    it.each([
      { label: 'trạng thái quán sai cấu trúc', url: STATUS_URL, errorCode: 'RESTAURANT_UNAVAILABLE', payload: { isOpen: 'true' } },
      { label: 'thực đơn sai cấu trúc', url: MENU_URL, errorCode: 'MENU_UNAVAILABLE', payload: { items: [MENU_ITEM] } },
      { label: 'phí giao âm', url: FEE_URL, errorCode: 'FEE_UNAVAILABLE', payload: { delivery_fee: -1 } },
      {
        label: 'điểm khả dụng sai cấu trúc',
        url: LOYALTY_URL,
        errorCode: 'LOYALTY_UNAVAILABLE',
        payload: { available_points: '6000', tier: 'GOLD' },
      },
    ])('trả 503 khi $label', async ({ url, payload, errorCode }) => {
      upstreamResponses.set(url, Response.json(payload));

      await expect(quote.execute(CUSTOMER_ID, { ...QUOTE_INPUT, points_to_use: 100 }))
        .rejects.toMatchObject({ status: 503, response: { errorCode } });
    });

    it('trả 503 khi không kết nối được tới nguồn phí giao', async () => {
      upstreamResponses.delete(FEE_URL);

      await expect(quote.execute(CUSTOMER_ID, QUOTE_INPUT)).rejects.toMatchObject({
        status: 503, response: { errorCode: 'FEE_UNAVAILABLE' },
      });
    });

    it('trả 422 khi nhà hàng đóng cửa', async () => {
      upstreamResponses.set(STATUS_URL, Response.json({ isOpen: false }));

      await expect(quote.execute(CUSTOMER_ID, QUOTE_INPUT)).rejects.toMatchObject({
        status: 422, response: { errorCode: 'RESTAURANT_CLOSED' },
      });
    });
  });
});
