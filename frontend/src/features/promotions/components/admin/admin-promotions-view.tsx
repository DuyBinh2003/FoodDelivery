'use client';

import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  Plus,
  Edit2,
  Trash2,
  Power,
  ShieldAlert,
  Activity,
  Flame,
  Loader2,
  AlertCircle,
  Search,
} from 'lucide-react';
import toast from 'react-hot-toast';
import {
  promotionApiClient,
  type CampaignBurnRate,
  type CampaignItem,
  type CreateVoucherPayload,
  type ManagedVoucher,
  type UpdateVoucherPayload,
  type VoucherSponsor,
} from '@/features/promotions/services/promotion-api.client';
import { VoucherFormDialog } from '@/features/promotions/components/voucher-form-dialog/voucher-form-dialog';
import { getErrorMessage } from '@/lib/error-handler';

export function AdminPromotionsView() {
  const [activeTab, setActiveTab] = useState<'campaigns' | 'vouchers'>('campaigns');
  const [campaigns, setCampaigns] = useState<CampaignItem[]>([]);
  const [vouchers, setVouchers] = useState<ManagedVoucher[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Filters
  const [searchQuery, setSearchQuery] = useState('');
  const [sponsorFilter, setSponsorFilter] = useState<'ALL' | VoucherSponsor>('ALL');

  // Voucher Modal
  const [isVoucherModalOpen, setIsVoucherModalOpen] = useState(false);
  const [editingVoucher, setEditingVoucher] = useState<ManagedVoucher | null>(null);

  // Campaign Modal
  const [isCampaignModalOpen, setIsCampaignModalOpen] = useState(false);
  const [campCode, setCampCode] = useState('');
  const [campName, setCampName] = useState('');
  const [campSponsor, setCampSponsor] = useState<'PLATFORM' | 'CO_FUNDED' | 'PAYMENT_PARTNER'>('PLATFORM');
  const [campPlatRatio, setCampPlatRatio] = useState('100');
  const [campMerchRatio, setCampMerchRatio] = useState('0');
  const [campPartnerRatio, setCampPartnerRatio] = useState('0');
  const [campBudget, setCampBudget] = useState('50000000');
  const [campStart, setCampStart] = useState(() => new Date().toISOString().slice(0, 16));
  const [campEnd, setCampEnd] = useState(
    () => new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 16),
  );
  const [creatingCampaign, setCreatingCampaign] = useState(false);

  // Burn-rate monitor
  const [selectedCampaignId, setSelectedCampaignId] = useState<string | null>(null);
  const [burnRate, setBurnRate] = useState<CampaignBurnRate | null>(null);

  // Emergency kill modal
  const [killingCampaign, setKillingCampaign] = useState<CampaignItem | null>(null);
  const [killConfirmText, setKillConfirmText] = useState('');
  const [killingSubmitting, setKillingSubmitting] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [campList, voucherList] = await Promise.all([
        promotionApiClient.getCampaigns(),
        promotionApiClient.listManageVouchers(),
      ]);
      setCampaigns(campList);
      setVouchers(voucherList);
      if (campList.length > 0 && !selectedCampaignId) {
        setSelectedCampaignId(campList[0].id);
      }
    } catch (err: unknown) {
      console.error('[AdminPromotionsView] Load failed:', err);
      setError(getErrorMessage(err, 'Không thể tải dữ liệu chiến dịch & voucher.'));
    } finally {
      setLoading(false);
    }
  }, [selectedCampaignId]);

  useEffect(() => {
    void Promise.resolve().then(() => loadData());
  }, [loadData]);

  // Auto-poll Burn-Rate every 10s for selected campaign
  useEffect(() => {
    if (!selectedCampaignId) return;
    let active = true;

    const fetchBurn = () => {
      promotionApiClient
        .getBurnRate(selectedCampaignId)
        .then((res) => {
          if (active) setBurnRate(res);
        })
        .catch((err: unknown) => {
          console.warn('[AdminPromotionsView] Burn-rate polling failed:', err);
        });
    };

    fetchBurn();
    const timer = setInterval(fetchBurn, 10000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [selectedCampaignId]);

  const filteredVouchers = useMemo(() => {
    return vouchers.filter((v) => {
      const matchSponsor = sponsorFilter === 'ALL' || v.sponsor_type === sponsorFilter;
      const q = searchQuery.trim().toLowerCase();
      const matchSearch =
        !q || v.code.toLowerCase().includes(q) || v.name.toLowerCase().includes(q);
      return matchSponsor && matchSearch;
    });
  }, [vouchers, sponsorFilter, searchQuery]);

  const handleSaveVoucher = async (
    payload: CreateVoucherPayload | UpdateVoucherPayload,
    editingId?: string,
  ) => {
    if (editingId) {
      const updated = await promotionApiClient.updateVoucher(editingId, payload as UpdateVoucherPayload);
      setVouchers((prev) => prev.map((v) => (v.id === editingId ? updated : v)));
      toast.success(`Đã cập nhật voucher ${updated.code}`);
    } else {
      const created = await promotionApiClient.createVoucher(payload as CreateVoucherPayload);
      setVouchers((prev) => [created, ...prev]);
      toast.success(`Đã tạo voucher ${created.code}`);
    }
  };

  const handleToggleVoucher = async (voucher: ManagedVoucher) => {
    try {
      const updated = await promotionApiClient.updateVoucher(voucher.id, {
        is_active: !voucher.is_active,
      });
      setVouchers((prev) => prev.map((v) => (v.id === voucher.id ? updated : v)));
      toast.success(
        updated.is_active ? `Đã kích hoạt ${updated.code}` : `Đã tạm ngưng ${updated.code}`,
      );
    } catch (err: unknown) {
      toast.error(getErrorMessage(err, 'Không thể thay đổi trạng thái voucher'));
    }
  };

  const handleDeleteVoucher = async (voucher: ManagedVoucher) => {
    try {
      await promotionApiClient.deleteVoucher(voucher.id);
      setVouchers((prev) => prev.filter((v) => v.id !== voucher.id));
      toast.success(`Đã xóa voucher ${voucher.code}`);
    } catch (err: unknown) {
      toast.error(getErrorMessage(err, 'Không thể xóa voucher'));
    }
  };

  const handleCreateCampaign = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!campCode.trim() || !campName.trim()) {
      toast.error('Vui lòng nhập mã và tên chiến dịch');
      return;
    }

    setCreatingCampaign(true);
    try {
      const created = await promotionApiClient.createCampaign({
        code: campCode.trim().toUpperCase(),
        name: campName.trim(),
        sponsor_type: campSponsor,
        platform_share_ratio: Number(campPlatRatio || 0),
        merchant_share_ratio: Number(campMerchRatio || 0),
        partner_share_ratio: Number(campPartnerRatio || 0),
        total_budget_amount: Number(campBudget),
        start_time: new Date(campStart).toISOString(),
        end_time: new Date(campEnd).toISOString(),
      });
      setCampaigns((prev) => [created, ...prev]);
      setSelectedCampaignId(created.id);
      setIsCampaignModalOpen(false);
      setCampCode('');
      setCampName('');
      toast.success(`Đã khởi tạo chiến dịch ${created.code}`);
    } catch (err: unknown) {
      toast.error(getErrorMessage(err, 'Không thể tạo chiến dịch'));
    } finally {
      setCreatingCampaign(false);
    }
  };

  const handleConfirmKill = async () => {
    if (!killingCampaign || killConfirmText !== 'CONFIRM_KILL') return;
    setKillingSubmitting(true);
    try {
      await promotionApiClient.emergencyKill(killingCampaign.id);
      setCampaigns((prev) =>
        prev.map((c) => (c.id === killingCampaign.id ? { ...c, emergency_killed: true } : c)),
      );
      if (burnRate && burnRate.campaign_id === killingCampaign.id) {
        setBurnRate({ ...burnRate, is_emergency_killed: true });
      }
      toast.success(`Đã ngắt khẩn cấp chiến dịch ${killingCampaign.code}!`);
      setKillingCampaign(null);
      setKillConfirmText('');
    } catch (err: unknown) {
      toast.error(getErrorMessage(err, 'Không thể thực hiện ngắt khẩn cấp'));
    } finally {
      setKillingSubmitting(false);
    }
  };

  if (loading) {
    return (
      <div className="min-h-[60vh] flex flex-col items-center justify-center gap-3">
        <Loader2 className="w-8 h-8 text-primary animate-spin" />
        <p className="text-sm text-muted-foreground">Đang tải trung tâm điều hành khuyến mãi...</p>
      </div>
    );
  }

  if (error) {
    return (
      <div className="p-8 rounded-2xl border border-destructive/30 bg-destructive/5 text-center space-y-3">
        <AlertCircle className="w-8 h-8 text-destructive mx-auto" />
        <p className="text-sm font-semibold text-destructive">{error}</p>
        <button
          type="button"
          onClick={() => void loadData()}
          className="px-4 py-2 rounded-xl bg-primary text-primary-foreground text-xs font-bold cursor-pointer"
        >
          Thử lại
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-heading text-2xl font-extrabold text-foreground flex items-center gap-2">
            <Flame className="w-6 h-6 text-primary" />
            Điều Hành Chiến Dịch & Voucher Toàn Sàn
          </h1>
          <p className="text-xs text-muted-foreground mt-1">
            Giám sát tốc độ đốt ngân sách (Burn-rate), cấu hình Rule Engine và ngắt mạch khẩn cấp.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setIsCampaignModalOpen(true)}
            className="px-4 py-2 rounded-xl border border-border bg-card hover:bg-secondary text-xs font-bold flex items-center gap-1.5 cursor-pointer"
          >
            <Plus className="w-4 h-4 text-primary" />
            Tạo Campaign
          </button>
          <button
            type="button"
            onClick={() => {
              setEditingVoucher(null);
              setIsVoucherModalOpen(true);
            }}
            className="px-4 py-2 rounded-xl bg-primary hover:bg-primary/90 text-primary-foreground text-xs font-bold flex items-center gap-1.5 shadow-sm cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            Tạo Voucher
          </button>
        </div>
      </div>

      {/* Burn-Rate Real-time Monitor Banner */}
      {burnRate && (
        <div className="rounded-2xl border border-border bg-card p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <Activity className="w-4 h-4 text-primary" />
              <span className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                Burn-Rate Realtime:
              </span>
              <span className="font-mono text-sm font-extrabold text-foreground">
                {burnRate.campaign_code}
              </span>
              <span
                className={`px-2 py-0.5 rounded-full text-[11px] font-bold ${
                  burnRate.is_emergency_killed
                    ? 'bg-destructive/15 text-destructive'
                    : burnRate.status === 'CRITICAL' || burnRate.status === 'EXHAUSTED'
                      ? 'bg-destructive/15 text-destructive'
                      : burnRate.status === 'WARNING'
                        ? 'bg-amber-500/15 text-amber-600 dark:text-amber-400'
                        : 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                }`}
              >
                {burnRate.is_emergency_killed ? 'EMERGENCY KILLED' : burnRate.status}
              </span>
            </div>

            <select
              value={selectedCampaignId || ''}
              onChange={(e) => setSelectedCampaignId(e.target.value)}
              className="px-3 py-1.5 rounded-lg bg-background border border-border text-xs font-semibold"
            >
              {campaigns.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.code} - {c.name}
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
            <div className="p-3 rounded-xl bg-secondary/40 border border-border">
              <div className="text-muted-foreground">Tổng ngân sách</div>
              <div className="font-mono font-bold text-sm mt-0.5">
                {burnRate.total_budget_amount.toLocaleString('vi-VN')}đ
              </div>
            </div>
            <div className="p-3 rounded-xl bg-secondary/40 border border-border">
              <div className="text-muted-foreground">Đã giải ngân</div>
              <div className="font-mono font-bold text-sm mt-0.5 text-primary">
                {burnRate.current_spent_amount.toLocaleString('vi-VN')}đ ({burnRate.burn_rate_percentage}%)
              </div>
            </div>
            <div className="p-3 rounded-xl bg-secondary/40 border border-border">
              <div className="text-muted-foreground">Tốc độ đốt</div>
              <div className="font-mono font-bold text-sm mt-0.5">
                {burnRate.burn_rate_per_minute.toLocaleString('vi-VN')}đ / phút
              </div>
            </div>
            <div className="p-3 rounded-xl bg-secondary/40 border border-border">
              <div className="text-muted-foreground">Dự kiến cạn quỹ</div>
              <div className="font-mono font-bold text-sm mt-0.5">
                {burnRate.estimated_minutes_remaining !== null
                  ? `${burnRate.estimated_minutes_remaining.toLocaleString('vi-VN')} phút`
                  : 'Ổn định'}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Navigation Tabs */}
      <div className="flex gap-2 border-b border-border pb-3">
        <button
          type="button"
          onClick={() => setActiveTab('campaigns')}
          className={`px-4 py-2 rounded-xl text-xs font-bold cursor-pointer ${
            activeTab === 'campaigns'
              ? 'bg-primary text-primary-foreground'
              : 'bg-card border border-border text-muted-foreground hover:text-foreground'
          }`}
        >
          Chiến Dịch ({campaigns.length})
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('vouchers')}
          className={`px-4 py-2 rounded-xl text-xs font-bold cursor-pointer ${
            activeTab === 'vouchers'
              ? 'bg-primary text-primary-foreground'
              : 'bg-card border border-border text-muted-foreground hover:text-foreground'
          }`}
        >
          Danh Sách Voucher ({vouchers.length})
        </button>
      </div>

      {activeTab === 'campaigns' ? (
        <div className="rounded-2xl border border-border bg-card overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-secondary/50 border-b border-border text-muted-foreground uppercase">
              <tr>
                <th className="px-4 py-3">Chiến dịch</th>
                <th className="px-4 py-3">Tài trợ (Sàn/Quán/Đối tác)</th>
                <th className="px-4 py-3">Ngân sách</th>
                <th className="px-4 py-3">Trạng thái</th>
                <th className="px-4 py-3 text-right">Điều khiển</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {campaigns.map((c) => {
                const total = Number(c.total_budget_amount) || 1;
                const spent = Number(c.current_spent_amount) || 0;
                const pct = Math.min(100, Math.round((spent / total) * 100));
                const barColor =
                  pct >= 90 ? 'bg-destructive' : pct >= 70 ? 'bg-amber-500' : 'bg-emerald-500';

                return (
                  <tr key={c.id} className="hover:bg-secondary/20">
                    <td className="px-4 py-3">
                      <div className="font-mono font-bold text-foreground">{c.code}</div>
                      <div className="text-muted-foreground">{c.name}</div>
                    </td>
                    <td className="px-4 py-3 font-mono">
                      <div>{c.sponsor_type}</div>
                      <div className="text-[11px] text-muted-foreground">
                        {c.platform_share_ratio}% / {c.merchant_share_ratio}% / {c.partner_share_ratio}%
                      </div>
                    </td>
                    <td className="px-4 py-3 min-w-[200px]">
                      <div className="flex justify-between font-mono text-[11px] mb-1">
                        <span>{spent.toLocaleString('vi-VN')}đ</span>
                        <span>{total.toLocaleString('vi-VN')}đ ({pct}%)</span>
                      </div>
                      <div className="w-full h-1.5 rounded-full bg-muted overflow-hidden">
                        <div className={`h-full ${barColor}`} style={{ width: `${pct}%` }} />
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className={`px-2 py-0.5 rounded-full text-[11px] font-bold ${
                          c.emergency_killed
                            ? 'bg-destructive/15 text-destructive'
                            : 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-400'
                        }`}
                      >
                        {c.emergency_killed ? 'Đã ngắt khẩn cấp' : 'Đang hoạt động'}
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex items-center justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => setSelectedCampaignId(c.id)}
                          className="px-2.5 py-1 rounded-lg border border-border hover:bg-secondary font-semibold cursor-pointer"
                        >
                          Burn-rate
                        </button>
                        {!c.emergency_killed && (
                          <button
                            type="button"
                            onClick={() => {
                              setKillingCampaign(c);
                              setKillConfirmText('');
                            }}
                            className="px-2.5 py-1 rounded-lg bg-destructive/12 text-destructive border border-destructive/30 hover:bg-destructive/20 font-bold inline-flex items-center gap-1 cursor-pointer"
                          >
                            <ShieldAlert className="w-3.5 h-3.5" />
                            Kill Switch
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row gap-3">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                placeholder="Tìm theo mã code hoặc tên voucher..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full pl-9 pr-3 py-2 rounded-xl bg-card border border-border text-xs"
              />
            </div>
            <select
              value={sponsorFilter}
              onChange={(e) => setSponsorFilter(e.target.value as 'ALL' | VoucherSponsor)}
              className="px-3 py-2 rounded-xl bg-card border border-border text-xs font-semibold"
            >
              <option value="ALL">Tất cả nguồn tài trợ</option>
              <option value="PLATFORM">Sàn (Platform)</option>
              <option value="MERCHANT">Nhà hàng (Merchant)</option>
              <option value="PAYMENT_PARTNER">Đối tác thanh toán</option>
            </select>
          </div>

          <div className="rounded-2xl border border-border bg-card overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-secondary/50 border-b border-border text-muted-foreground uppercase">
                <tr>
                  <th className="px-4 py-3">Mã / Tên</th>
                  <th className="px-4 py-3">Tầng / Nguồn</th>
                  <th className="px-4 py-3">Mức giảm</th>
                  <th className="px-4 py-3">Đã dùng / Lưu</th>
                  <th className="px-4 py-3">Rules</th>
                  <th className="px-4 py-3">Trạng thái</th>
                  <th className="px-4 py-3 text-right">Thao tác</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {filteredVouchers.map((v) => (
                  <tr key={v.id} className="hover:bg-secondary/20">
                    <td className="px-4 py-3">
                      <div className="font-mono font-bold text-foreground">{v.code}</div>
                      <div className="text-muted-foreground line-clamp-1">{v.name}</div>
                    </td>
                    <td className="px-4 py-3">
                      <div className="font-semibold">{v.voucher_category}</div>
                      <div className="text-[11px] text-muted-foreground">{v.sponsor_type}</div>
                    </td>
                    <td className="px-4 py-3 font-mono font-semibold">
                      {v.voucher_type === 'PERCENTAGE'
                        ? `${v.discount_value}%`
                        : `${Number(v.discount_value).toLocaleString('vi-VN')}đ`}
                    </td>
                    <td className="px-4 py-3 font-mono tabular-nums">
                      {v.used_quantity} / {v.total_quantity} (Lưu: {v.claimed_quantity})
                    </td>
                    <td className="px-4 py-3 font-mono">{v.rules?.length ?? 0} rule</td>
                    <td className="px-4 py-3">
                      <span
                        className={`px-2 py-0.5 rounded-full text-[11px] font-bold ${
                          v.is_active
                            ? 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-400'
                            : 'bg-muted text-muted-foreground'
                        }`}
                      >
                        {v.is_active ? 'Đang chạy' : 'Tạm dừng'}
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex items-center justify-end gap-1.5">
                        <button
                          type="button"
                          onClick={() => void handleToggleVoucher(v)}
                          title="Bật / Tắt"
                          className="p-1.5 rounded-lg border border-border hover:bg-secondary cursor-pointer"
                        >
                          <Power className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setEditingVoucher(v);
                            setIsVoucherModalOpen(true);
                          }}
                          title="Chỉnh sửa"
                          className="p-1.5 rounded-lg border border-border hover:bg-secondary cursor-pointer"
                        >
                          <Edit2 className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleDeleteVoucher(v)}
                          title="Xóa"
                          className="p-1.5 rounded-lg border border-border text-destructive hover:bg-destructive/10 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Voucher Form Modal */}
      <VoucherFormDialog
        isOpen={isVoucherModalOpen}
        onClose={() => setIsVoucherModalOpen(false)}
        mode="admin"
        initialVoucher={editingVoucher}
        campaigns={campaigns}
        onSubmit={handleSaveVoucher}
      />

      {/* Create Campaign Modal */}
      {isCampaignModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
          <form
            onSubmit={handleCreateCampaign}
            className="w-full max-w-lg rounded-2xl bg-card border border-border p-6 space-y-4 shadow-2xl"
          >
            <h3 className="font-heading font-bold text-lg text-foreground">Tạo Chiến Dịch Khuyến Mãi</h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div>
                <label className="block font-bold text-muted-foreground mb-1">Mã Campaign *</label>
                <input
                  type="text"
                  value={campCode}
                  onChange={(e) => setCampCode(e.target.value.toUpperCase())}
                  placeholder="MEGA_12_12"
                  className="w-full px-3 py-2 rounded-xl bg-background border border-border font-mono uppercase"
                />
              </div>
              <div>
                <label className="block font-bold text-muted-foreground mb-1">Tên Campaign *</label>
                <input
                  type="text"
                  value={campName}
                  onChange={(e) => setCampName(e.target.value)}
                  placeholder="Đại tiệc 12.12"
                  className="w-full px-3 py-2 rounded-xl bg-background border border-border"
                />
              </div>
              <div>
                <label className="block font-bold text-muted-foreground mb-1">Loại tài trợ</label>
                <select
                  value={campSponsor}
                  onChange={(e) => {
                    const val = e.target.value as 'PLATFORM' | 'CO_FUNDED' | 'PAYMENT_PARTNER';
                    setCampSponsor(val);
                    if (val === 'PLATFORM') {
                      setCampPlatRatio('100');
                      setCampMerchRatio('0');
                      setCampPartnerRatio('0');
                    } else if (val === 'CO_FUNDED') {
                      setCampPlatRatio('70');
                      setCampMerchRatio('30');
                      setCampPartnerRatio('0');
                    } else {
                      setCampPlatRatio('0');
                      setCampMerchRatio('0');
                      setCampPartnerRatio('100');
                    }
                  }}
                  className="w-full px-3 py-2 rounded-xl bg-background border border-border"
                >
                  <option value="PLATFORM">Sàn 100% (PLATFORM)</option>
                  <option value="CO_FUNDED">Đồng tài trợ (CO_FUNDED)</option>
                  <option value="PAYMENT_PARTNER">Đối tác thanh toán</option>
                </select>
              </div>
              <div>
                <label className="block font-bold text-muted-foreground mb-1">Tổng ngân sách (VND) *</label>
                <input
                  type="number"
                  min={100000}
                  value={campBudget}
                  onChange={(e) => setCampBudget(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-background border border-border font-mono"
                />
              </div>
              <div>
                <label className="block font-bold text-muted-foreground mb-1">Tỷ lệ Sàn (%)</label>
                <input
                  type="number"
                  min={0}
                  max={100}
                  value={campPlatRatio}
                  onChange={(e) => setCampPlatRatio(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-background border border-border font-mono"
                />
              </div>
              <div>
                <label className="block font-bold text-muted-foreground mb-1">Tỷ lệ Quán / Đối tác (%)</label>
                <div className="flex gap-2">
                  <input
                    type="number"
                    min={0}
                    max={100}
                    value={campMerchRatio}
                    onChange={(e) => setCampMerchRatio(e.target.value)}
                    placeholder="Quán"
                    className="w-1/2 px-3 py-2 rounded-xl bg-background border border-border font-mono"
                  />
                  <input
                    type="number"
                    min={0}
                    max={100}
                    value={campPartnerRatio}
                    onChange={(e) => setCampPartnerRatio(e.target.value)}
                    placeholder="Đối tác"
                    className="w-1/2 px-3 py-2 rounded-xl bg-background border border-border font-mono"
                  />
                </div>
              </div>
              <div>
                <label className="block font-bold text-muted-foreground mb-1">Bắt đầu</label>
                <input
                  type="datetime-local"
                  value={campStart}
                  onChange={(e) => setCampStart(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-background border border-border"
                />
              </div>
              <div>
                <label className="block font-bold text-muted-foreground mb-1">Kết thúc</label>
                <input
                  type="datetime-local"
                  value={campEnd}
                  onChange={(e) => setCampEnd(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-background border border-border"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setIsCampaignModalOpen(false)}
                className="px-4 py-2 rounded-xl border border-border text-xs font-bold cursor-pointer"
              >
                Hủy
              </button>
              <button
                type="submit"
                disabled={creatingCampaign}
                className="px-4 py-2 rounded-xl bg-primary text-primary-foreground text-xs font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                {creatingCampaign && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                Tạo Chiến Dịch
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Emergency Kill Switch Modal */}
      {killingCampaign && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
          <div className="w-full max-w-md rounded-2xl bg-card border border-destructive/40 p-6 space-y-4 shadow-2xl">
            <div className="flex items-center gap-2 text-destructive">
              <ShieldAlert className="w-6 h-6" />
              <h3 className="font-heading font-bold text-lg">Ngắt Mạch Khẩn Cấp (Kill Switch)</h3>
            </div>
            <p className="text-xs text-muted-foreground">
              Hành động này sẽ lập tức khóa toàn bộ voucher thuộc chiến dịch{' '}
              <strong className="text-foreground">{killingCampaign.code}</strong> trên toàn hệ thống. Nhập{' '}
              <code className="px-1.5 py-0.5 rounded bg-destructive/10 text-destructive font-mono font-bold">
                CONFIRM_KILL
              </code>{' '}
              để xác nhận.
            </p>
            <input
              type="text"
              value={killConfirmText}
              onChange={(e) => setKillConfirmText(e.target.value)}
              placeholder="Nhập CONFIRM_KILL"
              className="w-full px-3 py-2 rounded-xl bg-background border border-destructive/40 text-sm font-mono"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setKillingCampaign(null)}
                className="px-4 py-2 rounded-xl border border-border text-xs font-bold cursor-pointer"
              >
                Hủy bỏ
              </button>
              <button
                type="button"
                disabled={killConfirmText !== 'CONFIRM_KILL' || killingSubmitting}
                onClick={() => void handleConfirmKill()}
                className="px-4 py-2 rounded-xl bg-destructive text-white text-xs font-bold disabled:opacity-40 cursor-pointer flex items-center gap-1.5"
              >
                {killingSubmitting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                Ngắt Chiến Dịch Ngay
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
