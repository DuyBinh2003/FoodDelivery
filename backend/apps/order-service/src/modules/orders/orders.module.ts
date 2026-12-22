import { CheckoutReconciliationService } from '@/modules/orders/services/checkout-reconciliation.service.js';
import { CheckoutSessionUseCase } from '@/modules/orders/usecases/checkout-session.usecase.js';
import { CheckoutSessionRepository } from '@/modules/orders/repositories/checkout-session.repository.js';
import { CheckoutRemoteService } from '@/modules/orders/services/checkout-remote.service.js';
import { CheckoutVouchersService } from '@/modules/orders/services/checkout-vouchers.service.js';
import { CheckoutQuoteController } from '@/modules/orders/checkout-quote.controller.js';
import { CheckoutAttemptRepository } from '@/modules/orders/repositories/checkout-attempt.repository.js';
import { ConfirmCheckoutUseCase } from '@/modules/orders/usecases/confirm-checkout.usecase.js';
import { CheckoutQuoteUseCase } from '@/modules/orders/usecases/checkout-quote.usecase.js';
import { CheckoutSourcesService } from '@/modules/orders/services/checkout-sources.service.js';
import { OrdersInternalController } from '@/modules/orders/orders.internal.controller.js';
import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { PassportModule } from '@nestjs/passport';
import { JwtStrategy } from '@/common/guards/jwt.strategy.js';
import { OrdersController } from '@/modules/orders/orders.controller.js';
import { Order } from '@/modules/orders/entities/order.entity.js';
import { OrderItem } from '@/modules/orders/entities/order-item.entity.js';
import { OrderReview } from '@/modules/orders/entities/order-review.entity.js';
import { Voucher } from '@/modules/orders/entities/voucher.entity.js';
import { VoucherUsage } from '@/modules/orders/entities/voucher-usage.entity.js';
import { Campaign } from '@/modules/orders/entities/campaign.entity.js';
import { VoucherRule } from '@/modules/orders/entities/voucher-rule.entity.js';
import { UserVoucher } from '@/modules/orders/entities/user-voucher.entity.js';
import { VoucherReservation } from '@/modules/orders/entities/voucher-reservation.entity.js';
import { MerchantCampaignBudget } from '@/modules/orders/entities/merchant-campaign-budget.entity.js';
import { OrderReadRepository } from '@/modules/orders/repositories/order.read.repository.js';
import { OrderWriteRepository } from '@/modules/orders/repositories/order.write.repository.js';
import { VoucherRepository } from '@/modules/orders/repositories/voucher.repository.js';
import { PromotionRedisRepository } from '@/modules/orders/repositories/promotion.redis.repository.js';
import { SqsService } from '@/common/messaging/sqs.service.js';
import { CreateOrderUseCase } from '@/modules/orders/usecases/create-order.usecase.js';
import { GetOrderUseCase } from '@/modules/orders/usecases/get-order.usecase.js';
import { GetOrderHistoryUseCase } from '@/modules/orders/usecases/get-order-history.usecase.js';
import { CreateOrderReviewUseCase } from '@/modules/orders/usecases/create-order-review.usecase.js';
import { UpdateOrderStatusUseCase } from '@/modules/orders/usecases/update-order-status.usecase.js';
import { ValidateCartUseCase } from '@/modules/orders/usecases/validate-cart.usecase.js';
import { GetDriverTripsUseCase } from '@/modules/orders/usecases/get-driver-trips.usecase.js';
import { GetDriverSummaryUseCase } from '@/modules/orders/usecases/get-driver-summary.usecase.js';
import { GetDriverReviewsUseCase } from '@/modules/orders/usecases/get-driver-reviews.usecase.js';
import { UpdateDriverTripStatusUseCase } from '@/modules/orders/usecases/update-driver-trip-status.usecase.js';
import { GetOrdersAdminUseCase } from '@/modules/orders/usecases/get-orders-admin.usecase.js';
import { ClaimDriverTripUseCase } from '@/modules/orders/usecases/claim-driver-trip.usecase.js';
import { GetAvailableDriverTripsUseCase } from '@/modules/orders/usecases/get-available-driver-trips.usecase.js';
import { GetRestaurantOrdersUseCase } from '@/modules/orders/usecases/get-restaurant-orders.usecase.js';
import { CreateVoucherUseCase } from '@/modules/orders/usecases/create-voucher.usecase.js';
import { ValidateVoucherUseCase } from '@/modules/orders/usecases/validate-voucher.usecase.js';
import { ApplyVoucherUseCase } from '@/modules/orders/usecases/apply-voucher.usecase.js';
import { RevertVoucherUseCase } from '@/modules/orders/usecases/revert-voucher.usecase.js';
import { GetAvailableVouchersUseCase } from '@/modules/orders/usecases/get-available-vouchers.usecase.js';
import { ClaimVoucherUseCase } from '@/modules/orders/usecases/claim-voucher.usecase.js';
import { GetUserVoucherWalletUseCase } from '@/modules/orders/usecases/get-user-voucher-wallet.usecase.js';
import { GetVoucherFeedUseCase } from '@/modules/orders/usecases/get-voucher-feed.usecase.js';
import { RecommendBestComboUseCase } from '@/modules/orders/usecases/recommend-best-combo.usecase.js';
import { EvaluateVoucherSelectionUseCase } from '@/modules/orders/usecases/evaluate-voucher-selection.usecase.js';
import { ManageVouchersUseCase } from '@/modules/orders/usecases/manage-vouchers.usecase.js';
import { VoucherCalculatorService } from '@/modules/orders/services/voucher-calculator.service.js';
import { VoucherRuleEvaluatorService } from '@/modules/orders/services/voucher-rule-evaluator.service.js';
import { ReserveVouchersUseCase } from '@/modules/orders/usecases/reserve-vouchers.usecase.js';
import { CommitVoucherReservationUseCase } from '@/modules/orders/usecases/commit-voucher-reservation.usecase.js';
import { ReleaseVoucherReservationUseCase } from '@/modules/orders/usecases/release-voucher-reservation.usecase.js';
import { CreateCampaignUseCase } from '@/modules/orders/usecases/create-campaign.usecase.js';
import { EmergencyKillCampaignUseCase } from '@/modules/orders/usecases/emergency-kill-campaign.usecase.js';
import { GetCampaignBurnRateUseCase } from '@/modules/orders/usecases/get-campaign-burn-rate.usecase.js';
import { JoinCoFundedCampaignUseCase } from '@/modules/orders/usecases/join-co-funded-campaign.usecase.js';
import { VouchersController } from '@/modules/orders/vouchers.controller.js';
import { GetRestaurantReviewsUseCase } from '@/modules/orders/usecases/get-restaurant-reviews.usecase.js';
import { OrderRedisRepository } from '@/modules/orders/repositories/order.redis.repository.js';
import { SnsService } from '@/common/messaging/sns.service.js';
import { OrderIngestionConsumer } from '@/modules/orders/consumers/order-ingestion.consumer.js';
import { OrderEventsService } from '@/modules/orders/services/order-events.service.js';
import { StorageModule } from '@/common/storage/index.js';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      Order,
      OrderItem,
      OrderReview,
      Voucher,
      VoucherUsage,
      Campaign,
      VoucherRule,
      UserVoucher,
      VoucherReservation,
      MerchantCampaignBudget,
    ]),
    StorageModule,
    PassportModule.register({ defaultStrategy: 'jwt' }),
  ],
  controllers: [CheckoutQuoteController, OrdersController, OrdersInternalController, VouchersController],
  providers: [
    CheckoutReconciliationService,
    CheckoutSessionUseCase,
    CheckoutSessionRepository,
    CheckoutRemoteService,
    CheckoutVouchersService,
    CheckoutAttemptRepository,
    ConfirmCheckoutUseCase,
    CheckoutSourcesService,
    CheckoutQuoteUseCase,
    OrderReadRepository,
    OrderWriteRepository,
    OrderRedisRepository,
    PromotionRedisRepository,
    OrderIngestionConsumer,
    OrderEventsService,
    SqsService,
    SnsService,
    JwtStrategy,
    CreateOrderUseCase,
    GetOrderUseCase,
    GetOrderHistoryUseCase,
    CreateOrderReviewUseCase,
    UpdateOrderStatusUseCase,
    ValidateCartUseCase,
    GetDriverTripsUseCase,
    GetDriverSummaryUseCase,
    GetDriverReviewsUseCase,
    UpdateDriverTripStatusUseCase,
    GetOrdersAdminUseCase,
    ClaimDriverTripUseCase,
    GetAvailableDriverTripsUseCase,
    GetRestaurantOrdersUseCase,
    VoucherRepository,
    VoucherCalculatorService,
    VoucherRuleEvaluatorService,
    CreateVoucherUseCase,
    ValidateVoucherUseCase,
    ApplyVoucherUseCase,
    RevertVoucherUseCase,
    GetAvailableVouchersUseCase,
    ClaimVoucherUseCase,
    GetUserVoucherWalletUseCase,
    GetVoucherFeedUseCase,
    RecommendBestComboUseCase,
    EvaluateVoucherSelectionUseCase,
    ManageVouchersUseCase,
    ReserveVouchersUseCase,
    CommitVoucherReservationUseCase,
    ReleaseVoucherReservationUseCase,
    CreateCampaignUseCase,
    EmergencyKillCampaignUseCase,
    GetCampaignBurnRateUseCase,
    JoinCoFundedCampaignUseCase,
    GetRestaurantReviewsUseCase,
  ],
  exports: [
    OrderReadRepository,
    OrderWriteRepository,
    OrderRedisRepository,
    PromotionRedisRepository,
    OrderEventsService,
    SqsService,
    SnsService,
    CreateOrderUseCase,
    GetOrderUseCase,
    GetOrderHistoryUseCase,
    CreateOrderReviewUseCase,
    UpdateOrderStatusUseCase,
    ValidateCartUseCase,
    GetDriverTripsUseCase,
    GetDriverSummaryUseCase,
    GetDriverReviewsUseCase,
    UpdateDriverTripStatusUseCase,
    GetOrdersAdminUseCase,
    ClaimDriverTripUseCase,
    GetAvailableDriverTripsUseCase,
    GetRestaurantOrdersUseCase,
    VoucherRepository,
    VoucherCalculatorService,
    VoucherRuleEvaluatorService,
    CreateVoucherUseCase,
    ValidateVoucherUseCase,
    ApplyVoucherUseCase,
    RevertVoucherUseCase,
    GetAvailableVouchersUseCase,
    ClaimVoucherUseCase,
    GetUserVoucherWalletUseCase,
    GetVoucherFeedUseCase,
    RecommendBestComboUseCase,
    EvaluateVoucherSelectionUseCase,
    ManageVouchersUseCase,
    ReserveVouchersUseCase,
    CommitVoucherReservationUseCase,
    ReleaseVoucherReservationUseCase,
    CreateCampaignUseCase,
    EmergencyKillCampaignUseCase,
    GetCampaignBurnRateUseCase,
    JoinCoFundedCampaignUseCase,
    GetRestaurantReviewsUseCase,
  ],
})
export class OrdersModule {}
