import { timingSafeEqual } from 'node:crypto';
import { CanActivate, ExecutionContext, Inject, Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Request } from 'express';

@Injectable()
export class CheckoutInternalGuard implements CanActivate {
  constructor(@Inject(ConfigService) private readonly config: ConfigService) {}

  canActivate(context: ExecutionContext): boolean {
    const key = this.config.get<string>('CHECKOUT_INTERNAL_TOKEN');
    const token = context.switchToHttp().getRequest<Request>().headers['x-checkout-token'];
    if (!key?.trim() || typeof token !== 'string' || Buffer.byteLength(key) !== Buffer.byteLength(token)
      || !timingSafeEqual(Buffer.from(key), Buffer.from(token))) {
      throw new UnauthorizedException('Checkout service authentication required');
    }
    return true;
  }
}
