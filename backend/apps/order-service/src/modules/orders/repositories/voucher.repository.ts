import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import { Voucher } from '@/modules/orders/entities/voucher.entity.js';
import { VoucherUsage } from '@/modules/orders/entities/voucher-usage.entity.js';
import { Campaign } from '@/modules/orders/entities/campaign.entity.js';
import { VoucherRule } from '@/modules/orders/entities/voucher-rule.entity.js';
import { UserVoucher } from '@/modules/orders/entities/user-voucher.entity.js';
import { VoucherReservation } from '@/modules/orders/entities/voucher-reservation.entity.js';
import { MerchantCampaignBudget } from '@/modules/orders/entities/merchant-campaign-budget.entity.js';
import { VoucherUsageStatus } from '@/modules/orders/enums/voucher-usage-status.enum.js';
import { VoucherSponsor } from '@/modules/orders/enums/voucher-sponsor.enum.js';
import { UserVoucherStatus } from '@/modules/orders/enums/user-voucher-status.enum.js';
import { ReservationStatus } from '@/modules/orders/enums/reservation-status.enum.js';
import { CampaignSponsor } from '@/modules/orders/enums/campaign-sponsor.enum.js';
import { RuleType } from '@/modules/orders/enums/rule-type.enum.js';

@Injectable()
export class VoucherRepository {
  private readonly logger = new Logger(VoucherRepository.name);

  constructor(
    @InjectRepository(Voucher)
    private readonly voucherRepo: Repository<Voucher>,
    @InjectRepository(VoucherUsage)
    private readonly usageRepo: Repository<VoucherUsage>,
    @InjectRepository(Campaign)
    private readonly campaignRepo: Repository<Campaign>,
    @InjectRepository(VoucherRule)
    private readonly ruleRepo: Repository<VoucherRule>,
    @InjectRepository(UserVoucher)
    private readonly userVoucherRepo: Repository<UserVoucher>,
    @InjectRepository(VoucherReservation)
    private readonly reservationRepo: Repository<VoucherReservation>,
    @InjectRepository(MerchantCampaignBudget)
    private readonly merchantBudgetRepo: Repository<MerchantCampaignBudget>,
  ) {}

  async withVoucherCapacity<T>(
    voucherIds: string[], operation: (repository: VoucherRepository) => Promise<T>,
  ): Promise<T> {
    return this.voucherRepo.manager.transaction(async (tx) => {
      const vouchers: Array<{ campaign_id: string | null }> = await tx.query(
        'SELECT campaign_id FROM schema_order.m_voucher WHERE id = ANY($1::uuid[]) ORDER BY id FOR UPDATE',
        [voucherIds],
      );
      const campaignIds = vouchers.flatMap(({ campaign_id }) => campaign_id ? [campaign_id] : []);
      if (campaignIds.length > 0) {
        await tx.query('SELECT id FROM schema_order.m_campaign WHERE id = ANY($1::uuid[]) ORDER BY id FOR UPDATE', [campaignIds]);
      }
      return operation(new VoucherRepository(
        tx.getRepository(Voucher), tx.getRepository(VoucherUsage), tx.getRepository(Campaign),
        tx.getRepository(VoucherRule), tx.getRepository(UserVoucher), tx.getRepository(VoucherReservation),
        tx.getRepository(MerchantCampaignBudget),
      ));
    });
  }

  async hasVoucherCapacity(voucherId: string, customerId: string): Promise<boolean> {
    const [capacity]: Array<{ available: boolean }> = await this.voucherRepo.query(
      `SELECT v.is_active AND NOT v.is_deleted
         AND v.used_quantity + (SELECT COUNT(*) FROM schema_order.t_voucher_reservation r
           WHERE r.voucher_id = v.id AND r.status = 'CHECKOUT_HELD') < v.total_quantity
         AND (SELECT COUNT(*) FROM schema_order.t_voucher_usage u
           WHERE u.voucher_id = v.id AND u.customer_id = $2 AND u.status = 'APPLIED')
           + (SELECT COUNT(*) FROM schema_order.t_voucher_reservation r
           WHERE r.voucher_id = v.id AND r.user_id = $2 AND r.status = 'CHECKOUT_HELD') < v.max_usage_per_user
         AS available
       FROM schema_order.m_voucher v WHERE v.id = $1`,
      [voucherId, customerId],
    );
    return capacity?.available === true;
  }

