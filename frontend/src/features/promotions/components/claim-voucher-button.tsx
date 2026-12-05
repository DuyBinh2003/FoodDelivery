'use client';

import React, { useState } from 'react';
import { Check, Sparkles, Loader2 } from 'lucide-react';
import { promotionApiClient } from '@/features/promotions/services/promotion-api.client';
import { getOrCreateDeviceFingerprint } from '@/features/promotions/utils/device-fingerprint';
import { getErrorMessage } from '@/lib/error-handler';

export interface ClaimVoucherButtonProps {
  voucherId: string;
  hasClaimed?: boolean;
  onSuccess?: () => void;
  onError?: (msg: string) => void;
}

export const ClaimVoucherButton: React.FC<ClaimVoucherButtonProps> = ({
  voucherId,
  hasClaimed = false,
  onSuccess,
  onError,
}) => {
  const [claimedLocally, setClaimedLocally] = useState(false);
  const [loading, setLoading] = useState(false);
  const claimed = claimedLocally || hasClaimed;

  const handleClaim = async (e: React.MouseEvent) => {
    e.stopPropagation();
    if (claimed || loading) return;

    setLoading(true);
    try {
      const fp = getOrCreateDeviceFingerprint();
      await promotionApiClient.claimVoucher(voucherId, fp);
      setClaimedLocally(true);
      onSuccess?.();
    } catch (err: unknown) {
      const msg = getErrorMessage(err, 'Không thể lưu mã vào ví lúc này');
      console.warn('[ClaimVoucherButton] Claim failed:', err);
      onError?.(msg);
    } finally {
      setLoading(false);
    }
  };

  if (claimed) {
    return (
      <button
        type="button"
        disabled
        className="w-full py-2 px-3 rounded-lg bg-emerald-500/12 border border-emerald-500/30 text-emerald-700 dark:text-emerald-400 font-semibold text-xs flex items-center justify-center gap-1.5 cursor-default transition-all"
      >
        <Check className="w-3.5 h-3.5" />
        Đã lưu vào Ví
      </button>
    );
  }

  return (
    <button
      type="button"
      onClick={handleClaim}
      disabled={loading}
      className="w-full py-2 px-3 rounded-lg bg-primary hover:bg-primary/90 active:scale-95 text-primary-foreground font-semibold text-xs flex items-center justify-center gap-1.5 transition-all shadow-sm cursor-pointer disabled:opacity-60"
    >
      {loading ? (
        <>
          <Loader2 className="w-3.5 h-3.5 animate-spin" />
          Đang lưu...
        </>
      ) : (
        <>
          <Sparkles className="w-3.5 h-3.5" />
          Lưu mã ngay
        </>
      )}
    </button>
  );
};
