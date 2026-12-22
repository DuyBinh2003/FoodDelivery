import { Body, Controller, Get, HttpCode, Inject, Post, Query } from '@nestjs/common';
import { CheckoutPaymentUseCase } from '@/modules/ledger/usecases/checkout-payment.usecase.js';
import { MoMoWebhookDto } from '@/modules/ledger/dto/momo-webhook.dto.js';

@Controller('payment/checkout/webhooks')
export class CheckoutNotificationController {
  constructor(@Inject(CheckoutPaymentUseCase) private readonly payment: CheckoutPaymentUseCase) {}

  @Post('momo')
  @HttpCode(200)
  async momo(@Body() body: MoMoWebhookDto) {
    await this.payment.handleMoMoNotification(body);
    return { resultCode: 0, message: 'Accepted' };
  }

  @Get('vnpay')
  async vnpay(@Query() query: Record<string, string>) {
    await this.payment.handleVnPayNotification(query);
    return { RspCode: '00', Message: 'Accepted' };
  }
}
