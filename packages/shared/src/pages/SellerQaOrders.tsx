import {Loader2,RefreshCw} from "lucide-react";
import {useEffect,useRef,useState} from "react";
import {parseSellerQaOrders,formatSellerMinor,type SellerQaOrder} from "./seller-qa-orders";
export default function SellerQaOrders({sessionId,shops,thai,onExpired}:{sessionId:string;shops:Array<{id:string;name:string}>;thai:boolean;onExpired:()=>void}){
 const [orders,setOrders]=useState<SellerQaOrder[]|null>(null),[failed,setFailed]=useState(false),[revision,setRevision]=useState(0);
 const [balance,setBalance]=useState<string|null>(null),[balanceUnavailable,setBalanceUnavailable]=useState(false);
 const expired=useRef(onExpired);expired.current=onExpired;
 const ids=shops.map(s=>s.id).sort().join(",");
 useEffect(()=>{
   let active=true;const controller=new AbortController();const timer=setTimeout(()=>controller.abort(),15000);
   setOrders(null);setFailed(false);
   fetch("/api/seller-qa/orders",{credentials:"same-origin",cache:"no-store",redirect:"error",signal:controller.signal}).then(async r=>{
     if(!active)return;if(r.status===401){expired.current();return;}
     const payload=await r.json().catch(()=>null);if(!active)return;
     const result=r.ok&&payload?.success===true?parseSellerQaOrders(payload.data,ids.split(",")):null;
     if(result===null)setFailed(true);else setOrders(result);
   }).catch(()=>{if(active)setFailed(true)}).finally(()=>clearTimeout(timer));
   return()=>{active=false;clearTimeout(timer);controller.abort()};
 },[sessionId,ids,revision]);
 useEffect(()=>{
   const controller=new AbortController();
   const timer=setTimeout(()=>controller.abort(),12000);
   let current=true;setBalance(null);setBalanceUnavailable(false);
   void fetch("/api/seller-qa/sandbox-balance",{credentials:"same-origin",cache:"no-store",redirect:"error",signal:controller.signal})
     .then(async r=>{
       const payload=await r.json();
       if(!current)return;
       const value=payload?.data;
       if(!r.ok||payload?.success!==true||value?.testOnly!==true||value?.currency!=="THB"||
         typeof value.totalSatang!=="string"||!/^(0|[1-9][0-9]{0,29})$/.test(value.totalSatang)){
          setBalanceUnavailable(true);return;
       }
       setBalance(value.totalSatang);
     }).catch(()=>{if(current)setBalanceUnavailable(true)}).finally(()=>clearTimeout(timer));
   return()=>{current=false;clearTimeout(timer);controller.abort()};
 },[sessionId,ids,revision]);
 const t=(th:string,en:string)=>thai?th:en;
 return <section className="grid gap-2 rounded-squircle-sm border p-3 text-sm" aria-label={t("คำสั่งซื้อทดสอบ","Sandbox orders")}>
   <div className="flex items-center justify-between"><h2 className="font-medium">{t("คำสั่งซื้อทดสอบ","Sandbox orders")}</h2><button type="button" aria-label={t("รีเฟรชคำสั่งซื้อ","Refresh orders")} onClick={()=>setRevision(x=>x+1)} className="rounded-squircle-sm p-1 text-slate-600"><RefreshCw className="size-4"/></button></div>
   <p className="text-xs text-slate-500">{t("เฉพาะคำสั่งซื้อ Sandbox ของร้านนี้ อ่านอย่างเดียว ยังไม่ส่งสินค้าจริง","Only this seller’s sandbox orders. Read-only; no real shipments.")}</p>
   <div className="rounded-squircle-sm border p-2" role="status">
     <p className="font-medium">{t("ยอดจำลองของร้าน","Simulated seller balance")}</p>
     <p>{balance!==null?"฿"+formatSellerMinor(balance):balanceUnavailable?t("ยังไม่พร้อมแสดงยอด","Balance unavailable"):t("กำลังโหลด…","Loading…")}</p>
     <p className="text-xs text-slate-500">{t("เฉพาะสินค้าที่ชำระผ่าน Sandbox ไม่รวมค่าส่ง ถอนเป็นเงินจริงไม่ได้","Confirmed Sandbox merchandise only, excluding shipping. Not withdrawable.")}</p>
   </div>
   {failed?<p role="alert" className="text-xs text-red-700">{t("ข้อมูลคำสั่งซื้อยังไม่พร้อม","Order information unavailable.")}</p>:orders===null?<Loader2 className="size-4 animate-spin"/>:orders.length===0?<p>{t("ยังไม่มีคำสั่งซื้อทดสอบ","No sandbox orders yet.")}</p>:<ul className="max-h-72 space-y-2 overflow-y-auto">
     {orders.map(o=><li key={o.id} className="rounded-squircle-sm border p-2 text-xs"><p className="font-medium">{o.orderNumber}</p><p>{shops.find(s=>s.id===o.shopId)?.name} · {o.status} / {o.paymentStatus}</p><p>{t("ยอดรวม","Total")}: ฿{formatSellerMinor(o.totalSatang)} | {t("สินค้า","Items")}: {o.itemCount}</p><p>{t("ขนส่งที่ผู้ซื้อเลือก","Buyer-selected delivery")}: {o.delivery.carrier} · {o.delivery.service} · ฿{formatSellerMinor(o.shippingSatang)} ({o.delivery.minDays}–{o.delivery.maxDays} {t("วัน","days")})</p></li>)}
   </ul>}
 </section>
}
