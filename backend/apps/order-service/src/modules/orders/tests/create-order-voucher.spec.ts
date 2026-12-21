/**
 * @file create-order-voucher.spec.ts
 * @description Unit tests for Server-Authoritative Voucher Integration in CreateOrderUseCase,
 *   EvaluateVoucherSelectionUseCase, VoucherRuleEvaluatorService, ManageVouchersUseCase, and UpdateOrderStatusUseCase.
 * @trace docs/business/promotions/vouchers.md
 * @trace docs/engineering/services/order-service.md
 */

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { BadRequestException, ForbiddenException } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import { CreateOrderUseCase } from '@/modules/orders/usecases/create-order.usecase.js';
import { EvaluateVoucherSelectionUseCase } from '@/modules/orders/usecases/evaluate-voucher-selection.usecase.js';
import { UpdateOrderStatusUseCase } from '@/modules/orders/usecases/update-order-status.usecase.js';
import { ManageVouchersUseCase } from '@/modules/orders/usecases/manage-vouchers.usecase.js';
import { VoucherRuleEvaluatorService } from '@/modules/orders/services/voucher-rule-evaluator.service.js';
import { VoucherCalculatorService } from '@/modules/orders/services/voucher-calculator.service.js';
import { VoucherCategory } from '@/modules/orders/enums/voucher-category.enum.js';
import { VoucherType } from '@/modules/orders/enums/voucher-type.enum.js';
import { VoucherSponsor } from '@/modules/orders/enums/voucher-sponsor.enum.js';
import { DistributionType } from '@/modules/orders/enums/distribution-type.enum.js';
import { RuleType } from '@/modules/orders/enums/rule-type.enum.js';
import { OrderStatus } from '@/modules/orders/entities/order.entity.js';
import { UserRole } from '@/common/enums/user-role.enum.js';
import type { Voucher } from '@/modules/orders/entities/voucher.entity.js';
import type { VoucherRepository } from '@/modules/orders/repositories/voucher.repository.js';
import type { OrderRedisRepository } from '@/modules/orders/repositories/order.redis.repository.js';
import type { OrderReadRepository } from '@/modules/orders/repositories/order.read.repository.js';
import type { OrderWriteRepository } from '@/modules/orders/repositories/order.write.repository.js';
import type { SqsService } from '@/common/messaging/sqs.service.js';
import type { SnsService } from '@/common/messaging/sns.service.js';
import type { ReserveVouchersUseCase } from '@/modules/orders/usecases/reserve-vouchers.usecase.js';
import type { CommitVoucherReservationUseCase } from '@/modules/orders/usecases/commit-voucher-reservation.usecase.js';
import type { ReleaseVoucherReservationUseCase } from '@/modules/orders/usecases/release-voucher-reservation.usecase.js';
import type { RevertVoucherUseCase } from '@/modules/orders/usecases/revert-voucher.usecase.js';

function makeVoucher(overrides: Partial<Voucher> & { id: string; code: string }): Voucher {
  return {
    name: overrides.code,
    description: null,
    voucher_type: VoucherType.FIXED_AMOUNT,
    voucher_category: VoucherCategory.PLATFORM_DISCOUNT,
    distribution_type: DistributionType.COLLECTIBLE,
    sponsor_type: VoucherSponsor.PLATFORM,
    restaurant_id: null,
    target_restaurant_id: null,
    campaign_id: null,
    discount_value: 20000,
    max_discount_amount: null,
    min_order_amount: 0,
    total_quantity: 100,
    claimed_quantity: 0,
    used_quantity: 0,
    max_claims_per_user: 1,
    max_usage_per_user: 2,
    valid_from: new Date(Date.now() - 86400000),
    valid_to: new Date(Date.now() + 86400000 * 10),
    start_hour: null,
    end_hour: null,
    is_active: true,
    is_deleted: false,
    created_at: new Date(),
    updated_at: new Date(),
    usages: [],
    rules: [],
    campaign: null,
    ...overrides,
  };
}

