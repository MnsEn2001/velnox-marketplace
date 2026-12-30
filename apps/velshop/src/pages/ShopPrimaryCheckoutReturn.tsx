import {provisionalUser} from "@velnox/shared/lib/provisional-auth";
import {useEffect,useRef,useState} from "react";
import {Link,useSearchParams} from "react-router";
import {ShopHeader} from "@/components/shop/ShopHeader";
import {ShopFooter} from "@/components/shop/ShopFooter";
import {Button} from "@velnox/shared/components/ui/button";
import {checkoutOrder,checkoutRequest,type PrimaryOrder} from "@/lib/primary-checkout";
import {useAuth} from "@velnox/shared/hooks/use-auth";
import {testBatchId,testPurchaseBatch,testPurchaseRequest,type TestPurchaseBatch} from "@/lib/primary-test-purchase";
async function confirmOwner(owner:string,signal:AbortSignal){
 const response=await fetch("/api/auth/provisional/me",{credentials:"same-origin",cache:"no-store",redirect:"error",signal});
 const account=response.ok?provisionalUser(await response.json().catch(()=>null)):null;
 if(!account||account.accountType!=="marketplace"||account.accountId!==owner||signal.aborted)throw Error("Session unavailable");
}
function useReceiptRefresh(){
 const [visible,setVisible]=useState(()=>typeof document==="undefined"||document.visibilityState!=="hidden");
 const [version,setVersion]=useState(0);
 const last=useRef(0);
 useEffect(()=>{
  const refresh=()=>{if(document.visibilityState!=="hidden"&&Date.now()-last.current>=50){last.current=Date.now();setVersion(n=>n+1)}};
  const visibility=()=>{const shown=document.visibilityState!=="hidden";setVisible(shown);if(shown){last.current=Date.now();setVersion(n=>n+1)}};
  const pageShow=(e:PageTransitionEvent)=>{if(e.persisted)refresh()};
  window.addEventListener("focus",refresh);window.addEventListener("pageshow",pageShow);document.addEventListener("visibilitychange",visibility);
  return()=>{window.removeEventListener("focus",refresh);window.removeEventListener("pageshow",pageShow);document.removeEventListener("visibilitychange",visibility)};
 },[]);
 return {visible,version};
}
const labels:Record<string,string>={reserved:"จองสินค้าแล้ว รอการชำระเงิน",open:"รอการชำระเงิน",processing:"กำลังตรวจสอบยอดชำระ",paid:"ชำระเงินทดสอบสำเร็จ",expired:"รายการหมดอายุ",failed:"การชำระเงินไม่สำเร็จ"};
export default function ShopPrimaryCheckoutReturn(){
 const [params]=useSearchParams();const {user}=useAuth();
 const owner=user?.accountType==="marketplace"?user.id:"";
 if(params.has("testBatchId"))return <TestPurchaseReturn key={owner+":"+params.toString()} owner={owner} id={params.getAll("testBatchId").length===1&&!params.has("batchId")?(params.get("testBatchId")??"").toLowerCase():""}/>;
 return <GenuineCheckoutReturn key={owner+":"+params.toString()} owner={owner} id={params.getAll("batchId").length===1?(params.get("batchId")??"").toLowerCase():""}/>;
}
function GenuineCheckoutReturn({id,owner}:{id:string;owner:string}){
 const [order,setOrder]=useState<PrimaryOrder|null>(null),[busy,setBusy]=useState(true),[retry,setRetry]=useState(0);
 const {visible,version}=useReceiptRefresh();
 const [confirmedKey,setConfirmedKey]=useState("");const readKey=owner+":"+id+":"+retry+":"+version;
 useEffect(()=>{const c=new AbortController();setOrder(null);
 if(!visible){setBusy(true);return;}if(!testBatchId(id)||!testBatchId(owner)){setBusy(false);return;}setBusy(true);
 const timer=window.setTimeout(()=>{c.abort();setOrder(null);setBusy(false);},15000);
 (async()=>{await confirmOwner(owner,c.signal);const o=checkoutOrder(await checkoutRequest("order",{batchId:id},c.signal));await confirmOwner(owner,c.signal);if(!c.signal.aborted&&o?.id===id){setOrder(o);setConfirmedKey(readKey);}})()
 .catch(()=>{}).finally(()=>{window.clearTimeout(timer);if(!c.signal.aborted)setBusy(false);});
 return()=>{window.clearTimeout(timer);c.abort();};},[id,owner,retry,visible,version,readKey]);
 return <div className="min-h-screen bg-background"><ShopHeader/><main className="mx-auto max-w-lg py-10 px-4"><section className="space-y-4 rounded-xl border bg-white p-5"><h1 className="text-xl font-semibold">สถานะคำสั่งซื้อ</h1><p className="rounded-lg bg-amber-50 p-3 text-sm">ชำระด้วย Stripe Sandbox เท่านั้น ไม่มีการตัดเงินจริง</p><p role="status">{busy||!visible?"กำลังตรวจสอบสถานะจากระบบ…":order&&confirmedKey===readKey?labels[order.status]:"ไม่สามารถตรวจสอบคำสั่งซื้อนี้ได้"}</p>{visible&&order&&confirmedKey===readKey&&<p>ยอดรวม ฿{(order.amountSatang/100).toFixed(0)}</p>}<Button variant="outline" disabled={busy||!testBatchId(id)||!testBatchId(owner)} onClick={()=>setRetry(n=>n+1)}>ตรวจสอบสถานะอีกครั้ง</Button><Link className="block text-brand underline" to="/orders">ไปที่คำสั่งซื้อ</Link></section></main><ShopFooter/></div>;
}

