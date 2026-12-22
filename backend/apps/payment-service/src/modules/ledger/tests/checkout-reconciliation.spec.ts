/**
 * @file checkout-reconciliation.spec.ts
 * @description Provider query verification and unknown payment evidence.
 * @trace docs/business/payment/README.md
 * @trace docs/engineering/services/payment-service.md
 */
import { createHmac } from 'node:crypto';
import { ConfigService } from '@nestjs/config';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PaymentIntent } from '@/modules/ledger/entities/payment-intent.entity.js';
import { CheckoutProviderQueryService } from '@/modules/ledger/services/checkout-provider-query.service.js';

const config = {
  VNPAY_TMN_CODE: 'fixture', VNPAY_HASH_SECRET: 'secret',
  CHECKOUT_VNPAY_QUERY_URL: 'https://sandbox.vnpayment.vn/merchant_webapi/api/transaction',
  CHECKOUT_QUERY_IP: '127.0.0.1', MOMO_PARTNER_CODE: 'fixture',
  MOMO_ACCESS_KEY: 'access', MOMO_SECRET_KEY: 'secret',
  CHECKOUT_MOMO_QUERY_URL: 'https://test-payment.momo.vn/v2/gateway/api/query',
};
function intent(method = 'VNPAY') {
  return Object.assign(new PaymentIntent(), {
    id: 'fixture', payment_method: method, gateway_reference: 'CKO123', created_at: new Date('2019-12-31T00:00:00Z'),
  });
}
function response(overrides: Record<string, string> = {}) {
  const body = {
    vnp_ResponseId: '1', vnp_Command: 'querydr', vnp_ResponseCode: '00', vnp_Message: 'Success',
    vnp_TmnCode: 'fixture', vnp_TxnRef: 'CKO123', vnp_Amount: '5500000', vnp_BankCode: 'NCB',
    vnp_PayDate: '20200101120000', vnp_TransactionNo: '12345', vnp_TransactionType: '01',
    vnp_TransactionStatus: '00', vnp_OrderInfo: 'Checkout', vnp_PromotionCode: '', vnp_PromotionAmount: '',
    ...overrides,
  };
  return { ...body, vnp_SecureHash: createHmac('sha512', 'secret').update(Object.values(body).join('|')).digest('hex') };
}

describe('Checkout provider queries', () => {
  afterEach(() => vi.unstubAllGlobals());
  it('accepts a verified VNPay charge with the provider payment time', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => Response.json(response())));
    const service = new CheckoutProviderQueryService(new ConfigService(config));
    expect(await service.query(intent())).toMatchObject({ charges: [{
      transaction_id: '12345', amount: 55000, paid_at: '2020-01-01T05:00:00.000Z',
    }] });
  });
  it('accepts a final verified failure but keeps not-found unknown', async () => {
    const fetch = vi.fn()
      .mockResolvedValueOnce(Response.json(response({ vnp_TransactionStatus: '02' })))
      .mockResolvedValueOnce(Response.json(response({ vnp_ResponseCode: '91' })));
    vi.stubGlobal('fetch', fetch);
    const service = new CheckoutProviderQueryService(new ConfigService(config));
    expect((await service.query(intent())).status).toBe('UNPAID');
    expect((await service.query(intent())).status).toBe('UNKNOWN');
  });
  it('rejects invalid signatures, mismatched references, and missing configuration', async () => {
    const fetch = vi.fn()
      .mockResolvedValueOnce(Response.json({ ...response(), vnp_SecureHash: 'bad' }))
      .mockResolvedValueOnce(Response.json(response({ vnp_TxnRef: 'other' })));
    vi.stubGlobal('fetch', fetch);
    const service = new CheckoutProviderQueryService(new ConfigService(config));
    expect((await service.query(intent())).status).toBe('UNKNOWN');
    expect((await service.query(intent())).status).toBe('UNKNOWN');
    expect((await new CheckoutProviderQueryService(new ConfigService()).query(intent())).status).toBe('UNKNOWN');
    expect(fetch).toHaveBeenCalledTimes(2);
  });
  it('does not treat MoMo response time as the time the customer paid', async () => {
    vi.stubGlobal('fetch', vi.fn(async (_url, options: RequestInit) => {
      const body = JSON.parse(String(options.body)) as Record<string, string>;
      return Response.json({ ...body, resultCode: 0, responseTime: Date.now(), transId: 123, amount: 55000 });
    }));
    const service = new CheckoutProviderQueryService(new ConfigService(config));
    expect(await service.query(intent('MOMO'))).toEqual({ status: 'UNKNOWN', charges: [] });
  });
});
