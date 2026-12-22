/**
 * @file checkout-remote.spec.ts
 * @description Kiểm tra xác thực nội bộ và đối chiếu biên nhận thanh toán, điểm của lần đặt.
 * @trace docs/business/ordering/checkout.md # Khi khách bấm lại hoặc đổi thiết bị
 * @trace docs/engineering/services/order-service.md # Xác nhận và tra cứu lần đặt
 * @trace docs/engineering/testing/README.md # Kiểm tra backend
 */
import { Logger, ServiceUnavailableException, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ExecutionContextHost } from '@nestjs/core/helpers/execution-context-host.js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  CheckoutPaymentCommand, CheckoutPaymentReceipt, CheckoutPointsCommand, CheckoutPointsReceipt,
} from '@/common/checkout/checkout-contract.js';
import { CheckoutInternalGuard } from '@/common/checkout/checkout-internal.guard.js';
import { CheckoutRemoteService } from '@/modules/orders/services/checkout-remote.service.js';

const CHECKOUT_TOKEN = 'test-checkout-secret';
const USER_URL = 'https://user.example.test';
const PAYMENT_URL = 'https://payment.example.test';
const ORDER_ID = '00000000-0000-4000-8000-000000000001';
const CUSTOMER_ID = '00000000-0000-4000-8000-000000000002';
const REQUEST_ID = '00000000-0000-4000-8000-000000000003';
const PREVIOUS_REQUEST_ID = '00000000-0000-4000-8000-000000000004';
const OTHER_ID = '00000000-0000-4000-8000-000000000005';

const PAYMENT_COMMAND: CheckoutPaymentCommand = {
  action: 'START',
  order_id: ORDER_ID,
  customer_id: CUSTOMER_ID,
  restaurant_id: '00000000-0000-4000-8000-000000000006',
  payment_method: 'VNPAY',
  amount: 45000,
  expires_at: '2035-01-01T12:15:00.000Z',
  request_id: REQUEST_ID,
};
const PAYMENT_RECEIPT: CheckoutPaymentReceipt = {
  status: 'PENDING',
  order_id: ORDER_ID,
  customer_id: CUSTOMER_ID,
  payment_method: 'VNPAY',
  amount: 45000,
  request_id: REQUEST_ID,
  payment_url: 'https://provider.example.test/checkout',
  transaction_ref: '0123456789abcdef0123456789abcdef',
};
const POINTS_COMMAND: CheckoutPointsCommand = {
  action: 'HOLD', order_id: ORDER_ID, customer_id: CUSTOMER_ID, points: 1000,
};
const POINTS_RECEIPT: CheckoutPointsReceipt = {
  status: 'HELD', order_id: ORDER_ID, customer_id: CUSTOMER_ID, points: 1000,
};

function checkoutConfig(token: string | undefined) {
  return new ConfigService({
    services: { userUrl: USER_URL, paymentUrl: PAYMENT_URL },
    CHECKOUT_INTERNAL_TOKEN: token,
  });
}

