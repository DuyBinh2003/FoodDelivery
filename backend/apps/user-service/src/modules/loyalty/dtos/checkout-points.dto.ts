import { IsIn, IsInt, IsUUID, Max, Min } from 'class-validator';
import type { CheckoutPointsCommand } from '@/common/checkout/checkout-contract.js';

export class CheckoutPointsDto implements CheckoutPointsCommand {
  @IsIn(['HOLD', 'COMMIT', 'RELEASE', 'RESTORE'])
  action: CheckoutPointsCommand['action'];

  @IsUUID()
  customer_id: string;

  @IsUUID()
  order_id: string;

  @IsInt()
  @Min(100)
  @Max(Number.MAX_SAFE_INTEGER)
  points: number;
}
