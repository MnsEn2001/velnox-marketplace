import PrimarySellerNotificationBell from "./PrimarySellerNotificationBell";
import {useEffect,useState,useRef} from "react";
import {Link,useNavigate} from "react-router";
import {Logo} from "@velnox/shared/components/Logo";
import {Button} from "@velnox/shared/components/ui/button";
import {Badge} from "@velnox/shared/components/ui/badge";
import {Input} from "@velnox/shared/components/ui/input";
import {Textarea} from "@velnox/shared/components/ui/textarea";
import {Dialog,DialogContent,DialogDescription,DialogHeader,DialogTitle} from "@velnox/shared/components/ui/dialog";
import {Table,TableBody,TableCell,TableHead,TableHeader,TableRow} from "@velnox/shared/components/ui/table";
import {useLanguage} from "@velnox/shared/lib/i18n";
import {formatBaht} from "@velnox/shared/lib/commerce";
import PrimarySellerProductGallery from "./PrimarySellerProductGallery";
import PrimarySellerFulfillment from "./PrimarySellerFulfillment";
import {Store,UserCircle,Plus,Package,Image,ImageOff,Search,Eye,Pencil,Loader2,ShoppingBag,Target,Wallet,MessageCircle} from "lucide-react";
import {primarySellerRequest,primarySession,categoryList,productList,product,dataOf,draftPayload,integer,type Category,type Product} from "@/lib/primary-seller-products";
type Session=NonNullable<ReturnType<typeof primarySession>>;
const blank={categoryId:"",name:"",description:"",priceBaht:"",originalPriceBaht:"",totalQuantity:"0"};
export default function PrimarySellerProducts(){
 const {t,lang}=useLanguage(),th=lang==="th",txt=(a:string,b:string)=>th?a:b;
 const navigate=useNavigate();const [session,setSession]=useState<Session|null>(null),[products,setProducts]=useState<Product[]|null>(null),[categories,setCategories]=useState<Category[]|null>(null);
 const [loading,setLoading]=useState(true),[error,setError]=useState(""),[busy,setBusy]=useState(false),[query,setQuery]=useState(""),[filter,setFilter]=useState("all");
 const [form,setForm]=useState<typeof blank|null>(null),[stock,setStock]=useState<{item:Product;qty:string}|null>(null),[review,setReview]=useState<Product|null>(null),[notice,setNotice]=useState("");
 const [editing,setEditing]=useState<Product|null>(null);
 const [gallery,setGallery]=useState<Product|null>(null);
 const [logistics,setLogistics]=useState<{product:Product|null}|null>(null);
 const lock=useRef(false);
 const unavailable=()=>txt("ระบบจัดการสินค้ายังไม่พร้อม กรุณาลองใหม่","Product management unavailable. Please try again.");
 const expired=()=>{setSession(null);setProducts(null);setCategories(null);setForm(null);setEditing(null);setStock(null);setReview(null);setGallery(null);setLogistics(null);navigate("/auth?marketplace=1",{replace:true})};
 function msg(code:string){return ({
  DRAFT_LIMIT:txt("ถึงขีดจำกัดสินค้าฉบับร่าง","Draft limit reached."),
  PRODUCT_NOT_EDITABLE:txt("สถานะสินค้านี้ไม่สามารถแก้ไขได้","This product status cannot be changed."),
  STOCK_RESERVED:txt("จำนวนสินค้าต้องไม่น้อยกว่าจำนวนที่ถูกสำรอง","Stock cannot be below reserved quantity."),
  VARIANTS_REQUIRED:txt("สินค้ามีตัวเลือก จัดการสต็อกแยกตามตัวเลือกยังไม่พร้อม","Variant-specific stock is not available here."),
  PRODUCT_CHANGED:txt("ข้อมูลสินค้าเปลี่ยนแปลงแล้ว กรุณาปิดและโหลดข้อมูลใหม่","Product changed. Close and refresh before editing."),
  PRODUCT_NOT_READY:txt("ข้อมูลสินค้ายังไม่พร้อมส่งตรวจสอบ","Product is not ready for review."),
  VALIDATION_ERROR:txt("โปรดตรวจสอบข้อมูลสินค้า","Check your product information."),
  NOT_FOUND:txt("ไม่พบสินค้าที่สามารถจัดการได้","Product not found or unavailable."),
 })[code]??unavailable();}
 async function load(signal?:AbortSignal){
  setLoading(true);setError("");setProducts(null);setCategories(null);
  try{
   const me=await primarySellerRequest("me","GET",undefined,signal);
   if(signal?.aborted)return;
   if(me.status===401){expired();return;}
   const current=me.ok?primarySession(me.payload):null;
   if(!current){setSession(null);setError(unavailable());return;}
   setSession(current);
   const [c,p]=await Promise.all([primarySellerRequest("categories","GET",undefined,signal,current.shop.id),primarySellerRequest("products","GET",undefined,signal,current.shop.id)]);
   if(signal?.aborted)return;if(c.status===401||p.status===401){expired();return;}
   const cats=c.ok?categoryList(c.payload):null,items=p.ok?productList(p.payload):null;
   if(!cats||!items||items.some(item=>item.shopId!==current.shop.id)){setError(unavailable());return;}
   setCategories(cats);setProducts(items);
  }catch{if(!signal?.aborted)setError(unavailable());}
  finally{if(!signal?.aborted)setLoading(false);}
 }
 useEffect(()=>{const c=new AbortController();void load(c.signal);return()=>c.abort()},[]);
 async function mutate(path:string,method:"POST"|"PATCH",body:Record<string,unknown>|undefined,expectedId:string|null,expectedStatus?:string){
  if(lock.current||!session||!products||!categories)return;lock.current=true;setBusy(true);setError("");setNotice("");
  try{
   const response=await primarySellerRequest(path,method,body,undefined,session.shop.id);
   if(response.status===401){expired();return;}
   const item=response.ok?product(dataOf(response.payload)):null;
   if(!item||item.shopId!==session.shop.id||(expectedId&&item.id!==expectedId)||(expectedStatus&&item.status!==expectedStatus)){setError(msg(response.code));return;}
   setProducts(previous=>previous?.some(p=>p.id===item.id)?previous.map(p=>p.id===item.id?item:p):[item,...(previous??[])]);
   setForm(null);setEditing(null);setStock(null);setReview(null);
   if(expectedId===null&&item.status==="draft")setGallery(item);
   setNotice(expectedStatus==="pending_review"?txt("ส่งตรวจสอบแล้ว ยังไม่ได้เผยแพร่","Submitted for review; not published."):txt("บันทึกข้อมูลสินค้าแล้ว","Product saved."));
  }catch{setError(unavailable());}finally{setBusy(false);lock.current=false;}
 }
 const stateLabel=(s:string)=>({draft:t("productModeration.statusDraft"),pending_review:t("productModeration.statusPendingReview"),published:t("productModeration.statusPublished"),rejected:t("productModeration.statusRejected"),suspended:t("productModeration.statusSuspended"),delisted:txt("ยกเลิกการแสดงสินค้า","Delisted")})[s]??s;
 const shown=products?.filter(p=>(filter==="all"||p.status===filter)&&(!query.trim()||(p.name+" "+p.categorySlug).toLowerCase().includes(query.toLowerCase().trim())))??[];
 const filterItems=["all","draft","pending_review","published",...Array.from(new Set((products??[]).map(p=>p.status).filter(s=>!["draft","pending_review","published"].includes(s))))];
 const controls=(p:Product)=><div className="flex flex-wrap gap-1 justify-end">{p.status==="draft"&&p.revision&&<Button size="sm" variant="ghost" className="gap-1.5 h-11" disabled={busy||p.hasVariants===true||p.inventory.reservedQuantity!==0} onClick={()=>{setEditing(p);setForm({categoryId:p.categoryId,name:p.name,description:p.description,priceBaht:String(p.price),originalPriceBaht:p.originalPrice===null?"":String(p.originalPrice),totalQuantity:String(p.inventory.quantity)});setError("")}}><Pencil className="size-4"/>{txt("แก้ไขข้อมูลสินค้า","Edit product details")}</Button>}<Button size="sm" variant="ghost" className="gap-1.5 h-11" disabled={busy||session?.shop.verificationStatus!=="verified"||!["draft","pending_review","published"].includes(p.status)} onClick={()=>setLogistics({product:p})}><Package className="size-4"/>{txt("ข้อมูลพัสดุ","Parcel profile")}</Button><Button size="sm" variant="ghost" className="gap-1.5 h-11" disabled={busy||!session||p.shopId!==session.shop.id} onClick={()=>setGallery(p)}><Image className="size-4"/>{txt("รูปสินค้า","Images")}</Button><Button size="sm" variant="ghost" className="gap-1.5 h-11" disabled={busy||p.status!=="draft"} onClick={()=>setReview(p)}><Eye className="size-4"/>{txt("ส่งตรวจสอบ","Submit review")}</Button><Button size="sm" variant="ghost" className="gap-1.5 h-11" disabled={busy||!["draft","published"].includes(p.status)} onClick={()=>setStock({item:p,qty:String(p.inventory.quantity)})}><Pencil className="size-4"/>{txt("สต็อก","Stock")}</Button></div>;
 const status=(p:Product)=><Badge variant="outline">{stateLabel(p.status)}</Badge>;
 const identity=(p:Product)=><div className="flex gap-3 items-center min-w-0"><span className="flex size-11 shrink-0 items-center justify-center rounded-md bg-slate-100"><ImageOff className="size-4 text-slate-300"/></span><div className="min-w-0"><p className="truncate text-sm font-semibold">{p.name}</p><p className="truncate text-xs text-slate-500">{categories?.find(c=>c.id===p.categoryId)?.[th?"nameTh":"name"]||p.categorySlug}</p></div></div>;
 return <div className="min-h-screen bg-background text-slate-900"><header className="sticky top-0 z-40 border-b border-white/15 bg-brand"><div className="mx-auto flex h-16 w-full max-w-6xl items-center justify-between px-4 sm:px-6"><div className="flex items-center gap-4"><Link to="/seller/shop"><Logo tone="light" wordmarkClassName="max-w-[140px] overflow-hidden truncate"/></Link><nav className="hidden md:flex gap-1 items-center">{[{icon:Target,key:"sellerNav.goals"},{icon:Store,key:"sellerNav.shop"},{icon:ShoppingBag,key:"sellerNav.orders"},{icon:MessageCircle,key:"sellerNav.chat"},{icon:Wallet,key:"sellerNav.income"}].map(({icon:Icon,key})=>["sellerNav.shop","sellerNav.orders","sellerNav.income","sellerNav.chat"].includes(key)?<Link key={key} to={key==="sellerNav.shop"?"/seller/shop":key==="sellerNav.orders"?"/seller/orders":key==="sellerNav.chat"?"/seller/chat":"/seller/income"} className="flex items-center gap-1.5 rounded-md bg-white/20 px-3 py-1.5 text-sm font-medium text-white"><Icon className="size-4"/>{t(key)}</Link>:<span key={key} aria-disabled="true" title={txt("ยังไม่พร้อม","Not available")} className="flex items-center gap-1.5 px-3 py-1.5 text-sm text-white/50"><Icon className="size-4"/>{t(key)}</span>)}</nav></div><div className="flex shrink-0 items-center gap-1"><PrimarySellerNotificationBell/><Link aria-label={txt("บัญชีร้านค้า","Shop account")} to="/auth?marketplace=1&account=1" className="text-white"><UserCircle className="size-6"/></Link></div></div></header>
 <main className="mx-auto w-full max-w-6xl px-4 py-6 sm:px-6 sm:py-10"><nav className="md:hidden flex flex-wrap gap-2 mb-4"><Button asChild variant="outline"><Link to="/seller/chat"><MessageCircle className="size-4"/>{t("sellerNav.chat")}</Link></Button><Button asChild variant="outline"><Link to="/seller/orders"><ShoppingBag className="size-4"/>{t("sellerNav.orders")}</Link></Button><Button asChild variant="outline"><Link to="/seller/income"><Wallet className="size-4"/>{t("sellerNav.income")}</Link></Button></nav><p className="mb-3 flex items-center gap-1.5 text-sm font-medium text-slate-500"><Package className="size-4 text-brand"/>{t("sellerDash.shop.eyebrow")}</p>
 {session&&<div className="rounded-xl border bg-white p-4"><Button className="float-right gap-1.5" variant="outline" disabled={session.shop.verificationStatus!=="verified"} onClick={()=>setLogistics({product:null})}><Store className="size-4"/>{txt("ต้นทางจัดส่ง","Dispatch origin")}</Button><p className="font-semibold break-words">{session.shop.name}</p><p className="text-xs text-slate-500">{txt("ร้านค้า Velnox ระบบหลัก การชำระเงินยังทดสอบเท่านั้น","Primary marketplace shop; payments remain in test mode.")}</p><p className="text-xs text-slate-500">{txt("สถานะการยืนยันร้านค้า","Shop verification")}: {session.shop.verificationStatus}</p></div>}
 <section className="mt-8" aria-labelledby="shop-products-title"><div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between"><div className="flex gap-2 items-center"><h2 id="shop-products-title" className="text-base font-semibold">{t("sellerDash.shop.productsTitle")}</h2>{products&&<span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs">{products.length}</span>}</div><div className="flex gap-2 items-center"><div className="relative flex-1"><Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-slate-500"/><Input value={query} onChange={e=>setQuery(e.target.value)} className="h-11 pl-9" placeholder={t("sellerDash.shop.searchPlaceholder")} aria-label={t("sellerDash.shop.searchAria")}/></div><Button className="h-11 gap-1.5" disabled={loading||busy||!products||!categories?.length} onClick={()=>{setEditing(null);setForm({...blank});setError("")}}><Plus className="size-4"/>{t("sellerDash.shop.ctaAddProduct")}</Button></div></div>
 <div className="mt-4 flex gap-1.5 overflow-x-auto pb-1">{filterItems.map(k=><button key={k} aria-pressed={filter===k} onClick={()=>setFilter(k)} className={`inline-flex min-h-11 shrink-0 rounded-full border px-3 py-1.5 items-center text-xs font-medium ${filter===k?"border-brand bg-brand text-white":"border-slate-200 bg-white text-slate-600"}`}>{k==="all"?txt("ทั้งหมด","All"):stateLabel(k)}</button>)}</div>
 {loading&&<div className="mt-4 grid gap-2" aria-busy="true">{[0,1,2].map(i=><div key={i} className="h-20 animate-pulse rounded-xl bg-slate-100"/>)}</div>}
 {error&&<div role="alert" className="rounded-xl border border-rose-200 bg-white p-3 mt-3 text-rose-800 text-sm">{error}<Button className="ml-2" variant="outline" disabled={busy} onClick={()=>void load()}>{t("sellerDash.shop.retry")}</Button></div>}
 {notice&&<p role="status" className="mt-2 text-sm text-brand">{notice}</p>}
 {!loading&&products&&shown.length===0&&<div className="mt-4 rounded-xl border border-dashed bg-white p-10 text-center"><Package className="mx-auto size-7 text-brand"/><p className="mt-4 text-sm font-semibold">{products.length?t("sellerDash.shop.emptyFilteredTitle"):t("sellerDash.shop.emptyTitle")}</p></div>}
 {shown.length>0&&<><div className="mt-4 hidden overflow-hidden rounded-xl border bg-white md:block"><Table><TableHeader><TableRow>{["colProduct","colPrice","colStock","colStatus","colActions"].map(k=><TableHead key={k}>{t("sellerDash.shop."+k)}</TableHead>)}</TableRow></TableHeader><TableBody>{shown.map(p=><TableRow key={p.id}><TableCell>{identity(p)}</TableCell><TableCell>{formatBaht(p.price)}</TableCell><TableCell>{p.inventory.available} / {p.inventory.quantity}</TableCell><TableCell>{status(p)}</TableCell><TableCell>{controls(p)}</TableCell></TableRow>)}</TableBody></Table></div><div className="mt-4 grid gap-3 md:hidden">{shown.map(p=><article key={p.id} className="rounded-xl border bg-white p-4">{identity(p)}<div className="mt-3 flex flex-wrap justify-between gap-2 text-sm">{formatBaht(p.price)} · {txt("พร้อมขาย","Available")} {p.inventory.available}/{p.inventory.quantity}{status(p)}</div>{controls(p)}</article>)}</div></>}
 </section></main>
 {logistics&&session&&(!logistics.product||logistics.product.shopId===session.shop.id)&&<PrimarySellerFulfillment key={session.shop.id+":"+(logistics.product?.id??"origin")} shopId={session.shop.id} product={logistics.product} close={()=>setLogistics(null)}/>}
 {gallery&&session&&gallery.shopId===session.shop.id&&<PrimarySellerProductGallery key={session.shop.id+":"+gallery.id} product={gallery} shopId={session.shop.id} close={()=>setGallery(null)} expired={expired}/>}
 <Dialog open={!!form} onOpenChange={v=>{if(!v&&!busy){setForm(null);setEditing(null)}}}><DialogContent className="max-h-[90vh] overflow-auto"><DialogHeader><DialogTitle>{editing?txt("แก้ไขสินค้าฉบับร่าง","Edit draft product"):t("sellerDash.shop.ctaAddProduct")}</DialogTitle><DialogDescription>{txt("บันทึกเป็นฉบับร่างก่อนส่งตรวจสอบ ไม่เผยแพร่อัตโนมัติ","Save a draft before submitting for review. No automatic publishing.")}</DialogDescription></DialogHeader>{form&&<form className="grid gap-3" onSubmit={e=>{e.preventDefault();const body=draftPayload(form);if(body&&session){
 if(editing?.revision){const {totalQuantity,...details}=body;void mutate("products/"+editing.id+"/details","PATCH",{...details,revision:editing.revision},editing.id,"draft");}
 else void mutate("shops/"+session.shop.id+"/drafts","POST",body,null,"draft");
 }}}><label className="grid gap-1 text-sm">{txt("ชื่อสินค้า","Product name")}<Input value={form.name} maxLength={160} required onChange={e=>setForm({...form,name:e.target.value})}/></label><label className="grid gap-1 text-sm">{txt("หมวดหมู่","Category")}<select value={form.categoryId} required className="h-10 rounded-md border bg-white px-3" onChange={e=>setForm({...form,categoryId:e.target.value})}><option value="">{txt("เลือกหมวดหมู่","Choose a category")}</option>{categories?.map(c=><option key={c.id} value={c.id}>{th?c.nameTh||c.name:c.name}</option>)}</select></label><label className="grid gap-1 text-sm">{txt("รายละเอียด","Description")}<Textarea value={form.description} maxLength={4000} onChange={e=>setForm({...form,description:e.target.value})}/></label>{([{key:"priceBaht",label:txt("ราคา (บาทเต็ม)","Price (whole THB)")},{key:"originalPriceBaht",label:txt("ราคาเดิม (ไม่จำเป็น)","Original price (optional)")},{key:"totalQuantity",label:txt("จำนวนสินค้า","Total quantity")} ] as const).filter(({key})=>!editing||key!=="totalQuantity").map(({key,label})=><label key={key} className="grid gap-1 text-sm">{label}<Input inputMode="numeric" value={form[key]} onChange={e=>setForm({...form,[key]:e.target.value})}/></label>)}<Button type="submit" disabled={busy||!draftPayload(form)}>{busy?<Loader2 className="size-4 animate-spin"/>:txt("บันทึกฉบับร่าง","Save draft")}</Button>{error&&<p role="alert" className="text-sm text-red-700">{error}</p>}</form>}</DialogContent></Dialog>
 <Dialog open={!!stock} onOpenChange={v=>{if(!v&&!busy)setStock(null)}}><DialogContent><DialogHeader><DialogTitle>{txt("แก้ไขจำนวนสินค้า","Edit stock")}</DialogTitle><DialogDescription>{stock?.item.name}</DialogDescription></DialogHeader>{stock&&<form className="grid gap-3" onSubmit={e=>{e.preventDefault();const totalQuantity=Number(stock.qty);if(/^\d+$/.test(stock.qty)&&integer(totalQuantity,stock.item.inventory.reservedQuantity,1000000))void mutate("products/"+stock.item.id+"/stock","PATCH",{totalQuantity},stock.item.id,stock.item.status)}}><p className="text-sm">{txt("ถูกสำรองแล้ว","Reserved")}: {stock.item.inventory.reservedQuantity}</p><Input aria-label={txt("จำนวนสินค้าทั้งหมด","Total stock")} inputMode="numeric" value={stock.qty} onChange={e=>setStock({...stock,qty:e.target.value})}/><Button disabled={busy||!/^\d+$/.test(stock.qty)||!integer(Number(stock.qty),stock.item.inventory.reservedQuantity,1000000)}>{txt("บันทึกจำนวน","Save stock")}</Button>{error&&<p role="alert" className="text-red-700 text-sm">{error}</p>}</form>}</DialogContent></Dialog>
 <Dialog open={!!review} onOpenChange={v=>{if(!v&&!busy)setReview(null)}}><DialogContent><DialogHeader><DialogTitle>{txt("ส่งสินค้าให้ตรวจสอบ","Submit product for review")}</DialogTitle><DialogDescription>{review?.name} · {txt("จะเปลี่ยนสถานะเป็นรอตรวจสอบเท่านั้น ไม่เผยแพร่ทันที","Moves to pending review only; does not publish.")}</DialogDescription></DialogHeader><Button disabled={busy||!review} onClick={()=>{if(review)void mutate("products/"+review.id+"/submit-review","POST",undefined,review.id,"pending_review")}}>{txt("ยืนยันส่งตรวจสอบ","Confirm submission")}</Button>{error&&<p role="alert" className="text-red-700 text-sm">{error}</p>}</DialogContent></Dialog>
 </div>;
}
