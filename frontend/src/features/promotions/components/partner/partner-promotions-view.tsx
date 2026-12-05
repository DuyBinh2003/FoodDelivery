'use client';

import React, { useState, useEffect, useCallback } from 'react';
import Link from 'next/link';
import {
  Tag,
  Plus,
  Edit2,
  Trash2,
  Power,
  Handshake,
  ChevronLeft,
  Loader2,
  AlertCircle,
  CheckCircle2,
} from 'lucide-react';
import toast from 'react-hot-toast';
import {
  promotionApiClient,
  type ManagedVoucher,
  type PartnerCoFundedCampaign,
  type CreateVoucherPayload,
  type UpdateVoucherPayload,
} from '@/features/promotions/services/promotion-api.client';
import { getMyRestaurant } from '@/features/restaurant/api/partner-api';
import type { PartnerRestaurant } from '@/features/restaurant/types/partner.types';
import { VoucherFormDialog } from '@/features/promotions/components/voucher-form-dialog/voucher-form-dialog';
import { getErrorMessage } from '@/lib/error-handler';

export function PartnerPromotionsView() {
  const [activeTab, setActiveTab] = useState<'vouchers' | 'cofunded'>('vouchers');
  const [restaurant, setRestaurant] = useState<PartnerRestaurant | null>(null);
  const [vouchers, setVouchers] = useState<ManagedVoucher[]>([]);
  const [coFundedCampaigns, setCoFundedCampaigns] = useState<PartnerCoFundedCampaign[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [isVoucherModalOpen, setIsVoucherModalOpen] = useState(false);
  const [editingVoucher, setEditingVoucher] = useState<ManagedVoucher | null>(null);
  const [joiningCampaign, setJoiningCampaign] = useState<PartnerCoFundedCampaign | null>(null);
  const [budgetCapInput, setBudgetCapInput] = useState('2000000');
  const [joiningSubmitting, setJoiningSubmitting] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const restRes = await getMyRestaurant();
      setRestaurant(restRes.restaurant);

      const [voucherList, campaignList] = await Promise.all([
        promotionApiClient.listManageVouchers({ restaurant_id: restRes.restaurant.id }),
        promotionApiClient.getAvailableCoFundedCampaigns(restRes.restaurant.id),
      ]);
      setVouchers(voucherList);
      setCoFundedCampaigns(campaignList);
    } catch (err: unknown) {
      console.error('[PartnerPromotionsView] Load failed:', err);
      setError(getErrorMessage(err, 'Không thể tải dữ liệu khuyến mãi của nhà hàng.'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void Promise.resolve().then(() => loadData());
  }, [loadData]);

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
      toast.success(`Đã phát hành voucher ${created.code}`);
    }
  };

  const handleToggleActive = async (voucher: ManagedVoucher) => {
    try {
      const updated = await promotionApiClient.updateVoucher(voucher.id, {
        is_active: !voucher.is_active,
      });
      setVouchers((prev) => prev.map((v) => (v.id === voucher.id ? updated : v)));
      toast.success(
        updated.is_active ? `Đã kích hoạt lại mã ${updated.code}` : `Đã tạm dừng mã ${updated.code}`,
      );
    } catch (err: unknown) {
      toast.error(getErrorMessage(err, 'Không thể thay đổi trạng thái voucher'));
    }
  };

  const handleDeleteVoucher = async (voucher: ManagedVoucher) => {
    try {
      await promotionApiClient.deleteVoucher(voucher.id);
      setVouchers((prev) => prev.filter((v) => v.id !== voucher.id));
      toast.success(`Đã xóa mã ${voucher.code}`);
    } catch (err: unknown) {
      toast.error(getErrorMessage(err, 'Không thể xóa voucher'));
    }
  };

  const handleJoinCoFunded = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!joiningCampaign || !restaurant) return;
    const cap = Number(budgetCapInput);
    if (!cap || cap <= 0) {
      toast.error('Vui lòng nhập trần ngân sách hợp lệ (> 0)');
      return;
    }

    setJoiningSubmitting(true);
    try {
      await promotionApiClient.joinCoFunded(joiningCampaign.campaign.id, restaurant.id, cap);
      toast.success(`Đã tham gia chiến dịch ${joiningCampaign.campaign.name}!`);
      setJoiningCampaign(null);
      await loadData();
    } catch (err: unknown) {
      toast.error(getErrorMessage(err, 'Không thể tham gia chiến dịch đồng tài trợ'));
    } finally {
      setJoiningSubmitting(false);
    }
  };

  if (loading) {
    return (
      <div className="min-h-[60vh] flex flex-col items-center justify-center gap-3">
        <Loader2 className="w-8 h-8 text-primary animate-spin" />
        <p className="text-sm text-muted-foreground">Đang tải cổng khuyến mãi nhà hàng...</p>
      </div>
    );
  }

  if (error) {
    return (
      <div className="max-w-xl mx-auto py-16 px-4 text-center">
        <div className="p-8 rounded-2xl border border-destructive/30 bg-destructive/5 space-y-3">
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
      </div>
    );
  }

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-border pb-5">
        <div className="space-y-1">
          <Link
            href="/partner/restaurant"
            className="inline-flex items-center gap-1 text-xs font-semibold text-muted-foreground hover:text-primary"
          >
            <ChevronLeft className="w-3.5 h-3.5" />
            Quay lại Kênh Đối Tác ({restaurant?.name})
          </Link>
          <h1 className="font-heading text-2xl font-extrabold text-foreground flex items-center gap-2">
            <Tag className="w-6 h-6 text-primary" />
            Quản Lý Voucher & Đồng Tài Trợ Quán
          </h1>
        </div>

        <button
          type="button"
          onClick={() => {
            setEditingVoucher(null);
            setIsVoucherModalOpen(true);
          }}
          className="px-4 py-2.5 rounded-xl bg-primary hover:bg-primary/90 text-primary-foreground font-bold text-xs flex items-center gap-2 shadow-sm cursor-pointer self-start sm:self-auto"
        >
          <Plus className="w-4 h-4" />
          Tạo Voucher Quán Mới
        </button>
      </div>

      {/* Tabs */}
      <div className="flex gap-2">
        <button
          type="button"
          onClick={() => setActiveTab('vouchers')}
          className={`px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-2 cursor-pointer ${
            activeTab === 'vouchers'
              ? 'bg-primary text-primary-foreground'
              : 'bg-card border border-border text-muted-foreground hover:text-foreground'
          }`}
        >
          <Tag className="w-3.5 h-3.5" />
          Voucher Của Quán ({vouchers.length})
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('cofunded')}
          className={`px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-2 cursor-pointer ${
            activeTab === 'cofunded'
              ? 'bg-primary text-primary-foreground'
              : 'bg-card border border-border text-muted-foreground hover:text-foreground'
          }`}
        >
          <Handshake className="w-3.5 h-3.5" />
          Chiến Dịch Đồng Tài Trợ ({coFundedCampaigns.length})
        </button>
      </div>

      {activeTab === 'vouchers' ? (
        vouchers.length === 0 ? (
          <div className="rounded-2xl border border-border bg-card p-12 text-center space-y-3">
            <Tag className="w-10 h-10 text-muted-foreground mx-auto" />
            <p className="text-sm text-muted-foreground">Quán chưa tạo mã giảm giá nào.</p>
          </div>
        ) : (
          <div className="rounded-2xl border border-border bg-card overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-secondary/50 border-b border-border text-muted-foreground uppercase">
                <tr>
                  <th className="px-4 py-3">Mã / Tên</th>
                  <th className="px-4 py-3">Ưu đãi</th>
                  <th className="px-4 py-3">Đơn tối thiểu</th>
                  <th className="px-4 py-3">Lượt dùng</th>
                  <th className="px-4 py-3">Trạng thái</th>
                  <th className="px-4 py-3 text-right">Thao tác</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {vouchers.map((v) => (
                  <tr key={v.id} className="hover:bg-secondary/20">
                    <td className="px-4 py-3">
                      <div className="font-mono font-bold text-foreground">{v.code}</div>
                      <div className="text-muted-foreground">{v.name}</div>
                    </td>
                    <td className="px-4 py-3 font-mono font-semibold text-foreground">
                      {v.voucher_type === 'PERCENTAGE'
                        ? `${v.discount_value}%`
                        : `${Number(v.discount_value).toLocaleString('vi-VN')}đ`}
                    </td>
                    <td className="px-4 py-3 font-mono">
                      {Number(v.min_order_amount).toLocaleString('vi-VN')}đ
                    </td>
                    <td className="px-4 py-3 font-mono tabular-nums">
                      {v.used_quantity} / {v.total_quantity}
                    </td>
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
                          onClick={() => void handleToggleActive(v)}
                          title={v.is_active ? 'Tạm dừng' : 'Kích hoạt'}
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
        )
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {coFundedCampaigns.map((item) => {
            const { campaign, joined, merchant_budget } = item;
            const cap = merchant_budget ? Number(merchant_budget.merchant_budget_cap) : 0;
            const spent = merchant_budget ? Number(merchant_budget.current_spent_amount) : 0;
            const pct = cap > 0 ? Math.min(100, Math.round((spent / cap) * 100)) : 0;

            return (
              <div
                key={campaign.id}
                className="rounded-2xl border border-border bg-card p-5 space-y-4 shadow-xs"
              >
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <span className="font-mono text-[11px] font-bold px-2 py-0.5 rounded bg-primary/10 text-primary">
                      {campaign.code}
                    </span>
                    <h3 className="font-heading font-bold text-base text-foreground mt-1.5">
                      {campaign.name}
                    </h3>
                    <p className="text-xs text-muted-foreground mt-0.5">
                      Tỷ lệ chia sẻ: Sàn {campaign.platform_share_ratio}% · Quán {campaign.merchant_share_ratio}%
                    </p>
                  </div>

                  {joined ? (
                    <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-emerald-500/12 text-emerald-700 dark:text-emerald-400 text-xs font-bold">
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      Đã tham gia
                    </span>
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        setJoiningCampaign(item);
                        setBudgetCapInput('2000000');
                      }}
                      className="px-3.5 py-1.5 rounded-xl bg-primary text-primary-foreground text-xs font-bold hover:bg-primary/90 cursor-pointer"
                    >
                      Đăng ký tham gia
                    </button>
                  )}
                </div>

                {joined && merchant_budget && (
                  <div className="p-3 rounded-xl bg-secondary/40 border border-border space-y-1.5">
                    <div className="flex justify-between text-xs">
                      <span className="text-muted-foreground">Ngân sách quán đã chi</span>
                      <span className="font-mono font-bold text-foreground">
                        {spent.toLocaleString('vi-VN')}đ / {cap.toLocaleString('vi-VN')}đ ({pct}%)
                      </span>
                    </div>
                    <div className="w-full h-1.5 rounded-full bg-muted overflow-hidden">
                      <div className="h-full bg-primary rounded-full" style={{ width: `${pct}%` }} />
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Voucher Form Modal */}
      <VoucherFormDialog
        isOpen={isVoucherModalOpen}
        onClose={() => setIsVoucherModalOpen(false)}
        mode="partner"
        initialVoucher={editingVoucher}
        restaurantId={restaurant?.id}
        onSubmit={handleSaveVoucher}
      />

      {/* Join Co-Funded Modal */}
      {joiningCampaign && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
          <form
            onSubmit={handleJoinCoFunded}
            className="w-full max-w-md rounded-2xl bg-card border border-border p-6 space-y-4 shadow-2xl"
          >
            <h3 className="font-heading font-bold text-lg text-foreground">
              Tham gia {joiningCampaign.campaign.name}
            </h3>
            <p className="text-xs text-muted-foreground">
              Quán sẽ chia sẻ {joiningCampaign.campaign.merchant_share_ratio}% chi phí voucher. Hệ thống sẽ tự động ngắt voucher tại quán khi đạt trần ngân sách bảo vệ bên dưới.
            </p>
            <div>
              <label className="block text-xs font-bold text-muted-foreground mb-1">
                Trần ngân sách bảo vệ quán (VND) *
              </label>
              <input
                type="number"
                min={100000}
                step={50000}
                value={budgetCapInput}
                onChange={(e) => setBudgetCapInput(e.target.value)}
                className="w-full px-3 py-2 rounded-xl bg-background border border-border text-sm font-mono"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setJoiningCampaign(null)}
                className="px-4 py-2 rounded-xl border border-border text-xs font-bold cursor-pointer"
              >
                Hủy
              </button>
              <button
                type="submit"
                disabled={joiningSubmitting}
                className="px-4 py-2 rounded-xl bg-primary text-primary-foreground text-xs font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                {joiningSubmitting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                Xác nhận tham gia
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
