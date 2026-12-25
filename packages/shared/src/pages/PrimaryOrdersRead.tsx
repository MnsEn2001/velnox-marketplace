import {PrimaryReorderButton} from "./PrimaryReorderButton";
import {PrimaryOrderSupport} from "./PrimaryOrderSupport";
import {useEffect,useRef,useState} from "react";
import {Link,useNavigate,useParams} from "react-router";
import {useLanguage} from "../lib/i18n";
import {Button} from "../components/ui/button";
import {Badge} from "../components/ui/badge";
import {AlertTriangle,ArrowLeft,Loader2,PackageSearch,RefreshCw,Wallet} from "lucide-react";
import {decodeOrders,decodeDetail,decodeCredits,orderId,thb,type PrimaryOrder,type Credit} from "../lib/primary-orders";
import {decodeSellerSession} from "../lib/provisional-seller";
type Mode="list"|"detail"|"credits";
export function PrimaryOrdersRead({seller=false,mode,buyerOwner}:{seller?:boolean;mode:Mode;buyerOwner?:string}){
 const {lang}=useLanguage(),tr=(th:string,en:string)=>lang==="th"?th:en;
 const {orderId:id}=useParams(),navigate=useNavigate();
 const [orders,setOrders]=useState<PrimaryOrder[]>([]),[credits,setCredits]=useState<Credit[]>([]),[total,setTotal]=useState<string|null>(null),[cursor,setCursor]=useState<string|null>(null);
 const [busy,setBusy]=useState(true),[error,setError]=useState(false),[loaded,setLoaded]=useState(false);
 const controller=useRef<AbortController|null>(null),lock=useRef(false),lastOwner=useRef<string|null>(null);
 const prefix=seller?"/api/auth/provisional-seller":"/api/auth/provisional/commerce",listPath=seller?"/seller/orders":"/orders";
 async function request(path:string,signal:AbortSignal,owner?:string){const res=await fetch(prefix+path,{headers:owner?{"X-Velnox-Order-Owner":owner}:{},credentials:"same-origin",cache:"no-store",redirect:"error",signal});if(res.status===401){if(!signal.aborted)navigate(seller?"/auth?marketplace=1":"/auth",{replace:true});throw Error("Unauthorized");}if(!res.ok)throw Error("Unavailable");return res.json();}
 async function load(more=false){if(lock.current)return;const c=new AbortController();controller.current?.abort();controller.current=c;lock.current=true;setBusy(true);setError(false);if(!more){setLoaded(false);setOrders([]);setCredits([]);setTotal(null);setCursor(null);}
 try{
 let owner=buyerOwner;
 if(seller){const me=decodeSellerSession(await request("/me",c.signal));if(!me||me.accountType!=="marketplace"||me.shop.status!=="active")throw Error("Session unavailable");owner=me.shop.id;}
 if(c.signal.aborted)return;
 if(!orderId(owner)||more&&lastOwner.current!==owner)throw Error("Account changed");
 lastOwner.current=owner;
 if(mode==="detail"&&!orderId(id))throw Error("Invalid ID");
 const url=mode==="detail"?"/orders/"+id:mode==="credits"?"/order-credits":"/orders";
 const response=await request(url+(more&&cursor?"?cursor="+encodeURIComponent(cursor):""),c.signal,owner);if(c.signal.aborted)return;
 if(response?.data?.owner!==owner)throw Error("Account changed");
 if(mode==="credits"){const page=decodeCredits(response);if(!page||more&&page.nextCursor===cursor)throw Error("Invalid credits");setTotal(page.totalSatang);setCredits(prev=>more?[...prev,...page.items.filter(i=>!prev.some(p=>p.orderId===i.orderId))]:page.items);setCursor(page.nextCursor);}
 else if(mode==="detail"){const detail=decodeDetail(response,id!);if(!detail)throw Error("Invalid detail");setOrders([detail]);}
 else {const page=decodeOrders(response);if(!page||more&&page.nextCursor===cursor)throw Error("Invalid orders");setOrders(prev=>more?[...prev,...page.items.filter(i=>!prev.some(p=>p.id===i.id))]:page.items);setCursor(page.nextCursor);}
 setLoaded(true);
 }catch{if(!c.signal.aborted){setError(true);setLoaded(false);setOrders([]);setCredits([]);setTotal(null);setCursor(null);}}finally{if(!c.signal.aborted){setBusy(false);lock.current=false;}}
 }
 useEffect(()=>{
  function clear(){controller.current?.abort();lock.current=false;lastOwner.current=null;setLoaded(false);setOrders([]);setCredits([]);setTotal(null);setCursor(null);setBusy(true);setError(false);}
  function refresh(){clear();if(document.visibilityState!=="hidden")void load();}
  function visibility(){if(document.visibilityState==="hidden")clear();else refresh();}
  refresh();
  window.addEventListener("focus",refresh);window.addEventListener("pageshow",refresh);document.addEventListener("visibilitychange",visibility);
  return()=>{controller.current?.abort();window.removeEventListener("focus",refresh);window.removeEventListener("pageshow",refresh);document.removeEventListener("visibilitychange",visibility);};
 },[seller,mode,id,buyerOwner]);
 const status=(s:string)=>(({pending_payment:tr("รอชำระเงิน","Awaiting payment"),paid:tr("ชำระแล้ว","Paid"),processing:tr("กำลังประมวลผล","Processing"),shipped:tr("จัดส่งแล้ว","Shipped"),delivered:tr("ได้รับแล้ว","Delivered"),cancelled:tr("ยกเลิกแล้ว","Cancelled"),refunded:tr("คืนเงินแล้ว","Refunded"),unpaid:tr("ยังไม่ชำระ","Unpaid"),failed:tr("ไม่สำเร็จ","Failed")}) as Record<string,string>)[s]??s;
 return <main className="mx-auto w-full max-w-6xl px-4 pt-6 pb-28 sm:px-6 sm:pt-10 md:pb-10">
 <div className="flex justify-between items-start gap-2"><div>{mode==="detail"&&<Link className="flex gap-1 text-sm text-brand font-medium mb-2" to={listPath}><ArrowLeft className="size-4"/>{tr("กลับไปคำสั่งซื้อ","Back to orders")}</Link>}<h1 className="text-2xl font-bold tracking-tight sm:text-3xl">{mode==="credits"?tr("ยอดเงินจำลอง","Simulated balance"):mode==="detail"?tr("รายละเอียดคำสั่งซื้อ","Order details"):tr("คำสั่งซื้อ","Orders")}</h1></div><Button variant="outline" disabled={busy} onClick={()=>void load()}><RefreshCw className="size-4"/>{tr("รีเฟรช","Refresh")}</Button></div>
 <p className="my-4 rounded-xl bg-amber-50 text-amber-900 px-4 py-3 text-sm">{tr("Stripe Sandbox เท่านั้น ไม่เรียกเก็บเงินจริง ไม่ถอนเงิน และไม่จัดส่งสินค้า","Stripe Sandbox only. No actual charge, withdrawal, or physical dispatch.")}</p>
 {busy&&!loaded&&<div aria-busy="true" className="space-y-3">{[1,2,3].map(i=><div key={i} className="h-20 animate-pulse rounded-xl border bg-white"/>)}</div>}
 {error&&<div role="alert" className="rounded-xl border bg-white p-5 flex items-center gap-3"><AlertTriangle className="text-amber-600 size-5"/><p className="text-sm">{tr("ยังไม่สามารถโหลดข้อมูลได้ กรุณาลองใหม่","Data unavailable. Please try again.")}</p></div>}
 {loaded&&mode==="credits"&&total!==null&&<><div className="rounded-xl border bg-white p-5"><Wallet className="size-5 text-brand"/><p className="text-2xl font-bold mt-2">{thb(total)}</p><p className="text-sm text-slate-500">{tr("ยอดจำลองสะสม ไม่สามารถถอน","Total simulated credits, not withdrawable")}</p></div><div className="mt-4 space-y-2">{credits.map(x=><Link className="flex justify-between items-start gap-2 rounded-xl border bg-white p-4" to={listPath+"/"+x.orderId} key={x.orderId}><div className="min-w-0"><p className="font-semibold break-words">{x.shopName}</p><p className="text-xs text-slate-500">{new Date(x.creditedAt).toLocaleString(lang)}</p></div><span className="font-bold">{thb(x.creditedSatang)}</span></Link>)}</div>{credits.length===0&&<p className="mt-4 text-sm text-slate-500">{tr("ยังไม่มียอดจำลอง","No simulated credits yet")}</p>}</>}
 {loaded&&mode!=="credits"&&orders.length===0&&<div className="rounded-xl border border-dashed p-12 text-center bg-white"><PackageSearch className="mx-auto size-8 text-brand"/><p className="mt-3">{tr("ยังไม่มีคำสั่งซื้อ","No orders yet")}</p></div>}
 <div className="space-y-4">{loaded&&orders.map(o=><article key={o.id} className="rounded-xl border bg-white p-4 sm:p-6"><div className="flex flex-wrap justify-between gap-2 items-start"><div className="min-w-0"><p className="text-sm text-slate-500">{o.shopName}</p><p className="font-semibold break-all">{o.orderNumber}</p><p className="text-xs text-slate-500">{new Date(o.createdAt).toLocaleString(lang)}</p></div><div className="flex flex-wrap gap-2"><Badge variant="outline">{status(o.status)}</Badge><Badge variant="outline">{status(o.paymentStatus)}</Badge></div></div><div className="my-4 divide-y border-y">{o.items.map(i=><div key={i.id} className="py-3 flex gap-2 justify-between text-sm"><div><p className="font-medium break-words">{i.productName}</p>{i.variantName&&<p className="text-xs text-slate-500">{i.variantName}</p>}<p className="text-xs text-slate-500">{i.quantity} × {thb(i.unitPriceSatang)}</p></div><span>{thb(i.subtotalSatang)}</span></div>)}</div><p className="text-sm break-words">{tr("ขนส่งที่ลูกค้าเลือก","Buyer-selected delivery")}: {o.carrierName} · {o.serviceName}</p><div className="mt-3 grid gap-1 text-sm"><p className="flex justify-between">{tr("ค่าจัดส่ง","Delivery")}<span>{thb(o.shippingSatang)}</span></p><p className="flex justify-between">{tr("ส่วนลด","Discount")}<span>{thb(o.discountSatang)}</span></p><p className="flex justify-between font-semibold">{tr("ยอดชำระทดสอบ","Test payment total")}<span>{thb(o.totalSatang)}</span></p></div>{mode==="detail"&&!seller&&lastOwner.current&&<PrimaryReorderButton key={lastOwner.current+":"+o.id} owner={lastOwner.current} order={o.id} status={o.status}/>}{mode==="detail"&&lastOwner.current&&<PrimaryOrderSupport key={lastOwner.current+":"+o.id} seller={seller} owner={lastOwner.current} order={o.id}/>}{mode==="list"&&<Link to={listPath+"/"+o.id} className="mt-4 inline-flex text-sm text-brand font-semibold">{tr("รายละเอียด","Details")}</Link>}</article>)}</div>
 {loaded&&cursor&&<Button variant="outline" className="mt-4 w-full" disabled={busy} onClick={()=>void load(true)}>{busy&&<Loader2 className="size-4 animate-spin"/>}{tr("โหลดเพิ่ม","Load more")}</Button>}
 </main>;
}
