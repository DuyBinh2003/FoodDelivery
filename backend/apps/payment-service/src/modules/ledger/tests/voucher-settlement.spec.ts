/**
 * @file voucher-settlement.spec.ts
 * @description Unit tests for Voucher Sponsorship Financial Settlement in ProcessPaymentUseCase
 *   and Gateway Webhook Voucher Commit/Release integration.
 * @trace docs/business/promotions/vouchers.md
 * @trace docs/engineering/services/payment-service.md
 */

import { describe, it, expect, beforeEach, afterEach, vi, type Mock } from 'vitest';
import { ConflictException } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import type { Repository } from 'typeorm';
import { ProcessPaymentUseCase } from '@/modules/ledger/usecases/process-payment.usecase.js';
import { ProcessGatewayWebhookUseCase } from '@/modules/ledger/usecases/process-gateway-webhook.usecase.js';
import { PaymentGatewayService } from '@/modules/ledger/services/payment-gateway.service.js';
import { PaymentMethodType } from '@/modules/ledger/dto/process-payment.dto.js';
import { AccountCategory, EntryType } from '@/modules/ledger/constants/ledger.enums.js';
import type { WalletReadRepository } from '@/modules/ledger/repositories/wallet.read.repository.js';
import type { WalletWriteRepository } from '@/modules/ledger/repositories/wallet.write.repository.js';
import type { LedgerWriteRepository } from '@/modules/ledger/repositories/ledger.write.repository.js';
import type { PaymentIntent } from '@/modules/ledger/entities/payment-intent.entity.js';
import type { TopupWalletUseCase } from '@/modules/ledger/usecases/topup-wallet.usecase.js';
import type { IdempotencyKey } from '@/modules/ledger/entities/idempotency-key.entity.js';

