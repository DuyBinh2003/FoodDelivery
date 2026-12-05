import { Injectable, ConflictException, BadRequestException, Logger } from '@nestjs/common';
import { VoucherRepository } from '@/modules/orders/repositories/voucher.repository.js';
import type { CreateVoucherDto } from '@/modules/orders/dto/create-voucher.dto.js';
import { VoucherSponsor } from '@/modules/orders/enums/voucher-sponsor.enum.js';
import { VoucherCategory } from '@/modules/orders/enums/voucher-category.enum.js';
import { VoucherType } from '@/modules/orders/enums/voucher-type.enum.js';
import { DistributionType } from '@/modules/orders/enums/distribution-type.enum.js';
import type { Voucher } from '@/modules/orders/entities/voucher.entity.js';

@Injectable()
export class CreateVoucherUseCase {
  private readonly logger = new Logger(CreateVoucherUseCase.name);

  constructor(private readonly voucherRepo: VoucherRepository) {}

  async execute(dto: CreateVoucherDto): Promise<Voucher> {
    const existing = await this.voucherRepo.findByCode(dto.code);
    if (existing) {
      throw new ConflictException(`Mã ưu đãi '${dto.code.toUpperCase()}' đã tồn tại trong hệ thống.`);
    }

    if (dto.sponsor_type === VoucherSponsor.MERCHANT && !dto.restaurant_id) {
      throw new BadRequestException('Voucher do Đối tác tài trợ bắt buộc phải gắn với restaurant_id cụ thể.');
    }

    const validFrom = new Date(dto.valid_from);
    const validTo = new Date(dto.valid_to);

    if (validFrom >= validTo) {
      throw new BadRequestException('Thời điểm bắt đầu có hiệu lực phải trước thời điểm kết thúc.');
    }

    if (
      dto.start_hour !== undefined &&
      dto.end_hour !== undefined &&
      dto.start_hour >= dto.end_hour
    ) {
      throw new BadRequestException('Khung giờ vàng bắt đầu phải nhỏ hơn khung giờ vàng kết thúc.');
    }

    if (dto.voucher_type === VoucherType.PERCENTAGE && dto.discount_value > 100) {
      throw new BadRequestException('Giá trị giảm phần trăm không được vượt quá 100%.');
    }

    const inferredCategory =
      dto.voucher_category ??
      (dto.voucher_type === VoucherType.FREE_SHIPPING
        ? VoucherCategory.FREE_SHIPPING
        : dto.sponsor_type === VoucherSponsor.MERCHANT
          ? VoucherCategory.MERCHANT_DISCOUNT
          : dto.sponsor_type === VoucherSponsor.PAYMENT_PARTNER
            ? VoucherCategory.PAYMENT_DISCOUNT
            : VoucherCategory.PLATFORM_DISCOUNT);

    return this.voucherRepo.createVoucher(
      {
        code: dto.code,
        name: dto.name,
        description: dto.description ?? null,
        voucher_type: dto.voucher_type,
        voucher_category: inferredCategory,
        distribution_type: dto.distribution_type ?? DistributionType.COLLECTIBLE,
        sponsor_type: dto.sponsor_type,
        campaign_id: dto.campaign_id ?? null,
        restaurant_id: dto.restaurant_id ?? null,
        target_restaurant_id: dto.restaurant_id ?? null,
        discount_value: dto.discount_value,
        max_discount_amount: dto.max_discount_amount ?? null,
        min_order_amount: dto.min_order_amount ?? 0,
        total_quantity: dto.total_quantity,
        max_claims_per_user: dto.max_claims_per_user ?? 1,
        max_usage_per_user: dto.max_usage_per_user ?? 1,
        valid_from: validFrom,
        valid_to: validTo,
        start_hour: dto.start_hour ?? null,
        end_hour: dto.end_hour ?? null,
        is_active: dto.is_active ?? true,
      },
      dto.rules,
    );
  }
}
