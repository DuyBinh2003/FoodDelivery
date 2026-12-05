'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { Tag, CheckCircle2, ArrowRight } from 'lucide-react';
import {
  promotionApiClient,
  type AvailableVoucherItem,
} from '@/features/promotions/services/promotion-api.client';
import { ClaimVoucherButton } from '@/features/promotions/components/claim-voucher-button';
import toast from 'react-hot-toast';

export interface RestaurantVoucherStripProps {
  restaurantId: string;
}

export const RestaurantVoucherStrip: React.FC<RestaurantVoucherStripProps> = ({ restaurantId }) => {
  const [vouchers, setVouchers] = useState<AvailableVoucherItem[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    promotionApiClient
      .getAvailableVouchers({ restaurant_id: restaurantId, subtotal: 0 })
      .then((res) => {
        if (active) {
          setVouchers(res);
        }
      })
      .catch((error: unknown) => {
        console.warn('[RestaurantVoucherStrip] Failed to load restaurant vouchers:', error);
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [restaurantId]);

  if (loading || vouchers.length === 0) {
    return null;
  }

  return (
    <section className="mb-6 rounded-2xl border border-primary/20 bg-primary/5 p-4">
      <div className="flex items-center justify-between gap-2 mb-3">
        <div className="flex items-center gap-2">
          <Tag className="w-4 h-4 text-primary" />
          <h3 className="font-heading text-sm font-bold text-foreground">
            Ưu đãi đang áp dụng tại quán ({vouchers.length})
          </h3>
        </div>
        <Link
          href="/vouchers"
          className="text-xs font-semibold text-primary hover:underline flex items-center gap-1"
        >
          Xem kho voucher
          <ArrowRight className="w-3.5 h-3.5" />
        </Link>
      </div>

      <div className="flex gap-3 overflow-x-auto pb-1">
        {vouchers.slice(0, 6).map((v) => {
          const isMerchant = v.sponsor_type === 'MERCHANT';
          const discountLabel =
            v.voucher_type === 'PERCENTAGE'
              ? `Giảm ${v.discount_value}%`
              : `Giảm ${Number(v.discount_value).toLocaleString('vi-VN')}đ`;

          return (
            <div
              key={v.id}
              className="min-w-[230px] max-w-[260px] shrink-0 rounded-xl border border-border bg-card p-3 flex flex-col justify-between gap-2.5 shadow-xs"
            >
              <div className="space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <span
                    className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${
                      isMerchant
                        ? 'bg-amber-500/12 text-amber-700 dark:text-amber-300 border-amber-500/25'
                        : 'bg-primary/12 text-primary border-primary/25'
                    }`}
                  >
                    {isMerchant ? 'Quán tài trợ' : 'Ưu đãi Sàn'}
                  </span>
                  <span className="font-mono text-[11px] font-bold text-foreground">{v.code}</span>
                </div>
                <p className="text-sm font-extrabold text-foreground">{discountLabel}</p>
                <p className="text-xs text-muted-foreground line-clamp-1">
                  Đơn từ {Number(v.min_order_amount).toLocaleString('vi-VN')}đ
                </p>
              </div>

              {v.distribution_type === 'PROMO_CODE' ? (
                <div className="text-[11px] font-semibold text-primary flex items-center gap-1 bg-primary/10 px-2.5 py-1.5 rounded-lg">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  Nhập mã {v.code} khi đặt
                </div>
              ) : (
                <ClaimVoucherButton
                  voucherId={v.id}
                  hasClaimed={v.has_claimed}
                  onSuccess={() => toast.success(`Đã lưu mã ${v.code} vào ví!`)}
                  onError={(msg) => toast.error(msg)}
                />
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
};
