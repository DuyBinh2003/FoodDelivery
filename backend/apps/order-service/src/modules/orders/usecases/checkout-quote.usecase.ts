import { Inject, Injectable, Logger, ServiceUnavailableException, UnprocessableEntityException } from '@nestjs/common';
import { CheckoutQuoteDto } from '@/modules/orders/dto/checkout-quote.dto.js';
import { priceCheckoutItems } from '@/modules/orders/services/checkout-menu.js';
import { CheckoutSourcesService } from '@/modules/orders/services/checkout-sources.service.js';
import { foodPointsLimit, MIN_REDEMPTION_POINTS } from '@/modules/orders/services/voucher-calculator.service.js';
import {
  EvaluateVoucherSelectionInput, EvaluateVoucherSelectionUseCase,
} from '@/modules/orders/usecases/evaluate-voucher-selection.usecase.js';

function pointsAdjustment(requested: number, available: number, used: number, foodAfterDiscounts: number) {
  if (used === requested) return null;
  if (used === 0) {
    const limit = foodPointsLimit(foodAfterDiscounts);
    let reason = `Đơn này dùng tối đa ${limit} điểm.`;
    if (requested < MIN_REDEMPTION_POINTS) reason = `Bạn đã chọn ${requested} điểm.`;
    else if (available <= limit) reason = `Bạn còn ${available} điểm.`;
    return {
      code: 'BELOW_MINIMUM',
      message: `${reason} Cần ít nhất ${MIN_REDEMPTION_POINTS} điểm nên đơn này chưa dùng điểm.`,
    };
  }
  const count = used.toLocaleString('vi-VN');
  if (used === available) {
    return { code: 'BALANCE_LIMIT', message: `Số dư hiện có là ${count} điểm.` };
  }
  return { code: 'FOOD_LIMIT', message: `Theo tiền món sau ưu đãi, đơn này dùng tối đa ${count} điểm.` };
}

@Injectable()
export class CheckoutQuoteUseCase {
  private readonly logger = new Logger(CheckoutQuoteUseCase.name);

  constructor(
    @Inject(CheckoutSourcesService) private readonly sources: CheckoutSourcesService,
    @Inject(EvaluateVoucherSelectionUseCase) private readonly evaluate: EvaluateVoucherSelectionUseCase,
  ) {}

  async execute(customerId: string, input: CheckoutQuoteDto) {
    const [menu, deliveryFee] = await Promise.all([
      this.sources.menu(input.restaurant_id),
      this.sources.deliveryFee(),
    ]);
    const items = priceCheckoutItems(input.restaurant_id, input.items, menu);
    const subtotal = items.reduce((sum, item) => sum + item.line_total, 0);
    if (!Number.isSafeInteger(subtotal + deliveryFee)) {
      throw new UnprocessableEntityException({
        errorCode: 'AMOUNT_OUT_OF_RANGE', message: 'Tổng tiền vượt giới hạn. Vui lòng giảm số lượng món.',
      });
    }

    const requested = input.points_to_use ?? 0;
    const loyalty = requested >= MIN_REDEMPTION_POINTS ? await this.sources.loyalty(customerId) : undefined;
    const available = loyalty?.available_points ?? 0;
    const voucherIds = input.voucher_ids ?? [];
    const result = await this.discounts({
      customerId,
      restaurantId: input.restaurant_id,
      subtotal,
      deliveryFee,
      paymentMethod: input.payment_method,
      deliveryAddress: input.delivery_address,
      deliveryLat: input.delivery_lat,
      deliveryLng: input.delivery_lng,
      items: items.map((item) => ({ ...item, category: item.category_name })),
      pointsToUse: Math.min(requested, available),
      selectedVoucherIds: voucherIds,
      strictConflictCheck: true,
    }, async () => (loyalty ?? await this.sources.loyalty(customerId)).tier);

    for (const id of voucherIds) {
      if (!result.selected_vouchers.some((voucher) => voucher.voucher_id === id)) {
        const reason = result.ineligible_vouchers.find((voucher) => voucher.id === id)?.rejection_reason;
        throw new UnprocessableEntityException({
          errorCode: 'VOUCHER_UNAVAILABLE',
          message: reason ?? 'Mã đã chọn không còn áp dụng được. Vui lòng chọn lại.',
          errors: [{ voucher_id: id }],
        });
      }
    }

    return {
      items,
      subtotal,
      delivery_fee: deliveryFee,
      selected_vouchers: result.selected_vouchers.map(({ voucher_id, code, name, category, discount_amount }) =>
        ({ voucher_id, code, name, category, discount_amount })),
      food_discount_amount: result.food_discount_amount,
      shipping_discount_amount: result.shipping_discount_amount,
      points_requested: requested,
      points_used: result.points_used,
      points_discount: result.points_discount,
      points_adjustment: pointsAdjustment(
        requested, available, result.points_used, subtotal - result.food_discount_amount,
      ),
      final_subtotal: result.final_subtotal,
      final_delivery_fee: result.final_delivery_fee,
      total_amount: result.final_total_amount,
    };
  }

  private async discounts(input: EvaluateVoucherSelectionInput, loadTier: () => Promise<string>) {
    try {
      const result = await this.evaluate.execute(input, { loadTier });
      const amounts = [
        result.final_total_amount, result.final_subtotal, result.final_delivery_fee,
        ...result.selected_vouchers.map((v) => v.discount_amount),
      ];
      if (amounts.some((amount) => !Number.isSafeInteger(amount) || amount < 0)) {
        throw new Error('Invalid voucher amounts');
      }
      return result;
    } catch (error: unknown) {
      if (error instanceof ServiceUnavailableException) throw error;
      this.logger.error('Checkout promotion evaluation failed', { cause: error });
      throw new ServiceUnavailableException({
        errorCode: 'VOUCHER_CHECK_FAILED', message: 'Chưa kiểm tra được mã ưu đãi. Vui lòng thử lại.',
      }, { cause: error });
    }
  }
}
