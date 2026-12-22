import { Inject, Injectable, UnprocessableEntityException } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import { Campaign } from '@/modules/orders/entities/campaign.entity.js';
import { MerchantCampaignBudget } from '@/modules/orders/entities/merchant-campaign-budget.entity.js';
import type { AppliedVoucherSnapshot } from '@/modules/orders/entities/order.entity.js';
import { UserVoucher } from '@/modules/orders/entities/user-voucher.entity.js';
import { Voucher } from '@/modules/orders/entities/voucher.entity.js';
import { VoucherUsage } from '@/modules/orders/entities/voucher-usage.entity.js';
import { CampaignSponsor } from '@/modules/orders/enums/campaign-sponsor.enum.js';
import { ReservationStatus } from '@/modules/orders/enums/reservation-status.enum.js';
import { UserVoucherStatus } from '@/modules/orders/enums/user-voucher-status.enum.js';
import { VoucherCategory } from '@/modules/orders/enums/voucher-category.enum.js';
import { VoucherSponsor } from '@/modules/orders/enums/voucher-sponsor.enum.js';
import { VoucherUsageStatus } from '@/modules/orders/enums/voucher-usage-status.enum.js';
import type { CheckoutQuote } from '@/modules/orders/services/checkout-confirmation.js';
import { VoucherCalculatorService } from '@/modules/orders/services/voucher-calculator.service.js';

export interface CheckoutVoucherInput {
  orderId: string;
  customerId: string;
  restaurantId: string;
  quote: CheckoutQuote;
  expiresAt: Date;
}

const CHECKOUT_HELD = 'CHECKOUT_HELD';

type QuotedVoucher = CheckoutQuote['selected_vouchers'][number];

interface CheckoutReservation {
  id: string;
  voucher_id: string;
  user_voucher_id: string | null;
  status: string;
  discount_amount: string;
  checkout_campaign_id: string | null;
  checkout_merchant_funded: string;
}

function unavailable(voucherId: string, message: string): never {
  throw new UnprocessableEntityException({
    errorCode: 'VOUCHER_UNAVAILABLE',
    message,
    errors: [{ voucher_id: voucherId }],
  });
}

function exceedsBudget(cap: number, ...amounts: number[]): boolean {
  const hundredths = (amount: number) => Math.round(Number(amount) * 100);
  return amounts.reduce((sum, amount) => sum + hundredths(amount), 0) > hundredths(cap);
}

@Injectable()
export class CheckoutVouchersService {
  constructor(@Inject(VoucherCalculatorService) private readonly calculator: VoucherCalculatorService) {}

  async hold(tx: EntityManager, input: CheckoutVoucherInput): Promise<AppliedVoucherSnapshot[]> {
    const selected = input.quote.selected_vouchers;
    if (selected.length === 0) return [];

    const voucherIds = selected.map((voucher) => voucher.voucher_id);
    if (new Set(voucherIds).size !== selected.length) {
      throw new Error('Checkout contains duplicate voucher selections');
    }
    const vouchers = await this.lockVouchers(tx, voucherIds);
    const campaignIds = vouchers.flatMap((voucher) => voucher.campaign_id ? [voucher.campaign_id] : []);
    const campaigns = await this.lockCampaigns(tx, campaignIds);
    const budgets: MerchantCampaignBudget[] = campaignIds.length === 0 ? [] : await tx.query(
      `SELECT * FROM schema_order.m_merchant_campaign_budget
       WHERE campaign_id = ANY($1::uuid[]) AND restaurant_id = $2
       ORDER BY campaign_id FOR UPDATE`,
      [campaignIds, input.restaurantId],
    );
    const now = new Date();
    const voucherById = new Map(vouchers.map((voucher) => [voucher.id, voucher]));
    const campaignById = new Map(campaigns.map((campaign) => [campaign.id, campaign]));
    const budgetByCampaign = new Map(budgets.map((budget) => [budget.campaign_id, budget]));
    const snapshots: AppliedVoucherSnapshot[] = [];

    for (const quoted of selected) {
      const voucher = voucherById.get(quoted.voucher_id);
      if (!voucher) unavailable(quoted.voucher_id, 'Mã đã chọn không còn áp dụng được.');
      this.validateVoucher(voucher, quoted, input, now);
      await this.checkQuantity(tx, voucher, input.customerId, now);

      const campaign = voucher.campaign_id ? campaignById.get(voucher.campaign_id) : undefined;
      if (voucher.campaign_id && (!campaign || campaign.emergency_killed ||
        now < campaign.start_time || now > campaign.end_time)) {
        unavailable(voucher.id, 'Chiến dịch của mã đã chọn hiện không còn áp dụng được.');
      }
      const split = this.calculator.calculateFundingSplit({ ...voucher, campaign }, quoted.discount_amount);
      const snapshot: AppliedVoucherSnapshot = { ...quoted, sponsor_type: voucher.sponsor_type, ...split };
      this.assertFunding(snapshot);

      const merchantFunded = campaign?.sponsor_type === CampaignSponsor.CO_FUNDED ? split.merchant_funded : 0;
      if (campaign) {
        await this.checkBudget(tx, input, voucher.id, campaign, budgetByCampaign.get(campaign.id),
          quoted.discount_amount, merchantFunded, now);
      }

      const wallet: Array<{ id: string }> = await tx.query(
        `SELECT id FROM schema_order.t_user_voucher
         WHERE user_id = $1 AND voucher_id = $2 AND status = $3 AND expires_at >= $4
         ORDER BY claimed_at, id LIMIT 1 FOR UPDATE`,
        [input.customerId, voucher.id, UserVoucherStatus.AVAILABLE, now],
      );
      const walletId = wallet[0]?.id ?? null;
      if (walletId) {
        await tx.update(UserVoucher, walletId, { status: UserVoucherStatus.RESERVED });
      }

      // The checkout payment deadline requests reconciliation. Only its definitive result releases this hold.
      await tx.query(
        `INSERT INTO schema_order.t_voucher_reservation (
           order_id, voucher_id, user_id, user_voucher_id, ticket_token, status, reserved_until,
           discount_amount, checkout_campaign_id, checkout_merchant_funded, checkout_restaurant_id
         ) VALUES ($1, $2, $3, $4, $1::uuid::text, $5, 'infinity'::timestamptz, $6, $7, $8, $9)`,
        [input.orderId, voucher.id, input.customerId, walletId, CHECKOUT_HELD,
          quoted.discount_amount, campaign?.id ?? null, merchantFunded, input.restaurantId],
      );
      snapshots.push(snapshot);
    }

    return snapshots;
  }

