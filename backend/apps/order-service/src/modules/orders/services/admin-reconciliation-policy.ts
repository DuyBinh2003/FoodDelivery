import { BadRequestException, ConflictException, ForbiddenException } from '@nestjs/common';
import type { AdminReconciliationAction } from '@/modules/orders/dto/admin-reconciliation-action.dto.js';
import type { ReconciliationCase } from '@/modules/orders/services/checkout-reconciliation.js';

function required(value: string | undefined, field: string) {
  if (!value?.trim()) throw new BadRequestException('Thiếu ' + field);
  return value.trim();
}
function actualTime(value: string | undefined, earliest: Date, now: Date) {
  const str = required(value, 'thời điểm thực tế');
  const time = new Date(str);
  if (!/(Z|[+-]\d\d:\d\d)$/.test(str) || !Number.isFinite(time.getTime()) || time < earliest || time > now) {
    throw new BadRequestException('Thời điểm phải có múi giờ và nằm trong khoảng xử lý.');
  }
  return time;
}
export interface OperationalCase extends ReconciliationCase {
  phase: string;
  session_created: Date;
  expires_at: Date;
  total: number;
}
export interface RefundRow {
  id: string; provider: string; transaction_id: string; amount: string;
  state: 'REQUIRED'|'VERIFY'|'REFUNDED'; refund_ref: string|null;
}
export function changeRefund(refund: RefundRow, cmd: AdminReconciliationAction) {
  if (cmd.kind === 'REFUND_START' && refund.state === 'REQUIRED') {
    return { state: 'VERIFY', refund_ref: null };
  }
  if (refund.state !== 'VERIFY') throw new ConflictException('Khoản hoàn đã đổi trạng thái.');
  required(cmd.reason, 'kết quả tra cứu trên cổng');
  if (cmd.kind === 'REFUND_UNPAID') return { state: 'REQUIRED', refund_ref: null };
  if (cmd.kind === 'REFUND_VERIFY') return { state: 'VERIFY', refund_ref: refund.refund_ref };
  if (cmd.kind === 'REFUND_PAID') return { state: 'REFUNDED', refund_ref: required(cmd.refund_ref, 'mã giao dịch hoàn') };
  throw new ConflictException('Phải tra cứu trên cổng trước khi thử lại.');
}
export function changeCase(c: OperationalCase, actor: string, cmd: AdminReconciliationAction, now: Date) {
  if (cmd.revision !== c.revision) throw new ConflictException('Hồ sơ đã thay đổi. Đối chiếu bằng chứng mới trước khi tiếp tục.');
  if (cmd.kind === 'CLAIM') {
    if (c.owner_id && c.owner_id !== actor) throw new ConflictException('Ca đã có người phụ trách.');
    c.owner_id = actor;
    return;
  }
  if (cmd.kind === 'HANDOVER') {
    if (!c.owner_id || c.owner_id === actor) throw new ConflictException('Ca chưa có người khác phụ trách.');
    required(cmd.reason, 'lý do bàn giao');
    c.owner_id = actor;
    return;
  }
  if (actor !== c.owner_id) throw new ForbiddenException('Chỉ người phụ trách ca được ghi nhận thao tác.');
  if (cmd.kind.startsWith('REFUND_')) return;
  if (cmd.kind === 'CONTACT' || cmd.kind === 'REPLY') {
    if (c.state !== 'CONTACT' || ['SENT','CANCELLED'].includes(c.phase)) throw new ConflictException('Ca không còn chờ liên hệ.');
    if (cmd.kind === 'CONTACT') {
      required(cmd.channel, 'kênh liên hệ'); required(cmd.reason, 'kết quả liên hệ');
      const called = actualTime(cmd.occurred_at, new Date(c.expires_at.getTime()+300000), now);
      c.first_contact_at ??= called;
    } else {
      if (!c.first_contact_at) throw new ConflictException('Cần có lần liên hệ đầu tiên.');
      const replied = actualTime(cmd.occurred_at, c.first_contact_at, now);
      if (cmd.outcome !== 'ACCEPT' && cmd.outcome !== 'DECLINE') throw new BadRequestException('Chọn phản hồi của khách.');
      if (replied.getTime() > c.first_contact_at.getTime()+600000) throw new ConflictException('Phản hồi đã quá hạn.');
      required(cmd.reason,'căn cứ ghi nhận phản hồi');
      c.customer_response_at = replied; c.response = cmd.outcome;
    }
    return;
  }
  const attempt = c.evidence.find(a => a.request_id === cmd.request_id);
  if (!attempt || !attempt.provider_ref || attempt.provider_ref !== cmd.provider_ref) throw new BadRequestException('Sai mã tham chiếu của lần thử.');
  if (!['MOMO','VNPAY'].includes(attempt.method)) throw new BadRequestException('Chỉ đối chiếu thủ công giao dịch trên cổng.');
  required(cmd.reason,'căn cứ trên cổng');
  if (cmd.kind === 'CORRECT') {
    if (attempt.source !== 'ADMIN') throw new ConflictException('Chỉ đính chính kết quả xác minh thủ công.');
    // Preserve automated receipts in a separate snapshot, including any received after the original decision.
    const automatic=c.automatic_evidence.find(a=>a.request_id===attempt.request_id);
    attempt.status=automatic?.status??'UNKNOWN';
    attempt.charges=structuredClone(automatic?.charges??[]);
    attempt.source='GATEWAY';
    if (['SENT','CANCELLED','HANDOFF','NOTIFYING','COMMITTING','RELEASING'].includes(c.phase)) c.state='INCIDENT';
  } else if (cmd.kind === 'EVIDENCE') {
    if (cmd.outcome === 'UNPAID' && !attempt.charges.length) attempt.status = 'UNPAID';
    else if (cmd.outcome === 'PAID' && cmd.amount && Number.isSafeInteger(cmd.amount) && cmd.amount > 0) {
      const transaction_id = required(cmd.transaction_id,'mã giao dịch thu');
      const paid_at = actualTime(cmd.occurred_at,new Date(Math.floor(c.session_created.getTime()/1000)*1000),now).toISOString();
      if (attempt.charges.some(x=>x.transaction_id === transaction_id && (x.amount !== cmd.amount || x.paid_at !== paid_at))) {
        throw new ConflictException('Mã thu đã có bằng chứng khác. Hãy đính chính bản ghi gốc.');
      }
      if (!attempt.charges.some(x=>x.transaction_id===transaction_id)) attempt.charges.push({transaction_id,amount:cmd.amount,paid_at});
      attempt.status='PAID';
    } else throw new BadRequestException('Cần bằng chứng cuối cùng phù hợp trên cổng.');
    attempt.source='ADMIN';
  } else throw new BadRequestException('Thao tác không hợp lệ.');
}
