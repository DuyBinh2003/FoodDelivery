import {
  Controller,
  Post,
  Get,
  Patch,
  Delete,
  Body,
  Query,
  Param,
  Headers,
  Req,
  UseGuards,
  HttpCode,
  HttpStatus,
  BadRequestException,
  ParseUUIDPipe,
} from '@nestjs/common';
import type { Request } from 'express';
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
import { ReserveVouchersUseCase } from '@/modules/orders/usecases/reserve-vouchers.usecase.js';
import { CommitVoucherReservationUseCase } from '@/modules/orders/usecases/commit-voucher-reservation.usecase.js';
import { ReleaseVoucherReservationUseCase } from '@/modules/orders/usecases/release-voucher-reservation.usecase.js';
import { CreateCampaignUseCase } from '@/modules/orders/usecases/create-campaign.usecase.js';
import { EmergencyKillCampaignUseCase } from '@/modules/orders/usecases/emergency-kill-campaign.usecase.js';
import { GetCampaignBurnRateUseCase } from '@/modules/orders/usecases/get-campaign-burn-rate.usecase.js';
import { JoinCoFundedCampaignUseCase } from '@/modules/orders/usecases/join-co-funded-campaign.usecase.js';
import { VoucherRepository } from '@/modules/orders/repositories/voucher.repository.js';
import { CreateVoucherDto } from '@/modules/orders/dto/create-voucher.dto.js';
import { UpdateVoucherDto } from '@/modules/orders/dto/update-voucher.dto.js';
import { ValidateVoucherDto } from '@/modules/orders/dto/validate-voucher.dto.js';
import { EvaluateVouchersDto } from '@/modules/orders/dto/evaluate-vouchers.dto.js';
import { JwtAuthGuard } from '@/common/guards/jwt-auth.guard.js';
import { OptionalJwtAuthGuard } from '@/common/guards/optional-jwt-auth.guard.js';
import { RolesGuard } from '@/common/guards/roles.guard.js';
import { Roles } from '@/common/decorators/roles.decorator.js';
import { UserRole } from '@/common/enums/user-role.enum.js';
import { UserVoucherStatus } from '@/modules/orders/enums/user-voucher-status.enum.js';
import { CampaignSponsor } from '@/modules/orders/enums/campaign-sponsor.enum.js';
import { VoucherSponsor } from '@/modules/orders/enums/voucher-sponsor.enum.js';
import { VoucherCategory } from '@/modules/orders/enums/voucher-category.enum.js';

interface AuthenticatedRequestUser {
  id?: string;
  userId?: string;
  role: string;
  email?: string;
}

function resolveUserId(req: Request): string | undefined {
  const user = req.user as AuthenticatedRequestUser | undefined;
  return user?.id ?? user?.userId;
}

@Controller('vouchers')
export class VouchersController {
  constructor(
    private readonly createVoucherUseCase: CreateVoucherUseCase,
    private readonly validateVoucherUseCase: ValidateVoucherUseCase,
    private readonly applyVoucherUseCase: ApplyVoucherUseCase,
    private readonly revertVoucherUseCase: RevertVoucherUseCase,
    private readonly getAvailableVouchersUseCase: GetAvailableVouchersUseCase,
    private readonly claimVoucherUseCase: ClaimVoucherUseCase,
    private readonly getUserVoucherWalletUseCase: GetUserVoucherWalletUseCase,
    private readonly getVoucherFeedUseCase: GetVoucherFeedUseCase,
    private readonly recommendBestComboUseCase: RecommendBestComboUseCase,
    private readonly evaluateVoucherSelectionUseCase: EvaluateVoucherSelectionUseCase,
    private readonly manageVouchersUseCase: ManageVouchersUseCase,
    private readonly reserveVouchersUseCase: ReserveVouchersUseCase,
    private readonly commitVoucherReservationUseCase: CommitVoucherReservationUseCase,
    private readonly releaseVoucherReservationUseCase: ReleaseVoucherReservationUseCase,
    private readonly createCampaignUseCase: CreateCampaignUseCase,
    private readonly emergencyKillCampaignUseCase: EmergencyKillCampaignUseCase,
    private readonly getCampaignBurnRateUseCase: GetCampaignBurnRateUseCase,
    private readonly joinCoFundedCampaignUseCase: JoinCoFundedCampaignUseCase,
    private readonly voucherRepo: VoucherRepository,
  ) {}

