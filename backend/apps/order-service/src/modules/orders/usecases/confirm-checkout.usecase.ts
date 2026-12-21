import { randomUUID } from 'node:crypto';
import {
  BadRequestException, HttpException, Inject, Injectable, UnauthorizedException, UnprocessableEntityException, ValidationPipe,
} from '@nestjs/common';
import { isUUID } from 'class-validator';
import { CheckoutSelectionDto, ConfirmCheckoutDto } from '@/modules/orders/dto/confirm-checkout.dto.js';
import { CheckoutAttemptRepository } from '@/modules/orders/repositories/checkout-attempt.repository.js';
import type {
  CheckoutAttempt, CheckoutCommand, CheckoutPreview, CheckoutResult, CheckoutStore,
} from '@/modules/orders/services/checkout-attempt.js';
import { confirmationKey, type CheckoutSelection } from '@/modules/orders/services/checkout-confirmation.js';
import { CheckoutQuoteUseCase } from '@/modules/orders/usecases/checkout-quote.usecase.js';

function requireCustomer(id: string) {
  if (!isUUID(id)) throw new UnauthorizedException('Phiên đăng nhập thiếu mã tài khoản hợp lệ.');
}

function rejection(error: unknown): CheckoutResult {
  if (!(error instanceof HttpException)) throw error;
  const status = error.getStatus();
  const body = error.getResponse();
  if ((status !== 422 && status !== 503) || typeof body !== 'object' ||
    !('errorCode' in body) || typeof body.errorCode !== 'string' ||
    !('message' in body) || typeof body.message !== 'string') throw error;
  return {
    status: 'REJECTED',
    http_status: status,
    error: {
      errorCode: body.errorCode,
      message: body.message,
      ...('errors' in body && Array.isArray(body.errors) ? { errors: body.errors } : {}),
    },
  };
}

@Injectable()
export class ConfirmCheckoutUseCase {
  // This internal entry point is not behind an HTTP controller's global validation pipe.
  private readonly pipe = new ValidationPipe({ transform: true, whitelist: true, forbidNonWhitelisted: true });

  constructor(
    @Inject(CheckoutQuoteUseCase) private readonly pricing: Pick<CheckoutQuoteUseCase, 'execute'>,
    @Inject(CheckoutAttemptRepository) private readonly store: CheckoutStore,
  ) {}

  async preview(customerId: string, input: CheckoutSelection): Promise<CheckoutPreview> {
    requireCustomer(customerId);
    const selection: CheckoutSelectionDto = await this.pipe.transform(input, { type: 'body', metatype: CheckoutSelectionDto });
    return this.price(customerId, selection);
  }

  private async price(customerId: string, selection: CheckoutSelection): Promise<CheckoutPreview> {
    const quote = await this.pricing.execute(customerId, selection);
    // The eventual order stores integer quantities/points and numeric(15,2) VND amounts.
    const maxInt = 2_147_483_647;
    const maxVnd = 9_999_999_999_999;
    if (quote.items.some((item) => item.quantity > maxInt) || quote.points_used > maxInt ||
      Math.max(quote.subtotal, quote.delivery_fee, quote.total_amount) > maxVnd) {
      throw new UnprocessableEntityException({
        errorCode: 'AMOUNT_OUT_OF_RANGE', message: 'Số lượng hoặc số tiền vượt giới hạn của đơn hàng.',
      });
    }
    return {
      // A higher balance at confirmation must never increase the agreed redemption.
      selection: { ...selection, points_to_use: quote.points_used },
      confirmation: confirmationKey(selection, quote),
      quote,
    };
  }

  async lookup(customerId: string, requestId: string): Promise<CheckoutAttempt | null> {
    requireCustomer(customerId);
    if (!isUUID(requestId)) throw new BadRequestException('Mã lần đặt không hợp lệ.');
    return this.store.lookup(customerId, requestId);
  }

  async execute(customerId: string, input: CheckoutCommand): Promise<CheckoutAttempt> {
    requireCustomer(customerId);
    const command: ConfirmCheckoutDto = await this.pipe.transform(input, { type: 'body', metatype: ConfirmCheckoutDto });
    const attempt = await this.store.begin(customerId, command);
    if (attempt.result) return attempt;

    // A retry can resume an interrupted read. Never apply the second device's payment choices.
    const result = await this.recheck(customerId, attempt);
    return this.store.complete(customerId, attempt.id, result);
  }

  private async recheck(customerId: string, attempt: CheckoutAttempt): Promise<CheckoutResult> {
    try {
      const preview = await this.price(customerId, attempt.selection);
      if (preview.confirmation !== attempt.confirmation ||
          (attempt.selection.points_to_use ?? 0) !== preview.quote.points_used) {
        return { status: 'RECONFIRM', preview };
      }
      return { status: 'READY', order_id: randomUUID(), quote: preview.quote };
    } catch (error: unknown) {
      return rejection(error);
    }
  }
}
