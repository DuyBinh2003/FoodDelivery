import {
  IsString,
  IsOptional,
  IsEnum,
  IsUUID,
  IsNumber,
  Min,
  Max,
  IsDateString,
  IsArray,
  ValidateNested,
  IsBoolean,
} from 'class-validator';
import { Type } from 'class-transformer';
import { VoucherType } from '@/modules/orders/enums/voucher-type.enum.js';
import { VoucherCategory } from '@/modules/orders/enums/voucher-category.enum.js';
import { DistributionType } from '@/modules/orders/enums/distribution-type.enum.js';
import { VoucherRuleInputDto } from '@/modules/orders/dto/create-voucher.dto.js';

export class UpdateVoucherDto {
  @IsOptional()
  @IsString()
  name?: string;

  @IsOptional()
  @IsString()
  description?: string;

  @IsOptional()
  @IsEnum(VoucherType)
  voucher_type?: VoucherType;

  @IsOptional()
  @IsEnum(VoucherCategory)
  voucher_category?: VoucherCategory;

  @IsOptional()
  @IsEnum(DistributionType)
  distribution_type?: DistributionType;

  @IsOptional()
  @IsUUID()
  campaign_id?: string | null;

  @IsOptional()
  @IsNumber()
  @Min(0)
  discount_value?: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  max_discount_amount?: number | null;

  @IsOptional()
  @IsNumber()
  @Min(0)
  min_order_amount?: number;

  @IsOptional()
  @IsNumber()
  @Min(1)
  total_quantity?: number;

  @IsOptional()
  @IsNumber()
  @Min(1)
  max_claims_per_user?: number;

  @IsOptional()
  @IsNumber()
  @Min(1)
  max_usage_per_user?: number;

  @IsOptional()
  @IsDateString()
  valid_from?: string;

  @IsOptional()
  @IsDateString()
  valid_to?: string;

  @IsOptional()
  @IsNumber()
  @Min(0)
  @Max(23)
  start_hour?: number | null;

  @IsOptional()
  @IsNumber()
  @Min(0)
  @Max(23)
  end_hour?: number | null;

  @IsOptional()
  @IsBoolean()
  is_active?: boolean;

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => VoucherRuleInputDto)
  rules?: VoucherRuleInputDto[];
}
