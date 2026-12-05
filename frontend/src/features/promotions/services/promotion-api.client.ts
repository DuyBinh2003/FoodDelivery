import { apiClient } from '@/lib/api-client';
import { getOrCreateDeviceFingerprint } from '@/features/promotions/utils/device-fingerprint';

export type VoucherCategory =
  | 'PLATFORM_DISCOUNT'
  | 'MERCHANT_DISCOUNT'
  | 'FREE_SHIPPING'
  | 'PAYMENT_DISCOUNT';

export type VoucherType = 'PERCENTAGE' | 'FIXED_AMOUNT' | 'FREE_SHIPPING';
export type VoucherSponsor = 'PLATFORM' | 'MERCHANT' | 'PAYMENT_PARTNER';
export type DistributionType = 'COLLECTIBLE' | 'PROMO_CODE';
export type RuleType = 'USER_SEGMENT' | 'PAYMENT_METHOD' | 'GEO_FENCE' | 'MENU_CATEGORY' | 'MENU_ITEM';

export interface WalletVoucher {
  id: string;
  voucher_id: string;
  code: string;
  name: string;
  description: string | null;
  voucher_type: string;
  voucher_category: VoucherCategory;
  discount_value: number;
  max_discount_amount: number | null;
  min_order_amount: number;
  status: 'AVAILABLE' | 'RESERVED' | 'USED' | 'EXPIRED';
  claimed_at: string;
  expires_at: string;
  sponsor_type: string;
  restaurant_id: string | null;
}

export interface VoucherFeedItem {
  id: string;
  code: string;
  name: string;
  description: string | null;
  voucher_type: string;
  voucher_category: VoucherCategory;
  discount_value: number;
  max_discount_amount: number | null;
  min_order_amount: number;
  total_quantity: number;
  claimed_quantity: number;
  claimed_percentage: number;
  is_almost_full: boolean;
  valid_from: string;
  valid_to: string;
  sponsor_type: string;
  restaurant_id: string | null;
  has_claimed?: boolean;
}

export interface AvailableVoucherItem {
  id: string;
  code: string;
  name: string;
  description: string | null;
  voucher_type: string;
  voucher_category?: VoucherCategory;
  distribution_type?: DistributionType;
  sponsor_type: string;
  restaurant_id?: string | null;
  discount_value: number;
  max_discount_amount: number | null;
  min_order_amount: number;
  is_applicable: boolean;
  estimated_discount: number;
  reason_not_applicable?: string;
  has_claimed?: boolean;
  valid_to: string;
}

export interface SelectedComboVoucher {
  id: string;
  voucher_id?: string;
  code: string;
  name: string;
  category: VoucherCategory;
  discount_amount: number;
  sponsor_type: string;
  platform_funded?: number;
  merchant_funded?: number;
  partner_funded?: number;
}

export interface BestComboResult {
  selected_vouchers: SelectedComboVoucher[];
  total_discount_amount: number;
  food_discount_amount: number;
  shipping_discount_amount: number;
  platform_voucher_discount?: number;
  merchant_voucher_discount?: number;
  partner_voucher_discount?: number;
  points_used?: number;
  points_discount?: number;
  final_subtotal: number;
  final_delivery_fee: number;
  final_total_amount: number;
  ineligible_vouchers: Array<{
    id: string;
    code: string;
    name: string;
    category: string;
    rejection_reason: string;
  }>;
}

export interface EvaluateVoucherPayload {
  customer_id?: string;
  restaurant_id: string;
  subtotal: number;
  delivery_fee?: number;
  payment_method?: string;
  points_to_use?: number;
  selected_voucher_ids?: string[];
  voucher_codes?: string[];
  delivery_lat?: number;
  delivery_lng?: number;
  delivery_address?: string;
  items?: Array<{
    menu_item_id: string;
    name?: string;
    category?: string;
    quantity: number;
    unit_price: number;
  }>;
}

export interface VoucherRuleInput {
  rule_type: RuleType;
  operator?: string;
  rule_payload: Record<string, unknown>;
  error_message: string;
}

export interface ManagedVoucher {
  id: string;
  campaign_id: string | null;
  code: string;
  name: string;
  description: string | null;
  voucher_type: VoucherType;
  voucher_category: VoucherCategory;
  distribution_type: DistributionType;
  sponsor_type: VoucherSponsor;
  restaurant_id: string | null;
  target_restaurant_id: string | null;
  discount_value: number;
  max_discount_amount: number | null;
  min_order_amount: number;
  total_quantity: number;
  claimed_quantity: number;
  used_quantity: number;
  max_claims_per_user: number;
  max_usage_per_user: number;
  valid_from: string;
  valid_to: string;
  start_hour: number | null;
  end_hour: number | null;
  is_active: boolean;
  rules?: Array<VoucherRuleInput & { id: string }>;
  campaign?: CampaignItem | null;
}

