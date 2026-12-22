import { Body, Controller, HttpCode, Inject, Post, UseGuards } from '@nestjs/common';
import type { CheckoutPointsReceipt } from '@/common/checkout/checkout-contract.js';
import { CheckoutInternalGuard } from '@/common/checkout/checkout-internal.guard.js';
import { CheckoutPointsDto } from '@/modules/loyalty/dtos/checkout-points.dto.js';
import { CheckoutPointsUseCase } from '@/modules/loyalty/usecases/checkout-points.usecase.js';

@Controller('internal/checkout')
@UseGuards(CheckoutInternalGuard)
export class CheckoutPointsInternalController {
  constructor(@Inject(CheckoutPointsUseCase) private readonly points: CheckoutPointsUseCase) {}

  @Post('points')
  @HttpCode(200)
  execute(@Body() dto: CheckoutPointsDto): Promise<CheckoutPointsReceipt> {
    return this.points.execute(dto);
  }
}
