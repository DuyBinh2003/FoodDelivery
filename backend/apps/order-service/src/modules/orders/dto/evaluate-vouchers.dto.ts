import {
  IsUUID,
  IsNumber,
  Min,
  IsOptional,
  IsString,
  IsArray,
  ValidateNested,
  IsInt,
} from 'class-validator';
import { Type } from 'class-transformer';

export class EvaluateCartItemDto {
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
}

export class EvaluateVouchersDto {
  @IsOptional()
  @IsUUID()
  customer_id?: string;

  @IsUUID()
  restaurant_id: string;

  @Type(() => Number)
  @IsNumber()
  @Min(0)
  subtotal: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  delivery_fee?: number;

  @IsOptional()
  @IsString()
  payment_method?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  points_to_use?: number;

  @IsOptional()
  @IsArray()
  @IsUUID(undefined, { each: true })
  selected_voucher_ids?: string[];

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  voucher_codes?: string[];

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  delivery_lat?: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  delivery_lng?: number;

  @IsOptional()
  @IsString()
  delivery_address?: string;

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => EvaluateCartItemDto)
  items?: EvaluateCartItemDto[];
}
