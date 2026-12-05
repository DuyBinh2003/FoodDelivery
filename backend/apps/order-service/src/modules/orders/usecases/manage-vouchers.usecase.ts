import {
  Injectable,
  NotFoundException,
  ForbiddenException,
  BadRequestException,
  Logger,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { VoucherRepository } from '@/modules/orders/repositories/voucher.repository.js';
import { Voucher } from '@/modules/orders/entities/voucher.entity.js';
import { VoucherSponsor } from '@/modules/orders/enums/voucher-sponsor.enum.js';
import { UserRole } from '@/common/enums/user-role.enum.js';
import { UpdateVoucherDto } from '@/modules/orders/dto/update-voucher.dto.js';

export interface ActorIdentity {
  userId: string;
  role: string;
}

@Injectable()
export class ManageVouchersUseCase {
  private readonly logger = new Logger(ManageVouchersUseCase.name);

  constructor(
    private readonly voucherRepo: VoucherRepository,
    private readonly configService: ConfigService,
  ) {}

  /**
   * Xác thực nhà hàng thuộc quyền sở hữu của RESTAURANT_OWNER thông qua restaurant-service.
   */
  async assertRestaurantOwnership(actor: ActorIdentity, targetRestaurantId?: string | null): Promise<string> {
    if (actor.role === UserRole.ADMIN) {
      return targetRestaurantId ?? '';
    }

    if (actor.role !== UserRole.RESTAURANT_OWNER) {
      throw new ForbiddenException('Chỉ Quản trị viên hoặc Đối tác Nhà hàng mới có quyền quản lý voucher');
    }

    const restaurantUrl =
      this.configService.get<string>('services.restaurantUrl') || process.env.RESTAURANT_SERVICE_URL;
    if (!restaurantUrl) {
      throw new BadRequestException('Thiếu cấu hình RESTAURANT_SERVICE_URL để xác thực nhà hàng');
    }

    let ownedRestaurantId: string | null = null;
    try {
      const res = await fetch(`${restaurantUrl}/internal/restaurants/by-owner/${actor.userId}`);
      if (res.ok) {
        const data = (await res.json()) as { id?: string };
        ownedRestaurantId = data.id ?? null;
      }
    } catch (error: unknown) {
      this.logger.warn(`Failed to verify restaurant ownership for user ${actor.userId}`, { cause: error });
      throw new BadRequestException('Không thể xác thực quyền sở hữu nhà hàng vào lúc này', { cause: error });
    }

    if (!ownedRestaurantId) {
      throw new ForbiddenException('Tài khoản của bạn chưa liên kết với nhà hàng nào');
    }

    if (targetRestaurantId && targetRestaurantId !== ownedRestaurantId) {
      throw new ForbiddenException('Bạn không có quyền thao tác trên voucher của nhà hàng khác');
    }

    return ownedRestaurantId;
  }

  async listManageVouchers(
    actor: ActorIdentity,
    filters: {
      restaurantId?: string;
      sponsorType?: VoucherSponsor;
      campaignId?: string;
      isActive?: boolean;
      search?: string;
    },
  ): Promise<Voucher[]> {
    if (actor.role === UserRole.RESTAURANT_OWNER) {
      const ownedRestaurantId = await this.assertRestaurantOwnership(actor, filters.restaurantId);
      return this.voucherRepo.findManageVouchers({
        ...filters,
        restaurantId: ownedRestaurantId,
      });
    }
    if (actor.role !== UserRole.ADMIN) {
      throw new ForbiddenException('Không có quyền truy cập danh sách quản trị voucher');
    }
    return this.voucherRepo.findManageVouchers(filters);
  }

  async updateVoucher(actor: ActorIdentity, voucherId: string, dto: UpdateVoucherDto): Promise<Voucher> {
    const existing = await this.voucherRepo.findById(voucherId);
    if (!existing) {
      throw new NotFoundException(`Voucher ${voucherId} không tồn tại`);
    }

    if (actor.role === UserRole.RESTAURANT_OWNER) {
      const targetRestId = existing.restaurant_id || existing.target_restaurant_id;
      await this.assertRestaurantOwnership(actor, targetRestId || 'mismatch');
    } else if (actor.role !== UserRole.ADMIN) {
      throw new ForbiddenException('Không có quyền chỉnh sửa voucher');
    }

    const validFrom = dto.valid_from ? new Date(dto.valid_from) : existing.valid_from;
    const validTo = dto.valid_to ? new Date(dto.valid_to) : existing.valid_to;
    if (validFrom >= validTo) {
      throw new BadRequestException('Thời điểm bắt đầu phải trước thời điểm kết thúc');
    }

    const startHour = dto.start_hour !== undefined ? dto.start_hour : existing.start_hour;
    const endHour = dto.end_hour !== undefined ? dto.end_hour : existing.end_hour;
    if (startHour !== null && startHour !== undefined && endHour !== null && endHour !== undefined && startHour >= endHour) {
      throw new BadRequestException('Khung giờ vàng bắt đầu phải nhỏ hơn khung giờ vàng kết thúc');
    }

    const updated = await this.voucherRepo.updateVoucher(
      voucherId,
      {
        name: dto.name,
        description: dto.description,
        voucher_type: dto.voucher_type,
        voucher_category: dto.voucher_category,
        distribution_type: dto.distribution_type,
        campaign_id: dto.campaign_id,
        discount_value: dto.discount_value,
        max_discount_amount: dto.max_discount_amount,
        min_order_amount: dto.min_order_amount,
        total_quantity: dto.total_quantity,
        max_claims_per_user: dto.max_claims_per_user,
        max_usage_per_user: dto.max_usage_per_user,
        valid_from: dto.valid_from ? validFrom : undefined,
        valid_to: dto.valid_to ? validTo : undefined,
        start_hour: dto.start_hour,
        end_hour: dto.end_hour,
        is_active: dto.is_active,
      },
      dto.rules,
    );

    if (!updated) {
      throw new NotFoundException(`Voucher ${voucherId} không tồn tại sau khi cập nhật`);
    }
    return updated;
  }

  async deleteVoucher(actor: ActorIdentity, voucherId: string): Promise<{ success: boolean }> {
    const existing = await this.voucherRepo.findById(voucherId);
    if (!existing) {
      throw new NotFoundException(`Voucher ${voucherId} không tồn tại`);
    }

    if (actor.role === UserRole.RESTAURANT_OWNER) {
      const targetRestId = existing.restaurant_id || existing.target_restaurant_id;
      await this.assertRestaurantOwnership(actor, targetRestId || 'mismatch');
    } else if (actor.role !== UserRole.ADMIN) {
      throw new ForbiddenException('Không có quyền xóa voucher');
    }

    await this.voucherRepo.softDeleteVoucher(voucherId);
    return { success: true };
  }
}
