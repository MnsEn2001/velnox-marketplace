import { useEffect, useState } from "react";
import { ArrowRight, ClipboardList, Loader2, PackageCheck, RefreshCw, ShieldCheck } from "lucide-react";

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
  const locale=thai?"th-TH":"en-US";
  type Metric=typeof COUNTERS[number]|typeof PRIMARY_COUNTERS[number];
  const groups:{title:[string,string];keys:Metric[]}[]=[
    {title:["บัญชีและร้านค้า","Accounts and shops"],keys:["buyerCount","sellerCount","verifiedSellerCount","pendingSellerCount","shopCount","activeShopCount"]},
    {title:["สินค้าและการเผยแพร่","Catalog and publishing"],keys:["productCount","draftProductCount","pendingProductCount","publishedProductCount",...(overview.scope==="primary_marketplace"?["excludedProductCount" as const]:[])]},
    {title:["คำสั่งซื้อ","Orders"],keys:["orderCount","paidOrderCount"]},
  ];
  if(overview.scope==="primary_marketplace")groups.push({title:["Sandbox และรายการทดสอบ","Sandbox and test activity"],keys:["sandboxOrderCount","sandboxPaidOrderCount","unclassifiedOrderCount","testPurchaseCount","testPaidPurchaseCount"]});
  const getCount=(key:Metric)=>key in overview?Number((overview as unknown as Record<string,unknown>)[key]):0;
  const getLabel=(key:Metric)=>(key in labels?labels[key as keyof typeof labels]:extra[key as keyof typeof extra])[thai?0:1];
  return <div className="space-y-5">
    {groups.map(group=><section key={group.title[1]} aria-label={group.title[thai?0:1]}>
      <h3 className="mb-2 text-sm font-semibold text-foreground">{group.title[thai?0:1]}</h3>
      <dl className="grid grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4 gap-2 sm:gap-2.5">
        {group.keys.map(k=><div key={k} className="min-w-0 rounded-squircle border bg-card p-2.5 sm:p-3 shadow-soft">
          <dt className="break-words text-xs leading-relaxed text-muted-foreground">{getLabel(k)}</dt>
          <dd className="mt-2 text-2xl font-semibold tabular-nums tracking-tight text-foreground">{getCount(k).toLocaleString(locale)}</dd>
        </div>)}
      </dl>
    </section>)}
  </div>;
}
/** Counts come from the validated snapshot; no record lists are prefetched. */
function CenterOperationsSummary({overview,thai,onProductReview}:{overview:Extract<CenterOverview,{scope:"primary_marketplace"}>;thai:boolean;onProductReview?:()=>void}){
  const t=(th:string,en:string)=>thai?th:en;
  const format=(n:number)=>n.toLocaleString(thai?"th-TH":"en-US");
  const items=[
    {label:t("ผู้ขายรอตรวจ","Pending sellers"),value:overview.pendingSellerCount,Icon:ShieldCheck,note:t("จำนวนบัญชีรอตรวจจากฐานข้อมูล ยังไม่เปิดการอนุมัติผู้ขายในหน้านี้","Count from the database. Seller approval is not available here.")},
    {label:t("สินค้ารอตรวจ","Pending products"),value:overview.pendingProductCount,Icon:PackageCheck,note:onProductReview?t("เปิดคิวตรวจสอบสินค้าตามสิทธิ์","Open the permitted product review queue."):t("คิวตรวจสอบสินค้ายังไม่ได้เปิดให้บัญชีนี้","Product review is not available for this account."),action:onProductReview},
    {label:t("คำสั่งซื้อยังไม่จำแนก","Unclassified orders"),value:overview.unclassifiedOrderCount,Icon:ClipboardList,note:t("ยังไม่จัดเป็นโหมดจริงหรือ Sandbox จึงไม่นับเป็นยอดขาย","Not classified as live or Sandbox; not counted as sales.")},
  ];
  return <section aria-label={t("สัญญาณงานที่ต้องตรวจ","Operational priorities")} className="mb-5">
    <h3 className="mb-2 font-semibold">{t("สัญญาณงานที่ต้องตรวจ","Operational priorities")}</h3>
    <p className="mb-3 text-xs leading-5 text-muted-foreground">{t("จำนวนคงค้างจากภาพรวมล่าสุด ไม่ใช่จำนวนรายการในคิวที่กรองแล้ว","Outstanding counts from the latest snapshot, not filtered queue totals.")}</p>
    <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">{items.map(({label,value,Icon,note,action})=>
      <article key={label} className="min-w-0 rounded-squircle border bg-background p-3 sm:p-4">
        <div className="flex items-center gap-2"><Icon className="size-4 shrink-0 text-brand-strong" aria-hidden/><h4 className="text-sm font-medium break-words">{label}</h4></div>
        <p className="mt-2 text-2xl font-semibold tabular-nums text-foreground">{format(value)}</p>
        <p className="mt-2 text-xs leading-5 text-muted-foreground">{note}</p>
        {action&&<button type="button" onClick={action} className="mt-2 flex min-h-11 w-full items-center justify-between gap-2 rounded-squircle border bg-white px-3 text-left text-xs font-medium text-brand-strong hover:bg-accent focus-visible:outline-brand">{t("เปิดคิวตรวจสอบสินค้า","Open product review queue")}<ArrowRight className="size-4 shrink-0" aria-hidden/></button>}
      </article>)}</div>
  </section>;
}
export default function CenterQaOverviewPanel({role,sessionId,thai,onExpired,primary=false,onProductReview}:{primary?:boolean;role:string;sessionId:string;thai:boolean;onExpired:(value:null)=>void;onProductReview?:()=>void}){
  const allowed=canViewCenterQaOverview(role);
  const [state,setState]=useState<{user:string;overview?:CenterOverview;updatedAt?:number;error?:boolean}>({user:""});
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
        if(res.status===401||res.status===403){onExpired(null);return;}
        const payload=await res.json().catch(()=>null);
        const overview=res.ok&&payload?.success===true?parseCenterQaOverview(payload.data,primary):null;
        if(active)setState(overview?{user:sessionId,overview,updatedAt:Date.now()}:{user:sessionId,error:true});
      }catch{if(active)setState({user:sessionId,error:true});}
      finally{clearTimeout(timeout);}
    })();
    return()=>{active=false;clearTimeout(timeout);controller.abort();};
  },[allowed,sessionId,reload,onExpired,primary]);
  const t=(th:string,en:string)=>thai?th:en;
  if(!allowed)return <p className="text-xs text-slate-500">{t("บัญชีนี้ไม่มีสิทธิ์ดูภาพรวมสำหรับผู้ดูแลระบบ","This account cannot view the administrator overview.")}</p>;
  const current=state.user===sessionId&&(!state.overview||state.overview.scope===(primary?"primary_marketplace":"synthetic_prelaunch"))?state:null;
  const title=primary?t("ภาพรวมฐานข้อมูลตลาด","Marketplace overview"):t("ภาพรวมข้อมูลทดสอบ","Prelaunch test overview");
  return <section className="rounded-squircle-lg border bg-card p-3 sm:p-5 text-sm" aria-label={title}>
    <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
      <h2 className="text-lg font-semibold text-foreground">{title}</h2>
      <button type="button" className="flex min-h-11 min-w-11 items-center justify-center rounded-squircle-sm text-slate-600 hover:bg-slate-100 disabled:opacity-40" disabled={!current?.overview&&!current?.error} aria-label={t("รีเฟรชภาพรวม","Refresh overview")} onClick={()=>setReload(n=>n+1)}><RefreshCw className="size-4" aria-hidden/></button>
    </div>
    <p className="mb-4 max-w-4xl text-sm text-muted-foreground">{primary?t("แยกข้อมูลตามโดเมนและป้ายทดสอบที่รู้จัก ไม่ใช่การยืนยันตัวตนหรือยอดรายได้ การชำระ Sandbox และรายการจำลองไม่ใช่เงินจริง","Known fixture domains and product labels are excluded; counts are not identity verification or revenue. Sandbox and simulated payments are not real funds."):t("นับจากบัญชีทดสอบและร้านค้าทดสอบในฐานข้อมูลจริงเท่านั้น ไม่ใช่ยอดรวมทั้งบริษัท","Counts only reserved test accounts and their stores in the real database, not company-wide totals.")}</p>
    {current?.overview?<div>
      {current.updatedAt&&<p className="mb-4 text-xs text-muted-foreground">{t("อ่านข้อมูลล่าสุดเมื่อ","Last fetched at")} <time dateTime={new Date(current.updatedAt).toISOString()}>{new Date(current.updatedAt).toLocaleString(thai?"th-TH":"en-US")}</time></p>}
      {current.overview.scope==="primary_marketplace"&&<CenterOperationsSummary overview={current.overview} thai={thai} onProductReview={onProductReview}/>}
      <CenterQaOverviewSummary overview={current.overview} thai={thai}/>
    </div>:current?.error?<p role="alert" className="text-xs text-red-700">{t("ไม่สามารถอ่านภาพรวมได้ ลองรีเฟรชใหม่","Overview unavailable. Try refreshing.")}</p>:<div role="status" className="flex items-center gap-2 text-xs text-slate-500"><Loader2 className="size-4 animate-spin" aria-hidden/>{t("กำลังอ่านข้อมูล","Loading overview")}</div>}
  </section>;
}
