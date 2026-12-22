/**
 * @file checkout-payment.spec.ts
 * @description Validates the internal checkout command and isolated gateway contracts.
 * @trace docs/business/payment/README.md
 * @trace docs/engineering/services/payment-service.md
 */
import { createHmac, randomUUID } from 'node:crypto';
import { ConfigService } from '@nestjs/config';
import { validate } from 'class-validator';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CheckoutPaymentDto } from '@/modules/ledger/dto/checkout-payment.dto.js';
import { OnlinePaymentGateway } from '@/modules/ledger/dto/create-gateway-payment-url.dto.js';
import type { MoMoWebhookDto } from '@/modules/ledger/dto/momo-webhook.dto.js';
import {
  momoCheckoutNotification, vnpayCheckoutNotification,
} from '@/modules/ledger/services/checkout-gateway-notification.js';
import { PaymentGatewayService } from '@/modules/ledger/services/payment-gateway.service.js';

const FIXTURE_REF = '060f39c69a24425c9ad606a57bc3ec44';
const FIXTURE_CONFIG = {
  VNPAY_TMN_CODE: 'FIXTURE1',
  VNPAY_HASH_SECRET: 'test-vnpay-secret',
  VNPAY_URL: 'https://vnpay.example/pay',
  MOMO_PARTNER_CODE: 'MOMOFIXTURE',
  MOMO_SECRET_KEY: 'test-momo-secret',
  MOMO_ACCESS_KEY: 'test-momo-access',
  MOMO_ENDPOINT: 'https://momo.example/v2/gateway/api/create',
  CHECKOUT_PAYMENT_RETURN_URL: 'https://checkout.example/return',
  CHECKOUT_MOMO_IPN_URL: 'https://checkout.example/momo-ipn',
};

function session(gateway: OnlinePaymentGateway) {
  return {
    gateway, transactionRef: FIXTURE_REF, amount: 10000,
    startedAt: new Date('2026-12-21T13:00:00.000Z'), expiresAt: new Date('2026-12-21T13:15:00.000Z'),
  };
}

function vnpayPayload(response: string, status: string, payDate = '20261221200500') {
  return {
    vnp_TxnRef: FIXTURE_REF, vnp_Amount: '1000000', vnp_TransactionNo: '00142',
    vnp_OrderInfo: 'Checkout' + FIXTURE_REF, vnp_TmnCode: FIXTURE_CONFIG.VNPAY_TMN_CODE,
    vnp_ResponseCode: response, vnp_TransactionStatus: status, vnp_PayDate: payDate,
  };
}

function signVnPay(payload: Record<string, string>) {
  const input = Object.keys(payload).sort().map((key) => key + '=' + encodeURIComponent(payload[key])).join('&');
  return { ...payload, vnp_SecureHash: createHmac('sha512', FIXTURE_CONFIG.VNPAY_HASH_SECRET).update(input).digest('hex') };
}

