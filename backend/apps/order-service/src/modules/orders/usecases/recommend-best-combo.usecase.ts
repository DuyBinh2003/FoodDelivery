import { Injectable, Logger, Optional } from '@nestjs/common';
import { VoucherRepository } from '@/modules/orders/repositories/voucher.repository.js';
import { VoucherCategory } from '@/modules/orders/enums/voucher-category.enum.js';
import { UserVoucherStatus } from '@/modules/orders/enums/user-voucher-status.enum.js';
import { Voucher } from '@/modules/orders/entities/voucher.entity.js';
import {
  VoucherCalculatorService,
  CartItemInput,
} from '@/modules/orders/services/voucher-calculator.service.js';
import { VoucherRuleEvaluatorService } from '@/modules/orders/services/voucher-rule-evaluator.service.js';

export interface EvaluateComboInput {
  customerId?: string;
  restaurantId: string;
  subtotal: number;
  deliveryFee: number;
  paymentMethod?: string;
  userOrderCount?: number;
  voucherCodes?: string[];
  pointsToUse?: number;
  deliveryLat?: number;
  deliveryLng?: number;
  deliveryAddress?: string;
  items?: CartItemInput[];
}

export interface SelectedVoucherItem {
  id: string;
  code: string;
  name: string;
  category: VoucherCategory;
  discount_amount: number;
  sponsor_type: string;
  platform_funded?: number;
  merchant_funded?: number;
  partner_funded?: number;
}

export interface IneligibleVoucherItem {
  id: string;
  code: string;
  name: string;
  category: VoucherCategory;
  rejection_reason: string;
}

export interface RecommendBestComboOutput {
  selected_vouchers: SelectedVoucherItem[];
  total_discount_amount: number;
  food_discount_amount: number;
  shipping_discount_amount: number;
  platform_voucher_discount?: number;
  merchant_voucher_discount?: number;
  partner_voucher_discount?: number;
  final_subtotal: number;
  final_delivery_fee: number;
  final_total_amount: number;
  ineligible_vouchers: IneligibleVoucherItem[];
}

@Injectable()
export class RecommendBestComboUseCase {
  private readonly logger = new Logger(RecommendBestComboUseCase.name);
  private readonly calculator: VoucherCalculatorService;
  private readonly ruleEvaluator: VoucherRuleEvaluatorService;

  constructor(
    private readonly voucherRepo: VoucherRepository,
    @Optional() calculator?: VoucherCalculatorService,
    @Optional() ruleEvaluator?: VoucherRuleEvaluatorService,
  ) {
    this.calculator = calculator ?? new VoucherCalculatorService();
    this.ruleEvaluator = ruleEvaluator ?? new VoucherRuleEvaluatorService(voucherRepo);
  }

