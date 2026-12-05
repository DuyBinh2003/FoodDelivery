'use client';

import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { X, Tag, Sparkles, AlertCircle, Store, Truck, CreditCard, Loader2 } from 'lucide-react';
import {
  promotionApiClient,
  type BestComboResult,
  type WalletVoucher,
  type AvailableVoucherItem,
  type VoucherCategory,
} from '@/features/promotions/services/promotion-api.client';
import { VoucherCard } from '@/features/promotions/components/voucher-card';
import { BestValueComboBanner } from '@/features/promotions/components/best-value-combo-banner';
import { toggleCategoryVoucherSelection } from '@/features/promotions/utils/voucher-calculator';
import { getErrorMessage } from '@/lib/error-handler';

export interface VoucherSelectionDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  restaurantId: string;
  subtotal: number;
  deliveryFee: number;
  paymentMethod?: string;
  pointsToUse?: number;
  selectedVoucherIds: string[];
  onApplyVouchers: (selectedVouchers: BestComboResult['selected_vouchers']) => void;
}

interface UnifiedVoucherOption {
  voucher_id: string;
  code: string;
  name: string;
  description: string | null;
  voucher_type: string;
  voucher_category: VoucherCategory;
  discount_value: number;
  max_discount_amount: number | null;
  min_order_amount: number;
  expires_at: string;
  sponsor_type: string;
  in_wallet: boolean;
  is_applicable: boolean;
  reason_not_applicable?: string;
}

const TIER_ORDER: Array<{
  category: VoucherCategory;
  label: string;
  icon: React.ReactNode;
}> = [
  { category: 'MERCHANT_DISCOUNT', label: 'Ưu đãi từ Quán', icon: <Store className="w-3.5 h-3.5 text-amber-500" /> },
  { category: 'PLATFORM_DISCOUNT', label: 'Ưu đãi từ Sàn', icon: <Sparkles className="w-3.5 h-3.5 text-primary" /> },
  { category: 'FREE_SHIPPING', label: 'Miễn phí vận chuyển', icon: <Truck className="w-3.5 h-3.5 text-emerald-500" /> },
  { category: 'PAYMENT_DISCOUNT', label: 'Ưu đãi thanh toán', icon: <CreditCard className="w-3.5 h-3.5 text-sky-500" /> },
];

