export interface CaseCharge {transaction_id:string; amount:number; paid_at:string}
export interface CaseAttempt {request_id:string;provider_ref:string|null;method:string;status:'UNKNOWN'|'PAID'|'UNPAID';charges:CaseCharge[];source?:string}
export interface ReviewSummary {
  order_id:string;revision:number;state:string;owner_id:string|null;phase:string;total:number;first_contact_at:string|null;
  response:string|null;updated_at:string;expires_at:string;
}
export interface ReviewDetail extends ReviewSummary {
  evidence:CaseAttempt[];refunds:{id:string;provider:string;transaction_id:string;amount:string;state:string;refund_ref:string|null}[];
  audit:{kind?:string;actor?:string;at?:string;reason?:string;channel?:string;occurred_at?:string;outcome?:string;provider_ref?:string;transaction_id?:string;refund_ref?:string}[];
}
export const actionLabels = {
  CLAIM:'Nhận xử lý',HANDOVER:'Tiếp nhận bàn giao',CONTACT:'Ghi lần liên hệ',REPLY:'Ghi phản hồi khách',
  EVIDENCE:'Ghi bằng chứng từ cổng',CORRECT:'Đính chính bằng chứng',REFUND_START:'Bắt đầu hoàn trên cổng',
  REFUND_VERIFY:'Ghi nhận chưa rõ kết quả hoàn',REFUND_PAID:'Xác nhận đã hoàn về nguồn ban đầu',
  REFUND_UNPAID:'Cổng xác nhận chưa chuyển tiền'
} as const;
export type Action = keyof typeof actionLabels;
export const stateLabels: Record<string,string> = {OPEN:'Chờ đối soát',CONTACT:'Cần hỏi khách',RESOLVED:'Đã xử lý đơn',
  SEND:'Đang chuyển quán',CANCEL:'Đang xử lý hủy',INCIDENT:'Cần xử lý sự cố',REQUIRED:'Cần hoàn',VERIFY:'Chờ xác minh hoàn',
  REFUNDED:'Đã xác minh hoàn',UNKNOWN:'Chưa rõ',PAID:'Đã thu',UNPAID:'Chưa thu'};
export function changedEvidence(old:ReviewDetail,latest:ReviewDetail) {
  const changed=latest.evidence.filter(a=>JSON.stringify(a)!==JSON.stringify(old.evidence.find(p=>p.request_id===a.request_id)));
  if(changed.length)return changed.map(a=>[a.method,a.provider_ref??a.request_id,stateLabels[a.status],
    ...a.charges.map(c=>c.transaction_id+' · '+c.amount.toLocaleString('vi-VN')+'đ')].join(' · ')).join('\n');
  if(old.owner_id!==latest.owner_id)return 'Người phụ trách mới: '+(latest.owner_id??'chưa nhận ca');
  if(old.state!==latest.state||old.phase!==latest.phase)return 'Trạng thái mới: '+(stateLabels[latest.state]??latest.state)+' · '+latest.phase;
  const differences=latest.refunds.filter(r=>JSON.stringify(r)!==JSON.stringify(old.refunds.find(prev=>prev.id===r.id)));
  if(differences.length)return differences.map(r=>r.transaction_id+' · '+stateLabels[r.state]).join('\n');
  return 'Hồ sơ vừa được cập nhật. Hãy xem lại lịch sử trước khi xác nhận.';
}
