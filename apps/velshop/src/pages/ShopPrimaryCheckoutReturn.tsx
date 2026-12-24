import {useEffect,useState} from "react";
import {Link,useSearchParams} from "react-router";
import {ShopHeader} from "@/components/shop/ShopHeader";
import {ShopFooter} from "@/components/shop/ShopFooter";
import {Button} from "@velnox/shared/components/ui/button";
import {checkoutOrder,checkoutRequest,type PrimaryOrder} from "@/lib/primary-checkout";
import {useAuth} from "@velnox/shared/hooks/use-auth";
import {testBatchId,testPurchaseBatch,testPurchaseRequest,type TestPurchaseBatch} from "@/lib/primary-test-purchase";
const labels:Record<string,string>={reserved:"จองสินค้าแล้ว รอการชำระเงิน",open:"รอการชำระเงิน",processing:"กำลังตรวจสอบยอดชำระ",paid:"ชำระเงินทดสอบสำเร็จ",expired:"รายการหมดอายุ",failed:"การชำระเงินไม่สำเร็จ"};
export default function ShopPrimaryCheckoutReturn(){
 const [params]=useSearchParams();const {user}=useAuth();
 const owner=user?.accountType==="marketplace"?user.id:"";
 if(params.has("testBatchId"))return <TestPurchaseReturn key={owner+":"+params.toString()} owner={owner} id={params.getAll("testBatchId").length===1&&!params.has("batchId")?params.get("testBatchId")??"":""}/>;
 return <GenuineCheckoutReturn key={owner+":"+params.toString()} owner={owner} id={params.getAll("batchId").length===1?params.get("batchId")??"":""}/>;
}
function GenuineCheckoutReturn({id,owner}:{id:string;owner:string}){
 const [order,setOrder]=useState<PrimaryOrder|null>(null),[busy,setBusy]=useState(true),[retry,setRetry]=useState(0);
 useEffect(()=>{const c=new AbortController();setOrder(null);if(!testBatchId(id)||!testBatchId(owner)){setBusy(false);return;}setBusy(true);
 checkoutRequest("order",owner,{batchId:id},c.signal).then(v=>{const o=checkoutOrder(v);if(!c.signal.aborted&&o?.id===id)setOrder(o);}).catch(()=>{}).finally(()=>{if(!c.signal.aborted)setBusy(false);});return()=>c.abort();},[id,owner,retry]);
 useEffect(()=>{
  const refresh=()=>{setOrder(null);setRetry(n=>n+1);};window.addEventListener("focus",refresh);return()=>window.removeEventListener("focus",refresh);
 },[]);
 return <div className="min-h-screen bg-background"><ShopHeader/><main className="mx-auto max-w-lg py-10 px-4"><section className="space-y-4 rounded-xl border bg-white p-5"><h1 className="text-xl font-semibold">สถานะคำสั่งซื้อ</h1><p className="rounded-lg bg-amber-50 p-3 text-sm">ชำระด้วย Stripe Sandbox เท่านั้น ไม่มีการตัดเงินจริง</p><p role="status">{busy?"กำลังตรวจสอบสถานะจากระบบ…":order?labels[order.status]:"ไม่สามารถตรวจสอบคำสั่งซื้อนี้ได้"}</p>{order&&<p>ยอดรวม ฿{(order.amountSatang/100).toFixed(0)}</p>}<Button variant="outline" disabled={busy} onClick={()=>setRetry(n=>n+1)}>ตรวจสอบสถานะอีกครั้ง</Button><Link className="block text-brand underline" to="/orders">ไปที่คำสั่งซื้อ</Link></section></main><ShopFooter/></div>;
}

const testLabels:Record<TestPurchaseBatch["status"],string>={reserved:"สร้างรายการทดสอบแล้ว ยังไม่ชำระเงิน",open:"รอการชำระเงินทดสอบ",processing:"กำลังตรวจสอบยอดชำระทดสอบ",paid:"ชำระเงินทดสอบสำเร็จ",expired:"รายการทดสอบหมดอายุ",failed:"การชำระเงินทดสอบไม่สำเร็จ"};
function TestPurchaseReturn({id,owner}:{id:string;owner:string}){
 const [batch,setBatch]=useState<TestPurchaseBatch|null>(null),[busy,setBusy]=useState(true),[retry,setRetry]=useState(0);
 useEffect(()=>{const c=new AbortController();setBatch(null);if(!testBatchId(id)||!testBatchId(owner)){setBusy(false);return;}setBusy(true);
  testPurchaseRequest("receipt",owner,{batchId:id},c.signal).then(v=>{const b=testPurchaseBatch(v,id);if(!c.signal.aborted&&b?.checkoutUrl===null)setBatch(b);}).catch(()=>{}).finally(()=>{if(!c.signal.aborted)setBusy(false);});
  return()=>c.abort();},[id,owner,retry]);
 return <div className="min-h-screen bg-background"><ShopHeader/><main className="mx-auto max-w-lg px-4 py-10"><section className="space-y-4 rounded-xl border bg-white p-5"><h1 className="text-xl font-semibold">รายการชำระเงินทดสอบ</h1><p className="rounded-lg bg-amber-50 p-3 text-sm">Stripe Sandbox และขนส่งจำลอง ไม่ตัดเงินจริง ไม่จัดส่งสินค้า ไม่ใช่คำสั่งซื้อจริง</p><p role="status">{busy?"กำลังตรวจสอบสถานะจากระบบ…":batch?testLabels[batch.status]:"ไม่สามารถตรวจสอบรายการทดสอบนี้ได้"}</p>{batch&&<p>ยอดทดสอบ ฿{(batch.amountSatang/100).toFixed(0)}</p>}<Button variant="outline" disabled={busy||!testBatchId(id)} onClick={()=>setRetry(n=>n+1)}>ตรวจสอบสถานะอีกครั้ง</Button><Link className="block text-brand underline" to="/cart">กลับไปตะกร้า</Link></section></main><ShopFooter/></div>;
}