  // --- 1. ENTERPRISE CUSTOMER ENDPOINTS ---
  @Get('wallet')
  @UseGuards(JwtAuthGuard)
  async getWallet(
    @Req() req: Request,
    @Query('status') status?: UserVoucherStatus,
  ) {
    const userId = resolveUserId(req);
    if (!userId) {
      throw new BadRequestException('Không xác định được danh tính người dùng');
    }
    return this.getUserVoucherWalletUseCase.execute(userId, status);
  }

  @Get('feed')
  @UseGuards(OptionalJwtAuthGuard)
  async getFeed(@Req() req: Request) {
    const userId = resolveUserId(req);
    return this.getVoucherFeedUseCase.execute(userId);
  }

  @Post('recommend-best-combo')
  @UseGuards(OptionalJwtAuthGuard)
  @HttpCode(HttpStatus.OK)
  async recommendBestCombo(
    @Body() body: EvaluateVouchersDto,
    @Req() req: Request,
  ) {
    const customerId = resolveUserId(req) ?? body.customer_id;

    return this.recommendBestComboUseCase.execute({
      customerId,
      restaurantId: body.restaurant_id,
      subtotal: Number(body.subtotal || 0),
      deliveryFee: Number(body.delivery_fee ?? 15000),
      paymentMethod: body.payment_method || 'COD',
      voucherCodes: body.voucher_codes,
      pointsToUse: body.points_to_use,
      deliveryLat: body.delivery_lat,
      deliveryLng: body.delivery_lng,
      deliveryAddress: body.delivery_address,
      items: body.items,
    });
  }

  @Post('evaluate-selection')
  @UseGuards(OptionalJwtAuthGuard)
  @HttpCode(HttpStatus.OK)
  async evaluateSelection(
    @Body() body: EvaluateVouchersDto,
    @Req() req: Request,
  ) {
    const customerId = resolveUserId(req) ?? body.customer_id;

    return this.evaluateVoucherSelectionUseCase.execute({
      customerId,
      restaurantId: body.restaurant_id,
      subtotal: Number(body.subtotal || 0),
      deliveryFee: Number(body.delivery_fee ?? 15000),
      paymentMethod: body.payment_method || 'COD',
      pointsToUse: body.points_to_use,
      selectedVoucherIds: body.selected_voucher_ids,
      voucherCodes: body.voucher_codes,
      deliveryLat: body.delivery_lat,
      deliveryLng: body.delivery_lng,
      deliveryAddress: body.delivery_address,
      items: body.items,
    });
  }

