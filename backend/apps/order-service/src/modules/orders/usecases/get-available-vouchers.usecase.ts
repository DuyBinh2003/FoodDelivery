import { Injectable, Logger, Optional } from '@nestjs/common';
import { VoucherRepository } from '@/modules/orders/repositories/voucher.repository.js';
import type { AvailableVoucherItem } from '@/modules/orders/dto/voucher-response.dto.js';
import { VoucherCalculatorService } from '@/modules/orders/services/voucher-calculator.service.js';
import { VoucherRuleEvaluatorService } from '@/modules/orders/services/voucher-rule-evaluator.service.js';

export interface GetAvailableVouchersParams {
  restaurant_id?: string;
  subtotal?: number;
  delivery_fee?: number;
  customer_id?: string;
  payment_method?: string;
  currentTime?: Date;
}

@Injectable()
export class GetAvailableVouchersUseCase {
  private readonly logger = new Logger(GetAvailableVouchersUseCase.name);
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

  async execute(params: GetAvailableVouchersParams): Promise<AvailableVoucherItem[]> {
    const { restaurant_id, customer_id, payment_method } = params;
    const subtotal = Number(params.subtotal ?? 0);
    const deliveryFee = Number(params.delivery_fee ?? 15000);
    const now = params.currentTime ? new Date(params.currentTime) : new Date();

    const vouchers = await this.voucherRepo.findActiveVouchers(restaurant_id);
    const claimedSet = new Set<string>();
    if (customer_id && typeof this.voucherRepo.getUserVouchers === 'function') {
      const userVouchers = await this.voucherRepo.getUserVouchers(customer_id);
      for (const uv of userVouchers) {
        claimedSet.add(uv.voucher_id);
      }
    }

    const ctx = await this.ruleEvaluator.enrichContext({
      customerId: customer_id,
      restaurantId: restaurant_id || '',
      subtotal,
      deliveryFee,
      paymentMethod: payment_method || 'CASH',
      currentTime: now,
    });

    const results: AvailableVoucherItem[] = [];

    for (const v of vouchers) {
      const evalRes = await this.ruleEvaluator.evaluateVoucher(v, ctx);
      const isApplicable = evalRes.eligible;
      const reason = evalRes.rejectionReason;

      let estimatedDiscount = 0;
      if (isApplicable && (subtotal > 0 || deliveryFee > 0)) {
        const baseAmount = evalRes.qualifyingSubtotal ?? subtotal;
        estimatedDiscount = this.calculator.calculateSingleVoucherDiscount(v, baseAmount, deliveryFee);
      }

      results.push({
        id: v.id,
        code: v.code,
        name: v.name,
        description: v.description,
        voucher_type: v.voucher_type,
        voucher_category: v.voucher_category,
        distribution_type: v.distribution_type,
        sponsor_type: v.sponsor_type,
        restaurant_id: v.restaurant_id || v.target_restaurant_id,
        discount_value: Number(v.discount_value),
        max_discount_amount: v.max_discount_amount ? Number(v.max_discount_amount) : null,
        min_order_amount: Number(v.min_order_amount),
        is_applicable: isApplicable,
        estimated_discount: Math.round(estimatedDiscount),
        reason_not_applicable: reason,
        has_claimed: claimedSet.has(v.id),
        valid_to: v.valid_to,
      });
    }

    return results;
  }
}
