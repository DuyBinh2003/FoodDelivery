'use client';

import React, { useState, useEffect } from 'react';
import { X, Plus, Trash2, ShieldCheck, Loader2 } from 'lucide-react';
import type {
  CreateVoucherPayload,
  DistributionType,
  RuleType,
  UpdateVoucherPayload,
  VoucherCategory,
  VoucherRuleInput,
  VoucherSponsor,
  VoucherType,
} from '@/features/promotions/services/promotion-api.client';
import type { VoucherFormDialogProps } from '@/features/promotions/components/voucher-form-dialog/types';
import { getErrorMessage } from '@/lib/error-handler';

function toLocalDateTimeInput(iso?: string): string {
  const date = iso ? new Date(iso) : new Date();
  const offsetMs = date.getTimezoneOffset() * 60000;
  return new Date(date.getTime() - offsetMs).toISOString().slice(0, 16);
}

interface EditableRuleRow {
  rule_type: RuleType;
  value: string;
  secondaryValue?: string;
  error_message: string;
}

function serializeRuleRow(row: EditableRuleRow): VoucherRuleInput {
  switch (row.rule_type) {
    case 'PAYMENT_METHOD': {
      const methods = row.value
        .split(',')
        .map((m) => m.trim().toUpperCase())
        .filter(Boolean);
      return {
        rule_type: 'PAYMENT_METHOD',
        operator: 'IN',
        rule_payload: { allowed_methods: methods },
        error_message: row.error_message || `Chỉ áp dụng khi thanh toán bằng ${methods.join(', ')}`,
      };
    }
    case 'USER_SEGMENT': {
      const val = row.value.trim().toUpperCase();
      if (val === 'FIRST_ORDER') {
        return {
          rule_type: 'USER_SEGMENT',
          operator: 'EQUALS',
          rule_payload: { segment: 'FIRST_ORDER' },
          error_message: row.error_message || 'Chỉ áp dụng cho đơn hàng đầu tiên',
        };
      }
      if (val === 'CHURN_USER') {
        return {
          rule_type: 'USER_SEGMENT',
          operator: 'GTE',
          rule_payload: { segment: 'CHURN_USER', inactive_days: Number(row.secondaryValue || 30) },
          error_message: row.error_message || 'Chỉ áp dụng cho khách hàng quay lại',
        };
      }
      const tiers = val
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean);
      return {
        rule_type: 'USER_SEGMENT',
        operator: 'IN',
        rule_payload: { tiers },
        error_message: row.error_message || `Chỉ áp dụng cho hạng thành viên ${tiers.join(', ')}`,
      };
    }
    case 'MENU_CATEGORY': {
      const categories = row.value
        .split(',')
        .map((c) => c.trim())
        .filter(Boolean);
      return {
        rule_type: 'MENU_CATEGORY',
        operator: 'IN',
        rule_payload: { categories },
        error_message: row.error_message || `Chỉ áp dụng cho nhóm món: ${categories.join(', ')}`,
      };
    }
    case 'MENU_ITEM': {
      const itemIds = row.value
        .split(',')
        .map((i) => i.trim())
        .filter(Boolean);
      return {
        rule_type: 'MENU_ITEM',
        operator: 'IN',
        rule_payload: { item_ids: itemIds },
        error_message: row.error_message || 'Giỏ hàng chưa có món áp dụng khuyến mãi này',
      };
    }
    case 'GEO_FENCE': {
      const areas = row.value
        .split(',')
        .map((a) => a.trim())
        .filter(Boolean);
      return {
        rule_type: 'GEO_FENCE',
        operator: 'IN',
        rule_payload: { allowed_areas: areas },
        error_message: row.error_message || `Chỉ áp dụng tại khu vực: ${areas.join(', ')}`,
      };
    }
  }
}

