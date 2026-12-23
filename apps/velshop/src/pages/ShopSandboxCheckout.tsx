import {useEffect,useRef,useState} from "react";
import {Link,useSearchParams} from "react-router";
import {ShopHeader} from "@/components/shop/ShopHeader";
import {ShopFooter} from "@/components/shop/ShopFooter";
import {Button} from "@velnox/shared/components/ui/button";
import {Input} from "@velnox/shared/components/ui/input";
import {Card,CardContent,CardHeader,CardTitle} from "@velnox/shared/components/ui/card";
import { Loader2, Truck, ShieldCheck } from "lucide-react";
import {sandboxFetch,sandboxReady,uuid,validPostal,money,readOffers,readQuote,readOrder,readStart,envelope,type Offer,type Quote,type Order} from "@/lib/provisional-sandbox";
/** Separate sandbox only; never updates CartProvider, buyer JWT or normal checkout. */
const orderKey="velnox.provisional.sandbox.order";
function lastOrder(){try{return sessionStorage.getItem(orderKey)}catch{return null}}
const unavailable="ระบบทดสอบยังไม่พร้อม หรือเซสชันหมดอายุ กรุณาเข้าสู่ระบบและลองอีกครั้ง";
export default function ShopSandboxCheckout(){
 const [params]=useSearchParams();
 const productId=params.get("productId");
 const queryOrderId=params.get("orderId");
 const [orderId,setOrderId]=useState<string|null>(()=>uuid(queryOrderId)?queryOrderId:!productId&&uuid(lastOrder())?lastOrder():null);
 const [ready,setReady]=useState(false),[loading,setLoading]=useState(true),[needsLogin,setNeedsLogin]=useState(false);
 const [quantity,setQuantity]=useState(1),[postalCode,setPostalCode]=useState(""),[offers,setOffers]=useState<Offer[]|null>(null),[rateId,setRateId]=useState("");
 const [quote,setQuote]=useState<Quote|null>(null),[order,setOrder]=useState<Order|null>(null);
 const [confirmed,setConfirmed]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState("");
 const inFlight=useRef(false);
 const invalidate=()=>{setOffers(null);setRateId("");setQuote(null);setConfirmed(false);setError("");};
 useEffect(()=>{const c=new AbortController();sandboxFetch("status",undefined,c.signal).then(r=>{if(!c.signal.aborted){setNeedsLogin(r.status===401);setReady(r.ok&&sandboxReady(r.data));}}).catch(()=>{}).finally(()=>{if(!c.signal.aborted)setLoading(false)});return()=>c.abort();},[]);
 async function run(fn:()=>Promise<void>){if(inFlight.current||!ready)return;inFlight.current=true;setBusy(true);setError("");try{await fn()}catch{setError(unavailable);}finally{inFlight.current=false;setBusy(false);}}
 async function checkOrder(id:string){await run(async()=>{const r=await sandboxFetch("order",{orderId:id});const actual=r.ok?readOrder(r.data):null;if(!actual)throw Error("order");setOrder(actual);});}
 useEffect(()=>{if(ready&&orderId)void checkOrder(orderId);},[ready,orderId]);
 useEffect(()=>{if(uuid(queryOrderId)){try{if(sessionStorage.getItem(orderKey)===queryOrderId)sessionStorage.removeItem(orderKey);}catch{}}},[queryOrderId]);
 async function delivery(){
  if(!uuid(productId)||!Number.isSafeInteger(quantity)||quantity<1||quantity>99||!validPostal(postalCode))return;
  await run(async()=>{invalidate();const request={productId,quantity,postalCode};const c=await sandboxFetch("cart",{productId,quantity});if(!c.ok||envelope(c.data)?.testOnly!==true)throw Error("cart");const r=await sandboxFetch("delivery",request);const actual=r.ok?readOffers(r.data):null;if(!actual)throw Error("delivery");setOffers(actual);});
 }
 async function getQuote(){
  if(!uuid(productId)||!uuid(rateId)||!offers?.some(x=>x.id===rateId))return;
  await run(async()=>{setQuote(null);setConfirmed(false);const r=await sandboxFetch("quote",{productId,quantity,postalCode,rateId});const q=r.ok?readQuote(r.data):null;const selected=offers.find(x=>x.id===rateId);if(!q||!selected||q.carrier!==selected.carrier||q.service!==selected.service||q.shippingSatang!==selected.feeSatang)throw Error("quote");setQuote(q);});
 }
 async function start(){
  if(!quote||!confirmed)return;
  await run(async()=>{const r=await sandboxFetch("start",{quoteId:quote.quoteId});const checkout=r.ok?readStart(r.data):null;if(!checkout)throw Error("checkout");try{sessionStorage.setItem(orderKey,checkout.orderId)}catch{}setOrderId(checkout.orderId);window.location.assign(checkout.checkoutUrl);});
 }
 const statusLabels={reserved:"สำรองสินค้าทดสอบแล้ว",open:"รอชำระเงินทดสอบ",processing:"กำลังตรวจสอบผลทดสอบ",paid:"ชำระเงินทดสอบสำเร็จ",expired:"รายการทดสอบหมดอายุ",failed:"รายการทดสอบไม่สำเร็จ"};
 const totals=(x:Quote|Order)=><dl className="grid gap-2 rounded-xl border p-4 text-sm"><div className="flex justify-between"><dt>ค่าสินค้าและรายการอื่น</dt><dd>{money(x.amountSatang-x.shippingSatang)}</dd></div><div className="flex justify-between"><dt>ค่าจัดส่งที่ผู้ซื้อเลือก</dt><dd>{money(x.shippingSatang)}</dd></div><div className="flex justify-between border-t pt-2 font-bold"><dt>ยอดชำระทดสอบทั้งหมด</dt><dd>{money(x.amountSatang)}</dd></div><div>{x.carrier} · {x.service}</div></dl>;
 return <><ShopHeader/><main className="mx-auto max-w-xl px-4 py-6 md:py-10"><Card><CardHeader><CardTitle className="flex gap-2 items-center"><ShieldCheck className="size-5"/>ชำระเงินทดสอบ Stripe Sandbox</CardTitle></CardHeader><CardContent className="grid gap-4">
 <p className="rounded-xl bg-amber-50 p-3 text-sm text-amber-900">เฉพาะสินค้าทดสอบที่ระบบอนุญาต ไม่มีการเรียกเก็บเงินจริงหรือส่งสินค้าจริง กรุณาใช้ข้อมูลชำระเงินทดสอบเท่านั้น ไม่ต้องกรอกข้อมูลบัตรจริง</p>
 {loading?<Loader2 className="animate-spin"/>:!ready?<div role="status">{unavailable}{needsLogin&&<Link className="block text-brand underline" to="/auth">เข้าสู่ระบบ Velnox</Link>}</div>:orderId?<><div className="text-sm break-all">เลขรายการทดสอบ: {orderId}</div>{order&&<><p role="status" className="font-semibold">{statusLabels[order.status]}</p>{totals(order)}</>}<Button disabled={busy} onClick={()=>checkOrder(orderId)}>ตรวจสอบสถานะจากเซิร์ฟเวอร์</Button><Link to="/products" className="text-brand underline">กลับไปเลือกสินค้า</Link></>:uuid(productId)?<>
 <Link to={"/products/"+productId} className="text-brand underline text-sm">ดูรายละเอียดสินค้าที่เลือก</Link>
 <label className="grid gap-1 text-sm">จำนวน<Input type="number" min={1} max={99} value={quantity} disabled={busy} onChange={e=>{setQuantity(Number(e.target.value));invalidate();}}/></label>
 <label className="grid gap-1 text-sm">รหัสไปรษณีย์สำหรับทดสอบ<Input inputMode="numeric" maxLength={5} value={postalCode} disabled={busy} onChange={e=>{setPostalCode(e.target.value);invalidate();}}/></label>
 <Button disabled={busy||!Number.isSafeInteger(quantity)||quantity<1||quantity>99||!validPostal(postalCode)} onClick={delivery}><Truck className="size-4"/>ตรวจสอบตัวเลือกขนส่ง</Button>
 {offers&&<fieldset className="grid gap-2" disabled={busy}><legend className="font-semibold">เลือกขนส่งด้วยตัวเอง</legend>{offers.length===0&&<p>ไม่มีตัวเลือกขนส่งที่ใช้ได้</p>}{offers.map(o=><label key={o.id} className="flex items-center gap-2 rounded-xl border p-3"><input type="radio" name="delivery" value={o.id} checked={rateId===o.id} onChange={()=>{setRateId(o.id);setQuote(null);setConfirmed(false);}}/><span className="flex-1">{o.carrier} · {o.service}</span><span>{money(o.feeSatang)}</span></label>)}</fieldset>}
 {offers&&<Button variant="outline" disabled={busy||!rateId} onClick={getQuote}>ยืนยันขนส่งและดูยอดรวม</Button>}
 {quote&&<>{totals(quote)}<label className="flex items-start gap-2 text-sm"><input type="checkbox" checked={confirmed} disabled={busy} onChange={e=>setConfirmed(e.target.checked)}/>ยืนยันยอดรวมข้างต้น และต้องการดำเนินรายการ Sandbox เท่านั้น</label><Button disabled={busy||!confirmed} onClick={start}>ไปยัง Stripe Checkout (Sandbox)</Button></>}
 </>:<Link to="/products" className="text-brand underline">โปรดเลือกสินค้าทดสอบจากหน้ารายละเอียดสินค้า</Link>}
 {error&&<p role="alert" className="text-red-700 text-sm">{error}</p>}
 {busy&&<Loader2 aria-label="กำลังตรวจสอบ" className="size-5 animate-spin"/>}
 </CardContent></Card></main><ShopFooter/></>;
}
