/**
 * @file checkout-points.spec.ts
 * @description Validates and processes the internal checkout points commands.
 * @trace docs/business/promotions/loyalty.md
 * @trace docs/engineering/services/user-service.md # Hợp đồng nội bộ
 */
import { randomUUID } from 'node:crypto';
import type { Server } from 'node:http';
import { ValidationPipe, type INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { CheckoutPointsCommand } from '@/common/checkout/checkout-contract.js';
import { CheckoutInternalGuard } from '@/common/checkout/checkout-internal.guard.js';
import { GlobalExceptionFilter } from '@/common/filters/index.js';
import { CheckoutPointsInternalController } from '@/modules/loyalty/checkout-points.internal.controller.js';
import { CheckoutPointsDto } from '@/modules/loyalty/dtos/checkout-points.dto.js';
import { CheckoutPointsWriteRepository } from '@/modules/loyalty/repositories/checkout-points.write.repository.js';
import type { CheckoutPointsHold } from '@/modules/loyalty/repositories/checkout-points.write.repository.js';
import { CheckoutPointsUseCase } from '@/modules/loyalty/usecases/checkout-points.usecase.js';

const identity = { order_id: randomUUID(), customer_id: randomUUID(), points: 100 };
const held: CheckoutPointsHold = { ...identity, status: 'HELD', wallet_id: randomUUID() };

function setup(hold?: CheckoutPointsHold) {
  const db = new DataSource({ type: 'postgres' });
  const repo = new CheckoutPointsWriteRepository(db);
  vi.spyOn(repo, 'withOrder').mockImplementation((_orderId, run) => run(db.manager));
  vi.spyOn(repo, 'findHold').mockResolvedValue(hold);
  const debit = vi.spyOn(repo, 'debit').mockResolvedValue(held.wallet_id);
  const insertHold = vi.spyOn(repo, 'insertHold').mockResolvedValue(undefined);
  const updateStatus = vi.spyOn(repo, 'updateStatus').mockResolvedValue(undefined);
  const recordRedemption = vi.spyOn(repo, 'recordRedemption').mockResolvedValue(undefined);
  const restore = vi.spyOn(repo, 'restore').mockResolvedValue(undefined);
  const useCase = new CheckoutPointsUseCase(repo);
  return { db, debit, insertHold, updateStatus, recordRedemption, restore, useCase };
}

describe('Checkout points command', () => {
  describe('Happy Path', () => {
    it('debits the minimum and returns a held receipt with the canonical UUIDs', async () => {
      const { db, debit, insertHold, recordRedemption, useCase } = setup();
      await expect(useCase.execute({ ...identity, order_id: identity.order_id.toUpperCase(), action: 'HOLD' }))
        .resolves.toEqual({ ...identity, status: 'HELD' });
      expect(debit).toHaveBeenCalledExactlyOnceWith(db.manager, identity.customer_id, 100);
      expect(insertHold).toHaveBeenCalledExactlyOnceWith(db.manager, held);
      expect(recordRedemption).not.toHaveBeenCalled();
    });

    it('commits existing held points without debiting again', async () => {
      const { db, debit, updateStatus, recordRedemption, useCase } = setup(held);
      await expect(useCase.execute({ ...identity, action: 'COMMIT' })).resolves.toEqual({ ...identity, status: 'COMMITTED' });
      expect(recordRedemption).toHaveBeenCalledExactlyOnceWith(db.manager, held.wallet_id, held);
      expect(updateStatus).toHaveBeenCalledExactlyOnceWith(db.manager, identity.order_id, 'COMMITTED');
      expect(debit).not.toHaveBeenCalled();
    });
  });

  describe('Edge Cases', () => {
    it('releases points only while held', async () => {
      const active = setup(held);
      const command: CheckoutPointsCommand = { ...identity, action: 'RELEASE' };
      await expect(active.useCase.execute(command)).resolves.toEqual({ ...identity, status: 'RELEASED' });
      expect(active.restore).toHaveBeenCalledExactlyOnceWith(active.db.manager, held.wallet_id, 100);
      const released = setup({ ...held, status: 'RELEASED' });
      await expect(released.useCase.execute(command)).resolves.toEqual({ ...identity, status: 'RELEASED' });
      expect(released.restore).not.toHaveBeenCalled();
    });

    it('records insufficient funds and returns that status on retry', async () => {
      const initial = setup();
      initial.debit.mockResolvedValue(null);
      const command: CheckoutPointsCommand = { ...identity, action: 'HOLD' };
      const result = { ...identity, status: 'INSUFFICIENT' as const };
      await expect(initial.useCase.execute(command)).resolves.toEqual(result);
      expect(initial.insertHold).toHaveBeenCalledExactlyOnceWith(initial.db.manager, { ...result, wallet_id: null });
      const retry = setup({ ...result, wallet_id: null });
      await expect(retry.useCase.execute(command)).resolves.toEqual(result);
      expect(retry.debit).not.toHaveBeenCalled();
    });

    it('accepts safe integer amounts at both limits', async () => {
      for (const points of [100, Number.MAX_SAFE_INTEGER]) {
        await expect(validate(plainToInstance(CheckoutPointsDto, { ...identity, action: 'HOLD', points })))
          .resolves.toEqual([]);
      }
    });
  });

  describe('Error & Rejection Flows', () => {
    it('rejects changed identity or amount without touching the wallet', async () => {
      const { debit, restore, recordRedemption, useCase } = setup(held);
      await expect(useCase.execute({ ...identity, points: 101, action: 'HOLD' })).rejects.toMatchObject({ status: 409 });
      await expect(useCase.execute({ ...identity, customer_id: randomUUID(), action: 'RELEASE' }))
        .rejects.toMatchObject({ status: 409 });
      expect(debit).not.toHaveBeenCalled();
      expect(restore).not.toHaveBeenCalled();
      expect(recordRedemption).not.toHaveBeenCalled();
    });

    it('rejects commit without a hold', async () => {
      const { insertHold, recordRedemption, useCase } = setup();
      await expect(useCase.execute({ ...identity, action: 'COMMIT' })).rejects.toMatchObject({ status: 409 });
      expect(insertHold).not.toHaveBeenCalled();
      expect(recordRedemption).not.toHaveBeenCalled();
    });

    it.each([
      { order_id: 'invalid' }, { customer_id: 'invalid' }, { action: 'BURN' }, { points: 99 },
      { points: 100.5 }, { points: '100' }, { points: Number.MAX_SAFE_INTEGER + 1 },
    ])('rejects malformed internal command fields %j', async (change) => {
      const dto = plainToInstance(CheckoutPointsDto, { ...identity, action: 'HOLD', ...change });
      expect(await validate(dto)).toHaveLength(1);
    });
  });
});

describe('POST /internal/checkout/points', () => {
  const checkoutToken = randomUUID();
  const execute = vi.fn(async (_dto: CheckoutPointsCommand) => ({ ...identity, status: 'HELD' }));
  const body = { ...identity, action: 'HOLD' };
  let app: INestApplication;
  let server: Server;
  const post = () => request(server).post('/internal/checkout/points');

  beforeAll(async () => {
    const module = await Test.createTestingModule({
      controllers: [CheckoutPointsInternalController],
      providers: [
        CheckoutInternalGuard,
        { provide: ConfigService, useValue: new ConfigService({ CHECKOUT_INTERNAL_TOKEN: checkoutToken }) },
        { provide: CheckoutPointsUseCase, useValue: { execute } },
      ],
    }).compile();
    app = module.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    app.useGlobalFilters(new GlobalExceptionFilter());
    await app.init();
    server = app.getHttpServer();
  });

  afterAll(async () => { await app?.close(); });

  it('returns 200 and the receipt for an authenticated service', async () => {
    await post().set('x-checkout-token', checkoutToken).send(body).expect(200, { ...identity, status: 'HELD' });
    expect(execute).toHaveBeenLastCalledWith(expect.objectContaining(body));
  });

  it('returns 400 for an invalid hold without calling the use case', async () => {
    execute.mockClear();
    await post().set('x-checkout-token', checkoutToken).send({ ...body, points: 99 }).expect(400);
    expect(execute).not.toHaveBeenCalled();
  });

  it('returns 401 when the service token is missing or invalid', async () => {
    execute.mockClear();
    await post().send(body).expect(401);
    await post().set('x-checkout-token', randomUUID()).send(body).expect(401);
    expect(execute).not.toHaveBeenCalled();
  });
});