function deserializeRule(rule: VoucherRuleInput): EditableRuleRow {
  const payload = rule.rule_payload || {};
  if (rule.rule_type === 'PAYMENT_METHOD') {
    const methods = Array.isArray(payload.allowed_methods)
      ? (payload.allowed_methods as string[]).join(', ')
      : '';
    return { rule_type: 'PAYMENT_METHOD', value: methods, error_message: rule.error_message };
  }
  if (rule.rule_type === 'USER_SEGMENT') {
    if (typeof payload.segment === 'string') {
      return {
        rule_type: 'USER_SEGMENT',
        value: payload.segment,
        secondaryValue: payload.inactive_days ? String(payload.inactive_days) : '',
        error_message: rule.error_message,
      };
    }
    const tiers = Array.isArray(payload.tiers) ? (payload.tiers as string[]).join(', ') : '';
    return { rule_type: 'USER_SEGMENT', value: tiers, error_message: rule.error_message };
  }
  if (rule.rule_type === 'MENU_CATEGORY') {
    const cats = Array.isArray(payload.categories) ? (payload.categories as string[]).join(', ') : '';
    return { rule_type: 'MENU_CATEGORY', value: cats, error_message: rule.error_message };
  }
  if (rule.rule_type === 'MENU_ITEM') {
    const ids = Array.isArray(payload.item_ids) ? (payload.item_ids as string[]).join(', ') : '';
    return { rule_type: 'MENU_ITEM', value: ids, error_message: rule.error_message };
  }
  const areas = Array.isArray(payload.allowed_areas) ? (payload.allowed_areas as string[]).join(', ') : '';
  return { rule_type: 'GEO_FENCE', value: areas, error_message: rule.error_message };
}

