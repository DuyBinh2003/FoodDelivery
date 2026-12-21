import { Controller, Get, Inject } from '@nestjs/common';
import { GetCheckoutDeliveryFeeUseCase } from '@/modules/admin/usecases/get-checkout-delivery-fee.usecase.js';

@Controller('internal/checkout')
export class CheckoutInternalController {
  constructor(
    @Inject(GetCheckoutDeliveryFeeUseCase)
    private readonly getCheckoutDeliveryFeeUseCase: GetCheckoutDeliveryFeeUseCase,
  ) {}

  @Get('delivery-fee')
  getDeliveryFee() {
    return this.getCheckoutDeliveryFeeUseCase.execute();
  }
}