describe('Internal checkout payment', () => {
  afterEach(() => vi.unstubAllGlobals());

  describe('Happy Path', () => {
    it('creates a VNPay checkout URL with the supplied identifier and immutable GMT+7 deadline', async () => {
      const service = new PaymentGatewayService(new ConfigService(FIXTURE_CONFIG));
      const result = await service.createCheckoutPaymentUrl(session(OnlinePaymentGateway.VNPAY));
      const url = new URL(result.paymentUrl);
      expect(url.origin).toBe('https://vnpay.example');
      expect(url.searchParams.get('vnp_TxnRef')).toBe(FIXTURE_REF);
      expect(url.searchParams.get('vnp_ExpireDate')).toBe('20261221201500');
      expect(url.searchParams.get('vnp_Amount')).toBe('1000000');
      expect(service.verifyCheckoutVnPaySignature(Object.fromEntries(url.searchParams))).toBe(true);
    });

    it('posts a MoMo checkout request and uses the provider payUrl with the same identifiers', async () => {
      const post = vi.fn().mockResolvedValue(Response.json({
        resultCode: 0, requestId: FIXTURE_REF, orderId: FIXTURE_REF,
        partnerCode: FIXTURE_CONFIG.MOMO_PARTNER_CODE, amount: 10000, payUrl: 'https://momo.example/pay',
      }));
      vi.stubGlobal('fetch', post);
      const service = new PaymentGatewayService(new ConfigService(FIXTURE_CONFIG));
      const result = await service.createCheckoutPaymentUrl(session(OnlinePaymentGateway.MOMO));
      expect(result).toMatchObject({ paymentUrl: 'https://momo.example/pay', transactionRef: FIXTURE_REF });
      expect(post).toHaveBeenCalledOnce();
      expect(post).toHaveBeenCalledWith(FIXTURE_CONFIG.MOMO_ENDPOINT, expect.objectContaining({
        method: 'POST', body: expect.stringContaining('"requestId":"' + FIXTURE_REF + '"'),
      }));
    });
  });

  describe('Edge Cases', () => {
    it('uses the signed VNPay date and recognizes only a confirmed gateway failure', () => {
      expect(vnpayCheckoutNotification(vnpayPayload('00', '00'))).toMatchObject({
        outcome: 'PAID', paidAt: new Date('2026-12-21T13:05:00Z'), chargeId: '142',
      });
      expect(vnpayCheckoutNotification(vnpayPayload('24', '02')).outcome).toBe('FAILED');
      expect(vnpayCheckoutNotification(vnpayPayload('00', '01')).outcome).toBe('UNKNOWN');
      expect(vnpayCheckoutNotification(vnpayPayload('07', '02')).outcome).toBe('UNKNOWN');
      expect(vnpayCheckoutNotification(vnpayPayload('00', '00', '20260230120000')).paidAt).toBeNull();
    });

    it.each([[7000, 'UNKNOWN'], [9000, 'UNKNOWN'], [99, 'UNKNOWN'], [1006, 'FAILED'], [0, 'PAID']])(
      'classifies MoMo result code %d as %s',
      (resultCode, outcome) => {
        const payload: MoMoWebhookDto = {
          partnerCode: FIXTURE_CONFIG.MOMO_PARTNER_CODE, orderId: FIXTURE_REF, requestId: FIXTURE_REF,
          amount: 10000, orderInfo: 'Checkout' + FIXTURE_REF, orderType: 'momo_wallet', resultCode,
          transId: 142, responseTime: 1797858300000, message: 'fixture', signature: 'verified upstream',
        };
        expect(momoCheckoutNotification(payload)).toMatchObject({ outcome, chargeId: '142' });
      },
    );
  });

  describe('Error & Rejection Flows', () => {
    it.each(['VNPAY_TMN_CODE', 'VNPAY_HASH_SECRET', 'VNPAY_URL', 'CHECKOUT_PAYMENT_RETURN_URL'])(
      'refuses a VNPay checkout session when %s is blank',
      async (key) => {
        const service = new PaymentGatewayService(new ConfigService({ ...FIXTURE_CONFIG, [key]: '  ' }));
        await expect(service.createCheckoutPaymentUrl(session(OnlinePaymentGateway.VNPAY)))
          .rejects.toThrow('Missing checkout configuration ' + key);
      },
    );

    it.each(['MOMO_PARTNER_CODE', 'MOMO_ACCESS_KEY', 'MOMO_SECRET_KEY', 'MOMO_ENDPOINT', 'CHECKOUT_MOMO_IPN_URL'])(
      'refuses a MoMo checkout session when %s is blank, before calling the provider',
      async (key) => {
        const provider = vi.fn();
        vi.stubGlobal('fetch', provider);
        const service = new PaymentGatewayService(new ConfigService({ ...FIXTURE_CONFIG, [key]: ' ' }));
        await expect(service.createCheckoutPaymentUrl(session(OnlinePaymentGateway.MOMO)))
          .rejects.toThrow('Missing checkout configuration ' + key);
        expect(provider).not.toHaveBeenCalled();
      },
    );

    it.each([
      ['VNPAY_URL', 'http://localhost/vnpay', OnlinePaymentGateway.VNPAY],
      ['CHECKOUT_PAYMENT_RETURN_URL', '/return', OnlinePaymentGateway.VNPAY],
      ['CHECKOUT_MOMO_IPN_URL', 'https://user:password@checkout.example/ipn', OnlinePaymentGateway.MOMO],
      ['MOMO_ENDPOINT', 'invalid URL', OnlinePaymentGateway.MOMO],
    ])('refuses unsafe or malformed URLs in %s', async (key, value, gateway) => {
      const provider = vi.fn();
      vi.stubGlobal('fetch', provider);
      const service = new PaymentGatewayService(new ConfigService({ ...FIXTURE_CONFIG, [key]: value }));
      await expect(service.createCheckoutPaymentUrl(session(gateway))).rejects.toThrow('Checkout configuration ' + key);
      expect(provider).not.toHaveBeenCalled();
    });

    it('rejects changed bytes and a signed notification naming a different merchant', () => {
      const service = new PaymentGatewayService(new ConfigService(FIXTURE_CONFIG));
      const signed = signVnPay(vnpayPayload('00', '00'));
      expect(service.verifyCheckoutVnPaySignature(signed)).toBe(true);
      expect(service.verifyCheckoutVnPaySignature({ ...signed, vnp_Amount: '1' })).toBe(false);
      expect(service.verifyCheckoutVnPaySignature(signVnPay({ ...vnpayPayload('00', '00'), vnp_TmnCode: 'MISMATCH' })))
        .toBe(false);
    });

    it('rejects an unbound MoMo create response as ambiguous', async () => {
      vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({
        resultCode: 0, requestId: 'other', orderId: 'other',
        partnerCode: FIXTURE_CONFIG.MOMO_PARTNER_CODE, amount: 10000, payUrl: 'https://momo.example/pay',
      })));
      const service = new PaymentGatewayService(new ConfigService(FIXTURE_CONFIG));
      await expect(service.createCheckoutPaymentUrl(session(OnlinePaymentGateway.MOMO))).rejects.toThrow(
        'MoMo did not confirm creation',
      );
    });

    it('rejects string amounts and deadlines without an explicit UTC time', async () => {
      const dto = Object.assign(new CheckoutPaymentDto(), {
        action: 'START', order_id: randomUUID(), customer_id: randomUUID(), restaurant_id: randomUUID(),
        payment_method: 'WALLET', amount: '10000', expires_at: '2026-12-21', request_id: randomUUID(),
      });
      expect((await validate(dto)).map(({ property }) => property)).toEqual(['amount', 'expires_at']);
    });
  });
});