export const VoucherSelectionDrawer: React.FC<VoucherSelectionDrawerProps> = ({
  isOpen,
  onClose,
  restaurantId,
  subtotal,
  deliveryFee,
  paymentMethod = 'COD',
  pointsToUse = 0,
  selectedVoucherIds: initialSelectedIds,
  onApplyVouchers,
}) => {
  const [loading, setLoading] = useState(false);
  const [evaluating, setEvaluating] = useState(false);
  const [comboResult, setComboResult] = useState<BestComboResult | null>(null);
  const [evaluatedResult, setEvaluatedResult] = useState<BestComboResult | null>(null);
  const [walletVouchers, setWalletVouchers] = useState<WalletVoucher[]>([]);
  const [availableVouchers, setAvailableVouchers] = useState<AvailableVoucherItem[]>([]);
  const [manualAddedVouchers, setManualAddedVouchers] = useState<UnifiedVoucherOption[]>([]);
  const [selectedIds, setSelectedIds] = useState<string[]>(initialSelectedIds);
  const [manualCode, setManualCode] = useState('');
  const [manualCodeError, setManualCodeError] = useState<string | null>(null);
  const [isComboApplied, setIsComboApplied] = useState(false);

  const runEvaluation = useCallback(
    async (idsToEval: string[], codesToEval: string[] = []) => {
      if (idsToEval.length === 0 && codesToEval.length === 0) {
        setEvaluatedResult(null);
        return null;
      }
      setEvaluating(true);
      try {
        const res = await promotionApiClient.evaluateSelection({
          restaurant_id: restaurantId,
          subtotal,
          delivery_fee: deliveryFee,
          payment_method: paymentMethod,
          points_to_use: pointsToUse,
          selected_voucher_ids: idsToEval,
          voucher_codes: codesToEval,
        });
        setEvaluatedResult(res);
        return res;
      } catch (err: unknown) {
        console.warn('[VoucherSelectionDrawer] Evaluation failed:', err);
        return null;
      } finally {
        setEvaluating(false);
      }
    },
    [restaurantId, subtotal, deliveryFee, paymentMethod, pointsToUse],
  );

  useEffect(() => {
    if (!isOpen) return;

    let isMounted = true;

    void Promise.resolve().then(async () => {
      setSelectedIds(initialSelectedIds);
      setManualCodeError(null);
      setLoading(true);
      try {
        const [wallet, available, combo] = await Promise.all([
          promotionApiClient.getWallet('AVAILABLE').catch((err: unknown) => {
            console.warn('[VoucherSelectionDrawer] Failed to fetch wallet:', err);
            return [] as WalletVoucher[];
          }),
          promotionApiClient
            .getAvailableVouchers({
              restaurant_id: restaurantId,
              subtotal,
              delivery_fee: deliveryFee,
              payment_method: paymentMethod,
            })
            .catch((err: unknown) => {
              console.warn('[VoucherSelectionDrawer] Failed to fetch available vouchers:', err);
              return [] as AvailableVoucherItem[];
            }),
          promotionApiClient.recommendBestCombo({
            restaurant_id: restaurantId,
            subtotal,
            delivery_fee: deliveryFee,
            payment_method: paymentMethod,
            points_to_use: pointsToUse,
          }),
        ]);

        if (!isMounted) return;

        setWalletVouchers(wallet);
        setAvailableVouchers(available);
        setComboResult(combo);

        const comboIds = combo.selected_vouchers.map((v) => v.id);
        if (initialSelectedIds.length > 0) {
          setIsComboApplied(
            initialSelectedIds.length === comboIds.length &&
              initialSelectedIds.every((id) => comboIds.includes(id)),
          );
          await runEvaluation(initialSelectedIds);
        } else {
          setIsComboApplied(false);
          setEvaluatedResult(null);
        }
      } catch (err: unknown) {
        console.warn('[VoucherSelectionDrawer] Failed to load drawer data:', err);
      } finally {
        if (isMounted) setLoading(false);
      }
    });

    return () => {
      isMounted = false;
    };
  }, [isOpen, restaurantId, subtotal, deliveryFee, paymentMethod, pointsToUse, initialSelectedIds, runEvaluation]);

  const ineligibleMap = useMemo(() => {
    const map = new Map<string, string>();
    if (comboResult?.ineligible_vouchers) {
      for (const iv of comboResult.ineligible_vouchers) {
        map.set(iv.id, iv.rejection_reason);
      }
    }
    if (evaluatedResult?.ineligible_vouchers) {
      for (const iv of evaluatedResult.ineligible_vouchers) {
        map.set(iv.id, iv.rejection_reason);
      }
    }
    return map;
  }, [comboResult, evaluatedResult]);

  const unifiedOptions = useMemo(() => {
    const optionMap = new Map<string, UnifiedVoucherOption>();

    for (const wv of walletVouchers) {
      const reason = ineligibleMap.get(wv.voucher_id);
      const wrongRestaurant =
        wv.voucher_category === 'MERCHANT_DISCOUNT' &&
        wv.restaurant_id &&
        wv.restaurant_id !== restaurantId;

      optionMap.set(wv.voucher_id, {
        voucher_id: wv.voucher_id,
        code: wv.code,
        name: wv.name,
        description: wv.description,
        voucher_type: wv.voucher_type,
        voucher_category: wv.voucher_category,
        discount_value: wv.discount_value,
        max_discount_amount: wv.max_discount_amount,
        min_order_amount: wv.min_order_amount,
        expires_at: wv.expires_at,
        sponsor_type: wv.sponsor_type,
        in_wallet: true,
        is_applicable: !reason && !wrongRestaurant,
        reason_not_applicable:
          wrongRestaurant ? 'Chỉ áp dụng cho đơn hàng tại quán phát hành' : reason,
      });
    }

    for (const av of availableVouchers) {
      if (optionMap.has(av.id)) {
        const existing = optionMap.get(av.id)!;
        if (!av.is_applicable && av.reason_not_applicable) {
          existing.is_applicable = false;
          existing.reason_not_applicable = av.reason_not_applicable;
        }
        continue;
      }

      const category: VoucherCategory =
        av.voucher_category ||
        (av.voucher_type === 'FREE_SHIPPING'
          ? 'FREE_SHIPPING'
          : av.sponsor_type === 'MERCHANT'
            ? 'MERCHANT_DISCOUNT'
            : av.sponsor_type === 'PAYMENT_PARTNER'
              ? 'PAYMENT_DISCOUNT'
              : 'PLATFORM_DISCOUNT');

      optionMap.set(av.id, {
        voucher_id: av.id,
        code: av.code,
        name: av.name,
        description: av.description,
        voucher_type: av.voucher_type,
        voucher_category: category,
        discount_value: av.discount_value,
        max_discount_amount: av.max_discount_amount,
        min_order_amount: av.min_order_amount,
        expires_at: av.valid_to,
        sponsor_type: av.sponsor_type,
        in_wallet: Boolean(av.has_claimed),
        is_applicable: av.is_applicable,
        reason_not_applicable: av.reason_not_applicable,
      });
    }

    for (const mv of manualAddedVouchers) {
      if (!optionMap.has(mv.voucher_id)) {
        optionMap.set(mv.voucher_id, mv);
      }
    }

    return Array.from(optionMap.values());
  }, [walletVouchers, availableVouchers, manualAddedVouchers, ineligibleMap, restaurantId]);

  const categoryById = useMemo(() => {
    const map: Record<string, string> = {};
    for (const opt of unifiedOptions) {
      map[opt.voucher_id] = opt.voucher_category;
    }
    return map;
  }, [unifiedOptions]);

  const handleApplyCombo = () => {
    if (!comboResult) return;
    const comboIds = comboResult.selected_vouchers.map((v) => v.id);
    setSelectedIds(comboIds);
    setEvaluatedResult(comboResult);
    setIsComboApplied(true);
  };

  const handleToggleVoucher = async (option: UnifiedVoucherOption) => {
    if (!option.is_applicable) return;
    setIsComboApplied(false);

    const nextIds = toggleCategoryVoucherSelection(
      selectedIds,
      option.voucher_id,
      option.voucher_category,
      categoryById,
    );
    setSelectedIds(nextIds);
    await runEvaluation(nextIds);
  };

  const handleManualCodeSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = manualCode.trim().toUpperCase();
    if (!trimmed) return;

    setManualCodeError(null);
    setEvaluating(true);
    try {
      const validation = await promotionApiClient.validateCode(trimmed, restaurantId, subtotal, deliveryFee);
      if (!validation?.is_valid || !validation.voucher_id) {
        setManualCodeError(validation?.message || 'Mã giảm giá không hợp lệ');
        return;
      }

      const evalRes = await promotionApiClient.evaluateSelection({
        restaurant_id: restaurantId,
        subtotal,
        delivery_fee: deliveryFee,
        payment_method: paymentMethod,
        points_to_use: pointsToUse,
        selected_voucher_ids: selectedIds,
        voucher_codes: [trimmed],
      });

      if (evalRes.ineligible_vouchers.some((iv) => iv.code === trimmed)) {
        const reason = evalRes.ineligible_vouchers.find((iv) => iv.code === trimmed)?.rejection_reason;
        setManualCodeError(reason || 'Mã chưa đủ điều kiện áp dụng cho đơn hàng này');
        return;
      }

      const matched = evalRes.selected_vouchers.find((sv) => sv.code === trimmed);
      if (matched) {
        const matchedId = matched.id || matched.voucher_id || validation.voucher_id;
        const nextIds = toggleCategoryVoucherSelection(
          selectedIds,
          matchedId,
          matched.category,
          { ...categoryById, [matchedId]: matched.category },
        );
        setSelectedIds(nextIds);

        // Ensure it renders in the drawer list if it was a private PROMO_CODE
        if (!unifiedOptions.some((o) => o.voucher_id === matchedId)) {
          setManualAddedVouchers((prev) => [
            ...prev,
            {
              voucher_id: matchedId,
              code: matched.code,
              name: matched.name,
              description: 'Mã khuyến mãi nhập trực tiếp',
              voucher_type: 'FIXED_AMOUNT',
              voucher_category: matched.category,
              discount_value: matched.discount_amount,
              max_discount_amount: null,
              min_order_amount: 0,
              expires_at: new Date(Date.now() + 86400000).toISOString(),
              sponsor_type: matched.sponsor_type,
              in_wallet: false,
              is_applicable: true,
            },
          ]);
        }

        const refreshed = await runEvaluation(nextIds);
        if (refreshed) {
          setIsComboApplied(false);
        }
      }
      setManualCode('');
    } catch (err: unknown) {
      setManualCodeError(getErrorMessage(err, 'Mã giảm giá không hợp lệ hoặc không áp dụng được'));
    } finally {
      setEvaluating(false);
    }
  };

  const handleConfirm = () => {
    if (selectedIds.length === 0) {
      onApplyVouchers([]);
      onClose();
      return;
    }

    if (evaluatedResult && evaluatedResult.selected_vouchers.length > 0) {
      onApplyVouchers(evaluatedResult.selected_vouchers);
      onClose();
      return;
    }

    if (isComboApplied && comboResult) {
      onApplyVouchers(comboResult.selected_vouchers);
      onClose();
      return;
    }

    onApplyVouchers([]);
    onClose();
  };

  if (!isOpen) return null;

  const eligibleOptions = unifiedOptions.filter((o) => o.is_applicable);
  const ineligibleOptions = unifiedOptions.filter((o) => !o.is_applicable);
  const previewDiscount =
    selectedIds.length === 0
      ? 0
      : evaluatedResult?.total_discount_amount ??
        (isComboApplied ? comboResult?.total_discount_amount ?? 0 : 0);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-end bg-black/60 backdrop-blur-sm animate-in fade-in duration-200">
      <div className="w-full max-w-lg h-full bg-card text-card-foreground border-l border-border flex flex-col shadow-2xl">
        {/* Header */}
        <div className="p-4 border-b border-border flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Tag className="w-5 h-5 text-primary" />
            <h3 className="font-bold text-lg text-foreground">Chọn Mã Giảm Giá Đa Tầng</h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Content Body */}
        <div className="flex-1 overflow-y-auto p-4 space-y-5">
          {/* Promo Code Input Bar */}
          <form onSubmit={handleManualCodeSubmit} className="space-y-1.5">
            <div className="flex gap-2">
              <input
                type="text"
                placeholder="Nhập mã ưu đãi (vd: LUNCH20K, WELCOME50)..."
                value={manualCode}
                onChange={(e) => setManualCode(e.target.value.toUpperCase())}
                className="flex-1 px-3.5 py-2 rounded-lg bg-background border border-border text-foreground text-sm focus:outline-none focus:border-primary font-mono"
              />
              <button
                type="submit"
                disabled={evaluating}
                className="px-4 py-2 rounded-lg bg-primary/15 hover:bg-primary/25 text-primary font-semibold text-xs transition-colors shrink-0 border border-primary/30 cursor-pointer disabled:opacity-50"
              >
                {evaluating ? 'Đang kiểm tra...' : 'Áp Dụng'}
              </button>
            </div>
            {manualCodeError && (
              <p className="text-xs text-destructive flex items-center gap-1">
                <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                {manualCodeError}
              </p>
            )}
          </form>

          {/* Best Value 1-Click Suggestion Banner */}
          <BestValueComboBanner
            comboResult={comboResult}
            loading={loading}
            onApplyCombo={handleApplyCombo}
            isApplied={isComboApplied}
          />

          {/* Eligible Vouchers Grouped by 4 Tiers */}
          {loading ? (
            <div className="space-y-3">
              {[1, 2, 3].map((i) => (
                <div key={i} className="h-28 rounded-xl bg-muted animate-pulse border border-border" />
              ))}
            </div>
          ) : eligibleOptions.length === 0 ? (
            <div className="text-center py-8 text-muted-foreground text-sm rounded-xl border border-dashed border-border">
              Chưa có mã giảm giá nào khả dụng cho giỏ hàng hiện tại.
            </div>
          ) : (
            <div className="space-y-5">
              {TIER_ORDER.map((tier) => {
                const items = eligibleOptions.filter((o) => o.voucher_category === tier.category);
                if (items.length === 0) return null;

                return (
                  <div key={tier.category} className="space-y-2.5">
                    <h4 className="text-xs font-bold uppercase tracking-wider text-muted-foreground flex items-center justify-between">
                      <span className="flex items-center gap-1.5">
                        {tier.icon}
                        {tier.label}
                      </span>
                      <span className="text-[11px] font-medium normal-case">Chọn tối đa 1 mã</span>
                    </h4>
                    <div className="space-y-2.5">
                      {items.map((opt) => (
                        <VoucherCard
                          key={opt.voucher_id}
                          id={opt.voucher_id}
                          code={opt.code}
                          name={opt.name}
                          description={opt.description}
                          category={opt.voucher_category}
                          discountValue={opt.discount_value}
                          discountType={opt.voucher_type}
                          maxDiscountAmount={opt.max_discount_amount}
                          minOrderAmount={opt.min_order_amount}
                          expiresAt={opt.expires_at}
                          status={opt.in_wallet ? 'Trong ví' : 'Công khai'}
                          isSelected={selectedIds.includes(opt.voucher_id)}
                          onSelect={() => void handleToggleVoucher(opt)}
                        />
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* Ineligible Vouchers Section */}
          {ineligibleOptions.length > 0 && (
            <div className="pt-4 border-t border-border space-y-3">
              <h4 className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                Mã Chưa Đủ Điều Kiện Áp Dụng ({ineligibleOptions.length})
              </h4>
              <div className="space-y-2.5">
                {ineligibleOptions.map((iv) => (
                  <VoucherCard
                    key={iv.voucher_id}
                    id={iv.voucher_id}
                    code={iv.code}
                    name={iv.name}
                    description={iv.description}
                    category={iv.voucher_category}
                    discountValue={iv.discount_value}
                    discountType={iv.voucher_type}
                    maxDiscountAmount={iv.max_discount_amount}
                    minOrderAmount={iv.min_order_amount}
                    expiresAt={iv.expires_at}
                    disabled={true}
                    disabledReason={iv.reason_not_applicable || 'Chưa đạt điều kiện áp dụng'}
                  />
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Footer Confirmation Bar */}
        <div className="p-4 border-t border-border bg-card flex items-center justify-between gap-3">
          <div className="text-xs space-y-0.5">
            <div>
              <span className="text-muted-foreground">Đã chọn: </span>
              <span className="font-bold text-foreground">{selectedIds.length} ưu đãi</span>
            </div>
            {evaluating ? (
              <div className="flex items-center gap-1 text-primary font-semibold">
                <Loader2 className="w-3 h-3 animate-spin" />
                Đang tính ưu đãi...
              </div>
            ) : previewDiscount > 0 ? (
              <div className="text-primary font-bold">
                Tiết kiệm {previewDiscount.toLocaleString('vi-VN')}đ
              </div>
            ) : null}
          </div>
          <button
            type="button"
            onClick={handleConfirm}
            disabled={evaluating}
            className="px-6 py-2.5 rounded-xl bg-primary hover:bg-primary/90 text-primary-foreground font-bold text-sm shadow-lg shadow-primary/20 active:scale-95 transition-all cursor-pointer disabled:opacity-50"
          >
            Đồng Ý & Áp Dụng
          </button>
        </div>
      </div>
    </div>
  );
};
