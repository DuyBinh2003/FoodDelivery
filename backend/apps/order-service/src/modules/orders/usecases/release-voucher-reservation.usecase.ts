import { Injectable, Logger } from '@nestjs/common';
import { VoucherRepository } from '@/modules/orders/repositories/voucher.repository.js';
import { PromotionRedisRepository } from '@/modules/orders/repositories/promotion.redis.repository.js';
import { UserVoucherStatus } from '@/modules/orders/enums/user-voucher-status.enum.js';
import { ReservationStatus } from '@/modules/orders/enums/reservation-status.enum.js';

export interface ReleaseVoucherInput {
  orderId: string;
  customerId: string;
}

@Injectable()
export class ReleaseVoucherReservationUseCase {
  private readonly logger = new Logger(ReleaseVoucherReservationUseCase.name);

  constructor(
    private readonly voucherRepo: VoucherRepository,
    private readonly promoRedisRepo: PromotionRedisRepository,
  ) {}

  async execute(input: ReleaseVoucherInput): Promise<{ success: boolean; released_count: number }> {
    const { orderId, customerId } = input;

    const reservations = await this.voucherRepo.findReservationsByOrder(orderId);
    if (!reservations || reservations.length === 0) {
      return { success: true, released_count: 0 };
    }

    const lockedReservations = reservations.filter(
      (r) => !r.status || r.status === ReservationStatus.LOCKED,
    );
    if (lockedReservations.length === 0) {
      return { success: true, released_count: 0 };
    }

    const voucherIds: string[] = [];

    for (const res of lockedReservations) {
      voucherIds.push(res.voucher_id);
      // Hoàn lại trạng thái AVAILABLE cho đúng bản ghi trong ví người dùng
      if (res.user_voucher_id) {
        await this.voucherRepo.updateUserVoucherStatus(
          customerId,
          res.voucher_id,
          UserVoucherStatus.AVAILABLE,
          res.user_voucher_id,
        );
      } else {
        await this.voucherRepo.updateUserVoucherStatus(
          customerId,
          res.voucher_id,
          UserVoucherStatus.AVAILABLE,
        );
      }
    }

    // Cập nhật trạng thái reservation sang RELEASED
    await this.voucherRepo.releaseReservations(orderId);

    // Xóa khóa trên Redis
    await this.promoRedisRepo.releaseReservation(orderId, voucherIds, customerId);

    this.logger.log(
      `Two-Phase Reservation RELEASED for order ${orderId} (${lockedReservations.length} vouchers returned to wallet)`,
    );

    return {
      success: true,
      released_count: lockedReservations.length,
    };
  }
}
