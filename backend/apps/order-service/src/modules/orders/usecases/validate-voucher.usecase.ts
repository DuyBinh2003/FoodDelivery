import { Injectable, NotFoundException, BadRequestException, Logger, Optional } from '@nestjs/common';
import { VoucherRepository } from '@/modules/orders/repositories/voucher.repository.js';
import { VoucherType } from '@/modules/orders/enums/voucher-type.enum.js';
import type { VoucherValidationResult } from '@/modules/orders/dto/voucher-response.dto.js';
import type { Voucher } from '@/modules/orders/entities/voucher.entity.js';
import { VoucherCalculatorService } from '@/modules/orders/services/voucher-calculator.service.js';
import { VoucherRuleEvaluatorService } from '@/modules/orders/services/voucher-rule-evaluator.service.js';

export interface ValidateVoucherParams {
  code: string;
  restaurant_id: string;
  subtotal: number;
  delivery_fee?: number;
  customer_id?: string;
  payment_method?: string;
  currentTime?: Date;
}

@Injectable()
export class ValidateVoucherUseCase {
  private readonly logger = new Logger(ValidateVoucherUseCase.name);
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

  async execute(params: ValidateVoucherParams): Promise<VoucherValidationResult & { voucher: Voucher }> {
    const { code, restaurant_id, customer_id, payment_method } = params;
    const subtotal = Number(params.subtotal);
    const delivery_fee = Number(params.delivery_fee ?? 15000);
    const now = params.currentTime ? new Date(params.currentTime) : new Date();

    const voucher = await this.voucherRepo.findByCode(code);
    if (!voucher || voucher.is_deleted) {
      throw new NotFoundException(`Mã ưu đãi '${code}' không tồn tại hoặc đã bị xóa.`);
    }

    const ctx = await this.ruleEvaluator.enrichContext({
      customerId: customer_id,
      restaurantId: restaurant_id,
      subtotal,
      deliveryFee: delivery_fee,
      paymentMethod: payment_method || 'CASH',
      currentTime: now,
    });

    const evalRes = await this.ruleEvaluator.evaluateVoucher(voucher, ctx);
    if (!evalRes.eligible) {
      throw new BadRequestException(evalRes.rejectionReason || `Mã ưu đãi '${code}' không hợp lệ.`);
    }

    const baseAmount = evalRes.qualifyingSubtotal ?? subtotal;
    const discountAmount = Math.round(
      this.calculator.calculateSingleVoucherDiscount(voucher, baseAmount, delivery_fee),
    );

    const isFreeShip = voucher.voucher_type === VoucherType.FREE_SHIPPING;
    const finalSubtotal = isFreeShip ? subtotal : Math.max(0, subtotal - discountAmount);
    const finalDeliveryFee = isFreeShip ? Math.max(0, delivery_fee - discountAmount) : delivery_fee;
    const finalTotalAmount = finalSubtotal + finalDeliveryFee;

    return {
      is_valid: true,
      voucher_id: voucher.id,
      code: voucher.code,
      name: voucher.name,
      voucher_type: voucher.voucher_type,
      sponsor_type: voucher.sponsor_type,
      discount_amount: discountAmount,
      final_subtotal: finalSubtotal,
      final_delivery_fee: finalDeliveryFee,
      final_total_amount: finalTotalAmount,
      voucher,
    };
  }
}
