/**
 * @file checkout-quote-http.spec.ts
 * @description Xác thực khách, đầu vào báo giá và chi tiết lỗi qua HTTP.
 * @trace docs/business/ordering/checkout.md
 * @trace docs/engineering/services/order-service.md
 * @trace docs/engineering/architecture/error-handling.md
 */
import { randomUUID } from 'node:crypto';
import type { Server } from 'node:http';
import { BadRequestException, type INestApplication, ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { PassportModule } from '@nestjs/passport';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { GlobalExceptionFilter } from '@/common/filters/index.js';
import { JwtStrategy } from '@/common/guards/jwt.strategy.js';
import { CheckoutQuoteController } from '@/modules/orders/checkout-quote.controller.js';
import { CheckoutQuoteDto } from '@/modules/orders/dto/checkout-quote.dto.js';
import { priceCheckoutItems } from '@/modules/orders/services/checkout-menu.js';
import { CheckoutQuoteUseCase } from '@/modules/orders/usecases/checkout-quote.usecase.js';

const customerId = randomUUID();
const restaurantId = randomUUID();
const item = { menu_item_id: randomUUID(), quantity: 1 };
const input = {
  restaurant_id: restaurantId, payment_method: 'CASH', delivery_address: '12 Nguyễn Huệ', items: [item],
};
const modifier = { group_id: 'topping', choice_id: 'pearl' };
const voucherId = randomUUID();

function validationPipe() {
  return new ValidationPipe({
    whitelist: true, forbidNonWhitelisted: true, transform: true,
    transformOptions: { enableImplicitConversion: true },
  });
}

describe('CheckoutQuoteDto', () => {
  const validate = (body: object) =>
    validationPipe().transform(body, { type: 'body', metatype: CheckoutQuoteDto });

  it('keeps the IDs of options on their own lines', async () => {
    const body = { ...input, items: [item, { ...item, selected_modifiers: [modifier] }] };
    await expect(validate(body)).resolves.toMatchObject(body);
  });

  it.each([
    { customer_id: customerId }, { delivery_fee: 0 }, { subtotal: 1 }, { items: [] },
    { items: [{ ...item, unit_price: 1 }] }, { items: [{ ...item, quantity: true }] },
    { items: [{ ...item, selected_modifiers: [{ ...modifier, price: 0 }] }] },
    { items: [{ ...item, selected_modifiers: [[modifier]] }] },
    { voucher_ids: [voucherId, voucherId] }, { points_to_use: -1 }, { points_to_use: 0.5 },
    { delivery_lat: 21 }, { delivery_address: ' ' }, { payment_method: 'invalid' },
  ])('rejects invalid input %j', async (patch) => {
    await expect(validate({ ...input, ...patch })).rejects.toBeInstanceOf(BadRequestException);
  });
});

describe('POST /orders/checkout-quote', () => {
  const secret = randomUUID();
  const token = new JwtService({ secret }).sign({ id: customerId, role: 'DRIVER' });
  const execute = vi.fn((_id: string, body: CheckoutQuoteDto) => {
    const menu = [{ id: item.menu_item_id, restaurant_id: restaurantId, name: 'Trà', is_available: true, price: 20000 }];
    return { items: priceCheckoutItems(restaurantId, body.items, menu) };
  });
  let app: INestApplication;
  let server: Server;
  const post = () => request(server).post('/orders/checkout-quote');

  beforeAll(async () => {
    const module = await Test.createTestingModule({
      imports: [PassportModule.register({ defaultStrategy: 'jwt' })],
      controllers: [CheckoutQuoteController],
      providers: [
        JwtStrategy,
        { provide: ConfigService, useValue: new ConfigService({ jwt: { secret } }) },
        { provide: CheckoutQuoteUseCase, useValue: { execute } },
      ],
    }).compile();
    app = module.createNestApplication();
    app.useGlobalPipes(validationPipe());
    app.useGlobalFilters(new GlobalExceptionFilter());
    await app.init();
    server = app.getHttpServer();
  });

  afterAll(async () => { await app?.close(); });

  it('requires authentication before quoting', async () => {
    execute.mockClear();
    await post().send(input).expect(401);
    expect(execute).not.toHaveBeenCalled();
  });

  it.each([{}, { id: 'invalid' }])('rejects a signed session without a valid customer ID %j', async (claims) => {
    execute.mockClear();
    const malformed = new JwtService({ secret }).sign(claims);
    await post().auth(malformed, { type: 'bearer' }).send(input).expect(401);
    expect(execute).not.toHaveBeenCalled();
  });

  it('uses the authenticated identity even for a driver and disables caching', async () => {
    await post().auth(token, { type: 'bearer' }).send(input).expect('Cache-Control', 'no-store').expect(200);
    expect(execute).toHaveBeenCalledWith(customerId, expect.objectContaining(input));
  });

  it('preserves the second line index when only its topping disappeared', async () => {
    const response = await post().auth(token, { type: 'bearer' })
      .send({ ...input, items: [item, { ...item, selected_modifiers: [modifier] }] }).expect(422);
    expect(response.body).toMatchObject({
      errorCode: 'OPTION_UNAVAILABLE', errors: [{ item_index: 1, menu_item_id: item.menu_item_id }],
    });
  });
});
