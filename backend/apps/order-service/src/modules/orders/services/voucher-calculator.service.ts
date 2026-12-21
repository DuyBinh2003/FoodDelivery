import { Injectable } from '@nestjs/common';
import { Voucher } from '@/modules/orders/entities/voucher.entity.js';
import { VoucherCategory } from '@/modules/orders/enums/voucher-category.enum.js';
import { VoucherType } from '@/modules/orders/enums/voucher-type.enum.js';
import { VoucherSponsor } from '@/modules/orders/enums/voucher-sponsor.enum.js';
import { CampaignSponsor } from '@/modules/orders/enums/campaign-sponsor.enum.js';

export interface CartItemInput {
  menu_item_id: string;
  name?: string;
  category?: string;
  quantity: number;
  unit_price: number;
}

export interface CalculatedVoucherItem {
  voucher_id: string;
  code: string;
  name: string;
  category: VoucherCategory;
  sponsor_type: string;
  discount_amount: number;
  platform_funded: number;
  merchant_funded: number;
  partner_funded: number;
}

export interface StackedDiscountResult {
  selected_vouchers: CalculatedVoucherItem[];
  food_discount_amount: number;
  shipping_discount_amount: number;
  total_voucher_discount: number;
  platform_voucher_discount: number;
  merchant_voucher_discount: number;
  partner_voucher_discount: number;
  points_used: number;
  points_discount: number;
  final_subtotal: number;
  final_delivery_fee: number;
  final_total_amount: number;
}

export const MIN_REDEMPTION_POINTS = 100;
const VND_PER_POINT = 10;

export function foodPointsLimit(foodAfterDiscounts: number): number {
  return Math.floor(foodAfterDiscounts * 0.5 / VND_PER_POINT);
}

const FOOD_STACK_ORDER: readonly VoucherCategory[] = [
  VoucherCategory.MERCHANT_DISCOUNT,
  VoucherCategory.PLATFORM_DISCOUNT,
  VoucherCategory.PAYMENT_DISCOUNT,
];

@Injectable()
export class VoucherCalculatorService {
  /**
   * Tính số tiền giảm tối đa của một voucher đơn lẻ dựa trên baseAmount (subtotal hoặc deliveryFee).
   */
  calculateSingleVoucherDiscount(
    voucher: Voucher,
    baseFoodAmount: number,
    deliveryFee: number,
  ): number {
    if (
      voucher.voucher_category === VoucherCategory.FREE_SHIPPING ||
      voucher.voucher_type === VoucherType.FREE_SHIPPING
    ) {
      if (deliveryFee <= 0) return 0;
      const val = Number(voucher.discount_value);
      if (voucher.voucher_type === VoucherType.PERCENTAGE) {
        const calc = Math.round((deliveryFee * val) / 100);
        const capped = voucher.max_discount_amount
          ? Math.min(calc, Number(voucher.max_discount_amount))
          : calc;
        return Math.min(capped, deliveryFee);
      }
      const fixedVal = val > 0 ? val : deliveryFee;
      return Math.min(fixedVal, deliveryFee);
    }

    if (baseFoodAmount <= 0) return 0;

    if (voucher.voucher_type === VoucherType.PERCENTAGE) {
      const calc = Math.round((baseFoodAmount * Number(voucher.discount_value)) / 100);
      const capped = voucher.max_discount_amount
        ? Math.min(calc, Number(voucher.max_discount_amount))
        : calc;
      return Math.min(capped, baseFoodAmount);
    }

    return Math.min(Number(voucher.discount_value), baseFoodAmount);
  }

  /**
   * Phân bổ chi phí tài trợ (Platform / Merchant / Partner) cho 1 voucher,
   * đảm bảo tổng 3 phần khớp chính xác 100% với discountAmount (không lệch 1 VND).
   */
  calculateFundingSplit(
    voucher: Voucher,
    discountAmount: number,
  ): { platform_funded: number; merchant_funded: number; partner_funded: number } {
    if (discountAmount <= 0) {
      return { platform_funded: 0, merchant_funded: 0, partner_funded: 0 };
    }

    if (voucher.campaign && voucher.campaign.sponsor_type === CampaignSponsor.CO_FUNDED) {
      const platformFunded = Math.round(
        (discountAmount * Number(voucher.campaign.platform_share_ratio)) / 100,
      );
      const merchantFunded = Math.round(
        (discountAmount * Number(voucher.campaign.merchant_share_ratio)) / 100,
      );
      const clampedMerchant = Math.min(merchantFunded, Math.max(0, discountAmount - platformFunded));
      const partnerFunded = Math.max(0, discountAmount - platformFunded - clampedMerchant);
      return {
        platform_funded: platformFunded,
        merchant_funded: clampedMerchant,
        partner_funded: partnerFunded,
      };
    }

    if (voucher.sponsor_type === VoucherSponsor.MERCHANT) {
      return { platform_funded: 0, merchant_funded: discountAmount, partner_funded: 0 };
    }

    if (voucher.sponsor_type === VoucherSponsor.PAYMENT_PARTNER) {
      return { platform_funded: 0, merchant_funded: 0, partner_funded: discountAmount };
    }

    return { platform_funded: discountAmount, merchant_funded: 0, partner_funded: 0 };
  }

