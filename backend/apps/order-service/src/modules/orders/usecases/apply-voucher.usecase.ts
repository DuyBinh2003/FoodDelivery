import { Injectable, BadRequestException, Logger, Optional } from '@nestjs/common';
import { CampaignSponsor } from '@/modules/orders/enums/campaign-sponsor.enum.js';
import { ValidateVoucherUseCase } from '@/modules/orders/usecases/validate-voucher.usecase.js';
import { VoucherRepository } from '@/modules/orders/repositories/voucher.repository.js';
import { VoucherCalculatorService } from '@/modules/orders/services/voucher-calculator.service.js';
import type { VoucherUsage } from '@/modules/orders/entities/voucher-usage.entity.js';
import type { VoucherValidationResult } from '@/modules/orders/dto/voucher-response.dto.js';

export interface ApplyVoucherParams {
  code: string;
  order_id: string;
  customer_id: string;
  restaurant_id: string;
  subtotal: number;
  delivery_fee?: number;
  currentTime?: Date;
}

@Injectable()
export class ApplyVoucherUseCase {
  private readonly logger = new Logger(ApplyVoucherUseCase.name);

  constructor(
    private readonly validateUseCase: ValidateVoucherUseCase,
    private readonly voucherRepo: VoucherRepository,
    @Optional() private readonly calculator: VoucherCalculatorService = new VoucherCalculatorService(),
  ) {}

  async execute(params: ApplyVoucherParams): Promise<{
    validation: VoucherValidationResult;
    usage: VoucherUsage;
  }> {
    const { code, order_id, customer_id, restaurant_id, subtotal, delivery_fee, currentTime } = params;

    const validation = await this.validateUseCase.execute({
      code,
      restaurant_id,
      subtotal,
      delivery_fee,
      customer_id,
      currentTime,
    });

    const voucherId = validation.voucher.id;
    const usage = await this.voucherRepo.withVoucherCapacity([voucherId], async (repository) => {
      const voucher = await repository.findById(voucherId);
      if (!voucher || voucher.campaign?.emergency_killed ||
        !(await repository.hasVoucherCapacity(voucherId, customer_id)) ||
        !(await repository.atomicIncrementUsedQuantity(voucherId))) {
        throw new BadRequestException(`Rất tiếc, mã ưu đãi '${code}' vừa hết lượt do có nhiều khách cùng sử dụng.`);
      }
      const split = this.calculator.calculateFundingSplit(voucher, validation.discount_amount);
      if (voucher.campaign) {
        const merchantFunded = voucher.campaign.sponsor_type === CampaignSponsor.CO_FUNDED ? split.merchant_funded : 0;
        if (!(await repository.hasCampaignCapacity(voucher.campaign.id, validation.discount_amount, merchantFunded, restaurant_id))) {
          throw new BadRequestException('Ngân sách chiến dịch không đủ cho mã đã chọn');
        }
        await repository.updateCampaignSpent(voucher.campaign.id, validation.discount_amount);
        if (merchantFunded > 0) {
          await repository.updateMerchantBudgetSpent(voucher.campaign.id, restaurant_id, merchantFunded);
        }
      }
      return repository.createUsage({
        voucher_id: voucherId,
        order_id,
        customer_id,
        restaurant_id,
        campaign_id: voucher.campaign_id,
        discount_amount: validation.discount_amount,
        platform_funded_amount: split.platform_funded,
        merchant_funded_amount: split.merchant_funded,
        partner_funded_amount: split.partner_funded,
      });
    });
    this.logger.log(`[VoucherApplied] Order ${order_id} applied voucher ${code} (-${validation.discount_amount} VND)`);
    return { validation, usage };
  }
}
