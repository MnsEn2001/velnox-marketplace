import {useEffect,useState} from "react";
import {RefreshCw} from "lucide-react";
import {canViewCenterQaOverview} from "./CenterQaOverview";
import {safeCenterOrderSupport,type CenterOrderSupportQueue as Queue} from "../../cloudflare/center-order-support.mjs";
const reasons:Record<string,[string,string]>={ordered_by_mistake:["สั่งผิด","Ordered by mistake"],changed_mind:["เปลี่ยนใจ","Changed mind"],delivery_issue:["ปัญหาจัดส่ง","Delivery issue"],damaged:["สินค้าเสียหาย","Damaged"],wrong_item:["สินค้าไม่ตรง","Wrong item"],other:["เหตุผลอื่น","Other"]};
const states:Record<string,[string,string]>={requested:["รอร้านรับทราบ","Awaiting seller"],acknowledged:["ร้านรับทราบแล้ว","Acknowledged"],withdrawn:["ผู้ซื้อถอนคำขอ","Withdrawn"]};
export default function CenterPrimaryOrderSupport({role,sessionId,thai,onExpired}:{role:string;sessionId:string;thai:boolean;onExpired:(value:null)=>void}){
 const [retry,setRetry]=useState(0);
 const [state,setState]=useState<{actor:string;queue?:Queue;error?:boolean}|null>(null);
 const text=(a:string,b:string)=>thai?a:b;
 const allowed=canViewCenterQaOverview(role);
 useEffect(()=>{
  if(!allowed)return;
  let active=true;const ctrl=new AbortController();
  setState(null);
  const timeout=setTimeout(()=>ctrl.abort(),15000);
  (async()=>{try{
   const r=await fetch("/api/center-qa/order-support",{credentials:"same-origin",cache:"no-store",redirect:"error",headers:{Accept:"application/json","X-Velnox-Center-Actor":sessionId},signal:ctrl.signal});
   if(!active)return;
   if(r.status===401||r.status===403){onExpired(null);return;}
   const p=await r.json();
   const q=r.ok&&p.success===true?safeCenterOrderSupport(p.data,sessionId):null;
   if(active)setState(q?{actor:sessionId,queue:q}:{actor:sessionId,error:true});
  }catch{if(active)setState({actor:sessionId,error:true});}finally{clearTimeout(timeout);}})();
  return()=>{active=false;clearTimeout(timeout);ctrl.abort();};
 },[sessionId,retry,allowed,onExpired]);
 if(!allowed)return null;
 const current=state?.actor===sessionId?state:null;
 return <section className="rounded-squircle-sm border p-3 text-sm" aria-label={text("คำขอหลังการขาย","Order support requests")}>
  <div className="flex items-center justify-between gap-2"><h2 className="font-medium">{text("คำขอหลังการขาย","Order support requests")}</h2>
  <button type="button" className="rounded-squircle-sm p-2 hover:bg-slate-100 disabled:opacity-40" disabled={!current} onClick={()=>setRetry(n=>n+1)} aria-label={text("รีเฟรชคำขอ","Refresh requests")}><RefreshCw className="size-4" aria-hidden/></button></div>
  <p className="my-2 text-xs text-slate-500">{text("คำขอยกเลิกและคืนสินค้าจากบัญชีตลาด (Stripe Sandbox) อ่านอย่างเดียว ไม่ได้คืนเงินหรือเปลี่ยนสถานะคำสั่งซื้อ","Marketplace requests (Stripe Sandbox). Read only; no refund or order status change.")}</p>
  {!current?<p role="status">{text("กำลังอ่านคำขอ","Loading requests")}</p>:current.error?<p role="alert">{text("อ่านคำขอไม่สำเร็จ ลองใหม่","Unable to load requests. Try again.")}</p>:<>
   {current.queue?.hasMore&&<p className="text-xs">{text("แสดง 100 รายการล่าสุดจากรายการทั้งหมด","Showing the latest 100 requests.")}</p>}
   {!current.queue?.items.length?<p className="text-xs text-slate-500">{text("ยังไม่มีคำขอ","No requests yet.")}</p>:<ul className="space-y-2">{current.queue.items.map(i=><li key={i.id} className="rounded-squircle-sm border p-2 break-words">
   <div className="font-medium">{i.orderNumber} · {i.kind==="cancel"?text("ยกเลิก","Cancellation"):text("คืนสินค้า","Return")}</div><div>{i.shopName}</div>
   <div className="text-xs text-slate-600">{reasons[i.reason]?.[thai?0:1]} · {states[i.status]?.[thai?0:1]}</div>
   <time className="text-xs" dateTime={i.updatedAt}>{new Date(i.updatedAt).toLocaleString(thai?"th-TH":"en-US")}</time>
   </li>)}</ul>}
  </>}
 </section>;
}
