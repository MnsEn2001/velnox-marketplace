import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams, useLocation } from "react-router";
import { AlertTriangle, ArrowDownUp, ArrowLeft, ArrowUpRight, ChevronRight, ClipboardList, Loader2, Package, PackageSearch, RefreshCw, Search, ShieldCheck, Truck, Wallet, X } from "lucide-react";
import { Button } from "@velnox/shared/components/ui/button";
import { Badge } from "@velnox/shared/components/ui/badge";
import { Input } from "@velnox/shared/components/ui/input";
import { useLanguage } from "@velnox/shared/lib/i18n";
import { decodeOrders, decodeDetail, decodeCredits, orderId, thb, type PrimaryOrder, type Credit } from "@velnox/shared/lib/primary-orders";
import { decodeSellerSession } from "@velnox/shared/lib/provisional-seller";
import { PrimaryOrderSupport } from "@velnox/shared/pages/PrimaryOrderSupport";
import PrimarySellerHeader from "@/components/PrimarySellerHeader";
import PrimarySellerAfterSalesQueue from "@/pages/PrimarySellerAfterSalesQueue";

type Mode = "list" | "detail" | "credits";
type Snapshot = { owner:string; name:string; orders:PrimaryOrder[]; credits:Credit[]; total:string|null; cursor:string|null; at:Date };
type Localize = (th:string,en:string,my:string)=>string;
const prefix = "/api/auth/provisional-seller";
const filters = ["all","pending_payment","ready","shipped","delivered","closed"] as const;
type Filter = typeof filters[number];
const payments = ["all","paid","unpaid","failed","refunded"] as const;
type Payment = typeof payments[number];
const sortOptions = ["newest","oldest","highest","lowest"] as const;
type Sort = typeof sortOptions[number];
const selectClass = "min-h-11 w-full rounded-squircle border border-input bg-white px-3 text-sm focus-visible:outline-2 focus-visible:outline-brand";
function isOneOf<T extends string>(values:readonly T[],value:string|null):value is T { return value!==null && values.includes(value as T); }
function inFilter(o:PrimaryOrder,f:Filter){
  if(f==="all") return true;
  if(f==="ready") return o.status==="paid"||o.status==="processing";
  if(f==="closed") return o.status==="cancelled"||o.status==="refunded";
  return o.status===f;
}
function labelStatus(s:string,t:Localize){
  const labels:Record<string,[string,string,string]>={
    pending_payment:["รอชำระเงิน","Awaiting payment","ငွေပေးချေရန် စောင့်ဆိုင်း"],
    paid:["ชำระแล้ว","Paid","ငွေပေးချေပြီး"],
    processing:["กำลังดำเนินการ","Processing","လုပ်ဆောင်နေသည်"],
    shipped:["จัดส่งแล้ว","Shipped","ပို့ဆောင်ပြီး"],
    delivered:["ได้รับแล้ว","Delivered","လက်ခံပြီး"],
    cancelled:["ยกเลิกแล้ว","Cancelled","ပယ်ဖျက်ပြီး"],
    refunded:["คืนเงินแล้ว","Refunded","ငွေပြန်အမ်းပြီး"],
    unpaid:["ยังไม่ชำระ","Unpaid","မပေးချေရသေး"],
    failed:["ไม่สำเร็จ","Failed","မအောင်မြင်ပါ"],
  };
  const copy=labels[s];return copy?t(...copy):s;
}
function badgeClass(s:string){
  if(["paid","delivered","shipped"].includes(s))return "border-emerald-200 bg-emerald-50 text-brand-deep";
  if(["pending_payment","unpaid","processing"].includes(s))return "border-amber-200 bg-amber-50 text-amber-800";
  if(s==="failed")return "border-red-200 bg-red-50 text-red-700";
  return "border-slate-200 bg-slate-50 text-slate-600";
}
function StatusBadge({status,t}:{status:string;t:Localize}) {
  return <Badge variant="outline" className={badgeClass(status)}>{labelStatus(status,t)}</Badge>;
}
function sortOrders(a:PrimaryOrder,b:PrimaryOrder,sort:Sort) {
  if(sort==="highest"||sort==="lowest"){
    const diff=BigInt(a.totalSatang)-BigInt(b.totalSatang);
    if(diff!==0n)return (diff>0n?1:-1)*(sort==="lowest"?1:-1);
  }
  return (Date.parse(a.createdAt)-Date.parse(b.createdAt))*(sort==="oldest"?1:-1);
}