  async execute(input: EvaluateComboInput): Promise<RecommendBestComboOutput> {
    const {
      customerId,
      restaurantId,
      subtotal,
      deliveryFee,
      paymentMethod = 'COD',
      userOrderCount,
      voucherCodes,
      pointsToUse = 0,
      deliveryLat,
      deliveryLng,
      deliveryAddress,
      items,
    } = input;

    // 1. Thu thập tất cả các Voucher ứng viên (Ví cá nhân + Voucher đang mở + Mã nhập tay)
    const candidateMap = new Map<string, Voucher>();

    if (customerId) {
      const userVouchers = await this.voucherRepo.getUserVouchers(customerId, UserVoucherStatus.AVAILABLE);
      for (const uv of userVouchers) {
        if (uv.voucher) {
          candidateMap.set(uv.voucher.id, uv.voucher);
        }
      }
    }

    const activeVouchers = await this.voucherRepo.findActiveVouchers(restaurantId);
    for (const v of activeVouchers) {
      candidateMap.set(v.id, v);
    }

    if (voucherCodes && voucherCodes.length > 0) {
      for (const code of voucherCodes) {
        const v = await this.voucherRepo.findByCode(code);
        if (v) candidateMap.set(v.id, v);
      }
    }

    const ctx = await this.ruleEvaluator.enrichContext({
      customerId,
      restaurantId,
      subtotal: Number(subtotal || 0),
      deliveryFee: Number(deliveryFee || 0),
      paymentMethod,
      userOrderCount,
      deliveryLat,
      deliveryLng,
      deliveryAddress,
      items,
    });

    const eligibleByCategory: Record<
      VoucherCategory,
      Array<{ voucher: Voucher; discount: number; qualifyingSubtotal?: number }>
    > = {
      [VoucherCategory.PLATFORM_DISCOUNT]: [],
      [VoucherCategory.MERCHANT_DISCOUNT]: [],
      [VoucherCategory.FREE_SHIPPING]: [],
      [VoucherCategory.PAYMENT_DISCOUNT]: [],
    };

    const ineligibleVouchers: IneligibleVoucherItem[] = [];

    // 2. Chạy Strategy Rule Engine kiểm định từng Voucher
    for (const v of candidateMap.values()) {
      const evalRes = await this.ruleEvaluator.evaluateVoucher(v, ctx);
      if (!evalRes.eligible) {
        ineligibleVouchers.push({
          id: v.id,
          code: v.code,
          name: v.name,
          category: v.voucher_category,
          rejection_reason: evalRes.rejectionReason || 'Chưa đủ điều kiện áp dụng',
        });
        continue;
      }

      const baseAmount = evalRes.qualifyingSubtotal ?? ctx.subtotal;
      const discount = this.calculator.calculateSingleVoucherDiscount(v, baseAmount, ctx.deliveryFee);

      if (discount <= 0) {
        ineligibleVouchers.push({
          id: v.id,
          code: v.code,
          name: v.name,
          category: v.voucher_category,
          rejection_reason: 'Giá trị giảm bằng 0 cho đơn hàng hiện tại',
        });
        continue;
      }

      eligibleByCategory[v.voucher_category].push({
        voucher: v,
        discount,
        qualifyingSubtotal: evalRes.qualifyingSubtotal,
      });
    }

    // 3. Chọn đúng 1 voucher tối ưu nhất cho từng tầng
    const bestByCategory: Partial<
      Record<VoucherCategory, { voucher: Voucher; qualifyingSubtotal?: number }>
    > = {};

    (Object.keys(eligibleByCategory) as VoucherCategory[]).forEach((cat) => {
      const sorted = eligibleByCategory[cat].sort((a, b) => b.discount - a.discount);
      if (sorted.length > 0) {
        bestByCategory[cat] = {
          voucher: sorted[0].voucher,
          qualifyingSubtotal: sorted[0].qualifyingSubtotal,
        };
      }
    });

    const stacked = this.calculator.calculateStackedDiscounts({
      vouchersByCategory: bestByCategory,
      subtotal: ctx.subtotal,
      deliveryFee: ctx.deliveryFee,
      pointsToUse,
    });

    return {
      selected_vouchers: stacked.selected_vouchers.map((sv) => ({
        id: sv.voucher_id,
        code: sv.code,
        name: sv.name,
        category: sv.category,
        discount_amount: sv.discount_amount,
        sponsor_type: sv.sponsor_type,
        platform_funded: sv.platform_funded,
        merchant_funded: sv.merchant_funded,
        partner_funded: sv.partner_funded,
      })),
      total_discount_amount: stacked.total_voucher_discount,
      food_discount_amount: stacked.food_discount_amount,
      shipping_discount_amount: stacked.shipping_discount_amount,
      platform_voucher_discount: stacked.platform_voucher_discount,
      merchant_voucher_discount: stacked.merchant_voucher_discount,
      partner_voucher_discount: stacked.partner_voucher_discount,
      final_subtotal: stacked.final_subtotal,
      final_delivery_fee: stacked.final_delivery_fee,
      final_total_amount: stacked.final_total_amount,
      ineligible_vouchers: ineligibleVouchers,
    };
  }
}
