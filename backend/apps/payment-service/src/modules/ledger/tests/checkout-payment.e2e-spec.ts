/**
 * @file checkout-payment.e2e-spec.ts
 * @description Runs checkout collection and signed notification races against PostgreSQL.
 * @trace docs/business/payment/README.md
 * @trace docs/engineering/services/payment-service.md
 */
import { createHmac, randomUUID } from 'node:crypto';
import { ConfigService } from '@nestjs/config';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { DataSource } from 'typeorm';
import type { CheckoutPaymentCommand } from '@/common/checkout/checkout-contract.js';
import { checkoutTestDatabase } from '@/common/checkout/tests/checkout-test-database.js';
import { LedgerEntry } from '@/modules/ledger/entities/ledger-entry.entity.js';
import { LedgerTransaction } from '@/modules/ledger/entities/ledger-transaction.entity.js';
import { PaymentIntent } from '@/modules/ledger/entities/payment-intent.entity.js';
import { WalletAccount } from '@/modules/ledger/entities/wallet-account.entity.js';
import { WalletBalance } from '@/modules/ledger/entities/wallet-balance.entity.js';
import { OnlinePaymentGateway } from '@/modules/ledger/dto/create-gateway-payment-url.dto.js';
import { PaymentMethodType, type ProcessPaymentDto } from '@/modules/ledger/dto/process-payment.dto.js';
import { PaymentController } from '@/modules/ledger/payment.controller.js';
import { LedgerReadRepository } from '@/modules/ledger/repositories/ledger.read.repository.js';
import { WalletReadRepository } from '@/modules/ledger/repositories/wallet.read.repository.js';
import { WalletWriteRepository } from '@/modules/ledger/repositories/wallet.write.repository.js';
import { CreateGatewayPaymentUrlUseCase } from '@/modules/ledger/usecases/create-gateway-payment-url.usecase.js';
import { ProcessPaymentUseCase } from '@/modules/ledger/usecases/process-payment.usecase.js';
import { CheckoutPaymentRepository } from '@/modules/ledger/repositories/checkout-payment.repository.js';
import { LedgerWriteRepository } from '@/modules/ledger/repositories/ledger.write.repository.js';
import { PaymentGatewayService } from '@/modules/ledger/services/payment-gateway.service.js';
import { CheckoutPaymentUseCase } from '@/modules/ledger/usecases/checkout-payment.usecase.js';

const FIXTURE_SECRET = 'checkout-payment-fixture';
const FIXTURE_MERCHANT = 'FIXTURE1';
const MOMO_ACCESS_KEY = 'checkout-momo-fixture-access';
const MOMO_SECRET = 'checkout-momo-fixture-secret';

function command(payment_method: CheckoutPaymentCommand['payment_method']): CheckoutPaymentCommand {
  return {
    action: 'START', payment_method, amount: 10000,
    order_id: randomUUID(), customer_id: randomUUID(), restaurant_id: randomUUID(), request_id: randomUUID(),
    expires_at: new Date(Date.now() + 120000).toISOString(),
  };
}

function vnPayPayload(ref: string | undefined, charge: string, response = '00', status = '00', amount = '1000000') {
  if (!ref) throw new Error('Expected checkout gateway reference');
  const fields: Record<string, string> = {
    vnp_TxnRef: ref, vnp_Amount: amount, vnp_TransactionNo: charge,
    vnp_OrderInfo: 'Checkout' + ref, vnp_TmnCode: FIXTURE_MERCHANT,
    vnp_ResponseCode: response, vnp_TransactionStatus: status,
    vnp_PayDate: new Date(Date.now() + 7 * 60 * 60 * 1000).toISOString().slice(0, 19).replace(/\D/g, ''),
  };
  const data = Object.keys(fields).sort().map((key) => key + '=' + encodeURIComponent(fields[key])).join('&');
  return { ...fields, vnp_SecureHash: createHmac('sha512', FIXTURE_SECRET).update(data).digest('hex') };
}

