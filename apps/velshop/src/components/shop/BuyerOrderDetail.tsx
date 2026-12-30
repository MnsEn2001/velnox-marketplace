import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router";
import { AlertTriangle, ArrowLeft, Calendar, CheckCircle2, Circle, CreditCard, HelpCircle, Package, ReceiptText, RefreshCw, Store, Truck, XCircle } from "lucide-react";
import { Button } from "@velnox/shared/components/ui/button";
import { PrimaryOrderSupport } from "@velnox/shared/pages/PrimaryOrderSupport";
import { PrimaryReorderButton } from "@velnox/shared/pages/PrimaryReorderButton";
import { decodeDetail, orderId, thb, type PrimaryOrder } from "@velnox/shared/lib/primary-orders";
import { useLanguage } from "@/lib/i18n";
import { buyerOrdersState, ordersListPath } from "@/lib/buyer-order-navigation";
import { OrderItemThumbnail } from "./OrderItemThumbnail";
import { BuyerOrderStatus, buyerOrderStatusLabel, buyerPaymentStatusLabel } from "./BuyerOrderStatus";

export type BuyerDetailMode = "detail" | "tracking" | "payment";

/** One scoped read for each order route; no invented tracking event, timestamp,
 * payment retry or shipment action. Only sandbox order snapshot is authoritative. */
