'use client';
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { apiClient } from '@/lib/api-client';
import { ReviewCasePanel } from '@/features/admin/components/review-case-panel';
import { stateLabels, type ReviewSummary } from '@/features/admin/reconciliation';
const filters=['ALL','OPEN','CONTACT','REFUNDS','INCIDENT','RESOLVED'];
export function ReconciliationQueue() {
  const [opened,setOpened]=useState(false);
  const [state,setState]=useState('ALL');
  const [page,setPage]=useState(1);
  const [search,setSearch]=useState('');
  const [id,setId]=useState('');
  const list=useQuery({queryKey:['admin-reconciliation',state,search,page],enabled:opened,
    queryFn:()=>apiClient<ReviewSummary[]>('/orders/admin/reconciliation',{params:{state,search,page:String(page)}})});
  return <section className="rounded-xl border border-zinc-700 bg-zinc-900/60 p-4 text-zinc-100">
    <button type="button" aria-expanded={opened} className="font-semibold underline underline-offset-4" onClick={()=>setOpened(!opened)}>Đối soát thanh toán</button>
    {opened&&<div className="mt-4 grid gap-4">
      <div className="flex flex-wrap gap-3"><label>Trạng thái <select className="bg-zinc-800 p-2" value={state} onChange={e=>{setState(e.target.value);setPage(1);}}>
      {filters.map(f=><option value={f} key={f}>{f==='ALL'?'Tất cả':f==='REFUNDS'?'Khoản cần hoàn':stateLabels[f]}</option>)}</select></label>
      <label>Tìm đơn hoặc mã tham chiếu <input maxLength={128} className="bg-zinc-800 p-2" value={search} onChange={e=>{setSearch(e.target.value);setPage(1);}}/></label>
      <button onClick={()=>void list.refetch()}>Làm mới danh sách</button></div>
      {list.isError&&<p role="alert">{list.error.message}</p>}{list.isLoading&&<p>Đang tải ca…</p>}
      {list.data?.length===0&&<p>Không có ca khớp bộ lọc.</p>}
      <ul className="divide-y divide-zinc-700">{list.data?.map(c=><li key={c.order_id}><button className="w-full py-3 text-left break-all" onClick={()=>setId(c.order_id)}>
        {stateLabels[c.state]??c.state} · {c.total.toLocaleString('vi-VN')}đ · {c.order_id}<span className="block text-sm text-zinc-300">{c.owner_id?'Phụ trách '+c.owner_id:'Chưa nhận ca'}</span>
      </button></li>)}</ul>
      <div className="flex gap-4"><button disabled={page===1} onClick={()=>setPage(page-1)}>Trang trước</button><span>Trang {page}</span>
      <button disabled={list.data?.length!==25} onClick={()=>setPage(page+1)}>Trang sau</button></div>
      {id&&<ReviewCasePanel key={id} id={id} close={()=>setId('')} onChanged={()=>void list.refetch()}/>}
    </div>}
  </section>;
}
