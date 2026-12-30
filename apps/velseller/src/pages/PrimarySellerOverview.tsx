import {useEffect,useRef,useState} from "react";
import {Link,useNavigate} from "react-router";
import {ArrowUpRight,Boxes,ClipboardCheck,MessageCircle,Package,RefreshCw,ShoppingBag,Store,Truck,Wallet,ShieldCheck,AlertTriangle} from "lucide-react";
import {Button} from "@velnox/shared/components/ui/button";
import {Badge} from "@velnox/shared/components/ui/badge";
import {useLanguage} from "@velnox/shared/lib/i18n";
import {decodeOrders,decodeCredits,thb,type PrimaryOrder} from "@velnox/shared/lib/primary-orders";
import {primarySellerRequest,primarySession,productList,type Product} from "@/lib/primary-seller-products";
import PrimarySellerHeader from "@/components/PrimarySellerHeader";

type Seller=NonNullable<ReturnType<typeof primarySession>>;
type Snapshot={session:Seller;products:Product[]|null;orders:PrimaryOrder[]|null;hasMore:boolean;balance:string|null};
const prefix="/api/auth/provisional-seller";
async function orderRead(path:string,owner:string,signal:AbortSignal){
 const res=await fetch(prefix+path,{credentials:"same-origin",cache:"no-store",redirect:"error",signal:AbortSignal.any([signal,AbortSignal.timeout(15000)]),headers:{"X-Velnox-Order-Owner":owner}});
 const payload=await res.json().catch(()=>null);
 if(!res.ok||payload?.data?.owner!==owner)throw Error("Unavailable");
 return payload;
}
export default function PrimarySellerOverview(){
 const {lang}=useLanguage(),th=lang==="th",tr=(a:string,b:string)=>th?a:b,navigate=useNavigate();
 const [snapshot,setSnapshot]=useState<Snapshot|null>(null),[busy,setBusy]=useState(true),[error,setError]=useState(false),[updated,setUpdated]=useState<Date|null>(null);
 const controller=useRef<AbortController|null>(null);
 async function load(){
  controller.current?.abort();const c=new AbortController();controller.current=c;
  setSnapshot(null);setBusy(true);setError(false);setUpdated(null);
  try{
   const me=await primarySellerRequest("me","GET",undefined,c.signal);
   if(c.signal.aborted)return;
   if(me.status===401){navigate("/auth?marketplace=1",{replace:true});return;}
   const session=me.ok?primarySession(me.payload):null;
   if(!session)throw Error("Unavailable");
   const owner=session.shop.id;
   const [p,o,b]=await Promise.allSettled([
    primarySellerRequest("products","GET",undefined,c.signal,owner),
    orderRead("/orders",owner,c.signal),
    orderRead("/order-credits",owner,c.signal),
   ]);
   if(c.signal.aborted)return;
   // Never display a snapshot for an account that changed while it was fetched.
   const latest=await primarySellerRequest("me","GET",undefined,c.signal);
   if(c.signal.aborted)return;
   if(latest.status===401){navigate("/auth?marketplace=1",{replace:true});return;}
   if(!latest.ok||primarySession(latest.payload)?.shop.id!==owner)throw Error("Account changed");
   if(p.status==="fulfilled"&&p.value.status===401){navigate("/auth?marketplace=1",{replace:true});return;}
   const items=p.status==="fulfilled"&&p.value.ok?productList(p.value.payload):null;
   const orders=o.status==="fulfilled"?decodeOrders(o.value):null;
   const credits=b.status==="fulfilled"?decodeCredits(b.value):null;
   const safeItems=items&&items.every(row=>row.shopId===owner)?items:null;
   const safeOrders=orders&&orders.items.every(row=>row.shopId===owner)?orders:null;
   const safeCredits=credits&&credits.items.every(row=>row.shopId===owner)?credits:null;
   setSnapshot({session,products:safeItems,orders:safeOrders?.items??null,hasMore:!!safeOrders?.nextCursor,balance:safeCredits?.totalSatang??null});
   setUpdated(new Date());
  }catch{if(!c.signal.aborted)setError(true);}
  finally{if(!c.signal.aborted)setBusy(false);}
 }
 useEffect(()=>{
  const clear=()=>{controller.current?.abort();setSnapshot(null);setUpdated(null);setBusy(true);};
  const refresh=()=>{if(document.visibilityState==="visible")void load();else clear();};
  void load();window.addEventListener("focus",refresh);window.addEventListener("pageshow",refresh);document.addEventListener("visibilitychange",refresh);
  return()=>{controller.current?.abort();window.removeEventListener("focus",refresh);window.removeEventListener("pageshow",refresh);document.removeEventListener("visibilitychange",refresh)};
 },[]);
 const products=snapshot?.products??null,orders=snapshot?.orders??null;
 const pending=products?.filter(p=>p.status==="pending_review").length;
 const low=products?.filter(p=>["published","draft"].includes(p.status)&&p.inventory.available<=5).length;
 const state=(s:string)=>({pending_payment:tr("รอชำระเงิน","Awaiting payment"),paid:tr("ชำระแล้ว","Paid"),processing:tr("กำลังดำเนินการ","Processing"),shipped:tr("จัดส่งแล้ว","Shipped"),delivered:tr("ได้รับแล้ว","Delivered"),cancelled:tr("ยกเลิกแล้ว","Cancelled"),refunded:tr("คืนเงินแล้ว","Refunded")})[s]??s;
 const verified=snapshot?.session.shop.verificationStatus==="verified";
 const metrics=[
  {label:tr("สินค้าในรายการ","Products in snapshot"),value:products?.length,to:"/seller/shop",Icon:Package,sub:tr("รายการที่ระบบส่งกลับ","Returned catalog items")},
  {label:tr("รอตรวจสอบ","Pending review"),value:pending,to:"/seller/shop?status=pending_review",Icon:ClipboardCheck,sub:tr("สินค้ารออนุมัติ","Products awaiting review")},
  {label:tr("สต็อกต่ำ / หมด","Low / out of stock"),value:low,to:"/seller/inventory?stock=low",Icon:Boxes,sub:tr("สินค้าเผยแพร่/ฉบับร่าง ที่มีไม่เกิน 5 ชิ้น","Published/draft with ≤5 available")},
  {label:tr("ยอดจำลองสะสม","Simulated balance"),value:snapshot?.balance!==null&&snapshot?.balance!==undefined?thb(snapshot.balance):undefined,to:"/seller/income",Icon:Wallet,sub:tr("ถอนเงินไม่ได้","Not withdrawable")},
 ];
 const actions=[
  {to:"/seller/shop",Icon:Package,name:tr("จัดการสินค้า","Manage products"),desc:tr("สร้างฉบับร่าง แก้ไขรูปสินค้าและส่งตรวจสอบ","Create drafts, edit images and submit for review")},
  {to:"/seller/inventory",Icon:Boxes,name:tr("จัดการคลังสินค้า","Inventory"),desc:tr("จำนวนในคลังและที่สำรองไว้","View available and reserved stock")},
  {to:"/seller/fulfillment",Icon:Truck,name:tr("ข้อมูลจัดส่ง","Shipping profile"),desc:tr("กำหนดต้นทางและขนาดพัสดุ","Configure origin and packed dimensions")},
  {to:"/seller/orders",Icon:ShoppingBag,name:tr("คำสั่งซื้อ","Order management"),desc:tr("ดูรายการซื้อ ขนส่งที่ผู้ซื้อเลือก และรายละเอียด","View orders, buyer-selected carrier and details")},
  {to:"/seller/orders?view=after-sales",Icon:ClipboardCheck,name:tr("บริการหลังการขาย","After-sales requests"),desc:tr("ตรวจคำขอยกเลิกและคืนสินค้าของคำสั่งซื้อที่โหลดแล้ว","Check cancellation and return requests for loaded orders")},
  {to:"/seller/chat",Icon:MessageCircle,name:tr("กล่องข้อความ","Message inbox"),desc:tr("ตอบกลับลูกค้าผ่านระบบแชท","Reply to customers through the inbox")},
  {to:"/seller/profile",Icon:Store,name:tr("ตั้งค่าร้านค้า","Shop settings"),desc:tr("ดูสถานะร้านค้าและแก้ไขชื่อหรือคำอธิบาย","View shop status and edit your name or description")},
 ];
 return <div className="primary-seller-page min-h-screen bg-background text-slate-900">
  <PrimarySellerHeader/>
  <main className="mx-auto w-full max-w-6xl space-y-6 px-4 py-6 sm:px-6 sm:py-8">
   <div className="flex flex-wrap items-start justify-between gap-3"><div><p className="text-xs font-semibold tracking-wide text-brand-deep">SELLER CENTER</p><h1 className="mt-1 text-2xl font-bold">{tr("ภาพรวมร้านค้า","Seller overview")}</h1><p className="mt-1 text-sm text-slate-500">{tr("จัดการงานร้านค้าทั้งหมดจากที่เดียว","See and manage your shop operations in one place")}</p></div>
   <Button variant="outline" className="min-h-11" disabled={busy} onClick={()=>void load()}><RefreshCw className={"size-4 "+(busy?"animate-spin":"")}/>{tr("รีเฟรชข้อมูล","Refresh data")}</Button></div>
   {busy&&<div aria-busy="true" aria-label={tr("กำลังโหลดข้อมูล","Loading data")} className="grid grid-cols-2 gap-3 xl:grid-cols-4">{[1,2,3,4].map(i=><div key={i} className="h-36 animate-pulse rounded-squircle-lg border bg-white"/>)}</div>}
   {error&&<div role="alert" className="flex flex-wrap items-center gap-3 rounded-squircle-lg border bg-white p-4 text-sm"><AlertTriangle className="size-5 text-amber-600"/>{tr("โหลดข้อมูลร้านค้าไม่ได้ กรุณาลองใหม่","Unable to load your shop. Please retry.")}<Button variant="outline" onClick={()=>void load()}>{tr("ลองใหม่","Retry")}</Button></div>}
   {snapshot&&<>
    <section aria-label={tr("ข้อมูลร้านค้า","Shop information")} className="flex flex-wrap justify-between gap-4 rounded-squircle-lg border bg-white p-5">
     <div className="flex min-w-0 items-center gap-4"><span className="flex size-12 shrink-0 items-center justify-center rounded-squircle bg-emerald-50 text-brand-deep"><Store className="size-6"/></span><div className="min-w-0"><h2 className="break-words font-semibold">{snapshot.session.shop.name}</h2><p className="text-xs text-slate-500">{updated&&tr("อัปเดต","Updated")+" "+updated.toLocaleTimeString(th?"th-TH":"en-US")}</p></div></div>
     <div className="flex flex-wrap items-center gap-2"><Badge className={verified?"border-0 bg-emerald-50 text-brand-deep":"border-0 bg-amber-50 text-amber-800"}><ShieldCheck className="size-3.5"/>{verified?tr("ยืนยันร้านค้าแล้ว","Verified shop"):tr("ยังไม่ยืนยันร้านค้า","Shop not verified")}</Badge><Button variant="outline" asChild className="min-h-11"><Link to="/seller/profile">{tr("ดูข้อมูลร้านค้า","View shop")}<ArrowUpRight className="size-4"/></Link></Button></div>
    </section>
    <section aria-label={tr("ตัวเลขสำคัญ","Key figures")} className="grid grid-cols-2 gap-3 xl:grid-cols-4">
    {metrics.map(({label,value,to,Icon,sub})=><Link key={label} to={to} className="min-w-0 rounded-squircle-lg border bg-white p-4 transition-colors hover:border-brand focus-visible:outline-2 focus-visible:outline-brand"><div className="flex items-start justify-between gap-2"><span className="flex size-10 items-center justify-center rounded-squircle-sm bg-slate-100 text-brand-deep"><Icon className="size-5"/></span><ArrowUpRight className="size-4 shrink-0 text-slate-400"/></div><p className="mt-3 text-sm font-medium text-slate-600">{label}</p><p className="mt-1 break-all text-2xl font-bold tabular-nums">{value??tr("ไม่พร้อม","Unavailable")}</p><p className="mt-1 text-xs text-slate-500">{sub}</p></Link>)}</section>
    <p className="rounded-squircle border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">{tr("ชำระเงินผ่าน Stripe Sandbox เท่านั้น ไม่มีเงินจริงและยังไม่จัดส่งพัสดุจริง","Stripe Sandbox only: no actual charges, payouts or physical dispatch.")}</p>
    {orders!==null&&<section className="grid grid-cols-2 gap-3 sm:grid-cols-3" aria-label={tr("งานคำสั่งซื้อ","Order work queue")}>{[{status:"pending_payment",label:tr("รอชำระเงิน","Awaiting payment"),count:orders.filter(x=>x.status==="pending_payment").length},{status:"ready",label:tr("รอดำเนินการ","To process"),count:orders.filter(x=>x.status==="paid"||x.status==="processing").length},{status:"shipped",label:tr("กำลังจัดส่ง","Shipped"),count:orders.filter(x=>x.status==="shipped").length}].map(x=><Link key={x.status} to={"/seller/orders?status="+x.status} className="min-w-0 rounded-squircle-lg border bg-white p-3 hover:border-brand focus-visible:outline-2 focus-visible:outline-brand"><div className="flex items-start justify-between gap-2"><p className="text-sm font-medium text-slate-600">{x.label}</p><ArrowUpRight className="size-4 shrink-0 text-slate-400"/></div><p className="mt-2 text-xl font-bold tabular-nums">{x.count}</p><p className="mt-1 text-xs text-slate-500">{tr("จากรายการที่โหลดแล้ว","Loaded orders only")}</p></Link>)}</section>}
    <section className="rounded-squircle-lg border bg-white p-4 sm:p-5" aria-labelledby="recent-orders"><div className="mb-4 flex flex-wrap items-center justify-between gap-2"><div><h2 id="recent-orders" className="text-lg font-semibold">{tr("คำสั่งซื้อล่าสุด","Recent orders")}</h2><p className="text-xs text-slate-500">{tr("ข้อมูลจากคำสั่งซื้อของร้านนี้เท่านั้น","Only orders belonging to this shop")}</p></div><Button asChild variant="outline" className="min-h-11"><Link to="/seller/orders">{tr("ดูทั้งหมด","View all")}<ArrowUpRight className="size-4"/></Link></Button></div>
    {orders===null?<p role="status" className="rounded-squircle bg-slate-50 p-4 text-sm text-slate-600">{tr("โหลดคำสั่งซื้อไม่ได้","Order data unavailable")}</p>:orders.length===0?<p className="rounded-squircle bg-slate-50 p-5 text-center text-sm text-slate-500">{tr("ยังไม่มีคำสั่งซื้อ","No orders yet")}</p>:<div className="divide-y">{orders.slice(0,5).map(order=><Link key={order.id} to={"/seller/orders/"+order.id} className="flex flex-wrap items-center justify-between gap-2 py-3 text-sm hover:text-brand-deep focus-visible:outline-2 focus-visible:outline-brand"><div className="min-w-0"><p className="break-all font-semibold">{order.orderNumber}</p><p className="text-xs text-slate-500">{new Date(order.createdAt).toLocaleDateString(th?"th-TH":"en-US")}</p></div><div className="flex flex-wrap items-center gap-3"><Badge variant="outline">{state(order.status)}</Badge><span className="font-semibold tabular-nums">{thb(order.totalSatang)}</span><ArrowUpRight className="size-4"/></div></Link>)}</div>}
    {snapshot.hasMore&&<p className="mt-3 text-xs text-slate-500">{tr("ดูรายการเพิ่มเติมในหน้าคำสั่งซื้อ","More records are available on the Orders page")}</p>}
    </section>
    <section aria-labelledby="workspaces"><h2 id="workspaces" className="mb-3 text-lg font-semibold">{tr("งานร้านค้า","Shop workspaces")}</h2><div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">{actions.map(({to,Icon,name,desc})=><Link key={to} to={to} className="flex items-start gap-3 rounded-squircle-lg border bg-white p-4 hover:border-brand focus-visible:outline-2 focus-visible:outline-brand"><span className="flex size-11 shrink-0 items-center justify-center rounded-squircle bg-emerald-50 text-brand-deep"><Icon className="size-5"/></span><div className="min-w-0 flex-1"><p className="font-semibold">{name}</p><p className="mt-1 text-xs leading-relaxed text-slate-500">{desc}</p></div><ArrowUpRight className="size-4 shrink-0 text-slate-400"/></Link>)}</div></section>
   </>}
  </main>
 </div>;
}