export function BuyerOrderDetail({owner,id,mode="detail"}:{owner:string;id?:string;mode?:BuyerDetailMode}) {
 const {lang,t}=useLanguage();const tr=(th:string,en:string,my:string)=>lang==="th"?th:lang==="my"?my:en;
 const navigate=useNavigate();
 const navigation=buyerOrdersState(useLocation().state,owner);
 const [data,setData]=useState<PrimaryOrder|null>(null),[busy,setBusy]=useState(true),[error,setError]=useState(false);
 const active=useRef<AbortController|null>(null),lock=useRef(false);
 const refresh=useCallback(async()=>{
   if(lock.current)return;
   const c=new AbortController();active.current?.abort();active.current=c;lock.current=true;
   setData(null);setBusy(true);setError(false);
   try{
     if(!orderId(owner)||!orderId(id))throw Error("Invalid order");
     const response=await fetch("/api/auth/provisional/commerce/orders/"+id,{credentials:"same-origin",cache:"no-store",redirect:"error",headers:{"X-Velnox-Order-Owner":owner},signal:AbortSignal.any([c.signal,AbortSignal.timeout(15000)])});
     if(c.signal.aborted)return;
     if(response.status===401){navigate("/auth?returnTo="+encodeURIComponent("/orders/"+id+(mode==="detail"?"":mode==="tracking"?"/tracking":"/pay")),{replace:true});throw Error("Unauthorized");}
     if(!response.ok)throw Error("Unavailable");
     const payload=await response.json();if(c.signal.aborted)return;
     const order=decodeDetail(payload,id);
     if(payload?.data?.owner!==owner||!order)throw Error("Invalid order");
     setData(order);
   }catch{if(!c.signal.aborted){setData(null);setError(true);}}
   finally{if(!c.signal.aborted){setBusy(false);lock.current=false;}}
 },[owner,id,mode,navigate]);
 useEffect(()=>{
   const clear=()=>{active.current?.abort();lock.current=false;setData(null);setBusy(true);setError(false);};
   const resume=()=>{clear();if(document.visibilityState!=="hidden")void refresh();};
   const visibility=()=>{if(document.visibilityState==="hidden")clear();else resume();};
   resume();document.addEventListener("visibilitychange",visibility);window.addEventListener("focus",resume);window.addEventListener("pageshow",resume);
   return()=>{active.current?.abort();lock.current=false;document.removeEventListener("visibilitychange",visibility);window.removeEventListener("focus",resume);window.removeEventListener("pageshow",resume);};
 },[refresh]);

 const title=mode==="tracking"?tr("ติดตามคำสั่งซื้อ (สถานะที่บันทึกไว้)","Track order (saved test status)","အော်ဒါ ခြေရာခံရန် (သိမ်းထားသော စမ်းသပ်အခြေအနေ)"):mode==="payment"?tr("สถานะการชำระเงินทดสอบ","Payment status (Sandbox)","စမ်းသပ်ငွေပေးချေမှု အခြေအနေ"):tr("รายละเอียดคำสั่งซื้อ","Order details","အော်ဒါ အသေးစိတ်");
 const steps=[{key:"created",text:tr("สร้างคำสั่งซื้อ","Order placed","အော်ဒါ တင်ပြီး"),icon:Calendar},{key:"paid",text:tr("บันทึกชำระแล้ว","Paid order state","ငွေပေးချေပြီး အော်ဒါအခြေအနေ"),icon:CreditCard},{key:"processing",text:tr("บันทึกดำเนินการ","Processing record","ဆောင်ရွက်မှု မှတ်တမ်း"),icon:Package},{key:"shipped",text:tr("บันทึกจัดส่ง","Shipping record","ပို့ဆောင်မှု မှတ်တမ်း"),icon:Truck},{key:"delivered",text:tr("บันทึกรับสินค้า","Delivery record","လက်ခံရရှိမှု မှတ်တမ်း"),icon:CheckCircle2}];
 const rank=data?({pending_payment:0,paid:1,processing:2,shipped:3,delivered:4} as Record<string,number>)[data.status]??-1:-1;
 const date=(v:string)=>new Date(v).toLocaleString(lang==="th"?"th-TH":lang==="my"?"my-MM":"en-US");
 const orderPath=orderId(id)?"/orders/"+id:"/orders";
 return <main className="mx-auto w-full max-w-6xl px-4 pt-5 pb-28 sm:px-6 md:pb-12">
   <Link state={navigation} to={mode==="detail"?ordersListPath(navigation,owner):orderPath} className="mb-3 inline-flex min-h-11 items-center gap-2 text-sm font-medium text-brand-strong hover:underline"><ArrowLeft className="size-4" aria-hidden/>{mode==="detail"?tr("กลับไปคำสั่งซื้อ","Back to orders","အော်ဒါများသို့ ပြန်သွားရန်"):tr("กลับไปรายละเอียด","Back to details","အသေးစိတ်သို့ ပြန်သွားရန်")}</Link>
   <div className="flex flex-wrap items-start justify-between gap-3"><h1 className="text-2xl font-bold tracking-tight sm:text-3xl">{title}</h1><Button variant="outline" className="min-h-11" disabled={busy} onClick={()=>void refresh()}><RefreshCw className={`size-4 ${busy?"animate-spin":""}`} aria-hidden/>{tr("รีเฟรช","Refresh","ပြန်ဖွင့်ပါ")}</Button></div>
   <p className="my-4 flex items-start gap-2 rounded-squircle-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900"><AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden/><span>{tr("Stripe Sandbox เท่านั้น ไม่เรียกเก็บเงินจริง ไม่ถอนเงิน และไม่จัดส่งสินค้า","Stripe Sandbox only. No actual charge, withdrawal, or physical dispatch.","Stripe Sandbox သာဖြစ်သည်။ အမှန်တကယ် ငွေကောက်ခံခြင်း၊ ထုတ်ယူခြင်းနှင့် ပို့ဆောင်ခြင်း မရှိပါ။")}</span></p>
   {busy&&<div aria-busy="true" className="space-y-3">{[1,2,3].map(i=><div key={i} className="h-24 animate-pulse rounded-squircle-lg border bg-white"/>)}</div>}
   {error&&<div role="alert" className="flex items-start gap-3 rounded-squircle-lg border bg-white p-5"><AlertTriangle className="size-5 shrink-0 text-amber-600"/><p className="text-sm">{tr("ยังไม่สามารถโหลดข้อมูลได้ กรุณาลองใหม่","Data unavailable. Please try again.","အချက်အလက် မရရှိနိုင်သေးပါ။ ထပ်ကြိုးစားပါ။")}</p></div>}
   {data&&<div className="grid gap-4 lg:grid-cols-3">
    <div className="min-w-0 space-y-4 lg:col-span-2">
     <section className="rounded-squircle-lg border bg-card p-4 sm:p-6" aria-label={tr("สถานะคำสั่งซื้อ","Order progress","အော်ဒါ အခြေအနေ")}>
      <div className="flex flex-wrap items-start justify-between gap-3"><div className="min-w-0"><p className="flex items-center gap-2 text-sm font-semibold"><Store className="size-4 shrink-0 text-brand" aria-hidden/>{data.shopName}</p><p className="mt-1 break-all font-semibold">{data.orderNumber}</p><p className="mt-1 text-xs text-muted-foreground">{date(data.createdAt)}</p></div><BuyerOrderStatus status={data.status} paymentStatus={data.paymentStatus}/></div>
      <h2 className="mt-5 border-t pt-4 text-lg font-semibold">{tr("ลำดับสถานะที่ระบบบันทึกไว้","Saved order status timeline","စနစ်တွင် သိမ်းထားသော အော်ဒါအခြေအနေ")}</h2>
      {rank<0?<p className="mt-3 flex items-center gap-2 rounded-squircle bg-secondary p-3 text-sm"><XCircle className="size-5 shrink-0" aria-hidden/>{buyerOrderStatusLabel(data.status,lang)}</p>:<ol className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-5">
       {steps.map((s,i)=>{const current=rank===i,done=rank>i;const Icon=s.icon;return <li aria-current={current?"step":undefined} key={s.key} className={`min-w-0 rounded-squircle border p-2.5 text-center text-xs ${current?"border-brand bg-accent text-brand-strong":done?"border-emerald-200 bg-white text-brand-strong":"bg-secondary text-muted-foreground"}`}><Icon className="mx-auto mb-1.5 size-5" aria-hidden/><span className="block font-medium">{s.text}</span>{current?<span className="mt-1 block">{tr("ปัจจุบัน","Current","လက်ရှိ")}</span>:done?<CheckCircle2 className="mx-auto mt-1 size-3.5" aria-hidden/>:<Circle className="mx-auto mt-1 size-3.5" aria-hidden/>}</li>})}</ol>}
      <p className="mt-3 text-xs text-muted-foreground">{tr("ลำดับนี้อ้างอิงสถานะคำสั่งซื้อที่บันทึกไว้เท่านั้น ไม่ใช่การยืนยันยอดชำระจากผู้ให้บริการหรือเหตุการณ์จากบริษัทขนส่ง","Progress reflects the saved order status only, not payment-provider confirmation or carrier tracking events.","ဤအစဉ်သည် သိမ်းထားသော အော်ဒါအခြေအနေကိုသာ ပြသည်။ ငွေပေးချေမှု အတည်ပြုချက် သို့မဟုတ် ပို့ဆောင်သူ၏ မှတ်တမ်းမဟုတ်ပါ။")}</p>
     </section>
     <section className="rounded-squircle-lg border bg-card p-4 sm:p-6" aria-label={tr("ข้อมูลการจัดส่ง","Delivery information","ပို့ဆောင်မှု အချက်အလက်")}>
      <h2 className="flex items-center gap-2 text-lg font-semibold"><Truck className="size-5 text-brand" aria-hidden/>{tr("ข้อมูลการจัดส่ง","Delivery information","ပို့ဆောင်မှု အချက်အလက်")}</h2>
      <p className="mt-3 text-sm text-muted-foreground">{tr("ขนส่งที่ลูกค้าเลือก","Buyer-selected delivery","ဝယ်သူ ရွေးထားသော ပို့ဆောင်မှု")}</p><p className="mt-1 break-words font-medium">{data.carrierName} · {data.serviceName}</p>
      <p className="mt-3 rounded-squircle bg-secondary p-3 text-sm">{tr("ยังไม่มีข้อมูลติดตามพัสดุจากผู้ให้บริการสำหรับคำสั่งซื้อทดสอบนี้","No carrier tracking events are available for this test order.","စမ်းသပ်အော်ဒါအတွက် ပို့ဆောင်သူ ခြေရာခံမှတ်တမ်း မရှိသေးပါ။")}</p>
      {mode!=="tracking"&&<Button variant="outline" className="mt-3 min-h-11 h-auto max-w-full whitespace-normal py-2 text-center" asChild><Link to={orderPath+"/tracking"} state={navigation}>{tr("ดูสถานะการจัดส่งที่บันทึกไว้","View delivery status record","သိမ်းထားသော ပို့ဆောင်မှု အခြေအနေကြည့်ရန်")}</Link></Button>}
     </section>
     {mode!=="tracking"&&<section className="rounded-squircle-lg border bg-card p-4 sm:p-6">
      <h2 className="flex items-center gap-2 text-lg font-semibold"><Package className="size-5 text-brand" aria-hidden/>{tr("สินค้าในคำสั่งซื้อ","Order items","အော်ဒါ ကုန်ပစ္စည်းများ")}</h2>
      <ul className="mt-3 divide-y">{data.items.map(i=><li key={i.id} className="flex min-w-0 items-start gap-2 py-3 text-sm"><OrderItemThumbnail url={i.imageUrl} size="size-11"/><div className="min-w-0 flex-1"><Link className="break-words font-medium hover:text-brand-strong hover:underline" to={"/products/"+i.productId}>{i.productName}</Link>{i.variantName&&<p className="break-words text-xs text-muted-foreground">{i.variantName}</p>}<p className="text-xs text-muted-foreground">{i.quantity} × {thb(i.unitPriceSatang)}</p></div><span className="max-w-28 break-all font-medium tabular-nums">{thb(i.subtotalSatang)}</span></li>)}</ul>
     </section>}
     {mode==="detail"&&<section className="rounded-squircle-lg border bg-card p-4 sm:p-6"><PrimaryReorderButton key={owner+":"+data.id} owner={owner} order={data.id} status={data.status}/><PrimaryOrderSupport key={owner+":"+data.id} seller={false} owner={owner} order={data.id}/></section>}
    </div>
    <aside className="min-w-0 space-y-4">
     <section className="rounded-squircle-lg border bg-card p-4 sm:p-6">
      <h2 className="flex items-center gap-2 text-lg font-semibold"><ReceiptText className="size-5 text-brand" aria-hidden/>{tr("สรุปยอดคำสั่งซื้อ","Order summary","အော်ဒါ အနှစ်ချုပ်")}</h2>
      <dl className="mt-4 space-y-3 text-sm">{[
        [tr("ค่าจัดส่ง","Delivery","ပို့ဆောင်ခ"),thb(data.shippingSatang)],[tr("ส่วนลด","Discount","လျှော့စျေး"),thb(data.discountSatang)],
        [tr("ยอดชำระทดสอบ","Test payment total","စမ်းသပ်ငွေပေးချေမှု စုစုပေါင်း"),thb(data.totalSatang)]
      ].map(([k,v],i)=><div key={k} className={`flex items-start justify-between gap-3 ${i===2?"border-t pt-3 font-semibold":""}`}><dt>{k}</dt><dd className="max-w-[50%] break-all text-right tabular-nums">{v}</dd></div>)}</dl>
      <p className="mt-4 text-sm">{tr("สถานะการชำระเงินทดสอบ","Test payment status","စမ်းသပ်ငွေပေးချေမှု အခြေအနေ")}: <strong>{buyerPaymentStatusLabel(data.paymentStatus,lang)}</strong></p>
      {mode!=="payment"&&<Button variant="outline" className="mt-3 min-h-11 h-auto w-full whitespace-normal py-2 text-center" asChild><Link to={orderPath+"/pay"} state={navigation}>{tr("ดูสถานะการชำระเงินทดสอบ","View payment status (Sandbox)","စမ်းသပ်ငွေပေးချေမှု အခြေအနေကြည့်ရန်")}</Link></Button>}
      {mode==="payment"&&<p className="mt-3 rounded-squircle bg-secondary p-3 text-sm">{tr("หน้านี้ตรวจสอบสถานะเท่านั้น ไม่เริ่มชำระเงินซ้ำ","This page checks status only; it does not retry a payment.","ဤစာမျက်နှာသည် အခြေအနေကိုသာ စစ်ဆေးသည်။ ထပ်မံပေးချေမှု မလုပ်ပါ။")}</p>}
     </section>
     <section className="rounded-squircle-lg border bg-card p-4 sm:p-6"><h2 className="flex items-center gap-2 text-lg font-semibold"><HelpCircle className="size-5 text-brand" aria-hidden/>{tr("ต้องการความช่วยเหลือ?","Need help?","အကူအညီ လိုပါသလား")}</h2><p className="mt-2 text-sm text-muted-foreground">{tr("ติดต่อทีมงานหรือดูคำแนะนำเกี่ยวกับคำสั่งซื้อ","Contact support or find order guidance.","အကူအညီ တောင်းရန် သို့မဟုတ် အော်ဒါ လမ်းညွှန်ကြည့်ရန်။")}</p><Button variant="outline" className="mt-3 min-h-11 w-full" asChild><Link to="/help">{t("help.title")}</Link></Button>{mode!=="detail"&&<Button variant="outline" className="mt-2 min-h-11 w-full" asChild><Link to={orderPath} state={navigation}>{tr("ดูรายละเอียดและคำขอ","Details and support requests","အသေးစိတ်နှင့် တောင်းဆိုမှုများ")}</Link></Button>}</section>
    </aside>
   </div>}
 </main>;
}
