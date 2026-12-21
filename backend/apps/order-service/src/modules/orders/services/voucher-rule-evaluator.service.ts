import { Injectable, Logger, Optional, Inject } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Voucher } from '@/modules/orders/entities/voucher.entity.js';
import { VoucherRule } from '@/modules/orders/entities/voucher-rule.entity.js';
import { VoucherRepository } from '@/modules/orders/repositories/voucher.repository.js';
import { OrderReadRepository } from '@/modules/orders/repositories/order.read.repository.js';
import { RuleType } from '@/modules/orders/enums/rule-type.enum.js';
import { VoucherSponsor } from '@/modules/orders/enums/voucher-sponsor.enum.js';
import { VoucherCategory } from '@/modules/orders/enums/voucher-category.enum.js';
import { CampaignSponsor } from '@/modules/orders/enums/campaign-sponsor.enum.js';
import { CartItemInput } from '@/modules/orders/services/voucher-calculator.service.js';

export interface RuleEvaluationContext {
  customerId?: string;
  restaurantId: string;
  subtotal: number;
  deliveryFee: number;
  paymentMethod: string;
  items?: CartItemInput[];
  deliveryLat?: number;
  deliveryLng?: number;
  deliveryAddress?: string;
  currentTime?: Date;
  userOrderCount?: number;
  daysSinceLastOrder?: number | null;
  loyaltyTier?: string;
  requireLocation?: boolean;
  hasPriorOrder?: boolean;
}

export interface VoucherEvaluationResult {
  eligible: boolean;
  rejectionReason?: string;
  qualifyingSubtotal?: number;
}

function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

@Injectable()
export class VoucherRuleEvaluatorService {
  private readonly logger = new Logger(VoucherRuleEvaluatorService.name);

  constructor(
    private readonly voucherRepo: VoucherRepository,
    @Optional() @Inject(OrderReadRepository) private readonly orderReadRepo?: OrderReadRepository,
    @Optional() @Inject(ConfigService) private readonly configService?: ConfigService,
  ) {}

  // Checkout reads only data required by the selected rules. Never call the wallet initializer here.
  async checkoutContext(
    base: RuleEvaluationContext, vouchers: Iterable<Voucher>, loadTier: () => Promise<string>,
  ): Promise<RuleEvaluationContext> {
    const ctx: RuleEvaluationContext = { ...base, currentTime: new Date(), requireLocation: true };
    const segments = Array.from(vouchers)
      .flatMap((voucher) => voucher.rules ?? [])
      .filter((rule) => rule.rule_type === RuleType.USER_SEGMENT)
      .map((rule) => rule.rule_payload);
    if (segments.some((payload) => ['FIRST_ORDER', 'CHURN_USER'].includes(String(payload.segment).toUpperCase()))) {
      if (!ctx.customerId || !this.orderReadRepo) throw new Error('Order history unavailable');
      const lastOrder = await this.orderReadRepo.findLastOrderDate(ctx.customerId);
      ctx.hasPriorOrder = lastOrder !== null;
      ctx.daysSinceLastOrder = lastOrder === null ? null : Math.floor((Date.now() - lastOrder.getTime()) / 86_400_000);
    }
    if (segments.some((payload) => Array.isArray(payload.tiers) && payload.tiers.length > 0)) {
      ctx.loyaltyTier = await loadTier();
    }
    return ctx;
  }

