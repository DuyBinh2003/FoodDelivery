import { Injectable, NotFoundException, ForbiddenException, BadRequestException, Inject, Logger, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { OrderReadRepository } from '@/modules/orders/repositories/order.read.repository.js';
import { OrderWriteRepository } from '@/modules/orders/repositories/order.write.repository.js';
import { OrderRedisRepository } from '@/modules/orders/repositories/order.redis.repository.js';
import { Order, OrderStatus } from '@/modules/orders/entities/order.entity.js';
import { UpdateOrderStatusDto } from '@/modules/orders/dto/update-order-status.dto.js';
import { SqsService } from '@/common/messaging/sqs.service.js';
import { SnsService } from '@/common/messaging/sns.service.js';
import { OrderEventTypes } from '@/events/index.js';
import type { JwtPayload } from '@/common/guards/jwt.strategy.js';
import { CommitVoucherReservationUseCase } from '@/modules/orders/usecases/commit-voucher-reservation.usecase.js';
import { ReleaseVoucherReservationUseCase } from '@/modules/orders/usecases/release-voucher-reservation.usecase.js';
import { RevertVoucherUseCase } from '@/modules/orders/usecases/revert-voucher.usecase.js';

export interface UpdateOrderStatusCommand {
  orderId: string;
  dto: UpdateOrderStatusDto;
  changedBy?: string;
  user?: JwtPayload;
}

@Injectable()
export class UpdateOrderStatusUseCase {
  private readonly logger = new Logger(UpdateOrderStatusUseCase.name);

  constructor(
    @Inject(OrderRedisRepository) private readonly orderRedisRepo: OrderRedisRepository,
    @Inject(OrderReadRepository) private readonly orderReadRepo: OrderReadRepository,
    @Inject(OrderWriteRepository) private readonly orderWriteRepo: OrderWriteRepository,
    @Inject(SqsService) private readonly sqsService: SqsService,
    @Inject(SnsService) private readonly snsService: SnsService,
    @Inject(ConfigService) private readonly configService: ConfigService,
    @Optional() @Inject(CommitVoucherReservationUseCase)
    private readonly commitVoucherReservationUseCase?: CommitVoucherReservationUseCase,
    @Optional() @Inject(ReleaseVoucherReservationUseCase)
    private readonly releaseVoucherReservationUseCase?: ReleaseVoucherReservationUseCase,
    @Optional() @Inject(RevertVoucherUseCase)
    private readonly revertVoucherUseCase?: RevertVoucherUseCase,
  ) {}

  private async awardLoyaltyPoints(userId: string, orderId: string, subtotal: number | string) {
    const userUrl = process.env.USER_SERVICE_URL;
    if (!userUrl) return;
    try {
      const qualifyingAmount = Number(subtotal) || 0;
      if (qualifyingAmount <= 0) return;
      await fetch(`${userUrl}/internal/loyalty/earn`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          user_id: userId,
          order_id: orderId,
          qualifying_amount: qualifyingAmount,
          idempotency_key: `earn_order_${orderId}`,
        }),
      });
    } catch (err: unknown) {
      this.logger.warn(`Failed to award loyalty points for order ${orderId}:`, err);
    }
  }

  private async refundLoyaltyPoints(userId: string, orderId: string) {
    const userUrl = process.env.USER_SERVICE_URL;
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
    } catch (err: unknown) {
      this.logger.warn(`Failed to refund loyalty points for order ${orderId}:`, err);
    }
  }

  async execute(command: UpdateOrderStatusCommand): Promise<Order> {
    const newStatus = command.dto.status;
    const user = command.user;

    // 1. Kiểm tra đơn hàng trong Redis In-flight Cache trước
    const inflight = await this.orderRedisRepo.getInflightOrder(command.orderId);

    // Kiểm tra phân quyền cập nhật trạng thái đơn (State Machine & Ownership Authorization)
    if (user && user.role !== 'ADMIN') {
      if (user.role === 'CUSTOMER') {
        if (newStatus !== OrderStatus.CANCELLED) {
          throw new ForbiddenException('Khách hàng chỉ có quyền hủy đơn hàng, không thể tự cập nhật trạng thái khác');
        }
        const currentStatus = inflight?.status || (await this.orderReadRepo.findById(command.orderId))?.status;
        if (currentStatus && currentStatus !== OrderStatus.PENDING) {
          throw new BadRequestException('Chỉ có thể hủy đơn hàng khi đơn đang ở trạng thái chờ xử lý (PENDING)');
        }
        const orderCustomerId = inflight?.customer_id || (await this.orderReadRepo.findById(command.orderId))?.customer_id;
        if (orderCustomerId && orderCustomerId !== user.id) {
          throw new ForbiddenException('Bạn không có quyền thao tác trên đơn hàng này');
        }
      }
    }

    if (inflight) {
      const previousStatus = inflight.status;
      await this.orderRedisRepo.updateStatus(command.orderId, newStatus);

      let resultOrder: Order | null = null;

      // KHI HOÀN THÀNH (COMPLETED): Thực hiện lưu DB Transaction vĩnh viễn (Deferred Persistence)
      if (newStatus === OrderStatus.COMPLETED) {
        resultOrder = await this.orderWriteRepo.persistCompletedOrder({
          ...inflight,
          status: OrderStatus.COMPLETED,
        });
        // Giữ TTL 30 phút trong Redis để tra cứu nhanh rồi tự hủy
        await this.orderRedisRepo.setTtl(command.orderId, 1800);
        this.awardLoyaltyPoints(inflight.customer_id, command.orderId, inflight.subtotal);
      } else if (newStatus === OrderStatus.ACCEPTED) {
        const hasVouchers = Boolean(inflight.applied_vouchers?.length || inflight.voucher_id);
        const isCod = inflight.payment_method === 'COD' || inflight.payment_method === 'CASH';
        if (hasVouchers && isCod && this.commitVoucherReservationUseCase) {
          try {
            await this.commitVoucherReservationUseCase.execute({
              orderId: inflight.id,
              customerId: inflight.customer_id,
              restaurantId: inflight.restaurant_id,
            });
          } catch (error: unknown) {
            this.logger.warn(`Could not commit COD voucher reservation for order ${inflight.id}`, { cause: error });
          }
        }
      } else if (newStatus === OrderStatus.CANCELLED) {
        if (inflight.points_used && inflight.points_used > 0) {
          this.refundLoyaltyPoints(inflight.customer_id, command.orderId);
        }

        const hasVouchers = Boolean(inflight.applied_vouchers?.length || inflight.voucher_id);
        if (hasVouchers) {
          // Chỉ hoàn voucher khi đơn hủy ở PENDING hoặc lỗi phía quán/tài xế (Admin CS intervention)
          const isFaultRefund = command.changedBy === 'CS_ADMIN_INTERVENTION';
          if (previousStatus === OrderStatus.PENDING || isFaultRefund) {
            if (this.releaseVoucherReservationUseCase) {
              try {
                await this.releaseVoucherReservationUseCase.execute({
                  orderId: inflight.id,
                  customerId: inflight.customer_id,
                });
              } catch (error: unknown) {
                this.logger.warn(`Failed to release voucher reservation for cancelled order ${inflight.id}`, { cause: error });
              }
            }
            if (isFaultRefund && this.revertVoucherUseCase) {
              try {
                await this.revertVoucherUseCase.execute(inflight.id);
              } catch (error: unknown) {
                this.logger.warn(`Failed to revert committed voucher for fault-cancelled order ${inflight.id}`, { cause: error });
              }
            }
          }
        }

        // ĐƠN BỊ HỦY: Nếu đã thanh toán qua ví/thẻ thì lưu DB để đối soát hoàn tiền
        if (inflight.payment_method !== 'COD' && inflight.payment_method !== 'CASH') {
          resultOrder = await this.orderWriteRepo.persistCompletedOrder({
            ...inflight,
            status: OrderStatus.CANCELLED,
          });
          await this.orderRedisRepo.setTtl(command.orderId, 900);
        } else {
          // Chưa thanh toán -> chỉ expire trên Redis, không lưu DB
          await this.orderRedisRepo.setTtl(command.orderId, 900);
        }
      }

      // KHI NHÀ HÀNG XÁC NHẬN MÓN ĂN ĐÃ XONG (READY_FOR_PICKUP hoặc ACCEPTED): Bắn SNS Fanout cho các tài xế
      if (newStatus === OrderStatus.READY_FOR_PICKUP || newStatus === OrderStatus.ACCEPTED) {
        const topicArn = this.configService.getOrThrow<string>('sns.orderDriverDispatchTopic');

        await this.snsService.publishEvent(topicArn, OrderEventTypes.ORDER_READY_FOR_PICKUP, {
          orderId: inflight.id,
          restaurantId: inflight.restaurant_id,
          restaurantName: inflight.restaurant_name,
          customerId: inflight.customer_id,
          totalAmount: inflight.total_amount,
          deliveryAddress: inflight.delivery_address,
          items: inflight.items,
        });
      }

      // Phát sự kiện ORDER_STATUS_CHANGED vào SQS để các service khác (notification, logging) nhận
      await this.sqsService.publishEvent(OrderEventTypes.ORDER_STATUS_CHANGED, {
        orderId: inflight.id,
        previousStatus,
        newStatus,
        changedAt: new Date().toISOString(),
        changedBy: command.changedBy,
      });

      if (resultOrder) {
        return resultOrder;
      }

      // Trả về view giả lập từ snapshot nếu chưa ghi DB
      return {
        id: inflight.id,
        customer_id: inflight.customer_id,
        restaurant_id: inflight.restaurant_id,
        driver_id: inflight.driver_id,
        total_amount: inflight.total_amount,
        status: newStatus,
        delivery_address: inflight.delivery_address,
        note: inflight.note,
        estimated_delivery_time: null,
        payment_method: inflight.payment_method,
        created_at: new Date(inflight.created_at),
        updated_at: new Date(),
        is_deleted: false,
        items: inflight.items as any,
      } as unknown as Order;
    }

    // 2. Fallback: Nếu không có trong Redis, cập nhật trực tiếp trong PostgreSQL (đơn đã ở DB từ trước)
    const order = await this.orderReadRepo.findById(command.orderId);
    if (!order) {
      throw new NotFoundException(`Order with ID ${command.orderId} not found`);
    }

    const previousStatus = order.status;
    order.status = newStatus;
    const saved = await this.orderWriteRepo.save(order);

    await this.orderRedisRepo.publishOrderEvent(saved.id, saved);

    await this.sqsService.publishEvent(OrderEventTypes.ORDER_STATUS_CHANGED, {
      orderId: saved.id,
      previousStatus,
      newStatus: saved.status,
      changedAt: new Date().toISOString(),
      changedBy: command.changedBy,
    });

    return saved;
  }
}
