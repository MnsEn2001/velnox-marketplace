import {useCallback,useEffect,useRef,useState,type FormEvent} from "react";
import {Link} from "react-router";
import {RefreshCw,LifeBuoy,Search,ChevronRight,X} from "lucide-react";
import {Button} from "../components/ui/button";
import {useAuth} from "../hooks/use-auth";
import {useLanguage} from "../lib/i18n";
import {safeCustomerSupport,safeCustomerSupportBody,safeCenterSupport,safeCenterSupportBody,type BuyerSupport,type BuyerSupportAction,type CenterSupportAction,type CenterSupportQueue,type SupportTicket,type SupportCategory,type SupportState} from "../../cloudflare/customer-support.mjs";
import {canViewCenterQaOverview} from "./CenterQaOverview";
import {CenterQueueControls,useCenterQueueWindow} from "./CenterQueueControls";
import {AlertDialog,AlertDialogAction,AlertDialogCancel,AlertDialogContent,AlertDialogDescription,AlertDialogFooter,AlertDialogHeader,AlertDialogTitle,AlertDialogTrigger} from "../components/ui/alert-dialog";
const categories:Record<SupportCategory,[string,string]>={account:["บัญชี","Account"],shopping:["การซื้อสินค้า","Shopping"],payment:["การชำระเงิน","Payment"],delivery:["การจัดส่ง","Delivery"],other:["อื่น ๆ","Other"]};
const states:Record<SupportState,[string,string]>={open:["ส่งคำร้องแล้ว","Submitted"],acknowledged:["เจ้าหน้าที่รับทราบ","Acknowledged"],withdrawn:["ถอนคำร้องแล้ว","Withdrawn"],closed:["ปิดคำร้องแล้ว","Closed"]};
const txt=(thai:boolean,a:string,b:string)=>thai?a:b;
const textArea="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand resize-y";
function statusText(code:number,thai:boolean){return code===401||code===403?txt(thai,"กรุณาเข้าสู่ระบบอีกครั้ง","Please sign in again"):code===429?txt(thai,"ส่งคำร้องได้สูงสุด 5 ครั้งต่อวัน และเปิดได้ 3 คำร้องพร้อมกัน","Up to five submissions per day and three open tickets"):code===409?txt(thai,"คำร้องมีการเปลี่ยนแปลง กรุณารีเฟรช","Ticket changed. Please refresh."):txt(thai,"ไม่สามารถดำเนินการได้ กรุณาลองอีกครั้ง","Unable to complete request. Try again.");}
function useGuardedRequest(){
 const active=useRef<AbortController|null>(null),mounted=useRef(false);
 useEffect(()=>{mounted.current=true;return()=>{mounted.current=false;active.current?.abort();active.current=null;};},[]);
 const request=useCallback(async (url:string,headers:Record<string,string>,body?:unknown)=>{
  if(!mounted.current||active.current)return null;
  const controller=new AbortController();active.current=controller;
  const timeout=setTimeout(()=>controller.abort(),15000);
  try{const r=await fetch(url,{credentials:"same-origin",cache:"no-store",redirect:"error",method:body===undefined?"GET":"POST",headers:{Accept:"application/json",...headers,...(body===undefined?{}:{"Content-Type":"application/json"})},body:body===undefined?undefined:JSON.stringify(body),signal:controller.signal});
   const p=await r.json().catch(()=>null);if(!mounted.current||active.current!==controller)return null;return {status:r.status,value:r.ok&&p?.success===true?p.data:null};
  }catch{return mounted.current&&active.current===controller?{status:503,value:null}:null;}
  finally{clearTimeout(timeout);if(active.current===controller)active.current=null;}
 },[]);
 return request;
}
function TicketRow({ticket,thai,children}:{ticket:SupportTicket;thai:boolean;children?:React.ReactNode}){
 const l=thai?0:1;
 return <article className="rounded-lg border p-3 min-w-0 break-words"><div className="flex flex-wrap items-center justify-between gap-2"><p className="font-semibold">{categories[ticket.category][l]}</p><span className="rounded-full bg-slate-100 px-2 py-1 text-xs">{states[ticket.state][l]}</span></div><p className="mt-2 whitespace-pre-wrap [overflow-wrap:anywhere]">{ticket.description}</p><p className="mt-1 text-xs text-slate-500">{ticket.id.slice(0,8)} · {new Date(ticket.updatedAt).toLocaleString(thai?"th-TH":"en-US")}</p>{ticket.response!==null&&<div className="mt-2 rounded-lg bg-slate-50 p-2"><p className="text-xs font-medium">{txt(thai,"คำตอบจากเจ้าหน้าที่","Support reply")}</p><p className="whitespace-pre-wrap [overflow-wrap:anywhere]">{ticket.response}</p></div>}{children}</article>;
}
function BuyerTicketForm({owner,thai}:{owner:string;thai:boolean}){
 const request=useGuardedRequest(),[data,setData]=useState<BuyerSupport|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState(""),[category,setCategory]=useState<SupportCategory>("account"),[description,setDescription]=useState("");
 const retry=useRef<{fingerprint:string,id:string}|null>(null),working=useRef(false);
 const tr=(a:string,b:string)=>txt(thai,a,b);
 const load=useCallback(async (body?:BuyerSupportAction)=>{
  if(working.current)return;working.current=true;setBusy(true);setError("");
  try{const r=await request("/api/auth/provisional/customer-support",{"X-Velnox-Support-Owner":owner},body);if(!r)return;
   const next=safeCustomerSupport(r.value,owner);if(!next){if(r.status===401||r.status===403||r.status===200)setData(null);setError(statusText(r.status,thai));return;}
   setData(next);if(body?.action==="submit"){setDescription("");retry.current=null;}
  }finally{working.current=false;setBusy(false);}
 },[owner,thai,request]);
 useEffect(()=>{void load();},[load]);
 function submit(e:FormEvent){e.preventDefault();const text=description.trim(),fingerprint=category+"\n"+text;
  if(!retry.current||retry.current.fingerprint!==fingerprint)retry.current={fingerprint,id:crypto.randomUUID()};
  const b=safeCustomerSupportBody({action:"submit",clientId:retry.current.id,category,description:text});if(b)void load(b);else setError(tr("กรุณากรอกข้อความ 10–500 ตัวอักษรในบรรทัดเดียว","Enter 10–500 characters on one line."));
 }
 return <div className="mt-3 space-y-4 text-sm"><div className="flex flex-wrap items-center justify-between gap-2"><h3 className="font-semibold">{tr("ส่งคำร้องให้ฝ่ายช่วยเหลือ","Submit a support ticket")}</h3><Button type="button" variant="outline" size="sm" disabled={busy} onClick={()=>void load()}><RefreshCw className="size-4" aria-hidden/>{tr("รีเฟรช","Refresh")}</Button></div>
 <form className="grid gap-2" onSubmit={submit}><label className="font-medium" htmlFor="support-category">{tr("หัวข้อ","Category")}</label><select id="support-category" className="rounded-lg border p-2 bg-white" value={category} disabled={!data||busy} onChange={e=>setCategory(e.target.value as SupportCategory)}>{Object.entries(categories).map(([key,v])=><option key={key} value={key}>{v[thai?0:1]}</option>)}</select>
 <label className="font-medium" htmlFor="support-description">{tr("อธิบายปัญหา","Describe the issue")}</label><textarea id="support-description" className={textArea} rows={4} maxLength={500} required minLength={10} value={description} onChange={e=>setDescription(e.target.value)} disabled={!data||busy}/>
 <p className="text-xs text-slate-500">{tr("10–500 ตัวอักษรในบรรทัดเดียว ไม่ต้องใส่รหัสผ่าน ข้อมูลบัตร หรือข้อมูลส่วนตัวที่ไม่จำเป็น","10–500 characters on one line. Do not include passwords, card data, or unnecessary personal information.")}</p>
 <Button disabled={!data||busy||description.trim().length<10} type="submit">{tr("ส่งคำร้อง","Submit ticket")}</Button></form>
 {error&&<p role="alert" className="text-sm text-red-700">{error}</p>}
 <h3 className="font-medium">{tr("คำร้องของฉัน (ล่าสุด 30 รายการ)","My tickets (latest 30)")}</h3>{busy&&!data?<p role="status">{tr("กำลังโหลด","Loading")}</p>:data?.items.length?<div className="space-y-2">{data.items.map(t=><TicketRow key={t.id} ticket={t} thai={thai}>{["open","acknowledged"].includes(t.state)&&<Button className="mt-2" type="button" variant="outline" size="sm" disabled={busy} onClick={()=>void load({action:"withdraw",ticketId:t.id})}>{tr("ถอนคำร้อง","Withdraw ticket")}</Button>}</TicketRow>)}</div>:data?<p className="text-slate-500">{tr("ยังไม่มีคำร้อง","No tickets yet.")}</p>:null}
 </div>;
}
export default function CustomerSupportPanel(){
 const {user,isLoading}=useAuth(),{lang}=useLanguage(),thai=lang==="th";
 if(isLoading)return <p className="mt-3 text-sm" role="status">{txt(thai,"กำลังอ่านบัญชี","Loading account")}</p>;
 if(user?.accountType!=="marketplace")return <Button asChild className="mt-3"><Link to="/auth">{txt(thai,"เข้าสู่ระบบเพื่อส่งคำร้อง","Sign in to submit a ticket")}</Link></Button>;
 return <BuyerTicketForm key={user.id} owner={user.id} thai={thai}/>;
}
export function CenterCustomerSupportPanel({role,sessionId,thai,onExpired}:{role:string;sessionId:string;thai:boolean;onExpired:(v:null)=>void}){
 const request=useGuardedRequest(),[queue,setQueue]=useState<CenterSupportQueue|null>(null),[ticket,setTicket]=useState<SupportTicket|null>(null),[reply,setReply]=useState(""),[busy,setBusy]=useState(false),[error,setError]=useState(""),[confirmed,setConfirmed]=useState<"acknowledge"|"close"|null>(null),[loadedAt,setLoadedAt]=useState<number|null>(null);
 const [filter,setFilter]=useState<SupportState|"all">("all"),[categoryFilter,setCategoryFilter]=useState<SupportCategory|"all">("all"),[query,setQuery]=useState("");
 const working=useRef(false),details=useRef<HTMLDivElement>(null),needsDetailFocus=useRef(false),list=useRef<HTMLUListElement>(null),oldestButton=useRef<HTMLButtonElement>(null),refreshButton=useRef<HTMLButtonElement>(null);
 const allowed=canViewCenterQaOverview(role),tr=(a:string,b:string)=>txt(thai,a,b),language=thai?0:1;
 const load=useCallback(async(body?:CenterSupportAction,expected?:CenterSupportQueue["items"][number])=>{
  if(!allowed||working.current||body&&(!expected||expected.id!==body.ticketId))return;
  working.current=true;setBusy(true);setError("");setConfirmed(null);
  if(!body||body.action==="detail"){setTicket(null);setReply("");}
  if(body?.action==="detail")needsDetailFocus.current=true;
  try{
   const r=await request("/api/center-qa/customer-support"+(body?"/action":""),{"X-Velnox-Center-Actor":sessionId},body);
   if(!r)return;
   if(r.status===401||r.status===403){setQueue(null);setTicket(null);setReply("");setLoadedAt(null);onExpired(null);return;}
   if(!body){
    const v=safeCenterSupport(r.value,sessionId);
    if(v){setQueue(v);setLoadedAt(Date.now());}
    else{setQueue(null);setLoadedAt(null);setError(statusText(r.status===429?503:r.status,thai));}
    return;
   }
   const v=safeCenterSupport(r.value,sessionId,body.ticketId);
   // A syntactically successful response is not itself a confirmed action:
   // validate stable ticket metadata, non-regressing timestamps and the exact
   // requested state/reply. Never retry an uncertain mutation automatically.
   const consistent=v&&expected&&v.ticket.category===expected.category&&
     Date.parse(v.ticket.createdAt)===Date.parse(expected.createdAt)&&Date.parse(v.ticket.updatedAt)>=Date.parse(expected.updatedAt)&&
     (body.action==="detail"||v.ticket.state===(body.action==="close"?"closed":"acknowledged")&&v.ticket.response===body.response);
   if(consistent&&v){
    setTicket(v.ticket);setReply("");
    setQueue(old=>old?{...old,items:old.items.map(row=>row.id===v.ticket.id?{id:row.id,category:row.category,createdAt:row.createdAt,state:v.ticket.state,updatedAt:v.ticket.updatedAt}:row)}:old);
    if(body.action!=="detail"){setConfirmed(body.action);needsDetailFocus.current=true;}
   }else{
    needsDetailFocus.current=false;setTicket(null);setReply("");setQueue(null);setLoadedAt(null);
    if(body.action!=="detail")setError(txt(thai,"ยังยืนยันผลการตอบไม่ได้ กรุณารีเฟรชและอ่านสถานะล่าสุดก่อนตอบอีกครั้ง","Reply outcome could not be verified. Refresh and check the current ticket before replying again."));
    else setError(txt(thai,"ยังยืนยันรายละเอียดคำร้องไม่ได้ กรุณารีเฟรชรายการก่อนเปิดใหม่","Ticket details could not be verified. Refresh the queue before opening again."));
   }
  }finally{working.current=false;setBusy(false);}
 },[request,sessionId,allowed,onExpired,thai]);
 useEffect(()=>{void load();},[load]);
 useEffect(()=>{if(ticket&&needsDetailFocus.current){needsDetailFocus.current=false;details.current?.focus({preventScroll:true});details.current?.scrollIntoView({block:"nearest"});}},[ticket]);
 const normalized=query.trim().toLocaleLowerCase();
 const rows=queue?.items??[];
 const filtered=rows.filter(row=>(filter==="all"||row.state===filter)&&(categoryFilter==="all"||row.category===categoryFilter)&&[row.id,...categories[row.category],...states[row.state]].some(value=>value.toLocaleLowerCase().includes(normalized)));
 const window=useCenterQueueWindow(filtered,row=>row.state==="open");
 const awaiting=rows.filter(row=>row.state==="open").sort((a,b)=>Date.parse(a.createdAt)-Date.parse(b.createdAt)||a.id.localeCompare(b.id));
 if(!allowed)return null;
 const stateOptions:[SupportState|"all",string][]=[["all",tr("ทั้งหมด","All")],["open",tr("รอรับเรื่อง","Awaiting response")],["acknowledged",tr("รับเรื่องแล้ว","Acknowledged")],["closed",tr("ปิดแล้ว","Closed")],["withdrawn",tr("ถอนแล้ว","Withdrawn")]];
 const clearDetail=()=>{setTicket(null);setReply("");setConfirmed(null);needsDetailFocus.current=false;};
 const closeDetail=()=>{
  const id=ticket?.id;clearDetail();
  // Restore keyboard focus to the originating row when it is still visible;
  // a successful response may have moved it out of the current filter.
  const row=id?list.current?.querySelector<HTMLButtonElement>('button[data-ticket-ref="'+id+'"]'):null;
  if(row&&!row.disabled)row.focus();else if(oldestButton.current&&!oldestButton.current.disabled)oldestButton.current.focus();else refreshButton.current?.focus();
 };
 const openOldest=()=>{
  const row=awaiting[0];
  if(!row||busy||working.current)return;
  setFilter("open");setCategoryFilter("all");setQuery("");window.setSort("priority");
  void load({action:"detail",ticketId:row.id},row);
 };
 const resetFilters=()=>{setFilter("all");setCategoryFilter("all");setQuery("");clearDetail();window.reset();};
 const stateTone=(state:SupportState)=>state==="open"?"bg-amber-50 text-amber-800":state==="acknowledged"?"bg-accent text-emerald-800":"bg-muted text-slate-600";
 return <section className="rounded-squircle-lg border bg-card p-3 sm:p-5 text-sm space-y-4 min-w-0" aria-label={tr("คำร้องฝ่ายช่วยเหลือ","Customer support tickets")}>
 <div className="flex justify-between gap-2 items-center"><h2 className="font-semibold flex gap-1.5 items-center"><LifeBuoy className="size-5 text-brand-strong" aria-hidden/>{tr("คำร้องฝ่ายช่วยเหลือ","Customer support tickets")}</h2><Button type="button" variant="outline" className="min-h-11 rounded-squircle" disabled={busy} ref={refreshButton} onClick={()=>void load()} aria-label={tr("รีเฟรชคำร้อง","Refresh tickets")}><RefreshCw className="size-4" aria-hidden/><span className="hidden sm:inline">{tr("รีเฟรช","Refresh")}</span></Button></div>
 <p className="text-xs text-slate-500">{tr("ล่าสุด 100 คำร้อง เลือกรายการเพื่ออ่านรายละเอียด ไม่ใช่การคืนเงินหรือเปลี่ยนคำสั่งซื้อ","Latest 100 tickets. Select to read details. This does not refund or change orders.")}</p>
 {loadedAt!==null&&<p className="text-xs text-muted-foreground">{tr("อ่านรายการล่าสุดเมื่อ","Queue fetched at")} <time dateTime={new Date(loadedAt).toISOString()}>{new Date(loadedAt).toLocaleString(thai?"th-TH":"en-US")}</time>{busy&&<span role="status" className="ml-2">{tr("กำลังตรวจสอบ…","Checking…")}</span>}</p>}
 {error&&<p role="alert" className="rounded-squircle bg-red-50 p-3 text-red-700">{error}</p>}
 {busy&&!queue?<p role="status">{tr("กำลังโหลด","Loading")}</p>:queue&&<>
 <div className="flex flex-col sm:flex-row sm:items-center gap-3 rounded-squircle border bg-background p-3" aria-label={tr("คิวรอตอบจากรายการที่โหลด","Awaiting responses in loaded queue")}>
   <div className="min-w-0 flex-1"><p className="font-semibold">{tr("คำร้องรอรับเรื่อง","Awaiting first response")}: <span className="tabular-nums">{awaiting.length}</span></p><p className="mt-1 text-xs text-muted-foreground">{awaiting.length?<>{tr("เก่าสุดสร้างเมื่อ","Oldest created at")} <time dateTime={awaiting[0].createdAt}>{new Date(awaiting[0].createdAt).toLocaleString(thai?"th-TH":"en-US")}</time></>:tr("ไม่มีคำร้องรอรับเรื่องในรายการที่โหลด","No requests await a first response in the loaded list.")}</p></div>
   <Button type="button" variant="outline" ref={oldestButton} className="min-h-11 rounded-squircle h-auto whitespace-normal" disabled={busy||!awaiting.length} onClick={openOldest}>{tr("เปิดคำร้องรอตอบเก่าสุด","Open oldest awaiting response")}<ChevronRight className="size-4 shrink-0" aria-hidden/></Button>
 </div>
 <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-5 gap-2" aria-label={tr("กรองตามสถานะคำร้อง","Filter tickets by state")}>
 {stateOptions.map(([value,label])=><button type="button" key={value} aria-pressed={filter===value} disabled={busy} onClick={()=>{clearDetail();setFilter(value);window.reset();}} className={"min-w-0 min-h-16 rounded-squircle border p-2.5 text-left transition-colors "+(filter===value?"border-brand bg-accent text-emerald-900":"bg-white hover:bg-muted")}><span className="block text-xs leading-5">{label}</span><span className="block text-xl leading-7 font-semibold tabular-nums">{value==="all"?rows.length:rows.filter(row=>row.state===value).length}</span></button>)}
 </div>
 <div className="flex flex-col sm:flex-row sm:items-end gap-2">
 <label className="min-w-0 flex-1 grid gap-1 text-xs font-medium">{tr("ค้นหาคำร้องตามรหัสหรือประเภท","Find tickets by reference or category")}<span className="relative"><Search className="absolute left-3 top-3.5 size-4 text-slate-500" aria-hidden/><input type="search" className="min-h-11 w-full rounded-squircle border bg-white pl-9 pr-3 text-sm font-normal focus-visible:outline-brand" value={query} disabled={busy} onChange={e=>{clearDetail();setQuery(e.target.value);window.reset();}} placeholder={tr("รหัสคำร้อง หรือประเภท","Reference or category")}/></span></label>
 <label className="grid min-w-0 gap-1 text-xs font-medium">{tr("ประเภทคำร้อง","Ticket category")}<select className="min-h-11 rounded-squircle border bg-white px-3 text-sm font-normal" value={categoryFilter} disabled={busy} onChange={e=>{clearDetail();setCategoryFilter(e.target.value as SupportCategory|"all");window.reset();}}><option value="all">{tr("ทุกประเภท","All categories")}</option>{Object.entries(categories).map(([key,label])=><option key={key} value={key}>{label[language]}</option>)}</select></label>
 <Button variant="ghost" type="button" disabled={busy} onClick={resetFilters} className="min-h-11 rounded-squircle">{tr("ล้างตัวกรอง","Clear filters")}</Button>
 </div>
 <CenterQueueControls window={window} thai={thai} disabled={busy} onChange={clearDetail}/>
 <p role="status" className="text-xs text-muted-foreground">{tr("กำลังแสดง","Showing")} {window.start}–{window.end} {tr("จาก","of")} {filtered.length} {tr("คำร้องที่ตรงตัวกรอง จากที่โหลด","matching tickets of the loaded")} {rows.length}</p>
 <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
 <div className="min-w-0">
 {filtered.length?<ul ref={list} className="space-y-2 max-h-[32rem] overflow-auto">{window.visible.map(row=><li key={row.id}><button type="button" data-ticket-ref={row.id} aria-pressed={ticket?.id===row.id} className={"min-h-16 w-full border rounded-squircle p-3 text-left break-words "+(ticket?.id===row.id?"border-brand bg-accent/50":"bg-white hover:bg-muted")} disabled={busy} onClick={()=>void load({action:"detail",ticketId:row.id},row)}><span className="flex flex-wrap items-start justify-between gap-2"><span className="font-semibold">{categories[row.category][language]}</span><span className={"rounded-squircle-xs px-2 py-0.5 text-xs "+stateTone(row.state)}>{states[row.state][language]}</span></span><span className="mt-2 flex items-center gap-2 text-xs text-slate-500"><span className="min-w-0 flex-1 break-words">{row.id.slice(0,8)} · {new Date(row.updatedAt).toLocaleString(thai?"th-TH":"en-US")}</span><ChevronRight className="size-4 shrink-0" aria-hidden/></span></button></li>)}</ul>:<div className="rounded-squircle border border-dashed bg-muted/40 py-6 px-3 text-center text-slate-500">{rows.length?tr("ไม่พบคำร้องที่ตรงกับตัวกรอง","No matching tickets."):tr("ยังไม่มีคำร้อง","No tickets yet.")}</div>}
 </div>
 {ticket?<div ref={details} tabIndex={-1} className="min-w-0 rounded-squircle border bg-background p-3 outline-brand scroll-mt-36">
 <div className="mb-2 flex items-center justify-between gap-2"><h3 className="font-semibold">{tr("รายละเอียดคำร้อง","Ticket details")}</h3><Button type="button" variant="ghost" className="min-h-11 min-w-11 rounded-squircle px-2" aria-label={tr("ปิดรายละเอียดคำร้อง","Close ticket details")} disabled={busy} onClick={closeDetail}><X className="size-4" aria-hidden/></Button></div>
 <p className="mb-3 text-xs text-muted-foreground">{tr("รหัสคำร้องเต็ม","Full ticket reference")}: <span className="select-all break-all font-mono">{ticket.id}</span></p>
 {confirmed&&<p role="status" className="mb-3 rounded-squircle bg-accent p-3 text-sm font-medium text-emerald-900">{confirmed==="close"?tr("ยืนยันการตอบและปิดคำร้องแล้ว","Reply and closure confirmed."):tr("ยืนยันการรับทราบและส่งคำตอบแล้ว","Acknowledgement and reply confirmed.")}</p>}
 <TicketRow ticket={ticket} thai={thai}>{["open","acknowledged"].includes(ticket.state)&&<div className="mt-4 space-y-2"><label htmlFor="operator-support-response" className="font-medium">{tr("ตอบลูกค้า","Reply to customer")}</label><textarea id="operator-support-response" className={textArea+" rounded-squircle"} rows={3} value={reply} onChange={e=>setReply(e.target.value)} maxLength={500} disabled={busy}/><p className="text-xs text-slate-500">{tr("ตอบในบรรทัดเดียว ไม่ใส่ข้อมูลลับหรือข้อมูลชำระเงิน","Use one line. Do not include secrets or payment details.")} <span className="tabular-nums">{reply.length}/500</span></p><div className="flex flex-wrap gap-2">{ticket.state==="open"&&<Button type="button" className="min-h-11 rounded-squircle" disabled={busy||!reply.trim()||/[\u0000-\u001f\u007f-\u009f]/u.test(reply.trim())} onClick={()=>{const b=safeCenterSupportBody({action:"acknowledge",ticketId:ticket.id,response:reply.trim()});if(b)void load(b,ticket);}}>{tr("รับทราบและตอบ","Acknowledge and reply")}</Button>}<AlertDialog><AlertDialogTrigger asChild><Button type="button" variant="outline" className="min-h-11 rounded-squircle" disabled={busy||!safeCenterSupportBody({action:"close",ticketId:ticket.id,response:reply.trim()})}>{tr("ตอบและปิดคำร้อง","Reply and close")}</Button></AlertDialogTrigger><AlertDialogContent className="max-h-[85dvh] overflow-y-auto" onCloseAutoFocus={e=>{e.preventDefault();details.current?.focus({preventScroll:true});}}><AlertDialogHeader><AlertDialogTitle>{tr("ยืนยันปิดคำร้อง","Confirm ticket closure")}</AlertDialogTitle><AlertDialogDescription>{tr("คำตอบนี้จะถูกส่งให้ลูกค้าและปิดคำร้อง ไม่สามารถเปิดใหม่จากหน้านี้ได้ กรุณาตรวจสอบข้อความก่อนยืนยัน","This sends the reply to the customer and closes the ticket. It cannot be reopened here. Review your reply before confirming.")}</AlertDialogDescription></AlertDialogHeader><p className="rounded-squircle border bg-card p-3 text-sm whitespace-pre-wrap [overflow-wrap:anywhere]">{reply.trim()}</p><AlertDialogFooter><AlertDialogCancel className="min-h-11">{tr("กลับไปแก้ไข","Keep editing")}</AlertDialogCancel><AlertDialogAction className="min-h-11" onClick={()=>{const b=safeCenterSupportBody({action:"close",ticketId:ticket.id,response:reply.trim()});if(b)void load(b,ticket);}}>{tr("ยืนยันส่งและปิด","Confirm reply and close")}</AlertDialogAction></AlertDialogFooter></AlertDialogContent></AlertDialog></div></div>}</TicketRow></div>:<div className="hidden xl:flex flex-col items-center justify-center rounded-squircle border border-dashed bg-muted/40 p-6 text-sm text-slate-500"><LifeBuoy className="mb-2 size-6 text-brand-strong" aria-hidden/>{tr("เลือกคำร้องเพื่อดูรายละเอียด","Select a ticket to read its details.")}</div>}
 </div></>}
 </section>;
}
