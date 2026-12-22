import { Injectable, Inject, Logger, BadRequestException, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { randomUUID } from 'node:crypto';
import { Order, OrderStatus, AppliedVoucherSnapshot } from '@/modules/orders/entities/order.entity.js';
import { CreateOrderDto } from '@/modules/orders/dto/create-order.dto.js';
import { OrderRedisRepository, InflightOrderData } from '@/modules/orders/repositories/order.redis.repository.js';
import { SqsService } from '@/common/messaging/sqs.service.js';
import { OrderEventTypes } from '@/events/index.js';
import { EvaluateVoucherSelectionUseCase } from '@/modules/orders/usecases/evaluate-voucher-selection.usecase.js';
import { ReserveVouchersUseCase } from '@/modules/orders/usecases/reserve-vouchers.usecase.js';

export interface CreateOrderCommand extends CreateOrderDto {
  /** customer_id lấy từ JWT payload, không nhận từ body */
  customer_id: string;
}

@Injectable()
export class CreateOrderUseCase {
  private readonly logger = new Logger(CreateOrderUseCase.name);

  constructor(
    @Inject(OrderRedisRepository) private readonly orderRedisRepo: OrderRedisRepository,
    @Inject(SqsService) private readonly sqsService: SqsService,
    @Inject(ConfigService) private readonly configService: ConfigService,
    @Optional() @Inject(EvaluateVoucherSelectionUseCase)
    private readonly evaluateVoucherSelectionUseCase?: EvaluateVoucherSelectionUseCase,
    @Optional() @Inject(ReserveVouchersUseCase)
    private readonly reserveVouchersUseCase?: ReserveVouchersUseCase,
  ) {}

  private async refundBurnedPoints(userUrl: string | undefined, userId: string, orderId: string): Promise<void> {
    if (!userUrl) return;
    try {
      await fetch(`${userUrl}/internal/loyalty/refund`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          user_id: userId,
          order_id: orderId,
          idempotency_key: `refund_order_${orderId}`,
        }),
      });
    } catch (error: unknown) {
      this.logger.warn(`Failed to rollback burned loyalty points for order ${orderId}`, { cause: error });
    }
  }

  async execute(command: CreateOrderCommand): Promise<Order> {
    // 1. Kiểm tra trạng thái hoạt động & khung giờ mở cửa của nhà hàng
    const restaurantUrl =
      typeof this.configService?.get === 'function'
        ? this.configService.get<string>('services.restaurantUrl') || process.env.RESTAURANT_SERVICE_URL
        : process.env.RESTAURANT_SERVICE_URL;
    if (restaurantUrl) {
      try {
        const statusRes = await fetch(`${restaurantUrl}/internal/restaurants/${command.restaurant_id}/operating-status`);
        if (statusRes.ok) {
          const status = (await statusRes.json()) as { isOpen?: boolean; message?: string };
          if (status.isOpen === false) {
            throw new BadRequestException(status.message || 'Quán hiện đang đóng cửa, không thể tiếp nhận đơn hàng lúc này');
          }
        }
      } catch (error: unknown) {
        if (error instanceof BadRequestException) throw error;
        this.logger.warn(`Không thể kiểm tra giờ mở cửa nhà hàng ${command.restaurant_id}`, { cause: error });
      }
    }

    const orderId = randomUUID();
    const subtotal = command.items.reduce(
      (sum, item) => sum + item.quantity * item.unit_price,
      0,
    );
    const deliveryFee = 15000;
    const paymentMethod = command.payment_method ?? 'CASH';

    // 2. Thẩm định & tính toán gộp mã Voucher đa tầng (Server-Authoritative)
    const requestedVoucherIds = Array.from(
      new Set([
        ...(command.voucher_ids ?? []),
        ...(command.voucher_id ? [command.voucher_id] : []),
      ]),
    );
    const requestedVoucherCodes = Array.from(
      new Set([
        ...(command.voucher_codes ?? []),
        ...(command.voucher_code
          ? command.voucher_code
              .split('+')
              .map((c) => c.trim().toUpperCase())
              .filter(Boolean)
          : []),
      ]),
    );

    let foodVoucherDiscount = 0;
    let shippingVoucherDiscount = 0;
    let totalVoucherDiscount = 0;
    let platformVoucherDiscount = 0;
    let merchantVoucherDiscount = 0;
    let partnerVoucherDiscount = 0;
    let appliedVouchers: AppliedVoucherSnapshot[] = [];

    if ((requestedVoucherIds.length > 0 || requestedVoucherCodes.length > 0) && this.evaluateVoucherSelectionUseCase) {
      const evalResult = await this.evaluateVoucherSelectionUseCase.execute({
        customerId: command.customer_id,
        restaurantId: command.restaurant_id,
        subtotal,
        deliveryFee,
        paymentMethod,
        pointsToUse: 0, // Loyalty tính sau bước Food Voucher
        selectedVoucherIds: requestedVoucherIds,
        voucherCodes: requestedVoucherCodes,
        deliveryLat: command.delivery_lat ?? undefined,
        deliveryLng: command.delivery_lng ?? undefined,
        deliveryAddress: command.delivery_address,
        items: command.items,
        strictConflictCheck: true,
      });

      if (evalResult.ineligible_vouchers.length > 0) {
        throw new BadRequestException(
          evalResult.ineligible_vouchers[0]?.rejection_reason || 'Voucher đã chọn không hợp lệ cho đơn hàng này',
        );
      }

      foodVoucherDiscount = evalResult.food_discount_amount;
      shippingVoucherDiscount = evalResult.shipping_discount_amount;
      totalVoucherDiscount = evalResult.total_discount_amount;
      platformVoucherDiscount = evalResult.platform_voucher_discount;
      merchantVoucherDiscount = evalResult.merchant_voucher_discount;
      partnerVoucherDiscount = evalResult.partner_voucher_discount;
      appliedVouchers = evalResult.selected_vouchers.map((sv) => ({
        voucher_id: sv.voucher_id,
        code: sv.code,
        name: sv.name,
        category: sv.category,
        sponsor_type: sv.sponsor_type,
        discount_amount: sv.discount_amount,
        platform_funded: sv.platform_funded,
        merchant_funded: sv.merchant_funded,
        partner_funded: sv.partner_funded,
      }));
    }

    // 3. Tính toán giảm trừ điểm thưởng (Loyalty Points) trên phần tiền món còn lại sau Voucher món
    let pointsUsed = 0;
    let pointsDiscount = 0;
    const remainingFoodAfterVouchers = Math.max(0, subtotal - foodVoucherDiscount);
    const userUrl =
      typeof this.configService?.get === 'function'
        ? this.configService.get<string>('services.userUrl') || process.env.USER_SERVICE_URL
        : process.env.USER_SERVICE_URL;

    if (command.points_to_use && command.points_to_use > 0) {
      if (command.points_to_use < 100) {
        throw new BadRequestException('Số điểm quy đổi tối thiểu là 100 điểm');
      }

      const maxDiscount = remainingFoodAfterVouchers * 0.5;
      const requestedDiscount = command.points_to_use * 10;
      if (requestedDiscount > maxDiscount) {
        const allowedPoints = Math.floor(maxDiscount / 10);
        throw new BadRequestException(
          `Số điểm sử dụng (${command.points_to_use} điểm) vượt quá trần giảm giá cho phép (${allowedPoints} điểm)`,
        );
      }

      pointsDiscount = requestedDiscount;
      pointsUsed = command.points_to_use;

      if (userUrl) {
        try {
          const burnRes = await fetch(`${userUrl}/internal/loyalty/burn`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              user_id: command.customer_id,
              order_id: orderId,
              points: pointsUsed,
              max_discount_amount: maxDiscount,
              idempotency_key: `burn_order_${orderId}`,
            }),
          });

          if (!burnRes.ok) {
            const errData = (await burnRes.json().catch(() => null)) as { message?: string } | null;
            throw new BadRequestException(errData?.message || 'Không thể sử dụng điểm thưởng vào lúc này');
          }
        } catch (error: unknown) {
          if (error instanceof BadRequestException) throw error;
          this.logger.error(`Failed to burn points for order ${orderId}`, { cause: error });
          throw new BadRequestException('Lỗi kết nối khi trừ điểm thưởng', { cause: error });
        }
      }
    }

    // 4. Two-Phase Reserve các voucher đã chọn (TTL 15 phút)
    if (appliedVouchers.length > 0 && this.reserveVouchersUseCase) {
      const preCalculatedDiscounts: Record<string, number> = {};
      for (const av of appliedVouchers) {
        preCalculatedDiscounts[av.voucher_id] = av.discount_amount;
      }

      try {
        await this.reserveVouchersUseCase.execute({
          orderId,
          userId: command.customer_id,
          restaurantId: command.restaurant_id,
          voucherIds: appliedVouchers.map((av) => av.voucher_id),
          subtotal,
          deliveryFee,
          preCalculatedDiscounts,
        });
      } catch (error: unknown) {
        if (pointsUsed > 0) {
          await this.refundBurnedPoints(userUrl, command.customer_id, orderId);
        }
        throw error;
      }
    }

    const finalFoodAmount = Math.max(0, remainingFoodAfterVouchers - pointsDiscount);
    const finalDeliveryFee = Math.max(0, deliveryFee - shippingVoucherDiscount);
    const totalAmount = finalFoodAmount + finalDeliveryFee;

    const primaryVoucherId = appliedVouchers[0]?.voucher_id ?? null;
    const combinedVoucherCode =
      appliedVouchers.length > 0 ? appliedVouchers.map((av) => av.code).join('+').slice(0, 50) : null;

    const now = new Date().toISOString();
    const orderData: InflightOrderData = {
      id: orderId,
      customer_id: command.customer_id,
      restaurant_id: command.restaurant_id,
      driver_id: null,
      status: OrderStatus.PENDING,
      delivery_address: command.delivery_address,
      delivery_lat: command.delivery_lat ?? null,
      delivery_lng: command.delivery_lng ?? null,
      recipient_name: command.recipient_name ?? null,
      recipient_phone: command.recipient_phone ?? null,
      note: command.note ?? null,
      payment_method: paymentMethod,
      subtotal,
      delivery_fee: deliveryFee,
      points_used: pointsUsed,
      points_discount: pointsDiscount,
      voucher_id: primaryVoucherId,
      voucher_code: combinedVoucherCode,
      voucher_discount: totalVoucherDiscount,
      food_discount: foodVoucherDiscount,
      shipping_discount: shippingVoucherDiscount,
      platform_voucher_discount: platformVoucherDiscount,
      merchant_voucher_discount: merchantVoucherDiscount,
      partner_voucher_discount: partnerVoucherDiscount,
      applied_vouchers: appliedVouchers,
      total_amount: totalAmount,
      items: command.items.map((item) => ({
        id: randomUUID(),
        menu_item_id: item.menu_item_id,
        name: item.name,
        category: item.category,
        quantity: item.quantity,
        unit_price: item.unit_price,
        options: item.options,
        notes: item.notes,
      })),
      created_at: now,
      updated_at: now,
    };

    // 5. Lưu snapshot trạng thái ban đầu vào Redis In-flight Cache
    await this.orderRedisRepo.saveInflightOrder(orderId, orderData);

    // 6. Đẩy message vào SQS Queue food-delivery-orders để nhà hàng tiếp nhận
    await this.sqsService.publishEvent(OrderEventTypes.ORDER_CREATED, orderData);

    // 7. Trả về ngay lập tức cho Client
    return {
      id: orderId,
      customer_id: orderData.customer_id,
      restaurant_id: orderData.restaurant_id,
      driver_id: null,
      subtotal,
      delivery_fee: deliveryFee,
      points_used: pointsUsed,
      points_discount: pointsDiscount,
      points_earned: 0,
      voucher_id: primaryVoucherId,
      voucher_code: combinedVoucherCode,
      voucher_discount: totalVoucherDiscount,
      food_discount: foodVoucherDiscount,
      shipping_discount: shippingVoucherDiscount,
      platform_voucher_discount: platformVoucherDiscount,
      merchant_voucher_discount: merchantVoucherDiscount,
      partner_voucher_discount: partnerVoucherDiscount,
      applied_vouchers: appliedVouchers,
      total_amount: totalAmount,
      status: OrderStatus.PENDING,
      delivery_address: orderData.delivery_address,
      delivery_lat: orderData.delivery_lat,
      delivery_lng: orderData.delivery_lng,
      recipient_name: orderData.recipient_name,
      recipient_phone: orderData.recipient_phone,
      note: orderData.note,
      estimated_delivery_time: null,
      payment_method: orderData.payment_method,
      created_at: new Date(now),
      updated_at: new Date(now),
      is_deleted: false,
      items: orderData.items,
    } as unknown as Order;
  }
}