  /**
   * Làm giàu ngữ cảnh đánh giá từ DB & User Service nếu caller chưa truyền sẵn.
   */
  async enrichContext(base: RuleEvaluationContext): Promise<RuleEvaluationContext> {
    const ctx: RuleEvaluationContext = {
      ...base,
      paymentMethod: (base.paymentMethod || 'CASH').toUpperCase(),
      currentTime: base.currentTime ?? new Date(),
    };

    if (ctx.customerId && (ctx.userOrderCount === undefined || ctx.daysSinceLastOrder === undefined)) {
      if (this.orderReadRepo && typeof this.orderReadRepo.findHistoryByCustomerId === 'function') {
        try {
          const orders = await this.orderReadRepo.findHistoryByCustomerId(ctx.customerId);
          const nonCancelled = orders.filter((o) => o.status !== 'CANCELLED');
          ctx.userOrderCount = nonCancelled.length;
          if (nonCancelled.length > 0 && nonCancelled[0]?.created_at) {
            const diffMs = Date.now() - new Date(nonCancelled[0].created_at).getTime();
            ctx.daysSinceLastOrder = Math.floor(diffMs / (1000 * 60 * 60 * 24));
          } else {
            ctx.daysSinceLastOrder = null;
          }
        } catch (error: unknown) {
          this.logger.warn(`Failed to fetch customer order history for ${ctx.customerId}`, { cause: error });
          ctx.userOrderCount = ctx.userOrderCount ?? 0;
        }
      } else {
        ctx.userOrderCount = ctx.userOrderCount ?? 0;
      }
    }

    if (ctx.customerId && ctx.loyaltyTier === undefined) {
      const userUrl =
        typeof this.configService?.get === 'function'
          ? this.configService.get<string>('services.userUrl') || process.env.USER_SERVICE_URL
          : process.env.USER_SERVICE_URL;
      if (userUrl) {
        try {
          const res = await fetch(`${userUrl}/internal/loyalty/wallet/${ctx.customerId}`);
          if (res.ok) {
            const data = (await res.json()) as { wallet?: { tier?: string } };
            ctx.loyaltyTier = data.wallet?.tier || 'BRONZE';
          }
        } catch (error: unknown) {
          this.logger.warn(`Failed to resolve loyalty tier for ${ctx.customerId}`, { cause: error });
        }
      }
      ctx.loyaltyTier = ctx.loyaltyTier ?? 'BRONZE';
    }

    return ctx;
  }

  /**
   * Đánh giá toàn diện một Voucher dựa trên Core Limits + Strategy Composite Rules.
   */
  async evaluateVoucher(voucher: Voucher, ctx: RuleEvaluationContext): Promise<VoucherEvaluationResult> {
    const now = ctx.currentTime ?? new Date();

    // 1. Active & Soft-delete check
    if (!voucher.is_active || voucher.is_deleted) {
      return { eligible: false, rejectionReason: 'Voucher hiện đang tạm ngưng hoặc không tồn tại' };
    }

    // 2. Campaign Emergency Kill Switch & Total Budget Cap
    if (voucher.campaign) {
      if (voucher.campaign.emergency_killed) {
        return { eligible: false, rejectionReason: 'Chiến dịch tạm ngưng theo lệnh điều hành' };
      }
      if (Number(voucher.campaign.current_spent_amount) >= Number(voucher.campaign.total_budget_amount)) {
        return { eligible: false, rejectionReason: 'Ngân sách chiến dịch đã đạt giới hạn tối đa' };
      }
      if (voucher.campaign.sponsor_type === CampaignSponsor.CO_FUNDED && ctx.restaurantId) {
        if (typeof this.voucherRepo.findMerchantBudget === 'function') {
          const budget = await this.voucherRepo.findMerchantBudget(voucher.campaign.id, ctx.restaurantId);
          if (budget) {
            if (!budget.is_active || Number(budget.current_spent_amount) >= Number(budget.merchant_budget_cap)) {
              return {
                eligible: false,
                rejectionReason: 'Ngân sách đồng tài trợ của quán cho chiến dịch này đã đạt trần',
              };
            }
          }
        }
      }
    }

    // 3. Validity window
    if (now < new Date(voucher.valid_from) || now > new Date(voucher.valid_to)) {
      return { eligible: false, rejectionReason: 'Voucher chưa đến đợt hoặc đã hết hạn' };
    }

    // 4. Golden Hours
    if (
      voucher.start_hour !== null &&
      voucher.start_hour !== undefined &&
      voucher.end_hour !== null &&
      voucher.end_hour !== undefined
    ) {
      const currentHour = now.getHours();
      if (currentHour < voucher.start_hour || currentHour >= voucher.end_hour) {
        return {
          eligible: false,
          rejectionReason: `Chỉ áp dụng trong khung giờ vàng ${voucher.start_hour}h:00 - ${voucher.end_hour}h:00`,
        };
      }
    }

    // 5. Global quantity
    if (voucher.used_quantity >= voucher.total_quantity) {
      return { eligible: false, rejectionReason: 'Voucher đã hết lượt sử dụng trên toàn hệ thống' };
    }

    // 6. Merchant Restaurant Targeting
    if (
      voucher.sponsor_type === VoucherSponsor.MERCHANT ||
      voucher.voucher_category === VoucherCategory.MERCHANT_DISCOUNT
    ) {
      const targetRestId = voucher.restaurant_id || voucher.target_restaurant_id;
      if (targetRestId && targetRestId !== ctx.restaurantId) {
        return { eligible: false, rejectionReason: 'Chỉ áp dụng cho đơn hàng tại quán phát hành' };
      }
    }

    // 7. Minimum order amount
    if (ctx.subtotal < Number(voucher.min_order_amount)) {
      const diff = Number(voucher.min_order_amount) - ctx.subtotal;
      return {
        eligible: false,
        rejectionReason: `Đơn tối thiểu ${Number(voucher.min_order_amount).toLocaleString('vi-VN')}đ (cần thêm ${diff.toLocaleString('vi-VN')}đ)`,
      };
    }

    // 8. Max usage per user (committed usages + active locked reservations)
    if (ctx.customerId) {
      const usageCount =
        typeof this.voucherRepo.countUserUsage === 'function'
          ? await this.voucherRepo.countUserUsage(voucher.id, ctx.customerId)
          : 0;
      const activeResCount =
        typeof this.voucherRepo.countUserActiveReservations === 'function'
          ? await this.voucherRepo.countUserActiveReservations(voucher.id, ctx.customerId)
          : 0;
      if (usageCount + activeResCount >= voucher.max_usage_per_user) {
        return {
          eligible: false,
          rejectionReason: `Bạn đã đạt giới hạn sử dụng (${voucher.max_usage_per_user} lượt) cho mã này`,
        };
      }
    }

    // 9. Strategy Rules (m_voucher_rule)
    let qualifyingSubtotal: number | undefined;
    if (voucher.rules && voucher.rules.length > 0) {
      for (const rule of voucher.rules) {
        const ruleRes = this.evaluateRule(rule, ctx);
        if (!ruleRes.eligible) {
          return ruleRes;
        }
        if (ruleRes.qualifyingSubtotal !== undefined) {
          qualifyingSubtotal =
            qualifyingSubtotal === undefined
              ? ruleRes.qualifyingSubtotal
              : Math.min(qualifyingSubtotal, ruleRes.qualifyingSubtotal);
        }
      }
    }

    return { eligible: true, qualifyingSubtotal };
  }

