import {useEffect,useRef,useState} from "react";
import {RefreshCw,Search,ChevronRight,ClipboardList,X} from "lucide-react";
import {Button} from "../components/ui/button";
import {canViewCenterQaOverview} from "./CenterQaOverview";
import {CenterQueueControls,useCenterQueueWindow} from "./CenterQueueControls";
import {safeCenterOrderSupport,type CenterOrderSupportQueue as Queue} from "../../cloudflare/center-order-support.mjs";
const reasons:Record<string,[string,string]>={ordered_by_mistake:["สั่งผิด","Ordered by mistake"],changed_mind:["เปลี่ยนใจ","Changed mind"],delivery_issue:["ปัญหาจัดส่ง","Delivery issue"],damaged:["สินค้าเสียหาย","Damaged"],wrong_item:["สินค้าไม่ตรง","Wrong item"],other:["เหตุผลอื่น","Other"]};
const states:Record<string,[string,string]>={requested:["รอร้านรับทราบ","Awaiting seller"],acknowledged:["ร้านรับทราบแล้ว","Acknowledged"],withdrawn:["ผู้ซื้อถอนคำขอ","Withdrawn"]};
export default function CenterPrimaryOrderSupport({role,sessionId,thai,onExpired}:{role:string;sessionId:string;thai:boolean;onExpired:(value:null)=>void}){
 const [retry,setRetry]=useState(0);
 const [state,setState]=useState<{actor:string;queue?:Queue;error?:boolean;loadedAt?:number}|null>(null);
 const [filter,setFilter]=useState("all"),[kind,setKind]=useState("all"),[query,setQuery]=useState(""),[selected,setSelected]=useState<string|null>(null);
 const detail=useRef<HTMLDivElement>(null),list=useRef<HTMLUListElement>(null),oldestButton=useRef<HTMLButtonElement>(null),refreshButton=useRef<HTMLButtonElement>(null);
 const text=(a:string,b:string)=>thai?a:b,language=thai?0:1;
 const allowed=canViewCenterQaOverview(role);
 useEffect(()=>{
  if(!allowed)return;
  let active=true;const ctrl=new AbortController();
  setState(null);setSelected(null);
  const timeout=setTimeout(()=>ctrl.abort(),15000);
  (async()=>{try{
   const r=await fetch("/api/center-qa/order-support",{credentials:"same-origin",cache:"no-store",redirect:"error",headers:{Accept:"application/json","X-Velnox-Center-Actor":sessionId},signal:ctrl.signal});
   if(!active)return;
   if(r.status===401||r.status===403){onExpired(null);return;}
   const p=await r.json();
   const q=r.ok&&p.success===true?safeCenterOrderSupport(p.data,sessionId):null;
   if(active)setState(q?{actor:sessionId,queue:q,loadedAt:Date.now()}:{actor:sessionId,error:true});
  }catch{if(active)setState({actor:sessionId,error:true});}finally{clearTimeout(timeout);}})();
  return()=>{active=false;clearTimeout(timeout);ctrl.abort();};
 },[sessionId,retry,allowed,onExpired]);
 useEffect(()=>{if(selected){detail.current?.focus({preventScroll:true});detail.current?.scrollIntoView({block:"nearest"});}},[selected]);
 const current=state?.actor===sessionId?state:null;
 const rows=current?.queue?.items??[];
 const normalized=query.trim().toLocaleLowerCase();
 const filtered=rows.filter(row=>(filter==="all"||filter===row.status)&&(kind==="all"||kind===row.kind)&&[row.orderNumber,row.shopName,row.id,...reasons[row.reason]].some(part=>part.toLocaleLowerCase().includes(normalized)));
 const window=useCenterQueueWindow(filtered,row=>row.status==="requested");
 const awaiting=rows.filter(row=>row.status==="requested").sort((a,b)=>Date.parse(a.createdAt)-Date.parse(b.createdAt)||a.id.localeCompare(b.id));
 if(!allowed)return null;
 const item=window.visible.find(row=>row.id===selected);
 const statusTone=(status:string)=>status==="requested"?"bg-amber-50 text-amber-800":status==="acknowledged"?"bg-accent text-emerald-800":"bg-muted text-slate-600";
 const statusLabel=(value:string)=>value==="all"?text("ทั้งหมด","All"):states[value][language];
 const kindLabel=(value:string)=>value==="cancel"?text("ยกเลิก","Cancellation"):text("คืนสินค้า","Return");
 const stamp=(value:string)=>new Date(value).toLocaleString(thai?"th-TH":"en-US");
 const resetFilters=()=>{setFilter("all");setKind("all");setQuery("");setSelected(null);window.reset();};
 const openOldest=()=>{
  const row=awaiting[0];if(!row)return;
  setFilter("requested");setKind("all");setQuery("");window.setSort("priority");
  setSelected(row.id);
  if(selected===row.id){detail.current?.focus({preventScroll:true});detail.current?.scrollIntoView({block:"nearest"});}
 };
 const closeDetail=()=>{
  const btn=selected?list.current?.querySelector<HTMLButtonElement>('button[data-request-ref="'+selected+'"]'):null;
  setSelected(null);
  if(btn)btn.focus();else if(oldestButton.current&&!oldestButton.current.disabled)oldestButton.current.focus();else refreshButton.current?.focus();
 };
 return <section className="rounded-squircle-lg border bg-card p-3 sm:p-5 text-sm space-y-4" aria-label={text("คำขอหลังการขาย","Order support requests")}>
  <div className="flex items-center justify-between gap-2"><h2 className="flex items-center gap-1.5 font-semibold"><ClipboardList className="size-5 text-brand-strong" aria-hidden/>{text("คำขอหลังการขาย","Order support requests")}</h2>
  <Button variant="outline" type="button" className="min-h-11 rounded-squircle" disabled={!current} ref={refreshButton} onClick={()=>setRetry(n=>n+1)} aria-label={text("รีเฟรชคำขอ","Refresh requests")}><RefreshCw className="size-4" aria-hidden/><span className="hidden sm:inline">{text("รีเฟรช","Refresh")}</span></Button></div>
  <p className="text-xs text-slate-500">{text("คำขอยกเลิกและคืนสินค้าจากบัญชีตลาด (Stripe Sandbox) อ่านอย่างเดียว ไม่ได้คืนเงินหรือเปลี่ยนสถานะคำสั่งซื้อ","Marketplace requests (Stripe Sandbox). Read only; no refund or order status change.")}</p>
  {!current?<p role="status">{text("กำลังอ่านคำขอ","Loading requests")}</p>:current.error?<p role="alert" className="rounded-squircle bg-red-50 p-3 text-red-700">{text("อ่านคำขอไม่สำเร็จ ลองใหม่","Unable to load requests. Try again.")}</p>:<>
   {current.queue?.hasMore&&<p className="rounded-squircle bg-amber-50 p-3 text-xs text-amber-800">{text("แสดง 100 รายการล่าสุดจากรายการทั้งหมด ตัวกรองทำงานเฉพาะรายการที่โหลด","Showing the latest 100 requests. Filters apply only to loaded requests.")}</p>}
   {current.loadedAt!==undefined&&<p className="text-xs text-muted-foreground">{text("อ่านรายการล่าสุดเมื่อ","Queue fetched at")} <time dateTime={new Date(current.loadedAt).toISOString()}>{stamp(new Date(current.loadedAt).toISOString())}</time></p>}
   <div className="flex flex-col sm:flex-row sm:items-center gap-3 rounded-squircle border bg-background p-3" aria-label={text("คำขอรอร้านรับทราบในรายการที่โหลด","Awaiting seller in loaded queue")}>
    <div className="min-w-0 flex-1"><p className="font-semibold">{text("คำขอรอร้านรับทราบ","Awaiting seller acknowledgement")}: <span className="tabular-nums">{awaiting.length}</span></p><p className="mt-1 text-xs text-muted-foreground">{awaiting.length?<>{text("เก่าสุดสร้างเมื่อ","Oldest created at")} <time dateTime={awaiting[0].createdAt}>{stamp(awaiting[0].createdAt)}</time></>:text("ไม่มีคำขอรอร้านรับทราบในรายการที่โหลด","No requests await the seller in the loaded list.")}</p></div>
    <Button type="button" variant="outline" ref={oldestButton} className="min-h-11 rounded-squircle h-auto whitespace-normal" disabled={!awaiting.length} onClick={openOldest}>{text("ดูคำขอรอร้านเก่าสุด","View oldest awaiting seller")}<ChevronRight className="size-4 shrink-0" aria-hidden/></Button>
   </div>
   <div className="grid grid-cols-2 sm:grid-cols-4 gap-2" aria-label={text("กรองตามสถานะคำขอ","Filter requests by state")}>
    {["all","requested","acknowledged","withdrawn"].map(value=><button key={value} type="button" aria-pressed={filter===value} onClick={()=>{setSelected(null);setFilter(value);window.reset();}} className={"min-h-16 min-w-0 rounded-squircle border p-2.5 text-left "+(filter===value?"border-brand bg-accent text-emerald-900":"bg-white hover:bg-muted")}><span className="block text-xs leading-5">{statusLabel(value)}</span><span className="block text-xl leading-7 font-semibold tabular-nums">{value==="all"?rows.length:rows.filter(row=>row.status===value).length}</span></button>)}
   </div>
   <div className="flex flex-col sm:flex-row sm:items-end gap-2">
    <label className="min-w-0 flex-1 grid gap-1 text-xs font-medium">{text("ค้นหาเลขคำสั่งซื้อหรือร้านค้า","Find an order or shop")}<span className="relative"><Search className="absolute left-3 top-3.5 size-4 text-slate-500" aria-hidden/><input type="search" className="min-h-11 w-full rounded-squircle border bg-white pl-9 pr-3 text-sm font-normal focus-visible:outline-brand" placeholder={text("เลขคำสั่งซื้อ / ชื่อร้านค้า","Order number / shop name")} value={query} onChange={e=>{setSelected(null);setQuery(e.target.value);window.reset();}}/></span></label>
    <label className="min-w-0 grid gap-1 text-xs font-medium">{text("ประเภทคำขอ","Request type")}<select className="min-h-11 rounded-squircle border bg-white px-3 text-sm font-normal" value={kind} onChange={e=>{setSelected(null);setKind(e.target.value);window.reset();}}><option value="all">{text("ทุกประเภท","All types")}</option><option value="cancel">{text("ยกเลิก","Cancellation")}</option><option value="return">{text("คืนสินค้า","Return")}</option></select></label>
    <Button variant="ghost" type="button" className="min-h-11 rounded-squircle" onClick={resetFilters}>{text("ล้างตัวกรอง","Clear filters")}</Button>
   </div>
   <CenterQueueControls window={window} thai={thai} onChange={()=>setSelected(null)}/>
   <p role="status" className="text-xs text-muted-foreground">{text("กำลังแสดง","Showing")} {window.start}–{window.end} {text("จาก","of")} {filtered.length} {text("คำขอที่ตรงตัวกรอง จากที่โหลด","matching requests of the loaded")} {rows.length}</p>
   <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
   <div className="min-w-0">{filtered.length?<ul ref={list} className="space-y-2 max-h-[32rem] overflow-auto">{window.visible.map(i=><li key={i.id}>
    <button type="button" data-request-ref={i.id} aria-pressed={selected===i.id} onClick={()=>setSelected(i.id)} className={"min-h-16 w-full rounded-squircle border p-3 text-left break-words "+(selected===i.id?"border-brand bg-accent/50":"bg-white hover:bg-muted")}>
     <span className="flex flex-wrap items-start justify-between gap-2"><span className="font-semibold break-all">{i.orderNumber}</span><span className={"rounded-squircle-xs px-2 py-0.5 text-xs "+statusTone(i.status)}>{states[i.status][language]}</span></span>
     <span className="mt-1 block">{i.shopName} · {kindLabel(i.kind)}</span>
     <span className="mt-1 flex gap-2 items-center text-xs text-slate-500"><span className="flex-1 min-w-0">{reasons[i.reason][language]} · <time dateTime={i.updatedAt}>{stamp(i.updatedAt)}</time></span><ChevronRight className="size-4 shrink-0" aria-hidden/></span>
    </button></li>)}</ul>:<div className="rounded-squircle border border-dashed bg-muted/40 py-6 px-3 text-center text-slate-500">{rows.length?text("ไม่พบคำขอที่ตรงกับตัวกรอง","No matching requests."):text("ยังไม่มีคำขอ","No requests yet.")}</div>}</div>
   {item?<div ref={detail} tabIndex={-1} className="rounded-squircle border bg-background p-4 min-w-0 outline-brand scroll-mt-36" aria-label={text("รายละเอียดคำขอ","Request details")}>
   <div className="flex items-center justify-between gap-2 mb-3"><h3 className="font-semibold">{text("รายละเอียดคำขอ","Request details")}</h3><Button type="button" variant="ghost" className="min-h-11 min-w-11 rounded-squircle px-2" onClick={closeDetail} aria-label={text("ปิดรายละเอียดคำขอ","Close request details")}><X className="size-4" aria-hidden/></Button></div>
    <p className="mb-3 text-xs text-muted-foreground">{text("รหัสคำขอเต็ม","Full request reference")}: <span className="select-all break-all font-mono">{item.id}</span></p>
    <dl className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)] gap-y-3 gap-x-2 break-words">
     <dt className="text-muted-foreground">{text("เลขคำสั่งซื้อ","Order number")}</dt><dd className="break-all font-semibold">{item.orderNumber}</dd>
     <dt className="text-muted-foreground">{text("ร้านค้า","Shop")}</dt><dd>{item.shopName}</dd>
     <dt className="text-muted-foreground">{text("ประเภท","Type")}</dt><dd>{kindLabel(item.kind)}</dd>
     <dt className="text-muted-foreground">{text("เหตุผล","Reason")}</dt><dd>{reasons[item.reason][language]}</dd>
     <dt className="text-muted-foreground">{text("สถานะ","State")}</dt><dd>{states[item.status][language]}</dd>
     <dt className="text-muted-foreground">{text("สร้างเมื่อ","Created")}</dt><dd><time dateTime={item.createdAt}>{stamp(item.createdAt)}</time></dd>
     <dt className="text-muted-foreground">{text("อัปเดตล่าสุด","Last updated")}</dt><dd><time dateTime={item.updatedAt}>{stamp(item.updatedAt)}</time></dd>
    </dl>
    <p className="mt-4 rounded-squircle bg-muted p-3 text-xs text-slate-600">{text("ข้อมูลติดตามคำขอเท่านั้น ไม่สามารถอนุมัติคืนเงินจริงหรือเปลี่ยนสถานะออเดอร์จากหน้านี้","Tracking information only. This page does not approve refunds or alter order status.")}</p>
   </div>:<div className="hidden xl:flex flex-col items-center justify-center rounded-squircle border border-dashed bg-muted/40 p-6 text-sm text-slate-500"><ClipboardList className="mb-2 size-6 text-brand-strong" aria-hidden/>{text("เลือกคำขอเพื่อดูรายละเอียด","Select a request to view its details.")}</div>}
   </div>
  </>}
 </section>;
}
