import { Inject, Injectable, Logger, ServiceUnavailableException } from '@nestjs/common';
import { MembershipTier } from '@/modules/loyalty/enums/membership-tier.enum.js';
import { LoyaltyRepository } from '@/modules/loyalty/repositories/loyalty.repository.js';

export interface CheckoutLoyaltyResponse {
  available_points: number;
  tier: MembershipTier;
}

@Injectable()
export class GetCheckoutLoyaltyUseCase {
  private readonly logger = new Logger(GetCheckoutLoyaltyUseCase.name);

  constructor(
    @Inject(LoyaltyRepository)
    private readonly loyaltyRepo: Pick<LoyaltyRepository, 'findWalletByUserId'>,
  ) {}

  async execute(userId: string): Promise<CheckoutLoyaltyResponse> {
    const wallet = await this.loyaltyRepo.findWalletByUserId(userId);
    if (wallet === null) {
      return { available_points: 0, tier: MembershipTier.BRONZE };
    }

    if (!Object.values(MembershipTier).includes(wallet.tier)
      || !Number.isSafeInteger(wallet.available_points) || wallet.available_points < 0) {
      this.logger.error('Invalid checkout loyalty balance or tier');
      throw new ServiceUnavailableException('Checkout loyalty data unavailable');
    }
    return { available_points: wallet.available_points, tier: wallet.tier };
  }
}