export interface CampaignItem {
  id: string;
  code: string;
  name: string;
  sponsor_type: 'PLATFORM' | 'CO_FUNDED' | 'PAYMENT_PARTNER' | 'MERCHANT';
  platform_share_ratio: number;
  merchant_share_ratio: number;
  partner_share_ratio: number;
  total_budget_amount: number;
  current_spent_amount: number;
  emergency_killed: boolean;
  start_time: string;
  end_time: string;
  vouchers?: ManagedVoucher[];
}

export interface PartnerCoFundedCampaign {
  campaign: CampaignItem;
  joined: boolean;
  merchant_budget: {
    id: string;
    campaign_id: string;
    restaurant_id: string;
    merchant_budget_cap: number;
    current_spent_amount: number;
    is_active: boolean;
  } | null;
}

export interface CampaignBurnRate {
  campaign_id: string;
  campaign_code: string;
  campaign_name: string;
  total_budget_amount: number;
  current_spent_amount: number;
  remaining_budget_amount: number;
  burn_rate_percentage: number;
  burn_rate_per_minute: number;
  estimated_minutes_remaining: number | null;
  is_emergency_killed: boolean;
  status: 'SAFE' | 'WARNING' | 'CRITICAL' | 'EXHAUSTED';
}

export interface CreateVoucherPayload {
  code: string;
  name: string;
  description?: string;
  voucher_type: VoucherType;
  voucher_category?: VoucherCategory;
  distribution_type?: DistributionType;
  sponsor_type: VoucherSponsor;
  campaign_id?: string;
  restaurant_id?: string;
  discount_value: number;
  max_discount_amount?: number;
  min_order_amount?: number;
  total_quantity: number;
  max_claims_per_user?: number;
  max_usage_per_user?: number;
  valid_from: string;
  valid_to: string;
  start_hour?: number;
  end_hour?: number;
  is_active?: boolean;
  rules?: VoucherRuleInput[];
}

export interface UpdateVoucherPayload
  extends Partial<
    Omit<
      CreateVoucherPayload,
      'code' | 'sponsor_type' | 'restaurant_id' | 'campaign_id' | 'max_discount_amount' | 'start_hour' | 'end_hour'
    >
  > {
  campaign_id?: string | null;
  max_discount_amount?: number | null;
  start_hour?: number | null;
  end_hour?: number | null;
}

