import { Inject, Injectable, BadRequestException, ConflictException, Logger, Optional } from '@nestjs/common';
import { VoucherRepository } from '@/modules/orders/repositories/voucher.repository.js';
import { PromotionRedisRepository } from '@/modules/orders/repositories/promotion.redis.repository.js';
import { UserVoucherStatus } from '@/modules/orders/enums/user-voucher-status.enum.js';
import { VoucherCategory } from '@/modules/orders/enums/voucher-category.enum.js';
import { CampaignSponsor } from '@/modules/orders/enums/campaign-sponsor.enum.js';
import { Voucher } from '@/modules/orders/entities/voucher.entity.js';
import { VoucherCalculatorService } from '@/modules/orders/services/voucher-calculator.service.js';

export interface ReserveVouchersInput {
  orderId: string;
  userId: string;
  restaurantId?: string;
  voucherIds: string[];
  subtotal: number;
  deliveryFee: number;
  preCalculatedDiscounts?: Record<string, number>;
}

export interface ReserveVouchersOutput {
  success: boolean;
  ticket_token: string;
  order_id: string;
  reserved_vouchers: Array<{
    id: string;
    code: string;
    category: VoucherCategory;
    discount_amount: number;
  }>;
  total_discount_amount: number;
  reserved_until: Date;
}

@Injectable()
export class ReserveVouchersUseCase {
  private readonly logger = new Logger(ReserveVouchersUseCase.name);
  private readonly calculator: VoucherCalculatorService;

  constructor(
    private readonly voucherRepo: VoucherRepository,
    @Inject(PromotionRedisRepository)
    private readonly promoRedisRepo: Pick<PromotionRedisRepository, 'reserveVouchers' | 'releaseReservation'>,
    @Optional() calculator?: VoucherCalculatorService,
  ) {
    this.calculator = calculator ?? new VoucherCalculatorService();
  }

  async execute(input: ReserveVouchersInput): Promise<ReserveVouchersOutput> {
    const { orderId, userId, voucherIds, restaurantId = null } = input;

    if (!voucherIds || voucherIds.length === 0) {
      throw new BadRequestException('Danh sách voucher đặt chỗ không được để trống');
    }

    // 1. Kiểm tra Mutual Exclusion: Không được có 2 voucher cùng nhóm (category)
    const categorySet = new Set<string>();
    const vouchersToLock: Voucher[] = [];
    const vouchersByCategory: Partial<Record<VoucherCategory, { voucher: Voucher }>> = {};

    for (const vId of voucherIds) {
      const v = await this.voucherRepo.findById(vId);
      if (!v || !v.is_active || v.is_deleted) {
        throw new BadRequestException(`Voucher ${vId} không tồn tại hoặc đã ngừng áp dụng`);
      }
      if (v.campaign && v.campaign.emergency_killed) {
        throw new BadRequestException(`Chiến dịch của voucher ${v.code} đã bị tạm ngưng`);
      }
      if (categorySet.has(v.voucher_category)) {
        throw new ConflictException(
          `Xung đột ưu đãi: Không thể áp dụng đồng thời 2 voucher thuộc nhóm ${v.voucher_category}`,
        );
      }
      categorySet.add(v.voucher_category);
      vouchersToLock.push(v);
      vouchersByCategory[v.voucher_category] = { voucher: v };
    }

    // 2. Khóa giữ chỗ trên Redis với TTL 15 phút (900 giây)
    const redisResult = await this.promoRedisRepo.reserveVouchers(orderId, voucherIds, userId, 900);
    if (!redisResult.success) {
      throw new ConflictException('Một trong các voucher đang bị giữ chỗ bởi giao dịch khác');
    }

    const ticketToken = redisResult.ticketToken || `tkt_${orderId}_${Date.now()}`;
    const reservedUntil = new Date(Date.now() + 15 * 60 * 1000);

    // 3. Tính chính xác số tiền giảm theo tầng nếu chưa truyền sẵn
    const stacked = this.calculator.calculateStackedDiscounts({
      vouchersByCategory,
      subtotal: Number(input.subtotal || 0),
      deliveryFee: Number(input.deliveryFee || 0),
    });
    const stackedMap = new Map(stacked.selected_vouchers.map((sv) => [sv.voucher_id, sv.discount_amount]));

    // 4. Ghi nhận bản ghi t_voucher_reservation và cập nhật t_user_voucher sang RESERVED
    let reservedDetails: ReserveVouchersOutput['reserved_vouchers'];
    try {
      reservedDetails = await this.voucherRepo.withVoucherCapacity(voucherIds, async (repository) => {
        const details: ReserveVouchersOutput['reserved_vouchers'] = [];
        const campaigns = new Map<string, { discount: number; merchant: number }>();
        for (const selected of vouchersToLock) {
          const v = await repository.findById(selected.id);
          if (!v || v.campaign?.emergency_killed || !(await repository.hasVoucherCapacity(v.id, userId))) {
            throw new ConflictException('Một trong các voucher đã hết lượt sử dụng hoặc không còn áp dụng được');
          }
          const discount = input.preCalculatedDiscounts?.[v.id] ?? stackedMap.get(v.id) ??
            this.calculator.calculateSingleVoucherDiscount(v, Number(input.subtotal || 0), Number(input.deliveryFee || 0));
          let merchantFunded = 0;
          if (v.campaign) {
            const previous = campaigns.get(v.campaign.id) ?? { discount: 0, merchant: 0 };
            merchantFunded = v.campaign.sponsor_type === CampaignSponsor.CO_FUNDED
              ? this.calculator.calculateFundingSplit(v, discount).merchant_funded : 0;
            const total = { discount: previous.discount + discount, merchant: previous.merchant + merchantFunded };
            if (!(await repository.hasCampaignCapacity(v.campaign.id, total.discount, total.merchant, restaurantId))) {
              throw new ConflictException('Ngân sách chiến dịch không đủ để giữ mã đã chọn');
            }
            campaigns.set(v.campaign.id, total);
          }
          const owned = await repository.findClaimableUserVoucher(userId, v.id);
          await repository.createReservation({
            orderId, voucherId: v.id, userId, userVoucherId: owned?.id ?? null,
            ticketToken, discountAmount: discount, reservedUntil,
            campaignId: v.campaign?.id ?? null, restaurantId, merchantFunded,
          });
          if (owned) {
            await repository.updateUserVoucherStatus(userId, v.id, UserVoucherStatus.RESERVED, owned.id);
          }
          details.push({ id: v.id, code: v.code, category: v.voucher_category, discount_amount: discount });
        }
        return details;
      });
    } catch (error: unknown) {
      try {
        await this.promoRedisRepo.releaseReservation(orderId, voucherIds, userId);
      } catch (releaseError: unknown) {
        this.logger.error(`Failed to release voucher Redis lock for order ${orderId}`, { cause: releaseError });
      }
      throw error;
    }

    this.logger.log(
      `Two-Phase Reservation locked for order ${orderId} (${vouchersToLock.length} vouchers, ticket: ${ticketToken})`,
    );

    return {
      success: true,
      ticket_token: ticketToken,
      order_id: orderId,
      reserved_vouchers: reservedDetails,
      total_discount_amount: reservedDetails.reduce((sum, voucher) => sum + voucher.discount_amount, 0),
      reserved_until: reservedUntil,
    };
  }
}
