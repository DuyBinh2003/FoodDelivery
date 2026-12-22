'use client';
import { useState, type FormEvent } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ApiError, apiClient } from '@/lib/api-client';
import { actionLabels, changedEvidence, stateLabels, type Action, type ReviewDetail } from '@/features/admin/reconciliation';

const fmt=(s:string)=>new Date(s).toLocaleString('vi-VN');
const money=(v:number|string)=>Number(v).toLocaleString('vi-VN')+'đ';
const field='rounded border border-zinc-600 bg-zinc-900 px-2 py-1.5';
export function ReviewCasePanel({id,close,onChanged}:{id:string;close:()=>void;onChanged:()=>void}) {
  const client=useQueryClient();
  const key=['admin-reconciliation-detail',id];
  const path='/orders/admin/reconciliation/'+id;
  const detail=useQuery({queryKey:key,queryFn:()=>apiClient<ReviewDetail>(path),staleTime:Infinity,refetchOnWindowFocus:false});
  const [action,setAction]=useState<Action>('CLAIM');
  const [outcome,setOutcome]=useState('PAID');
  const [busy,setBusy]=useState(false);
  const [notice,setNotice]=useState('');
  const [draft,setDraft]=useState<Record<string,string>>({});
  const [base,setBase]=useState<ReviewDetail|null>(null);
  const c=detail.data;
  if(!c)return <p role="status">{detail.isError?detail.error.message:'Đang tải hồ sơ…'}</p>;
  function set(name:string,value:string){setBase(b=>b??c??null);setDraft(d=>({...d,[name]:value}));}
  function input(name:string,label:string,type='text',required=true){return <label className="grid gap-1">{label}
    <input className={field} type={type} required={required} value={draft[name]??''}
    onChange={e=>set(name,e.target.value)} maxLength={name==='reason'?500:128} min={type==='number'?1:undefined} step={type==='datetime-local'?1:undefined}/></label>;}
  async function send(e:FormEvent,refresh=false) {
    e.preventDefault();if(!c||busy)return;
    const snapshot=base??c;setBusy(true);setNotice('');
    try {
      const data:Record<string,unknown>={kind:action,revision:snapshot.revision};
      const evidence=action==='EVIDENCE'||action==='CORRECT';
      const attempt=c.evidence.find(x=>x.request_id===(draft.request_id??c.evidence[0]?.request_id));
      if(evidence){data.request_id=attempt?.request_id;data.provider_ref=draft.provider_ref?.trim();}
      if(action==='EVIDENCE'){data.outcome=outcome;if(outcome==='PAID'){data.transaction_id=draft.transaction_id;data.amount=Number(draft.amount);}}
      if(action==='REPLY')data.outcome=outcome;
      if(action==='CONTACT')data.channel=draft.channel;
      if(action==='CONTACT'||action==='REPLY'||(action==='EVIDENCE'&&outcome==='PAID')){
        if(!refresh)data.occurred_at=new Date(draft.occurred_at).toISOString();
      }
      if(action.startsWith('REFUND_'))data.refund_id=draft.refund_id??c.refunds[0]?.id;
      if(action==='REFUND_PAID')data.refund_ref=draft.refund_ref;
      if(draft.reason)data.reason=draft.reason;
      const updated=await apiClient<ReviewDetail>(path+(refresh?'/refresh':'/actions'),{method:'POST',body:refresh?undefined:data,timeoutMs:45000});
      client.setQueryData(key,updated);onChanged();
      setNotice(refresh?changedEvidence(snapshot,updated):'Đã lưu thao tác.');
      if(!refresh){setDraft({});setBase(null);}else setBase(updated);
    }catch(err:unknown){
      if(err instanceof ApiError && err.status===409){
        try{const latest=await apiClient<ReviewDetail>(path);client.setQueryData(key,latest);setBase(latest);
          setNotice(err.message+' '+changedEvidence(snapshot,latest));}
        catch(readError:unknown){setNotice('Cần tải lại hồ sơ. '+(readError instanceof Error?readError.message:''));}
      }else setNotice(err instanceof Error?err.message:'Không xác định được kết quả thao tác.');
    }finally{setBusy(false);}
  }
  const evidence=action==='EVIDENCE'||action==='CORRECT';
  return <article className="grid gap-4 border-t border-zinc-600 pt-4">
    <header><h3 className="font-bold">Hồ sơ đối soát</h3><p className="break-all">{id} · {money(c.total)} · {stateLabels[c.state]??c.state}</p>
    <p>Phụ trách: {c.owner_id??'Chưa nhận ca'}</p><p>Hạn thanh toán: {fmt(c.expires_at)}</p>
    {c.first_contact_at&&<p>Hạn phản hồi: {fmt(new Date(Date.parse(c.first_contact_at)+600000).toISOString())}</p>}</header>
    <div className="flex gap-5"><button disabled={busy} onClick={e=>void send(e,true)}>Kiểm tra ngay</button><button onClick={close}>Đóng hồ sơ</button></div>
    <section><h4 className="font-semibold">Các lần thanh toán</h4>{c.evidence.length===0&&<p>Chưa có bằng chứng từ cổng.</p>}
    {c.evidence.map(a=><div className="my-2 break-all" key={a.request_id}><p>{a.method} · {a.provider_ref??a.request_id} · {stateLabels[a.status]}</p>
    {a.charges.map(x=><p key={x.transaction_id}>{x.transaction_id} · {money(x.amount)} · {fmt(x.paid_at)}</p>)}</div>)}</section>
    {c.refunds.length>0&&<section><h4 className="font-semibold">Hoàn về nguồn thanh toán ban đầu</h4>
    {c.refunds.map(r=><p key={r.id}>{r.provider} · {r.transaction_id} · {money(r.amount)} · {stateLabels[r.state]} {r.refund_ref}</p>)}</section>}
    <form className="grid gap-3 md:max-w-lg" onSubmit={e=>void send(e)}>
      <label className="grid gap-1">Thao tác<select className={field} value={action} onChange={e=>{const a=e.target.value as Action;setAction(a);setOutcome(a==='REPLY'?'ACCEPT':'PAID');setBase(c);}}>
      {Object.entries(actionLabels).filter(([a])=>!a.startsWith('REFUND_')||c.refunds.length).map(([a,label])=><option value={a} key={a}>{label}</option>)}</select></label>
      {evidence&&<><label>Lần thanh toán <select className={field} required value={draft.request_id??c.evidence[0]?.request_id??''} onChange={e=>set('request_id',e.target.value)}>
      {c.evidence.map(a=><option key={a.request_id} value={a.request_id}>{a.method} · {a.provider_ref??a.request_id}</option>)}</select></label>
      {input('provider_ref','Nhập mã tham chiếu đối chiếu trên cổng')}</>}
      {(action==='REPLY'||action==='EVIDENCE')&&<label>Kết quả <select className={field} value={outcome} onChange={e=>{setOutcome(e.target.value);setBase(c);}}>
      {(action==='REPLY'?[['ACCEPT','Khách đồng ý'],['DECLINE','Khách từ chối']]:[['PAID','Cổng xác nhận đã thu'],['UNPAID','Cổng xác nhận kết thúc và chưa thu']]).map(([k,l])=><option key={k} value={k}>{l}</option>)}</select></label>}
      {action==='CONTACT'&&input('channel','Kênh liên hệ')}
      {(action==='CONTACT'||action==='REPLY'||(action==='EVIDENCE'&&outcome==='PAID'))&&input('occurred_at',action==='CONTACT'?'Giờ thực tế đã liên hệ':action==='REPLY'?'Giờ khách phản hồi':'Giờ thu theo cổng (quy đổi sang giờ địa phương)','datetime-local')}
      {action==='EVIDENCE'&&outcome==='PAID'&&<>{input('transaction_id','Mã giao dịch thu')}{input('amount','Số tiền thực thu (đồng)','number')}</>}
      {action.startsWith('REFUND_')&&<label>Khoản hoàn <select className={field} value={draft.refund_id??c.refunds[0]?.id??''} onChange={e=>set('refund_id',e.target.value)}>
      {c.refunds.map(r=><option value={r.id} key={r.id}>{r.transaction_id} · {money(r.amount)} · {stateLabels[r.state]}</option>)}</select></label>}
      {action==='REFUND_PAID'&&input('refund_ref','Mã giao dịch hoàn đã xác minh')}
      {!['CLAIM','REFUND_START'].includes(action)&&input('reason','Căn cứ, lý do hoặc kết quả liên hệ')}
      <button disabled={busy} className="rounded bg-orange-500 p-2 font-semibold text-zinc-950">{busy?'Đang xử lý…':'Xác nhận thao tác'}</button>
    </form>
    {notice&&<p role="status" className="whitespace-pre-line text-amber-200">{notice}</p>}
    <details><summary>Lịch sử xử lý ({c.audit.length})</summary><ol className="space-y-2 py-2">{c.audit.map((log,i)=><li key={i} className="break-words">
      {log.at&&fmt(log.at)} · {actionLabels[log.kind as Action]??log.kind} · {log.actor} {log.channel} {log.reason} {log.outcome} {log.occurred_at&&fmt(log.occurred_at)} {log.transaction_id} {log.refund_ref}</li>)}</ol></details>
  </article>;
}
