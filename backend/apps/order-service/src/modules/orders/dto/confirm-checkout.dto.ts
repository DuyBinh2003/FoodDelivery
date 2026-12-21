import { Type } from 'class-transformer';
import { IsDefined, IsObject, IsString, IsUUID, Matches, MaxLength, ValidateIf, ValidateNested } from 'class-validator';
import { CheckoutItemDto, CheckoutQuoteDto } from '@/modules/orders/dto/checkout-quote.dto.js';

class ConfirmItemDto extends CheckoutItemDto {
  @ValidateIf((_, value: unknown) => value !== undefined)
  @IsString()
  notes?: string;
}

export class CheckoutSelectionDto extends CheckoutQuoteDto {
  @Type(() => ConfirmItemDto)
  declare items: ConfirmItemDto[];

  @IsString()
  @Matches(/\S/)
  @MaxLength(255)
  recipient_name: string;

  @IsString()
  @Matches(/\S/)
  @MaxLength(20)
  recipient_phone: string;

  @ValidateIf((_, value: unknown) => value !== undefined)
  @IsString()
  @MaxLength(500)
  note?: string;
}

export class ConfirmCheckoutDto {
  @IsUUID()
  request_id: string;

  @IsDefined()
  @IsObject()
  @ValidateNested()
  @Type(() => CheckoutSelectionDto)
  selection: CheckoutSelectionDto;

  @IsString()
  @Matches(/^[a-f0-9]{64}$/)
  confirmation: string;
}
