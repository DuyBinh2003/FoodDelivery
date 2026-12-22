import { IsIn, IsInt, IsISO8601, IsOptional, IsString, IsUUID, Max, MaxLength, Min } from 'class-validator';

export const adminActions = ['CLAIM','HANDOVER','CONTACT','REPLY','EVIDENCE','CORRECT','REFUND_START','REFUND_VERIFY','REFUND_PAID','REFUND_UNPAID'] as const;
export class AdminReconciliationAction {
  @IsIn(adminActions) kind: typeof adminActions[number];
  @IsInt() @Min(0) revision: number;
  @IsOptional() @IsString() @MaxLength(500) reason?: string;
  @IsOptional() @IsString() @MaxLength(50) channel?: string;
  @IsOptional() @IsISO8601({ strict: true }) occurred_at?: string;
  @IsOptional() @IsUUID() request_id?: string;
  @IsOptional() @IsString() @MaxLength(128) provider_ref?: string;
  @IsOptional() @IsString() @MaxLength(128) transaction_id?: string;
  @IsOptional() @IsInt() @Min(1) @Max(Number.MAX_SAFE_INTEGER) amount?: number;
  @IsOptional() @IsIn(['ACCEPT','DECLINE','PAID','UNPAID','UNKNOWN']) outcome?: 'ACCEPT'|'DECLINE'|'PAID'|'UNPAID'|'UNKNOWN';
  @IsOptional() @IsUUID() refund_id?: string;
  @IsOptional() @IsString() @MaxLength(128) refund_ref?: string;
}
