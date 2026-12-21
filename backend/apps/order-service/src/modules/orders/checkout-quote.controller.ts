import { Body, Controller, Header, HttpCode, HttpStatus, Inject, Post, UnauthorizedException, UseGuards } from '@nestjs/common';
import { isUUID } from 'class-validator';
import { CurrentUser } from '@/common/decorators/current-user.decorator.js';
import { JwtAuthGuard } from '@/common/guards/jwt-auth.guard.js';
import type { JwtPayload } from '@/common/guards/jwt.strategy.js';
import { CheckoutQuoteDto } from '@/modules/orders/dto/checkout-quote.dto.js';
import { CheckoutQuoteUseCase } from '@/modules/orders/usecases/checkout-quote.usecase.js';

@Controller('orders')
@UseGuards(JwtAuthGuard)
export class CheckoutQuoteController {
  constructor(@Inject(CheckoutQuoteUseCase) private readonly quote: CheckoutQuoteUseCase) {}

  @Post('checkout-quote')
  @HttpCode(HttpStatus.OK)
  @Header('Cache-Control', 'no-store')
  preview(@CurrentUser() customer: JwtPayload, @Body() input: CheckoutQuoteDto) {
    if (!isUUID(customer.id)) throw new UnauthorizedException('Phiên đăng nhập thiếu mã tài khoản hợp lệ.');
    return this.quote.execute(customer.id, input);
  }
}