  /**
   * Tính toán gộp mã đa tầng theo thứ tự chuẩn:
   * Merchant Discount -> Platform Discount -> Payment Discount -> Loyalty Points -> Free Shipping.
   */
  calculateStackedDiscounts(params: {
    vouchersByCategory: Partial<Record<VoucherCategory, { voucher: Voucher; qualifyingSubtotal?: number }>>;
    subtotal: number;
    deliveryFee: number;
    pointsToUse?: number;
  }): StackedDiscountResult {
    const { vouchersByCategory, subtotal, deliveryFee, pointsToUse = 0 } = params;

    let remainingSubtotal = Math.max(0, Number(subtotal));
    let remainingDeliveryFee = Math.max(0, Number(deliveryFee));
    let foodDiscountAmount = 0;
    let shippingDiscountAmount = 0;
    let platformVoucherDiscount = 0;
    let merchantVoucherDiscount = 0;
    let partnerVoucherDiscount = 0;
    const selectedVouchers: CalculatedVoucherItem[] = [];

    // 1. Food vouchers in canonical order: MERCHANT -> PLATFORM -> PAYMENT
    for (const cat of FOOD_STACK_ORDER) {
      const entry = vouchersByCategory[cat];
      if (!entry || remainingSubtotal <= 0) continue;

      const baseAmount =
        entry.qualifyingSubtotal !== undefined
          ? Math.min(remainingSubtotal, Math.max(0, entry.qualifyingSubtotal))
          : remainingSubtotal;

      const rawDiscount = this.calculateSingleVoucherDiscount(entry.voucher, baseAmount, remainingDeliveryFee);
      const actualDiscount = Math.min(rawDiscount, remainingSubtotal);

      if (actualDiscount <= 0) continue;

      remainingSubtotal = Math.max(0, remainingSubtotal - actualDiscount);
      foodDiscountAmount += actualDiscount;

      const split = this.calculateFundingSplit(entry.voucher, actualDiscount);
      platformVoucherDiscount += split.platform_funded;
      merchantVoucherDiscount += split.merchant_funded;
      partnerVoucherDiscount += split.partner_funded;

      selectedVouchers.push({
        voucher_id: entry.voucher.id,
        code: entry.voucher.code,
        name: entry.voucher.name,
        category: entry.voucher.voucher_category,
        sponsor_type: entry.voucher.sponsor_type,
        discount_amount: actualDiscount,
        ...split,
      });
    }

    // 2. Loyalty points applied on remaining food subtotal (max 50% of remaining food subtotal)
    const eligiblePoints = Math.min(Math.floor(pointsToUse), foodPointsLimit(remainingSubtotal));
    const pointsUsed = eligiblePoints >= MIN_REDEMPTION_POINTS ? eligiblePoints : 0;
    const pointsDiscount = pointsUsed * VND_PER_POINT;
    remainingSubtotal -= pointsDiscount;

    // 3. Free shipping voucher applied on delivery fee
    const shipEntry = vouchersByCategory[VoucherCategory.FREE_SHIPPING];
    if (shipEntry && remainingDeliveryFee > 0) {
      const rawShipDiscount = this.calculateSingleVoucherDiscount(
        shipEntry.voucher,
        remainingSubtotal,
        remainingDeliveryFee,
      );
      const actualShipDiscount = Math.min(rawShipDiscount, remainingDeliveryFee);
      if (actualShipDiscount > 0) {
        remainingDeliveryFee = Math.max(0, remainingDeliveryFee - actualShipDiscount);
        shippingDiscountAmount += actualShipDiscount;

        const split = this.calculateFundingSplit(shipEntry.voucher, actualShipDiscount);
        platformVoucherDiscount += split.platform_funded;
        merchantVoucherDiscount += split.merchant_funded;
        partnerVoucherDiscount += split.partner_funded;

        selectedVouchers.push({
          voucher_id: shipEntry.voucher.id,
          code: shipEntry.voucher.code,
          name: shipEntry.voucher.name,
          category: shipEntry.voucher.voucher_category,
          sponsor_type: shipEntry.voucher.sponsor_type,
          discount_amount: actualShipDiscount,
          ...split,
        });
      }
    }

    const totalVoucherDiscount = foodDiscountAmount + shippingDiscountAmount;
    const finalTotalAmount = remainingSubtotal + remainingDeliveryFee;

    return {
      selected_vouchers: selectedVouchers,
      food_discount_amount: foodDiscountAmount,
      shipping_discount_amount: shippingDiscountAmount,
      total_voucher_discount: totalVoucherDiscount,
      platform_voucher_discount: platformVoucherDiscount,
      merchant_voucher_discount: merchantVoucherDiscount,
      partner_voucher_discount: partnerVoucherDiscount,
      points_used: pointsUsed,
      points_discount: pointsDiscount,
      final_subtotal: remainingSubtotal,
      final_delivery_fee: remainingDeliveryFee,
      final_total_amount: finalTotalAmount,
    };
  }
}
