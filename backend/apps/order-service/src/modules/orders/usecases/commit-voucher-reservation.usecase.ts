import { ConflictException, Inject, Injectable, Logger, NotFoundException, Optional } from '@nestjs/common';
import { VoucherRepository } from '@/modules/orders/repositories/voucher.repository.js';
import { PromotionRedisRepository } from '@/modules/orders/repositories/promotion.redis.repository.js';
import { UserVoucherStatus } from '@/modules/orders/enums/user-voucher-status.enum.js';
import { ReservationStatus } from '@/modules/orders/enums/reservation-status.enum.js';
import { CampaignSponsor } from '@/modules/orders/enums/campaign-sponsor.enum.js';
import { VoucherCalculatorService } from '@/modules/orders/services/voucher-calculator.service.js';

export interface CommitVoucherInput {
  orderId: string;
  customerId: string;
  restaurantId?: string;
}

export interface CommitVoucherOutput {
  success: boolean;
  order_id: string;
  committed_vouchers_count: number;
  total_discount_amount: number;
  already_committed?: boolean;
}

@Injectable()
export class CommitVoucherReservationUseCase {
  private readonly logger = new Logger(CommitVoucherReservationUseCase.name);
  private readonly calculator: VoucherCalculatorService;

  constructor(
    private readonly voucherRepo: VoucherRepository,
    @Inject(PromotionRedisRepository) private readonly promoRedisRepo: Pick<PromotionRedisRepository, 'releaseReservation'>,
    @Optional() calculator?: VoucherCalculatorService,
  ) {
    this.calculator = calculator ?? new VoucherCalculatorService();
  }

  async execute(input: CommitVoucherInput): Promise<CommitVoucherOutput> {
    const initial = await this.voucherRepo.findReservationsByOrder(input.orderId);
    const voucherIds = initial.filter((reservation) => reservation.status === ReservationStatus.LOCKED)
      .map((reservation) => reservation.voucher_id);
    const result = await this.voucherRepo.withVoucherCapacity(voucherIds, (repository) =>
      this.commit(repository, input));
    if (result.committed_vouchers_count > 0 && !result.already_committed) {
      await this.promoRedisRepo.releaseReservation(input.orderId, voucherIds, input.customerId);
      this.logger.log(`Two-Phase Commit successfully finalized for order ${input.orderId}`);
    }
    return result;
  }

  private async commit(repository: VoucherRepository, input: CommitVoucherInput): Promise<CommitVoucherOutput> {
    const { orderId, customerId, restaurantId } = input;

    const reservations = await repository.findReservationsByOrder(orderId);
    if (!reservations || reservations.length === 0) {
      throw new NotFoundException(`Không tìm thấy phiên giữ chỗ voucher cho đơn hàng ${orderId}`);
    }

    const lockedReservations = reservations.filter(
      (r) => !r.status || r.status === ReservationStatus.LOCKED,
    );
    if (lockedReservations.length === 0) {
      const committedReservations = reservations.filter((r) => r.status === ReservationStatus.COMMITTED);
      if (committedReservations.length > 0) {
        const committedTotal = committedReservations.reduce((s, r) => s + Number(r.discount_amount), 0);
        return {
          success: true,
          order_id: orderId,
          committed_vouchers_count: committedReservations.length,
          total_discount_amount: committedTotal,
          already_committed: true,
        };
      }
      return {
        success: true,
        order_id: orderId,
        committed_vouchers_count: 0,
        total_discount_amount: 0,
      };
    }

    let totalDiscount = 0;
    for (const res of lockedReservations) {
      const v = res.voucher;
      const discount = Number(res.discount_amount);
      totalDiscount += discount;
      const split = this.calculator.calculateFundingSplit(v, discount);
      const restId = res.checkout_restaurant_id ?? restaurantId ?? v.restaurant_id ?? v.target_restaurant_id;
      if (!(await repository.hasVoucherCapacity(res.voucher_id, customerId)) ||
        !(await repository.atomicIncrementUsedQuantity(res.voucher_id))) {
        throw new ConflictException('Mã đã chọn đã hết lượt sử dụng');
      }

      if (v.campaign) {
        const merchantFunded = v.campaign.sponsor_type === CampaignSponsor.CO_FUNDED && restId
          ? split.merchant_funded : 0;
        if (!(await repository.hasCampaignCapacity(v.campaign.id, discount, merchantFunded, restId))) {
          throw new ConflictException('Ngân sách chiến dịch không đủ để chốt mã đã chọn');
        }
        await repository.updateCampaignSpent(v.campaign.id, discount);
        if (restId && merchantFunded > 0) {
          await repository.updateMerchantBudgetSpent(v.campaign.id, restId, merchantFunded);
        }
      }

      // 3. Ghi nhận Sổ Cái / t_voucher_usage
      await repository.createUsage({
        voucher_id: res.voucher_id,
        order_id: orderId,
        customer_id: customerId,
        restaurant_id: restId,
        discount_amount: discount,
        platform_funded_amount: split.platform_funded,
        merchant_funded_amount: split.merchant_funded,
        partner_funded_amount: split.partner_funded,
        campaign_id: v.campaign_id,
      });

      // 4. Cập nhật ví voucher của user sang USED (theo đúng user_voucher_id nếu có)
      if (res.user_voucher_id) {
        await repository.updateUserVoucherStatus(
          customerId,
          res.voucher_id,
          UserVoucherStatus.USED,
          res.user_voucher_id,
        );
      } else {
        await repository.updateUserVoucherStatus(customerId, res.voucher_id, UserVoucherStatus.USED);
      }
    }

    await repository.commitReservations(orderId);

    return {
      success: true,
      order_id: orderId,
      committed_vouchers_count: lockedReservations.length,
      total_discount_amount: totalDiscount,
    };
  }
}
