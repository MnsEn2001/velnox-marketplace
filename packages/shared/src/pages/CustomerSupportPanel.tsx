import {useCallback,useEffect,useRef,useState,type FormEvent} from "react";
import {Link} from "react-router";
import {RefreshCw,LifeBuoy} from "lucide-react";
import {Button} from "../components/ui/button";
import {useAuth} from "../hooks/use-auth";
import {useLanguage} from "../lib/i18n";
import {safeCustomerSupport,safeCustomerSupportBody,safeCenterSupport,safeCenterSupportBody,type BuyerSupport,type BuyerSupportAction,type CenterSupportAction,type CenterSupportQueue,type SupportTicket,type SupportCategory,type SupportState} from "../../cloudflare/customer-support.mjs";
import {canViewCenterQaOverview} from "./CenterQaOverview";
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
 const request=useGuardedRequest(),[queue,setQueue]=useState<CenterSupportQueue|null>(null),[ticket,setTicket]=useState<SupportTicket|null>(null),[reply,setReply]=useState(""),[busy,setBusy]=useState(false),[error,setError]=useState("");
 const working=useRef(false);
 const allowed=canViewCenterQaOverview(role),tr=(a:string,b:string)=>txt(thai,a,b);
 const load=useCallback(async(body?:CenterSupportAction)=>{
  if(!allowed||working.current)return;working.current=true;setBusy(true);setError("");if(!body||body.action==="detail"){setTicket(null);setReply("");}
  try{const r=await request("/api/center-qa/customer-support"+(body?"/action":""),{"X-Velnox-Center-Actor":sessionId},body);if(!r)return;
   if(r.status===401||r.status===403){setQueue(null);setTicket(null);onExpired(null);return;}
   if(!body){const v=safeCenterSupport(r.value,sessionId);if(v)setQueue(v);else{setQueue(null);setError(statusText(r.status,thai));}}
   else{const v=safeCenterSupport(r.value,sessionId,body.ticketId);if(v){setTicket(v.ticket);setReply("");setQueue(old=>old?{...old,items:old.items.map(row=>row.id===v.ticket.id?{id:row.id,category:row.category,createdAt:row.createdAt,state:v.ticket.state,updatedAt:v.ticket.updatedAt}:row)}:old);}
    else{setTicket(null);setReply("");setError(statusText(r.status,thai));}}
  }finally{working.current=false;setBusy(false);}
 },[request,sessionId,allowed,onExpired,thai]);
 useEffect(()=>{void load();},[load]);
 if(!allowed)return null;
 return <section className="rounded-squircle-sm border p-3 text-sm space-y-2 min-w-0" aria-label={tr("คำร้องฝ่ายช่วยเหลือ","Customer support tickets")}><div className="flex justify-between gap-2 items-center"><h2 className="font-semibold flex gap-1 items-center"><LifeBuoy className="size-4"/>{tr("คำร้องฝ่ายช่วยเหลือ","Customer support tickets")}</h2><Button size="sm" type="button" variant="outline" disabled={busy} onClick={()=>void load()} aria-label={tr("รีเฟรชคำร้อง","Refresh tickets")}><RefreshCw className="size-4"/></Button></div>
 <p className="text-xs text-slate-500">{tr("ล่าสุด 100 คำร้อง เลือกรายการเพื่ออ่านรายละเอียด ไม่ใช่การคืนเงินหรือเปลี่ยนคำสั่งซื้อ","Latest 100 tickets. Select to read details. This does not refund or change orders.")}</p>
 {error&&<p role="alert" className="text-red-700">{error}</p>}{busy&&!queue?<p role="status">{tr("กำลังโหลด","Loading")}</p>:queue?.items.length?<ul className="space-y-1 max-h-72 overflow-auto">{queue.items.map(row=><li key={row.id}><button type="button" className="w-full border rounded-lg text-left p-2 hover:bg-slate-50 break-words" disabled={busy} onClick={()=>void load({action:"detail",ticketId:row.id})}>{categories[row.category][thai?0:1]} · {states[row.state][thai?0:1]}<span className="block text-xs text-slate-500">{row.id.slice(0,8)} · {new Date(row.updatedAt).toLocaleString(thai?"th-TH":"en-US")}</span></button></li>)}</ul>:queue?<p>{tr("ยังไม่มีคำร้อง","No tickets yet.")}</p>:null}
 {ticket&&<TicketRow ticket={ticket} thai={thai}>{["open","acknowledged"].includes(ticket.state)&&<div className="mt-2 space-y-2"><label htmlFor="operator-support-response" className="font-medium">{tr("ตอบลูกค้า","Reply to customer")}</label><textarea id="operator-support-response" className={textArea} rows={3} value={reply} onChange={e=>setReply(e.target.value)} maxLength={500} disabled={busy}/><p className="text-xs text-slate-500">{tr("ตอบในบรรทัดเดียว ไม่ใส่ข้อมูลลับหรือข้อมูลชำระเงิน","Use one line. Do not include secrets or payment details.")}</p><div className="flex flex-wrap gap-2">{ticket.state==="open"&&<Button size="sm" type="button" disabled={busy||!reply.trim()||/[\u0000-\u001f\u007f-\u009f]/u.test(reply.trim())} onClick={()=>{const b=safeCenterSupportBody({action:"acknowledge",ticketId:ticket.id,response:reply.trim()});if(b)void load(b);}}>{tr("รับทราบและตอบ","Acknowledge and reply")}</Button>}<Button size="sm" type="button" variant="outline" disabled={busy||!reply.trim()||/[\u0000-\u001f\u007f-\u009f]/u.test(reply.trim())} onClick={()=>{const b=safeCenterSupportBody({action:"close",ticketId:ticket.id,response:reply.trim()});if(b)void load(b);}}>{tr("ตอบและปิดคำร้อง","Reply and close")}</Button></div></div>}</TicketRow>}
 </section>;
}
