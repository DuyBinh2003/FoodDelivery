import { CheckoutNotificationController } from '@/modules/ledger/checkout-notification.controller.js';
import { CheckoutReconciliationController, CheckoutReconciliationUseCase } from '@/modules/ledger/checkout-reconciliation.controller.js';
import { CheckoutProviderQueryService } from '@/modules/ledger/services/checkout-provider-query.service.js';
import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { WalletAccount } from '@/modules/ledger/entities/wallet-account.entity.js';
import { WalletBalance } from '@/modules/ledger/entities/wallet-balance.entity.js';
import { LedgerTransaction } from '@/modules/ledger/entities/ledger-transaction.entity.js';
import { LedgerEntry } from '@/modules/ledger/entities/ledger-entry.entity.js';
import { PaymentIntent } from '@/modules/ledger/entities/payment-intent.entity.js';
import { IdempotencyKey } from '@/modules/ledger/entities/idempotency-key.entity.js';
import { Outbox } from '@/modules/ledger/entities/outbox.entity.js';
import { WithdrawalRequest } from '@/modules/ledger/entities/withdrawal-request.entity.js';

import { WalletReadRepository } from '@/modules/ledger/repositories/wallet.read.repository.js';
import { WalletWriteRepository } from '@/modules/ledger/repositories/wallet.write.repository.js';
import { LedgerReadRepository } from '@/modules/ledger/repositories/ledger.read.repository.js';
import { LedgerWriteRepository } from '@/modules/ledger/repositories/ledger.write.repository.js';

import { CreateWalletUseCase } from '@/modules/ledger/usecases/create-wallet.usecase.js';
import { RecordLedgerTransactionUseCase } from '@/modules/ledger/usecases/record-ledger-transaction.usecase.js';
import { GetWalletBalanceUseCase } from '@/modules/ledger/usecases/get-wallet-balance.usecase.js';
import { TopupWalletUseCase } from '@/modules/ledger/usecases/topup-wallet.usecase.js';
import { DisputeRefundUseCase } from '@/modules/ledger/usecases/dispute-refund.usecase.js';

import { SettleTripCommissionUseCase } from '@/modules/ledger/usecases/settle-trip-commission.usecase.js';
import { GetPlatformTreasuryUseCase } from '@/modules/ledger/usecases/get-platform-treasury.usecase.js';
import { ProcessPaymentUseCase } from '@/modules/ledger/usecases/process-payment.usecase.js';
import { CreateGatewayPaymentUrlUseCase } from '@/modules/ledger/usecases/create-gateway-payment-url.usecase.js';
import { ProcessGatewayWebhookUseCase } from '@/modules/ledger/usecases/process-gateway-webhook.usecase.js';
import { PaymentGatewayService } from '@/modules/ledger/services/payment-gateway.service.js';
import { WithdrawalUseCase } from '@/modules/ledger/usecases/withdrawal.usecase.js';

import { WalletController } from '@/modules/ledger/wallet.controller.js';
import { LedgerController } from '@/modules/ledger/ledger.controller.js';
import { PaymentController } from '@/modules/ledger/payment.controller.js';
import { PaymentGatewayController } from '@/modules/ledger/payment-gateway.controller.js';
import { LedgerInternalController } from '@/modules/ledger/ledger.internal.controller.js';

import { CheckoutInternalGuard } from '@/common/checkout/checkout-internal.guard.js';
import { CheckoutPaymentRepository } from '@/modules/ledger/repositories/checkout-payment.repository.js';
import { CheckoutPaymentUseCase } from '@/modules/ledger/usecases/checkout-payment.usecase.js';
import { CheckoutPaymentInternalController } from '@/modules/ledger/checkout-payment.internal.controller.js';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      WalletAccount,
      WalletBalance,
      LedgerTransaction,
      LedgerEntry,
      PaymentIntent,
      IdempotencyKey,
      Outbox,
      WithdrawalRequest,
    ]),
  ],
  controllers: [
    CheckoutNotificationController,
    CheckoutReconciliationController,
    WalletController,
    LedgerController,
    PaymentController,
    PaymentGatewayController,
    LedgerInternalController,
    CheckoutPaymentInternalController,
  ],
  providers: [
    CheckoutReconciliationUseCase,
    CheckoutProviderQueryService,
    CheckoutInternalGuard,
    CheckoutPaymentRepository,
    CheckoutPaymentUseCase,
    WalletReadRepository,
    WalletWriteRepository,
    LedgerReadRepository,
    LedgerWriteRepository,
    CreateWalletUseCase,
    RecordLedgerTransactionUseCase,
    GetWalletBalanceUseCase,
    TopupWalletUseCase,
    DisputeRefundUseCase,
    ProcessPaymentUseCase,
    CreateGatewayPaymentUrlUseCase,
    ProcessGatewayWebhookUseCase,
    PaymentGatewayService,
    SettleTripCommissionUseCase,
    GetPlatformTreasuryUseCase,
    WithdrawalUseCase,
  ],
  exports: [
    CheckoutPaymentUseCase,
    WalletReadRepository,
    WalletWriteRepository,
    LedgerReadRepository,
    LedgerWriteRepository,
    PaymentGatewayService,
    CreateGatewayPaymentUrlUseCase,
    ProcessGatewayWebhookUseCase,
    CreateWalletUseCase,
    RecordLedgerTransactionUseCase,
    GetWalletBalanceUseCase,
    TopupWalletUseCase,
    DisputeRefundUseCase,
    ProcessPaymentUseCase,
    SettleTripCommissionUseCase,
    GetPlatformTreasuryUseCase,
    WithdrawalUseCase,
  ],
})
export class LedgerModule {}