  async hasCampaignCapacity(
    campaignId: string, discount: number, merchantFunded: number, restaurantId: string | null,
  ): Promise<boolean> {
    const [capacity]: Array<{ available: boolean }> = await this.campaignRepo.query(
      `SELECT c.current_spent_amount + $2::numeric + COALESCE(
         (SELECT SUM(r.discount_amount) FROM schema_order.t_voucher_reservation r
          WHERE r.checkout_campaign_id = c.id AND r.status = 'CHECKOUT_HELD'), 0
       ) <= c.total_budget_amount AND ($3::numeric = 0 OR NOT EXISTS (
         SELECT 1 FROM schema_order.m_merchant_campaign_budget b
         CROSS JOIN LATERAL (
           SELECT COALESCE(SUM(r.checkout_merchant_funded), 0) AS amount
           FROM schema_order.t_voucher_reservation r
           WHERE r.checkout_campaign_id = c.id AND r.status = 'CHECKOUT_HELD'
             AND r.checkout_restaurant_id = b.restaurant_id
         ) held
         WHERE b.campaign_id = c.id
           AND (b.restaurant_id = $4::uuid OR ($4::uuid IS NULL AND held.amount > 0))
           AND b.current_spent_amount + held.amount + $3::numeric > b.merchant_budget_cap
       )) AS available FROM schema_order.m_campaign c WHERE c.id = $1`,
      [campaignId, discount, merchantFunded, restaurantId],
    );
    return capacity?.available === true;
  }

  async findByCode(code: string): Promise<Voucher | null> {
    return this.voucherRepo.findOne({
      where: {
        code: code.trim().toUpperCase(),
        is_deleted: false,
      },
      relations: { rules: true, campaign: true },
    });
  }

  async findById(id: string): Promise<Voucher | null> {
    return this.voucherRepo.findOne({
      where: {
        id,
        is_deleted: false,
      },
      relations: { rules: true, campaign: true },
    });
  }

  async findByIds(ids: string[]): Promise<Voucher[]> {
    if (!ids || ids.length === 0) return [];
    return this.voucherRepo.find({
      where: {
        id: In(ids),
        is_deleted: false,
      },
      relations: { rules: true, campaign: true },
    });
  }

  async findByCodes(codes: string[]): Promise<Voucher[]> {
    const normalized = codes.map((c) => c.trim().toUpperCase()).filter(Boolean);
    if (normalized.length === 0) return [];
    return this.voucherRepo.find({
      where: {
        code: In(normalized),
        is_deleted: false,
      },
      relations: { rules: true, campaign: true },
    });
  }

  async createVoucher(
    data: Partial<Voucher>,
    rules?: Array<{
      rule_type: RuleType;
      operator?: string;
      rule_payload: Record<string, unknown>;
      error_message: string;
    }>,
  ): Promise<Voucher> {
    const voucher = this.voucherRepo.create({
      ...data,
      code: data.code?.trim().toUpperCase(),
    });
    const saved = await this.voucherRepo.save(voucher);
    if (rules && rules.length > 0) {
      const ruleEntities = rules.map((r) =>
        this.ruleRepo.create({
          voucher_id: saved.id,
          rule_type: r.rule_type,
          operator: r.operator || 'IN',
          rule_payload: r.rule_payload,
          error_message: r.error_message,
        }),
      );
      await this.ruleRepo.save(ruleEntities);
    }
    return (await this.findById(saved.id)) ?? saved;
  }

