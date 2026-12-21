import { Inject, Injectable, Logger, ServiceUnavailableException, UnprocessableEntityException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function nonNegativeInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

@Injectable()
export class CheckoutSourcesService {
  private readonly logger = new Logger(CheckoutSourcesService.name);

  constructor(@Inject(ConfigService) private readonly config: ConfigService) {}

  private async read<T>(
    configKey: string, path: string, errorCode: string, message: string, parse: (data: unknown) => T,
  ): Promise<T> {
    try {
      const url = this.config.getOrThrow<string>(configKey);
      const response = await fetch(new URL(path, url), {
        method: 'GET', signal: AbortSignal.timeout(3000), redirect: 'error',
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      return parse(await response.json());
    } catch (error: unknown) {
      this.logger.error(errorCode, { cause: error });
      throw new ServiceUnavailableException({ errorCode, message }, { cause: error });
    }
  }

  async menu(restaurantId: string) {
    const path = `/internal/restaurants/${restaurantId}`;
    const open = await this.read(
      'services.restaurantUrl', path + '/operating-status', 'RESTAURANT_UNAVAILABLE',
      'Chưa kiểm tra được giờ bán của quán.', (data) => {
        if (!record(data) || typeof data.isOpen !== 'boolean'
          || (data.restaurantId !== undefined && data.restaurantId !== restaurantId)) {
          throw new Error('Invalid operating status');
        }
        return data.isOpen;
      },
    );
    if (!open) {
      throw new UnprocessableEntityException({
        errorCode: 'RESTAURANT_CLOSED', message: 'Quán hiện chưa nhận đơn.',
      });
    }
    return this.read('services.restaurantUrl', `/internal/restaurants/menu-items?restaurantIds=${restaurantId}`, 'MENU_UNAVAILABLE',
      'Chưa kiểm tra được thực đơn.', (data) => data);
  }

  deliveryFee() {
    return this.read('services.adminUrl', '/internal/checkout/delivery-fee', 'FEE_UNAVAILABLE',
      'Chưa kiểm tra được phí giao hàng.', (data) => {
        if (!record(data) || !nonNegativeInteger(data.delivery_fee)) throw new Error('Invalid delivery fee');
        return data.delivery_fee;
      });
  }

  loyalty(customerId: string) {
    return this.read('services.userUrl', `/internal/loyalty/checkout/${encodeURIComponent(customerId)}`,
      'LOYALTY_UNAVAILABLE', 'Chưa kiểm tra được điểm và hạng thành viên.', (data) => {
        if (!record(data) || !nonNegativeInteger(data.available_points)
          || typeof data.tier !== 'string' || !data.tier.trim()) {
          throw new Error('Invalid loyalty profile');
        }
        return { available_points: data.available_points, tier: data.tier };
      });
  }
}
