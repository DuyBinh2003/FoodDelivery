import { Inject, Injectable } from '@nestjs/common';
import { legacyPaymentUuid } from '@/modules/ledger/constants/payment-flow.js';
import type { CreateGatewayPaymentUrlDto } from '@/modules/ledger/dto/create-gateway-payment-url.dto.js';
import { CheckoutPaymentRepository } from '@/modules/ledger/repositories/checkout-payment.repository.js';
import { PaymentGatewayService, type PaymentUrlResult } from '@/modules/ledger/services/payment-gateway.service.js';

@Injectable()
export class CreateGatewayPaymentUrlUseCase {
  constructor(
    @Inject(CheckoutPaymentRepository)
    private readonly checkoutPayments: Pick<CheckoutPaymentRepository, 'claimLegacyOrders'>,
    @Inject(PaymentGatewayService)
    private readonly gateway: PaymentGatewayService,
  ) {}

  async execute(dto: CreateGatewayPaymentUrlDto): Promise<PaymentUrlResult> {
    const orderInfoId = legacyPaymentUuid(dto.orderInfo);
    const walletId = dto.walletAccountId?.toLowerCase();
    const orderIds = [walletId ? undefined : dto.orderId, orderInfoId === walletId ? undefined : orderInfoId]
      .filter((id): id is string => Boolean(id));
    await this.checkoutPayments.claimLegacyOrders(orderIds);
    return this.gateway.createPaymentUrl(dto);
  }
}