describe('Payment Service Voucher Settlement & Webhook Lifecycle', () => {
  const originalFetch = global.fetch;

  const orderId = '44444444-4444-4444-a444-444444444444';
  const customerId = '11111111-1111-4111-a111-111111111111';
  const restaurantId = '22222222-2222-4222-a222-222222222222';

  let mockWalletReadRepo: { getWalletByOwner: ReturnType<typeof vi.fn>; getWalletById: ReturnType<typeof vi.fn> };
  let mockWalletWriteRepo: { createWalletWithBalance: ReturnType<typeof vi.fn>; getOrCreateSystemAccount: ReturnType<typeof vi.fn> };
  let mockLedgerWriteRepo: { postJournalTransaction: ReturnType<typeof vi.fn> };
  let mockPaymentIntentRepo: { findOne: ReturnType<typeof vi.fn>; create: ReturnType<typeof vi.fn>; save: ReturnType<typeof vi.fn> };
  let mockConfigService: { get: ReturnType<typeof vi.fn> };
  let mockTopupUseCase: { execute: ReturnType<typeof vi.fn> };
  let mockIdempotencyRepo: { findOne: ReturnType<typeof vi.fn>; create: ReturnType<typeof vi.fn>; save: ReturnType<typeof vi.fn> };

  let processPaymentUseCase: ProcessPaymentUseCase;
  let claimLegacyOrders: Mock<(orderIds: string[]) => Promise<void>>;
  let gatewayService: PaymentGatewayService;
  let webhookUseCase: ProcessGatewayWebhookUseCase;

  beforeEach(() => {
    claimLegacyOrders = vi.fn<(orderIds: string[]) => Promise<void>>();
    mockWalletReadRepo = {
      getWalletByOwner: vi.fn(),
      getWalletById: vi.fn().mockResolvedValue(null),
    };
    mockWalletWriteRepo = {
      createWalletWithBalance: vi.fn(),
      getOrCreateSystemAccount: vi.fn(async (code: string) => ({ id: `sys-${code}`, account_code: code })),
    };
    mockLedgerWriteRepo = {
      postJournalTransaction: vi.fn().mockResolvedValue({
        transaction: { id: 'txn-01', transaction_code: 'PAY-123' },
        entries: [],
      }),
    };
    mockPaymentIntentRepo = {
      findOne: vi.fn().mockResolvedValue(null),
      create: vi.fn((d) => ({ id: 'pi-01', ...d })),
      save: vi.fn(async (d) => d),
    };
    mockConfigService = {
      get: vi.fn((key: string) => {
        if (key === 'services.orderUrl') return 'http://order-service:4004';
        if (key === 'MOMO_PARTNER_CODE') return 'MOMO_PARTNER';
        if (key === 'MOMO_ACCESS_KEY') return 'MOMO_ACCESS';
        if (key === 'MOMO_SECRET_KEY') return 'MOMO_SECRET_1234567890';
        return undefined;
      }),
    };
    mockTopupUseCase = { execute: vi.fn() };
    mockIdempotencyRepo = {
      findOne: vi.fn().mockResolvedValue(null),
      create: vi.fn((d) => d),
      save: vi.fn(async (d) => d),
    };

    processPaymentUseCase = new ProcessPaymentUseCase(
      mockWalletReadRepo as unknown as WalletReadRepository,
      mockWalletWriteRepo as unknown as WalletWriteRepository,
      mockLedgerWriteRepo as unknown as LedgerWriteRepository,
      mockPaymentIntentRepo as unknown as Repository<PaymentIntent>,
      { claimLegacyOrders: vi.fn() },
      mockConfigService as unknown as ConfigService,
    );

    gatewayService = new PaymentGatewayService(mockConfigService as unknown as ConfigService);
    webhookUseCase = new ProcessGatewayWebhookUseCase(
      gatewayService,
      mockTopupUseCase as unknown as TopupWalletUseCase,
      mockWalletReadRepo as unknown as WalletReadRepository,
      mockIdempotencyRepo as unknown as Repository<IdempotencyKey>,
      { claimLegacyOrders },
      mockConfigService as unknown as ConfigService,
    );
  });

  afterEach(() => {
    global.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  describe('Happy Path', () => {
    it('HP-01: Platform voucher keeps restaurant payout at full 80% subtotal and debits marketing expense while committing voucher', async () => {
      mockWalletReadRepo.getWalletByOwner
        .mockResolvedValueOnce({ id: 'cust-w' })
        .mockResolvedValueOnce({ id: 'rest-w' });

      global.fetch = vi.fn(async (input: string | URL | Request) => {
        const url = String(input);
        if (url.includes('/internal/orders/')) {
          return {
            ok: true,
            json: async () => ({
              subtotal: 100000,
              delivery_fee: 15000,
              total_amount: 85000, // 100k - 30k platform voucher + 15k ship
              platform_voucher_discount: 30000,
              merchant_voucher_discount: 0,
              partner_voucher_discount: 0,
              points_discount: 0,
              applied_vouchers: [{ voucher_id: 'v-plat' }],
            }),
          } as Response;
        }
        if (url.includes('/vouchers/internal/commit')) {
          return { ok: true, json: async () => ({ success: true }) } as Response;
        }
        return { ok: false } as Response;
      });

      await processPaymentUseCase.execute({
        orderId,
        customerId,
        restaurantId,
        amount: '85000',
        subtotal: '100000',
        paymentMethod: PaymentMethodType.WALLET,
        idempotencyKey: 'pay-plat-1',
      });

      expect(mockWalletWriteRepo.getOrCreateSystemAccount).toHaveBeenCalledWith(
        'SYS_EXPENSE_MARKETING_PROMOTION',
        AccountCategory.EXPENSE,
      );

      const postArg = mockLedgerWriteRepo.postJournalTransaction.mock.calls[0]?.[0] as {
        entries: Array<{ walletAccountId: string; entryType: EntryType; amount: string }>;
      };

      const debits = postArg.entries
        .filter((e) => e.entryType === EntryType.DEBIT)
        .reduce((s, e) => s + Number(e.amount), 0);
      const credits = postArg.entries
        .filter((e) => e.entryType === EntryType.CREDIT)
        .reduce((s, e) => s + Number(e.amount), 0);

      expect(debits).toBe(credits); // Double-entry invariant: 115,000 == 115,000
      const restEntry = postArg.entries.find((e) => e.walletAccountId === 'rest-w');
      expect(restEntry?.amount).toBe('80000'); // Restaurant NOT penalized for Platform voucher!

      expect(global.fetch).toHaveBeenCalledWith(
        'http://order-service:4004/vouchers/internal/commit',
        expect.objectContaining({ method: 'POST' }),
      );
    });

    it('HP-02: Merchant voucher deducts merchant-funded discount from restaurant payout cleanly', async () => {
      mockWalletReadRepo.getWalletByOwner
        .mockResolvedValueOnce({ id: 'cust-w' })
        .mockResolvedValueOnce({ id: 'rest-w' });

      global.fetch = vi.fn(async (input: string | URL | Request) => {
        const url = String(input);
        if (url.includes('/internal/orders/')) {
          return {
            ok: true,
            json: async () => ({
              subtotal: 100000,
              delivery_fee: 15000,
              total_amount: 95000, // 100k - 20k merchant voucher + 15k ship
              platform_voucher_discount: 0,
              merchant_voucher_discount: 20000,
              partner_voucher_discount: 0,
              points_discount: 0,
              applied_vouchers: [{ voucher_id: 'v-merch' }],
            }),
          } as Response;
        }
        return { ok: true, json: async () => ({ success: true }) } as Response;
      });

      await processPaymentUseCase.execute({
        orderId,
        customerId,
        restaurantId,
        amount: '95000',
        subtotal: '100000',
        paymentMethod: PaymentMethodType.WALLET,
        idempotencyKey: 'pay-merch-1',
      });

      const postArg = mockLedgerWriteRepo.postJournalTransaction.mock.calls[0]?.[0] as {
        entries: Array<{ walletAccountId: string; entryType: EntryType; amount: string }>;
      };
      const restEntry = postArg.entries.find((e) => e.walletAccountId === 'rest-w');
      expect(restEntry?.amount).toBe('60000'); // 80k - 20k merchant voucher
    });

    it('HP-03: MoMo success webhook commits voucher reservation for order', async () => {
      vi.spyOn(gatewayService, 'verifyMoMoSignature').mockReturnValue(true);
      global.fetch = vi.fn(async (input: string | URL | Request) => {
        const url = String(input);
        if (url.includes('/internal/orders/')) {
          return {
            ok: true,
            json: async () => ({
              customer_id: customerId,
              restaurant_id: restaurantId,
              applied_vouchers: [{ voucher_id: 'v-1' }],
            }),
          } as Response;
        }
        return { ok: true, json: async () => ({ success: true }) } as Response;
      });

      const res = await webhookUseCase.handleMoMoWebhook({
        partnerCode: 'MOMO_PARTNER',
        orderId,
        requestId: 'REQ_1',
        amount: 95000,
        orderInfo: `Thanh toán đơn hàng ${orderId}`,
        orderType: 'momo_wallet',
        transId: 999888,
        resultCode: 0,
        message: 'Success',
        payType: 'qr',
        responseTime: Date.now(),
        extraData: '',
        signature: 'valid',
      });

      expect(res.resultCode).toBe(0);
      expect(global.fetch).toHaveBeenCalledWith(
        'http://order-service:4004/vouchers/internal/commit',
        expect.objectContaining({ method: 'POST' }),
      );
    });
  });

  describe('Edge Cases', () => {
    it('EC-01: 100% discounted order (total_amount = 0) posts balanced marketing expense -> restaurant/platform entries without negative debit', async () => {
      mockWalletReadRepo.getWalletByOwner
        .mockResolvedValueOnce({ id: 'cust-w' })
        .mockResolvedValueOnce({ id: 'rest-w' });

      global.fetch = vi.fn(async (input: string | URL | Request) => {
        if (String(input).includes('/internal/orders/')) {
          return {
            ok: true,
            json: async () => ({
              subtotal: 50000,
              delivery_fee: 15000,
              total_amount: 0,
              platform_voucher_discount: 65000,
              merchant_voucher_discount: 0,
              partner_voucher_discount: 0,
              points_discount: 0,
              applied_vouchers: [{ voucher_id: 'v-free' }],
            }),
          } as Response;
        }
        return { ok: true, json: async () => ({ success: true }) } as Response;
      });

      await processPaymentUseCase.execute({
        orderId,
        customerId,
        restaurantId,
        amount: '0',
        subtotal: '50000',
        paymentMethod: PaymentMethodType.WALLET,
        idempotencyKey: 'pay-zero-1',
      });

      const postArg = mockLedgerWriteRepo.postJournalTransaction.mock.calls[0]?.[0] as {
        entries: Array<{ walletAccountId: string; entryType: EntryType; amount: string }>;
      };
      expect(postArg.entries.some((e) => e.walletAccountId === 'cust-w')).toBe(false);
      const debits = postArg.entries
        .filter((e) => e.entryType === EntryType.DEBIT)
        .reduce((s, e) => s + Number(e.amount), 0);
      const credits = postArg.entries
        .filter((e) => e.entryType === EntryType.CREDIT)
        .reduce((s, e) => s + Number(e.amount), 0);
      expect(debits).toBe(65000);
      expect(credits).toBe(65000);
    });
  });

  describe('Error & Rejection Flows', () => {
    it('blocks a legacy wallet callback fallback before changing checkout order vouchers', async () => {
      vi.spyOn(gatewayService, 'verifyVnPaySignature').mockReturnValue(true);
      claimLegacyOrders.mockRejectedValue(new ConflictException('Order is owned by a different payment flow'));
      global.fetch = vi.fn().mockResolvedValue(Response.json({
        customer_id: customerId,
        restaurant_id: restaurantId,
        applied_vouchers: [{ voucher_id: 'v-1' }],
      }));
      await expect(webhookUseCase.handleVnPayWebhook({
        vnp_TmnCode: 'FIXTURE1', vnp_TxnRef: 'TXN_LEGACY', vnp_Amount: '9500000',
        vnp_BankCode: 'NCB', vnp_TransactionNo: '300', vnp_ResponseCode: '00',
        vnp_OrderInfo: 'Nap tien vi ' + orderId, vnp_SecureHash: 'fixture',
      })).rejects.toThrow('different payment flow');
      expect(claimLegacyOrders).toHaveBeenCalledWith([orderId]);
      expect(global.fetch).toHaveBeenCalledTimes(1);
      expect(mockTopupUseCase.execute).not.toHaveBeenCalled();
      expect(mockIdempotencyRepo.save).not.toHaveBeenCalled();
    });

    it('ERR-01: Failed MoMo webhook releases reserved vouchers back to customer wallet', async () => {
      vi.spyOn(gatewayService, 'verifyMoMoSignature').mockReturnValue(true);
      global.fetch = vi.fn(async (input: string | URL | Request) => {
        if (String(input).includes('/internal/orders/')) {
          return {
            ok: true,
            json: async () => ({
              customer_id: customerId,
              restaurant_id: restaurantId,
              applied_vouchers: [{ voucher_id: 'v-1' }],
            }),
          } as Response;
        }
        return { ok: true, json: async () => ({ success: true }) } as Response;
      });

      await webhookUseCase.handleMoMoWebhook({
        partnerCode: 'MOMO_PARTNER',
        orderId,
        requestId: 'REQ_FAIL',
        amount: 95000,
        orderInfo: `Thanh toán đơn hàng ${orderId}`,
        orderType: 'momo_wallet',
        transId: 999889,
        resultCode: 1006,
        message: 'User cancelled',
        payType: 'qr',
        responseTime: Date.now(),
        extraData: '',
        signature: 'valid',
      });

      expect(global.fetch).toHaveBeenCalledWith(
        'http://order-service:4004/vouchers/internal/release',
        expect.objectContaining({ method: 'POST' }),
      );
    });
  });
});