const testLabels:Record<TestPurchaseBatch["status"],string>={reserved:"สร้างรายการทดสอบแล้ว ยังไม่ชำระเงิน",open:"รอการชำระเงินทดสอบ",processing:"กำลังตรวจสอบยอดชำระทดสอบ",paid:"ชำระเงินทดสอบสำเร็จ",expired:"รายการทดสอบหมดอายุ",failed:"การชำระเงินทดสอบไม่สำเร็จ"};
function TestPurchaseReturn({id,owner}:{id:string;owner:string}){
 const [batch,setBatch]=useState<TestPurchaseBatch|null>(null),[busy,setBusy]=useState(true),[retry,setRetry]=useState(0);
 const {visible,version}=useReceiptRefresh();
 const [confirmedKey,setConfirmedKey]=useState("");const readKey=owner+":"+id+":"+retry+":"+version;
 useEffect(()=>{const c=new AbortController();setBatch(null);if(!visible){setBusy(true);return;}if(!testBatchId(id)||!testBatchId(owner)){setBusy(false);return;}setBusy(true);
  const timer=window.setTimeout(()=>{c.abort();setBatch(null);setBusy(false);},15000);
  (async()=>{await confirmOwner(owner,c.signal);const b=testPurchaseBatch(await testPurchaseRequest("receipt",owner,{batchId:id},c.signal),id);await confirmOwner(owner,c.signal);if(!c.signal.aborted&&b?.checkoutUrl===null){setBatch(b);setConfirmedKey(readKey);}})()
  .catch(()=>{}).finally(()=>{window.clearTimeout(timer);if(!c.signal.aborted)setBusy(false);});
  return()=>{window.clearTimeout(timer);c.abort();};},[id,owner,retry,visible,version,readKey]);
 return <div className="min-h-screen bg-background"><ShopHeader/><main className="mx-auto max-w-lg px-4 py-10"><section className="space-y-4 rounded-xl border bg-white p-5"><h1 className="text-xl font-semibold">รายการชำระเงินทดสอบ</h1><p className="rounded-lg bg-amber-50 p-3 text-sm">Stripe Sandbox และขนส่งจำลอง ไม่ตัดเงินจริง ไม่จัดส่งสินค้า ไม่ใช่คำสั่งซื้อจริง</p><p role="status">{busy||!visible?"กำลังตรวจสอบสถานะจากระบบ…":batch&&confirmedKey===readKey?testLabels[batch.status]:"ไม่สามารถตรวจสอบรายการทดสอบนี้ได้"}</p>{visible&&batch&&confirmedKey===readKey&&<p>ยอดทดสอบ ฿{(batch.amountSatang/100).toFixed(0)}</p>}<Button variant="outline" disabled={busy||!testBatchId(id)||!testBatchId(owner)} onClick={()=>setRetry(n=>n+1)}>ตรวจสอบสถานะอีกครั้ง</Button><Link className="block text-brand underline" to="/cart">กลับไปตะกร้า</Link></section></main><ShopFooter/></div>;
}