function momoNotice(ref: string | undefined, charge: number, resultCode = 0) {
  if (!ref) throw new Error('Expected reference');
  const responseTime = Date.now();
  const orderInfo = 'Checkout' + ref;
  const message = 'fixture';
  const raw = 'accessKey=' + MOMO_ACCESS_KEY + '&amount=10000&extraData=&message=' + message +
    '&orderId=' + ref + '&orderInfo=' + orderInfo + '&orderType=momo_wallet&partnerCode=MOMOFIXTURE&payType=' +
    '&requestId=' + ref + '&responseTime=' + responseTime + '&resultCode=' + resultCode + '&transId=' + charge;
  return {
    partnerCode: 'MOMOFIXTURE', orderId: ref, requestId: ref, amount: 10000, orderInfo,
    orderType: 'momo_wallet', transId: charge, resultCode, message, responseTime,
    signature: createHmac('sha256', MOMO_SECRET).update(raw).digest('hex'),
  };
}

describe('PostgreSQL checkout payment', () => {
  const database = checkoutTestDatabase('payment');
  let db: DataSource;
  let payment: CheckoutPaymentUseCase;
  let legacyPayment: ProcessPaymentUseCase;
  let legacyGateway: CreateGatewayPaymentUrlUseCase;
  let legacyRead: PaymentController;

  function gatewayService() {
    return new PaymentGatewayService(new ConfigService({
      VNPAY_TMN_CODE: FIXTURE_MERCHANT, VNPAY_HASH_SECRET: FIXTURE_SECRET,
      VNPAY_URL: 'https://vnpay.example/pay', CHECKOUT_PAYMENT_RETURN_URL: 'https://checkout.example/return',
      MOMO_PARTNER_CODE: 'MOMOFIXTURE', MOMO_ACCESS_KEY, MOMO_SECRET_KEY: MOMO_SECRET,
      MOMO_ENDPOINT: 'https://momo.example/v2/gateway/api/create', CHECKOUT_MOMO_IPN_URL: 'https://checkout.example/momo-ipn',
    }));

  }

  function useCase() {
    return new CheckoutPaymentUseCase(new CheckoutPaymentRepository(db, new LedgerWriteRepository(db)), gatewayService());
  }

  beforeAll(async () => {
    const options = database().options;
    if (options.type !== 'postgres') throw new Error('PostgreSQL required');
    db = await new DataSource({
      ...options,
      entities: [LedgerEntry, LedgerTransaction, PaymentIntent, WalletAccount, WalletBalance],
    }).initialize();
    payment = useCase();
    const ledger = new LedgerWriteRepository(db);
    const claims = new CheckoutPaymentRepository(db, ledger);
    const intents = db.getRepository(PaymentIntent);
    legacyPayment = new ProcessPaymentUseCase(
      new WalletReadRepository(db.getRepository(WalletAccount), db.getRepository(WalletBalance)),
      new WalletWriteRepository(db), ledger, intents, claims,
    );
    legacyGateway = new CreateGatewayPaymentUrlUseCase(claims, gatewayService());
    legacyRead = new PaymentController(legacyPayment, new LedgerReadRepository(db.getRepository(LedgerTransaction), db.getRepository(LedgerEntry)), intents);
  });

  afterAll(async () => {
    if (db?.isInitialized) await db.destroy();
  });

  async function wallet(customerId: string, funds: number) {
    const accountId = randomUUID();
    await db.query(
      "INSERT INTO schema_payment.m_wallet_account (id, owner_id, owner_type, account_category, account_code) VALUES ($1, $2, 'CUSTOMER', 'LIABILITY', $3)",
      [accountId, customerId, 'checkout-test-' + accountId],
    );
    await db.query('INSERT INTO schema_payment.m_wallet_balance (wallet_account_id, available_balance) VALUES ($1, $2)',
      [accountId, funds]);
    return accountId;
  }

  async function accountBalance(accountId: string) {
    const [row] = await db.query<Array<{ available_balance: string }>>(
      'SELECT available_balance FROM schema_payment.m_wallet_balance WHERE wallet_account_id = $1', [accountId],
    );
    return row.available_balance;
  }

  function entries(orderId: string) {
    return db.query(
      'SELECT a.owner_type, e.entry_type, e.amount, t.reference_type FROM schema_payment.t_ledger_entry e ' +
      'JOIN schema_payment.t_ledger_transaction t ON t.id = e.ledger_transaction_id ' +
      'JOIN schema_payment.m_wallet_account a ON a.id = e.wallet_account_id WHERE t.reference_id = $1 ORDER BY e.sequence_num',
      [orderId],
    );
  }

  function legacyRequest(
    request: CheckoutPaymentCommand,
    paymentMethod = PaymentMethodType.COD,
  ): ProcessPaymentDto {
    return {
      orderId: request.order_id, customerId: request.customer_id, restaurantId: request.restaurant_id,
      amount: String(request.amount), paymentMethod, idempotencyKey: 'legacy-' + randomUUID(),
    };
  }

  describe('Happy Path', () => {
    it('records COD as uncollected and creates no ledger entry', async () => {
      const request = command('COD');
      const receipt = await payment.execute(request);
      expect(receipt).toMatchObject({ status: 'PENDING_COD', request_id: request.request_id });
      expect(receipt.paid_at).toBeUndefined();
      expect(await payment.execute({ ...request, action: 'CANCEL' })).toEqual(receipt);
      expect(await entries(request.order_id)).toEqual([]);
    });

    it('atomically posts one balanced wallet collection through concurrent replays and a restart', async () => {
      const request = command('WALLET');
      const account = await wallet(request.customer_id, 15000);
      const receipts = await Promise.all(Array.from({ length: 10 }, () => payment.execute(request)));
      expect(receipts.every((receipt) => receipt.status === 'PAID')).toBe(true);
      expect(new Set(receipts.map((receipt) => receipt.paid_at)).size).toBe(1);
      expect(await useCase().execute(request)).toEqual(receipts[0]);
      expect(await accountBalance(account)).toBe('5000');
      expect(await entries(request.order_id)).toEqual([
        { owner_type: 'CUSTOMER', entry_type: 'DEBIT', amount: '10000', reference_type: 'CHECKOUT_COLLECTION' },
        { owner_type: 'PLATFORM', entry_type: 'CREDIT', amount: '10000', reference_type: 'CHECKOUT_COLLECTION' },
      ]);
    });

    it('maps one MoMo URL to the order across concurrent replays and applies the signed MoMo receipt', async () => {
      const request = command('MOMO');
      const provider = vi.spyOn(globalThis, 'fetch').mockImplementation(async (_input, init) => {
        if (typeof init?.body !== 'string') throw new Error('Missing MoMo create body');
        const { requestId, orderId, partnerCode, amount } = JSON.parse(init.body) as Record<string, unknown>;
        return Response.json({
          requestId, orderId, partnerCode, amount, resultCode: 0, payUrl: 'https://momo.example/pay',
        });
      });
      try {
        const receipts = await Promise.all(Array.from({ length: 6 }, () => payment.execute(request)));
        expect(provider).toHaveBeenCalledOnce();
        expect(receipts.every((receipt) => receipt.payment_url === 'https://momo.example/pay')).toBe(true);
        const notice = momoNotice(receipts[0].transaction_ref, 8579729);
        const paid = await payment.handleMoMoNotification(notice);
        expect(paid).toMatchObject({ status: 'PAID', order_id: request.order_id });
        expect(await useCase().handleMoMoNotification(notice)).toEqual(paid);
      } finally {
        provider.mockRestore();
      }
    });

    it('reuses one online URL and applies a signed gateway charge exactly once', async () => {
      const request = command('VNPAY');
      const receipts = await Promise.all(Array.from({ length: 8 }, () => payment.execute(request)));
      const [first] = receipts;
      expect(first).toMatchObject({ status: 'PENDING', payment_url: expect.stringContaining('https://vnpay.example/pay') });
      expect(receipts.every((receipt) => receipt.payment_url === first.payment_url)).toBe(true);
      const payload = vnPayPayload(first.transaction_ref, '1234567');
      const paid = await Promise.all(Array.from({ length: 8 }, () => useCase().handleVnPayNotification(payload)));
      expect(paid.every((receipt) => receipt.status === 'PAID' && receipt.paid_at === paid[0].paid_at)).toBe(true);
      expect(await payment.execute({ ...request, action: 'STATUS' })).toEqual(paid[0]);
      expect(await entries(request.order_id)).toEqual([]);
    });
  });

  describe('Edge Cases', () => {
    it('prevents overspending shared wallet funds and allows a fresh explicit retry after top-up', async () => {
      const first = command('WALLET');
      const second = { ...command('WALLET'), customer_id: first.customer_id };
      const account = await wallet(first.customer_id, 15000);
      const results = await Promise.all([payment.execute(first), payment.execute(second)]);
      expect(results.map(({ status }) => status).sort()).toEqual(['FAILED', 'PAID']);
      const failed = results[0].status === 'FAILED' ? first : second;
      expect(await accountBalance(account)).toBe('5000');
      await db.query('UPDATE schema_payment.m_wallet_balance SET available_balance=15000 WHERE wallet_account_id=$1', [account]);
      expect(await payment.execute(failed)).toMatchObject({ status: 'FAILED' });
      const retry = { ...failed, action: 'RETRY' as const, request_id: randomUUID() };
      expect(await payment.execute(retry)).toMatchObject({ status: 'PAID', request_id: retry.request_id });
      expect(await payment.execute(retry)).toMatchObject({ status: 'PAID', request_id: retry.request_id });
      expect(await accountBalance(account)).toBe('5000');
    });

    it('preserves pending and retries online only after signed final failure', async () => {
      const request = command('VNPAY');
      const active = await payment.execute(request);
      const retry = { ...request, action: 'RETRY' as const, request_id: randomUUID() };
      const unknown = vnPayPayload(active.transaction_ref, '0', '99', '01');
      expect(await payment.handleVnPayNotification(unknown)).toEqual(active);
      expect(await payment.execute(retry)).toEqual(active);
      expect(await payment.execute({ ...request, action: 'CANCEL' })).toEqual(active);
      expect(await payment.handleVnPayNotification(vnPayPayload(active.transaction_ref, '0', '24', '02')))
        .toMatchObject({ status: 'FAILED' });
      const next = await payment.execute(retry);
      expect(next.status).toBe('PENDING');
      expect(next.transaction_ref).not.toBe(active.transaction_ref);
      expect(await payment.execute(retry)).toEqual(next);
      expect(await payment.execute({ ...request, action: 'CANCEL' })).toEqual(next);
    });

    it('keeps an ambiguous MoMo creation in review after both failure and signed charge evidence', async () => {
      const request = command('MOMO');
      const provider = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('provider response lost'));
      try {
        const review = await payment.execute(request);
        expect(review).toMatchObject({ status: 'REVIEW', transaction_ref: expect.any(String) });
        expect(await payment.handleMoMoNotification(momoNotice(review.transaction_ref, 0, 1006))).toEqual(review);
        const signedCharge = momoNotice(review.transaction_ref, 3995432);
        const observed = await payment.handleMoMoNotification(signedCharge);
        expect(observed).toMatchObject({ status: 'REVIEW', paid_at: expect.any(String) });
        expect(await useCase().handleMoMoNotification(signedCharge)).toEqual(observed);
        expect(await payment.execute({ ...request, action: 'STATUS' })).toEqual(observed);
        expect(await db.getRepository(PaymentIntent).findOneBy({ checkout_request_id: request.request_id }))
          .toMatchObject({ status: 'REVIEW', gateway_transaction_id: '3995432' });
        expect(await payment.execute({ ...request, action: 'RETRY', request_id: randomUUID() })).toEqual(observed);
        expect(provider).toHaveBeenCalledOnce();
      } finally {
        provider.mockRestore();
      }
    });

    it('serializes the first public and internal claims for the same order', async () => {
      const request = command('COD');
      const publicRequest = legacyRequest(request);
      publicRequest.orderId = publicRequest.orderId.toUpperCase();
      const results = await Promise.allSettled([payment.execute(request), legacyPayment.execute(publicRequest)]);
      expect(results.map((outcome) => outcome.status).sort()).toEqual(['fulfilled', 'rejected']);
      const rejected = results.find((outcome) => outcome.status === 'rejected');
      expect(rejected?.reason).toMatchObject({ message: 'Order is owned by a different payment flow' });
      const intents = await db.getRepository(PaymentIntent).findBy({ order_id: request.order_id });
      expect(intents).toHaveLength(1);
    });

    it('preserves ordinary top-ups and blocks an internal attempt after a legacy order gateway link', async () => {
      const request = command('VNPAY');
      const walletAccountId = randomUUID();
      await expect(legacyGateway.execute({
        amount: request.amount, paymentMethod: OnlinePaymentGateway.VNPAY, walletAccountId, orderId: request.order_id,
      })).resolves.toMatchObject({ amount: request.amount });
      expect(await payment.execute(request)).toMatchObject({ status: 'PENDING' });

      const legacyOrder = command('VNPAY');
      await legacyGateway.execute({
        amount: legacyOrder.amount, paymentMethod: OnlinePaymentGateway.VNPAY, orderInfo: 'PAY ' + legacyOrder.order_id,
      });
      await expect(payment.execute(legacyOrder)).rejects.toThrow('different payment flow');
    });

    it('holds an overdue checkout for review before and after a late verified payment', async () => {
      const request = command('VNPAY');
      const active = await payment.execute(request);
      const [clockFixture] = await db.query<Array<{ expires_at: Date }>>(
        "WITH expired AS (UPDATE schema_payment.t_payment_intent SET expires_at = clock_timestamp() - interval '1 second' " +
        'WHERE checkout_request_id = $1 RETURNING expires_at) SELECT expires_at FROM expired',
        [request.request_id],
      );
      const expired = { ...request, expires_at: clockFixture.expires_at.toISOString() };
      const status = await payment.execute({ ...expired, action: 'STATUS' });
      expect(status.status).toBe('REVIEW');
      expect(status.payment_url).toBeUndefined();
      expect(await db.getRepository(PaymentIntent).findOneBy({ checkout_request_id: request.request_id }))
        .toMatchObject({ status: 'REVIEW', error_code: 'GATEWAY_PAYMENT_DEADLINE_EXPIRED' });
      const failed = vnPayPayload(active.transaction_ref, '0', '24', '02');
      expect(await useCase().handleVnPayNotification(failed)).toEqual(status);
      expect(await payment.execute({ ...expired, action: 'CANCEL' })).toEqual(status);
      const notice = vnPayPayload(active.transaction_ref, '458786');
      const late = await payment.handleVnPayNotification(notice);
      expect(late).toMatchObject({ status: 'REVIEW', paid_at: expect.any(String) });
      expect(await useCase().handleVnPayNotification(notice)).toEqual(late);
    });

    it('accepts cancellation after a definitive failure and flags a conflicting later charge for review', async () => {
      const request = command('VNPAY');
      const active = await payment.execute(request);
      const failed = vnPayPayload(active.transaction_ref, '0', '24', '02');
      await payment.handleVnPayNotification(failed);
      const cancelled = await payment.execute({ ...request, action: 'CANCEL' });
      expect(cancelled.status).toBe('CANCELLED');
      expect(await payment.execute({ ...request, action: 'CANCEL' })).toEqual(cancelled);
      const notice = vnPayPayload(active.transaction_ref, '34567890');
      const review = await payment.handleVnPayNotification(notice);
      expect(review).toMatchObject({ status: 'REVIEW', paid_at: expect.any(String) });
      expect(review.payment_url).toBeUndefined();
      expect(await useCase().handleVnPayNotification(notice)).toEqual(review);
      expect(await payment.execute({ ...request, action: 'STATUS' })).toEqual(review);
    });
  });

  describe('Error & Rejection Flows', () => {
    it('isolates internal intents from public reads, wallet settlement and order gateway link generation', async () => {
      const request = command('VNPAY');
      const active = await payment.execute(request);
      expect(active.payment_url).toBeDefined();
      expect(await legacyRead.getPaymentByOrderId(request.order_id)).toBeNull();
      const publicRequest = legacyRequest(request, PaymentMethodType.WALLET);
      await expect(legacyPayment.execute({ ...publicRequest, idempotencyKey: 'CHECKOUT-' + request.request_id }))
        .rejects.toThrow('reserved for checkout payment');
      await expect(legacyPayment.execute(publicRequest)).rejects.toThrow('different payment flow');
      await expect(legacyGateway.execute({
        amount: request.amount, paymentMethod: OnlinePaymentGateway.VNPAY, orderId: request.order_id,
      })).rejects.toThrow('different payment flow');
      expect(await entries(request.order_id)).toEqual([]);
    });

    it('recognizes a legacy intent that predates flow claims and preserves legacy reads and replays', async () => {
      const request = command('COD');
      const old = legacyRequest(request);
      await db.query(
        "INSERT INTO schema_payment.t_payment_intent (order_id, customer_id, amount, payment_method, status, idempotency_key, expires_at) " +
        "VALUES ($1, $2, $3, 'COD', 'PENDING_COD', $4, $5)",
        [old.orderId, old.customerId, old.amount, old.idempotencyKey, request.expires_at],
      );
      await expect(payment.execute(request)).rejects.toThrow('different payment flow');
      await expect(legacyRead.getPaymentByOrderId(old.orderId)).resolves.toMatchObject({
        paymentIntent: { idempotency_key: old.idempotencyKey },
      });
      await expect(legacyPayment.execute(old)).resolves.toMatchObject({ alreadyProcessed: true });
    });

    it('keeps distinct charges for one attempt and replays each without creating evidence twice', async () => {
      const request = command('VNPAY');
      const first = await payment.execute(request);
      await payment.handleVnPayNotification(vnPayPayload(first.transaction_ref, '60001'));
      await expect(payment.handleVnPayNotification(vnPayPayload(first.transaction_ref, '60002')))
        .resolves.toMatchObject({ status: 'REVIEW' });
      await payment.handleVnPayNotification(vnPayPayload(first.transaction_ref, '60002'));
      const charges = await db.query(`SELECT c.transaction_id,c.amount FROM schema_payment.t_checkout_charge c
        JOIN schema_payment.t_payment_intent p ON p.id=c.intent_id WHERE p.order_id=$1 ORDER BY c.transaction_id`,
      [request.order_id]);
      expect(charges).toEqual([
        { transaction_id: '60001', amount: '10000' }, { transaction_id: '60002', amount: '10000' },
      ]);
    });

    it('rejects wrong gateway, cross-order charge reuse, method changes, deadline changes and other customers', async () => {
      const request = command('VNPAY');
      const first = await payment.execute(request);
      const second = await payment.execute(command('VNPAY'));
      await expect(payment.execute({ ...request, customer_id: randomUUID() })).rejects.toThrow('not found');
      await expect(payment.execute({ ...request, payment_method: 'WALLET' })).rejects.toThrow('terms do not match');
      await expect(payment.execute({ ...request, expires_at: new Date(Date.now() + 500000).toISOString() }))
        .rejects.toThrow('terms do not match');
      await expect(payment.handleVnPayNotification(vnPayPayload(first.transaction_ref, '56780', '00', '00', '2000000')))
        .resolves.toMatchObject({ status: 'REVIEW' });
      await expect(payment.handleMoMoNotification(momoNotice(first.transaction_ref, 56789)))
        .rejects.toThrow('does not match');
      await expect(payment.handleVnPayNotification(vnPayPayload(first.transaction_ref, '56789')))
        .resolves.toMatchObject({ status: 'REVIEW' });
      await expect(payment.handleVnPayNotification(vnPayPayload(second.transaction_ref, '56789')))
        .rejects.toThrow('different checkout');
    });
  });
});