export const promotionApiClient = {
  async getWallet(status?: string): Promise<WalletVoucher[]> {
    const query = status ? `?status=${encodeURIComponent(status)}` : '';
    return apiClient<WalletVoucher[]>(`/vouchers/wallet${query}`, { method: 'GET' });
  },

  async getFeed(): Promise<VoucherFeedItem[]> {
    return apiClient<VoucherFeedItem[]>('/vouchers/feed', { method: 'GET' });
  },

  async getAvailableVouchers(params: {
    restaurant_id?: string;
    subtotal?: number;
    delivery_fee?: number;
    payment_method?: string;
  }): Promise<AvailableVoucherItem[]> {
    const query = new URLSearchParams();
    if (params.restaurant_id) query.set('restaurant_id', params.restaurant_id);
    if (params.subtotal !== undefined) query.set('subtotal', String(params.subtotal));
    if (params.delivery_fee !== undefined) query.set('delivery_fee', String(params.delivery_fee));
    if (params.payment_method) query.set('payment_method', params.payment_method);
    const qs = query.toString();
    return apiClient<AvailableVoucherItem[]>(`/vouchers/available${qs ? `?${qs}` : ''}`, {
      method: 'GET',
    });
  },

  async claimVoucher(
    voucherId: string,
    deviceFingerprint?: string,
  ): Promise<{ success: boolean; message: string }> {
    const fp = deviceFingerprint || getOrCreateDeviceFingerprint();
    return apiClient<{ success: boolean; message: string }>(
      `/vouchers/${voucherId}/claim`,
      {
        method: 'POST',
        headers: {
          'x-device-fingerprint': fp,
          'Idempotency-Key': `claim_${voucherId}_${fp}_${Date.now()}`,
        },
      },
    );
  },

  async recommendBestCombo(payload: EvaluateVoucherPayload): Promise<BestComboResult> {
    return apiClient<BestComboResult>('/vouchers/recommend-best-combo', {
      method: 'POST',
      body: payload,
    });
  },

  async evaluateSelection(payload: EvaluateVoucherPayload): Promise<BestComboResult> {
    const raw = await apiClient<BestComboResult>('/vouchers/evaluate-selection', {
      method: 'POST',
      body: payload,
    });
    return {
      ...raw,
      selected_vouchers: raw.selected_vouchers.map((sv) => ({
        ...sv,
        id: sv.id || sv.voucher_id || '',
      })),
    };
  },

  async validateCode(
    code: string,
    restaurantId?: string,
    subtotal = 0,
    deliveryFee = 0,
  ): Promise<{ is_valid: boolean; voucher_id?: string; message?: string }> {
    return apiClient<{ is_valid: boolean; voucher_id?: string; message?: string }>('/vouchers/validate', {
      method: 'POST',
      body: {
        code,
        restaurant_id: restaurantId,
        subtotal,
        delivery_fee: deliveryFee,
      },
    });
  },

  async listManageVouchers(filters?: {
    restaurant_id?: string;
    sponsor_type?: VoucherSponsor;
    campaign_id?: string;
    is_active?: boolean;
    search?: string;
  }): Promise<ManagedVoucher[]> {
    const query = new URLSearchParams();
    if (filters?.restaurant_id) query.set('restaurant_id', filters.restaurant_id);
    if (filters?.sponsor_type) query.set('sponsor_type', filters.sponsor_type);
    if (filters?.campaign_id) query.set('campaign_id', filters.campaign_id);
    if (filters?.is_active !== undefined) query.set('is_active', String(filters.is_active));
    if (filters?.search) query.set('search', filters.search);
    const qs = query.toString();
    return apiClient<ManagedVoucher[]>(`/vouchers/manage${qs ? `?${qs}` : ''}`, {
      method: 'GET',
    });
  },

  async createVoucher(payload: CreateVoucherPayload): Promise<ManagedVoucher> {
    return apiClient<ManagedVoucher>('/vouchers', {
      method: 'POST',
      body: payload,
    });
  },

  async updateVoucher(id: string, payload: UpdateVoucherPayload): Promise<ManagedVoucher> {
    return apiClient<ManagedVoucher>(`/vouchers/${id}`, {
      method: 'PATCH',
      body: payload,
    });
  },

  async deleteVoucher(id: string): Promise<{ success: boolean }> {
    return apiClient<{ success: boolean }>(`/vouchers/${id}`, {
      method: 'DELETE',
    });
  },

  async getCampaigns(): Promise<CampaignItem[]> {
    return apiClient<CampaignItem[]>('/vouchers/campaigns', { method: 'GET' });
  },

  async createCampaign(payload: {
    code: string;
    name: string;
    sponsor_type: 'PLATFORM' | 'CO_FUNDED' | 'PAYMENT_PARTNER' | 'MERCHANT';
    platform_share_ratio?: number;
    merchant_share_ratio?: number;
    partner_share_ratio?: number;
    total_budget_amount: number;
    start_time: string;
    end_time: string;
  }): Promise<CampaignItem> {
    return apiClient<CampaignItem>('/vouchers/campaigns', {
      method: 'POST',
      body: payload,
    });
  },

  async getAvailableCoFundedCampaigns(restaurantId?: string): Promise<PartnerCoFundedCampaign[]> {
    const qs = restaurantId ? `?restaurant_id=${encodeURIComponent(restaurantId)}` : '';
    return apiClient<PartnerCoFundedCampaign[]>(`/vouchers/campaigns/available-for-partner${qs}`, {
      method: 'GET',
    });
  },

  async getBurnRate(campaignId: string): Promise<CampaignBurnRate> {
    return apiClient<CampaignBurnRate>(`/vouchers/campaigns/${campaignId}/burn-rate`, { method: 'GET' });
  },

  async emergencyKill(campaignId: string): Promise<{ success: boolean }> {
    return apiClient<{ success: boolean }>(`/vouchers/campaigns/${campaignId}/emergency-kill`, { method: 'POST' });
  },

  async joinCoFunded(campaignId: string, restaurantId: string | undefined, merchantBudgetCap: number) {
    return apiClient(`/vouchers/campaigns/${campaignId}/join`, {
      method: 'POST',
      body: {
        restaurant_id: restaurantId,
        merchant_budget_cap: merchantBudgetCap,
      },
    });
  },
};
