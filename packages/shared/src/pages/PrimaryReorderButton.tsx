import {useEffect,useRef,useState} from "react";
import {Link} from "react-router";
import {Button} from "../components/ui/button";
import {useLanguage} from "../lib/i18n";
import {safeReorderResult,type ReorderResult} from "../../cloudflare/primary-reorder.mjs";
const eligible=new Set(["paid","processing","shipped","delivered","cancelled","refunded"]);
export function PrimaryReorderButton({owner,order,status}:{owner:string;order:string;status:string}){
 const {lang}=useLanguage(),tr=(th:string,en:string)=>lang==="th"?th:en;
 const [busy,setBusy]=useState(false),[error,setError]=useState(""),[receipt,setReceipt]=useState<ReorderResult|null>(null);
 const inflight=useRef<AbortController|null>(null),clientId=useRef<string|null>(null);
 useEffect(()=>()=>{inflight.current?.abort();inflight.current=null;},[owner,order]);
 if(!eligible.has(status))return null;
 async function add(){
  if(inflight.current||receipt)return;
  const c=new AbortController();inflight.current=c;setBusy(true);setError("");
  const body={orderId:order,requestId:clientId.current??(clientId.current=crypto.randomUUID())};
  const timer=setTimeout(()=>c.abort(),15000);
  try{
   const r=await fetch("/api/auth/provisional/reorder",{method:"POST",credentials:"same-origin",cache:"no-store",redirect:"error",signal:c.signal,headers:{"Content-Type":"application/json","X-Velnox-Reorder-Owner":owner},body:JSON.stringify(body)});
   const p=await r.json().catch(()=>null);if(inflight.current!==c||c.signal.aborted)return;
   const data=p?.success===true?safeReorderResult(p.data,owner,body):null;
   if(r.ok&&data){setReceipt(data);return;}
   const code=p?.error?.code;
   setError(r.status===401||r.status===403?tr("กรุณาเข้าสู่ระบบใหม่","Please sign in again"):["STOCK_UNAVAILABLE","PRODUCT_UNAVAILABLE","CART_LIMIT","CART_CHANGED"].includes(code)?tr("สินค้า ตัวเลือก หรือสต็อกปัจจุบันไม่พร้อม จึงยังไม่ได้เพิ่มรายการใดลงรถเข็น","Items, options, stock or cart limits have changed. No items were added."):tr("เพิ่มสินค้าไม่สำเร็จ กรุณาลองใหม่","Unable to add items. Please try again."));
  }catch{if(inflight.current===c)setError(tr("ไม่ทราบผลการเพิ่มสินค้า ลองใหม่ด้วยคำขอเดิมได้","Unable to confirm. Retry the same request."));}
  finally{clearTimeout(timer);if(inflight.current===c){inflight.current=null;setBusy(false);}}
 }
 return <section className="mt-4 space-y-2 border-t pt-3" aria-label={tr("ซื้อซ้ำ","Buy again")}>
  <p className="text-xs text-slate-500">{tr("เพิ่มสินค้าและจำนวนเดิมโดยตรวจสต็อกใหม่ทั้งหมด ราคาปัจจุบันแสดงในรถเข็น ยังไม่สั่งซื้อหรือชำระเงิน","Add previous items and quantities after current stock checks. Review current prices in your cart. No order or payment is created.")}</p>
  {receipt?<div className="space-y-2"><p role="status" className="text-sm text-brand">{receipt.alreadyApplied?tr("คำขอนี้เคยเพิ่มแล้ว กรุณาตรวจรถเข็น","Already processed. Review the cart."):tr("เพิ่มสินค้าเข้ารถเข็นแล้ว "+receipt.addedUnits+" ชิ้น","Added "+receipt.addedUnits+" units to cart.")}</p><Button asChild variant="outline"><Link to="/cart">{tr("ดูรถเข็น","View cart")}</Link></Button></div>:<Button type="button" disabled={busy} onClick={()=>void add()}>{busy?tr("กำลังเพิ่มสินค้า","Adding items"):tr("ซื้ออีกครั้ง","Buy again")}</Button>}
  {error&&<p role="alert" className="text-sm text-red-700">{error}</p>}
 </section>;
}