  async commit(tx: EntityManager, input: CheckoutVoucherInput, snapshots: AppliedVoucherSnapshot[]): Promise<void> {
    const voucherIds = input.quote.selected_vouchers.map((voucher) => voucher.voucher_id);
    if (voucherIds.length === 0 && snapshots.length === 0) return;

    await this.lockVouchers(tx, voucherIds);
    const reservations = await this.lockReservations(tx, input);
    const snapshotById = new Map(snapshots.map((snapshot) => [snapshot.voucher_id, snapshot]));
    const reservedIds = new Set(reservations.map((reservation) => reservation.voucher_id));
    if (snapshots.length !== voucherIds.length || reservations.length !== voucherIds.length ||
      snapshotById.size !== snapshots.length || voucherIds.some((id) => !snapshotById.has(id) || !reservedIds.has(id))) {
      throw new Error('Checkout voucher reservations do not match the confirmed quote');
    }

    const held = reservations.filter((reservation) => reservation.status === CHECKOUT_HELD);
    await this.lockCampaigns(tx, held.flatMap((reservation) =>
      reservation.checkout_campaign_id ? [reservation.checkout_campaign_id] : []));

    for (const reservation of reservations) {
      const snapshot = snapshotById.get(reservation.voucher_id);
      if (!snapshot || snapshot.discount_amount !== Number(reservation.discount_amount) ||
        (Number(reservation.checkout_merchant_funded) > 0 &&
          Number(reservation.checkout_merchant_funded) !== snapshot.merchant_funded)) {
        throw new Error('Checkout voucher reservation does not match the funding snapshot');
      }
      this.assertFunding(snapshot);
      if (reservation.status === ReservationStatus.COMMITTED) continue;
      if (reservation.status !== CHECKOUT_HELD) throw new Error('Checkout voucher hold has been released');

      await tx.increment(Voucher, { id: reservation.voucher_id }, 'used_quantity', 1);
      const campaignId = reservation.checkout_campaign_id;
      if (campaignId) {
        await tx.increment(Campaign, { id: campaignId }, 'current_spent_amount', snapshot.discount_amount);
        const merchantFunded = Number(reservation.checkout_merchant_funded);
        if (merchantFunded > 0) {
          const result = await tx.increment(MerchantCampaignBudget,
            { campaign_id: campaignId, restaurant_id: input.restaurantId }, 'current_spent_amount', merchantFunded);
          if (result.affected !== 1) throw new Error('Merchant voucher budget missing during checkout commit');
        }
      }
      await tx.insert(VoucherUsage, {
        voucher_id: reservation.voucher_id,
        campaign_id: campaignId,
        order_id: input.orderId,
        customer_id: input.customerId,
        restaurant_id: input.restaurantId,
        discount_amount: snapshot.discount_amount,
        platform_funded_amount: snapshot.platform_funded,
        merchant_funded_amount: snapshot.merchant_funded,
        partner_funded_amount: snapshot.partner_funded,
        status: VoucherUsageStatus.APPLIED,
      });
      await this.finishReservation(tx, input.customerId, reservation, ReservationStatus.COMMITTED);
    }
  }

