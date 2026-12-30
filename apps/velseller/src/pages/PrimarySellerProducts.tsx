import PrimarySellerHeader from "@/components/PrimarySellerHeader";
import {useEffect,useState,useRef} from "react";
import {useNavigate,useSearchParams} from "react-router";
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
import {Store,Plus,Package,Image,ImageOff,Search,Eye,Pencil,Loader2,List,Trash2,Boxes,RefreshCw,Download,ChevronLeft,ChevronRight,CheckCircle2,AlertCircle,ClipboardCheck} from "lucide-react";
import {primarySellerRequest,primarySession,categoryList,productList,product,dataOf,draftPayload,variantPayload,integer,reviewPreflight,matchesSellerProduct,type Category,type Product,type VariantInput} from "@/lib/primary-seller-products";
import {confirmsProductWrite,definiteProductRejection,productWriteKind,type ProductWriteExpectation} from "@/lib/primary-seller-product-write";
type Session=NonNullable<ReturnType<typeof primarySession>>;
type Recovery={expectation:ProductWriteExpectation;state:"checking"|"unavailable"|"latest_matches"|"latest_differs"|"not_in_snapshot"|"creation_unknown"};
const PAGE_SIZE=20;
// Quote all text fields and block spreadsheet formula interpretation, including leading whitespace.
function csvCell(value:string|number){const raw=String(value);const safe=typeof value==="string"&&/^[\s\uFEFF]*[=+@-]|^[\t\r\n]/.test(raw)?"'"+raw:raw;return '"'+safe.replace(/"/g,'""')+'"';}
function inventoryCsv(rows:Product[],categories:Category[],th:boolean){
 const headers=th?["รหัสสินค้า","ชื่อสินค้า","หมวดหมู่","สถานะ","ราคา (บาท)","สต็อกทั้งหมด","สำรอง","คงเหลือ"]:["Product ID","Name","Category","Status","Price (THB)","Total","Reserved","Available"];
 return "\uFEFF"+[headers,...rows.map(p=>[p.id,p.name,categories.find(c=>c.id===p.categoryId)?.[th?"nameTh":"name"]||p.categorySlug,p.status,p.price,p.inventory.quantity,p.inventory.reservedQuantity,p.inventory.available])].map(row=>row.map(csvCell).join(",")).join("\r\n")+"\r\n";
}
const blank={categoryId:"",name:"",description:"",priceBaht:"",originalPriceBaht:"",totalQuantity:"0"};
export default function PrimarySellerProducts({inventory=false}:{inventory?:boolean}){
 const {t,lang}=useLanguage(),th=lang==="th",txt=(a:string,b:string)=>th?a:b;
 const navigate=useNavigate();const [params]=useSearchParams();const [session,setSession]=useState<Session|null>(null),[products,setProducts]=useState<Product[]|null>(null),[categories,setCategories]=useState<Category[]|null>(null);
 const [loading,setLoading]=useState(true),[error,setError]=useState(""),[busy,setBusy]=useState(false),[query,setQuery]=useState(""),[filter,setFilter]=useState(params.get("status")==="pending_review"?"pending_review":"all"),[stockFilter,setStockFilter]=useState(params.get("stock")==="low"?"low":"all"),[categoryFilter,setCategoryFilter]=useState("all"),[sort,setSort]=useState("default"),[readiness,setReadiness]=useState<"all"|"ready"|"blocked">("all"),[detail,setDetail]=useState<Product|null>(null);
 const [form,setForm]=useState<typeof blank|null>(null),[stock,setStock]=useState<{item:Product;qty:string}|null>(null),[review,setReview]=useState<Product|null>(null),[notice,setNotice]=useState("");
 const [variantForm,setVariantForm]=useState<{item:Product;rows:VariantInput[]}|null>(null);
 const [editing,setEditing]=useState<Product|null>(null);
 const [gallery,setGallery]=useState<Product|null>(null);
 const [logistics,setLogistics]=useState<{product:Product|null}|null>(null);
 const lock=useRef(false);
 const [recovery,setRecovery]=useState<Recovery|null>(null);
 const operation=useRef<AbortController|null>(null);
 const [page,setPage]=useState(1),[exporting,setExporting]=useState(false);
 const mounted=useRef(true),exportLock=useRef(false),snapshotVersion=useRef(0);
 useEffect(()=>{mounted.current=true;return()=>{mounted.current=false;snapshotVersion.current++;operation.current?.abort()}},[]);
 const unavailable=()=>txt("ระบบจัดการสินค้ายังไม่พร้อม กรุณาลองใหม่","Product management unavailable. Please try again.");
 function closeProductDialogs(){setForm(null);setEditing(null);setVariantForm(null);setStock(null);setReview(null);setGallery(null);setLogistics(null);setDetail(null);}
 function clearScoped(){snapshotVersion.current++;setSession(null);setProducts(null);setCategories(null);closeProductDialogs();setNotice("");}
 const expired=()=>{clearScoped();setRecovery(null);navigate("/auth?marketplace=1",{replace:true})};
 const scopeChanged=(sent:boolean)=>txt(sent?"บัญชีร้านค้าเปลี่ยนหรือยืนยันสิทธิ์ไม่ได้หลังส่งคำขอ ยังยืนยันผลไม่ได้ กรุณากลับเข้าร้านเดิมและตรวจรายการล่าสุดก่อนทำใหม่":"ยืนยันบัญชีร้านค้าก่อนส่งคำขอไม่ได้ ยังไม่ได้ส่งการเปลี่ยนแปลง กรุณาโหลดข้อมูลใหม่",sent?"Shop session changed or could not be verified after the request. Its outcome is unknown. Return to the original shop and check the latest catalog before trying again.":"Could not verify the shop before the request. No change was sent. Reload the catalog.");
 function msg(code:string){return ({
  DRAFT_LIMIT:txt("ถึงขีดจำกัดสินค้าฉบับร่าง","Draft limit reached."),
  PRODUCT_NOT_EDITABLE:txt("สถานะสินค้านี้ไม่สามารถแก้ไขได้","This product status cannot be changed."),
  STOCK_RESERVED:txt("จำนวนสินค้าต้องไม่น้อยกว่าจำนวนที่ถูกสำรอง","Stock cannot be below reserved quantity."),
  VARIANTS_REQUIRED:txt("สินค้ามีตัวเลือก จัดการสต็อกแยกตามตัวเลือกยังไม่พร้อม","Variant-specific stock is not available here."),
  PRODUCT_CHANGED:txt("ข้อมูลสินค้าเปลี่ยนแปลงแล้ว กรุณาโหลดข้อมูลล่าสุดก่อนแก้ไข","Product changed. Reload the latest catalog before editing."),
  SHOP_CHANGED:txt("บัญชีร้านค้าเปลี่ยน กรุณาโหลดใหม่","Shop changed. Reload."),
  PRODUCT_NOT_READY:txt("ข้อมูลสินค้ายังไม่พร้อมส่งตรวจสอบ","Product is not ready for review."),
  VALIDATION_ERROR:txt("โปรดตรวจสอบข้อมูลสินค้า","Check your product information."),
  NOT_FOUND:txt("ไม่พบสินค้าที่สามารถจัดการได้","Product not found or unavailable."),
 })[code]??unavailable();}
 async function load(signal?:AbortSignal){
  closeProductDialogs();setNotice("");const version=++snapshotVersion.current;setLoading(true);setError("");setProducts(null);setCategories(null);setSession(null);
  try{
   const me=await primarySellerRequest("me","GET",undefined,signal);
   if(signal?.aborted||!mounted.current||version!==snapshotVersion.current)return;
   if(me.status===401){expired();return;}
   const current=me.ok?primarySession(me.payload):null;
   if(!current){setSession(null);setError(unavailable());return;}
   const [c,p]=await Promise.all([primarySellerRequest("categories","GET",undefined,signal,current.shop.id),primarySellerRequest("products","GET",undefined,signal,current.shop.id)]);
   if(signal?.aborted||!mounted.current||version!==snapshotVersion.current)return;if(c.status===401||p.status===401){expired();return;}
   const cats=c.ok?categoryList(c.payload):null,items=p.ok?productList(p.payload):null;
   if(!cats||!items||items.some(item=>item.shopId!==current.shop.id)){setError(unavailable());return;}
   const latest=await primarySellerRequest("me","GET",undefined,signal);
   if(signal?.aborted||!mounted.current||version!==snapshotVersion.current)return;
   if(latest.status===401){expired();return;}
   const confirmed=latest.ok?primarySession(latest.payload):null;
   if(confirmed?.shop.id!==current.shop.id){expired();return;}
   setSession(confirmed);setCategories(cats);setProducts(items);
  }catch{if(!signal?.aborted&&mounted.current&&version===snapshotVersion.current)setError(unavailable());}
  finally{if(!signal?.aborted&&mounted.current&&version===snapshotVersion.current)setLoading(false);}
 }
 useEffect(()=>{const c=new AbortController();void load(c.signal);return()=>c.abort()},[]);
 async function proveOwner(signal:AbortSignal){
  const me=await primarySellerRequest("me","GET",undefined,signal);
  if(signal.aborted||!mounted.current)throw Error("Aborted");
  return {session:me.ok?primarySession(me.payload):null,unauthorized:me.status===401};
 }
 function invalidateOwner(sent:boolean){
  clearScoped();setRecovery(null);setError(scopeChanged(sent));
 }
 async function verifyLatest(expectation:ProductWriteExpectation,c:AbortController){
  // This is read-only recovery. Never resend the previous POST/PATCH, including
  // after a timeout, malformed reply, or 5xx with an unknown commit outcome.
  clearScoped();setError("");setRecovery({expectation,state:"checking"});
  try{
   const pre=await proveOwner(c.signal);
   if(pre.session?.shop.id!==expectation.owner){invalidateOwner(true);return;}
   const [cResponse,pResponse]=await Promise.all([
    primarySellerRequest("categories","GET",undefined,c.signal,expectation.owner),
    primarySellerRequest("products","GET",undefined,c.signal,expectation.owner)
   ]);
   if(c.signal.aborted||!mounted.current)return;
   if(cResponse.status===401||pResponse.status===401||cResponse.status===403||pResponse.status===403){invalidateOwner(true);return;}
   const cats=cResponse.ok?categoryList(cResponse.payload):null,items=pResponse.ok?productList(pResponse.payload):null;
   const latest=await proveOwner(c.signal);
   if(latest.session?.shop.id!==expectation.owner||items?.some(row=>row.shopId!==expectation.owner)){invalidateOwner(true);return;}
   if(!cats||!items){setRecovery({expectation,state:"unavailable"});return;}
   // Never identify a newly created draft merely by matching its name/fields.
   // A pre-existing or independently created identical draft is possible.
   const target=expectation.productId===null?null:items.find(row=>row.id===expectation.productId);
   const state=expectation.kind==="draft"?"creation_unknown":!target?"not_in_snapshot":
    confirmsProductWrite(target,expectation)?"latest_matches":"latest_differs";
   setSession(latest.session);setProducts(items);setCategories(cats);setRecovery({expectation,state});
   setQuery(expectation.kind==="draft"&&typeof expectation.body?.name==="string"?expectation.body.name:expectation.productId??"");
   setFilter("all");setCategoryFilter("all");setStockFilter("all");setReadiness("all");setSort("default");setPage(1);
  }catch{if(!c.signal.aborted&&mounted.current)setRecovery({expectation,state:"unavailable"});}
 }
 async function retryLatest(){
  if(lock.current||exportLock.current||!recovery)return;
  const expectation=recovery.expectation,c=new AbortController();operation.current=c;lock.current=true;setBusy(true);
  try{await verifyLatest(expectation,c);}
  finally{if(operation.current===c){operation.current=null;lock.current=false;if(mounted.current)setBusy(false);}}
 }
 async function mutate(path:string,method:"POST"|"PATCH",body:Record<string,unknown>|undefined,expectedId:string|null,expectedStatus?:string){
  if(lock.current||exportLock.current||recovery||!session||!products||!categories||!expectedStatus)return;
  const kind=productWriteKind(path);if(!kind)return;
  const owner=session.shop.id,prior=products.find(p=>p.id===expectedId);
  if(expectedId!==null&&(!prior||prior.shopId!==owner))return;
  const expectation:ProductWriteExpectation={kind,owner,productId:expectedId,status:expectedStatus,body,
   existingIds:products.map(p=>p.id),existingVariantIds:prior?.variants?.map(v=>v.id)??[]};
  const c=new AbortController();operation.current=c;lock.current=true;setBusy(true);setError("");setNotice("");
  let sent=false;
  try{
   const pre=await proveOwner(c.signal);
   if(pre.unauthorized){expired();return;}
   if(pre.session?.shop.id!==owner){invalidateOwner(false);return;}
   // Treat fetch rejection/timeout as uncertain once a request may have left
   // the browser; the server may have committed even if the response was lost.
   sent=true;
   const response=await primarySellerRequest(path,method,body,c.signal,owner);
   if(c.signal.aborted||!mounted.current)return;
   const latest=await proveOwner(c.signal);
   if(latest.session?.shop.id!==owner||response.status===401||response.status===403){invalidateOwner(true);return;}
   if(definiteProductRejection(response.status,response.code,response.payload)){
    if(["NOT_FOUND","SHOP_CHANGED","PRODUCT_CHANGED"].includes(response.code)){
     clearScoped();setError(msg(response.code)||unavailable());return;
    }
    setError(msg(response.code));return;
   }
   const item=response.ok?product(dataOf(response.payload)):null;
   if(!item||response.status!==(expectedId===null?201:200)||!confirmsProductWrite(item,expectation)){
    await verifyLatest(expectation,c);return;
   }
   // A valid response for the exact submitted mutation plus a fresh proof of
   // the same shop is required before changing the visible catalogue or saying saved.
   snapshotVersion.current++;setSession(latest.session);
   setProducts(previous=>previous?.some(p=>p.id===item.id)?previous.map(p=>p.id===item.id?item:p):[item,...(previous??[])]);
   closeProductDialogs();
   if(expectedId===null&&item.status==="draft")setGallery(item);
   setNotice(expectedStatus==="pending_review"?txt("ส่งตรวจสอบแล้ว ยังไม่ได้เผยแพร่","Submitted for review; not published."):txt("บันทึกข้อมูลสินค้าแล้ว","Product saved."));
  }catch{
   if(!c.signal.aborted&&mounted.current){
    if(sent)await verifyLatest(expectation,c);
    else invalidateOwner(false);
   }
  }finally{if(operation.current===c){operation.current=null;lock.current=false;if(mounted.current)setBusy(false);}}
 }
 const stateLabel=(s:string)=>({draft:t("productModeration.statusDraft"),pending_review:t("productModeration.statusPendingReview"),published:t("productModeration.statusPublished"),rejected:t("productModeration.statusRejected"),suspended:t("productModeration.statusSuspended"),delisted:txt("ยกเลิกการแสดงสินค้า","Delisted")})[s]??s;
 const draftChecks=(p:Product)=>reviewPreflight(p,categories??[]);
 const draftCounts=products&&categories?{
   ready:products.filter(p=>p.status==="draft"&&draftChecks(p).ready).length,
   blocked:products.filter(p=>p.status==="draft"&&!draftChecks(p).ready).length,
 }:null;
 const shown=products?.filter(p=>(filter==="all"||p.status===filter)&&(categoryFilter==="all"||p.categoryId===categoryFilter)&&(stockFilter==="all"||stockFilter==="low"&&["published","draft"].includes(p.status)&&p.inventory.available<=5||stockFilter==="empty"&&p.inventory.available===0||stockFilter==="reserved"&&p.inventory.reservedQuantity>0)
  &&(readiness==="all"||p.status==="draft"&&draftChecks(p).ready===(readiness==="ready"))&&matchesSellerProduct(p,query,categories??[]))??[];
 if(sort==="stock")shown.sort((a,b)=>a.inventory.available-b.inventory.available);
 if(sort==="name")shown.sort((a,b)=>a.name.localeCompare(b.name,lang));
 if(sort==="price")shown.sort((a,b)=>a.price-b.price);
 const pages=Math.max(1,Math.ceil(shown.length/PAGE_SIZE)),currentPage=Math.min(page,pages),visible=shown.slice((currentPage-1)*PAGE_SIZE,currentPage*PAGE_SIZE);
 useEffect(()=>{setPage(1)},[query,filter,stockFilter,categoryFilter,sort,readiness]);
 useEffect(()=>{setFilter(params.get("status")==="pending_review"?"pending_review":"all");setStockFilter(params.get("stock")==="low"?"low":"all")},[params]);
 async function downloadInventory(){
  if(exportLock.current||lock.current||recovery||!session||!products||!categories||!shown.length||loading)return;
  exportLock.current=true;setExporting(true);setError("");const owner=session.shop.id,version=snapshotVersion.current;
  try{
   const me=await primarySellerRequest("me");
   if(!mounted.current||version!==snapshotVersion.current)return;
   if(me.status===401){expired();return;}
   if(!me.ok||primarySession(me.payload)?.shop.id!==owner||shown.some(p=>p.shopId!==owner)){expired();return;}
   const csv=inventoryCsv(shown,categories,th);const url=URL.createObjectURL(new Blob([csv],{type:"text/csv;charset=utf-8"}));
   const a=document.createElement("a");a.href=url;a.download="velnox-inventory-"+new Date().toISOString().slice(0,10)+".csv";document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);
   setNotice(txt("ดาวน์โหลดรายการที่กรองแล้ว","Filtered inventory downloaded."));
  }catch{if(mounted.current&&version===snapshotVersion.current)setError(unavailable())}finally{exportLock.current=false;if(mounted.current)setExporting(false)}
 }
 const recoveryTarget=recovery?.expectation.productId?products?.find(p=>p.id===recovery.expectation.productId):null;
 const counts=products?[
 {label:txt("สินค้าในรายการ","Catalog snapshot"),value:products.length},
 {label:txt("คงเหลือ (ชิ้น)","Available units"),value:products.reduce((a,p)=>a+p.inventory.available,0)},
 {label:txt("สำรองไว้ (ชิ้น)","Reserved units"),value:products.reduce((a,p)=>a+p.inventory.reservedQuantity,0)},
 {label:txt("สต็อกต่ำ / หมด","Low / out of stock"),value:products.filter(p=>["published","draft"].includes(p.status)&&p.inventory.available<=5).length}
 ]:null;
 const filterItems=["all","draft","pending_review","published",...Array.from(new Set((products??[]).map(p=>p.status).filter(s=>!["draft","pending_review","published"].includes(s))))];
 const controls=(p:Product)=><div className="flex flex-wrap gap-1 justify-end"><Button size="sm" variant="ghost" className="gap-1.5 h-11" onClick={()=>setDetail(p)}><Eye className="size-4"/>{txt("ดูรายละเอียด","View details")}</Button>{p.status==="draft"&&p.revision&&<Button size="sm" variant="ghost" className="gap-1.5 h-11" disabled={busy||!!recovery||p.hasVariants===true||p.inventory.reservedQuantity!==0} onClick={()=>{setEditing(p);setForm({categoryId:p.categoryId,name:p.name,description:p.description,priceBaht:String(p.price),originalPriceBaht:p.originalPrice===null?"":String(p.originalPrice),totalQuantity:String(p.inventory.quantity)});setError("")}}><Pencil className="size-4"/>{txt("แก้ไขข้อมูลสินค้า","Edit product details")}</Button>}{p.status==="draft"&&p.revision&&p.variants!==undefined&&<Button size="sm" variant="ghost" className="gap-1.5 h-11" disabled={busy||!!recovery||p.inventory.reservedQuantity!==0} onClick={()=>{setVariantForm({item:p,rows:(p.variants??[]).map(v=>({id:v.id,name:v.name,sku:v.sku??"",priceBaht:String(v.price),stock:String(v.stock)}))});setError("")}}><List className="size-4"/>{txt("ตัวเลือกสินค้า","Product variants")}</Button>}<Button size="sm" variant="ghost" className="gap-1.5 h-11" disabled={busy||!!recovery||session?.shop.verificationStatus!=="verified"||!["draft","pending_review","published"].includes(p.status)} onClick={()=>setLogistics({product:p})}><Package className="size-4"/>{txt("ข้อมูลพัสดุ","Parcel profile")}</Button><Button size="sm" variant="ghost" className="gap-1.5 h-11" disabled={busy||!!recovery||!session||p.shopId!==session.shop.id} onClick={()=>setGallery(p)}><Image className="size-4"/>{txt("รูปสินค้า","Images")}</Button><Button size="sm" variant="ghost" className="gap-1.5 h-11" disabled={busy||!!recovery||p.status!=="draft"} onClick={()=>{setError("");setReview(p)}}><Eye className="size-4"/>{txt("ส่งตรวจสอบ","Submit review")}</Button><Button size="sm" variant="ghost" className="gap-1.5 h-11" disabled={busy||!!recovery||p.hasVariants===true||!["draft","published"].includes(p.status)} onClick={()=>{setError("");setStock({item:p,qty:String(p.inventory.quantity)})}}><Pencil className="size-4"/>{txt("สต็อก","Stock")}</Button></div>;
 const status=(p:Product)=><div className="flex flex-wrap items-center gap-1.5"><Badge variant="outline">{stateLabel(p.status)}</Badge>{p.status==="draft"&&categories&&<span className={"inline-flex max-w-full items-center gap-1 rounded-squircle-xs px-2 py-1 text-xs "+(draftChecks(p).ready?"bg-emerald-50 text-emerald-800":"bg-amber-50 text-amber-900")}>{draftChecks(p).ready?<CheckCircle2 className="size-3.5 shrink-0" aria-hidden/>:<AlertCircle className="size-3.5 shrink-0" aria-hidden/>}{draftChecks(p).ready?txt("ผ่านเช็คเบื้องต้น","Precheck passed"):txt("ต้องแก้ไขก่อนส่ง","Needs attention")}</span>}</div>;
 const reviewLabels={status:txt("เป็นฉบับร่าง","Draft status"),name:txt("มีชื่อสินค้า","Product name set"),price:txt("ราคาขายเป็นบาทเต็ม 1–100,000,000","Whole-baht selling price (1–100,000,000)"),original:txt("ราคาเดิมไม่น้อยกว่าราคาขาย (ถ้ามี)","Original price not below sale price (if set)"),reserved:txt("ไม่มีจำนวนสินค้าถูกสำรอง","No reserved stock"),category:txt("ตรวจสอบหมวดหมู่","Category check")};
 const identity=(p:Product)=><div className="flex gap-3 items-center min-w-0"><span className="flex size-11 shrink-0 items-center justify-center rounded-md bg-slate-100"><ImageOff className="size-4 text-slate-300"/></span><div className="min-w-0"><p className="truncate text-sm font-semibold">{p.name}</p><p className="truncate text-xs text-slate-500">{categories?.find(c=>c.id===p.categoryId)?.[th?"nameTh":"name"]||p.categorySlug}</p></div></div>;
 return <div className="primary-seller-page min-h-screen bg-background text-slate-900"><PrimarySellerHeader/>
 <main className="mx-auto w-full max-w-6xl px-4 py-6 sm:px-6 sm:py-8"><div className="mb-5 flex flex-wrap items-start justify-between gap-3"><div><p className="mb-1 flex items-center gap-1.5 text-xs font-semibold text-brand-deep">{inventory?<Boxes className="size-4"/>:<Package className="size-4"/>}{txt("การจัดการร้านค้า","SHOP OPERATIONS")}</p><h1 className="text-2xl font-bold">{inventory?txt("คลังสินค้า","Inventory"):txt("จัดการสินค้า","Product management")}</h1><p className="mt-1 text-sm text-slate-500">{inventory?txt("ตรวจสอบจำนวนคงเหลือและสต็อกที่สำรองไว้","Review availability and reserved stock"):txt("จัดการฉบับร่าง รายการขาย และข้อมูลสินค้า","Manage drafts, listings and product details")}</p></div><Button className="min-h-11" variant="outline" disabled={loading||busy||exporting} onClick={()=>recovery?void retryLatest():void load()}><RefreshCw className="size-4"/>{txt("รีเฟรชข้อมูล","Refresh data")}</Button></div>
 {recovery&&<section role="alert" aria-label={txt("ยังยืนยันผลการบันทึกไม่ได้","Save outcome not confirmed")} className="mb-4 space-y-3 rounded-squircle-lg border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
   <h2 className="flex items-start gap-2 font-semibold"><AlertCircle className="size-5 shrink-0"/>{txt("ยังยืนยันผลการบันทึกไม่ได้","Save outcome not confirmed")}</h2>
   <p>{txt("ระบบอาจบันทึกคำขอไปแล้ว เราจะไม่ส่งคำขอซ้ำอัตโนมัติ กรุณาตรวจรายการล่าสุดก่อนทำรายการใหม่","The request may have been saved. It will not be submitted again automatically. Check the latest catalog before making another change.")}</p>
   <p className="font-medium">{({
    checking:txt("กำลังตรวจข้อมูลล่าสุดจากร้านเดิม","Checking the latest catalog for the same shop"),
    unavailable:txt("โหลดข้อมูลล่าสุดไม่ได้ กรุณาลองอ่านรายการอีกครั้ง การแก้ไขยังถูกปิดไว้","The latest catalog could not be loaded. Retry the read; edits remain disabled."),
    latest_matches:txt("ข้อมูลล่าสุดตรงกับรายการที่ขอ แต่ยังยืนยันไม่ได้ว่าเกิดจากคำขอนี้","Latest values match what you requested, but we cannot verify which request changed them."),
    latest_differs:txt("ข้อมูลล่าสุดยังไม่ตรงกับรายการที่ขอ ตรวจรายการก่อนตัดสินใจแก้ไขใหม่","Latest values differ from what you requested. Review them before deciding to edit again."),
    not_in_snapshot:txt("ไม่พบสินค้านี้ในรายการล่าสุดที่โหลด จึงยังไม่สามารถระบุผลได้","The product is not in the latest loaded snapshot, so its outcome remains unknown."),
    creation_unknown:txt("ตรวจรายการล่าสุดแล้ว แต่ระบุไม่ได้ว่าคำขอนี้สร้างฉบับร่างใหม่หรือไม่ ตรวจชื่อสินค้าเพื่อหลีกเลี่ยงการสร้างซ้ำ","The latest catalog has loaded, but it cannot confirm whether this request created a new draft. Check the product name to avoid duplicates."),
   })[recovery.state]}</p>
   {recoveryTarget&&recovery.expectation.kind==="stock"&&<dl className="grid grid-cols-2 gap-2 rounded-squircle border border-amber-200 bg-white p-3">
     <div><dt className="text-xs">{txt("จำนวนที่ขอ","Requested total")}</dt><dd className="mt-1 font-bold tabular-nums">{String(recovery.expectation.body?.totalQuantity??"—")}</dd></div>
     <div><dt className="text-xs">{txt("จำนวนล่าสุด","Latest total")}</dt><dd className="mt-1 font-bold tabular-nums">{recoveryTarget.inventory.quantity}</dd></div>
   </dl>}
   {recovery.state==="creation_unknown"&&typeof recovery.expectation.body?.name==="string"&&<div className="rounded-squircle border border-amber-200 bg-white p-3">
     <p className="text-xs">{txt("ชื่อสินค้าที่ส่ง","Submitted product name")}</p><p className="mt-1 break-words font-semibold">{recovery.expectation.body.name}</p>
     <p className="mt-1 text-xs">{txt("ชื่อที่ตรงกันในรายการที่โหลด: ","Same-name products in loaded catalog: ")} {products?.filter(p=>p.name.toLocaleLowerCase()===String(recovery.expectation.body?.name).toLocaleLowerCase()).length??0}</p>
   </div>}
   {recovery.state==="checking"?<p className="flex items-center gap-2"><Loader2 className="size-4 animate-spin"/>{txt("กำลังตรวจสอบ","Verifying")}</p>:<div className="flex flex-wrap gap-2">
     <Button type="button" variant="outline" className="min-h-11 whitespace-normal" disabled={busy} onClick={()=>void retryLatest()}>{txt("โหลดรายการล่าสุดอีกครั้ง","Read latest catalog again")}</Button>
     {recovery.state!=="unavailable"&&<Button type="button" variant="outline" className="min-h-11 whitespace-normal" disabled={busy} onClick={()=>{const heading=document.getElementById("shop-products-title");heading?.focus({preventScroll:true});heading?.scrollIntoView({block:"start"});}}>{txt("ดูรายการล่าสุด","View latest catalog")}</Button>}
     {recovery.state!=="unavailable"&&<Button type="button" className="min-h-11 whitespace-normal" disabled={busy||!session||!products||!categories} onClick={()=>setRecovery(null)}>{txt("ตรวจรายการแล้ว ดำเนินการต่อ","Reviewed catalog — continue")}</Button>}
   </div>}
 </section>}
 {session&&<div className="rounded-xl border bg-white p-4"><Button className="mb-2 w-full gap-1.5 sm:float-right sm:mb-0 sm:ml-3 sm:w-auto" variant="outline" disabled={busy||!!recovery||session.shop.verificationStatus!=="verified"} onClick={()=>setLogistics({product:null})}><Store className="size-4"/>{txt("ต้นทางจัดส่ง","Dispatch origin")}</Button><p className="font-semibold break-words">{session.shop.name}</p><p className="text-xs text-slate-500">{txt("ร้านค้า Velnox ระบบหลัก การชำระเงินยังทดสอบเท่านั้น","Primary marketplace shop; payments remain in test mode.")}</p><p className="text-xs text-slate-500">{txt("สถานะการยืนยันร้านค้า","Shop verification")}: {({verified:txt("ยืนยันแล้ว","Verified"),pending:txt("รอตรวจสอบ","Pending review"),unverified:txt("ยังไม่ยืนยัน","Unverified"),rejected:txt("ไม่ผ่านการยืนยัน","Not verified")} as Record<string,string>)[session.shop.verificationStatus??""]??txt("ไม่ทราบสถานะ","Unknown")}</p></div>}
 {counts&&<div aria-label={txt("สรุปคลังสินค้า","Inventory summary")} className="mt-4 grid grid-cols-2 gap-3 xl:grid-cols-4">{counts.map(({label,value})=><div key={label} className="rounded-squircle-lg border bg-white p-4"><p className="text-sm text-slate-500">{label}</p><p className="mt-2 text-2xl font-bold tabular-nums">{value.toLocaleString(lang)}</p></div>)}</div>}
 {!inventory&&draftCounts&&<section className="mt-5 rounded-squircle-lg border bg-white p-4" aria-labelledby="review-work"><div className="flex items-start gap-3"><span className="flex size-11 shrink-0 items-center justify-center rounded-squircle bg-emerald-50 text-brand-deep"><ClipboardCheck className="size-5" aria-hidden/></span><div className="min-w-0"><h2 id="review-work" className="font-semibold">{txt("เตรียมสินค้าก่อนส่งตรวจ","Draft review queue")}</h2><p className="mt-1 text-xs text-slate-500">{txt("คัดกรองฉบับร่างจากข้อมูลล่าสุดที่โหลด ระบบตรวจสอบจริงอีกครั้งเมื่อส่ง","Screen loaded drafts before sending; the server rechecks on submission.")}</p></div></div><div className="mt-4 grid gap-2 sm:grid-cols-2">{([{key:"ready",count:draftCounts.ready,label:txt("ผ่านเช็คเบื้องต้น","Precheck passed"),Icon:CheckCircle2},{key:"blocked",count:draftCounts.blocked,label:txt("ฉบับร่างที่ต้องแก้ไข","Drafts needing attention"),Icon:AlertCircle}] as const).map(({key,count,label,Icon})=><button type="button" aria-pressed={readiness===key} key={key} onClick={()=>{setQuery("");setCategoryFilter("all");setStockFilter("all");setFilter("draft");setSort("default");setReadiness(key);}} className={"flex min-h-16 items-center gap-3 rounded-squircle border p-3 text-left hover:border-brand focus-visible:outline-2 focus-visible:outline-brand "+(key===readiness?"border-brand bg-emerald-50":"bg-white")}><Icon className={"size-5 shrink-0 "+(key==="ready"?"text-brand-deep":"text-amber-700")} aria-hidden/><span className="flex-1 text-sm font-medium">{label}</span><strong className="text-xl tabular-nums">{count}</strong></button>)}</div></section>}
 <section className="mt-6" aria-labelledby="shop-products-title"><div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between"><div className="flex gap-2 items-center"><h2 id="shop-products-title" tabIndex={-1} className="scroll-mt-44 text-lg font-semibold lg:scroll-mt-24">{inventory?txt("รายการคลังสินค้า","Inventory records"):t("sellerDash.shop.productsTitle")}</h2>{products&&<span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs">{products.length}</span>}</div><div className="flex min-w-0 gap-2 items-center"><div className="relative min-w-0 flex-1"><Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-slate-500"/><Input value={query} onChange={e=>setQuery(e.target.value)} className="h-11 pl-9" placeholder={txt("ค้นชื่อ, SKU, รหัสสินค้า","Search name, SKU, product ID")} aria-label={t("sellerDash.shop.searchAria")}/></div><Button className="h-11 gap-1.5" disabled={loading||busy||!!recovery||!products||!categories?.length} onClick={()=>{setEditing(null);setForm({...blank});setError("")}}><Plus className="size-4"/>{t("sellerDash.shop.ctaAddProduct")}</Button></div></div>
 <div className="mt-4 space-y-3 rounded-squircle-lg border bg-white p-3 sm:p-4"><div className="grid gap-3 sm:grid-cols-3">
 <label className="grid gap-1 text-xs font-medium text-slate-600">{txt("หมวดหมู่","Category")}<select className="h-11 min-w-0 rounded-squircle border bg-white px-3 text-sm" value={categoryFilter} onChange={e=>setCategoryFilter(e.target.value)}><option value="all">{txt("ทุกหมวดหมู่","All categories")}</option>{categories?.map(c=><option key={c.id} value={c.id}>{th?c.nameTh||c.name:c.name}</option>)}</select></label>
 <label className="grid gap-1 text-xs font-medium text-slate-600">{txt("สถานะสต็อก","Stock availability")}<select className="h-11 min-w-0 rounded-squircle border bg-white px-3 text-sm" value={stockFilter} onChange={e=>setStockFilter(e.target.value)}><option value="all">{txt("ทุกสถานะสต็อก","All stock")}</option><option value="low">{txt("สต็อกต่ำ / หมด (≤5)","Low / out (≤5)")}</option><option value="empty">{txt("สินค้าหมด","Out of stock")}</option><option value="reserved">{txt("มีสต็อกสำรอง","Has reserved stock")}</option></select></label>
 <label className="grid gap-1 text-xs font-medium text-slate-600">{txt("เรียงลำดับ","Sort by")}<select className="h-11 min-w-0 rounded-squircle border bg-white px-3 text-sm" value={sort} onChange={e=>setSort(e.target.value)}><option value="default">{txt("ลำดับจากระบบ","Server order")}</option><option value="stock">{txt("สต็อกน้อยก่อน","Lowest stock")}</option><option value="name">{txt("ชื่อสินค้า","Product name")}</option><option value="price">{txt("ราคาต่ำก่อน","Lowest price")}</option></select></label>
 </div><div className="flex gap-1.5 overflow-x-auto pb-1">{filterItems.map(k=><button key={k} aria-pressed={filter===k} onClick={()=>{setFilter(k);setReadiness("all")}} className={`inline-flex min-h-11 shrink-0 rounded-squircle-sm border px-3 py-1.5 items-center text-xs font-medium ${filter===k?"border-brand bg-brand text-white":"border-slate-200 bg-white text-slate-600"}`}>{k==="all"?txt("ทั้งหมด","All"):stateLabel(k)}</button>)}</div>{readiness!=="all"&&<p className="rounded-squircle bg-emerald-50 p-2 text-xs text-brand-deep" role="status">{readiness==="ready"?txt("ตัวกรอง: ฉบับร่างผ่านเช็คเบื้องต้น","Filter: drafts that passed precheck"):txt("ตัวกรอง: ฉบับร่างต้องแก้ไข","Filter: drafts needing attention")}</p>}{products?.length===200&&<p className="text-xs text-amber-800">{txt("ระบบส่งมาได้สูงสุด 200 รายการ สรุปและการส่งออกอ้างอิงเฉพาะรายการที่โหลด","The server returns at most 200 records; totals and exports cover loaded rows only.")}</p>}<div className="flex flex-wrap items-center justify-between gap-2"><p className="text-xs text-slate-500">{products?txt("แสดง","Showing")+" "+shown.length+" / "+products.length:txt("กำลังโหลดรายการ","Loading records")}</p><div className="flex flex-wrap gap-2"><Button variant="outline" className="min-h-11" disabled={loading||busy||exporting||!!recovery||!session||!shown.length} onClick={()=>void downloadInventory()}><Download className="size-4"/>{txt("ส่งออก CSV ที่กรองแล้ว","Export filtered CSV")}</Button><Button variant="ghost" className="min-h-11" onClick={()=>{setQuery("");setCategoryFilter("all");setStockFilter("all");setFilter("all");setSort("default");setReadiness("all")}}>{txt("ล้างตัวกรอง","Clear filters")}</Button></div></div></div>
 {loading&&<div className="mt-4 grid gap-2" aria-busy="true">{[0,1,2].map(i=><div key={i} className="h-20 animate-pulse rounded-xl bg-slate-100"/>)}</div>}
 {error&&<div role="alert" className="rounded-xl border border-rose-200 bg-white p-3 mt-3 text-rose-800 text-sm">{error}<Button className="ml-2" variant="outline" disabled={busy} onClick={()=>void load()}>{t("sellerDash.shop.retry")}</Button></div>}
 {notice&&<p role="status" className="mt-2 text-sm text-brand">{notice}</p>}
 {!loading&&products&&shown.length===0&&<div className="mt-4 rounded-xl border border-dashed bg-white p-10 text-center"><Package className="mx-auto size-7 text-brand"/><p className="mt-4 text-sm font-semibold">{products.length?t("sellerDash.shop.emptyFilteredTitle"):t("sellerDash.shop.emptyTitle")}</p></div>}
 {shown.length>0&&<><div className="mt-4 hidden overflow-hidden rounded-xl border bg-white xl:block"><Table><TableHeader><TableRow>{["colProduct","colPrice","colStock","colStatus","colActions"].map(k=><TableHead key={k}>{t("sellerDash.shop."+k)}</TableHead>)}</TableRow></TableHeader><TableBody>{visible.map(p=><TableRow key={p.id}><TableCell>{identity(p)}</TableCell><TableCell>{formatBaht(p.price)}</TableCell><TableCell>{p.inventory.available} / {p.inventory.quantity}</TableCell><TableCell>{status(p)}</TableCell><TableCell>{controls(p)}</TableCell></TableRow>)}</TableBody></Table></div><div className="mt-4 grid gap-3 xl:hidden">{visible.map(p=><article key={p.id} className="rounded-xl border bg-white p-4">{identity(p)}<div className="mt-3 flex flex-wrap justify-between gap-2 text-sm">{formatBaht(p.price)} · {txt("คงเหลือ","Available")} {p.inventory.available}/{p.inventory.quantity}{status(p)}</div>{controls(p)}</article>)}</div></>}
 {shown.length>PAGE_SIZE&&<nav aria-label={txt("หน้ารายการสินค้า","Product list pages")} className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-squircle border bg-white p-3"><p className="text-sm text-slate-600" role="status">{txt("รายการ","Items")} {(currentPage-1)*PAGE_SIZE+1}–{Math.min(currentPage*PAGE_SIZE,shown.length)} / {shown.length}</p><div className="flex items-center gap-2"><Button type="button" variant="outline" className="h-11" disabled={currentPage===1} onClick={()=>setPage(currentPage-1)}><ChevronLeft className="size-4"/>{txt("ก่อนหน้า","Previous")}</Button><span className="text-sm tabular-nums">{currentPage}/{pages}</span><Button type="button" variant="outline" className="h-11" disabled={currentPage===pages} onClick={()=>setPage(currentPage+1)}>{txt("ถัดไป","Next")}<ChevronRight className="size-4"/></Button></div></nav>}
 </section></main>
 {logistics&&session&&(!logistics.product||logistics.product.shopId===session.shop.id)&&<PrimarySellerFulfillment key={session.shop.id+":"+(logistics.product?.id??"origin")} shopId={session.shop.id} product={logistics.product} close={()=>setLogistics(null)}/>}
 {gallery&&session&&gallery.shopId===session.shop.id&&<PrimarySellerProductGallery key={session.shop.id+":"+gallery.id} product={gallery} shopId={session.shop.id} close={()=>setGallery(null)} expired={expired}/>}
 <Dialog open={!!detail} onOpenChange={v=>{if(!v)setDetail(null)}}><DialogContent className="max-h-[90vh] overflow-auto"><DialogHeader><DialogTitle>{txt("รายละเอียดสินค้า","Product details")}</DialogTitle><DialogDescription>{detail?.name}</DialogDescription></DialogHeader>{detail&&<div className="grid gap-3 text-sm"><dl className="grid grid-cols-2 gap-3 rounded-squircle bg-slate-50 p-3">{[[txt("ราคา","Price"),formatBaht(detail.price)],[txt("สถานะ","Status"),stateLabel(detail.status)],[txt("คงเหลือ","Available"),String(detail.inventory.available)],[txt("สำรองแล้ว","Reserved"),String(detail.inventory.reservedQuantity)],[txt("หมวดหมู่","Category"),categories?.find(c=>c.id===detail.categoryId)?.[th?"nameTh":"name"]||detail.categorySlug],[txt("จำนวนทั้งหมด","Total units"),String(detail.inventory.quantity)]].map(([label,v])=><div key={label}><dt className="text-xs text-slate-500">{label}</dt><dd className="break-words font-medium">{v}</dd></div>)}</dl><div><p className="font-semibold">{txt("รายละเอียด","Description")}</p><p className="mt-1 whitespace-pre-wrap break-words text-slate-600">{detail.description||txt("ยังไม่มีคำอธิบาย","No description")}</p></div>{!!detail.variants?.length&&<div><p className="font-semibold">{txt("ตัวเลือกสินค้า","Variants")}</p><ul className="mt-2 divide-y">{detail.variants.map(v=><li key={v.id} className="py-2"><p className="break-words font-medium">{v.name}{v.sku?" · "+v.sku:""}</p><p className="text-xs text-slate-600">{formatBaht(v.price)} · {txt("สต็อก","Stock")} {v.stock}</p></li>)}</ul></div>}<Button variant="outline" onClick={()=>setDetail(null)}>{txt("ปิดรายละเอียด","Close details")}</Button></div>}</DialogContent></Dialog>
 <Dialog open={!!form} onOpenChange={v=>{if(!v&&!busy){setForm(null);setEditing(null)}}}><DialogContent className="max-h-[90vh] overflow-auto"><DialogHeader><DialogTitle>{editing?txt("แก้ไขสินค้าฉบับร่าง","Edit draft product"):t("sellerDash.shop.ctaAddProduct")}</DialogTitle><DialogDescription>{txt("บันทึกเป็นฉบับร่างก่อนส่งตรวจสอบ ไม่เผยแพร่อัตโนมัติ","Save a draft before submitting for review. No automatic publishing.")}</DialogDescription></DialogHeader>{form&&<form className="grid gap-3" onSubmit={e=>{e.preventDefault();const body=draftPayload(form);if(body&&session){
 if(editing?.revision){const {totalQuantity,...details}=body;void mutate("products/"+editing.id+"/details","PATCH",{...details,revision:editing.revision},editing.id,"draft");}
 else void mutate("shops/"+session.shop.id+"/drafts","POST",body,null,"draft");
 }}}><label className="grid gap-1 text-sm">{txt("ชื่อสินค้า","Product name")}<Input value={form.name} maxLength={160} required disabled={busy} onChange={e=>setForm({...form,name:e.target.value})}/></label><label className="grid gap-1 text-sm">{txt("หมวดหมู่","Category")}<select value={form.categoryId} required disabled={busy} className="h-10 rounded-md border bg-white px-3" onChange={e=>setForm({...form,categoryId:e.target.value})}><option value="">{txt("เลือกหมวดหมู่","Choose a category")}</option>{categories?.map(c=><option key={c.id} value={c.id}>{th?c.nameTh||c.name:c.name}</option>)}</select></label><label className="grid gap-1 text-sm">{txt("รายละเอียด","Description")}<Textarea value={form.description} maxLength={4000} disabled={busy} onChange={e=>setForm({...form,description:e.target.value})}/></label>{([{key:"priceBaht",label:txt("ราคา (บาทเต็ม)","Price (whole THB)")},{key:"originalPriceBaht",label:txt("ราคาเดิม (ไม่จำเป็น)","Original price (optional)")},{key:"totalQuantity",label:txt("จำนวนสินค้า","Total quantity")} ] as const).filter(({key})=>!editing||key!=="totalQuantity").map(({key,label})=><label key={key} className="grid gap-1 text-sm">{label}<Input inputMode="numeric" value={form[key]} disabled={busy} onChange={e=>setForm({...form,[key]:e.target.value})}/></label>)}<Button type="submit" disabled={busy||!draftPayload(form)}>{busy?<Loader2 className="size-4 animate-spin"/>:txt("บันทึกฉบับร่าง","Save draft")}</Button>{error&&<p role="alert" className="text-sm text-red-700">{error}</p>}</form>}</DialogContent></Dialog>
 <Dialog open={!!variantForm} onOpenChange={v=>{if(!v&&!busy)setVariantForm(null)}}><DialogContent className="max-h-[90vh] overflow-auto sm:max-w-2xl"><DialogHeader><DialogTitle>{txt("ตัวเลือกสินค้า","Product variants")}</DialogTitle><DialogDescription>{variantForm?.item.name} · {txt("เพิ่มหรือแก้สี ขนาด SKU ราคาและจำนวนของแต่ละตัวเลือกในฉบับร่าง ระบบรวมสต็อกและใช้ราคาต่ำสุดโดยอัตโนมัติ","Add or edit color, size, SKU, price and stock in a draft. Total stock and starting price are calculated automatically.")}</DialogDescription></DialogHeader>{variantForm&&<form className="grid gap-3 min-w-0" onSubmit={e=>{e.preventDefault();const rows=variantPayload(variantForm.rows);if(rows&&variantForm.item.revision)void mutate("products/"+variantForm.item.id+"/variants","PATCH",{revision:variantForm.item.revision,variants:rows},variantForm.item.id,"draft")}}>
 {variantForm.rows.length===0&&<p className="text-sm text-slate-600">{txt("ยังไม่มีตัวเลือก เมื่อบันทึกสต็อกเดิมจะถูกแทนด้วยผลรวมของตัวเลือกใหม่","No variants yet. Saving replaces the previous stock with the total of the new variants.")}</p>}
 {variantForm.rows.map((row,i)=><fieldset key={row.id??"new-"+i} className="min-w-0 grid gap-2 rounded-lg border p-3"><legend className="text-sm font-medium px-1">{txt("ตัวเลือก","Variant")} {i+1}</legend><div className="grid grid-cols-1 sm:grid-cols-2 gap-2">{([{key:"name",label:txt("ชื่อ เช่น สีดำ / M","Name e.g. Black / M"),max:160},{key:"sku",label:"SKU",max:80},{key:"priceBaht",label:txt("ราคา (บาทเต็ม)","Price (whole THB)"),max:9},{key:"stock",label:txt("จำนวน","Stock"),max:7}] as const).map(field=><label key={field.key} className="text-sm grid min-w-0 gap-1">{field.label}<Input aria-label={field.label+" "+(i+1)} value={row[field.key]} maxLength={field.max} inputMode={field.key==="priceBaht"||field.key==="stock"?"numeric":"text"} disabled={busy} onChange={e=>setVariantForm({...variantForm,rows:variantForm.rows.map((r,j)=>j===i?{...r,[field.key]:e.target.value}:r)})}/></label>)}</div>{row.id===null&&<Button size="sm" type="button" variant="ghost" disabled={busy} className="justify-self-start" onClick={()=>setVariantForm({...variantForm,rows:variantForm.rows.filter((_,j)=>i!==j)})}><Trash2 className="size-4"/>{txt("เอาตัวเลือกใหม่ออก","Remove new variant")}</Button>}</fieldset>)}
 <Button type="button" variant="outline" disabled={busy||variantForm.rows.length>=50} onClick={()=>setVariantForm({...variantForm,rows:[...variantForm.rows,{id:null,name:"",sku:"",priceBaht:String(variantForm.item.price),stock:"0"}]})}><Plus className="size-4"/>{txt("เพิ่มตัวเลือก","Add variant")}</Button>
 <p className="text-sm text-slate-600">{txt("สต็อกรวม","Total stock")}: {variantForm.rows.reduce((sum,x)=>sum+(/^\d+$/.test(x.stock)?Number(x.stock):0),0)} · {txt("ตัวเลือกที่บันทึกแล้วแก้ไขได้ แต่ยังไม่รองรับการลบ","Saved variants can be edited; deletion is not available yet.")}</p>
 <Button type="submit" disabled={busy||!variantPayload(variantForm.rows)}>{txt("บันทึกตัวเลือก","Save variants")}</Button>{error&&<p role="alert" className="text-red-700 text-sm">{error}</p>}</form>}</DialogContent></Dialog>
 <Dialog open={!!stock} onOpenChange={v=>{if(!v&&!busy)setStock(null)}}><DialogContent><DialogHeader><DialogTitle>{txt("แก้ไขจำนวนสินค้า","Edit stock")}</DialogTitle><DialogDescription className="break-words">{stock?.item.name}</DialogDescription></DialogHeader>{stock&&<form className="grid gap-3" onSubmit={e=>{e.preventDefault();const totalQuantity=Number(stock.qty);if(/^\d+$/.test(stock.qty)&&integer(totalQuantity,stock.item.inventory.reservedQuantity,1000000)&&totalQuantity!==stock.item.inventory.quantity)void mutate("products/"+stock.item.id+"/stock","PATCH",{totalQuantity},stock.item.id,stock.item.status)}}><dl className="grid grid-cols-2 gap-3 rounded-squircle bg-slate-50 p-3 text-sm"><div><dt className="text-xs text-slate-500">{txt("จำนวนเดิม","Current total")}</dt><dd className="font-semibold tabular-nums">{stock.item.inventory.quantity}</dd></div><div><dt className="text-xs text-slate-500">{txt("ถูกสำรองแล้ว","Reserved")}</dt><dd className="font-semibold tabular-nums">{stock.item.inventory.reservedQuantity}</dd></div></dl><label className="grid gap-1 text-sm font-medium">{txt("จำนวนสินค้าทั้งหมด","Total stock")}<Input inputMode="numeric" value={stock.qty} className="min-h-11" maxLength={7} disabled={busy} onChange={e=>setStock({...stock,qty:e.target.value})}/></label><div className="rounded-squircle border bg-white p-3"><p className="text-sm text-slate-600">{txt("จำนวนที่คาดว่าจะขายได้หลังบันทึก","Estimated available after save")}</p><strong aria-live="polite" className="mt-1 block text-xl tabular-nums">{/^\d+$/.test(stock.qty)&&integer(Number(stock.qty),stock.item.inventory.reservedQuantity,1000000)?Number(stock.qty)-stock.item.inventory.reservedQuantity:"—"}</strong></div>{(!/^\d+$/.test(stock.qty)||!integer(Number(stock.qty),stock.item.inventory.reservedQuantity,1000000))&&<p role="status" className="text-sm text-amber-800">{txt("จำนวนต้องเป็นเลขจำนวนเต็มตั้งแต่จำนวนที่สำรองถึง 1,000,000 ชิ้น","Enter a whole number between reserved stock and 1,000,000 units.")}</p>}<div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end"><Button type="button" variant="outline" className="min-h-11" disabled={busy} onClick={()=>setStock(null)}>{txt("ยกเลิก","Cancel")}</Button><Button type="submit" className="min-h-11" disabled={busy||!/^\d+$/.test(stock.qty)||!integer(Number(stock.qty),stock.item.inventory.reservedQuantity,1000000)||Number(stock.qty)===stock.item.inventory.quantity}>{txt("บันทึกจำนวน","Save stock")}</Button></div>{error&&<p role="alert" className="text-red-700 text-sm">{error}</p>}</form>}</DialogContent></Dialog>
 <Dialog open={!!review} onOpenChange={v=>{if(!v&&!busy)setReview(null)}}><DialogContent className="max-h-[90dvh] overflow-auto"><DialogHeader><DialogTitle>{txt("ส่งสินค้าให้ตรวจสอบ","Submit product for review")}</DialogTitle><DialogDescription className="break-words">{review?.name} · {txt("จะเปลี่ยนสถานะเป็นรอตรวจสอบเท่านั้น ไม่เผยแพร่ทันที","Moves to pending review only; does not publish.")}</DialogDescription></DialogHeader>{review&&categories&&<div className="grid gap-3"><div className="rounded-squircle border bg-white p-3"><div className="flex items-center justify-between gap-3"><p className="text-sm font-semibold">{txt("เช็ครายการก่อนส่งตรวจ","Pre-submission checklist")}</p><span className="text-xs tabular-nums text-muted-foreground">{draftChecks(review).checks.filter(c=>c.ok&&!(c.key==="category"&&draftChecks(review).categoryUnconfirmed)).length}/{draftChecks(review).checks.length}</span></div><ul className="mt-2 divide-y">{draftChecks(review).checks.map(c=><li key={c.key} className="flex items-start gap-2 py-2 text-sm">{c.ok&&!(c.key==="category"&&draftChecks(review).categoryUnconfirmed)?<CheckCircle2 className="mt-0.5 size-4 shrink-0 text-brand-deep" aria-hidden/>:<AlertCircle className="mt-0.5 size-4 shrink-0 text-amber-700" aria-hidden/>}<span className="flex-1">{reviewLabels[c.key]}</span><span className={c.ok&&!(c.key==="category"&&draftChecks(review).categoryUnconfirmed)?"text-xs text-brand-deep":"text-xs text-amber-800"}>{c.key==="category"&&draftChecks(review).categoryUnconfirmed?txt("รอระบบยืนยัน","Server check"):c.ok?txt("ผ่าน","Pass"):txt("ต้องแก้ไข","Fix")}</span></li>)}</ul></div>
 {!draftChecks(review).ready&&<p role="status" className="rounded-squircle bg-amber-50 p-3 text-sm text-amber-900">{txt("แก้ไขรายการที่ระบุและรีเฟรชข้อมูลก่อนส่งตรวจ","Fix the flagged items and refresh before submission.")}</p>}
 {session?.shop.verificationStatus!=="verified"&&<p className="rounded-squircle bg-amber-50 p-3 text-sm text-amber-900">{txt("การเผยแพร่จริงยังต้องยืนยันร้านค้า การส่งตรวจไม่ได้รับประกันอนุมัติ","Publication still requires shop verification. Submission does not guarantee approval.")}</p>}
 {review.inventory.available===0&&<p className="text-xs text-slate-500">{txt("สินค้ายังไม่มีสต็อกพร้อมขาย เพิ่มจำนวนเมื่อพร้อมก่อนขายจริง","No stock available. Add inventory when ready for sales.")}</p>}
 {!review.description.trim()&&<p className="text-xs text-slate-500">{txt("แนะนำให้เพิ่มคำอธิบายเพื่อช่วยให้ลูกค้าตัดสินใจ","Consider adding a description to help shoppers decide.")}</p>}
 <p className="text-xs text-slate-500">{txt("เช็คจากข้อมูลที่โหลดล่าสุดเท่านั้น ระบบจะตรวจสิทธิ์และข้อมูลจริงอีกครั้ง","Checks reflect the loaded snapshot only. Server validation and access checks are repeated on submission.")}</p>
 <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end"><Button type="button" variant="outline" className="min-h-11" disabled={busy} onClick={()=>setReview(null)}>{txt("กลับไปจัดการสินค้า","Back to products")}</Button><Button className="min-h-11" disabled={busy||!draftChecks(review).ready} onClick={()=>void mutate("products/"+review.id+"/submit-review","POST",undefined,review.id,"pending_review")}>{txt("ยืนยันส่งตรวจสอบ","Confirm submission")}</Button></div>{error&&<p role="alert" className="text-red-700 text-sm">{error}</p>}</div>}</DialogContent></Dialog>
 </div>;
}