function OrderLines({order,t,detail=false}:{order:PrimaryOrder;t:Localize;detail?:boolean}){
 return <div className="divide-y border-y">{(detail?order.items:order.items.slice(0,2)).map(i=>
   <div key={i.id} className="flex min-w-0 items-start justify-between gap-3 py-3 text-sm">
     <div className="flex min-w-0 gap-3">
       <span className="flex size-10 shrink-0 items-center justify-center rounded-squircle-sm border bg-slate-50 text-slate-500" aria-hidden><Package className="size-5"/></span>
       <div className="min-w-0"><p className="break-words font-medium">{i.productName}</p>
         {i.variantName&&<p className="mt-0.5 break-words text-xs text-slate-500">{i.variantName}</p>}
         <p className="mt-0.5 break-all text-xs text-slate-500">{i.quantity.toLocaleString()} × {thb(i.unitPriceSatang)}</p>
       </div>
     </div>
     <p className="max-w-1/2 break-all text-right font-medium tabular-nums">{thb(i.subtotalSatang)}</p>
   </div>)}
   {!detail&&order.items.length>2&&<p className="py-2 text-xs text-slate-500">+{order.items.length-2} {t("รายการเพิ่มเติม","more line items","နောက်ထပ် ပစ္စည်းများ")}</p>}
 </div>;
}
function DeliveryInfo({order,t}:{order:PrimaryOrder;t:Localize}){
 return <div className="flex items-start gap-3 rounded-squircle border bg-slate-50 p-3">
   <Truck className="mt-0.5 size-5 shrink-0 text-brand-deep"/>
   <div className="min-w-0"><p className="text-xs font-medium text-slate-500">{t("ขนส่งที่ลูกค้าเลือก","Buyer-selected delivery","ဝယ်သူရွေးချယ်သည့် ပို့ဆောင်မှု")}</p>
   <p className="mt-1 break-words text-sm font-medium">{order.carrierName} · {order.serviceName}</p></div>
 </div>;
}
function PriceSummary({order,t}:{order:PrimaryOrder;t:Localize}){
 return <dl className="grid gap-2 text-sm">
  <div className="flex justify-between gap-2"><dt className="text-slate-600">{t("ค่าจัดส่ง","Delivery","ပို့ဆောင်ခ")}</dt><dd className="max-w-1/2 break-all text-right tabular-nums">{thb(order.shippingSatang)}</dd></div>
  <div className="flex justify-between gap-2"><dt className="text-slate-600">{t("ส่วนลด","Discount","လျှော့ဈေး")}</dt><dd className="max-w-1/2 break-all text-right tabular-nums">{thb(order.discountSatang)}</dd></div>
  <div className="flex justify-between gap-2 border-t pt-3 font-semibold"><dt>{t("ยอดชำระทดสอบ","Test payment total","စမ်းသပ်ငွေပေးချေမှု စုစုပေါင်း")}</dt><dd className="max-w-1/2 break-all text-right text-lg tabular-nums">{thb(order.totalSatang)}</dd></div>
 </dl>;
}

export default function PrimarySellerOrders({mode}:{mode:Mode}){
 const {orderId:id}=useParams();
 return <div className="primary-seller-page min-h-screen bg-background text-slate-900">
  <PrimarySellerHeader/>
  <SellerOrderWorkspace key={mode+":"+String(id??"")} mode={mode} id={id}/>
 </div>;
}

