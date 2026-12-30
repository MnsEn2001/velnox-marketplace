import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useLocation, useNavigate, useSearchParams } from "react-router";
import { AlertTriangle, ArrowRight, CheckCircle2, ChevronRight, CreditCard, Package, PackageSearch, RefreshCw, Search, Store, Truck, XCircle } from "lucide-react";
import { Button } from "@velnox/shared/components/ui/button";
import { Badge } from "@velnox/shared/components/ui/badge";
import { useLanguage } from "@/lib/i18n";
import { decodeOrders, orderId, thb, type PrimaryOrder } from "@velnox/shared/lib/primary-orders";
import { provisionalUser } from "@velnox/shared/lib/provisional-auth";
import { buyerOrdersState,buyerOrderFilters,type BuyerOrderFilter } from "@/lib/buyer-order-navigation";
import { OrderItemThumbnail } from "./OrderItemThumbnail";

type Filter = BuyerOrderFilter;
type OrdersPage = {items: PrimaryOrder[]; cursor: string|null};
const filters = buyerOrderFilters;
const icons = {all:PackageSearch,pending_payment:CreditCard,processing:Package,shipped:Truck,delivered:CheckCircle2,closed:XCircle};
function matches(order: PrimaryOrder, filter: Filter) {
  return filter === "all" || (filter === "processing" ? ["paid", "processing"].includes(order.status) :
    filter === "closed" ? ["cancelled", "refunded"].includes(order.status) : order.status === filter);
}

/** The list uses the same authoritative, owner-bound primary order endpoint as
 * order detail. No status changes, simulated funds or courier action here. */
