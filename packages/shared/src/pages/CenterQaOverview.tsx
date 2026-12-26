import { useEffect, useState } from "react";
import { Loader2, RefreshCw } from "lucide-react";

const roles=new Set(["admin","owner","center_admin","center_superadmin"]);
export const canViewCenterQaOverview=(role:string)=>roles.has(role);
const COUNTERS=["buyerCount","sellerCount","verifiedSellerCount","pendingSellerCount","shopCount","activeShopCount","productCount","draftProductCount","pendingProductCount","publishedProductCount","orderCount","paidOrderCount"] as const;
const PRIMARY_COUNTERS=["excludedProductCount","sandboxOrderCount","sandboxPaidOrderCount","unclassifiedOrderCount","testPurchaseCount","testPaidPurchaseCount"] as const;
type PrimaryCounters=Record<typeof PRIMARY_COUNTERS[number],number>;
export type CenterOverview = ({scope:"synthetic_prelaunch"}|({scope:"primary_marketplace"}&PrimaryCounters)) & Record<typeof COUNTERS[number],number>;
export function parseCenterQaOverview(value:unknown,primary=false):CenterOverview|null{
  if(!value||typeof value!=="object")return null;
  const v=value as Record<string,unknown>;
  const scope=primary?"primary_marketplace":"synthetic_prelaunch";
  const keys=primary?[...COUNTERS,...PRIMARY_COUNTERS]:COUNTERS;
  if(v.scope!==scope||keys.some(k=>typeof v[k]!=="number"||!Number.isSafeInteger(v[k])||Number(v[k])<0))return null;
  const clean={scope,...Object.fromEntries(keys.map(k=>[k,v[k]]))} as CenterOverview;
  if(clean.verifiedSellerCount+clean.pendingSellerCount>clean.sellerCount||clean.activeShopCount>clean.shopCount||
    clean.draftProductCount+clean.pendingProductCount+clean.publishedProductCount>clean.productCount||clean.paidOrderCount>clean.orderCount)return null;
  if(clean.scope==="primary_marketplace"&&(clean.sandboxPaidOrderCount>clean.sandboxOrderCount||clean.testPaidPurchaseCount>clean.testPurchaseCount))return null;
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
  if(overview.scope==="primary_marketplace"){
    labels.buyerCount=["บัญชีผู้ซื้อที่ไม่ใช่โดเมนทดสอบ","Non-fixture buyer accounts"];
    labels.sellerCount=["ผู้ขายที่ไม่ใช่โดเมนทดสอบ","Non-fixture sellers"];
    labels.shopCount=["ร้านค้าที่ไม่ใช่โดเมนทดสอบ","Non-fixture shops"];
    labels.productCount=["สินค้าไม่รวมรายการติดป้ายทดสอบ","Products excluding known fixtures"];
    labels.orderCount=["คำสั่งซื้อโหมดจริง","Live-classified orders"];
    labels.paidOrderCount=["ชำระแล้ว (โหมดจริง)","Paid live-classified orders"];
  }
  const extra:Record<typeof PRIMARY_COUNTERS[number],[string,string]>={
    excludedProductCount:["สินค้าทดสอบหรือไม่เข้าข่าย","Excluded products"],
    sandboxOrderCount:["คำสั่งซื้อ Stripe Sandbox","Stripe Sandbox orders"],
    sandboxPaidOrderCount:["ชำระทดสอบ (คำสั่งซื้อ)","Paid Sandbox orders"],
    unclassifiedOrderCount:["คำสั่งซื้อยังไม่จำแนก","Unclassified orders"],
    testPurchaseCount:["รายการจำลอง (ไม่จัดส่ง)","Simulated purchases (non-fulfillable)"],
    testPaidPurchaseCount:["รายการจำลองชำระแล้ว","Paid simulated purchases"],
  };
  return <dl className="grid grid-cols-1 min-[360px]:grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2 text-xs">
    {COUNTERS.map(k=><div key={k} className="rounded-squircle-sm border border-slate-200 p-2"><dt className="text-slate-600">{labels[k][thai?0:1]}</dt><dd className="mt-1 text-lg font-semibold text-slate-900">{overview[k].toLocaleString(thai?"th-TH":"en-US")}</dd></div>)}
    {overview.scope==="primary_marketplace"&&PRIMARY_COUNTERS.map(k=><div key={k} className="rounded-squircle-sm border border-slate-200 p-2"><dt className="text-slate-600">{extra[k][thai?0:1]}</dt><dd className="mt-1 text-lg font-semibold text-slate-900">{overview[k].toLocaleString(thai?"th-TH":"en-US")}</dd></div>)}
  </dl>;
}
export default function CenterQaOverviewPanel({role,sessionId,thai,onExpired,primary=false}:{primary?:boolean;role:string;sessionId:string;thai:boolean;onExpired:(value:null)=>void}){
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
        const overview=res.ok&&payload?.success===true?parseCenterQaOverview(payload.data,primary):null;
        if(active)setState(overview?{user:sessionId,overview}:{user:sessionId,error:true});
      }catch{if(active)setState({user:sessionId,error:true});}
      finally{clearTimeout(timeout);}
    })();
    return()=>{active=false;clearTimeout(timeout);controller.abort();};
  },[allowed,sessionId,reload,onExpired,primary]);
  const t=(th:string,en:string)=>thai?th:en;
  if(!allowed)return <p className="text-xs text-slate-500">{t("บัญชีนี้ไม่มีสิทธิ์ดูภาพรวมสำหรับผู้ดูแลระบบ","This account cannot view the administrator overview.")}</p>;
  const current=state.user===sessionId&&(!state.overview||state.overview.scope===(primary?"primary_marketplace":"synthetic_prelaunch"))?state:null;
  const title=primary?t("ภาพรวมฐานข้อมูลตลาด","Marketplace overview"):t("ภาพรวมข้อมูลทดสอบ","Prelaunch test overview");
  return <section className="rounded-squircle-sm border p-3 text-sm" aria-label={title}>
    <div className="mb-2 flex items-center justify-between gap-2">
      <h2 className="font-medium">{title}</h2>
      <button type="button" className="flex min-h-11 min-w-11 items-center justify-center rounded-squircle-sm text-slate-600 hover:bg-slate-100 disabled:opacity-40" disabled={!current?.overview&&!current?.error} aria-label={t("รีเฟรชภาพรวม","Refresh overview")} onClick={()=>setReload(n=>n+1)}><RefreshCw className="size-4" aria-hidden/></button>
    </div>
    <p className="mb-2 text-xs text-slate-500">{primary?t("แยกข้อมูลตามโดเมนและป้ายทดสอบที่รู้จัก ไม่ใช่การยืนยันตัวตนหรือยอดรายได้ การชำระ Sandbox และรายการจำลองไม่ใช่เงินจริง","Known fixture domains and product labels are excluded; counts are not identity verification or revenue. Sandbox and simulated payments are not real funds."):t("นับจากบัญชีทดสอบและร้านค้าทดสอบในฐานข้อมูลจริงเท่านั้น ไม่ใช่ยอดรวมทั้งบริษัท","Counts only reserved test accounts and their stores in the real database, not company-wide totals.")}</p>
    {current?.overview?<CenterQaOverviewSummary overview={current.overview} thai={thai}/>:current?.error?<p role="alert" className="text-xs text-red-700">{t("ไม่สามารถอ่านภาพรวมได้ ลองรีเฟรชใหม่","Overview unavailable. Try refreshing.")}</p>:<div role="status" className="flex items-center gap-2 text-xs text-slate-500"><Loader2 className="size-4 animate-spin" aria-hidden/>{t("กำลังอ่านข้อมูล","Loading overview")}</div>}
  </section>;
}