  async release(tx: EntityManager, input: CheckoutVoucherInput): Promise<void> {
    const voucherIds = input.quote.selected_vouchers.map((voucher) => voucher.voucher_id);
    if (voucherIds.length === 0) return;

    await this.lockVouchers(tx, voucherIds);
    const reservations = await this.lockReservations(tx, input);
    for (const reservation of reservations) {
      if (reservation.status === CHECKOUT_HELD) {
        await this.finishReservation(tx, input.customerId, reservation, ReservationStatus.RELEASED);
      } else if(reservation.status===ReservationStatus.COMMITTED) {
        const usages: Array<{id:string;discount_amount:string;merchant_funded_amount:string}>=await tx.query(
          "SELECT id,discount_amount,merchant_funded_amount FROM schema_order.t_voucher_usage WHERE order_id=$1 AND voucher_id=$2 AND status='APPLIED' FOR UPDATE",
          [input.orderId,reservation.voucher_id]);
        for(const usage of usages){
          await tx.decrement(Voucher,{id:reservation.voucher_id},'used_quantity',1);
          if(reservation.checkout_campaign_id){
            await tx.decrement(Campaign,{id:reservation.checkout_campaign_id},'current_spent_amount',Number(usage.discount_amount));
            if(Number(reservation.checkout_merchant_funded)>0)await tx.decrement(MerchantCampaignBudget,
              {campaign_id:reservation.checkout_campaign_id,restaurant_id:input.restaurantId},'current_spent_amount',Number(reservation.checkout_merchant_funded));
          }
          await tx.query("UPDATE schema_order.t_voucher_usage SET status='REVERTED',reverted_at=clock_timestamp() WHERE id=$1",[usage.id]);
        }
        if(reservation.user_voucher_id)await tx.update(UserVoucher,{id:reservation.user_voucher_id,user_id:input.customerId,status:UserVoucherStatus.USED},
          {status:UserVoucherStatus.AVAILABLE,used_at:null});
        await tx.query('UPDATE schema_order.t_voucher_reservation SET status=$2 WHERE id=$1',[reservation.id,ReservationStatus.RELEASED]);
      }
    }
  }

  private lockVouchers(tx: EntityManager, ids: string[]): Promise<Voucher[]> {
    if (!tx.queryRunner?.isTransactionActive) {
      throw new Error('Checkout voucher changes require an active transaction');
    }
    return tx.query(
      'SELECT * FROM schema_order.m_voucher WHERE id = ANY($1::uuid[]) ORDER BY id FOR UPDATE',
      [ids],
    );
  }

  private lockCampaigns(tx: EntityManager, ids: string[]): Promise<Campaign[]> {
    if (ids.length === 0) return Promise.resolve([]);
    return tx.query(
      'SELECT * FROM schema_order.m_campaign WHERE id = ANY($1::uuid[]) ORDER BY id FOR UPDATE',
      [ids],
    );
  }

  private lockReservations(tx: EntityManager, input: CheckoutVoucherInput): Promise<CheckoutReservation[]> {
    return tx.query(
      `SELECT id, voucher_id, user_voucher_id, status, discount_amount, checkout_campaign_id, checkout_merchant_funded
       FROM schema_order.t_voucher_reservation
       WHERE order_id = $1 AND user_id = $2 AND ticket_token = $1::uuid::text
       ORDER BY voucher_id FOR UPDATE`,
      [input.orderId, input.customerId],
    );
  }

  private validateVoucher(voucher: Voucher, quoted: QuotedVoucher, input: CheckoutVoucherInput, now: Date): void {
    const target = voucher.restaurant_id ?? voucher.target_restaurant_id;
    const isMerchant = voucher.sponsor_type === VoucherSponsor.MERCHANT ||
      voucher.voucher_category === VoucherCategory.MERCHANT_DISCOUNT;
    const hour = now.getHours();
    if (!voucher.is_active || voucher.is_deleted || now < voucher.valid_from || now > voucher.valid_to ||
      (voucher.start_hour !== null && voucher.end_hour !== null &&
        (hour < voucher.start_hour || hour >= voucher.end_hour)) ||
      (isMerchant && target && target !== input.restaurantId) ||
      input.quote.subtotal < Number(voucher.min_order_amount) ||
      voucher.code !== quoted.code || voucher.name !== quoted.name || voucher.voucher_category !== quoted.category) {
      unavailable(voucher.id, 'Mã đã chọn không còn áp dụng được. Vui lòng chọn lại.');
    }
  }

