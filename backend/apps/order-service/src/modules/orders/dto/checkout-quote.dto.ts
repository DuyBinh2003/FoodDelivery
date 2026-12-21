import { Type } from 'class-transformer';
import {
  ArrayNotEmpty, ArrayUnique, IsArray, IsEnum, IsInt, IsNumber, IsObject,
  IsString, IsUUID, Matches, Max, Min, ValidateIf, ValidateNested,
} from 'class-validator';
import { PaymentMethod } from '@/modules/orders/dto/create-order.dto.js';

// Keep scalar JSON types intact despite implicit conversion in the global pipe.
const scalar = () => Type(() => Object);
const supplied = () => ValidateIf((_, value: unknown) => value !== undefined);

class CheckoutModifierDto {
  @scalar()
  @IsString()
  @Matches(/\S/)
  group_id: string;

  @scalar()
  @IsString()
  @Matches(/\S/)
  choice_id: string;
}

export class CheckoutItemDto {
  @scalar()
  @IsUUID()
  menu_item_id: string;

  @scalar()
  @IsInt()
  @Min(1)
  @Max(Number.MAX_SAFE_INTEGER)
  quantity: number;

  @supplied()
  @IsArray()
  @IsObject({ each: true })
  @ValidateNested({ each: true })
  @Type(() => CheckoutModifierDto)
  selected_modifiers?: CheckoutModifierDto[];
}

export class CheckoutQuoteDto {
  @scalar()
  @IsUUID()
  restaurant_id: string;

  @IsArray()
  @ArrayNotEmpty()
  @IsObject({ each: true })
  @ValidateNested({ each: true })
  @Type(() => CheckoutItemDto)
  items: CheckoutItemDto[];

  @scalar()
  @IsEnum(PaymentMethod)
  payment_method: PaymentMethod;

  @scalar()
  @IsString()
  @Matches(/\S/)
  delivery_address: string;

  @scalar()
  @ValidateIf((dto: CheckoutQuoteDto) => dto.delivery_lat !== undefined || dto.delivery_lng !== undefined)
  @IsNumber()
  @Min(-90)
  @Max(90)
  delivery_lat?: number;

  @scalar()
  @ValidateIf((dto: CheckoutQuoteDto) => dto.delivery_lat !== undefined || dto.delivery_lng !== undefined)
  @IsNumber()
  @Min(-180)
  @Max(180)
  delivery_lng?: number;

  @supplied()
  @IsArray()
  @ArrayUnique()
  @IsUUID(undefined, { each: true })
  voucher_ids?: string[];

  @supplied()
  @scalar()
  @IsInt()
  @Min(0)
  @Max(Number.MAX_SAFE_INTEGER)
  points_to_use?: number;
}