  async updateVoucher(
    id: string,
    data: Partial<Voucher>,
    rules?: Array<{
      rule_type: RuleType;
      operator?: string;
      rule_payload: Record<string, unknown>;
      error_message: string;
    }>,
  ): Promise<Voucher | null> {
    const { campaign: _campaign, usages: _usages, rules: _rules, ...scalarFields } = data;
    void _campaign;
    void _usages;
    void _rules;
    const cleanPayload: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(scalarFields)) {
      if (v !== undefined) {
        cleanPayload[k] = k === 'code' && typeof v === 'string' ? v.trim().toUpperCase() : v;
      }
    }
    if (Object.keys(cleanPayload).length > 0) {
      await this.voucherRepo.update(id, cleanPayload);
    }
    if (rules !== undefined) {
      await this.ruleRepo.delete({ voucher_id: id });
      if (rules.length > 0) {
        const ruleEntities = rules.map((r) =>
          this.ruleRepo.create({
            voucher_id: id,
            rule_type: r.rule_type,
            operator: r.operator || 'IN',
            rule_payload: r.rule_payload,
            error_message: r.error_message,
          }),
        );
        await this.ruleRepo.save(ruleEntities);
      }
    }
    return this.findById(id);
  }

  async softDeleteVoucher(id: string): Promise<boolean> {
    const result = await this.voucherRepo.update(id, { is_deleted: true, is_active: false });
    return (result.affected ?? 0) > 0;
  }

  async findManageVouchers(filters: {
    restaurantId?: string;
    sponsorType?: VoucherSponsor;
    campaignId?: string;
    isActive?: boolean;
    search?: string;
  }): Promise<Voucher[]> {
    const qb = this.voucherRepo
      .createQueryBuilder('v')
      .leftJoinAndSelect('v.campaign', 'campaign')
      .leftJoinAndSelect('v.rules', 'rules')
      .where('v.is_deleted = false');

    if (filters.restaurantId) {
      qb.andWhere('(v.restaurant_id = :restaurantId OR v.target_restaurant_id = :restaurantId)', {
        restaurantId: filters.restaurantId,
      });
    }
    if (filters.sponsorType) {
      qb.andWhere('v.sponsor_type = :sponsorType', { sponsorType: filters.sponsorType });
    }
    if (filters.campaignId) {
      qb.andWhere('v.campaign_id = :campaignId', { campaignId: filters.campaignId });
    }
    if (filters.isActive !== undefined) {
      qb.andWhere('v.is_active = :isActive', { isActive: filters.isActive });
    }
    if (filters.search) {
      qb.andWhere('(v.code ILIKE :search OR v.name ILIKE :search)', {
        search: `%${filters.search.trim()}%`,
      });
    }

    return qb.orderBy('v.created_at', 'DESC').getMany();
  }

  async findActiveVouchers(restaurantId?: string): Promise<Voucher[]> {
    const query = this.voucherRepo.createQueryBuilder('v')
      .leftJoinAndSelect('v.campaign', 'campaign')
      .leftJoinAndSelect('v.rules', 'rules')
      .where('v.is_active = true')
      .andWhere('v.is_deleted = false')
      .andWhere('v.valid_from <= CURRENT_TIMESTAMP')
      .andWhere('v.valid_to >= CURRENT_TIMESTAMP')
      .andWhere('v.used_quantity < v.total_quantity')
      .andWhere('(campaign.id IS NULL OR campaign.emergency_killed = false)');

    if (restaurantId) {
      query.andWhere(
        '(v.sponsor_type != :merchant OR (v.sponsor_type = :merchant AND (v.restaurant_id = :restaurantId OR v.target_restaurant_id = :restaurantId)))',
        {
          merchant: VoucherSponsor.MERCHANT,
          restaurantId,
        },
      );
    } else {
      query.andWhere('v.sponsor_type != :merchant', { merchant: VoucherSponsor.MERCHANT });
    }

    return query.orderBy('v.created_at', 'DESC').getMany();
  }

  async countUserUsage(voucherId: string, customerId: string): Promise<number> {
    return this.usageRepo.count({
      where: {
        voucher_id: voucherId,
        customer_id: customerId,
        status: VoucherUsageStatus.APPLIED,
      },
    });
  }

  async atomicIncrementUsedQuantity(voucherId: string): Promise<boolean> {
    const result = await this.voucherRepo
      .createQueryBuilder()
      .update(Voucher)
      .set({
        used_quantity: () => 'used_quantity + 1',
      })
      .where('id = :id AND used_quantity < total_quantity AND is_active = true AND is_deleted = false', {
        id: voucherId,
      })
      .execute();

    return (result.affected ?? 0) > 0;
  }

  async atomicDecrementUsedQuantity(voucherId: string): Promise<boolean> {
    const result = await this.voucherRepo
      .createQueryBuilder()
      .update(Voucher)
      .set({
        used_quantity: () => 'GREATEST(0, used_quantity - 1)',
      })
      .where('id = :id', { id: voucherId })
      .execute();

    return (result.affected ?? 0) > 0;
  }

  async atomicIncrementClaimedQuantity(voucherId: string): Promise<boolean> {
    const result = await this.voucherRepo
      .createQueryBuilder()
      .update(Voucher)
      .set({
        claimed_quantity: () => 'claimed_quantity + 1',
      })
      .where('id = :id', { id: voucherId })
      .execute();

    return (result.affected ?? 0) > 0;
  }

  async createUsage(data: Partial<VoucherUsage>): Promise<VoucherUsage> {
    const usage = this.usageRepo.create({
      ...data,
      status: VoucherUsageStatus.APPLIED,
    });
    return this.usageRepo.save(usage);
  }

  async findUsageByOrder(orderId: string): Promise<VoucherUsage | null> {
    return this.usageRepo.findOne({
      where: { order_id: orderId },
      relations: { voucher: true, campaign: true },
    });
  }

  async findUsagesByOrder(orderId: string): Promise<VoucherUsage[]> {
    return this.usageRepo.find({
      where: { order_id: orderId },
      relations: { voucher: true, campaign: true },
    });
  }

  async revertUsage(usageId: string): Promise<void> {
    await this.usageRepo.update(usageId, {
      status: VoucherUsageStatus.REVERTED,
      reverted_at: new Date(),
    });
  }

  // --- ENTERPRISE VOUCHER WALLET & FLASH SALE ---
  async claimVoucherForUser(params: {
    userId: string;
    voucherId: string;
    deviceFingerprint: string;
    expiresAt: Date;
  }): Promise<UserVoucher> {
    const userVoucher = this.userVoucherRepo.create({
      user_id: params.userId,
      voucher_id: params.voucherId,
      device_fingerprint: params.deviceFingerprint,
      expires_at: params.expiresAt,
      status: UserVoucherStatus.AVAILABLE,
    });
    const saved = await this.userVoucherRepo.save(userVoucher);
    await this.atomicIncrementClaimedQuantity(params.voucherId);
    return saved;
  }

  async getUserVouchers(userId: string, status?: UserVoucherStatus): Promise<UserVoucher[]> {
    const query = this.userVoucherRepo.createQueryBuilder('uv')
      .leftJoinAndSelect('uv.voucher', 'v')
      .leftJoinAndSelect('v.campaign', 'campaign')
      .leftJoinAndSelect('v.rules', 'rules')
      .where('uv.user_id = :userId', { userId });

    if (status) {
      query.andWhere('uv.status = :status', { status });
    }

    return query.orderBy('uv.claimed_at', 'DESC').getMany();
  }

  async countUserClaims(voucherId: string, userId: string): Promise<number> {
    return this.userVoucherRepo.count({
      where: { voucher_id: voucherId, user_id: userId },
    });
  }

  async countDeviceClaims(deviceFingerprint: string): Promise<number> {
    const startOfDay = new Date();
    startOfDay.setHours(0, 0, 0, 0);

    return this.userVoucherRepo
      .createQueryBuilder('uv')
      .where('uv.device_fingerprint = :deviceFingerprint', { deviceFingerprint })
      .andWhere('uv.claimed_at >= :startOfDay', { startOfDay })
      .getCount();
  }

  async updateUserVoucherStatus(
    userId: string,
    voucherId: string,
    status: UserVoucherStatus,
    userVoucherId?: string,
  ): Promise<void> {
    if (!this.userVoucherRepo.manager.queryRunner?.isTransactionActive) {
      return this.withVoucherCapacity([voucherId], (repository) =>
        repository.updateUserVoucherStatus(userId, voucherId, status, userVoucherId));
    }

    const targetStatus =
      status === UserVoucherStatus.RESERVED
        ? UserVoucherStatus.AVAILABLE
        : status === UserVoucherStatus.USED || status === UserVoucherStatus.AVAILABLE
          ? UserVoucherStatus.RESERVED
          : undefined;

    const qb = this.userVoucherRepo
      .createQueryBuilder('uv')
      .where('uv.user_id = :userId AND uv.voucher_id = :voucherId', { userId, voucherId })
      .andWhere(`NOT EXISTS (SELECT 1 FROM schema_order.t_voucher_reservation r
        WHERE r.user_voucher_id = uv.id AND r.status = 'CHECKOUT_HELD')`);
    if (userVoucherId) {
      qb.andWhere('uv.id = :userVoucherId', { userVoucherId });
    } else if (targetStatus) {
      qb.andWhere('uv.status = :targetStatus', { targetStatus });
    }
    const candidate = await qb.orderBy('uv.claimed_at', 'ASC').getOne();
    if (candidate) {
      await this.userVoucherRepo.update(candidate.id, {
        status,
        used_at: status === UserVoucherStatus.USED ? new Date() : null,
      });
    }
  }

  async findClaimableUserVoucher(userId: string, voucherId: string): Promise<UserVoucher | null> {
    return this.userVoucherRepo.findOne({
      where: {
        user_id: userId,
        voucher_id: voucherId,
        status: UserVoucherStatus.AVAILABLE,
      },
      order: { claimed_at: 'ASC' },
    });
  }

  async countUserActiveReservations(voucherId: string, userId: string): Promise<number> {
    return this.reservationRepo
      .createQueryBuilder('r')
      .where('r.voucher_id = :voucherId', { voucherId })
      .andWhere('r.user_id = :userId', { userId })
      .andWhere("(r.status = 'CHECKOUT_HELD' OR (r.status = :status AND r.reserved_until > CURRENT_TIMESTAMP))", {
        status: ReservationStatus.LOCKED,
      })
      .getCount();
  }

  // --- TWO-PHASE RESERVATION ---
  async createReservation(params: {
    orderId: string;
    voucherId: string;
    userId: string;
    userVoucherId?: string | null;
    ticketToken: string;
    discountAmount: number;
    reservedUntil: Date;
    campaignId: string | null;
    restaurantId: string | null;
    merchantFunded: number;
  }): Promise<VoucherReservation> {
    const reservation = this.reservationRepo.create({
      order_id: params.orderId,
      voucher_id: params.voucherId,
      user_id: params.userId,
      user_voucher_id: params.userVoucherId ?? null,
      ticket_token: params.ticketToken,
      discount_amount: params.discountAmount,
      reserved_until: params.reservedUntil,
      checkout_campaign_id: params.campaignId,
      checkout_restaurant_id: params.restaurantId,
      checkout_merchant_funded: params.merchantFunded,
      status: ReservationStatus.LOCKED,
    });
    return this.reservationRepo.save(reservation);
  }

  async findReservationsByOrder(orderId: string): Promise<VoucherReservation[]> {
    return this.reservationRepo.find({
      where: { order_id: orderId },
      relations: { voucher: { campaign: true } },
    });
  }

  async commitReservations(orderId: string): Promise<void> {
    await this.reservationRepo.update(
      { order_id: orderId, status: ReservationStatus.LOCKED },
      { status: ReservationStatus.COMMITTED },
    );
  }

  async releaseReservations(orderId: string): Promise<void> {
    await this.reservationRepo.update(
      { order_id: orderId, status: ReservationStatus.LOCKED },
      { status: ReservationStatus.RELEASED },
    );
  }

  // --- CAMPAIGN & BUDGET MANAGEMENT ---
  async createCampaign(data: Partial<Campaign>): Promise<Campaign> {
    const campaign = this.campaignRepo.create(data);
    return this.campaignRepo.save(campaign);
  }

  async findCampaignById(id: string): Promise<Campaign | null> {
    return this.campaignRepo.findOne({
      where: { id },
      relations: { vouchers: true },
    });
  }

  async getAllCampaigns(): Promise<Campaign[]> {
    return this.campaignRepo.find({
      relations: { vouchers: true },
      order: { created_at: 'DESC' },
    });
  }

  async findAvailableCoFundedCampaigns(restaurantId?: string): Promise<
    Array<{
      campaign: Campaign;
      joined: boolean;
      merchant_budget: MerchantCampaignBudget | null;
    }>
  > {
    const campaigns = await this.campaignRepo.find({
      where: {
        sponsor_type: CampaignSponsor.CO_FUNDED,
        emergency_killed: false,
      },
      order: { start_time: 'DESC' },
    });

    const budgets = restaurantId
      ? await this.merchantBudgetRepo.find({ where: { restaurant_id: restaurantId } })
      : [];
    const budgetMap = new Map(budgets.map((b) => [b.campaign_id, b]));

    return campaigns.map((campaign) => {
      const budget = budgetMap.get(campaign.id) ?? null;
      return {
        campaign,
        joined: Boolean(budget),
        merchant_budget: budget,
      };
    });
  }

  async emergencyKillCampaign(campaignId: string): Promise<boolean> {
    const result = await this.campaignRepo.update(campaignId, { emergency_killed: true });
    return (result.affected ?? 0) > 0;
  }

  async updateCampaignSpent(campaignId: string, amount: number): Promise<void> {
    await this.campaignRepo
      .createQueryBuilder()
      .update(Campaign)
      .set({
        current_spent_amount: () => `current_spent_amount + ${amount}`,
      })
      .where('id = :campaignId', { campaignId })
      .execute();
  }

  async createMerchantBudget(data: Partial<MerchantCampaignBudget>): Promise<MerchantCampaignBudget> {
    const budget = this.merchantBudgetRepo.create(data);
    return this.merchantBudgetRepo.save(budget);
  }

  async findMerchantBudget(campaignId: string, restaurantId: string): Promise<MerchantCampaignBudget | null> {
    return this.merchantBudgetRepo.findOne({
      where: { campaign_id: campaignId, restaurant_id: restaurantId },
    });
  }

  async updateMerchantBudgetSpent(campaignId: string, restaurantId: string, amount: number): Promise<void> {
    await this.merchantBudgetRepo
      .createQueryBuilder()
      .update(MerchantCampaignBudget)
      .set({
        current_spent_amount: () => `current_spent_amount + ${amount}`,
      })
      .where('campaign_id = :campaignId AND restaurant_id = :restaurantId', { campaignId, restaurantId })
      .execute();
  }
}