  private async checkQuantity(tx: EntityManager, voucher: Voucher, customerId: string, now: Date): Promise<void> {
    const [counts]: Array<{ held: number; user_held: number; user_used: number }> = await tx.query(
      `SELECT
         COUNT(*)::int AS held,
         COUNT(*) FILTER (WHERE user_id = $2)::int AS user_held,
         (SELECT COUNT(*)::int FROM schema_order.t_voucher_usage
          WHERE voucher_id = $1 AND customer_id = $2 AND status = $3) AS user_used
       FROM schema_order.t_voucher_reservation
       WHERE voucher_id = $1 AND (status = $4 OR (status = $5 AND reserved_until > $6))`,
      [voucher.id, customerId, VoucherUsageStatus.APPLIED, CHECKOUT_HELD, ReservationStatus.LOCKED, now],
    );
    if (voucher.used_quantity + counts.held >= voucher.total_quantity) {
      unavailable(voucher.id, 'Mã đã chọn đã hết lượt sử dụng.');
    }
    if (counts.user_held + counts.user_used >= voucher.max_usage_per_user) {
      unavailable(voucher.id, 'Bạn đã đạt giới hạn sử dụng của mã đã chọn.');
    }
  }

  private async checkBudget(
    tx: EntityManager, input: CheckoutVoucherInput, voucherId: string, campaign: Campaign,
    budget: MerchantCampaignBudget | undefined, discountAmount: number, merchantFunded: number, now: Date,
  ): Promise<void> {
    const [reserved]: Array<{ campaign_amount: string; merchant_amount: string }> = await tx.query(
      `SELECT COALESCE(SUM(r.discount_amount), 0) AS campaign_amount,
         COALESCE(SUM(CASE
           WHEN r.checkout_restaurant_id IS DISTINCT FROM $2 AND r.checkout_restaurant_id IS NOT NULL THEN 0
           WHEN r.checkout_campaign_id IS NOT NULL
             THEN r.checkout_merchant_funded
           WHEN r.status = $4 AND $6::boolean
             THEN LEAST(ROUND(r.discount_amount * $7::numeric / 100),
               GREATEST(r.discount_amount - ROUND(r.discount_amount * $8::numeric / 100), 0))
           ELSE 0
         END), 0) AS merchant_amount
       FROM schema_order.t_voucher_reservation r
       JOIN schema_order.m_voucher v ON v.id = r.voucher_id
       WHERE (r.checkout_campaign_id = $1 AND r.status = $3)
          OR (COALESCE(r.checkout_campaign_id, v.campaign_id) = $1 AND r.status = $4 AND r.reserved_until > $5)`,
      // Older reservations can lack the restaurant and the frozen merchant share.
      [campaign.id, input.restaurantId, CHECKOUT_HELD, ReservationStatus.LOCKED, now,
        campaign.sponsor_type === CampaignSponsor.CO_FUNDED, campaign.merchant_share_ratio, campaign.platform_share_ratio],
    );
    if (exceedsBudget(campaign.total_budget_amount, campaign.current_spent_amount, Number(reserved.campaign_amount), discountAmount)) {
      unavailable(voucherId, 'Ngân sách chiến dịch không đủ cho mã đã chọn.');
    }
    if (merchantFunded > 0 && (!budget?.is_active ||
      exceedsBudget(budget.merchant_budget_cap, budget.current_spent_amount, Number(reserved.merchant_amount), merchantFunded))) {
      unavailable(voucherId, 'Ngân sách đồng tài trợ của quán không đủ cho mã đã chọn.');
    }
  }

  private assertFunding(snapshot: AppliedVoucherSnapshot): void {
    const amounts = [snapshot.platform_funded, snapshot.merchant_funded, snapshot.partner_funded];
    if (!Number.isSafeInteger(snapshot.discount_amount) || snapshot.discount_amount <= 0 ||
      amounts.some((amount) => !Number.isSafeInteger(amount) || amount < 0) ||
      amounts.reduce((sum, amount) => sum + amount, 0) !== snapshot.discount_amount) {
      throw new Error('Checkout voucher funding is inconsistent');
    }
  }

  private async finishReservation(
    tx: EntityManager, customerId: string, reservation: CheckoutReservation,
    status: ReservationStatus.COMMITTED | ReservationStatus.RELEASED,
  ): Promise<void> {
    if (reservation.user_voucher_id) {
      const isUsed = status === ReservationStatus.COMMITTED;
      const result = await tx.update(UserVoucher, {
        id: reservation.user_voucher_id,
        user_id: customerId,
        voucher_id: reservation.voucher_id,
        status: UserVoucherStatus.RESERVED,
      }, {
        status: isUsed ? UserVoucherStatus.USED : UserVoucherStatus.AVAILABLE,
        used_at: isUsed ? new Date() : null,
      });
      if (result.affected !== 1) throw new Error('Checkout voucher wallet hold is missing');
    }
    await tx.query('UPDATE schema_order.t_voucher_reservation SET status = $1 WHERE id = $2', [status, reservation.id]);
  }
}
