import { Body, Controller, HttpCode, HttpStatus, Post, UseGuards } from '@nestjs/common';
import { CheckoutInternalGuard } from '@/common/checkout/checkout-internal.guard.js';
import type { CheckoutPaymentReceipt } from '@/common/checkout/checkout-contract.js';
import { CheckoutPaymentDto } from '@/modules/ledger/dto/checkout-payment.dto.js';
import { CheckoutPaymentUseCase } from '@/modules/ledger/usecases/checkout-payment.usecase.js';

@Controller('internal/checkout/payment')
@UseGuards(CheckoutInternalGuard)
export class CheckoutPaymentInternalController {
  constructor(private readonly checkoutPayment: CheckoutPaymentUseCase) {}

  @Post()
  @HttpCode(HttpStatus.OK)
  execute(@Body() dto: CheckoutPaymentDto): Promise<CheckoutPaymentReceipt> {
    return this.checkoutPayment.execute(dto);
  }
}
