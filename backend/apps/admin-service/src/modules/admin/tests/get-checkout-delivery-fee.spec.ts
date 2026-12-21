/**
 * @file get-checkout-delivery-fee.spec.ts
 * @description Kiểm thử đọc phí giao hàng cho bước xem trước đơn.
 * @trace docs/business/ordering/checkout.md
 * @trace docs/engineering/services/admin-service.md
 */

import { Logger } from '@nestjs/common';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GetCheckoutDeliveryFeeUseCase } from '@/modules/admin/usecases/get-checkout-delivery-fee.usecase.js';

describe('GetCheckoutDeliveryFeeUseCase', () => {
  const configRepo = { findOne: vi.fn(), save: vi.fn() };
  const useCase = new GetCheckoutDeliveryFeeUseCase(configRepo);

  beforeEach(() => {
    configRepo.findOne.mockReset();
    configRepo.save.mockReset();
    vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
  });

  afterEach(() => {
    expect(configRepo.save).not.toHaveBeenCalled();
    vi.restoreAllMocks();
  });

  describe('Happy Path', () => {
    it('reads only the fee value and reflects changes on the next request', async () => {
      configRepo.findOne
        .mockResolvedValueOnce({ config_value: '15000' })
        .mockResolvedValueOnce({ config_value: '18000' });

      await expect(useCase.execute()).resolves.toEqual({ delivery_fee: 15000 });
      await expect(useCase.execute()).resolves.toEqual({ delivery_fee: 18000 });
      expect(configRepo.findOne).toHaveBeenCalledTimes(2);
      for (const call of configRepo.findOne.mock.calls) {
        expect(call).toEqual([{
          select: { config_value: true },
          where: { config_key: 'BASE_DELIVERY_FEE_VND' },
        }]);
      }
    });
  });

  describe('Edge Cases', () => {
    it('returns a configured zero fee', async () => {
      configRepo.findOne.mockResolvedValueOnce({ config_value: '0' });

      await expect(useCase.execute()).resolves.toEqual({ delivery_fee: 0 });
    });
  });

  describe('Error and Rejection Flows', () => {
    it('returns 503 when the fee has not been configured', async () => {
      configRepo.findOne.mockResolvedValueOnce(null);

      await expect(useCase.execute()).rejects.toMatchObject({
        status: 503,
        cause: expect.any(Error),
      });
      expect(Logger.prototype.error).toHaveBeenCalledOnce();
    });

    it.each(['', ' ', '-1', '1.5', '1e3', '0x10', 'NaN', '9007199254740992'])(
      'returns 503 for an invalid configured value %j',
      async (configValue) => {
        configRepo.findOne.mockResolvedValueOnce({ config_value: configValue });

        await expect(useCase.execute()).rejects.toMatchObject({
          status: 503,
          cause: expect.any(Error),
        });
        expect(Logger.prototype.error).toHaveBeenCalledOnce();
      },
    );

    it('returns 503 and keeps the cause when lookup fails', async () => {
      const error = new Error('Database unavailable');
      configRepo.findOne.mockRejectedValueOnce(error);

      await expect(useCase.execute()).rejects.toMatchObject({
        message: 'Checkout delivery fee is unavailable',
        status: 503,
        cause: error,
      });
      expect(Logger.prototype.error).toHaveBeenCalledWith(expect.any(String), error);
    });
  });
});
