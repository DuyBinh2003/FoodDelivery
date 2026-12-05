import {
  IsUUID,
  IsArray,
  ValidateNested,
  IsInt,
  Min,
  IsNumber,
  IsString,
  IsNotEmpty,
  IsOptional,
  IsEnum,
  MaxLength,
} from 'class-validator';
import { Type } from 'class-transformer';

export enum PaymentMethod {
  CASH = 'CASH',
  COD = 'COD',
  WALLET = 'WALLET',
  MOMO = 'MOMO',
  VNPAY = 'VNPAY',
}

export class CreateOrderItemDto {
  @IsUUID()
  menu_item_id: string;

  @IsOptional()
  @IsString()
  name?: string;

  @IsOptional()
  @IsString()
  category?: string;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  quantity: number;

  @Type(() => Number)
  @IsNumber()
  @Min(0)
  unit_price: number;

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  options?: string[];

  @IsOptional()
  @IsString()
  notes?: string;
}

export class CreateOrderDto {
  @IsUUID()
  restaurant_id: string;

  @IsString()
  @IsNotEmpty()
  delivery_address: string;

  @IsOptional()
  @IsNumber()
  delivery_lat?: number;

  @IsOptional()
  @IsNumber()
  delivery_lng?: number;

  @IsOptional()
  @IsString()
  recipient_name?: string;

  @IsOptional()
  @IsString()
  recipient_phone?: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string;

  @IsOptional()
  @IsEnum(PaymentMethod)
  payment_method?: PaymentMethod;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  points_to_use?: number;

  @IsOptional()
  @IsUUID()
  voucher_id?: string;

  @IsOptional()
  @IsString()
  voucher_code?: string;

  @IsOptional()
  @IsArray()
  @IsUUID(undefined, { each: true })
  voucher_ids?: string[];

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  voucher_codes?: string[];

  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => CreateOrderItemDto)
  items: CreateOrderItemDto[];
}

