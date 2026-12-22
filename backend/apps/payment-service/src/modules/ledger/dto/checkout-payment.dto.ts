import { IsIn, IsInt, IsISO8601, IsUUID, Matches, Max, Min } from 'class-validator';
import type { CheckoutPaymentCommand } from '@/common/checkout/checkout-contract.js';

export class CheckoutPaymentDto implements CheckoutPaymentCommand {
  @IsIn(['START', 'RETRY', 'STATUS', 'CANCEL'])
  action: CheckoutPaymentCommand['action'];

  @IsUUID()
  order_id: string;

  @IsUUID()
  customer_id: string;

  @IsUUID()
  restaurant_id: string;

  @IsIn(['COD', 'WALLET', 'VNPAY', 'MOMO'])
  payment_method: CheckoutPaymentCommand['payment_method'];

  @IsInt()
  @Min(0)
  @Max(Number.MAX_SAFE_INTEGER / 100)
  amount: number;

  @IsISO8601({ strict: true, strictSeparator: true })
  @Matches(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,3})?Z$/)
  expires_at: string;

  @IsUUID()
  request_id: string;
}