  // --- 2. ADMIN & PARTNER MANAGEMENT ENDPOINTS ---
  @Get('manage')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.ADMIN, UserRole.RESTAURANT_OWNER)
  async listManageVouchers(
    @Req() req: Request,
    @Query('restaurant_id') restaurantId?: string,
    @Query('sponsor_type') sponsorType?: VoucherSponsor,
    @Query('campaign_id') campaignId?: string,
    @Query('is_active') isActiveStr?: string,
    @Query('search') search?: string,
  ) {
    const user = req.user as AuthenticatedRequestUser;
    const userId = resolveUserId(req) || '';
    const isActive = isActiveStr === undefined ? undefined : isActiveStr === 'true';

    return this.manageVouchersUseCase.listManageVouchers(
      { userId, role: user.role },
      { restaurantId, sponsorType, campaignId, isActive, search },
    );
  }

  @Post('campaigns')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.ADMIN)
  async createCampaign(
    @Body()
    body: {
      code: string;
      name: string;
      sponsor_type: CampaignSponsor;
      platform_share_ratio?: number;
      merchant_share_ratio?: number;
      partner_share_ratio?: number;
      total_budget_amount: number;
      start_time: string;
      end_time: string;
    },
  ) {
    return this.createCampaignUseCase.execute({
      code: body.code,
      name: body.name,
      sponsorType: body.sponsor_type,
      platformShareRatio: body.platform_share_ratio,
      merchantShareRatio: body.merchant_share_ratio,
      partnerShareRatio: body.partner_share_ratio,
      totalBudgetAmount: Number(body.total_budget_amount),
      startTime: new Date(body.start_time),
      endTime: new Date(body.end_time),
    });
  }

  @Get('campaigns')
  async getCampaigns() {
    return this.voucherRepo.getAllCampaigns();
  }

  @Get('campaigns/available-for-partner')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.ADMIN, UserRole.RESTAURANT_OWNER)
  async getAvailableCoFundedCampaigns(
    @Req() req: Request,
    @Query('restaurant_id') restaurantId?: string,
  ) {
    const user = req.user as AuthenticatedRequestUser;
    const userId = resolveUserId(req) || '';
    const resolvedRestId =
      user.role === UserRole.RESTAURANT_OWNER
        ? await this.manageVouchersUseCase.assertRestaurantOwnership({ userId, role: user.role }, restaurantId)
        : restaurantId;

    return this.voucherRepo.findAvailableCoFundedCampaigns(resolvedRestId);
  }

  @Get('campaigns/:id/burn-rate')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.ADMIN)
  async getCampaignBurnRate(@Param('id', ParseUUIDPipe) campaignId: string) {
    return this.getCampaignBurnRateUseCase.execute(campaignId);
  }

  @Post('campaigns/:id/emergency-kill')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.ADMIN)
  @HttpCode(HttpStatus.OK)
  async emergencyKillCampaign(@Param('id', ParseUUIDPipe) campaignId: string) {
    return this.emergencyKillCampaignUseCase.execute(campaignId);
  }

  @Post('campaigns/:id/join')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.ADMIN, UserRole.RESTAURANT_OWNER)
  async joinCoFundedCampaign(
    @Param('id', ParseUUIDPipe) campaignId: string,
    @Body() body: { restaurant_id?: string; merchant_budget_cap: number },
    @Req() req: Request,
  ) {
    const user = req.user as AuthenticatedRequestUser;
    const userId = resolveUserId(req) || '';
    const resolvedRestId =
      user.role === UserRole.RESTAURANT_OWNER
        ? await this.manageVouchersUseCase.assertRestaurantOwnership(
            { userId, role: user.role },
            body.restaurant_id,
          )
        : body.restaurant_id;

    if (!resolvedRestId || !body.merchant_budget_cap) {
      throw new BadRequestException('Vui lòng cung cấp restaurant_id và merchant_budget_cap');
    }
    return this.joinCoFundedCampaignUseCase.execute({
      campaignId,
      restaurantId: resolvedRestId,
      merchantBudgetCap: Number(body.merchant_budget_cap),
    });
  }

  // --- 3. TWO-PHASE RESERVATION INTERNAL ENDPOINTS ---
  @Post('internal/reserve')
  @HttpCode(HttpStatus.OK)
  async reserveVouchers(
    @Body()
    body: {
      order_id: string;
      user_id: string;
      voucher_ids: string[];
      subtotal: number;
      delivery_fee: number;
    },
  ) {
    return this.reserveVouchersUseCase.execute({
      orderId: body.order_id,
      userId: body.user_id,
      voucherIds: body.voucher_ids,
      subtotal: Number(body.subtotal || 0),
      deliveryFee: Number(body.delivery_fee || 0),
    });
  }

  @Post('internal/commit')
  @HttpCode(HttpStatus.OK)
  async commitReservation(
    @Body()
    body: {
      order_id: string;
      customer_id: string;
      restaurant_id?: string;
    },
  ) {
    return this.commitVoucherReservationUseCase.execute({
      orderId: body.order_id,
      customerId: body.customer_id,
      restaurantId: body.restaurant_id,
    });
  }

  @Post('internal/release')
  @HttpCode(HttpStatus.OK)
  async releaseReservation(
    @Body()
    body: {
      order_id: string;
      customer_id: string;
    },
  ) {
    return this.releaseVoucherReservationUseCase.execute({
      orderId: body.order_id,
      customerId: body.customer_id,
    });
  }

  @Post('internal/apply')
  @HttpCode(HttpStatus.OK)
  async internalApply(
    @Body()
    body: {
      code: string;
      order_id: string;
      customer_id: string;
      restaurant_id: string;
      subtotal: number;
      delivery_fee?: number;
    },
  ) {
    return this.applyVoucherUseCase.execute(body);
  }

  @Post('internal/revert')
  @HttpCode(HttpStatus.OK)
  async internalRevert(@Body() body: { order_id: string }) {
    return this.revertVoucherUseCase.execute(body.order_id);
  }

  // --- 4. VOUCHER VALIDATION, DISCOVERY & CRUD ---
  @Post()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.ADMIN, UserRole.RESTAURANT_OWNER)
  async createVoucher(@Body() dto: CreateVoucherDto, @Req() req: Request) {
    const user = req.user as AuthenticatedRequestUser;
    const userId = resolveUserId(req) || '';

    if (user.role === UserRole.RESTAURANT_OWNER) {
      const ownedRestaurantId = await this.manageVouchersUseCase.assertRestaurantOwnership(
        { userId, role: user.role },
        dto.restaurant_id,
      );
      return this.createVoucherUseCase.execute({
        ...dto,
        sponsor_type: VoucherSponsor.MERCHANT,
        voucher_category: VoucherCategory.MERCHANT_DISCOUNT,
        restaurant_id: ownedRestaurantId,
      });
    }

    return this.createVoucherUseCase.execute(dto);
  }

  @Post('validate')
  @UseGuards(OptionalJwtAuthGuard)
  @HttpCode(HttpStatus.OK)
  async validateVoucher(@Body() dto: ValidateVoucherDto, @Req() req: Request) {
    const customerId = resolveUserId(req) ?? dto.customer_id;

    const result = await this.validateVoucherUseCase.execute({
      code: dto.code,
      restaurant_id: dto.restaurant_id,
      subtotal: dto.subtotal,
      delivery_fee: dto.delivery_fee,
      customer_id: customerId,
    });

    return {
      is_valid: result.is_valid,
      voucher_id: result.voucher_id,
      code: result.code,
      name: result.name,
      voucher_type: result.voucher_type,
      sponsor_type: result.sponsor_type,
      discount_amount: result.discount_amount,
      final_subtotal: result.final_subtotal,
      final_delivery_fee: result.final_delivery_fee,
      final_total_amount: result.final_total_amount,
    };
  }

  @Get('available')
  @UseGuards(OptionalJwtAuthGuard)
  async getAvailableVouchers(
    @Query('restaurant_id') restaurantId?: string,
    @Query('subtotal') subtotal?: string,
    @Query('delivery_fee') deliveryFee?: string,
    @Query('payment_method') paymentMethod?: string,
    @Req() req?: Request,
  ) {
    const customerId = req ? resolveUserId(req) : undefined;
    return this.getAvailableVouchersUseCase.execute({
      restaurant_id: restaurantId,
      subtotal: subtotal ? Number(subtotal) : 0,
      delivery_fee: deliveryFee ? Number(deliveryFee) : 15000,
      payment_method: paymentMethod,
      customer_id: customerId,
    });
  }

  // --- 5. PARAMETERIZED VOUCHER ROUTES (MUST STAY LAST) ---
  @Post(':id/claim')
  @UseGuards(JwtAuthGuard)
  @HttpCode(HttpStatus.OK)
  async claimVoucher(
    @Param('id', ParseUUIDPipe) voucherId: string,
    @Req() req: Request,
    @Headers('x-device-fingerprint') deviceFingerprint?: string,
  ) {
    const userId = resolveUserId(req);
    if (!userId) {
      throw new BadRequestException('Không xác định được danh tính người dùng');
    }
    return this.claimVoucherUseCase.execute({
      voucherId,
      userId,
      deviceFingerprint: deviceFingerprint || `user_${userId}`,
    });
  }

  @Patch(':id')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.ADMIN, UserRole.RESTAURANT_OWNER)
  async updateVoucher(
    @Param('id', ParseUUIDPipe) voucherId: string,
    @Body() dto: UpdateVoucherDto,
    @Req() req: Request,
  ) {
    const user = req.user as AuthenticatedRequestUser;
    const userId = resolveUserId(req) || '';
    return this.manageVouchersUseCase.updateVoucher({ userId, role: user.role }, voucherId, dto);
  }

  @Delete(':id')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.ADMIN, UserRole.RESTAURANT_OWNER)
  async deleteVoucher(
    @Param('id', ParseUUIDPipe) voucherId: string,
    @Req() req: Request,
  ) {
    const user = req.user as AuthenticatedRequestUser;
    const userId = resolveUserId(req) || '';
    return this.manageVouchersUseCase.deleteVoucher({ userId, role: user.role }, voucherId);
  }
}