describe('CreateOrder & Enterprise Voucher Integration Suite', () => {
  const originalFetch = global.fetch;

  const customerId = '11111111-1111-4111-a111-111111111111';
  const restaurantId = '22222222-2222-4222-a222-222222222222';
  const menuItemId = '33333333-3333-4333-a333-333333333333';

  let mockVoucherRepo: {
    findByIds: ReturnType<typeof vi.fn>;
    findByCodes: ReturnType<typeof vi.fn>;
    findById: ReturnType<typeof vi.fn>;
    findByCode: ReturnType<typeof vi.fn>;
    getUserVouchers: ReturnType<typeof vi.fn>;
    countUserUsage: ReturnType<typeof vi.fn>;
    countUserActiveReservations: ReturnType<typeof vi.fn>;
    findMerchantBudget: ReturnType<typeof vi.fn>;
    findManageVouchers: ReturnType<typeof vi.fn>;
    updateVoucher: ReturnType<typeof vi.fn>;
    softDeleteVoucher: ReturnType<typeof vi.fn>;
  };

  let mockOrderReadRepo: {
    findHistoryByCustomerId: ReturnType<typeof vi.fn>;
    findById: ReturnType<typeof vi.fn>;
  };

  let mockOrderRedisRepo: {
    saveInflightOrder: ReturnType<typeof vi.fn>;
    getInflightOrder: ReturnType<typeof vi.fn>;
    updateStatus: ReturnType<typeof vi.fn>;
    setTtl: ReturnType<typeof vi.fn>;
  };

  let mockOrderWriteRepo: {
    persistCompletedOrder: ReturnType<typeof vi.fn>;
    save: ReturnType<typeof vi.fn>;
  };

  let mockSqsService: { publishEvent: ReturnType<typeof vi.fn> };
  let mockSnsService: { publishEvent: ReturnType<typeof vi.fn> };
  let mockConfigService: { get: ReturnType<typeof vi.fn>; getOrThrow: ReturnType<typeof vi.fn> };
  let mockReserveUseCase: { execute: ReturnType<typeof vi.fn> };
  let mockCommitUseCase: { execute: ReturnType<typeof vi.fn> };
  let mockReleaseUseCase: { execute: ReturnType<typeof vi.fn> };
  let mockRevertUseCase: { execute: ReturnType<typeof vi.fn> };

  let ruleEvaluator: VoucherRuleEvaluatorService;
  let calculator: VoucherCalculatorService;
  let evaluateUseCase: EvaluateVoucherSelectionUseCase;
  let createOrderUseCase: CreateOrderUseCase;
  let updateOrderStatusUseCase: UpdateOrderStatusUseCase;
  let manageVouchersUseCase: ManageVouchersUseCase;

  beforeEach(() => {
    mockVoucherRepo = {
      findByIds: vi.fn().mockResolvedValue([]),
      findByCodes: vi.fn().mockResolvedValue([]),
      findById: vi.fn().mockResolvedValue(null),
      findByCode: vi.fn().mockResolvedValue(null),
      getUserVouchers: vi.fn().mockResolvedValue([]),
      countUserUsage: vi.fn().mockResolvedValue(0),
      countUserActiveReservations: vi.fn().mockResolvedValue(0),
      findMerchantBudget: vi.fn().mockResolvedValue(null),
      findManageVouchers: vi.fn().mockResolvedValue([]),
      updateVoucher: vi.fn(),
      softDeleteVoucher: vi.fn().mockResolvedValue(true),
    };

    mockOrderReadRepo = {
      findHistoryByCustomerId: vi.fn().mockResolvedValue([]),
      findById: vi.fn().mockResolvedValue(null),
    };

    mockOrderRedisRepo = {
      saveInflightOrder: vi.fn().mockResolvedValue(undefined),
      getInflightOrder: vi.fn().mockResolvedValue(null),
      updateStatus: vi.fn().mockResolvedValue(undefined),
      setTtl: vi.fn().mockResolvedValue(undefined),
    };

    mockOrderWriteRepo = {
      persistCompletedOrder: vi.fn(),
      save: vi.fn(),
    };

    mockSqsService = { publishEvent: vi.fn().mockResolvedValue(undefined) };
    mockSnsService = { publishEvent: vi.fn().mockResolvedValue(undefined) };
    mockConfigService = {
      get: vi.fn((key: string) => {
        if (key === 'services.restaurantUrl') return 'http://restaurant-service:4003';
        if (key === 'services.userUrl') return 'http://user-service:4001';
        return undefined;
      }),
      getOrThrow: vi.fn().mockReturnValue('arn:aws:sns:ap-southeast-1:000000000000:order-dispatch'),
    };

    mockReserveUseCase = {
      execute: vi.fn().mockResolvedValue({ success: true, ticket_token: 'tkt_1' }),
    };
    mockCommitUseCase = { execute: vi.fn().mockResolvedValue({ success: true }) };
    mockReleaseUseCase = { execute: vi.fn().mockResolvedValue({ success: true, released_count: 1 }) };
    mockRevertUseCase = { execute: vi.fn().mockResolvedValue({ reverted: true }) };

    calculator = new VoucherCalculatorService();
    ruleEvaluator = new VoucherRuleEvaluatorService(
      mockVoucherRepo as unknown as VoucherRepository,
      mockOrderReadRepo as unknown as OrderReadRepository,
      mockConfigService as unknown as ConfigService,
    );
    evaluateUseCase = new EvaluateVoucherSelectionUseCase(
      mockVoucherRepo as unknown as VoucherRepository,
      calculator,
      ruleEvaluator,
    );
    createOrderUseCase = new CreateOrderUseCase(
      mockOrderRedisRepo as unknown as OrderRedisRepository,
      mockSqsService as unknown as SqsService,
      mockConfigService as unknown as ConfigService,
      evaluateUseCase,
      mockReserveUseCase as unknown as ReserveVouchersUseCase,
    );
    updateOrderStatusUseCase = new UpdateOrderStatusUseCase(
      mockOrderRedisRepo as unknown as OrderRedisRepository,
      mockOrderReadRepo as unknown as OrderReadRepository,
      mockOrderWriteRepo as unknown as OrderWriteRepository,
      mockSqsService as unknown as SqsService,
      mockSnsService as unknown as SnsService,
      mockConfigService as unknown as ConfigService,
      mockCommitUseCase as unknown as CommitVoucherReservationUseCase,
      mockReleaseUseCase as unknown as ReleaseVoucherReservationUseCase,
      mockRevertUseCase as unknown as RevertVoucherUseCase,
    );
    manageVouchersUseCase = new ManageVouchersUseCase(
      mockVoucherRepo as unknown as VoucherRepository,
      mockConfigService as unknown as ConfigService,
    );
  });

  afterEach(() => {
    global.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  describe('Happy Path', () => {
    it('HP-01: CreateOrderUseCase stacks Merchant + Platform + Loyalty + FreeShip in canonical order and reserves vouchers', async () => {
      global.fetch = vi.fn(async (input: string | URL | Request) => {
        const url = String(input);
        if (url.includes('operating-status')) {
          return { ok: true, json: async () => ({ isOpen: true }) } as Response;
        }
        if (url.includes('/internal/loyalty/wallet/')) {
          return { ok: true, json: async () => ({ wallet: { tier: 'GOLD' } }) } as Response;
        }
        if (url.includes('/internal/loyalty/burn')) {
          return { ok: true, json: async () => ({ success: true }) } as Response;
        }
        return { ok: false, json: async () => ({}) } as Response;
      });

      const merchantVoucher = makeVoucher({
        id: 'v-merch',
        code: 'QUAN20K',
        voucher_category: VoucherCategory.MERCHANT_DISCOUNT,
        sponsor_type: VoucherSponsor.MERCHANT,
        restaurant_id: restaurantId,
        discount_value: 20000,
      });
      const platformVoucher = makeVoucher({
        id: 'v-plat',
        code: 'SAN10PCT',
        voucher_type: VoucherType.PERCENTAGE,
        voucher_category: VoucherCategory.PLATFORM_DISCOUNT,
        sponsor_type: VoucherSponsor.PLATFORM,
        discount_value: 10,
        max_discount_amount: 50000,
      });
      const shipVoucher = makeVoucher({
        id: 'v-ship',
        code: 'FREESHIP15',
        voucher_type: VoucherType.FREE_SHIPPING,
        voucher_category: VoucherCategory.FREE_SHIPPING,
        sponsor_type: VoucherSponsor.PLATFORM,
        discount_value: 15000,
      });

      mockVoucherRepo.findByIds.mockResolvedValue([merchantVoucher, platformVoucher, shipVoucher]);

      // Subtotal = 200.000, deliveryFee = 15.000
      // 1) Merchant -20.000 -> remaining 180.000
      // 2) Platform 10% of 180.000 -> -18.000 -> remaining 162.000
      // 3) Loyalty 1000 points = 10.000 -> remaining 152.000
      // 4) FreeShip 15.000 -> shipping 0
      // Total = 152.000
      const order = await createOrderUseCase.execute({
        customer_id: customerId,
        restaurant_id: restaurantId,
        delivery_address: '123 Le Loi, Quan 1',
        payment_method: 'WALLET' as never,
        points_to_use: 1000,
        voucher_ids: ['v-merch', 'v-plat', 'v-ship'],
        items: [{ menu_item_id: menuItemId, name: 'Pho Bo', quantity: 2, unit_price: 100000 }],
      });

      expect(order.subtotal).toBe(200000);
      expect(order.food_discount).toBe(38000);
      expect(order.shipping_discount).toBe(15000);
      expect(order.merchant_voucher_discount).toBe(20000);
      expect(order.platform_voucher_discount).toBe(33000); // 18k food + 15k ship
      expect(order.points_discount).toBe(10000);
      expect(order.total_amount).toBe(152000);
      expect(mockReserveUseCase.execute).toHaveBeenCalledWith(
        expect.objectContaining({
          userId: customerId,
          voucherIds: ['v-merch', 'v-plat', 'v-ship'],
        }),
      );
    });

    it('HP-02: RuleEvaluator passes FIRST_ORDER, LOYALTY_TIER, MENU_CATEGORY and GEO_FENCE when all match', async () => {
      global.fetch = vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({ wallet: { tier: 'GOLD' } }),
      } as Response);
      mockOrderReadRepo.findHistoryByCustomerId.mockResolvedValue([]);

      const targetedVoucher = makeVoucher({
        id: 'v-targeted',
        code: 'VIP_PHO',
        rules: [
          {
            id: 'r1',
            voucher_id: 'v-targeted',
            rule_type: RuleType.USER_SEGMENT,
            operator: 'IN',
            rule_payload: { segment: 'FIRST_ORDER', tiers: ['GOLD', 'PLATINUM'] },
            error_message: 'Chỉ khách mới hạng Gold/Platinum',
            created_at: new Date(),
          } as never,
          {
            id: 'r2',
            voucher_id: 'v-targeted',
            rule_type: RuleType.MENU_CATEGORY,
            operator: 'IN',
            rule_payload: { categories: ['Phở'] },
            error_message: 'Chỉ áp dụng cho nhóm Phở',
            created_at: new Date(),
          } as never,
          {
            id: 'r3',
            voucher_id: 'v-targeted',
            rule_type: RuleType.GEO_FENCE,
            operator: 'LTE',
            rule_payload: { center_lat: 10.7769, center_lng: 106.7009, max_radius_km: 5 },
            error_message: 'Ngoài bán kính 5km',
            created_at: new Date(),
          } as never,
        ],
      });

      const ctx = await ruleEvaluator.enrichContext({
        customerId,
        restaurantId,
        subtotal: 120000,
        deliveryFee: 15000,
        paymentMethod: 'WALLET',
        deliveryLat: 10.78,
        deliveryLng: 106.7,
        items: [{ menu_item_id: menuItemId, name: 'Phở Đặc Biệt', category: 'Phở', quantity: 1, unit_price: 120000 }],
      });

      const res = await ruleEvaluator.evaluateVoucher(targetedVoucher, ctx);
      expect(res.eligible).toBe(true);
      expect(res.qualifyingSubtotal).toBe(120000);
    });

    it('HP-03: UpdateOrderStatusUseCase commits COD voucher on ACCEPTED and releases on PENDING cancel', async () => {
      mockOrderRedisRepo.getInflightOrder.mockResolvedValueOnce({
        id: 'ord-cod-1',
        customer_id: customerId,
        restaurant_id: restaurantId,
        payment_method: 'COD',
        status: OrderStatus.PENDING,
        subtotal: 100000,
        delivery_fee: 15000,
        total_amount: 95000,
        applied_vouchers: [{ voucher_id: 'v-1', code: 'SAVE20' }],
        items: [],
        created_at: new Date().toISOString(),
      });

      await updateOrderStatusUseCase.execute({
        orderId: 'ord-cod-1',
        dto: { status: OrderStatus.ACCEPTED },
      });
      expect(mockCommitUseCase.execute).toHaveBeenCalledWith({
        orderId: 'ord-cod-1',
        customerId,
        restaurantId,
      });

      mockOrderRedisRepo.getInflightOrder.mockResolvedValueOnce({
        id: 'ord-cod-2',
        customer_id: customerId,
        restaurant_id: restaurantId,
        payment_method: 'COD',
        status: OrderStatus.PENDING,
        subtotal: 100000,
        delivery_fee: 15000,
        total_amount: 95000,
        applied_vouchers: [{ voucher_id: 'v-1', code: 'SAVE20' }],
        items: [],
        created_at: new Date().toISOString(),
      });

      await updateOrderStatusUseCase.execute({
        orderId: 'ord-cod-2',
        dto: { status: OrderStatus.CANCELLED },
      });
      expect(mockReleaseUseCase.execute).toHaveBeenCalledWith({
        orderId: 'ord-cod-2',
        customerId,
      });
    });
  });

  describe('Edge Cases', () => {
    it('EC-01: EvaluateVoucherSelection keeps user custom voucher even if lower than other non-selected vouchers', async () => {
      global.fetch = vi.fn(async () => Response.json({ wallet: { tier: 'BRONZE' } }));
      const smallVoucher = makeVoucher({
        id: 'v-small',
        code: 'SMALL10K',
        discount_value: 10000,
      });
      mockVoucherRepo.findByIds.mockResolvedValue([smallVoucher]);

      const result = await evaluateUseCase.execute({
        customerId,
        restaurantId,
        subtotal: 100000,
        deliveryFee: 15000,
        selectedVoucherIds: ['v-small'],
      });

      expect(result.selected_vouchers).toHaveLength(1);
      expect(result.selected_vouchers[0]?.code).toBe('SMALL10K');
      expect(result.total_discount_amount).toBe(10000);
      expect(result.final_total_amount).toBe(105000);
    });

    it('EC-02: Cancelling order during COOKING (non-admin) does NOT refund/release voucher to customer', async () => {
      mockOrderRedisRepo.getInflightOrder.mockResolvedValueOnce({
        id: 'ord-cooking',
        customer_id: customerId,
        restaurant_id: restaurantId,
        payment_method: 'WALLET',
        status: OrderStatus.COOKING,
        subtotal: 100000,
        delivery_fee: 15000,
        total_amount: 95000,
        applied_vouchers: [{ voucher_id: 'v-1', code: 'SAVE20' }],
        items: [],
        created_at: new Date().toISOString(),
      });

      await updateOrderStatusUseCase.execute({
        orderId: 'ord-cooking',
        dto: { status: OrderStatus.CANCELLED },
      });

      expect(mockReleaseUseCase.execute).not.toHaveBeenCalled();
      expect(mockRevertUseCase.execute).not.toHaveBeenCalled();
    });

    it('EC-03: ReserveVouchersUseCase failure triggers automatic rollback of burned loyalty points', async () => {
      global.fetch = vi.fn(async (input: string | URL | Request) => {
        const url = String(input);
        if (url.includes('operating-status')) return { ok: true, json: async () => ({ isOpen: true }) } as Response;
        if (url.includes('/internal/loyalty/wallet/')) return { ok: true, json: async () => ({ wallet: { tier: 'BRONZE' } }) } as Response;
        if (url.includes('/internal/loyalty/burn')) return { ok: true, json: async () => ({ success: true }) } as Response;
        if (url.includes('/internal/loyalty/refund')) return { ok: true, json: async () => ({ success: true }) } as Response;
        return { ok: false, json: async () => ({}) } as Response;
      });

      const v = makeVoucher({ id: 'v-1', code: 'SAVE10' });
      mockVoucherRepo.findByIds.mockResolvedValue([v]);
      mockReserveUseCase.execute.mockRejectedValueOnce(new BadRequestException('Voucher lock failed'));

      await expect(
        createOrderUseCase.execute({
          customer_id: customerId,
          restaurant_id: restaurantId,
          delivery_address: '123 Test',
          points_to_use: 500,
          voucher_ids: ['v-1'],
          items: [{ menu_item_id: menuItemId, quantity: 1, unit_price: 100000 }],
        }),
      ).rejects.toThrow(BadRequestException);

      expect(global.fetch).toHaveBeenCalledWith(
        expect.stringContaining('/internal/loyalty/refund'),
        expect.objectContaining({ method: 'POST' }),
      );
    });
  });

  describe('Error & Rejection Flows', () => {
    it('ERR-01: CreateOrderUseCase rejects conflicting vouchers in the same category', async () => {
      global.fetch = vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({ isOpen: true, wallet: { tier: 'BRONZE' } }),
      } as Response);

      const p1 = makeVoucher({ id: 'v-p1', code: 'PLAT1', voucher_category: VoucherCategory.PLATFORM_DISCOUNT });
      const p2 = makeVoucher({ id: 'v-p2', code: 'PLAT2', voucher_category: VoucherCategory.PLATFORM_DISCOUNT });
      mockVoucherRepo.findByIds.mockResolvedValue([p1, p2]);

      await expect(
        createOrderUseCase.execute({
          customer_id: customerId,
          restaurant_id: restaurantId,
          delivery_address: '123 Test',
          voucher_ids: ['v-p1', 'v-p2'],
          items: [{ menu_item_id: menuItemId, quantity: 1, unit_price: 100000 }],
        }),
      ).rejects.toThrow(BadRequestException);
      expect(mockOrderRedisRepo.saveInflightOrder).not.toHaveBeenCalled();
    });

    it('ERR-02: RuleEvaluator blocks FIRST_ORDER voucher for returning customer with previous orders', async () => {
      global.fetch = vi.fn(async () => Response.json({ wallet: { tier: 'BRONZE' } }));
      mockOrderReadRepo.findHistoryByCustomerId.mockResolvedValue([
        { id: 'old-ord', status: OrderStatus.COMPLETED, created_at: new Date() },
      ]);

      const firstOrderVoucher = makeVoucher({
        id: 'v-first',
        code: 'NEWUSER',
        rules: [
          {
            id: 'r-first',
            voucher_id: 'v-first',
            rule_type: RuleType.USER_SEGMENT,
            operator: 'EQUALS',
            rule_payload: { segment: 'FIRST_ORDER' },
            error_message: 'Chỉ áp dụng cho đơn đầu tiên',
            created_at: new Date(),
          } as never,
        ],
      });

      const ctx = await ruleEvaluator.enrichContext({
        customerId,
        restaurantId,
        subtotal: 100000,
        deliveryFee: 15000,
        paymentMethod: 'COD',
      });
      const res = await ruleEvaluator.evaluateVoucher(firstOrderVoucher, ctx);

      expect(res.eligible).toBe(false);
      expect(res.rejectionReason).toContain('đơn đầu tiên');
    });

    it('ERR-03: ManageVouchersUseCase forbids RESTAURANT_OWNER from modifying another restaurant voucher', async () => {
      global.fetch = vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({ id: 'owned-rest-id' }),
      } as Response);

      mockVoucherRepo.findById.mockResolvedValue(
        makeVoucher({
          id: 'v-other',
          code: 'OTHER20',
          sponsor_type: VoucherSponsor.MERCHANT,
          restaurant_id: 'other-rest-id',
        }),
      );

      await expect(
        manageVouchersUseCase.updateVoucher(
          { userId: customerId, role: UserRole.RESTAURANT_OWNER },
          'v-other',
          { is_active: false },
        ),
      ).rejects.toThrow(ForbiddenException);
    });
  });
});
