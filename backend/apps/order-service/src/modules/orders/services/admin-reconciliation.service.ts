import { BadRequestException, ConflictException, ForbiddenException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, EntityManager } from 'typeorm';
import { AdminReconciliationAction } from '@/modules/orders/dto/admin-reconciliation-action.dto.js';
import { changeCase, changeRefund, type OperationalCase, type RefundRow } from '@/modules/orders/services/admin-reconciliation-policy.js';
import { CheckoutReconciliationService } from '@/modules/orders/services/checkout-reconciliation.service.js';

const tables = `FROM schema_order.t_checkout_reconciliation r
  JOIN schema_order.t_checkout_session s ON s.order_id=r.order_id
  JOIN schema_order.t_checkout_attempt a ON a.id=s.attempt_id`;
const fields = `r.order_id,r.revision,r.state,r.owner_id,r.first_contact_at,r.customer_response_at,r.response,
  r.next_check_at,r.updated_at,s.phase,s.created_at AS session_created,s.expires_at,
  (a.result->'quote'->>'total_amount')::float8 AS total`;
const refundTable = 'schema_order.t_checkout_refund';

@Injectable()
export class AdminReconciliationService {
  constructor(@InjectDataSource() private readonly db:DataSource,
    @Inject(CheckoutReconciliationService) private readonly workflow:CheckoutReconciliationService) {}

  list(state:string, search:string, page:number) {
    if (!['ALL','OPEN','CONTACT','REFUNDS','INCIDENT','RESOLVED'].includes(state) || search.length>128 ||
        !Number.isSafeInteger(page) || page<1 || page>100000) throw new BadRequestException('Bộ lọc không hợp lệ.');
    return this.db.query(`SELECT ${fields} ${tables} WHERE NOT r.is_deleted
      AND ($1='ALL' OR r.state=$1 OR ($1='REFUNDS' AND EXISTS
        (SELECT 1 FROM ${refundTable} f WHERE f.order_id=r.order_id AND f.state<>'REFUNDED')))
      AND ($2='' OR left(r.order_id::text,length($2))=lower($2) OR EXISTS
        (SELECT 1 FROM jsonb_array_elements(r.evidence) e WHERE e->>'provider_ref'=$2))
      ORDER BY r.updated_at DESC,r.order_id LIMIT 25 OFFSET $3`,[state,search.trim(),(page-1)*25]);
  }

  private async read(manager:EntityManager,id:string,lock=false) {
    const [c]=await manager.query<OperationalCase[]>(`SELECT ${fields},r.evidence,r.automatic_evidence,r.audit,r.accepted_transaction_id,r.accepted_provider ${tables}
      WHERE r.order_id=$1 AND NOT r.is_deleted ${lock?'FOR UPDATE OF r':''}`,[id]);
    if(!c)throw new NotFoundException('Không tìm thấy ca đối soát.');
    const refunds=await manager.query<RefundRow[]>(`SELECT id,provider,transaction_id,amount,state,refund_ref
      FROM ${refundTable} WHERE order_id=$1 AND NOT is_deleted ORDER BY created_at,id`,[id]);
    return {...c,refunds};
  }
  detail(id:string){return this.read(this.db.manager,id);}
  async refresh(id:string){await this.detail(id);await this.workflow.refresh(id);return this.detail(id);}

  async act(id:string,actor:string,cmd:AdminReconciliationAction) {
    await this.db.transaction(async tx=>{
      await tx.query("SELECT pg_advisory_xact_lock(hashtextextended('checkout-reconcile:'||$1,0))",[id]);
      const c=await this.read(tx,id,true);
      const now=new Date();
      const before=structuredClone(c.evidence);
      const previousOwner=c.owner_id;
      changeCase(c,actor,cmd,now);
      if(cmd.kind==='EVIDENCE' && cmd.outcome==='PAID'){
        const provider=c.evidence.find(e=>e.request_id===cmd.request_id)?.method;
        const charge=cmd.transaction_id?.trim();
        await tx.query("SELECT pg_advisory_xact_lock(hashtextextended($1,0))",['manual-charge:'+provider+':'+charge]);
        const duplicate:unknown[]=await tx.query(`SELECT 1 FROM schema_order.t_checkout_reconciliation r
          CROSS JOIN LATERAL jsonb_array_elements(r.evidence) e
          CROSS JOIN LATERAL jsonb_array_elements(e->'charges') ch
          WHERE (r.order_id<>$1 OR e->>'request_id'<>$2) AND e->>'method'=$3 AND ch->>'transaction_id'=$4 LIMIT 1`,
          [id,cmd.request_id,provider,charge]);
        if(duplicate.length)throw new ConflictException('Mã thu đã gắn với lần thanh toán khác.');
      }
      const log={actor,at:now.toISOString(),previous_owner:previousOwner,...cmd,
        ...(cmd.kind==='CORRECT'||cmd.kind==='EVIDENCE'?{before:before.find(a=>a.request_id===cmd.request_id),
          after:c.evidence.find(a=>a.request_id===cmd.request_id)}:{})};
      if(cmd.kind.startsWith('REFUND_')){
        const refund=c.refunds.find(r=>r.id===cmd.refund_id);
        if(!refund)throw new NotFoundException('Khoản hoàn không thuộc đơn.');
        if(c.state==='INCIDENT' && cmd.kind==='REFUND_START')throw new ForbiddenException('Cần xử lý sự cố trước khi bắt đầu hoàn tiền.');
        const next=changeRefund(refund,cmd);
        if(next.refund_ref){
          await tx.query("SELECT pg_advisory_xact_lock(hashtextextended($1,0))",['checkout-refund:'+refund.provider+':'+next.refund_ref]);
          const reused:unknown[]=await tx.query(`SELECT id FROM ${refundTable} WHERE id<>$1 AND provider=$2 AND refund_ref=$3`,[refund.id,refund.provider,next.refund_ref]);
          if(reused.length)throw new ConflictException('Mã hoàn đã gắn với giao dịch khác.');
        }
        await tx.query(`UPDATE ${refundTable} SET state=$2,refund_ref=$3,audit=audit||$4::jsonb,updated_at=clock_timestamp() WHERE id=$1`,
          [refund.id,next.state,next.refund_ref,JSON.stringify([log])]);
      }
      if(cmd.kind==='CORRECT' && c.refunds.some(r=>r.state!=='REQUIRED'))c.state='INCIDENT';
      await tx.query(`UPDATE schema_order.t_checkout_reconciliation SET state=$2,owner_id=$3,first_contact_at=$4,
        customer_response_at=$5,response=$6,evidence=$7,audit=audit||$8::jsonb,revision=revision+1,updated_at=clock_timestamp()
        WHERE order_id=$1`,[id,c.state,c.owner_id,c.first_contact_at,c.customer_response_at,c.response,
        JSON.stringify(c.evidence),JSON.stringify([log])]);
    });
    if(['EVIDENCE','CORRECT','REPLY'].includes(cmd.kind))await this.workflow.process(id);
    return this.detail(id);
  }
}
