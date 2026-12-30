import { useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router";
import { AlertTriangle, ArrowUpRight, ClipboardCheck, ClipboardList, Loader2, RefreshCw } from "lucide-react";
import { Button } from "@velnox/shared/components/ui/button";
import { Badge } from "@velnox/shared/components/ui/badge";
import { useLanguage } from "@velnox/shared/lib/i18n";
import { decodeSupport, type SupportCase, type SupportKind } from "@velnox/shared/lib/primary-order-support";
import { orderId, type PrimaryOrder } from "@velnox/shared/lib/primary-orders";
import { primarySellerRequest, primarySession } from "@/lib/primary-seller-products";

const BATCH_SIZE = 6;
type Check = { status: "checked"; items: SupportCase[] } | { status: "unavailable" };
type CheckMap = Record<string, Check>;
type Filter = "pending" | "cancel" | "return" | "all";
const prefix = "/api/auth/provisional-seller";
class ScopeUnavailable extends Error {}

export default function PrimarySellerAfterSalesQueue({owner, orders, hasMore, disabled, detailHref, onUnverified}: {
  owner: string;
  orders: PrimaryOrder[];
  hasMore: boolean;
  disabled: boolean;
  detailHref: (o: PrimaryOrder) => string;
  onUnverified: () => void;
}) {
  const {lang} = useLanguage();
  const t = (th:string, en:string) => lang === "th" ? th : en;
  const navigate = useNavigate();
  const [checks, setChecks] = useState<CheckMap>({});
  const [filter, setFilter] = useState<Filter>("pending");
  const [busy, setBusy] = useState(false);
  const [checkedAt, setCheckedAt] = useState<Date|null>(null);
  const active = useRef<AbortController|null>(null);
  const locked = useRef(false);

  // The parent removes this workspace when the order/session scope is cleared.
  // Always cancel requests when leaving the queue, including URL/back navigation.
  useEffect(() => () => {
    active.current?.abort();
    locked.current = false;
  }, [owner]);

  const unchecked = orders.filter(o => !checks[o.id]);
  const failed = orders.filter(o => checks[o.id]?.status === "unavailable");
  const verified = orders.filter(o => checks[o.id]?.status === "checked");
  const cases = verified.flatMap(order => {
    const check = checks[order.id];
    return check?.status === "checked" ? check.items.map(item => ({order, item})) : [];
  });
  const pending = cases.filter(({item}) => item.status === "requested");
  const displayed = cases.filter(({item}) => filter === "all" ||
    (item.status === "requested" && (filter === "pending" || item.kind === filter)))
    .sort((a,b) => Number(b.item.status === "requested") - Number(a.item.status === "requested") ||
      Date.parse(b.item.updatedAt) - Date.parse(a.item.updatedAt));

  const filters: {value:Filter; label:string; count:number}[] = [
    {value:"pending",label:t("รอรับทราบ","Awaiting acknowledgement"), count:pending.length},
    {value:"cancel",label:t("ยกเลิก","Cancellation"),count:pending.filter(x=>x.item.kind==="cancel").length},
    {value:"return",label:t("คืนสินค้า","Return"),count:pending.filter(x=>x.item.kind==="return").length},
    {value:"all",label:t("คำขอทั้งหมดที่ตรวจแล้ว","All checked requests"),count:cases.length},
  ];

  async function assertSession(signal:AbortSignal) {
    const me = await primarySellerRequest("me", "GET", undefined, signal);
    if(signal.aborted)throw new ScopeUnavailable();
    if(me.status === 401){navigate("/auth?marketplace=1",{replace:true});throw new ScopeUnavailable();}
    if(!me.ok || primarySession(me.payload)?.shop.id !== owner)throw new ScopeUnavailable();
  }
  async function readOrder(order:PrimaryOrder, signal:AbortSignal):Promise<Check> {
    if(order.shopId!==owner || !orderId(order.id))throw new ScopeUnavailable();
    let response:Response;
    try {
      response=await fetch(prefix+"/order-support/"+order.id,{
        credentials:"same-origin",cache:"no-store",redirect:"error",
        headers:{"X-Velnox-Support-Owner":owner},
        signal:AbortSignal.any([signal,AbortSignal.timeout(15000)]),
      });
    } catch {
      return {status:"unavailable"};
    }
    if(response.status===401){
      if(!signal.aborted)navigate("/auth?marketplace=1",{replace:true});
      throw new ScopeUnavailable();
    }
    if(response.status===403)throw new ScopeUnavailable();
    if(!response.ok)return {status:"unavailable"};
    const raw=await response.json().catch(()=>null);
    // A successful response with another owner/order is never interpreted as an
    // empty queue. Clear the whole scoped view rather than keep private stale data.
    if(raw?.data?.owner!==owner || raw?.data?.orderId!==order.id)throw new ScopeUnavailable();
    const check=decodeSupport(raw,owner,order.id);
    return check ? {status:"checked",items:check.items} : {status:"unavailable"};
  }
  async function checkBatch(ordersToCheck:PrimaryOrder[], reset=false) {
    if(disabled || locked.current || !ordersToCheck.length)return;
    locked.current=true;
    active.current?.abort();
    const c=new AbortController();
    active.current=c;
    setBusy(true);
    if(reset){setChecks({});setCheckedAt(null);}
    try {
      await assertSession(c.signal);
      const batch=ordersToCheck.slice(0,BATCH_SIZE);
      const next:CheckMap={};
      // Keep request volume bounded; no automatic N+1 scan or background polling.
      // Run at most two existing per-order GETs at a time, then revalidate owner.
      for(let i=0;i<batch.length;i+=2){
        const pair=batch.slice(i,i+2);
        const results=await Promise.all(pair.map(order=>readOrder(order,c.signal)));
        if(c.signal.aborted)return;
        for(let j=0;j<pair.length;j++)next[pair[j]!.id]=results[j]!;
      }
      await assertSession(c.signal);
      if(c.signal.aborted)return;
      setChecks(old=>({...old,...next}));
      setCheckedAt(new Date());
    } catch {
      if(!c.signal.aborted){
        c.abort(); // stop any peer request after an owner/session failure
        setChecks({});setCheckedAt(null);
        onUnverified();
      }
    } finally {
      if(active.current===c){active.current=null;locked.current=false;setBusy(false);}
    }
  }
  const kindLabel=(kind:SupportKind)=>kind==="cancel"?t("คำขอยกเลิก","Cancellation request"):t("คำขอคืนสินค้า","Return request");
  const reasonLabel=(reason:SupportCase["reason"])=>({
    ordered_by_mistake:t("สั่งซื้อผิด","Ordered by mistake"),
    changed_mind:t("เปลี่ยนใจ","Changed my mind"),
    delivery_issue:t("ปัญหาการจัดส่ง","Delivery issue"),
    damaged:t("สินค้าเสียหาย","Damaged item"),
    wrong_item:t("ได้รับสินค้าไม่ตรง","Wrong item"),
    other:t("เหตุผลอื่น","Other"),
  })[reason];
  const statusLabel=(status:SupportCase["status"])=>status==="requested"?t("รอรับทราบ","Requested"):status==="acknowledged"?t("ร้านค้ารับทราบแล้ว","Acknowledged"):t("ถอนคำขอแล้ว","Withdrawn");

  return <section aria-labelledby="after-sales-heading" className="min-w-0 space-y-4">
    <div className="space-y-3 rounded-squircle-lg border bg-white p-4 sm:p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 id="after-sales-heading" className="flex items-center gap-2 text-lg font-semibold"><ClipboardList className="size-5 shrink-0 text-brand-deep"/>{t("งานบริการหลังการขาย","After-sales work queue")}</h2>
          <p className="mt-1 text-sm text-slate-600">{t("ตรวจคำขอยกเลิกและคืนสินค้า แล้วเปิดรายละเอียดเพื่อรับทราบ","Check cancellation and return requests, then open the order to acknowledge them.")}</p>
        </div>
        <Button variant="outline" className="min-h-11" onClick={()=>void checkBatch(orders,true)} disabled={busy||disabled||!orders.length||!Object.keys(checks).length}><RefreshCw className="size-4"/>{t("ตรวจใหม่","Check again")}</Button>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {unchecked.length>0?<Button className="min-h-11 whitespace-normal" disabled={busy||disabled} onClick={()=>void checkBatch(unchecked)}>{busy?<Loader2 className="size-4 shrink-0 animate-spin"/>:<ClipboardCheck className="size-4 shrink-0"/>}{t("ตรวจคำขอ "+Math.min(BATCH_SIZE,unchecked.length)+" คำสั่งซื้อถัดไป","Check next "+Math.min(BATCH_SIZE,unchecked.length)+" orders")}</Button>:
          orders.length===0?<p className="text-sm text-slate-600">{t("ยังไม่มีคำสั่งซื้อในรายการที่โหลด","There are no loaded orders to check.")}</p>:
          failed.length===0?<p className="flex items-center gap-2 text-sm font-medium text-brand-deep"><ClipboardCheck className="size-4 shrink-0"/>{t("ตรวจครบคำสั่งซื้อที่โหลดแล้ว","All loaded orders checked")}</p>:null}
        {!!failed.length&&<Button variant="outline" className="min-h-11 whitespace-normal" disabled={busy||disabled} onClick={()=>void checkBatch(failed)}>{t("ลองตรวจรายการที่ไม่สำเร็จ","Retry unavailable checks")}</Button>}
        {checkedAt&&<span className="text-xs text-slate-500">{t("ตรวจล่าสุด","Last checked")} {checkedAt.toLocaleTimeString(lang==="th"?"th-TH":"en-US")}</span>}
      </div>
      <p className="rounded-squircle border border-slate-200 bg-slate-50 p-3 text-xs leading-relaxed text-slate-700">{t("แสดงเฉพาะคำขอของคำสั่งซื้อที่ตรวจสำเร็จในหน้านี้ ไม่ใช่จำนวนคำขอทั้งหมดของร้าน การรับทราบไม่ใช่การยกเลิก คืนเงิน หรือจัดส่งสินค้าจริง","Only successfully checked orders on this page contribute to counts; these are not shop-wide totals. Acknowledgement does not cancel orders, refund payments or arrange physical shipping.")}</p>
      <div aria-live="polite" className="grid grid-cols-2 gap-2 text-sm sm:grid-cols-4">
        {[{label:t("คำสั่งซื้อที่โหลด","Loaded orders"),count:orders.length},
          {label:t("ตรวจสำเร็จ","Checked orders"),count:verified.length},
          {label:t("ยังไม่ตรวจ","Unchecked orders"),count:unchecked.length},
          {label:t("ตรวจไม่ได้","Check unavailable"),count:failed.length}].map(x=><div key={x.label} className="min-w-0 rounded-squircle border p-3"><p className="break-words text-xs text-slate-600">{x.label}</p><p className="mt-1 text-xl font-bold tabular-nums">{x.count}</p></div>)}
      </div>
      {busy&&<p role="status" className="text-sm text-slate-600">{t("กำลังตรวจสถานะคำขอ","Checking request status")}</p>}
      {hasMore&&<p className="text-xs text-slate-600">{t("ยังมีคำสั่งซื้อที่ยังไม่ได้โหลด กดโหลดเพิ่มด้านล่างเพื่อตรวจรายการอื่น","More orders are available. Use Load more below to check additional orders.")}</p>}
    </div>
    {!busy&&verified.length>0&&<div className="space-y-3 rounded-squircle-lg border bg-white p-4 sm:p-5">
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {filters.map(f=><button key={f.value} type="button" aria-pressed={filter===f.value} onClick={()=>setFilter(f.value)} className={"min-h-11 min-w-0 rounded-squircle-sm border px-3 py-2 text-left text-xs focus-visible:outline-2 focus-visible:outline-brand "+(filter===f.value?"border-emerald-200 bg-emerald-50 text-brand-deep":"border-slate-200 text-slate-600 hover:bg-slate-50")}><span className="block break-words">{f.label}</span><span className="mt-1 block text-lg font-semibold tabular-nums">{f.count}</span></button>)}
      </div>
      {displayed.length===0?<p role="status" className="rounded-squircle border border-dashed p-4 text-sm text-slate-600">{t("ไม่พบคำขอที่ตรงตัวกรองในคำสั่งซื้อที่ตรวจสำเร็จแล้ว","No matching requests in the successfully checked orders.")}</p>:
        <div className="divide-y">{displayed.map(({order,item})=><div key={order.id+":"+item.id} className="flex min-w-0 flex-wrap items-start justify-between gap-3 py-4" data-testid="seller-support-case">
          <div className="min-w-0 flex-1 basis-36 space-y-1">
            <div className="flex flex-wrap gap-2 items-center"><p className="min-w-0 break-words font-semibold text-sm">{kindLabel(item.kind)}</p><Badge variant="outline" className={item.status==="requested"?"border-amber-200 bg-amber-50 text-amber-800":"text-slate-600"}>{statusLabel(item.status)}</Badge></div>
            <p className="break-all text-sm font-medium">{order.orderNumber}</p>
            <p className="break-words text-sm text-slate-600">{reasonLabel(item.reason)}</p>
            <p className="text-xs text-slate-500">{new Date(item.updatedAt).toLocaleString(lang==="th"?"th-TH":"en-US")}</p>
          </div>
          <Button asChild variant="outline" className="min-h-11"><Link to={detailHref(order)+"#seller-order-support"}>{t("เปิดคำขอ","Open request")}<ArrowUpRight className="size-4"/></Link></Button>
        </div>)}</div>}
    </div>}
    {!busy&&failed.length>0&&<div role="status" className="space-y-3 rounded-squircle-lg border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
      <p className="flex items-start gap-2 font-medium"><AlertTriangle className="size-5 shrink-0"/>{t("ตรวจสถานะบางรายการไม่ได้ จึงยังไม่ทราบว่ามีคำขอหรือไม่","Some orders could not be checked; their support status is unknown.")}</p>
      <div className="divide-y divide-amber-200">{failed.map(order=><div key={order.id} className="flex flex-wrap items-center justify-between gap-2 py-2"><span className="min-w-0 break-all">{order.orderNumber}</span><Link className="inline-flex min-h-11 items-center gap-1 rounded-squircle-sm font-medium underline focus-visible:outline-2 focus-visible:outline-brand" to={detailHref(order)+"#seller-order-support"}>{t("ดูคำสั่งซื้อ","View order")}<ArrowUpRight className="size-4"/></Link></div>)}</div>
    </div>}
  </section>;
}
