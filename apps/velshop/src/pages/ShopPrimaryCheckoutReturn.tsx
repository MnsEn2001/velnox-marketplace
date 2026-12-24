import {useEffect,useState} from "react";
import {Link,useSearchParams} from "react-router";
import {ShopHeader} from "@/components/shop/ShopHeader";
import {ShopFooter} from "@/components/shop/ShopFooter";
import {Button} from "@velnox/shared/components/ui/button";
import {checkoutOrder,checkoutRequest,type PrimaryOrder} from "@/lib/primary-checkout";
const labels:Record<string,string>={reserved:"จองสินค้าแล้ว รอการชำระเงิน",open:"รอการชำระเงิน",processing:"กำลังตรวจสอบยอดชำระ",paid:"ชำระเงินทดสอบสำเร็จ",expired:"รายการหมดอายุ",failed:"การชำระเงินไม่สำเร็จ"};
export default function ShopPrimaryCheckoutReturn(){
 const [params]=useSearchParams(),id=params.get("batchId")??"";
 const [order,setOrder]=useState<PrimaryOrder|null>(null),[busy,setBusy]=useState(true),[retry,setRetry]=useState(0);
 useEffect(()=>{const c=new AbortController();setBusy(true);setOrder(null);
 checkoutRequest("order",{batchId:id},c.signal).then(v=>{const o=checkoutOrder(v);if(!c.signal.aborted&&o?.id===id)setOrder(o);}).catch(()=>{}).finally(()=>{if(!c.signal.aborted)setBusy(false);});return()=>c.abort();},[id,retry]);
 return <div className="min-h-screen bg-background"><ShopHeader/><main className="mx-auto max-w-lg py-10 px-4"><section className="space-y-4 rounded-xl border bg-white p-5"><h1 className="text-xl font-semibold">สถานะคำสั่งซื้อ</h1><p className="rounded-lg bg-amber-50 p-3 text-sm">ชำระด้วย Stripe Sandbox เท่านั้น ไม่มีการตัดเงินจริง</p><p role="status">{busy?"กำลังตรวจสอบสถานะจากระบบ…":order?labels[order.status]:"ไม่สามารถตรวจสอบคำสั่งซื้อนี้ได้"}</p>{order&&<p>ยอดรวม ฿{(order.amountSatang/100).toFixed(0)}</p>}<Button variant="outline" disabled={busy} onClick={()=>setRetry(n=>n+1)}>ตรวจสอบสถานะอีกครั้ง</Button><Link className="block text-brand underline" to="/orders">ไปที่คำสั่งซื้อ</Link></section></main><ShopFooter/></div>;
}