  private evaluateRule(rule: VoucherRule, ctx: RuleEvaluationContext): VoucherEvaluationResult {
    const payload = rule.rule_payload || {};

    switch (rule.rule_type) {
      case RuleType.USER_SEGMENT: {
        const segment = typeof payload.segment === 'string' ? payload.segment.toUpperCase() : undefined;
        const tiers = Array.isArray(payload.tiers)
          ? (payload.tiers as string[]).map((t) => String(t).toUpperCase())
          : undefined;
        const whitelistIds = Array.isArray(payload.whitelist_user_ids)
          ? (payload.whitelist_user_ids as string[])
          : undefined;

        if (segment === 'FIRST_ORDER') {
          if (ctx.hasPriorOrder ?? ((ctx.userOrderCount ?? 0) > 0)) {
            return {
              eligible: false,
              rejectionReason: rule.error_message || 'Chỉ áp dụng cho khách hàng đặt đơn đầu tiên',
            };
          }
        } else if (segment === 'CHURN_USER') {
          const requiredInactiveDays = Number(payload.inactive_days ?? 30);
          if (ctx.daysSinceLastOrder === null || ctx.daysSinceLastOrder === undefined || ctx.daysSinceLastOrder < requiredInactiveDays) {
            return {
              eligible: false,
              rejectionReason:
                rule.error_message || `Chỉ áp dụng cho khách hàng quay lại sau ${requiredInactiveDays} ngày`,
            };
          }
        }

        if (tiers && tiers.length > 0) {
          const userTier = (ctx.loyaltyTier || 'BRONZE').toUpperCase();
          if (!tiers.includes(userTier)) {
            return {
              eligible: false,
              rejectionReason: rule.error_message || `Chỉ áp dụng cho hạng thành viên: ${tiers.join(', ')}`,
            };
          }
        }

        if (whitelistIds && whitelistIds.length > 0 && (!ctx.customerId || !whitelistIds.includes(ctx.customerId))) {
          return {
            eligible: false,
            rejectionReason: rule.error_message || 'Tài khoản không thuộc danh sách khách hàng ưu tiên',
          };
        }

        return { eligible: true };
      }

      case RuleType.PAYMENT_METHOD: {
        const allowed = Array.isArray(payload.allowed_methods)
          ? (payload.allowed_methods as string[]).map((m) => String(m).toUpperCase())
          : undefined;
        const excluded = Array.isArray(payload.excluded_methods)
          ? (payload.excluded_methods as string[]).map((m) => String(m).toUpperCase())
          : undefined;
        const currentMethod = ctx.paymentMethod.toUpperCase();
        // Treat CASH and COD as equivalent aliases for cash-on-delivery
        const normalizedMatches = (list: string[]) =>
          list.includes(currentMethod) ||
          (currentMethod === 'COD' && list.includes('CASH')) ||
          (currentMethod === 'CASH' && list.includes('COD'));

        if (allowed && allowed.length > 0 && !normalizedMatches(allowed)) {
          return {
            eligible: false,
            rejectionReason: rule.error_message || `Chỉ áp dụng khi thanh toán bằng ${allowed.join(', ')}`,
          };
        }
        if (excluded && excluded.length > 0 && normalizedMatches(excluded)) {
          return {
            eligible: false,
            rejectionReason: rule.error_message || `Không áp dụng cho phương thức thanh toán ${currentMethod}`,
          };
        }
        return { eligible: true };
      }

      case RuleType.MENU_CATEGORY: {
        if (!ctx.items || ctx.items.length === 0) {
          return { eligible: true };
        }
        const categories = Array.isArray(payload.categories)
          ? (payload.categories as string[]).map((c) => String(c).toLowerCase())
          : [];
        if (categories.length === 0) return { eligible: true };

        const matchedItems = ctx.items.filter((item) => {
          const itemCat = (item.category || '').toLowerCase();
          const itemName = (item.name || '').toLowerCase();
          return categories.some((cat) => itemCat.includes(cat) || itemName.includes(cat));
        });

        if (matchedItems.length === 0) {
          return {
            eligible: false,
            rejectionReason:
              rule.error_message || `Chỉ áp dụng cho danh mục món: ${categories.join(', ')}`,
          };
        }
        const qualifyingSum = matchedItems.reduce(
          (sum, it) => sum + Number(it.unit_price) * Number(it.quantity),
          0,
        );
        return { eligible: true, qualifyingSubtotal: qualifyingSum };
      }

      case RuleType.MENU_ITEM: {
        if (!ctx.items || ctx.items.length === 0) {
          return { eligible: true };
        }
        const itemIds = Array.isArray(payload.item_ids) ? (payload.item_ids as string[]) : [];
        if (itemIds.length === 0) return { eligible: true };

        const matchedItems = ctx.items.filter((item) => itemIds.includes(item.menu_item_id));
        if (matchedItems.length === 0) {
          return {
            eligible: false,
            rejectionReason: rule.error_message || 'Giỏ hàng chưa có món áp dụng ưu đãi này',
          };
        }
        const qualifyingSum = matchedItems.reduce(
          (sum, it) => sum + Number(it.unit_price) * Number(it.quantity),
          0,
        );
        return { eligible: true, qualifyingSubtotal: qualifyingSum };
      }

      case RuleType.GEO_FENCE: {
        const maxRadiusKm = payload.max_radius_km !== undefined ? Number(payload.max_radius_km) : undefined;
        const centerLat = payload.center_lat !== undefined ? Number(payload.center_lat) : undefined;
        const centerLng = payload.center_lng !== undefined ? Number(payload.center_lng) : undefined;
        const allowedAreas = Array.isArray(payload.allowed_areas)
          ? (payload.allowed_areas as string[]).map((a) => String(a).toLowerCase())
          : undefined;

        if (ctx.requireLocation && maxRadiusKm !== undefined &&
          (centerLat === undefined || centerLng === undefined || ctx.deliveryLat === undefined || ctx.deliveryLng === undefined)) {
          return { eligible: false, rejectionReason: 'Cần tọa độ giao hàng để kiểm tra phạm vi áp dụng mã.' };
        }

        if (
          maxRadiusKm !== undefined &&
          centerLat !== undefined &&
          centerLng !== undefined &&
          ctx.deliveryLat !== undefined &&
          ctx.deliveryLng !== undefined
        ) {
          const dist = haversineKm(centerLat, centerLng, ctx.deliveryLat, ctx.deliveryLng);
          if (dist > maxRadiusKm) {
            return {
              eligible: false,
              rejectionReason:
                rule.error_message || `Chỉ áp dụng trong bán kính ${maxRadiusKm}km`,
            };
          }
        }

        if (allowedAreas && allowedAreas.length > 0 && ctx.deliveryAddress) {
          const addr = ctx.deliveryAddress.toLowerCase();
          if (!allowedAreas.some((area) => addr.includes(area))) {
            return {
              eligible: false,
              rejectionReason:
                rule.error_message || `Chỉ áp dụng tại khu vực: ${allowedAreas.join(', ')}`,
            };
          }
        }

        return { eligible: true };
      }

      default:
        return { eligible: true };
    }
  }
}
