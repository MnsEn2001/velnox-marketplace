import { useEffect, useState } from "react";
import { Loader2, RefreshCw } from "lucide-react";

const roles=new Set(["admin","owner","center_admin","center_superadmin"]);
export const canViewCenterQaOverview=(role:string)=>roles.has(role);
const COUNTERS=["buyerCount","sellerCount","verifiedSellerCount","pendingSellerCount","shopCount","activeShopCount","productCount","draftProductCount","pendingProductCount","publishedProductCount","orderCount","paidOrderCount"] as const;
export type CenterOverview = {scope:"synthetic_prelaunch"} & Record<typeof COUNTERS[number],number>;
export function parseCenterQaOverview(value:unknown):CenterOverview|null{
  if(!value||typeof value!=="object")return null;
  const v=value as Record<string,unknown>;
  if(v.scope!=="synthetic_prelaunch"||COUNTERS.some(k=>typeof v[k]!=="number"||!Number.isSafeInteger(v[k])||Number(v[k])<0))return null;
  const clean={scope:"synthetic_prelaunch",...Object.fromEntries(COUNTERS.map(k=>[k,v[k]]))} as CenterOverview;
  if(clean.verifiedSellerCount+clean.pendingSellerCount>clean.sellerCount||clean.activeShopCount>clean.shopCount||
    clean.draftProductCount+clean.pendingProductCount+clean.publishedProductCount>clean.productCount||clean.paidOrderCount>clean.orderCount)return null;
  return clean;
}
export function CenterQaOverviewSummary({overview,thai}:{overview:CenterOverview;thai:boolean}){
  const labels:Record<typeof COUNTERS[number],[string,string]>={
    buyerCount:["ผู้ซื้อทดสอบ","Test buyers"], sellerCount:["ผู้ขายทดสอบ","Test sellers"],
    verifiedSellerCount:["ผู้ขายยืนยันแล้ว","Verified sellers"],pendingSellerCount:["ผู้ขายรอตรวจ","Pending sellers"],
    shopCount:["ร้านค้าทดสอบ","Test shops"],activeShopCount:["ร้านค้าเปิดใช้งาน","Active shops"],
    productCount:["สินค้าทดสอบ","Test products"],draftProductCount:["สินค้าฉบับร่าง","Draft products"],
    pendingProductCount:["สินค้ารอตรวจ","Pending products"],publishedProductCount:["สินค้าเผยแพร่","Published products"],
    orderCount:["คำสั่งซื้อทดสอบ","Test orders"],paidOrderCount:["ชำระแล้ว","Paid test orders"],
  };
  return <dl className="grid grid-cols-2 gap-2 text-xs">
    {COUNTERS.map(k=><div key={k} className="rounded-squircle-sm border border-slate-200 p-2"><dt className="text-slate-600">{labels[k][thai?0:1]}</dt><dd className="mt-1 text-lg font-semibold text-slate-900">{overview[k].toLocaleString(thai?"th-TH":"en-US")}</dd></div>)}
  </dl>;
}
export default function CenterQaOverviewPanel({role,sessionId,thai,onExpired}:{role:string;sessionId:string;thai:boolean;onExpired:(value:null)=>void}){
  const allowed=canViewCenterQaOverview(role);
  const [state,setState]=useState<{user:string;overview?:CenterOverview;error?:boolean}>({user:""});
  const [reload,setReload]=useState(0);
  useEffect(()=>{
    if(!allowed)return;
    let active=true;
    const controller=new AbortController(), timeout=setTimeout(()=>controller.abort(),15000);
    setState({user:sessionId});
    (async()=>{
      try{
        const res=await fetch("/api/center-qa/overview",{
          method:"GET",credentials:"same-origin",redirect:"error",cache:"no-store",
          headers:{Accept:"application/json","X-Velnox-Center-Actor":sessionId},signal:controller.signal,
        });
        if(!active)return;
        if(res.status===401){onExpired(null);return;}
        const payload=await res.json().catch(()=>null);
        const overview=res.ok&&payload?.success===true?parseCenterQaOverview(payload.data):null;
        if(active)setState(overview?{user:sessionId,overview}:{user:sessionId,error:true});
      }catch{if(active)setState({user:sessionId,error:true});}
      finally{clearTimeout(timeout);}
    })();
    return()=>{active=false;clearTimeout(timeout);controller.abort();};
  },[allowed,sessionId,reload,onExpired]);
  const t=(th:string,en:string)=>thai?th:en;
  if(!allowed)return <p className="text-xs text-slate-500">{t("บัญชีนี้ไม่มีสิทธิ์ดูภาพรวมสำหรับผู้ดูแลระบบ","This account cannot view the administrator overview.")}</p>;
  const current=state.user===sessionId?state:null;
  return <section className="rounded-squircle-sm border p-3 text-sm" aria-label={t("ภาพรวมข้อมูลทดสอบ","Prelaunch test overview")}>
    <div className="mb-2 flex items-center justify-between gap-2">
      <h2 className="font-medium">{t("ภาพรวมข้อมูลทดสอบ","Prelaunch test overview")}</h2>
      <button type="button" className="rounded-squircle-sm p-1 text-slate-600 hover:bg-slate-100 disabled:opacity-40" disabled={!current?.overview&&!current?.error} aria-label={t("รีเฟรชภาพรวม","Refresh overview")} onClick={()=>setReload(n=>n+1)}><RefreshCw className="size-4" aria-hidden/></button>
    </div>
    <p className="mb-2 text-xs text-slate-500">{t("นับจากบัญชีทดสอบและร้านค้าทดสอบในฐานข้อมูลจริงเท่านั้น ไม่ใช่ยอดรวมทั้งบริษัท","Counts only reserved test accounts and their stores in the real database, not company-wide totals.")}</p>
    {current?.overview?<CenterQaOverviewSummary overview={current.overview} thai={thai}/>:current?.error?<p role="alert" className="text-xs text-red-700">{t("ไม่สามารถอ่านภาพรวมได้ ลองรีเฟรชใหม่","Overview unavailable. Try refreshing.")}</p>:<div role="status" className="flex items-center gap-2 text-xs text-slate-500"><Loader2 className="size-4 animate-spin" aria-hidden/>{t("กำลังอ่านข้อมูล","Loading overview")}</div>}
  </section>;
}
