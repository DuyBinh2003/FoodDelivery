import { Injectable, Logger, ServiceUnavailableException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { Repository } from 'typeorm';
import { BASE_DELIVERY_FEE_CONFIG_KEY } from '@/modules/admin/constants/system-config.constants.js';
import { SystemConfig } from '@/modules/admin/entities/system-config.entity.js';

@Injectable()
export class GetCheckoutDeliveryFeeUseCase {
  private readonly logger = new Logger(GetCheckoutDeliveryFeeUseCase.name);

  constructor(
    @InjectRepository(SystemConfig)
    private readonly configRepo: Pick<Repository<SystemConfig>, 'findOne'>,
  ) {}

  async execute(): Promise<{ delivery_fee: number }> {
    try {
      const config = await this.configRepo.findOne({
        select: { config_value: true },
        where: { config_key: BASE_DELIVERY_FEE_CONFIG_KEY },
      });

      if (!config) {
        throw new Error(`Missing system config ${BASE_DELIVERY_FEE_CONFIG_KEY}`);
      }

      const value = config.config_value.trim();
      const deliveryFee = Number(value);
      if (!/^\d+$/.test(value) || !Number.isSafeInteger(deliveryFee)) {
        throw new Error(`Invalid system config ${BASE_DELIVERY_FEE_CONFIG_KEY}`);
      }

      return { delivery_fee: deliveryFee };
    } catch (error: unknown) {
      this.logger.error('Unable to read the checkout delivery fee', error);
      throw new ServiceUnavailableException('Checkout delivery fee is unavailable', { cause: error });
    }
  }
}
