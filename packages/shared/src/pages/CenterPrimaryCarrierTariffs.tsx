import {useEffect,useRef,useState,type FormEvent} from "react";
import {RefreshCw,Loader2} from "lucide-react";
import {canViewCenterQaOverview} from "./CenterQaOverview";

type Shop={id:string;name:string};
type Rate={id:string;shopId:string;shopName:string;carrierCode:string;serviceCode:string;carrierName:string;serviceName:string;postalPrefix:string;feeBaht:number;minDays:number;maxDays:number;validUntil:string;active:boolean};
type Tariffs={scope:"primary_marketplace";shops:Shop[];rates:Rate[]};
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CODE=/^[a-z0-9_-]{1,40}$/;
const text=(v:unknown,n:number):v is string=>typeof v==="string"&&v.trim().length>0&&v.length<=n&&!/[\u0000-\u001f\u007f]/.test(v);
const id=(v:unknown):v is string=>typeof v==="string"&&UUID.test(v);
const integer=(v:unknown,min:number,max:number):v is number=>typeof v==="number"&&Number.isSafeInteger(v)&&v>=min&&v<=max;
const code=(v:unknown)=>typeof v==="string"&&CODE.test(v);
export function parseTariffs(data:unknown):Tariffs|null{
 if(!data||typeof data!=="object")return null;
 const x=data as Tariffs;if(x.scope!=="primary_marketplace"||!Array.isArray(x.shops)||x.shops.length>100||!Array.isArray(x.rates)||x.rates.length>100)return null;
 if(x.shops.some(s=>!s||!id(s.id)||!text(s.name,512))||new Set(x.shops.map(s=>s.id)).size!==x.shops.length)return null;
 if(x.rates.some(r=>!r||!id(r.id)||!id(r.shopId)||!text(r.shopName,512)||!code(r.carrierCode)||!code(r.serviceCode)||!text(r.carrierName,100)||!text(r.serviceName,100)||
  !/^\d{2,5}$/.test(r.postalPrefix)||!integer(r.feeBaht,0,100000)||!integer(r.minDays,1,60)||!integer(r.maxDays,r.minDays,60)||typeof r.validUntil!=="string"||!Number.isFinite(Date.parse(r.validUntil))||typeof r.active!=="boolean")||new Set(x.rates.map(r=>r.id)).size!==x.rates.length)return null;
 return x;
}
const blank={shopId:"",carrierCode:"",serviceCode:"",carrierName:"",serviceName:"",postalPrefix:"",feeBaht:"",minDays:"",maxDays:"",validUntil:"",sourceReference:""};
type Draft=typeof blank;
const num=(v:string)=>/^\d+$/.test(v)?Number(v):NaN;
export function tariffCreatePayload(d:Draft,sourceConfirmed:boolean,shops:Shop[]){
 const fee=num(d.feeBaht),min=num(d.minDays),max=num(d.maxDays),date=Date.parse(d.validUntil);
 if(!shops.some(s=>s.id===d.shopId)||!id(d.shopId)||!CODE.test(d.carrierCode)||!CODE.test(d.serviceCode)||!text(d.carrierName,100)||!text(d.serviceName,100)||!/^\d{2,5}$/.test(d.postalPrefix)||
 !integer(fee,0,100000)||!integer(min,1,60)||!integer(max,min,60)||!Number.isFinite(date)||date<=Date.now()+60000||date>Date.now()+366*86400000||!text(d.sourceReference,240)||!sourceConfirmed)return null;
 return {...d,carrierName:d.carrierName.trim(),serviceName:d.serviceName.trim(),sourceReference:d.sourceReference.trim(),feeBaht:fee,minDays:min,maxDays:max,validUntil:new Date(date).toISOString(),sourceConfirmed:true};
}
async function request(route:"list"|"create"|"disable",body:object,signal:AbortSignal,actor:string){
 const r=await fetch("/api/center-qa/carrier-tariffs/"+route,{method:"POST",credentials:"same-origin",cache:"no-store",redirect:"error",headers:{"Content-Type":"application/json",Accept:"application/json","X-Velnox-Center-Actor":actor},body:JSON.stringify(body),signal});
 return {ok:r.ok,status:r.status,payload:await r.json().catch(()=>null)};
}
export default function CenterPrimaryCarrierTariffs({role,sessionId,thai,onExpired}:{role:string;sessionId:string;thai:boolean;onExpired:(value:null)=>void}){
 const allowed=canViewCenterQaOverview(role);
 const [list,setList]=useState<{session:string;data?:Tariffs;error?:boolean}>({session:""});
 const [draft,setDraft]=useState<Draft>(blank),[confirmed,setConfirmed]=useState(false),[filter,setFilter]=useState(""),[filterInput,setFilterInput]=useState(""),[revision,setRevision]=useState(0);
 const [busy,setBusy]=useState(false),[choice,setChoice]=useState<Rate|null>(null),[reason,setReason]=useState(""),[message,setMessage]=useState<"saved"|"failed"|"conflict"|null>(null);
 const mounted=useRef(true),writing=useRef(false),current=useRef(sessionId);current.current=sessionId;
 useEffect(()=>{mounted.current=true;return()=>{mounted.current=false;};},[]);
 useEffect(()=>{if(!allowed)return;let active=true;const ctl=new AbortController();const timer=setTimeout(()=>ctl.abort(),15000);
 setList({session:sessionId});setChoice(null);setReason("");setConfirmed(false);
 request("list",filter&&id(filter)?{shopId:filter}:{},ctl.signal,sessionId).then(r=>{
  if(!active)return;if(r.status===401){onExpired(null);return;}const data=r.ok&&r.payload?.success===true?parseTariffs(r.payload.data):null;setList(data?{session:sessionId,data}:{session:sessionId,error:true});
 }).catch(()=>{if(active)setList({session:sessionId,error:true});}).finally(()=>clearTimeout(timer));
 return()=>{active=false;clearTimeout(timer);ctl.abort();};},[allowed,sessionId,revision,filter,onExpired]);
 const t=(th:string,en:string)=>thai?th:en;
 const data=list.session===sessionId?list.data:undefined;
 const body=data?tariffCreatePayload(draft,confirmed,data.shops):null;
 async function write(route:"create"|"disable",payload:object,expected?:string){
  if(!allowed||writing.current||!data)return;writing.current=true;setBusy(true);setMessage(null);const actor=sessionId;
  try{const r=await request(route,payload,AbortSignal.timeout(15000),actor);if(!mounted.current||current.current!==actor)return;
   if(r.status===401){onExpired(null);return;}const v=r.payload?.data;
   if(r.ok&&r.payload?.success===true&&id(v?.offerId)&&id(v?.auditId)&&(!expected||v.offerId===expected)){setMessage("saved");setDraft(blank);setConfirmed(false);}
   else setMessage(r.status===409?"conflict":"failed");
  }catch{if(mounted.current&&current.current===actor)setMessage("failed");}
  finally{writing.current=false;if(mounted.current&&current.current===actor){setBusy(false);setRevision(v=>v+1);}}
 }
 if(!allowed)return null;
 const field=(key:keyof Draft,label:string,type="text",maxLength=100)=><label className="grid min-w-0 gap-1 text-sm">{label}<input aria-label={label} value={draft[key]} type={type} maxLength={maxLength} disabled={busy} className="min-h-11 min-w-0 max-w-full w-full rounded-squircle-sm border px-2 py-1 bg-background" onChange={e=>{setDraft(v=>({...v,[key]:e.target.value}));setConfirmed(false);}}/></label>;
 const submit=(e:FormEvent)=>{e.preventDefault();if(body)void write("create",body);};
 return <section className="rounded-squircle-sm border p-3 text-sm" aria-label={t("อัตราขนส่งตลาดจริง","Marketplace carrier tariffs")}>
  <div className="mb-2 flex items-center justify-between"><h2 className="font-medium">{t("อัตราขนส่งตลาดจริง","Marketplace carrier tariffs")}</h2><button type="button" className="flex min-h-11 min-w-11 items-center justify-center" disabled={busy} aria-label={t("รีเฟรช","Refresh")} onClick={()=>setRevision(x=>x+1)}><RefreshCw className="size-4"/></button></div>
  <p className="mb-2 text-xs text-slate-500">{t("ใส่เฉพาะอัตราที่บริษัทตรวจสอบจากผู้ขนส่งแล้ว ห้ามใช้ราคาเดา ผู้ซื้อยังเป็นผู้เลือกขนส่ง","Enter only rates verified by the company from the carrier. Never guess pricing. Buyers still choose delivery.")}</p>
  {message&&<p role={message==="saved"?"status":"alert"} className="mb-2 text-xs">{message==="saved"?t("บันทึกและตรวจรายการใหม่แล้ว","Tariff recorded; list refreshed."):message==="conflict"?t("อัตราซ้ำหรือเปลี่ยนแปลงแล้ว","Tariff conflicts or has changed."):t("ยังยืนยันผลไม่ได้ ตรวจรายการก่อนลองใหม่","Result not confirmed; check the refreshed list.")}</p>}
  {data?<><label className="grid min-w-0 gap-1 text-sm">{t("กรองด้วยรหัสร้าน (ไม่บังคับ)","Filter by shop ID (optional)")}<input aria-label={t("ค้นหารหัสร้าน","Filter shop ID")} className="min-h-11 min-w-0 rounded-squircle-sm border px-2 py-1" value={filterInput} disabled={busy} onChange={e=>setFilterInput(e.target.value)} maxLength={36}/><button type="button" className="min-h-11 border px-2 py-1" disabled={busy||!!filterInput&&!id(filterInput)} onClick={()=>setFilter(filterInput)}>{t("ใช้ตัวกรอง","Apply filter")}</button></label>
  {!data.rates.length?<p className="my-2 text-xs">{t("ยังไม่มีอัตราจริงในรายการ","No real carrier tariffs are configured.")}</p>:<ul className="my-2 max-h-64 space-y-2 overflow-y-auto">{data.rates.map(r=><li key={r.id} className="rounded-squircle-sm border p-2"><p className="font-medium break-words">{r.shopName} · {r.carrierName} {r.serviceName}</p><p className="text-xs">{r.postalPrefix} · ฿{r.feeBaht} · {r.minDays}–{r.maxDays} {t("วัน","days")}</p><p className="text-xs">{new Date(r.validUntil).toLocaleString()} · {r.active?(Date.parse(r.validUntil)>Date.now()?t("เปิด","Active"):t("หมดอายุ","Expired")):t("ปิด","Disabled")}</p>{r.active&&<button type="button" className="min-h-11 min-w-0 rounded-squircle-sm border px-2 py-1 text-xs text-red-700" disabled={busy} onClick={()=>{setChoice(r);setReason("");}}>{t("ปิดอัตรา","Disable tariff")}</button>}</li>)}</ul>}
  {choice&&<div className="my-2 rounded-squircle-sm border p-2"><p>{t("ปิดอัตรานี้:","Disable tariff:")} {choice.carrierName} ฿{choice.feeBaht}</p><label className="grid min-w-0 gap-1 text-sm">{t("เหตุผล","Reason")}<input aria-label={t("เหตุผล","Reason")} maxLength={240} className="min-h-11 min-w-0 rounded-squircle-sm border px-2 py-1" value={reason} onChange={e=>setReason(e.target.value)}/></label><div className="flex gap-2 mt-1"><button type="button" className="min-h-11 border px-2 py-1 text-xs" disabled={busy||!text(reason,240)} onClick={()=>void write("disable",{offerId:choice.id,reason:reason.trim()},choice.id)}>{t("ยืนยันปิด","Confirm disable")}</button><button type="button" disabled={busy} onClick={()=>setChoice(null)}>{t("ยกเลิก","Cancel")}</button></div></div>}
  <form onSubmit={submit} className="grid gap-2 border-t pt-2">
   <h3 className="font-medium">{t("เพิ่มอัตราจากเอกสารจริง","Add documented tariff")}</h3>
   <label className="grid min-w-0 gap-1 text-sm">{t("ร้านที่ผ่านการยืนยัน","Verified shop")}<select aria-label={t("เลือกร้าน","Choose shop")} value={draft.shopId} disabled={busy} onChange={e=>{setDraft(v=>({...v,shopId:e.target.value}));setConfirmed(false);}} className="min-h-11 min-w-0 max-w-full w-full rounded-squircle-sm border px-2 py-1"><option value="">{t("เลือกร้าน","Choose shop")}</option>{data.shops.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
   {field("carrierCode",t("รหัสขนส่ง","Carrier code"),"text",40)}{field("serviceCode",t("รหัสบริการ","Service code"),"text",40)}
   {field("carrierName",t("ชื่อขนส่ง","Carrier name"))}{field("serviceName",t("ชื่อบริการ","Service name"))}{field("postalPrefix",t("พื้นที่รหัสไปรษณีย์นำหน้า","Postal prefix"),"text",5)}
   {field("feeBaht",t("ค่าขนส่ง (บาทเต็ม)","Fee (whole THB)"),"text",6)}{field("minDays",t("จำนวนวันต่ำสุด","Minimum days"),"text",2)}{field("maxDays",t("จำนวนวันสูงสุด","Maximum days"),"text",2)}
   {field("validUntil",t("ใช้ได้ถึง (เวลาท้องถิ่น)","Valid until (local time)"),"datetime-local",40)}{field("sourceReference",t("รหัสเอกสาร/อัตราที่ตรวจสอบ (ไม่ใส่ข้อมูลลับ)","Verified tariff reference (no secrets)"),"text",240)}
   <label className="flex items-start gap-2 text-xs"><input type="checkbox" checked={confirmed} disabled={busy} onChange={e=>setConfirmed(e.target.checked)}/>{t("ยืนยันว่าตรวจสอบเอกสารผู้ให้บริการจริงแล้ว และต้องการเปิดอัตรานี้ให้ผู้ซื้อ","I verified the carrier's actual tariff and confirm activation for buyers.")}</label>
   <button type="submit" disabled={busy||!body} className="min-h-11 rounded-squircle-sm bg-brand px-3 py-1.5 text-white disabled:opacity-40">{busy?t("กำลังบันทึก","Saving"):t("เปิดอัตราจริง","Activate documented tariff")}</button>
   <p className="text-xs text-slate-500">{t("แสดงไม่เกิน 100 รายการ ใช้ตัวกรองรหัสร้านเพื่อดูร้านเพิ่มเติม อัตราเดิมที่ปิดแล้วแก้ไขไม่ได้","Up to 100 results. Filter by shop ID for more. Disabled historical tariffs cannot be edited.")}</p>
  </form></>:list.error?<p role="alert" className="text-xs text-red-700">{t("ไม่มีสิทธิ์หรือยังไม่สามารถอ่านอัตราได้","Tariff access denied or unavailable.")}</p>:<div role="status" className="text-xs"><Loader2 className="size-4 animate-spin"/>{t("กำลังโหลด","Loading")}</div>}
 </section>;
}
