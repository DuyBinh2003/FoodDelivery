import { IsEnum, IsNotEmpty, IsOptional, IsString, IsUUID } from 'class-validator';

export enum PaymentMethodType {
  WALLET = 'WALLET',
  COD = 'COD',
}

export class ProcessPaymentDto {
  @IsUUID()
  @IsNotEmpty()
  orderId!: string;

  @IsUUID()
  @IsNotEmpty()
  customerId!: string;

  @IsUUID()
  @IsNotEmpty()
  restaurantId!: string;

  @IsString()
  @IsNotEmpty()
  amount!: string;

  @IsOptional()
  @IsString()
  subtotal?: string;

  @IsOptional()
  @IsString()
  deliveryFee?: string;

  @IsOptional()
  @IsString()
  platformVoucherDiscount?: string;

  @IsOptional()
  @IsString()
  merchantVoucherDiscount?: string;

  @IsOptional()
  @IsString()
  partnerVoucherDiscount?: string;

  @IsOptional()
  @IsString()
  shippingDiscount?: string;

  @IsOptional()
  @IsString()
  pointsDiscount?: string;

  @IsEnum(PaymentMethodType)
  @IsNotEmpty()
  paymentMethod!: PaymentMethodType;

  @IsString()
  @IsNotEmpty()
  idempotencyKey!: string;
}