function SellerOrderWorkspace({mode,id}:{mode:Mode;id?:string}){
 const {lang}=useLanguage(),t:Localize=(th,en,my)=>lang==="th"?th:lang==="my"?my:en;
 const locale=lang==="th"?"th-TH":lang==="my"?"my-MM":"en-US";
 const navigate=useNavigate(),[params,setParams]=useSearchParams(),location=useLocation();
 const afterSales=mode==="list"&&params.get("view")==="after-sales";
 const filter:Filter=isOneOf(filters,params.get("status"))?params.get("status") as Filter:"all";
 const payment:Payment=isOneOf(payments,params.get("payment"))?params.get("payment") as Payment:"all";
 const sort:Sort=isOneOf(sortOptions,params.get("sort"))?params.get("sort") as Sort:"newest";
 const [query,setQuery]=useState("");
 const [snapshot,setSnapshot]=useState<Snapshot|null>(null);
 const [busy,setBusy]=useState(true),[error,setError]=useState(false);
 const active=useRef<AbortController|null>(null),lock=useRef(false),latest=useRef<Snapshot|null>(null);
 function clear(){
   latest.current=null;setSnapshot(null);
 }
 function resetScope(){
   active.current?.abort();lock.current=false;clear();setError(false);setBusy(true);setQuery("");
 }
 function change(key:string,value:string,defaultValue:string){
   setParams(previous=>{const next=new URLSearchParams(previous);if(value===defaultValue)next.delete(key);else next.set(key,value);return next;});
 }
 function clearFilters(){
   setQuery("");setParams(previous=>{const next=new URLSearchParams(previous);for(const k of ["status","payment","sort"])next.delete(k);return next;});
 }
 async function request(path:string,signal:AbortSignal,owner?:string){
   const response=await fetch(prefix+path,{method:"GET",headers:owner?{"X-Velnox-Order-Owner":owner}:{},credentials:"same-origin",cache:"no-store",redirect:"error",signal:AbortSignal.any([signal,AbortSignal.timeout(15000)])});
   if(response.status===401){if(!signal.aborted)navigate("/auth?marketplace=1",{replace:true});throw Error("Unauthorized");}
   if(!response.ok)throw Error("Unavailable");
   return response.json();
 }
 async function currentSession(signal:AbortSignal){
   const me=decodeSellerSession(await request("/me",signal));
   if(!me||me.accountType!=="marketplace"||me.shop.status!=="active"||!orderId(me.shop.id))throw Error("Session unavailable");
   return me;
 }
 async function load(more=false){
   if(lock.current)return;
   const previous=latest.current;
   if(more&&(!previous||!previous.cursor))return;
   const c=new AbortController();active.current?.abort();active.current=c;
   lock.current=true;setBusy(true);setError(false);
   if(!more)clear();
   try{
     const me=await currentSession(c.signal),owner=me.shop.id;
     if(c.signal.aborted)return;
     if(more&&previous?.owner!==owner)throw Error("Account changed");
     if(mode==="detail"&&!orderId(id))throw Error("Invalid ID");
     const path=mode==="detail"?"/orders/"+id:mode==="credits"?"/order-credits":"/orders";
     const raw=await request(path+(more?"?cursor="+encodeURIComponent(previous!.cursor!):""),c.signal,owner);
     if(c.signal.aborted)return;
     if(raw?.data?.owner!==owner)throw Error("Owner mismatch");
     const next:Snapshot={owner,name:me.shop.name,orders:[],credits:[],total:null,cursor:null,at:new Date()};
     if(mode==="credits"){
       const page=decodeCredits(raw);
       if(!page||page.items.some(x=>x.shopId!==owner)||more&&page.nextCursor===previous!.cursor)throw Error("Invalid credits");
       next.total=page.totalSatang;next.cursor=page.nextCursor;
       next.credits=more?[...previous!.credits,...page.items.filter(x=>!previous!.credits.some(p=>p.orderId===x.orderId))]:page.items;
     }else if(mode==="detail"){
       const order=decodeDetail(raw,id!);if(!order||order.shopId!==owner)throw Error("Invalid order");next.orders=[order];
     }else{
       const page=decodeOrders(raw);
       if(!page||page.items.some(x=>x.shopId!==owner)||more&&page.nextCursor===previous!.cursor)throw Error("Invalid orders");
       next.cursor=page.nextCursor;next.orders=more?[...previous!.orders,...page.items.filter(x=>!previous!.orders.some(p=>p.id===x.id))]:page.items;
     }
     // Validate the current session after the data request too: an owner echo
     // alone cannot detect a cookie switch after a response was generated.
     const confirmed=await currentSession(c.signal);
     if(c.signal.aborted)return;
     if(confirmed.shop.id!==owner)throw Error("Account changed");
     latest.current=next;setSnapshot(next);
   }catch{if(!c.signal.aborted){clear();setError(true);}}
   finally{if(!c.signal.aborted){lock.current=false;setBusy(false);}}
 }
 useEffect(()=>{
   function refresh(){resetScope();if(document.visibilityState!=="hidden")void load();}
   function visibility(){if(document.visibilityState==="hidden")resetScope();else refresh();}
   refresh();window.addEventListener("focus",refresh);window.addEventListener("pageshow",refresh);document.addEventListener("visibilitychange",visibility);
   return()=>{active.current?.abort();lock.current=false;window.removeEventListener("focus",refresh);window.removeEventListener("pageshow",refresh);document.removeEventListener("visibilitychange",visibility);};
 },[mode,id]);
 useEffect(()=>{
   if(mode==="detail"&&snapshot&&location.hash==="#seller-order-support"){
     const section=document.getElementById("seller-order-support");
     section?.focus({preventScroll:true});section?.scrollIntoView({block:"start"});
   }
 },[mode,snapshot,location.hash]);
 const orders=snapshot?.orders??[];
 const lower=query.trim().toLocaleLowerCase(locale);
 const matches=useMemo(()=>orders.filter(o=>inFilter(o,filter)&&(payment==="all"||o.paymentStatus===payment)&&(!lower||[o.orderNumber,o.carrierName,o.serviceName,...o.items.flatMap(i=>[i.productName,i.variantName??""])].some(x=>x.toLocaleLowerCase(locale).includes(lower)))).sort((a,b)=>sortOrders(a,b,sort)),[orders,filter,payment,lower,sort,locale]);
 const activeFilters=filter!=="all"||payment!=="all"||sort!=="newest"||query.trim()!=="";
 const filterLabels:Record<Filter,string>={
   all:t("ทั้งหมด","All","အားလုံး"),
   pending_payment:t("รอชำระเงิน","Awaiting payment","ငွေပေးချေရန်"),
   ready:t("รอดำเนินการ","To process","လုပ်ဆောင်ရန်"),
   shipped:t("กำลังจัดส่ง","Shipped","ပို့ဆောင်ပြီး"),
   delivered:t("สำเร็จแล้ว","Delivered","လက်ခံပြီး"),
   closed:t("ยกเลิก / คืนเงิน","Cancelled / refunded","ပယ်ဖျက် / ငွေပြန်အမ်း"),
 };
 const title=mode==="credits"?t("ยอดเงินจำลอง","Simulated balance","စမ်းသပ်ငွေလက်ကျန်"):mode==="detail"?t("รายละเอียดคำสั่งซื้อ","Order details","မှာယူမှု အသေးစိတ်"):afterSales?t("บริการหลังการขาย","After-sales","ရောင်းချပြီးနောက် ဝန်ဆောင်မှု"):t("คำสั่งซื้อ","Orders","မှာယူမှုများ");
 const detailHref=(order:PrimaryOrder)=>"/seller/orders/"+order.id+(params.size?"?"+params.toString():"");
 const listHref="/seller/orders"+(params.size?"?"+params.toString():"");
 return <main className="mx-auto w-full max-w-6xl space-y-5 px-4 py-6 sm:px-6 sm:py-8">
   <div className="flex flex-wrap items-start justify-between gap-3">
     <div className="min-w-0">
       {mode==="detail"&&<Link className="mb-2 inline-flex min-h-11 items-center gap-2 rounded-squircle-sm text-sm font-medium text-brand-deep focus-visible:outline-2 focus-visible:outline-brand" to={listHref}><ArrowLeft className="size-4"/>{t("กลับไปคำสั่งซื้อ","Back to orders","မှာယူမှုများသို့ ပြန်သွားရန်")}</Link>}
       <p className="text-xs font-semibold tracking-wide text-brand-deep">SELLER CENTER</p>
       <h1 className="mt-1 text-2xl font-bold tracking-tight sm:text-3xl">{title}</h1>
       <p className="mt-1 break-words text-sm text-slate-500">{mode==="list"?afterSales?t("ตรวจและติดตามคำขอจากลูกค้า","Review customer requests","ဝယ်သူတောင်းဆိုမှုများကို စစ်ဆေးပါ"):t("จัดการรายการและติดตามสถานะคำสั่งซื้อของร้านคุณ","Review and track orders belonging to your shop","သင့်ဆိုင်၏ မှာယူမှုများကို စစ်ဆေးပါ"):mode==="credits"?t("รายการเครดิตจากการชำระเงินจำลองของร้านคุณ","Review this shop’s simulated payment credits","သင့်ဆိုင်၏ စမ်းသပ်ငွေစာရင်းကို စစ်ဆေးပါ"):t("ตรวจสอบสินค้า ยอดชำระ และข้อมูลการจัดส่ง","Review items, payment and delivery information","ပစ္စည်း၊ ငွေပေးချေမှုနှင့် ပို့ဆောင်မှု အချက်အလက်")}</p>
       {snapshot&&<p className="mt-1 break-words text-xs text-slate-500">{snapshot.name} · {t("อัปเดต","Updated","မွမ်းမံပြီး")} {snapshot.at.toLocaleTimeString(locale)}</p>}
     </div>
     <Button variant="outline" className="min-h-11 shrink-0" disabled={busy} onClick={()=>void load()}><RefreshCw className={"size-4 "+(busy?"animate-spin":"")}/>{t("รีเฟรช","Refresh","ပြန်ဖွင့်ရန်")}</Button>
   </div>
   <div className="flex items-start gap-2 rounded-squircle border border-amber-200 bg-amber-50 px-3 py-3 text-sm text-amber-900">
     <ShieldCheck className="mt-0.5 size-5 shrink-0"/>
     <p>{t("Stripe Sandbox เท่านั้น ไม่เรียกเก็บเงินจริง ไม่ถอนเงิน และไม่จัดส่งสินค้า","Stripe Sandbox only. No actual charge, withdrawal, or physical dispatch.","Stripe Sandbox သာ အသုံးပြုသည်။ ငွေအစစ် ကောက်ခံခြင်း၊ ထုတ်ယူခြင်းနှင့် ပို့ဆောင်ခြင်း မပြုပါ။")}</p>
   </div>
   {busy&&!snapshot&&<div aria-busy="true" className="grid gap-3 sm:grid-cols-2">{[1,2,3,4].map(i=><div key={i} className="h-28 animate-pulse rounded-squircle-lg border bg-white"/>)}</div>}
   {error&&<div role="alert" className="flex flex-wrap items-center gap-3 rounded-squircle-lg border bg-white p-5"><AlertTriangle className="size-5 shrink-0 text-amber-600"/><p className="min-w-0 flex-1 text-sm">{t("ยังไม่สามารถโหลดข้อมูลได้ กรุณาลองใหม่","Data unavailable. Please try again.","အချက်အလက်ရယူမရပါ။ ထပ်စမ်းကြည့်ပါ။")}</p><Button className="min-h-11" variant="outline" onClick={()=>void load()}>{t("ลองใหม่","Retry","ထပ်စမ်းရန်")}</Button></div>}
   {mode==="list"&&<nav aria-label={t("พื้นที่คำสั่งซื้อ","Order workspaces","မှာယူမှု စာမျက်နှာများ")} className="grid grid-cols-2 gap-2 rounded-squircle-lg border bg-white p-2 sm:flex">
     <button type="button" aria-pressed={!afterSales} onClick={()=>change("view","orders","orders")} className={"min-h-11 min-w-0 flex items-center justify-center gap-1 rounded-squircle px-2 py-2 text-xs font-medium focus-visible:outline-2 focus-visible:outline-brand sm:justify-start sm:gap-2 sm:px-3 sm:text-sm "+(!afterSales?"bg-emerald-50 text-brand-deep ring-1 ring-inset ring-emerald-200":"text-slate-600 hover:bg-slate-50")}><Package className="size-4 shrink-0"/><span className="min-w-0 break-words">{t("คำสั่งซื้อทั้งหมด","Order list","မှာယူမှုများ")}</span></button>
     <button type="button" aria-pressed={afterSales} onClick={()=>change("view","after-sales","orders")} className={"min-h-11 min-w-0 flex items-center justify-center gap-1 rounded-squircle px-2 py-2 text-xs font-medium focus-visible:outline-2 focus-visible:outline-brand sm:justify-start sm:gap-2 sm:px-3 sm:text-sm "+(afterSales?"bg-emerald-50 text-brand-deep ring-1 ring-inset ring-emerald-200":"text-slate-600 hover:bg-slate-50")}><ClipboardList className="size-4 shrink-0"/><span className="min-w-0 break-words">{t("บริการหลังการขาย","After-sales","ရောင်းချပြီးနောက် ဝန်ဆောင်မှု")}</span></button>
   </nav>}
   {snapshot&&afterSales&&<PrimarySellerAfterSalesQueue
      key={snapshot.owner}
      owner={snapshot.owner}
      orders={orders}
      hasMore={!!snapshot.cursor}
      disabled={busy}
      detailHref={detailHref}
      onUnverified={()=>{active.current?.abort();lock.current=false;clear();setBusy(false);setError(true);}}
   />}
   {snapshot&&mode==="list"&&!afterSales&&<>
     <section aria-label={t("สถานะคำสั่งซื้อ","Order status","မှာယူမှုအခြေအနေ")} className="overflow-hidden rounded-squircle-lg border bg-white">
       <div className="grid grid-cols-2 gap-1 border-b p-2 sm:grid-cols-3 xl:grid-cols-6">
         {filters.map(f=><button key={f} type="button" aria-pressed={filter===f} onClick={()=>change("status",f,"all")} className={"min-w-0 min-h-11 rounded-squircle-sm px-2 py-2 text-left text-xs focus-visible:outline-2 focus-visible:outline-brand "+(filter===f?"bg-emerald-50 text-brand-deep ring-1 ring-inset ring-emerald-200":"text-slate-600 hover:bg-slate-50")}><span className="block break-words font-medium">{filterLabels[f]}</span><span className="mt-1 block text-base font-semibold tabular-nums">{orders.filter(o=>inFilter(o,f)).length}</span></button>)}
       </div>
       <div className="grid gap-3 p-3 sm:grid-cols-2 lg:grid-cols-3 sm:p-4">
         <label className="grid min-w-0 gap-1.5 text-xs font-medium text-slate-600">{t("ค้นหาคำสั่งซื้อ","Search orders","မှာယူမှု ရှာဖွေရန်")}
           <div className="relative"><Search className="pointer-events-none absolute left-3 top-3.5 size-4 text-slate-400"/><Input type="search" aria-label={t("ค้นหาคำสั่งซื้อ","Search orders","မှာယူမှု ရှာဖွေရန်")} className="min-h-11 pl-9" placeholder={t("เลขคำสั่งซื้อ สินค้า ขนส่ง","Order no., product, carrier","မှာယူမှုနံပါတ်၊ ပစ္စည်း၊ ပို့ဆောင်မှု")} value={query} onChange={e=>setQuery(e.target.value)}/></div>
         </label>
         <label className="grid min-w-0 gap-1.5 text-xs font-medium text-slate-600">{t("สถานะการชำระเงิน","Payment status","ငွေပေးချေမှု အခြေအနေ")}
           <select aria-label={t("สถานะการชำระเงิน","Payment status","ငွေပေးချေမှု အခြေအနေ")} className={selectClass} value={payment} onChange={e=>change("payment",e.target.value,"all")}>{payments.map(p=><option value={p} key={p}>{p==="all"?t("ทุกสถานะการชำระเงิน","All payment states","ငွေပေးချေမှုအားလုံး"):labelStatus(p,t)}</option>)}</select>
         </label>
         <label className="grid min-w-0 gap-1.5 text-xs font-medium text-slate-600"><span className="flex items-center gap-1"><ArrowDownUp className="size-3.5"/>{t("เรียงตาม","Sort by","စီရန်")}</span>
           <select className={selectClass} aria-label={t("เรียงตาม","Sort by","စီရန်")} value={sort} onChange={e=>change("sort",e.target.value,"newest")}>{sortOptions.map(s=><option key={s} value={s}>{{newest:t("ใหม่ล่าสุด","Newest first","အသစ်ဆုံး"),oldest:t("เก่าสุด","Oldest first","အဟောင်းဆုံး"),highest:t("ยอดชำระสูงสุด","Highest total","အမြင့်ဆုံး စုစုပေါင်း"),lowest:t("ยอดชำระต่ำสุด","Lowest total","အနိမ့်ဆုံး စုစုပေါင်း")}[s]}</option>)}</select>
         </label>
       </div>
       <div className="flex flex-wrap items-center justify-between gap-2 px-3 pb-3 sm:px-4">
         <p aria-live="polite" className="text-xs text-slate-500">{t("แสดง","Showing","ပြသနေသည်")} {matches.length.toLocaleString(locale)} / {orders.length.toLocaleString(locale)} {t("รายการที่โหลดแล้ว","loaded orders","ရယူပြီးသော မှာယူမှုများ")} {snapshot.cursor&&t("· ยังมีรายการเพิ่มเติม","· More available","· နောက်ထပ် ရရှိနိုင်သည်")}</p>
         {activeFilters&&<Button variant="ghost" className="min-h-11" onClick={clearFilters}><X className="size-4"/>{t("ล้างตัวกรอง","Clear filters","စစ်ထုတ်မှု ဖယ်ရှားရန်")}</Button>}
       </div>
     </section>
     {matches.length===0&&<div className="rounded-squircle-lg border border-dashed bg-white p-6 text-center sm:p-10">
       <PackageSearch className="mx-auto size-8 text-brand-deep"/>
       <p className="mt-3 font-semibold">{orders.length===0?t("ยังไม่มีคำสั่งซื้อ","No orders yet","မှာယူမှု မရှိသေးပါ"):t("ไม่พบคำสั่งซื้อในรายการที่โหลดแล้ว","No matching loaded orders","ရယူပြီးသော မှာယူမှုများတွင် မတွေ့ပါ")}</p>
       <p className="mt-1 text-sm text-slate-500">{snapshot.cursor?t("โหลดรายการเพิ่มเติมเพื่อค้นหาคำสั่งซื้ออื่น","Load more orders to search additional records.","နောက်ထပ် မှာယူမှုများကို ရယူ၍ ရှာပါ။"):t("ลองเปลี่ยนตัวกรองหรือรีเฟรชรายการ","Try changing filters or refreshing the list.","စစ်ထုတ်မှု ပြောင်းလဲပါ သို့မဟုတ် ပြန်ဖွင့်ပါ။")}</p>
       {activeFilters&&<Button variant="outline" className="mt-3 min-h-11" onClick={clearFilters}>{t("ล้างตัวกรอง","Clear filters","စစ်ထုတ်မှု ဖယ်ရှားရန်")}</Button>}
     </div>}
     <div className="grid min-w-0 gap-4 xl:grid-cols-2">
       {matches.map(o=><article key={o.id} className="min-w-0 space-y-4 rounded-squircle-lg border bg-white p-4 sm:p-5">
         <div className="flex flex-wrap items-start justify-between gap-2">
           <div className="min-w-0"><p className="break-all font-semibold">{o.orderNumber}</p><p className="mt-1 text-xs text-slate-500">{new Date(o.createdAt).toLocaleString(locale)}</p></div>
           <div className="flex max-w-full flex-wrap gap-1.5"><StatusBadge status={o.status} t={t}/>{o.paymentStatus!==o.status&&<StatusBadge status={o.paymentStatus} t={t}/>}</div>
         </div>
         <OrderLines order={o} t={t}/><DeliveryInfo order={o} t={t}/>
         <div className="flex flex-wrap items-center justify-between gap-3"><div className="min-w-0"><p className="text-xs text-slate-500">{t("ยอดชำระทดสอบ","Test payment total","စမ်းသပ်ငွေပေးချေမှု")}</p><p className="break-all text-lg font-bold tabular-nums">{thb(o.totalSatang)}</p></div>
          <Button variant="outline" className="min-h-11" asChild><Link to={detailHref(o)}>{t("รายละเอียด","Details","အသေးစိတ်")}<ChevronRight className="size-4"/></Link></Button></div>
       </article>)}
     </div>
   </>}
   {snapshot&&mode==="detail"&&snapshot.orders.map(o=><div className="space-y-4" key={o.id}>
     <section className="flex flex-wrap justify-between gap-3 rounded-squircle-lg border bg-white p-4 sm:p-5">
       <div className="min-w-0"><p className="text-xs font-medium text-slate-500">{t("เลขคำสั่งซื้อ","Order number","မှာယူမှုနံပါတ်")}</p><p className="mt-1 break-all text-lg font-semibold">{o.orderNumber}</p><p className="mt-1 text-xs text-slate-500">{new Date(o.createdAt).toLocaleString(locale)}</p></div>
       <div className="flex flex-wrap items-start gap-2"><StatusBadge status={o.status} t={t}/>{o.paymentStatus!==o.status&&<StatusBadge status={o.paymentStatus} t={t}/>}</div>
     </section>
     <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,22rem)]">
       <section className="min-w-0 rounded-squircle-lg border bg-white p-4 sm:p-5" aria-label={t("รายการสินค้า","Order items","မှာယူသည့် ပစ္စည်းများ")}>
         <h2 className="mb-4 flex items-center gap-2 font-semibold"><Package className="size-5 text-brand-deep"/>{t("รายการสินค้า","Order items","မှာယူသည့် ပစ္စည်းများ")} ({o.items.length})</h2>
         <OrderLines order={o} t={t} detail/>
         <div id="seller-order-support" tabIndex={-1} className="scroll-mt-40 lg:scroll-mt-24"><PrimaryOrderSupport key={snapshot.owner+":"+o.id} seller owner={snapshot.owner} order={o.id}/></div>
       </section>
       <div className="min-w-0 space-y-4"><section className="rounded-squircle-lg border bg-white p-4 sm:p-5">
         <h2 className="mb-3 flex items-center gap-2 font-semibold"><Truck className="size-5 text-brand-deep"/>{t("ข้อมูลจัดส่ง","Delivery information","ပို့ဆောင်မှု အချက်အလက်")}</h2>
         <DeliveryInfo order={o} t={t}/><p className="mt-3 text-xs leading-relaxed text-slate-500">{t("วิธีจัดส่งเดิมเป็นข้อมูลที่ผู้ซื้อเลือก ไม่สามารถเปลี่ยนจากหน้ารายละเอียดนี้ได้","The delivery choice belongs to the buyer and cannot be changed here.","ပို့ဆောင်မှုသည် ဝယ်သူရွေးချယ်ထားခြင်း ဖြစ်၍ ဤနေရာတွင် မပြောင်းနိုင်ပါ။")}</p>
       </section><section className="rounded-squircle-lg border bg-white p-4 sm:p-5"><h2 className="mb-4 flex items-center gap-2 font-semibold"><Wallet className="size-5 text-brand-deep"/>{t("สรุปยอดชำระ","Payment summary","ငွေပေးချေမှု အနှစ်ချုပ်")}</h2><PriceSummary order={o} t={t}/><p className="mt-4 rounded-squircle bg-slate-50 p-3 text-xs text-slate-600">{t("ยอดนี้เป็นยอดคำสั่งซื้อในระบบทดสอบ ไม่ใช่ยอดเงินที่ถอนออกได้","This is a test order amount, not withdrawable funds.","၎င်းသည် စမ်းသပ်မှာယူမှု တန်ဖိုးသာ ဖြစ်၍ ထုတ်ယူ၍မရပါ။")}</p></section></div>
     </div>
   </div>)}
   {snapshot&&mode==="credits"&&snapshot.total!==null&&<>
     <section className="flex flex-wrap items-start justify-between gap-4 rounded-squircle-lg border bg-white p-4 sm:p-5">
       <div className="flex min-w-0 items-start gap-3"><span className="flex size-12 shrink-0 items-center justify-center rounded-squircle bg-emerald-50 text-brand-deep"><Wallet className="size-6"/></span><div className="min-w-0"><p className="text-sm text-slate-500">{t("ยอดจำลองสะสม ไม่สามารถถอน","Total simulated credits, not withdrawable","စုစုပေါင်း စမ်းသပ်ငွေ၊ ထုတ်ယူ၍မရပါ")}</p><p className="mt-1 break-all text-3xl font-bold tabular-nums">{thb(snapshot.total)}</p></div></div>
       <Button asChild variant="outline" className="min-h-11"><Link to="/seller/orders">{t("ดูคำสั่งซื้อ","View orders","မှာယူမှုများ ကြည့်ရန်")}<ArrowUpRight className="size-4"/></Link></Button>
     </section>
     <section className="rounded-squircle-lg border bg-white p-4 sm:p-5">
       <div className="mb-4 flex flex-wrap items-center justify-between gap-3"><div><h2 className="flex items-center gap-2 font-semibold"><ClipboardList className="size-5 text-brand-deep"/>{t("รายการเครดิตจำลอง","Simulated credit history","စမ်းသပ်ငွေစာရင်း")}</h2><p className="mt-1 text-xs text-slate-500">{snapshot.credits.length} {t("รายการที่โหลดแล้ว","loaded entries","ရယူပြီးသော စာရင်းများ")}</p></div></div>
       {snapshot.credits.length===0?<p className="rounded-squircle bg-slate-50 p-5 text-center text-sm text-slate-500">{t("ยังไม่มียอดจำลอง","No simulated credits yet","စမ်းသပ်ငွေ မရှိသေးပါ")}</p>:
       <div className="divide-y">{snapshot.credits.map(x=><Link className="flex min-h-11 flex-wrap items-center justify-between gap-2 py-3 text-sm focus-visible:outline-2 focus-visible:outline-brand hover:text-brand-deep" to={"/seller/orders/"+x.orderId} key={x.orderId}><div className="min-w-0 flex-1"><p className="break-words font-medium">{x.shopName}</p><p className="mt-1 break-all text-xs text-slate-500">{t("อ้างอิงคำสั่งซื้อ","Order reference","မှာယူမှု အကိုးအကား")} · {x.orderId}</p><p className="mt-1 text-xs text-slate-500">{new Date(x.creditedAt).toLocaleString(locale)}</p></div><span className="max-w-1/2 break-all font-semibold tabular-nums">+{thb(x.creditedSatang)}</span><ChevronRight className="size-4 shrink-0"/></Link>)}</div>}
     </section>
   </>}
   {snapshot?.cursor&&<Button variant="outline" className="min-h-11 w-full" disabled={busy} onClick={()=>void load(true)}>{busy&&<Loader2 className="size-4 animate-spin"/>}{t("โหลดเพิ่ม","Load more","နောက်ထပ် ရယူရန်")}</Button>}
 </main>;
}
