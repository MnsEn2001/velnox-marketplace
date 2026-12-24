import {useEffect,useRef,useState} from "react";
import {Button} from "../components/ui/button";
import {Badge} from "../components/ui/badge";
import {useLanguage} from "../lib/i18n";
import {decodeSupport,supportReasons,type SupportData,type SupportAction,type SupportKind,type SupportReason} from "../lib/primary-order-support";
import {orderId} from "../lib/primary-orders";
import {ClipboardList,RefreshCw} from "lucide-react";

export function PrimaryOrderSupport({seller,owner,order}:{seller:boolean;owner:string;order:string}){
 const {lang}=useLanguage(),tr=(th:string,en:string)=>lang==="th"?th:en;
 const [data,setData]=useState<SupportData|null>(null),[busy,setBusy]=useState(true),[error,setError]=useState(""),[notice,setNotice]=useState("");
 const [kind,setKind]=useState<SupportKind|null>(null),[reason,setReason]=useState<SupportReason|"">("");
 const active=useRef<AbortController|null>(null),lock=useRef(false);
 const path=(seller?"/api/auth/provisional-seller":"/api/auth/provisional/commerce")+"/order-support/"+order;
 async function request(action?:SupportAction){
  if(lock.current||!orderId(owner)||!orderId(order))return;
  lock.current=true;active.current?.abort();const controller=new AbortController();active.current=controller;
  setBusy(true);setError("");setNotice("");
  try{
   const r=await fetch(path,{method:action?"POST":"GET",headers:{"X-Velnox-Support-Owner":owner,...(action?{"Content-Type":"application/json"}:{})},
    body:action?JSON.stringify(action):undefined,credentials:"same-origin",cache:"no-store",redirect:"error",signal:AbortSignal.any([controller.signal,AbortSignal.timeout(15000)])});
   const raw=await r.json().catch(()=>null);if(controller.signal.aborted)return;
   const checked=r.ok?decodeSupport(raw,owner,order):null;
   if(!checked){setData(null);setError(r.status===409?tr("สถานะคำขอเปลี่ยนแล้ว กรุณารีเฟรช","Request changed. Refresh to retry."):tr("ไม่สามารถยืนยันคำขอได้ กรุณารีเฟรชก่อนลองใหม่","Could not confirm the request. Refresh before retrying."));return;}
   setData(checked);setKind(null);setReason("");
   if(action)setNotice(tr("บันทึกคำขอแล้ว","Request saved."));
  }catch{if(!controller.signal.aborted){setData(null);setError(tr("ไม่สามารถยืนยันคำขอได้ กรุณารีเฟรชก่อนลองใหม่","Could not confirm the request. Refresh before retrying."));}}
  finally{if(!controller.signal.aborted){setBusy(false);lock.current=false;}}
 }
 useEffect(()=>{lock.current=false;setData(null);setKind(null);setReason("");void request();return()=>{active.current?.abort();lock.current=false;};},[seller,owner,order]);
 const reasonLabel=(r:SupportReason)=>({ordered_by_mistake:tr("สั่งซื้อผิด","Ordered by mistake"),changed_mind:tr("เปลี่ยนใจ","Changed my mind"),delivery_issue:tr("ปัญหาการจัดส่ง","Delivery issue"),damaged:tr("สินค้าเสียหาย","Damaged item"),wrong_item:tr("ได้รับสินค้าไม่ตรง","Wrong item"),other:tr("เหตุผลอื่น","Other")})[r];
 const kindLabel=(k:SupportKind)=>k==="cancel"?tr("คำขอยกเลิก","Cancellation request"):tr("คำขอคืนสินค้า","Return request");
 return <section aria-label={tr("คำขอเกี่ยวกับคำสั่งซื้อ","Order support requests")} className="mt-5 border-t pt-4 space-y-3">
  <div className="flex justify-between gap-2 items-center"><h2 className="font-semibold flex gap-2 items-center"><ClipboardList className="size-4"/>{tr("คำขอเกี่ยวกับคำสั่งซื้อ","Order support requests")}</h2><Button size="sm" variant="outline" disabled={busy} onClick={()=>void request()}><RefreshCw className="size-4"/>{tr("รีเฟรช","Refresh")}</Button></div>
  <p className="rounded-lg bg-slate-50 p-3 text-xs text-slate-700">{tr("บันทึกคำขอและให้ร้านค้ารับทราบเท่านั้น ไม่ยกเลิกคำสั่งซื้อ ไม่คืนเงิน และไม่สร้างการจัดส่งกลับอัตโนมัติ","Records a request and seller acknowledgement only. It does not cancel an order, refund payment, or arrange return shipping.")}</p>
  {busy&&!data&&<p aria-busy="true" className="text-sm">{tr("กำลังโหลดคำขอ","Loading requests")}</p>}
  {error&&<p role="alert" className="text-sm text-red-700">{error}</p>}{notice&&<p role="status" className="text-sm text-brand">{notice}</p>}
  {data&&data.items.length===0&&<p className="text-sm text-slate-500">{tr("ยังไม่มีคำขอ","No requests yet")}</p>}
  {data?.items.map(item=><div key={item.id} className="rounded-lg border p-3 space-y-2"><div className="flex flex-wrap gap-2 justify-between"><p className="font-medium text-sm">{kindLabel(item.kind)}</p><Badge variant="outline">{item.status==="requested"?tr("รอรับทราบ","Requested"):item.status==="acknowledged"?tr("ร้านค้ารับทราบแล้ว","Acknowledged"):tr("ถอนคำขอแล้ว","Withdrawn")}</Badge></div><p className="text-sm">{reasonLabel(item.reason)}</p><p className="text-xs text-slate-500">{new Date(item.updatedAt).toLocaleString(lang)}</p>{seller&&item.status==="requested"&&<Button size="sm" disabled={busy} onClick={()=>void request({action:"acknowledge",requestId:item.id})}>{tr("รับทราบคำขอ","Acknowledge request")}</Button>}{!seller&&item.status!=="withdrawn"&&<Button size="sm" variant="outline" disabled={busy} onClick={()=>void request({action:"withdraw",requestId:item.id})}>{tr("ถอนคำขอ","Withdraw request")}</Button>}</div>)}
  {!seller&&data&&(data.canCancel||data.canReturn)&&<div className="flex flex-wrap gap-2">{data.canCancel&&<Button variant="outline" disabled={busy} onClick={()=>{setKind("cancel");setReason("");}}>{tr("ขอยกเลิกคำสั่งซื้อ","Request cancellation")}</Button>}{data.canReturn&&<Button variant="outline" disabled={busy} onClick={()=>{setKind("return");setReason("");}}>{tr("ขอคืนสินค้า","Request return")}</Button>}</div>}
  {kind&&data&&<form className="rounded-lg border p-3 grid gap-2" onSubmit={e=>{e.preventDefault();if(reason)void request({action:"request",kind,reason})}}><p className="font-medium text-sm">{kindLabel(kind)}</p><label className="grid gap-1 text-sm">{tr("เลือกเหตุผล","Choose reason")}<select className="rounded-md border bg-white h-10 px-2" required value={reason} onChange={e=>setReason(e.target.value as SupportReason|"")}><option value="">{tr("เลือกเหตุผล","Choose reason")}</option>{supportReasons.map(r=><option key={r} value={r}>{reasonLabel(r)}</option>)}</select></label><Button type="submit" disabled={!reason||busy}>{tr("ส่งคำขอ","Submit request")}</Button><Button type="button" variant="ghost" disabled={busy} onClick={()=>{setKind(null);setReason("");}}>{tr("ปิด","Close")}</Button></form>}
 </section>;
}