export const VoucherFormDialog: React.FC<VoucherFormDialogProps> = ({
  isOpen,
  onClose,
  mode,
  initialVoucher,
  restaurantId,
  campaigns = [],
  onSubmit,
}) => {
  const isEditing = Boolean(initialVoucher);

  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [voucherType, setVoucherType] = useState<VoucherType>('FIXED_AMOUNT');
  const [voucherCategory, setVoucherCategory] = useState<VoucherCategory>(
    mode === 'partner' ? 'MERCHANT_DISCOUNT' : 'PLATFORM_DISCOUNT',
  );
  const [distributionType, setDistributionType] = useState<DistributionType>('COLLECTIBLE');
  const [sponsorType, setSponsorType] = useState<VoucherSponsor>(
    mode === 'partner' ? 'MERCHANT' : 'PLATFORM',
  );
  const [campaignId, setCampaignId] = useState<string>('');
  const [discountValue, setDiscountValue] = useState('20000');
  const [maxDiscountAmount, setMaxDiscountAmount] = useState('');
  const [minOrderAmount, setMinOrderAmount] = useState('50000');
  const [totalQuantity, setTotalQuantity] = useState('100');
  const [maxClaimsPerUser, setMaxClaimsPerUser] = useState('1');
  const [maxUsagePerUser, setMaxUsagePerUser] = useState('1');
  const [validFrom, setValidFrom] = useState(() => toLocalDateTimeInput());
  const [validTo, setValidTo] = useState(() =>
    toLocalDateTimeInput(new Date(Date.now() + 14 * 86400000).toISOString()),
  );
  const [startHour, setStartHour] = useState('');
  const [endHour, setEndHour] = useState('');
  const [isActive, setIsActive] = useState(true);
  const [rules, setRules] = useState<EditableRuleRow[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    void Promise.resolve().then(() => {
      setError(null);
      if (initialVoucher) {
        setCode(initialVoucher.code);
        setName(initialVoucher.name);
        setDescription(initialVoucher.description || '');
        setVoucherType(initialVoucher.voucher_type);
        setVoucherCategory(initialVoucher.voucher_category);
        setDistributionType(initialVoucher.distribution_type);
        setSponsorType(initialVoucher.sponsor_type);
        setCampaignId(initialVoucher.campaign_id || '');
        setDiscountValue(String(initialVoucher.discount_value));
        setMaxDiscountAmount(
          initialVoucher.max_discount_amount ? String(initialVoucher.max_discount_amount) : '',
        );
        setMinOrderAmount(String(initialVoucher.min_order_amount));
        setTotalQuantity(String(initialVoucher.total_quantity));
        setMaxClaimsPerUser(String(initialVoucher.max_claims_per_user));
        setMaxUsagePerUser(String(initialVoucher.max_usage_per_user));
        setValidFrom(toLocalDateTimeInput(initialVoucher.valid_from));
        setValidTo(toLocalDateTimeInput(initialVoucher.valid_to));
        setStartHour(
          initialVoucher.start_hour !== null && initialVoucher.start_hour !== undefined
            ? String(initialVoucher.start_hour)
            : '',
        );
        setEndHour(
          initialVoucher.end_hour !== null && initialVoucher.end_hour !== undefined
            ? String(initialVoucher.end_hour)
            : '',
        );
        setIsActive(initialVoucher.is_active);
        setRules((initialVoucher.rules || []).map(deserializeRule));
      } else {
        setCode('');
        setName('');
        setDescription('');
        setVoucherType('FIXED_AMOUNT');
        setVoucherCategory(mode === 'partner' ? 'MERCHANT_DISCOUNT' : 'PLATFORM_DISCOUNT');
        setDistributionType('COLLECTIBLE');
        setSponsorType(mode === 'partner' ? 'MERCHANT' : 'PLATFORM');
        setCampaignId('');
        setDiscountValue('20000');
        setMaxDiscountAmount('');
        setMinOrderAmount('50000');
        setTotalQuantity('100');
        setMaxClaimsPerUser('1');
        setMaxUsagePerUser('1');
        setValidFrom(toLocalDateTimeInput());
        setValidTo(toLocalDateTimeInput(new Date(Date.now() + 14 * 86400000).toISOString()));
        setStartHour('');
        setEndHour('');
        setIsActive(true);
        setRules([]);
      }
    });
  }, [isOpen, initialVoucher, mode]);

  if (!isOpen) return null;

  const handleAddRule = () => {
    setRules((prev) => [
      ...prev,
      {
        rule_type: 'PAYMENT_METHOD',
        value: 'WALLET, VNPAY',
        error_message: 'Chỉ áp dụng cho thanh toán không tiền mặt',
      },
    ]);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!isEditing && !code.trim()) {
      setError('Vui lòng nhập mã voucher');
      return;
    }
    if (!name.trim()) {
      setError('Vui lòng nhập tên hiển thị voucher');
      return;
    }

    const serializedRules = rules
      .filter((r) => r.value.trim().length > 0)
      .map(serializeRuleRow);

    setSubmitting(true);
    try {
      if (isEditing && initialVoucher) {
        const updatePayload: UpdateVoucherPayload = {
          name: name.trim(),
          description: description.trim() || undefined,
          voucher_type: voucherType,
          voucher_category: mode === 'partner' ? 'MERCHANT_DISCOUNT' : voucherCategory,
          distribution_type: distributionType,
          campaign_id: campaignId || null,
          discount_value: Number(discountValue),
          max_discount_amount: maxDiscountAmount ? Number(maxDiscountAmount) : null,
          min_order_amount: Number(minOrderAmount || 0),
          total_quantity: Number(totalQuantity),
          max_claims_per_user: Number(maxClaimsPerUser || 1),
          max_usage_per_user: Number(maxUsagePerUser || 1),
          valid_from: new Date(validFrom).toISOString(),
          valid_to: new Date(validTo).toISOString(),
          start_hour: startHour !== '' ? Number(startHour) : null,
          end_hour: endHour !== '' ? Number(endHour) : null,
          is_active: isActive,
          rules: serializedRules,
        };
        await onSubmit(updatePayload, initialVoucher.id);
      } else {
        const createPayload: CreateVoucherPayload = {
          code: code.trim().toUpperCase(),
          name: name.trim(),
          description: description.trim() || undefined,
          voucher_type: voucherType,
          voucher_category: mode === 'partner' ? 'MERCHANT_DISCOUNT' : voucherCategory,
          distribution_type: distributionType,
          sponsor_type: mode === 'partner' ? 'MERCHANT' : sponsorType,
          campaign_id: campaignId || undefined,
          restaurant_id: mode === 'partner' ? restaurantId : undefined,
          discount_value: Number(discountValue),
          max_discount_amount: maxDiscountAmount ? Number(maxDiscountAmount) : undefined,
          min_order_amount: Number(minOrderAmount || 0),
          total_quantity: Number(totalQuantity),
          max_claims_per_user: Number(maxClaimsPerUser || 1),
          max_usage_per_user: Number(maxUsagePerUser || 1),
          valid_from: new Date(validFrom).toISOString(),
          valid_to: new Date(validTo).toISOString(),
          start_hour: startHour !== '' ? Number(startHour) : undefined,
          end_hour: endHour !== '' ? Number(endHour) : undefined,
          is_active: isActive,
          rules: serializedRules,
        };
        await onSubmit(createPayload);
      }
      onClose();
    } catch (err: unknown) {
      setError(getErrorMessage(err, 'Không thể lưu voucher. Vui lòng kiểm tra lại dữ liệu.'));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4">
      <div className="w-full max-w-2xl max-h-[90vh] overflow-y-auto rounded-2xl bg-card border border-border shadow-2xl">
        <div className="sticky top-0 z-10 bg-card/95 backdrop-blur-md px-6 py-4 border-b border-border flex items-center justify-between">
          <h3 className="font-heading font-bold text-lg text-foreground">
            {isEditing ? `Chỉnh sửa Voucher ${initialVoucher?.code}` : 'Tạo Voucher Mới'}
          </h3>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-5">
          {error && (
            <div className="p-3 rounded-xl bg-destructive/10 border border-destructive/30 text-xs font-semibold text-destructive">
              {error}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-bold text-muted-foreground mb-1">Mã Code *</label>
              <input
                type="text"
                disabled={isEditing}
                value={code}
                onChange={(e) => setCode(e.target.value.toUpperCase())}
                placeholder="VD: QUANNGON25K"
                className="w-full px-3 py-2 rounded-xl bg-background border border-border text-sm font-mono uppercase disabled:opacity-60"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-muted-foreground mb-1">Tên hiển thị *</label>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="VD: Giảm 25k cho đơn từ 100k"
                className="w-full px-3 py-2 rounded-xl bg-background border border-border text-sm"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="block text-xs font-bold text-muted-foreground mb-1">Mô tả chi tiết</label>
              <input
                type="text"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Điều kiện áp dụng ngắn gọn..."
                className="w-full px-3 py-2 rounded-xl bg-background border border-border text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-muted-foreground mb-1">Loại chiết khấu</label>
              <select
                value={voucherType}
                onChange={(e) => setVoucherType(e.target.value as VoucherType)}
                className="w-full px-3 py-2 rounded-xl bg-background border border-border text-sm"
              >
                <option value="FIXED_AMOUNT">Giảm tiền trực tiếp (VND)</option>
                <option value="PERCENTAGE">Giảm theo phần trăm (%)</option>
                {mode === 'admin' && <option value="FREE_SHIPPING">Miễn phí giao hàng</option>}
              </select>
            </div>

            <div>
              <label className="block text-xs font-bold text-muted-foreground mb-1">Hình thức phát hành</label>
              <select
                value={distributionType}
                onChange={(e) => setDistributionType(e.target.value as DistributionType)}
                className="w-full px-3 py-2 rounded-xl bg-background border border-border text-sm"
              >
                <option value="COLLECTIBLE">Săn / Lưu vào ví (Collectible)</option>
                <option value="PROMO_CODE">Nhập mã trực tiếp (Promo Code)</option>
              </select>
            </div>

            {mode === 'admin' && (
              <>
                <div>
                  <label className="block text-xs font-bold text-muted-foreground mb-1">Tầng gộp mã (Category)</label>
                  <select
                    value={voucherCategory}
                    onChange={(e) => setVoucherCategory(e.target.value as VoucherCategory)}
                    className="w-full px-3 py-2 rounded-xl bg-background border border-border text-sm"
                  >
                    <option value="PLATFORM_DISCOUNT">Ưu đãi Sàn (Platform)</option>
                    <option value="MERCHANT_DISCOUNT">Ưu đãi Quán (Merchant)</option>
                    <option value="FREE_SHIPPING">Miễn phí vận chuyển</option>
                    <option value="PAYMENT_DISCOUNT">Ví / Cổng thanh toán</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold text-muted-foreground mb-1">Nguồn tài trợ (Sponsor)</label>
                  <select
                    disabled={isEditing}
                    value={sponsorType}
                    onChange={(e) => setSponsorType(e.target.value as VoucherSponsor)}
                    className="w-full px-3 py-2 rounded-xl bg-background border border-border text-sm disabled:opacity-60"
                  >
                    <option value="PLATFORM">Sàn (Platform)</option>
                    <option value="PAYMENT_PARTNER">Đối tác thanh toán</option>
                    <option value="MERCHANT">Nhà hàng</option>
                  </select>
                </div>

                {campaigns.length > 0 && (
                  <div className="sm:col-span-2">
                    <label className="block text-xs font-bold text-muted-foreground mb-1">Gắn vào Chiến dịch (Campaign)</label>
                    <select
                      value={campaignId}
                      onChange={(e) => setCampaignId(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl bg-background border border-border text-sm"
                    >
                      <option value="">-- Không thuộc chiến dịch --</option>
                      {campaigns.map((c) => (
                        <option key={c.id} value={c.id}>
                          [{c.code}] {c.name} ({c.sponsor_type})
                        </option>
                      ))}
                    </select>
                  </div>
                )}
              </>
            )}

            <div>
              <label className="block text-xs font-bold text-muted-foreground mb-1">
                {voucherType === 'PERCENTAGE' ? 'Mức giảm (%) *' : 'Số tiền giảm (VND) *'}
              </label>
              <input
                type="number"
                min={0}
                value={discountValue}
                onChange={(e) => setDiscountValue(e.target.value)}
                className="w-full px-3 py-2 rounded-xl bg-background border border-border text-sm font-mono"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-muted-foreground mb-1">Trần giảm tối đa (VND)</label>
              <input
                type="number"
                min={0}
                value={maxDiscountAmount}
                onChange={(e) => setMaxDiscountAmount(e.target.value)}
                placeholder="Bỏ trống nếu không giới hạn"
                className="w-full px-3 py-2 rounded-xl bg-background border border-border text-sm font-mono"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-muted-foreground mb-1">Đơn tối thiểu (VND)</label>
              <input
                type="number"
                min={0}
                value={minOrderAmount}
                onChange={(e) => setMinOrderAmount(e.target.value)}
                className="w-full px-3 py-2 rounded-xl bg-background border border-border text-sm font-mono"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-muted-foreground mb-1">Tổng số lượt phát hành *</label>
              <input
                type="number"
                min={1}
                value={totalQuantity}
                onChange={(e) => setTotalQuantity(e.target.value)}
                className="w-full px-3 py-2 rounded-xl bg-background border border-border text-sm font-mono"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-muted-foreground mb-1">Lượt lưu tối đa / Khách</label>
              <input
                type="number"
                min={1}
                value={maxClaimsPerUser}
                onChange={(e) => setMaxClaimsPerUser(e.target.value)}
                className="w-full px-3 py-2 rounded-xl bg-background border border-border text-sm font-mono"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-muted-foreground mb-1">Lượt dùng tối đa / Khách</label>
              <input
                type="number"
                min={1}
                value={maxUsagePerUser}
                onChange={(e) => setMaxUsagePerUser(e.target.value)}
                className="w-full px-3 py-2 rounded-xl bg-background border border-border text-sm font-mono"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-muted-foreground mb-1">Hiệu lực từ *</label>
              <input
                type="datetime-local"
                value={validFrom}
                onChange={(e) => setValidFrom(e.target.value)}
                className="w-full px-3 py-2 rounded-xl bg-background border border-border text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-muted-foreground mb-1">Hiệu lực đến *</label>
              <input
                type="datetime-local"
                value={validTo}
                onChange={(e) => setValidTo(e.target.value)}
                className="w-full px-3 py-2 rounded-xl bg-background border border-border text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-muted-foreground mb-1">Giờ vàng bắt đầu (0-23)</label>
              <input
                type="number"
                min={0}
                max={23}
                value={startHour}
                onChange={(e) => setStartHour(e.target.value)}
                placeholder="Không giới hạn"
                className="w-full px-3 py-2 rounded-xl bg-background border border-border text-sm font-mono"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-muted-foreground mb-1">Giờ vàng kết thúc (0-23)</label>
              <input
                type="number"
                min={0}
                max={23}
                value={endHour}
                onChange={(e) => setEndHour(e.target.value)}
                placeholder="Không giới hạn"
                className="w-full px-3 py-2 rounded-xl bg-background border border-border text-sm font-mono"
              />
            </div>
          </div>

          {/* Rule Engine Builder */}
          <div className="pt-4 border-t border-border space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-primary" />
                <span className="text-xs font-bold uppercase tracking-wider text-foreground">
                  Quy tắc điều kiện (Rule Engine)
                </span>
              </div>
              <button
                type="button"
                onClick={handleAddRule}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-primary/10 text-primary text-xs font-bold hover:bg-primary/15 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                Thêm Rule
              </button>
            </div>

            {rules.length === 0 ? (
              <p className="text-xs text-muted-foreground">
                Chưa gắn quy tắc nâng cao (mã sẽ áp dụng cho mọi đơn hàng đạt giá trị tối thiểu).
              </p>
            ) : (
              <div className="space-y-2.5">
                {rules.map((row, idx) => (
                  <div key={idx} className="p-3 rounded-xl bg-secondary/40 border border-border space-y-2">
                    <div className="flex items-center gap-2">
                      <select
                        value={row.rule_type}
                        onChange={(e) => {
                          const nextType = e.target.value as RuleType;
                          setRules((prev) =>
                            prev.map((r, i) => (i === idx ? { ...r, rule_type: nextType } : r)),
                          );
                        }}
                        className="px-2.5 py-1.5 rounded-lg bg-background border border-border text-xs font-semibold"
                      >
                        <option value="PAYMENT_METHOD">Phương thức thanh toán</option>
                        <option value="USER_SEGMENT">Phân khúc khách hàng</option>
                        <option value="MENU_CATEGORY">Danh mục món ăn</option>
                        <option value="MENU_ITEM">ID món ăn cụ thể</option>
                        <option value="GEO_FENCE">Khu vực địa lý</option>
                      </select>

                      <input
                        type="text"
                        value={row.value}
                        onChange={(e) => {
                          const v = e.target.value;
                          setRules((prev) => prev.map((r, i) => (i === idx ? { ...r, value: v } : r)));
                        }}
                        placeholder={
                          row.rule_type === 'PAYMENT_METHOD'
                            ? 'WALLET, VNPAY, MOMO'
                            : row.rule_type === 'USER_SEGMENT'
                              ? 'FIRST_ORDER hoặc GOLD, PLATINUM'
                              : row.rule_type === 'MENU_CATEGORY'
                                ? 'Phở, Cơm'
                                : row.rule_type === 'GEO_FENCE'
                                  ? 'Quận 1, TP.HCM'
                                  : 'UUID món ăn, cách nhau dấu phẩy'
                        }
                        className="flex-1 px-2.5 py-1.5 rounded-lg bg-background border border-border text-xs font-mono"
                      />

                      <button
                        type="button"
                        onClick={() => setRules((prev) => prev.filter((_, i) => i !== idx))}
                        className="p-1.5 rounded-lg text-muted-foreground hover:text-destructive hover:bg-destructive/10 cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                    <input
                      type="text"
                      value={row.error_message}
                      onChange={(e) => {
                        const msg = e.target.value;
                        setRules((prev) =>
                          prev.map((r, i) => (i === idx ? { ...r, error_message: msg } : r)),
                        );
                      }}
                      placeholder="Thông báo khi không thỏa điều kiện..."
                      className="w-full px-2.5 py-1.5 rounded-lg bg-background border border-border text-xs"
                    />
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="flex items-center justify-between pt-4 border-t border-border">
            <label className="flex items-center gap-2 text-xs font-semibold cursor-pointer">
              <input
                type="checkbox"
                checked={isActive}
                onChange={(e) => setIsActive(e.target.checked)}
                className="rounded border-border"
              />
              Kích hoạt phát hành ngay
            </label>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 rounded-xl border border-border text-xs font-bold hover:bg-secondary cursor-pointer"
              >
                Hủy
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="px-5 py-2 rounded-xl bg-primary text-primary-foreground text-xs font-bold hover:bg-primary/90 flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                {submitting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                {isEditing ? 'Lưu thay đổi' : 'Tạo Voucher'}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
};
