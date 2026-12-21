/**
 * @file get-checkout-loyalty.spec.ts
 * @description Kiểm thử truy vấn điểm và hạng thành viên khi xem trước checkout.
 * @trace docs/business/promotions/loyalty.md
 * @trace docs/engineering/services/user-service.md # Hợp đồng nội bộ
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { MembershipTier } from '@/modules/loyalty/enums/membership-tier.enum.js';
import type { LoyaltyRepository } from '@/modules/loyalty/repositories/loyalty.repository.js';
import { GetCheckoutLoyaltyUseCase } from '@/modules/loyalty/usecases/get-checkout-loyalty.usecase.js';

describe('GetCheckoutLoyaltyUseCase', () => {
  const userId = 'c5819416-06df-4e7e-9664-6f84faa9d5bd';
  const findWalletByUserId = vi.fn<LoyaltyRepository['findWalletByUserId']>();
  const useCase = new GetCheckoutLoyaltyUseCase({ findWalletByUserId });

  beforeEach(() => {
    findWalletByUserId.mockReset();
  });

  describe('Happy Path', () => {
    it('trả đúng số dư và hạng từ ví hiện có', async () => {
      findWalletByUserId.mockResolvedValue({
        id: '0d8cc7eb-2b8e-43a6-9dfe-b5edd7bf458f',
        user_id: userId,
        available_points: 1200,
        lifetime_points: 60000,
        tier: MembershipTier.GOLD,
        created_at: new Date(),
        updated_at: new Date(),
        is_deleted: false,
        transactions: [],
      });

      await expect(useCase.execute(userId)).resolves.toEqual({
        available_points: 1200,
        tier: MembershipTier.GOLD,
      });
      expect(findWalletByUserId).toHaveBeenCalledExactlyOnceWith(userId);
    });
  });

  describe('Edge Cases', () => {
    it('trả 0 điểm và hạng BRONZE khi chưa có ví', async () => {
      findWalletByUserId.mockResolvedValue(null);

      await expect(useCase.execute(userId)).resolves.toEqual({
        available_points: 0,
        tier: MembershipTier.BRONZE,
      });
      expect(findWalletByUserId).toHaveBeenCalledExactlyOnceWith(userId);
    });
  });

  describe('Error / Rejection Flow', () => {
    it('không báo giá với số dư âm', async () => {
      findWalletByUserId.mockResolvedValue({
        id: '0d8cc7eb-2b8e-43a6-9dfe-b5edd7bf458f',
        user_id: userId,
        available_points: -1,
        lifetime_points: 0,
        tier: MembershipTier.BRONZE,
        created_at: new Date(),
        updated_at: new Date(),
        is_deleted: false,
        transactions: [],
      });
      await expect(useCase.execute(userId)).rejects.toMatchObject({ status: 503 });
    });

    it('chuyển tiếp lỗi đọc ví đến bộ xử lý lỗi', async () => {
      const error = new Error('Wallet query failed');
      findWalletByUserId.mockRejectedValue(error);

      await expect(useCase.execute(userId)).rejects.toBe(error);
    });
  });
});