export function BuyerOrderList({owner}: {owner:string}) {
  const {lang,t}=useLanguage();
  const tr=(th:string,en:string,my:string)=>lang==="th"?th:lang==="my"?my:en;
  const navigate=useNavigate();
  const location=useLocation();
  const [params,setParams]=useSearchParams();
  const requested=params.get("status") as Filter|null;
  const filter=filters.includes(requested as Filter)?requested as Filter:"all";
  const [query,setQuery]=useState(()=>buyerOrdersState(location.state,owner).buyerOrdersQuery);
  const [page,setPage]=useState<OrdersPage|null>(null);
  const [busy,setBusy]=useState(true);
  const [error,setError]=useState<"initial"|"more"|null>(null);
  const active=useRef<AbortController|null>(null);
  const lock=useRef(false);

  const load=useCallback(async(cursor:string|null=null)=>{
    if(lock.current)return;
    const controller=new AbortController();
    active.current?.abort();
    active.current=controller;
    lock.current=true;
    setBusy(true);
    setError(null);
    if(!cursor)setPage(null);
    // Only temporary transport/server failures may preserve a loaded page,
    // and only after confirming that the cookie still belongs to this owner.
    // Authorization or invalid/mismatched data always clears private UI.
    let transient=false,privacyFailure=false;
    try {
      if(!orderId(owner))throw Error("Invalid owner");
      transient=true;
      const result=await fetch("/api/auth/provisional/commerce/orders"+(cursor?"?cursor="+encodeURIComponent(cursor):""), {
        headers:{"X-Velnox-Order-Owner":owner},credentials:"same-origin",cache:"no-store",redirect:"error",signal:AbortSignal.any([controller.signal,AbortSignal.timeout(15000)]),
      });
      transient=result.status>=500||result.status===429;
      if(controller.signal.aborted)return;
      if(result.status===401||result.status===403||result.status===409)privacyFailure=true;
      if(result.status===401){navigate("/auth?returnTo=%2Forders",{replace:true});throw Error("Sign-in required");}
      if(!result.ok)throw Error("Unavailable");
      transient=false;
      const json=await result.json();
      if(controller.signal.aborted)return;
      const decoded=decodeOrders(json);
      if(json?.data?.owner!==owner||!decoded||(cursor&&decoded.nextCursor===cursor)){privacyFailure=true;throw Error("Invalid owner or page");}
      setPage(prev=>({items:cursor&&prev?[...prev.items,...decoded.items.filter(item=>!prev.items.some(existing=>existing.id===item.id))]:decoded.items,cursor:decoded.nextCursor}));
    } catch {
      let keep=false;
      if(cursor&&transient&&!controller.signal.aborted){
        try {
          const me=await fetch("/api/auth/provisional/me",{credentials:"same-origin",cache:"no-store",redirect:"error",signal:AbortSignal.any([controller.signal,AbortSignal.timeout(5000)])});
          const active=me.ok?provisionalUser(await me.json()):null;
          keep=active?.accountType==="marketplace"&&active.accountId===owner;
        }catch{}
      }
      if(!controller.signal.aborted){
        if(!keep){setPage(null);if(privacyFailure||cursor&&transient)setQuery("");}
        setError(keep?"more":"initial");
      }
    } finally {
      if(!controller.signal.aborted){setBusy(false);lock.current=false;}
    }
  },[owner,navigate]);

  useEffect(()=>{
    function clear(){active.current?.abort();lock.current=false;setPage(null);setBusy(true);setError(null);}
    function refresh(){clear();if(document.visibilityState!=="hidden")void load();}
    function visibility(){if(document.visibilityState==="hidden")clear();else refresh();}
    refresh();
    window.addEventListener("focus",refresh);
    window.addEventListener("pageshow",refresh);
    document.addEventListener("visibilitychange",visibility);
    return()=>{active.current?.abort();lock.current=false;window.removeEventListener("focus",refresh);window.removeEventListener("pageshow",refresh);document.removeEventListener("visibilitychange",visibility);};
  },[load]);

  const orders=page?.items??[];
  const visible=useMemo(()=>{
    const q=query.trim().toLocaleLowerCase();
    return orders.filter(o=>matches(o,filter)&&(!q||[o.orderNumber,o.shopName,...o.items.map(i=>i.productName)].some(x=>x.toLocaleLowerCase().includes(q))));
  },[orders,filter,query]);
  const filterLabel=(f:Filter)=>({all:t("common.all"),pending_payment:t("profile.orderTiles.pendingPayment"),processing:t("profile.orderTiles.toBeShipped"),shipped:t("profile.orderTiles.toReceive"),delivered:t("profile.orderTiles.completed"),closed:tr("ยกเลิก / คืนเงิน","Cancelled / refunded","ပယ်ဖျက် / ငွေပြန်အမ်း")} as const)[f];
  const status=(s:string)=>({pending_payment:tr("รอชำระเงิน","Awaiting payment","ငွေပေးချေရန် စောင့်နေ"),paid:tr("ชำระแล้ว","Paid","ပေးချေပြီး"),processing:tr("กำลังประมวลผล","Processing","ဆောင်ရွက်နေ"),shipped:tr("จัดส่งแล้ว","Shipped","ပို့ပြီး"),delivered:tr("ได้รับแล้ว","Delivered","လက်ခံရရှိပြီး"),cancelled:tr("ยกเลิกแล้ว","Cancelled","ပယ်ဖျက်ပြီး"),refunded:tr("คืนเงินแล้ว","Refunded","ငွေပြန်အမ်းပြီး"),unpaid:tr("ยังไม่ชำระ","Unpaid","မပေးချေရသေး"),failed:tr("ไม่สำเร็จ","Failed","မအောင်မြင်")} as Record<string,string>)[s]??s;
  function navigationState(f:Filter,q:string){return {buyerOrdersOwner:owner,buyerOrdersFilter:f,buyerOrdersQuery:q};}
  function choose(f:Filter,nextQuery=query) {setQuery(nextQuery);setParams(prev=>{const next=new URLSearchParams(prev);if(f==="all")next.delete("status");else next.set("status",f);return next;},{replace:true,state:navigationState(f,nextQuery)});}
  function changeQuery(value:string){const next=value.slice(0,200);setQuery(next);navigate(location.pathname+location.search,{replace:true,state:navigationState(filter,next)});}
  return <main className="mx-auto w-full max-w-6xl px-4 pb-28 pt-5 sm:px-6 md:pb-12">
    <nav aria-label={tr("เส้นทางหน้า","Breadcrumb","လမ်းညွှန်")} className="mb-4 flex items-center gap-1.5 text-xs text-muted-foreground"><Link to="/profile" className="hover:text-brand-strong">{t("nav.profile")}</Link><ChevronRight className="size-3" aria-hidden/><span>{t("nav.orders")}</span></nav>
    <div className="flex flex-wrap items-start justify-between gap-3"><div><h1 className="text-2xl font-bold tracking-tight sm:text-3xl">{tr("คำสั่งซื้อ","Orders","အော်ဒါများ")}</h1><p className="mt-1 text-sm text-muted-foreground">{tr("ติดตามสถานะ ค้นหา และดูรายละเอียดคำสั่งซื้อของคุณ","Track, search and view your order details","သင့်အော်ဒါအခြေအနေကို ရှာဖွေကြည့်ရှုပါ")}</p></div><Button variant="outline" className="min-h-11" disabled={busy} onClick={()=>void load()}><RefreshCw className={`size-4 ${busy?"animate-spin":""}`} aria-hidden/>{tr("รีเฟรช","Refresh","ပြန်ဖွင့်ပါ")}</Button></div>
    <div className="mt-5 flex items-start gap-2 rounded-squircle-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900"><AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden/><span>{tr("Stripe Sandbox เท่านั้น ไม่เรียกเก็บเงินจริง ไม่ถอนเงิน และไม่จัดส่งสินค้า","Stripe Sandbox only. No actual charge, withdrawal, or physical dispatch.","Stripe Sandbox သာဖြစ်သည်။ အမှန်တကယ် ငွေကောက်ခံခြင်း၊ ထုတ်ယူခြင်းနှင့် ပို့ဆောင်ခြင်း မရှိပါ။")}</span></div>
    <section className="mt-4 rounded-squircle-lg border bg-card">
      <div className="grid grid-cols-2 gap-1 border-b p-2 sm:grid-cols-3 lg:grid-cols-6">
        {filters.map(f=>{const Icon=icons[f];return <button key={f} aria-pressed={f===filter} onClick={()=>choose(f)} className={`flex min-h-16 min-w-0 flex-col items-center justify-center gap-1 rounded-squircle p-2 text-center text-xs font-medium focus-visible:outline-2 focus-visible:outline-brand ${f===filter?"bg-accent text-brand-strong":"text-muted-foreground hover:bg-secondary"}`}><Icon className="size-5 shrink-0" aria-hidden/>{filterLabel(f)}{page&&<span className="text-2xs tabular-nums">{orders.filter(o=>matches(o,f)).length}{page.cursor?"+":""}</span>}</button>})}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3 p-4">
        <label className="relative flex w-full items-center sm:max-w-md"><Search className="absolute left-3 size-4 text-muted-foreground" aria-hidden/><input className="h-11 w-full rounded-squircle border bg-white pl-9 pr-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-brand" type="search" maxLength={200} value={query} onChange={e=>changeQuery(e.target.value)} aria-label={tr("ค้นหาคำสั่งซื้อ","Search orders","အော်ဒါများရှာဖွေရန်")} placeholder={tr("เลขคำสั่งซื้อ ร้านค้า หรือสินค้า","Order number, shop or product","အော်ဒါနံပါတ်၊ ဆိုင် သို့မဟုတ် ကုန်ပစ္စည်း")}/></label>
        {page&&<p role="status" className="text-xs text-muted-foreground">{tr("พบในรายการที่โหลดแล้ว","Matches in loaded orders","ရယူပြီးသော အော်ဒါများတွင် တွေ့ရှိမှု")}: {visible.length} / {orders.length}{page.cursor?"+":""}</p>}
      </div>
    </section>
    {busy&&!page&&<div aria-busy="true" className="mt-4 space-y-3">{[1,2].map(i=><div key={i} className="h-32 animate-pulse rounded-squircle-lg border bg-white"/>)}</div>}
    {error&&<div role="alert" className="mt-4 flex items-start gap-3 rounded-squircle-lg border bg-card p-5"><AlertTriangle className="size-5 shrink-0 text-amber-600"/><div className="min-w-0 flex-1"><p className="text-sm">{error==="more"?tr("โหลดคำสั่งซื้อเพิ่มไม่ได้ ยังดูรายการที่ยืนยันแล้วได้","Could not load more orders. Previously confirmed orders remain available.","အော်ဒါများ ထပ်မရရှိနိုင်ပါ။ အတည်ပြုပြီးသော အော်ဒါများကို ဆက်ကြည့်နိုင်သည်။"):tr("ยังไม่สามารถโหลดข้อมูลได้ กรุณาลองใหม่","Data unavailable. Please try again.","အချက်အလက် မရရှိနိုင်သေးပါ။ ထပ်ကြိုးစားပါ။")}</p>{error==="initial"&&<Button variant="outline" className="mt-3 min-h-11" disabled={busy} onClick={()=>void load()}>{tr("ลองใหม่","Try again","ထပ်ကြိုးစားပါ")}</Button>}</div></div>}
    {page&&visible.length===0&&<div className="mt-4 rounded-squircle-lg border border-dashed bg-white p-10 text-center"><PackageSearch className="mx-auto size-9 text-brand" aria-hidden/><h2 className="mt-3 text-lg font-semibold">{orders.length===0?tr("ยังไม่มีคำสั่งซื้อ","No orders yet","အော်ဒါ မရှိသေးပါ"):tr("ไม่พบคำสั่งซื้อที่ตรงกัน","No matching loaded orders","ကိုက်ညီသော အော်ဒါ မတွေ့ပါ")}</h2><p className="mt-1 text-sm text-muted-foreground">{page.cursor?tr("โหลดประวัติเพิ่มเพื่อค้นหารายการอื่น","Load more history to find other orders","အခြားအော်ဒါများ ရှာရန် ထပ်ယူပါ။"):tr("เปลี่ยนตัวกรองหรือเลือกชมสินค้า","Change the filter or browse products","စစ်ထုတ်မှုကို ပြောင်းပါ သို့မဟုတ် ကုန်ပစ္စည်းများကြည့်ပါ")}</p>{orders.length>0?<Button variant="outline" className="mt-4" onClick={()=>choose("all","")}>{t("products.clearFilters")}</Button>:<Button asChild className="mt-4"><Link to="/products">{t("orders.goShopping")}</Link></Button>}</div>}
    <div className="mt-4 grid gap-4 lg:grid-cols-2">{visible.map(o=><article key={o.id} className="min-w-0 overflow-hidden rounded-squircle-lg border bg-card">
      <div className="flex flex-wrap items-start justify-between gap-2 border-b bg-slate-50/50 px-4 py-3">
        <div className="min-w-0"><p className="flex items-center gap-1.5 text-sm font-semibold"><Store className="size-4 shrink-0 text-brand" aria-hidden/><span className="break-words">{o.shopName}</span></p><p className="mt-1 break-all text-xs text-muted-foreground">{o.orderNumber} · {new Date(o.createdAt).toLocaleString(lang==="my"?"my-MM":lang==="th"?"th-TH":"en-US")}</p></div>
        <div className="flex flex-wrap gap-1"><Badge variant="outline" className={o.status==="pending_payment"?"border-amber-200 bg-amber-50 text-amber-800":o.status==="delivered"?"border-emerald-200 bg-accent text-emerald-700":""}>{status(o.status)}</Badge><Badge variant="outline">{status(o.paymentStatus)}</Badge></div>
      </div>
      <div className="divide-y px-4">{o.items.map(i=><div key={i.id} className="flex min-w-0 items-center gap-3 py-3"><OrderItemThumbnail url={i.imageUrl}/><div className="min-w-0 flex-1"><p className="break-words text-sm font-medium">{i.productName}</p>{i.variantName&&<p className="break-words text-xs text-muted-foreground">{i.variantName}</p>}<p className="text-xs text-muted-foreground">{i.quantity} × {thb(i.unitPriceSatang)}</p></div><span className="shrink-0 text-sm font-medium">{thb(i.subtotalSatang)}</span></div>)}</div>
      <div className="border-t px-4 py-3"><p className="flex items-start gap-2 break-words text-xs text-muted-foreground"><Truck className="size-4 shrink-0 text-brand" aria-hidden/><span>{tr("ขนส่งที่ลูกค้าเลือก","Buyer-selected delivery","ဝယ်သူ ရွေးထားသော ပို့ဆောင်မှု")}: {o.carrierName} · {o.serviceName}</span></p><dl className="mt-3 space-y-1 text-sm"><div className="flex justify-between gap-2"><dt>{tr("ค่าจัดส่ง","Delivery","ပို့ဆောင်ခ")}</dt><dd>{thb(o.shippingSatang)}</dd></div><div className="flex justify-between gap-2"><dt>{tr("ส่วนลด","Discount","လျှော့စျေး")}</dt><dd>{thb(o.discountSatang)}</dd></div><div className="flex justify-between gap-2 font-semibold"><dt>{tr("ยอดชำระทดสอบ","Test payment total","စမ်းသပ်ငွေပေးချေမှု စုစုပေါင်း")}</dt><dd>{thb(o.totalSatang)}</dd></div></dl></div>
      <div className="flex justify-end border-t bg-slate-50/50 px-4 py-3"><Button asChild variant="outline" className="min-h-11"><Link to={"/orders/"+o.id} state={navigationState(filter,query)}>{tr("รายละเอียด","Details","အသေးစိတ်")}<ArrowRight className="size-4" aria-hidden/></Link></Button></div>
    </article>)}</div>
    {page?.cursor&&<Button variant="outline" className="mt-4 min-h-11 w-full" disabled={busy} onClick={()=>void load(page.cursor)}>{busy&&<RefreshCw className="size-4 animate-spin"/>}{tr("โหลดเพิ่ม","Load more","ထပ်ရယူပါ")}</Button>}
  </main>;
}
