import { useEffect, useRef, useState } from "react";
import { Loader2, RefreshCw } from "lucide-react";
import CenterProductMediaReview from "./CenterProductMediaReview";
import { canViewCenterQaOverview } from "./CenterQaOverview";

const ID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export type ReviewProduct={id:string;name:string;shopName:string;price:number;currency:"THB";status:"pending_review";publishEligible?:boolean;blockedReason?:string|null};
const BLOCKS=new Set(["SELLER_NOT_VERIFIED","SHOP_INACTIVE","OWNER_INACTIVE","CATEGORY_INACTIVE","PRODUCT_NOT_READY"]);
export function parseQaReviewQueue(value:unknown,scope:"synthetic_prelaunch"|"primary_marketplace"="synthetic_prelaunch"):ReviewProduct[]|null{
  if(!value||typeof value!=="object")return null;
  const v=value as Record<string,unknown>;
  if(v.scope!==scope||!Array.isArray(v.products)||v.products.length>50)return null;
  const ids=new Set<string>(),out:ReviewProduct[]=[];
  for(const raw of v.products){
    if(!raw||typeof raw!=="object")return null;
    const p=raw as Record<string,unknown>;
    if(typeof p.id!=="string"||!ID.test(p.id)||ids.has(p.id)||typeof p.name!=="string"||p.name.length<1||p.name.length>512||
      typeof p.shopName!=="string"||p.shopName.length<1||p.shopName.length>512||typeof p.price!=="number"||!Number.isSafeInteger(p.price)||p.price<0||
      p.currency!=="THB"||p.status!=="pending_review")return null;
    const primary=scope==="primary_marketplace";
    if(primary&&(typeof p.publishEligible!=="boolean"||(p.publishEligible?p.blockedReason!==null:typeof p.blockedReason!=="string"||!BLOCKS.has(p.blockedReason))))return null;
    ids.add(p.id);out.push({...(primary?{publishEligible:p.publishEligible as boolean,blockedReason:p.blockedReason as string|null}:{}),id:p.id,name:p.name,shopName:p.shopName,price:p.price,currency:"THB",status:"pending_review"});
  }
  return out;
}
export function decisionPayload(id:string,status:"published"|"delisted",reason:string){
  if(!ID.test(id)||!["published","delisted"].includes(status)||reason.length>1000||(status==="delisted"&&!reason.trim()))return null;
  return {productId:id,status,...(reason.trim()?{reason:reason.trim()}:{})};
}
const request=async(route:"product-review"|"product-review/decision",body:Record<string,string|string[]>|undefined,signal:AbortSignal,actor:string)=>{
  const r=await fetch("/api/center-qa/"+route,{method:body?"POST":"GET",credentials:"same-origin",cache:"no-store",redirect:"error",
    headers:{"X-Velnox-Center-Actor":actor,Accept:"application/json",...(body?{"Content-Type":"application/json"}:{})},body:body?JSON.stringify(body):undefined,signal});
  return {status:r.status,ok:r.ok,payload:await r.json().catch(()=>null)};
};
type Choice={product:ReviewProduct;status:"published"|"delisted"};
export default function CenterQaProductReview({role,sessionId,thai,onExpired,onChanged,primary=false,mediaReview=false}:{primary?:boolean;mediaReview?:boolean;role:string;sessionId:string;thai:boolean;onExpired:(value:null)=>void;onChanged?:()=>void}){
  const allowed=canViewCenterQaOverview(role);
  const [queue,setQueue]=useState<{user:string;products?:ReviewProduct[];error?:boolean}>({user:""});
  const [revision,setRevision]=useState(0);
  const [choice,setChoice]=useState<Choice|null>(null);
  const [reason,setReason]=useState("");
  const [reviewedAssets,setReviewedAssets]=useState<string[]|null>(null);
  const [busy,setBusy]=useState(false);
  const [status,setStatus]=useState<"success"|"conflict"|"error"|null>(null);
  const inFlight=useRef(false),mounted=useRef(true);
  useEffect(()=>{mounted.current=true;return()=>{mounted.current=false;};},[]);
  useEffect(()=>{
    if(!allowed)return;
    let active=true;
    const ctl=new AbortController(), timer=setTimeout(()=>ctl.abort(),15000);
    setQueue({user:sessionId});setChoice(null);setReason("");setReviewedAssets(null);
    (async()=>{
      try{
        const r=await request("product-review",undefined,ctl.signal,sessionId);
        if(!active)return;
        if(r.status===401){onExpired(null);return;}
        const products=r.ok&&r.payload?.success===true?parseQaReviewQueue(r.payload.data,primary?"primary_marketplace":"synthetic_prelaunch"):null;
        if(active)setQueue(products?{user:sessionId,products}:{user:sessionId,error:true});
      }catch{if(active)setQueue({user:sessionId,error:true});}
      finally{clearTimeout(timer);}
    })();
    return()=>{active=false;clearTimeout(timer);ctl.abort();};
  },[allowed,sessionId,revision,onExpired,primary]);
  const t=(th:string,en:string)=>thai?th:en;
  async function confirm(){
    if(!allowed||inFlight.current||!choice||(primary&&choice.status==="published"&&choice.product.publishEligible!==true)||queue.user!==sessionId||!queue.products?.some(p=>p.id===choice.product.id))return;
    const body=decisionPayload(choice.product.id,choice.status,reason);if(!body)return;
    if(primary&&mediaReview&&choice.status==="published"&&reviewedAssets===null)return;
    const payload={...body,...(primary&&mediaReview&&choice.status==="published"?{reviewedAssets:reviewedAssets!}:{})};
    inFlight.current=true;setBusy(true);setStatus(null);
    try{
      const r=await request("product-review/decision",payload,AbortSignal.timeout(15000),sessionId);
      if(!mounted.current)return;
      if(r.status===401){onExpired(null);return;}
      if(r.status===409){setStatus("conflict");setRevision(n=>n+1);return;}
      const data=r.payload?.data;
      if(!r.ok||r.payload?.success!==true||data?.productId!==body.productId||data?.status!==body.status||typeof data.auditId!=="string"||!ID.test(data.auditId)){
        setStatus("error");setRevision(n=>n+1);return;
      }
      setStatus("success");setRevision(n=>n+1);onChanged?.();
    }catch{if(mounted.current){setStatus("error");setRevision(n=>n+1);}}
    finally{inFlight.current=false;if(mounted.current)setBusy(false);}
  }
  const blockLabel=(reason:string|null|undefined)=>{
    const labels:Record<string,[string,string]>={SELLER_NOT_VERIFIED:["ร้านยังไม่ผ่านการยืนยัน","Seller verification pending"],
      SHOP_INACTIVE:["ร้านยังไม่เปิดใช้งาน","Shop inactive"],OWNER_INACTIVE:["เจ้าของร้านถูกระงับ","Owner inactive"],
      CATEGORY_INACTIVE:["หมวดหมู่ไม่พร้อม","Category inactive"],PRODUCT_NOT_READY:["ข้อมูลสินค้ายังไม่พร้อม","Product not ready"]};
    const label=reason?labels[reason]:null;return label?t(...label):t("ยังเผยแพร่ไม่ได้","Not eligible to publish");
  };
  if(!allowed)return null;
  const current=queue.user===sessionId?queue:null;
  return <section className="rounded-squircle-sm border p-3 text-sm" aria-label={(primary?t("ตรวจสินค้าตลาดจริง","Review marketplace products"):t("ตรวจสินค้าทดสอบ","Review test products"))}>
    <div className="mb-2 flex items-center justify-between"><h2 className="font-medium">{(primary?t("ตรวจสินค้าตลาดจริง","Review marketplace products"):t("ตรวจสินค้าทดสอบ","Review test products"))}</h2><button type="button" aria-label={t("รีเฟรชรายการ","Refresh review queue")} disabled={busy} onClick={()=>{setStatus(null);setRevision(n=>n+1);}} className="flex min-h-11 min-w-11 items-center justify-center rounded-squircle-sm text-slate-600 hover:bg-slate-100"><RefreshCw className="size-4" aria-hidden/></button></div>
    <p className="mb-2 text-xs text-slate-500">{primary?t("ตรวจสินค้าจริงได้ไม่เกิน 50 รายการ ร้านที่ยังไม่ผ่านการยืนยันจะเผยแพร่ไม่ได้","Up to 50 real pending products. Unverified sellers cannot publish."):t("ไม่เกิน 50 รายการที่รอตรวจจากร้านค้าทดสอบเท่านั้น การอนุมัติจะเปลี่ยนสถานะสินค้าในฐานข้อมูลจริง","Up to 50 pending products from test shops only. Approval changes the product status in the actual database.")}</p>
    {status==="success"&&<p role="status" className="mb-2 text-xs text-brand">{t("บันทึกผลและรีเฟรชรายการแล้ว","Decision recorded; queue refreshed.")}</p>}
    {status==="conflict"&&<p role="alert" className="mb-2 text-xs text-amber-700">{t("สถานะเปลี่ยนแล้วหรือยังไม่ผ่านเกณฑ์","Product changed or is not eligible.")}</p>}
    {status==="error"&&<p role="alert" className="mb-2 text-xs text-red-700">{t("ยังยืนยันผลไม่ได้ ตรวจสอบรายการใหม่ก่อนทำซ้ำ","Decision not confirmed. Review the refreshed queue before trying again.")}</p>}
    {current?.products?current.products.length===0?<p className="text-xs text-slate-600">{primary?t("ไม่มีสินค้าจริงรอตรวจ","No pending marketplace products."):t("ไม่มีสินค้าทดสอบรอตรวจ","No pending test products.")}</p>:
      <ul className="max-h-64 space-y-2 overflow-y-auto">{current.products.map(p=><li key={p.id} className="rounded-squircle-sm border p-2"><p className="break-words font-medium">{p.name}</p><p className="break-words text-xs text-slate-600">{p.shopName} · ฿{(p.price/100).toLocaleString(thai?"th-TH":"en-US",{minimumFractionDigits:2,maximumFractionDigits:2})}</p>
        {primary&&p.publishEligible!==true&&<p className="text-xs text-amber-700">{blockLabel(p.blockedReason)}</p>}
        <div className="mt-2 flex flex-wrap gap-2"><button type="button" disabled={busy||(primary&&p.publishEligible!==true)} onClick={()=>{if(choice?.product.id===p.id&&choice.status==="published")return;setChoice({product:p,status:"published"});setReason("");setReviewedAssets(null);setStatus(null);}} className="min-h-11 rounded-squircle-sm border px-2 py-1 text-sm text-brand">{t("อนุมัติ","Approve")}</button>
          <button type="button" disabled={busy} onClick={()=>{setChoice({product:p,status:"delisted"});setReason("");setReviewedAssets(null);setStatus(null);}} className="min-h-11 rounded-squircle-sm border px-2 py-1 text-sm text-red-700">{t("ปฏิเสธ","Reject")}</button></div></li>)}</ul>:
      current?.error?<p role="alert" className="text-xs text-red-700">{t("ยังอ่านรายการไม่ได้","Queue unavailable.")}</p>:<div role="status" className="flex items-center gap-2 text-xs text-slate-500"><Loader2 className="size-4 animate-spin" aria-hidden/>{t("กำลังอ่านรายการ","Loading queue")}</div>}
    {choice&&<div className="mt-3 rounded-squircle-sm border border-amber-200 bg-amber-50 p-2"><p className="break-words font-medium">{choice.product.name}</p>
      <p className="text-xs text-amber-900">{choice.status==="published"?(primary?t("ยืนยันเผยแพร่สินค้าจริงนี้หรือไม่","Confirm publishing this marketplace product?"):t("ยืนยันเผยแพร่สินค้าทดสอบนี้หรือไม่","Confirm publishing this test product?")):t("ยืนยันปฏิเสธและระบุเหตุผล","Confirm rejection and provide reason.")}</p>
      {primary&&mediaReview&&choice.status==="published"&&<CenterProductMediaReview key={sessionId+":"+choice.product.id} productId={choice.product.id} sessionId={sessionId} thai={thai} onExpired={onExpired} onReviewed={setReviewedAssets}/>}
      {choice.status==="delisted"&&<textarea aria-label={t("เหตุผลที่ปฏิเสธ","Rejection reason")} maxLength={1000} value={reason} disabled={busy} onChange={e=>setReason(e.target.value)} className="mt-1 w-full rounded-squircle-sm border bg-white px-2 py-1 text-xs"/>}
      <div className="mt-2 flex flex-wrap gap-2"><button type="button" disabled={busy||!decisionPayload(choice.product.id,choice.status,reason)||(primary&&mediaReview&&choice.status==="published"&&reviewedAssets===null)} onClick={()=>void confirm()} className="min-h-11 rounded-squircle-sm bg-brand px-3 py-1.5 text-sm text-white disabled:opacity-40">{busy?t("กำลังบันทึก","Saving"):t("ยืนยันผล","Confirm decision")}</button><button type="button" disabled={busy} className="min-h-11 rounded-squircle-sm border px-3 py-1.5 text-sm" onClick={()=>setChoice(null)}>{t("ยกเลิก","Cancel")}</button></div>
    </div>}
  </section>;
}