describe('CheckoutRemoteService', () => {
  const fetchMock = vi.fn<typeof fetch>();
  let remote: CheckoutRemoteService;

  beforeEach(() => {
    fetchMock.mockReset();
    vi.stubGlobal('fetch', fetchMock);
    vi.stubEnv('CHECKOUT_INTERNAL_TOKEN', undefined);
    vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    remote = new CheckoutRemoteService(checkoutConfig(CHECKOUT_TOKEN));
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  function expectCommand(url: string, command: CheckoutPaymentCommand | CheckoutPointsCommand) {
    expect(fetchMock).toHaveBeenCalledOnce();
    const [target, options] = fetchMock.mock.calls[0];
    expect(String(target)).toBe(url);
    expect(options?.method).toBe('POST');
    expect(options?.body).toBe(JSON.stringify(command));
    const headers = new Headers(options?.headers);
    expect(headers.get('content-type')).toBe('application/json');
    expect(headers.get('x-checkout-token')).toBe(CHECKOUT_TOKEN);
  }

  describe('Happy Path', () => {
    it('posts the exact payment terms to Payment and returns its receipt', async () => {
      fetchMock.mockResolvedValueOnce(Response.json(PAYMENT_RECEIPT));

      await expect(remote.payment(PAYMENT_COMMAND)).resolves.toEqual(PAYMENT_RECEIPT);

      expectCommand(`${PAYMENT_URL}/internal/checkout/payment`, PAYMENT_COMMAND);
    });

    it('posts the exact hold command to User and returns its receipt', async () => {
      fetchMock.mockResolvedValueOnce(Response.json(POINTS_RECEIPT));

      await expect(remote.points(POINTS_COMMAND)).resolves.toEqual(POINTS_RECEIPT);

      expectCommand(`${USER_URL}/internal/checkout/points`, POINTS_COMMAND);
    });
  });

  describe('Edge Cases', () => {
    it('accepts a zero-charge wallet receipt with a payment timestamp', async () => {
      const command = { ...PAYMENT_COMMAND, payment_method: 'WALLET', amount: 0 } as const;
      const receipt: CheckoutPaymentReceipt = {
        status: 'PAID', order_id: ORDER_ID, customer_id: CUSTOMER_ID, payment_method: 'WALLET',
        request_id: REQUEST_ID, amount: 0, paid_at: '2035-01-01T12:00:00.000Z',
      };
      fetchMock.mockResolvedValueOnce(Response.json(receipt));

      await expect(remote.payment(command)).resolves.toEqual(receipt);
    });

    it.each(['STATUS', 'RETRY'] as const)('accepts REVIEW for an earlier request during %s', async (action) => {
      const receipt: CheckoutPaymentReceipt = {
        ...PAYMENT_RECEIPT, status: 'REVIEW', request_id: PREVIOUS_REQUEST_ID, payment_url: undefined,
      };
      fetchMock.mockResolvedValueOnce(Response.json(receipt));

      await expect(remote.payment({ ...PAYMENT_COMMAND, action })).resolves.toEqual(
        expect.objectContaining({ request_id: PREVIOUS_REQUEST_ID, status: 'REVIEW' }),
      );
    });

    it('accepts the earlier FAILED receipt when a retry has expired', async () => {
      const receipt: CheckoutPaymentReceipt = {
        ...PAYMENT_RECEIPT, status: 'FAILED', request_id: PREVIOUS_REQUEST_ID, payment_url: undefined,
      };
      fetchMock.mockResolvedValueOnce(Response.json(receipt));

      await expect(remote.payment({
        ...PAYMENT_COMMAND, action: 'RETRY', expires_at: '2020-01-01T00:00:00.000Z',
      })).resolves.toEqual(expect.objectContaining({ request_id: PREVIOUS_REQUEST_ID, status: 'FAILED' }));
    });

    it('preserves the explicit insufficient-points receipt for reconciliation', async () => {
      const receipt = { ...POINTS_RECEIPT, status: 'INSUFFICIENT' };
      fetchMock.mockResolvedValueOnce(Response.json(receipt));

      await expect(remote.points(POINTS_COMMAND)).resolves.toEqual(receipt);
    });
  });

  describe('Error & Rejection Flows', () => {
    it.each([
      ['order', { order_id: OTHER_ID }],
      ['customer', { customer_id: OTHER_ID }],
      ['amount', { amount: 44999 }],
      ['method', { payment_method: 'MOMO' }],
      ['request', { request_id: PREVIOUS_REQUEST_ID }],
      ['unknown status', { status: 'UNKNOWN' }],
      ['insecure payment URL', { payment_url: 'http://provider.example.test/checkout' }],
      ['invalid payment timestamp', { status: 'PAID', payment_url: undefined, paid_at: 'unknown' }],
    ])('rejects a payment receipt with invalid %s', async (_field, patch) => {
      fetchMock.mockResolvedValueOnce(Response.json({ ...PAYMENT_RECEIPT, ...patch }));

      await expect(remote.payment(PAYMENT_COMMAND)).rejects.toBeInstanceOf(ServiceUnavailableException);
    });

    it.each([
      ['order', { order_id: OTHER_ID }],
      ['customer', { customer_id: OTHER_ID }],
      ['points', { points: 999 }],
      ['status', { status: 'UNKNOWN' }],
    ])('rejects a points receipt with invalid %s', async (_field, patch) => {
      fetchMock.mockResolvedValueOnce(Response.json({ ...POINTS_RECEIPT, ...patch }));

      await expect(remote.points(POINTS_COMMAND)).rejects.toBeInstanceOf(ServiceUnavailableException);
    });

    it('still verifies the charged amount when REVIEW names an earlier request', async () => {
      fetchMock.mockResolvedValueOnce(Response.json({
        ...PAYMENT_RECEIPT, status: 'REVIEW', request_id: PREVIOUS_REQUEST_ID, amount: 44999, payment_url: undefined,
      }));

      await expect(remote.payment({ ...PAYMENT_COMMAND, action: 'STATUS' }))
        .rejects.toBeInstanceOf(ServiceUnavailableException);
    });

    it('rejects a successful HTTP response with malformed JSON', async () => {
      fetchMock.mockResolvedValueOnce(new Response('{"status":'));

      await expect(remote.payment(PAYMENT_COMMAND)).rejects.toBeInstanceOf(ServiceUnavailableException);
    });

    it('rejects a successful HTTP response without a receipt object', async () => {
      fetchMock.mockResolvedValueOnce(Response.json(null));

      await expect(remote.points(POINTS_COMMAND)).rejects.toBeInstanceOf(ServiceUnavailableException);
    });

    it.each([401, 409, 503])('returns 503 when User responds with HTTP %s', async (status) => {
      fetchMock.mockResolvedValueOnce(Response.json(POINTS_RECEIPT, { status }));

      await expect(remote.points(POINTS_COMMAND)).rejects.toBeInstanceOf(ServiceUnavailableException);
      expect(fetchMock).toHaveBeenCalledOnce();
    });

    it('returns 503 with the original cause when Payment is unreachable', async () => {
      const cause = new TypeError('connection unavailable');
      fetchMock.mockRejectedValueOnce(cause);

      const result = remote.payment(PAYMENT_COMMAND);

      await expect(result).rejects.toBeInstanceOf(ServiceUnavailableException);
      await expect(result).rejects.toMatchObject({ cause });
      expect(fetchMock).toHaveBeenCalledOnce();
    });

    it('disables following redirects on a token-bearing request', async () => {
      fetchMock.mockResolvedValueOnce(Response.redirect('https://redirect.example.test/checkout', 307));

      await expect(remote.payment(PAYMENT_COMMAND)).rejects.toBeInstanceOf(ServiceUnavailableException);
      expectCommand(`${PAYMENT_URL}/internal/checkout/payment`, PAYMENT_COMMAND);
      expect(['error', 'manual']).toContain(fetchMock.mock.calls[0][1]?.redirect);
    });

    it.each([undefined, ' '])('rejects configuration with token %j before making a request', async (token) => {
      remote = new CheckoutRemoteService(checkoutConfig(token));

      await expect(remote.points(POINTS_COMMAND)).rejects.toBeInstanceOf(ServiceUnavailableException);
      expect(fetchMock).not.toHaveBeenCalled();
    });
  });
});

describe('CheckoutInternalGuard', () => {
  function context(token?: string | string[]) {
    return new ExecutionContextHost([{ headers: { 'x-checkout-token': token } }]);
  }

  afterEach(() => vi.unstubAllEnvs());

  describe('Happy Path', () => {
    it('allows the configured service credential', () => {
      const guard = new CheckoutInternalGuard(checkoutConfig(CHECKOUT_TOKEN));

      expect(guard.canActivate(context(CHECKOUT_TOKEN))).toBe(true);
    });
  });

  describe('Edge Cases', () => {
    it('rejects duplicate credential values even when both match', () => {
      const guard = new CheckoutInternalGuard(checkoutConfig(CHECKOUT_TOKEN));

      expect(() => guard.canActivate(context([CHECKOUT_TOKEN, CHECKOUT_TOKEN])))
        .toThrow(UnauthorizedException);
    });
  });

  describe('Error & Rejection Flows', () => {
    it.each([undefined, 'wrong', 'test-checkout-false'])('rejects a request with token %j', (token) => {
      const guard = new CheckoutInternalGuard(checkoutConfig(CHECKOUT_TOKEN));

      expect(() => guard.canActivate(context(token))).toThrow(UnauthorizedException);
    });

    it.each([undefined, ' '])('rejects a request when the configured credential is %j', (token) => {
      vi.stubEnv('CHECKOUT_INTERNAL_TOKEN', undefined);
      const guard = new CheckoutInternalGuard(checkoutConfig(token));

      expect(() => guard.canActivate(context(CHECKOUT_TOKEN))).toThrow(UnauthorizedException);
      expect(() => guard.canActivate(context(token))).toThrow(UnauthorizedException);
    });
  });
});
