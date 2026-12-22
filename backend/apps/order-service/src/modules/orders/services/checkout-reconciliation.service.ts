import { Inject, Injectable, Logger, NotFoundException, OnModuleDestroy, OnModuleInit, UnprocessableEntityException } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { ConfigService } from '@nestjs/config';
import { DataSource, EntityManager } from 'typeorm';
import { SqsService } from '@/common/messaging/sqs.service.js';
import { OrderEventTypes } from '@/events/index.js';
import { CheckoutSessionRepository } from '@/modules/orders/repositories/checkout-session.repository.js';
import { OrderRedisRepository } from '@/modules/orders/repositories/order.redis.repository.js';
import { CheckoutRemoteService } from '@/modules/orders/services/checkout-remote.service.js';
import { CheckoutSourcesService } from '@/modules/orders/services/checkout-sources.service.js';
import { priceCheckoutItems } from '@/modules/orders/services/checkout-menu.js';
import { handoffOrder, type CheckoutSession } from '@/modules/orders/services/checkout-session.js';
import { reconciliationDelay, type ReconciliationAttempt, type ReconciliationCase } from '@/modules/orders/services/checkout-reconciliation.js';

@Injectable()
export class CheckoutReconciliationService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(CheckoutReconciliationService.name);
  private timer?: ReturnType<typeof setInterval>;
  private running = false;
  constructor(
    @InjectDataSource() private readonly db: DataSource,
    @Inject(ConfigService) private readonly config: ConfigService,
    @Inject(CheckoutSourcesService) private readonly sources: Pick<CheckoutSourcesService,'menu'>,
    @Inject(CheckoutSessionRepository) private readonly sessions: CheckoutSessionRepository,
    @Inject(CheckoutRemoteService) private readonly remote: Pick<CheckoutRemoteService,'points'>,
    @Inject(OrderRedisRepository) private readonly orders: Pick<OrderRedisRepository,'publishCheckoutOnce'>,
    @Inject(SqsService) private readonly queue: Pick<SqsService,'publishEvent'>,
  ) {}

  onModuleInit() {
    this.timer = setInterval(() => { void this.tick(); }, 15000);
    this.timer.unref();
  }
  onModuleDestroy() { if (this.timer) clearInterval(this.timer); }

  async tick() {
    if (this.running) return;
    this.running = true;
    try {
      const due: { order_id: string }[] = await this.db.query(`SELECT s.order_id FROM schema_order.t_checkout_session s
        LEFT JOIN schema_order.t_checkout_reconciliation r USING(order_id)
        WHERE NOT s.is_deleted AND s.expires_at<=CURRENT_TIMESTAMP
          AND (r.order_id IS NULL OR r.next_check_at<=CURRENT_TIMESTAMP) ORDER BY r.next_check_at NULLS FIRST,s.expires_at LIMIT 50`);
      for (const row of due) {
        try { await this.refresh(row.order_id); }
        catch (error: unknown) { this.logger.error('Reconciliation interrupted for ' + row.order_id, { cause: error }); }
      }
    } catch(error:unknown){this.logger.error('Reconciliation scan failed',{cause:error});}
    finally { this.running = false; }
  }

  refresh(orderId: string) { return this.locked(orderId, true); }
  process(orderId: string) { return this.locked(orderId, false); }

  private async locked(orderId: string, poll: boolean) {
    const result=await this.db.transaction(async tx => {
      await tx.query("SELECT pg_advisory_xact_lock(hashtextextended('checkout-reconcile:'||$1,0))", [orderId]);
      const [s] = await tx.query<CheckoutSession[]>(`SELECT s.*, a.selection,a.result->'quote' AS quote
        FROM schema_order.t_checkout_session s JOIN schema_order.t_checkout_attempt a ON a.id=s.attempt_id
        WHERE s.order_id=$1 AND NOT s.is_deleted`, [orderId]);
      if (!s) throw new NotFoundException();
      await tx.query('INSERT INTO schema_order.t_checkout_reconciliation(order_id) VALUES($1) ON CONFLICT DO NOTHING', [orderId]);
      const [c] = await tx.query<ReconciliationCase[]>('SELECT * FROM schema_order.t_checkout_reconciliation WHERE order_id=$1 FOR UPDATE', [orderId]);
      if (c.state === 'INCIDENT') return c;
      let retryAfter = 0;
      if (poll) {
        try {
          const result = await this.poll(s);
          retryAfter = result.retry_after_seconds ?? 0;
          c.automatic_evidence=result.attempts;
          const manual = new Map(c.evidence.filter(a => a.source === 'ADMIN').map(a => [a.request_id,a]));
          c.evidence = result.attempts.map(a => {
            const previous=c.evidence.find(e=>e.request_id===a.request_id);
            if(manual.has(a.request_id)){
              const verified=manual.get(a.request_id)!;
              const charges=new Map(verified.charges.map(charge=>[charge.transaction_id,charge]));
              for(const charge of a.charges)charges.set(charge.transaction_id,charge);
              return {...verified,charges:[...charges.values()]};
            }
            const charges=new Map((previous?.charges??[]).map(charge=>[charge.transaction_id,charge]));
            for(const charge of a.charges)charges.set(charge.transaction_id,charge);
            return {...a,charges:[...charges.values()]};
          });
          for (const a of manual.values()) if (!c.evidence.some(e => e.request_id === a.request_id)) c.evidence.push(a);
        } catch (error: unknown) { this.logger.error('Payment reconciliation unavailable for ' + orderId, { cause: error }); }
      }
      await this.decide(tx,s,c);
      const delay = Math.max(reconciliationDelay(s.created_at,new Date()), retryAfter*1000);
      await tx.query(`UPDATE schema_order.t_checkout_reconciliation SET evidence=$2,state=$3,revision=revision+1,
        next_check_at=clock_timestamp()+$4*interval '1 millisecond',updated_at=clock_timestamp(),automatic_evidence=$5,
        accepted_transaction_id=$6,accepted_provider=$7 WHERE order_id=$1`,
      [orderId,JSON.stringify(c.evidence),c.state,delay,JSON.stringify(c.automatic_evidence),c.accepted_transaction_id,c.accepted_provider]);
      return (await tx.query<ReconciliationCase[]>('SELECT * FROM schema_order.t_checkout_reconciliation WHERE order_id=$1',[orderId]))[0];
    });
    if(result.state==='SEND')await this.dispatch(orderId);
    return result;
  }

  private async dispatch(orderId:string) {
    for(const phase of ['HANDOFF','NOTIFYING'] as const){
      await this.db.transaction(async tx=>{
        await tx.query("SELECT pg_advisory_xact_lock(hashtextextended('checkout-reconcile:'||$1,0))",[orderId]);
        const [s]=await tx.query<CheckoutSession[]>(`SELECT s.*,a.selection,a.result->'quote' AS quote FROM schema_order.t_checkout_session s
          JOIN schema_order.t_checkout_attempt a ON a.id=s.attempt_id WHERE s.order_id=$1`,[orderId]);
        if(!s || s.phase!==phase || !s.handoff)return;
        const payload=s.handoff;
        await this.sessions.advanceInTransaction(tx,s,{phase:phase==='HANDOFF'?'NOTIFYING':'SENT'},async()=>{
          if(phase==='HANDOFF')await this.orders.publishCheckoutOnce(payload);
          else await this.queue.publishEvent(OrderEventTypes.ORDER_CREATED,payload);
        });
        if(phase==='NOTIFYING')await tx.query("UPDATE schema_order.t_checkout_reconciliation SET state='RESOLVED',revision=revision+1 WHERE order_id=$1",[orderId]);
      });
    }
  }

  private async poll(s: CheckoutSession): Promise<{attempts: ReconciliationAttempt[]; retry_after_seconds?:number}> {
    const url=this.config.getOrThrow<string>('services.paymentUrl');
    const token=this.config.getOrThrow<string>('CHECKOUT_INTERNAL_TOKEN');
    if (!token.trim()) throw new Error('Missing checkout token');
    const response=await fetch(new URL('/internal/checkout/reconciliation',url),{method:'POST',redirect:'error',signal:AbortSignal.timeout(10000),
      headers:{'Content-Type':'application/json','x-checkout-token':token},body:JSON.stringify({order_id:s.order_id,customer_id:s.customer_id})});
    const body: unknown=await response.json();
    if (!response.ok || !body || typeof body!=='object' || !('order_id' in body) || body.order_id!==s.order_id ||
      !('customer_id' in body) || body.customer_id!==s.customer_id || !('attempts' in body) || !Array.isArray(body.attempts)) throw new Error('Invalid reconciliation evidence');
    const attempts: ReconciliationAttempt[]=[];
    for (const value of body.attempts as unknown[]) {
      if (!value || typeof value!=='object' || !('request_id' in value) || !('provider_ref' in value) || !('method' in value) ||
        !('status' in value) || !('charges' in value))throw new Error('Invalid reconciliation attempt');
      const a=value;
      if(typeof a.request_id!=='string' || typeof a.provider_ref!=='string' || typeof a.method!=='string' ||
        (a.status!=='PAID' && a.status!=='UNPAID' && a.status!=='UNKNOWN') || !Array.isArray(a.charges))throw new Error('Invalid reconciliation attempt');
      const charges: ReconciliationAttempt['charges']=[];
      for (const charge of a.charges as unknown[]) {
        if (!charge || typeof charge!=='object' || !('transaction_id' in charge) || !('amount' in charge) || !('paid_at' in charge) ||
          typeof charge.transaction_id!=='string' || typeof charge.amount!=='number' || !Number.isSafeInteger(charge.amount) || charge.amount<=0 ||
          typeof charge.paid_at!=='string' || !Number.isFinite(Date.parse(charge.paid_at))) throw new Error('Invalid charge');
        charges.push({transaction_id:charge.transaction_id,amount:charge.amount,paid_at:charge.paid_at});
      }
      attempts.push({request_id:a.request_id,provider_ref:a.provider_ref,method:a.method,status:a.status,charges});
    }
    const retry='retry_after_seconds' in body ? body.retry_after_seconds:undefined;
    if(retry!==undefined && (typeof retry!=='number' || !Number.isSafeInteger(retry) || retry<0))throw new Error('Invalid retry interval');
    return {attempts,retry_after_seconds:retry};
  }

  private async decide(tx:EntityManager,s:CheckoutSession,c:ReconciliationCase) {
    const now=Date.now();
    const charges=c.evidence.flatMap(a=>a.charges.map(charge=>({...charge,provider:a.method,request_id:a.request_id})));
    if((s.phase==='HANDOFF' || s.phase==='NOTIFYING') && s.handoff){c.state='SEND';return;}
    const correct=charges.find(a=>a.amount===s.quote.total_amount && Date.parse(a.paid_at)>=Math.floor(s.created_at.getTime()/1000)*1000 && Date.parse(a.paid_at)<s.expires_at.getTime());
    if (s.phase==='SENT') {
      const paid=charges.find(charge=>charge.transaction_id===c.accepted_transaction_id && charge.provider===c.accepted_provider) ??
        charges.find(charge=>charge.request_id===s.receipt?.request_id && charge.amount===s.quote.total_amount);
      if(paid){c.accepted_transaction_id=paid.transaction_id;c.accepted_provider=paid.provider;}
      for (const charge of charges) if (paid && (charge.transaction_id!==paid.transaction_id || charge.provider!==paid.provider)) await this.refund(tx,s,charge);
      c.state='RESOLVED';return;
    }
    if(s.phase==='CANCELLED'){for(const charge of charges)await this.refund(tx,s,charge);c.state='RESOLVED';return;}
    const allKnown=c.evidence.length>0 && c.evidence.every(a=>a.status!=='UNKNOWN') && s.expires_at.getTime()<=now;
    const timelyResponse=c.response==='ACCEPT' && c.customer_response_at && c.first_contact_at &&
      c.customer_response_at.getTime()<=c.first_contact_at.getTime()+600000;
    const contactExpired=c.first_contact_at && now>=c.first_contact_at.getTime()+600000;
    let cancel=allKnown && !correct;
    if(correct && (c.response==='DECLINE' || (contactExpired && !timelyResponse)))cancel=true;
    if(correct && !cancel){
      if(now>s.expires_at.getTime()+300000 && !timelyResponse){c.state='CONTACT';return;}
      try {priceCheckoutItems(s.restaurant_id,s.selection.items,await this.sources.menu(s.restaurant_id));}
      catch(error:unknown){if(error instanceof UnprocessableEntityException)cancel=true;else{this.logger.error('Availability check failed',{cause:error});return;}}
      if(!cancel && Date.now()>s.expires_at.getTime()+300000 && !timelyResponse){c.state='CONTACT';return;}
      if(!cancel){
        c.accepted_transaction_id=correct.transaction_id;c.accepted_provider=correct.provider;
        let current=await this.sessions.advanceInTransaction(tx,s,{phase:'COMMITTING',receipt:{status:'PAID',order_id:s.order_id,customer_id:s.customer_id,
          payment_method:correct.provider as 'MOMO'|'VNPAY'|'WALLET',amount:correct.amount,request_id:correct.request_id,paid_at:correct.paid_at,transaction_ref:correct.transaction_id}});
        if(current.quote.points_used)await this.remote.points({action:'COMMIT',order_id:s.order_id,customer_id:s.customer_id,points:s.quote.points_used});
        current=await this.sessions.advanceInTransaction(tx,current,{phase:'HANDOFF',handoff:current.handoff??handoffOrder(current)});
        if(!current.handoff)throw new Error('Missing handoff');
        for(const charge of charges)if(charge.transaction_id!==correct.transaction_id)await this.refund(tx,s,charge);
        c.state='SEND';return;
      }
    }
    if(cancel){
      if(s.quote.points_used){
        const result=await this.remote.points({action:'RESTORE',order_id:s.order_id,customer_id:s.customer_id,points:s.quote.points_used});
        if(result.status!=='RELEASED' && result.status!=='INSUFFICIENT'){c.state='INCIDENT';return;}
      }
      await this.sessions.advanceInTransaction(tx,s,{phase:'CANCELLED',reason:'RECONCILED_CANCELLED'});
      for(const charge of charges)await this.refund(tx,s,charge);
      c.state='RESOLVED';
    }
  }

  private refund(tx:EntityManager,s:CheckoutSession,charge:{provider:string;transaction_id:string;amount:number}) {
    return tx.query(`INSERT INTO schema_order.t_checkout_refund(order_id,provider,transaction_id,amount)
      VALUES($1,$2,$3,$4) ON CONFLICT(provider,transaction_id) DO NOTHING`,[s.order_id,charge.provider,charge.transaction_id,charge.amount]);
  }
}
