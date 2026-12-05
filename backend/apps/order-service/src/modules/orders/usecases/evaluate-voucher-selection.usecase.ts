import { Injectable, Logger, Optional } from '@nestjs/common';
import { VoucherRepository } from '@/modules/orders/repositories/voucher.repository.js';
import { Voucher } from '@/modules/orders/entities/voucher.entity.js';
import { VoucherCategory } from '@/modules/orders/enums/voucher-category.enum.js';
import { UserVoucherStatus } from '@/modules/orders/enums/user-voucher-status.enum.js';
import {
  VoucherCalculatorService,
  CartItemInput,
  CalculatedVoucherItem,
} from '@/modules/orders/services/voucher-calculator.service.js';
import { VoucherRuleEvaluatorService } from '@/modules/orders/services/voucher-rule-evaluator.service.js';

export interface EvaluateVoucherSelectionInput {
  customerId?: string;
  restaurantId: string;
  subtotal: number;
  deliveryFee: number;
  paymentMethod?: string;
  pointsToUse?: number;
  selectedVoucherIds?: string[];
  voucherCodes?: string[];
  deliveryLat?: number;
  deliveryLng?: number;
  deliveryAddress?: string;
  items?: CartItemInput[];
  strictConflictCheck?: boolean;
}

export interface EvaluateVoucherSelectionOutput {
  selected_vouchers: CalculatedVoucherItem[];
  total_discount_amount: number;
  food_discount_amount: number;
  shipping_discount_amount: number;
  platform_voucher_discount: number;
  merchant_voucher_discount: number;
  partner_voucher_discount: number;
  points_used: number;
  points_discount: number;
  final_subtotal: number;
  final_delivery_fee: number;
  final_total_amount: number;
  ineligible_vouchers: Array<{
    id: string;
    code: string;
    name: string;
    category: VoucherCategory;
    rejection_reason: string;
  }>;
}

@Injectable()
export class EvaluateVoucherSelectionUseCase {
  private readonly logger = new Logger(EvaluateVoucherSelectionUseCase.name);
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

  async execute(input: EvaluateVoucherSelectionInput): Promise<EvaluateVoucherSelectionOutput> {
    const voucherMap = new Map<string, Voucher>();

    if (input.selectedVoucherIds && input.selectedVoucherIds.length > 0) {
      const byIds =
        typeof this.voucherRepo.findByIds === 'function'
          ? await this.voucherRepo.findByIds(input.selectedVoucherIds)
          : (await Promise.all(input.selectedVoucherIds.map((id) => this.voucherRepo.findById(id)))).filter(
              (v): v is Voucher => Boolean(v),
            );
      for (const v of byIds) {
        voucherMap.set(v.id, v);
      }
    }

    if (input.voucherCodes && input.voucherCodes.length > 0) {
      const codes = input.voucherCodes.map((c) => c.trim().toUpperCase()).filter(Boolean);
      const byCodes =
        typeof this.voucherRepo.findByCodes === 'function'
          ? await this.voucherRepo.findByCodes(codes)
          : (await Promise.all(codes.map((c) => this.voucherRepo.findByCode(c)))).filter(
              (v): v is Voucher => Boolean(v),
            );
      for (const v of byCodes) {
        voucherMap.set(v.id, v);
      }
    }

    // Also inspect user's AVAILABLE wallet vouchers if none specified? No — evaluate exact selected set
    const ctx = await this.ruleEvaluator.enrichContext({
      customerId: input.customerId,
      restaurantId: input.restaurantId,
      subtotal: Number(input.subtotal || 0),
      deliveryFee: Number(input.deliveryFee || 0),
      paymentMethod: input.paymentMethod || 'CASH',
      items: input.items,
      deliveryLat: input.deliveryLat,
      deliveryLng: input.deliveryLng,
      deliveryAddress: input.deliveryAddress,
    });

    // Build map of user's owned wallet voucher statuses for COLLECTIBLE enforcement if needed
    const userWalletMap = new Map<string, UserVoucherStatus>();
    if (input.customerId && typeof this.voucherRepo.getUserVouchers === 'function') {
      const userVouchers = await this.voucherRepo.getUserVouchers(input.customerId);
      for (const uv of userVouchers) {
        if (!userWalletMap.has(uv.voucher_id) || uv.status === UserVoucherStatus.AVAILABLE) {
          userWalletMap.set(uv.voucher_id, uv.status);
        }
      }
    }

    const vouchersByCategory: Partial<
      Record<VoucherCategory, { voucher: Voucher; qualifyingSubtotal?: number }>
    > = {};
    const ineligibleVouchers: EvaluateVoucherSelectionOutput['ineligible_vouchers'] = [];

    for (const voucher of voucherMap.values()) {
      const evalRes = await this.ruleEvaluator.evaluateVoucher(voucher, ctx);
      if (!evalRes.eligible) {
        ineligibleVouchers.push({
          id: voucher.id,
          code: voucher.code,
          name: voucher.name,
          category: voucher.voucher_category,
          rejection_reason: evalRes.rejectionReason || 'Voucher không đủ điều kiện áp dụng',
        });
        continue;
      }

      const existingInCategory = vouchersByCategory[voucher.voucher_category];
      if (existingInCategory) {
        if (input.strictConflictCheck) {
          ineligibleVouchers.push({
            id: voucher.id,
            code: voucher.code,
            name: voucher.name,
            category: voucher.voucher_category,
            rejection_reason: `VOUCHER_CATEGORY_CONFLICT: Không thể dùng đồng thời 2 mã thuộc nhóm ${voucher.voucher_category}`,
          });
          continue;
        }
        // Keep the one with higher single discount
        const existingDiscount = this.calculator.calculateSingleVoucherDiscount(
          existingInCategory.voucher,
          existingInCategory.qualifyingSubtotal ?? ctx.subtotal,
          ctx.deliveryFee,
        );
        const candidateDiscount = this.calculator.calculateSingleVoucherDiscount(
          voucher,
          evalRes.qualifyingSubtotal ?? ctx.subtotal,
          ctx.deliveryFee,
        );
        if (candidateDiscount > existingDiscount) {
          vouchersByCategory[voucher.voucher_category] = {
            voucher,
            qualifyingSubtotal: evalRes.qualifyingSubtotal,
          };
        }
        continue;
      }

      vouchersByCategory[voucher.voucher_category] = {
        voucher,
        qualifyingSubtotal: evalRes.qualifyingSubtotal,
      };
    }

    const stacked = this.calculator.calculateStackedDiscounts({
      vouchersByCategory,
      subtotal: ctx.subtotal,
      deliveryFee: ctx.deliveryFee,
      pointsToUse: input.pointsToUse ?? 0,
    });

    return {
      selected_vouchers: stacked.selected_vouchers,
      total_discount_amount: stacked.total_voucher_discount,
      food_discount_amount: stacked.food_discount_amount,
      shipping_discount_amount: stacked.shipping_discount_amount,
      platform_voucher_discount: stacked.platform_voucher_discount,
      merchant_voucher_discount: stacked.merchant_voucher_discount,
      partner_voucher_discount: stacked.partner_voucher_discount,
      points_used: stacked.points_used,
      points_discount: stacked.points_discount,
      final_subtotal: stacked.final_subtotal,
      final_delivery_fee: stacked.final_delivery_fee,
      final_total_amount: stacked.final_total_amount,
      ineligible_vouchers: ineligibleVouchers,
    };
  }
}
