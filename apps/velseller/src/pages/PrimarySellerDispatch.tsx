import {useEffect,useRef,useState} from "react";
import {Link,useNavigate} from "react-router";
import {AlertTriangle,MapPin,Package,RefreshCw,Truck,ShieldCheck} from "lucide-react";
import {Button} from "@velnox/shared/components/ui/button";
import {Input} from "@velnox/shared/components/ui/input";
import {Badge} from "@velnox/shared/components/ui/badge";
import {useLanguage} from "@velnox/shared/lib/i18n";
import {primarySellerRequest,primarySession,productList,type Product} from "@/lib/primary-seller-products";
import {fulfillmentRequest,type OriginProfile} from "@/lib/primary-seller-fulfillment";
import PrimarySellerHeader from "@/components/PrimarySellerHeader";
import PrimarySellerFulfillment from "./PrimarySellerFulfillment";

type Seller=NonNullable<ReturnType<typeof primarySession>>;
export default function PrimarySellerDispatch(){
 const {lang}=useLanguage(),tr=(a:string,b:string)=>lang==="th"?a:b,navigate=useNavigate();
 const [seller,setSeller]=useState<Seller|null>(null),[products,setProducts]=useState<Product[]|null>(null),[origin,setOrigin]=useState<OriginProfile|null>(null),[busy,setBusy]=useState(true),[error,setError]=useState(false),[dialog,setDialog]=useState<{product:Product|null}|null>(null),[q,setQ]=useState("");
 const controller=useRef<AbortController|null>(null);
 async function load(){
  controller.current?.abort();const c=new AbortController();controller.current=c;
  setSeller(null);setProducts(null);setOrigin(null);setBusy(true);setError(false);
  try{
   const me=await primarySellerRequest("me","GET",undefined,c.signal);if(c.signal.aborted)return;
   if(me.status===401){navigate("/auth?marketplace=1",{replace:true});return;}
   const s=me.ok?primarySession(me.payload):null;if(!s)throw Error();
   const [items,o]=await Promise.allSettled([primarySellerRequest("products","GET",undefined,c.signal,s.shop.id),s.shop.verificationStatus==="verified"?fulfillmentRequest(s.shop.id,null,undefined,c.signal):Promise.resolve(null)]);
   if(c.signal.aborted)return;
   const latest=await primarySellerRequest("me","GET",undefined,c.signal);
   if(c.signal.aborted)return;const current=latest.ok?primarySession(latest.payload):null;
   if(latest.status===401){navigate("/auth?marketplace=1",{replace:true});return;}
   if(!current||current.shop.id!==s.shop.id||current.shop.verificationStatus!==s.shop.verificationStatus)throw Error();
   if(items.status==="fulfilled"&&items.value.status===401){navigate("/auth?marketplace=1",{replace:true});return;}
   const rows=items.status==="fulfilled"&&items.value.ok?productList(items.value.payload):null;
   const validRows=rows&&rows.every(x=>x.shopId===s.shop.id)?rows:null;
   setProducts(validRows);setSeller(s);
   if(o.status==="fulfilled"&&o.value&&"origin" in o.value)setOrigin(o.value);
  }catch{if(!c.signal.aborted)setError(true);}
  finally{if(!c.signal.aborted)setBusy(false);}
 }
 useEffect(()=>{void load();return()=>controller.current?.abort()},[]);
 function close(){setDialog(null);void load();}
 const verified=seller?.shop.verificationStatus==="verified";
 const filtered=products?.filter(p=>(p.name+" "+p.categorySlug).toLowerCase().includes(q.trim().toLowerCase()))??[];
 return <div className="primary-seller-page min-h-screen bg-background text-slate-900"><PrimarySellerHeader/>
 <main className="mx-auto w-full max-w-6xl space-y-6 px-4 py-6 sm:px-6 sm:py-8">
  <div className="flex flex-wrap items-start justify-between gap-3"><div><p className="flex items-center gap-2 text-xs font-semibold text-brand-deep"><Truck className="size-4"/>{tr("การจัดการร้านค้า","SHOP OPERATIONS")}</p><h1 className="mt-1 text-2xl font-bold">{tr("การจัดส่ง","Fulfillment")}</h1><p className="mt-1 text-sm text-slate-500">{tr("จัดการข้อมูลต้นทางและพัสดุสำหรับการคำนวณค่าขนส่ง","Manage routing and parcel data for delivery calculations")}</p></div><Button variant="outline" disabled={busy} className="min-h-11" onClick={()=>void load()}><RefreshCw className={"size-4 "+(busy?"animate-spin":"")}/>{tr("รีเฟรชข้อมูล","Refresh data")}</Button></div>
  <div className="rounded-squircle border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">{tr("ผู้ซื้อเป็นผู้เลือกขนส่งเอง ร้านค้าระบุข้อมูลพัสดุจริงเท่านั้น การจองขนส่งและจัดส่งจริงยังไม่เปิดใช้","Buyers choose their carriers. Sellers provide actual parcel measurements only. Shipment booking and physical dispatch are not enabled.")}</div>
  {busy&&<div aria-busy="true" className="h-40 animate-pulse rounded-squircle-lg border bg-white"/>}
  {error&&<div role="alert" className="flex flex-wrap items-center gap-3 rounded-squircle-lg border bg-white p-4 text-sm"><AlertTriangle className="size-5 text-amber-600"/>{tr("โหลดข้อมูลไม่ได้ กรุณาลองใหม่","Unable to load data. Please retry.")}<Button variant="outline" onClick={()=>void load()}>{tr("ลองใหม่","Retry")}</Button></div>}
  {seller&&<>
   {!verified&&<div className="flex flex-wrap items-center gap-3 rounded-squircle-lg border bg-white p-4 text-sm"><ShieldCheck className="size-5 text-amber-600"/><p className="flex-1">{tr("ยืนยันร้านค้าก่อนแก้ข้อมูลจัดส่ง","Shop verification is required to edit shipping data")}</p><Button asChild variant="outline"><Link to="/seller/profile">{tr("ดูสถานะร้านค้า","View shop status")}</Link></Button></div>}
   <section className="rounded-squircle-lg border bg-white p-4 sm:p-5" aria-labelledby="dispatch-origin"><div className="flex flex-wrap items-start justify-between gap-3"><div className="flex items-center gap-3"><span className="flex size-11 shrink-0 items-center justify-center rounded-squircle bg-emerald-50 text-brand-deep"><MapPin className="size-5"/></span><div><h2 id="dispatch-origin" className="font-semibold">{tr("ต้นทางจัดส่ง","Dispatch origin")}</h2><p className="text-xs text-slate-500">{tr("ข้อมูลส่วนตัวของร้านค้า","Private shop routing information")}</p></div></div><Button className="min-h-11" variant="outline" disabled={!verified} onClick={()=>setDialog({product:null})}>{tr("ดูและแก้ไขต้นทาง","View and edit origin")}</Button></div>
   {origin?.origin?<dl className="mt-4 grid gap-3 rounded-squircle bg-slate-50 p-4 text-sm sm:grid-cols-2">{[[tr("รหัสไปรษณีย์","Postcode"),origin.origin.postcode],[tr("จังหวัด","Province"),origin.origin.province],[tr("อำเภอ/เขต","District"),origin.origin.district],[tr("ตำบล/แขวง","Subdistrict"),origin.origin.subdistrict]].map(([k,v])=><div key={k}><dt className="text-xs text-slate-500">{k}</dt><dd className="break-words font-medium">{v}</dd></div>)}</dl>:<p className="mt-4 rounded-squircle bg-slate-50 p-4 text-sm text-slate-600">{!verified?tr("ยังไม่ยืนยันร้านค้า","Shop not verified"):origin?tr("ยังไม่ได้ระบุต้นทาง","No origin recorded"):tr("โหลดข้อมูลต้นทางไม่ได้ กรุณาลองใหม่","Origin data unavailable. Please retry.")}</p>}
   </section>
   <section className="rounded-squircle-lg border bg-white p-4 sm:p-5" aria-labelledby="parcel-title"><div className="flex flex-wrap items-start justify-between gap-3"><div><h2 id="parcel-title" className="text-lg font-semibold">{tr("ข้อมูลขนาดพัสดุสินค้า","Product parcel dimensions")}</h2><p className="text-xs text-slate-500">{tr("แก้ไขน้ำหนักและขนาดบรรจุภัณฑ์ของสินค้า/ตัวเลือก","Edit packed weight and dimensions by product or variant")}</p></div><Input className="h-11 w-full sm:w-64" aria-label={tr("ค้นหาสินค้าพัสดุ","Search parcel products")} placeholder={tr("ค้นหาสินค้า","Find a product")} value={q} onChange={e=>setQ(e.target.value)}/></div>
   {products===null?<p className="mt-4 rounded-squircle bg-slate-50 p-4 text-sm">{tr("โหลดรายการสินค้าไม่ได้","Product list unavailable")}</p>:filtered.length===0?<p className="mt-4 rounded-squircle bg-slate-50 p-5 text-center text-sm text-slate-600">{tr("ไม่พบสินค้า","No products found")}</p>:<ul className="mt-4 divide-y">{filtered.map(p=><li key={p.id} className="flex flex-wrap items-center justify-between gap-3 py-3"><div className="flex min-w-0 flex-1 items-center gap-2"><Package className="size-5 shrink-0 text-slate-500"/><div className="min-w-0"><p className="break-words text-sm font-semibold">{p.name}</p><Badge variant="outline">{({draft:tr("ฉบับร่าง","Draft"),pending_review:tr("รอตรวจสอบ","Pending review"),published:tr("ประกาศขาย","Published"),rejected:tr("ไม่ผ่าน","Rejected"),suspended:tr("ระงับ","Suspended"),delisted:tr("ยกเลิกการแสดง","Delisted")} as Record<string,string>)[p.status]??tr("ไม่ทราบสถานะ","Unknown")}</Badge></div></div><Button variant="outline" className="min-h-11" disabled={!verified||!["draft","pending_review","published"].includes(p.status)} onClick={()=>setDialog({product:p})}>{tr("ข้อมูลพัสดุ","Parcel profile")}</Button></li>)}</ul>}
   </section>
  </>}
 </main>
 {dialog&&seller&&(!dialog.product||dialog.product.shopId===seller.shop.id)&&<PrimarySellerFulfillment key={seller.shop.id+":"+(dialog.product?.id??"origin")} shopId={seller.shop.id} product={dialog.product} close={close}/>}
 </div>
}
