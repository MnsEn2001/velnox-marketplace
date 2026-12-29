import { isCartLinePurchasable } from "@/lib/cart-availability";
import { useId } from "react";
import { ShopFooter } from "@/components/shop/ShopFooter";
import { ShopHeader } from "@/components/shop/ShopHeader";
import { useLanguage } from "@/lib/i18n";
import { Badge } from "@velnox/shared/components/ui/badge";
import { Button } from "@velnox/shared/components/ui/button";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@velnox/shared/components/ui/sheet";
import { Skeleton } from "@velnox/shared/components/ui/skeleton";
import { buyerQaCommerce } from "@velnox/shared/lib/sites";
import { api } from "@velnox/shared/lib/api-routes";
import { useAuth } from "@velnox/shared/hooks/use-auth";
import { useCart } from "@/lib/cart";
import { useTracking } from "@velnox/shared/lib/track";
import { formatBaht, type StoreProduct } from "@velnox/shared/lib/commerce";
import { useAction } from "@velnox/shared/lib/api-routes";
import {
  AlertCircle,
  ArrowLeft,
  Banknote,
  CheckCircle2,
  ChevronDown,
  CreditCard,
  Loader2,
  MapPin,
  QrCode,
  RefreshCw,
  ShieldCheck,
  ShoppingBag,
  Store,
  type LucideIcon,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useLocation } from "react-router";
import {primaryDeliveryPreview,primaryPreviewMessage,type PrimaryDeliveryPreview} from "@/lib/primary-delivery-preview";
import {checkoutAvailable,checkoutOrder,checkoutQuote,checkoutRequest,PrimaryCheckoutError,type PrimaryQuote} from "@/lib/primary-checkout";
import {confirmedTestAmount,stableTestRequest,testPurchaseAvailable,testPurchaseBatch,testPurchaseRequest,repeatTestRequest,terminalTestPurchase,type TestPurchaseBatch} from "@/lib/primary-test-purchase";
import { toast } from "@velnox/shared/lib/flash-toast";

/* ── Types ─────────────────────────────────────────────────────────────── */

interface AddressRow {
  id: string;
  label: string;
  recipientName: string;
  phone: string;
  line1: string;
  line2: string | null;
  subdistrict: string | null;
  district: string | null;
  province: string | null;
  postalCode: string | null;
  country: string;
  latitude: number | null;
  longitude: number | null;
  isDefault: boolean;
  createdAt: number;
}

interface CheckoutItemSummary {
  productId: string;
  variantId: string | null;
  name: string;
  qty: number;
  unit: string;
  price: number;
  imageUrl: string | null;
}

/**
 * The Buy Now display snapshot handed over by the product page.
 *
 * It exists so the checkout summary can render the product/variant the customer
 * actually chose BEFORE any server round-trip. It is display-only: the server
 * reloads the row from Neon and prices the order from there, so a stale or
 * tampered snapshot can never decide what is charged.
 */
interface BuyNowItem {
  id: string;
  productId: string;
  variantId: string | null;
  /** Pre-formatted "Size / Color" label string, same shape as a cart line. */
  variantOptionLabels?: string | null;
  name: string;
  unit: string;
  price: number;
  qty: number;
  stock: number;
  shopId?: string | null;
  shopName?: string | null;
  imageUrl?: string | null;
}

interface CheckoutResult {
  parentOrderId: string;
  parentOrderNumber: string;
  /**
   * The purchase identity: ONE checkout that produced N per-shop fulfillment
   * orders. The payment is taken against THIS, never against one shop's order —
   * otherwise a three-shop cart would be charged for one shop and the other two
   * would expire unpaid. `parentOrderId` stays for back-compat with the existing
   * single-order resume flow.
   */
  checkoutGroupId?: string;
  shopCount?: number;
  orders: Array<{ orderId: string; orderNumber: string; shopId: string; shopName: string; subtotal: number; shippingFee: number; total: number }>;
  total: number;
  itemCount: number;
  priceChanged?: boolean;
  items?: CheckoutItemSummary[];
}

/**
 * The backend's refusals that mean "the price you were shown is no longer the
 * price this cart costs". Each one is answered by fetching a new quote and
 * showing it, never by resubmitting the order.
 */
const QUOTE_FAILURE_CODES = new Set([
  "SHIPPING_QUOTE_REQUIRED",
  "SHIPPING_QUOTE_INVALID",
  "SHIPPING_QUOTE_USED",
  "SHIPPING_QUOTE_EXPIRED",
  "SHIPPING_QUOTE_STALE",
]);

/**
 * The server's delivery price for EXACTLY this cart and this address.
 *
 * Every money field is a decimal STRING computed by the backend (see
 * `backend/lib/shipping.ts`); the page only formats it. There is no client-side
 * total arithmetic anywhere in this flow — a number this page could compute
 * would be a number it could get wrong, and the customer pays the server's.
 */
interface ShippingQuotePayload {
  quoteId: string;
  expiresAt: string;
  expiresInSeconds: number;
  method: string;
  currency: string;
  subtotal: string;
  discount: string;
  shippingTotal: string;
  total: string;
  itemCount: number;
  shops: Array<{
    shopId: string | null;
    shopName: string | null;
    subtotal: string;
    shippingFee: string;
    freeShipping: boolean;
    reason: string;
    method: string;
    itemCount: number;
  }>;
}

interface BuyerDeliveryOption {
  offerId: string; carrierName: string; serviceName: string; fee: string;
  minDays: number; maxDays: number; testOnly: boolean;
}
interface BuyerDeliveryShop {shopId: string; shopName: string; options: BuyerDeliveryOption[]; selectedOfferId: string | null; deliveryAvailable?:boolean;}
type DeliveryOptionsPayload=Omit<ShippingQuotePayload,"quoteId"|"expiresAt"|"total"|"shippingTotal"|"discount"|"shops"> & {
  quoteId:string|null;expiresAt:string|null;total:string|null;shippingTotal:string|null;discount:string|null;
  shops:BuyerDeliveryShop[];testOnly:boolean;
};
export function BuyerDeliverySelector({shops,choices,onChoose,t,disabled,testOnly}:{
  shops:BuyerDeliveryShop[];choices:Record<string,string>;onChoose:(shopId:string,offerId:string)=>void;
  t:(key:string,vars?:Record<string,string|number>)=>string;disabled:boolean;testOnly:boolean;
}){
 const groupId=useId();
 return <div className="min-w-0 space-y-3">
  <h2 className="text-sm font-semibold text-slate-900">{t("checkout.chooseCarrier")}</h2>
  <p className="text-xs leading-5 text-slate-500">{t("checkout.buyerPaysShipping")}</p>
  {testOnly&&<p className="rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800">{t("checkout.shippingTestOnly")}</p>}
  {shops.map(shop=><fieldset key={shop.shopId} className="min-w-0 space-y-1.5" disabled={disabled}>
   <legend className="truncate text-xs font-semibold text-slate-600">{shop.shopName}</legend>
   {shop.deliveryAvailable===false&&<p role="status" className="rounded-lg border border-slate-200 p-3 text-sm text-slate-600">{t("checkout.noRealCarrier")}</p>}
   {shop.options.map(opt=>{
    const checked=choices[shop.shopId]===opt.offerId;
    return <label key={opt.offerId} className={`flex min-w-0 cursor-pointer items-start gap-2.5 rounded-xl border p-3 ${checked?"border-brand bg-brand/5":"border-slate-200 bg-white"}`}>
     <input className="mt-1 size-4 shrink-0 accent-current" type="radio" name={`carrier-${groupId}-${shop.shopId}`} checked={checked} onChange={()=>onChoose(shop.shopId,opt.offerId)}/>
     <span className="min-w-0 flex-1 break-words">
      <span className="block text-sm font-medium text-slate-900">{opt.carrierName} · {opt.serviceName}</span>
      <span className="block text-xs text-slate-500">{t("checkout.deliveryDays",{min:opt.minDays,max:opt.maxDays})}</span>
     </span>
     <span className="shrink-0 text-sm font-semibold tabular-nums text-slate-900">{formatBaht(Number(opt.fee))}</span>
    </label>;
   })}
  </fieldset>)}
 </div>;
}

/**
 * Payment methods are DISCOVERED from the backend — never hardcoded here.
 *
 * The backend only returns a method it currently accepts (test-mode Stripe
 * configured for CARD/PROMPTPAY; the COD flag, which is off by default, for
 * COD), so a method the platform has disabled cannot appear selectable. The
 * server re-checks every request regardless of what this list shows.
 */
type PaymentMethodId = "CARD" | "PROMPTPAY" | "COD";

interface PaymentMethodOption {
  id: PaymentMethodId;
  provider: string;
  /** Selectable right now. A disabled method must never look selectable. */
  enabled: boolean;
  stripePaymentMethodType: string | null;
}

interface PaymentMethodsPayload {
  paymentMethods: PaymentMethodId[];
  methods: PaymentMethodOption[];
  stripe: { configured: boolean; mode: string | null; webhookConfigured: boolean };
  cod: { enabled: boolean; customerSelectable: boolean };
}

const PAYMENT_METHOD_ICONS: Record<string, LucideIcon> = {
  CARD: CreditCard,
  PROMPTPAY: QrCode,
  COD: Banknote,
};

/* ── Helpers ───────────────────────────────────────────────────────────── */

function formatAddress(a: AddressRow): string {
  const parts = [a.line1, a.line2, a.subdistrict, a.district, a.province, a.postalCode].filter(Boolean);
  return parts.join(" · ");
}

function payKey(id: string): string {
  const map: Record<string, string> = { cod: "Cod", promptpay: "Promptpay", transfer: "Transfer", card: "Card", online: "Online" };
  return `checkout.pay${map[id.toLowerCase()] ?? "Cod"}`;
}

/** Address picker card used in the desktop layout and address bottom sheet. */
function AddressPickerCard({ a, active, onClick, t }: {
  a: AddressRow;
  active: boolean;
  onClick: () => void;
  t: (key: string, vars?: Record<string, string | number>) => string;
}) {
  const gps = a.latitude != null && a.longitude != null;
  return (
    <button type="button" onClick={onClick}
      className={`w-full overflow-hidden rounded-xl border-2 p-4 text-left transition-colors ${active ? "border-brand bg-[#F0FDF9]" : "border-slate-200 bg-white hover:border-slate-300"}`}
      aria-pressed={active}
    >
      <div className="flex items-center justify-between gap-2 overflow-hidden">
        <p className="flex min-w-0 items-center gap-2 overflow-hidden text-sm font-semibold text-slate-900">
          {a.label}
          {a.isDefault && <Badge className="rounded-full bg-slate-100 text-slate-500 ring-1 ring-inset ring-slate-600/10 hover:bg-slate-100">{t("checkout.defaultBadge")}</Badge>}
          {!gps && <Badge className="rounded-full bg-amber-50 text-amber-700 ring-1 ring-inset ring-amber-600/15 hover:bg-amber-50">{t("checkout.noGpsBadge")}</Badge>}
        </p>
        <span className={`size-4 shrink-0 rounded-full border-2 ${active ? "border-brand bg-brand" : "border-slate-300 bg-white"}`} />
      </div>
      <p className="mt-1 min-w-0 truncate text-sm leading-5 text-slate-600" title={formatAddress(a)} style={{ overflowWrap: "anywhere" }}>{formatAddress(a)}</p>
      <p className="mt-0.5 min-w-0 truncate text-xs text-slate-400" title={`${a.recipientName} · ${a.phone}`} style={{ overflowWrap: "anywhere" }}>{a.recipientName} · {a.phone}</p>
    </button>
  );
}

/* ── Price summary (server numbers only) ───────────────────────────────── */

/**
 * Renders subtotal → delivery → total from the SERVER quote.
 *
 * Three rules, in order of importance:
 *   1. Nothing here is arithmetic — every figure is `quote.*` formatted.
 *   2. "Free shipping" appears only when a valid quote returned 0.00, and the
 *      reason is shown, so it never looks like a default.
 *   3. While the quote is missing or failed, the total is an em dash with an
 *      actionable retry, never 0 and never the item sum.
 */
function PriceSummary({
  quote,
  status,
  error,
  onRetry,
  itemCount,
  t,
  size = "sm",
  needsCarrier=false,
}: {
  quote: ShippingQuotePayload | null;
  status: "idle" | "loading" | "error";
  error: string | null;
  onRetry: () => void;
  itemCount: number;
  t: (key: string, vars?: Record<string, string | number>) => string;
  size?: "sm" | "lg";
  needsCarrier?: boolean;
}) {
  const rowClass = "flex min-w-0 items-center justify-between gap-2";
  const labelClass = "min-w-0 truncate text-slate-500";
  const valueClass = "shrink-0 tabular-nums text-slate-900";
  const totalClass = size === "lg"
    ? "shrink-0 text-2xl font-bold tabular-nums tracking-tight text-slate-900"
    : "shrink-0 text-lg font-bold tabular-nums tracking-tight text-slate-900";
  const dash = <span className="text-slate-300" aria-hidden="true">—</span>;

  const shippingValue = (() => {
    if (status === "loading" && !quote) {
      return (
        <span className="inline-flex shrink-0 items-center gap-1 text-xs text-slate-400" aria-live="polite">
          <Loader2 className="size-3 animate-spin" />
          {t("checkout.shippingCalculating")}
        </span>
      );
    }
    if (!quote) {
      return (
        <button
          type="button"
          onClick={onRetry}
          className="inline-flex min-h-8 shrink-0 items-center rounded-md px-1 text-xs font-semibold text-brand-deep underline decoration-dotted underline-offset-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/40"
        >
          {status === "error" ? t("checkout.shippingRetry") : needsCarrier ? t("checkout.shippingPickCarrier") : t("checkout.shippingPickAddress")}
        </button>
      );
    }
    if (Number(quote.shippingTotal) === 0) {
      const reason = quote.shops.some((s) => s.reason === "free_shipping_threshold")
        ? t("checkout.shippingFreeThreshold")
        : t("checkout.shippingFree");
      return <span className="shrink-0 text-xs font-semibold text-accent-foreground">{reason}</span>;
    }
    return <span className={valueClass}>{formatBaht(Number(quote.shippingTotal))}</span>;
  })();

  return (
    <div className="space-y-2 text-sm">
      <div className={rowClass}>
        <span className={labelClass}>{t("checkout.itemsCount", { count: itemCount })}</span>
        <span className={valueClass}>{quote ? formatBaht(Number(quote.subtotal)) : dash}</span>
      </div>
      {quote && Number(quote.discount) > 0 && (
        <div className={rowClass}>
          <span className={labelClass}>{t("checkout.discount")}</span>
          <span className="shrink-0 tabular-nums text-accent-foreground">-{formatBaht(Number(quote.discount))}</span>
        </div>
      )}
      <div className={rowClass}>
        <span className={labelClass}>
          {t("checkout.shipping")}
          {quote && quote.shops.length > 1 && (
            <span className="ml-1 text-2xs text-slate-400">{t("checkout.shippingPerShop", { count: quote.shops.length })}</span>
          )}
        </span>
        {shippingValue}
      </div>
      <div className={`${rowClass} border-t border-slate-100 pt-3`}>
        <span className="min-w-0 truncate text-sm font-medium text-slate-600">{t("checkout.total")}</span>
        <span className={totalClass}>{quote ? formatBaht(Number(quote.total)) : dash}</span>
      </div>
      {error && (
        <p role="alert" className="rounded-lg bg-rose-50 px-2.5 py-2 text-2xs leading-4 text-rose-700">
          {error}
        </p>
      )}
    </div>
  );
}

/* ── Main Component ────────────────────────────────────────────────────── */

export default function ShopCheckout(){
 const {user,isLoading}=useAuth();
 if(isLoading)return <div className="min-h-screen bg-background"><ShopHeader/><main className="mx-auto max-w-5xl p-6"><Skeleton className="h-24 rounded-xl"/></main></div>;
 return user?.accountType==="marketplace"?<PrimaryCheckoutPreview key={user.id} owner={user.id}/>:<LegacyShopCheckout/>;
}

function PrimaryCheckoutPreview({owner}:{owner:string}){
 const {t,lang}=useLanguage(),{lines,syncing,mutating,error:cartError}=useCart();
 const tr=(th:string,en:string,my:string)=>lang==="th"?th:lang==="my"?my:en;
 const location=useLocation();
 const nav=(location.state??{}) as {selectedCartItems?:string[];buyNow?:boolean;buyNowProductId?:string;buyNowVariantId?:string|null;buyNowQty?:number;buyNowItem?:BuyNowItem};
 const [addresses,setAddresses]=useState<AddressRow[]|null>(null),[address,setAddress]=useState(""),[addressError,setAddressError]=useState(false),[retry,setRetry]=useState(0);
 const [choice,setChoice]=useState<{key:string;map:Record<string,string>}|null>(null);
 const [answer,setAnswer]=useState<{key:string;signature:string;preview:PrimaryDeliveryPreview}|null>(null);
 const [failure,setFailure]=useState("");
 const [busy,setBusy]=useState(false);
 const [testDelivery,setTestDelivery]=useState(false);
 const [payReady,setPayReady]=useState(false),[acceptTest,setAcceptTest]=useState(false);
 const [quote,setQuote]=useState<{signature:string;value:PrimaryQuote}|null>(null);
 const [payError,setPayError]=useState(""),[payBusy,setPayBusy]=useState(false);
 const payRef=useRef(false);
 const [testReady,setTestReady]=useState(false),[testConsent,setTestConsent]=useState<string|null>(null),[testError,setTestError]=useState("");
 const [terminalTest,setTerminalTest]=useState<{identity:string;batch:TestPurchaseBatch;requestId:string}|null>(null);
 const testRequestRef=useRef<AbortController|null>(null);
 useEffect(()=>()=>testRequestRef.current?.abort(),[]);
 useEffect(()=>{const c=new AbortController();setTestReady(false);if(testDelivery)testPurchaseRequest("status",owner,undefined,c.signal).then(v=>{if(!c.signal.aborted)setTestReady(testPurchaseAvailable(v));}).catch(()=>{});return()=>c.abort();},[testDelivery,retry]);
 const pendingKey="velnox.primary.checkout.pendingQuote."+owner;
 const [pending,setPending]=useState<string|null>(()=>{try{const id=sessionStorage.getItem(pendingKey);return id&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(id)?id:null;}catch{return null;}});
 const remember=(id:string|null)=>{setPending(id);try{if(id)sessionStorage.setItem(pendingKey,id);else sessionStorage.removeItem(pendingKey);}catch{}};

 useEffect(()=>{const c=new AbortController();setPayReady(false);checkoutRequest("status",undefined,c.signal)
  .then(v=>{if(!c.signal.aborted)setPayReady(checkoutAvailable(v));}).catch(()=>{});return()=>c.abort();},[retry]);

 useEffect(()=>{
  const controller=new AbortController();setAddressError(false);setAddresses(null);
  fetch("/api/auth/provisional/commerce/addresses",{credentials:"same-origin",cache:"no-store",redirect:"error",headers:{"X-Velnox-Commerce-Owner":owner},signal:controller.signal})
   .then(async response=>{const value=await response.json();
    if(!response.ok||value?.success!==true||!Array.isArray(value.data?.items))throw Error("Address unavailable");
    if(!controller.signal.aborted){const rows=value.data.items as AddressRow[];setAddresses(rows);setAddress(previous=>rows.some(r=>r.id===previous)?previous:(rows.find(r=>r.isDefault)??rows[0])?.id??"");}
   }).catch(()=>{if(!controller.signal.aborted){setAddresses([]);setAddressError(true);setAddress("");}});
  return()=>controller.abort();
 },[retry]);
 const selected=nav.selectedCartItems?.length?lines.filter(line=>nav.selectedCartItems!.includes(line.id)):lines;
 const buy=nav.buyNow===true&&typeof nav.buyNowProductId==="string";
 const quantity=nav.buyNowQty??nav.buyNowItem?.qty??1;
 const validCart=buy?Number.isSafeInteger(quantity)&&quantity>=1&&quantity<=99:
  !syncing&&!mutating&&!cartError&&selected.length>0&&selected.every(isCartLinePurchasable)&&selected.reduce((sum,line)=>sum+line.qty,0)<=100&&(!nav.selectedCartItems?.length||selected.length===nav.selectedCartItems.length);
 const payload=address&&addresses?.some(a=>a.id===address)&&validCart?(buy?{addressId:address,buyNow:{productId:nav.buyNowProductId,variantId:nav.buyNowVariantId??null,quantity}}:
  {addressId:address,cartItemIds:selected.map(line=>line.id)}):null;
 const key=JSON.stringify([testDelivery,payload,buy?null:selected.map(line=>[line.id,line.qty,line.price])]);
 const choices=choice?.key===key?choice.map:{};
 const signature=JSON.stringify([key,choices]);
 const options=answer?.key===key?answer.preview:null;
 const final=answer?.signature===signature?answer.preview:null;
 useEffect(()=>{
  if(!payload){setBusy(false);setFailure("");return;}
  const controller=new AbortController();
  setBusy(true);setFailure("");
  const timer=setTimeout(()=>{
   const request={method:"POST",headers:{"Content-Type":"application/json","X-Velnox-Commerce-Owner":owner},credentials:"same-origin" as const,cache:"no-store" as const,redirect:"error" as const,
    signal:controller.signal,body:JSON.stringify({...payload,selections:Object.entries(choices).map(([shopId,offerId])=>({shopId,offerId}))})};
   fetch("/api/auth/provisional/commerce/shipping/"+(testDelivery?"test-review":"review"),request)
    .then(async initial=>{
      const first=await initial.json();
      // A previous deployment may not have the optional review endpoint yet.
      // Only an explicit unavailable/unknown route allows strict read-only preview fallback.
      if(!testDelivery&&!controller.signal.aborted&&((initial.status===503&&["MARKETPLACE_NOT_READY","UNAVAILABLE"].includes(first?.error?.code))||(initial.status===404&&first?.error?.code==="NOT_FOUND"))){
        const response=await fetch("/api/auth/provisional/commerce/shipping/quote",request);
        return {response,body:await response.json()};
      }
      return {response:initial,body:first};
    })
    .then(({response,body})=>{
      const preview=response.ok&&body?.data?.owner===owner?primaryDeliveryPreview(body,choices,testDelivery):null;
      if(controller.signal.aborted)return;
      if(!preview){setAnswer(null);setFailure(primaryPreviewMessage(response.status,body?.error?.code));if(body?.error?.code==="OFFER_UNAVAILABLE")setChoice(null);return;}
      setAnswer({key,signature,preview});
    }).catch(()=>{if(!controller.signal.aborted){setAnswer(null);setFailure(primaryPreviewMessage(503));}})
    .finally(()=>{if(!controller.signal.aborted)setBusy(false);});
  },180);
  return()=>{clearTimeout(timer);controller.abort();};
 // The serialized request/selection is the exact preview identity.
 },[signature,retry]);
 const total=final&&!busy&&!failure&&final.total!==null?final:null;
 const payable=quote?.signature===signature&&total&&Date.parse(quote.value.expiresAt)>Date.now()?quote.value:null;
 const makeQuote=async()=>{
  if(testDelivery||payRef.current||pending||!payReady||!acceptTest||!total||!payload)return;
  payRef.current=true;setPayBusy(true);setPayError("");
  try{
    const v=checkoutQuote(await checkoutRequest("quote",{...payload,selections:Object.entries(choices).map(([shopId,offerId])=>({shopId,offerId})),acceptPaymentTestOnly:true}));
    if(!v)throw Error("Quote unavailable");
    setQuote({signature,value:v});
  }catch{setPayError("ไม่สามารถยืนยันราคาได้ กรุณาตรวจสอบค่าจัดส่งแล้วลองใหม่");}
  finally{payRef.current=false;setPayBusy(false);}
 };
 const startPay=async()=>{
  const quoteId=pending??payable?.quoteId;
  if(testDelivery||payRef.current||!payReady||!acceptTest||!quoteId)return;
  payRef.current=true;setPayBusy(true);setPayError("");remember(quoteId);
  try{
    const o=checkoutOrder(await checkoutRequest("start",{quoteId,acceptPaymentTestOnly:true}));
    if(!o)throw Error("Checkout unavailable");
    remember(null);
    if(o.checkoutUrl){window.location.assign(o.checkoutUrl);return;}
    window.location.assign("/checkout/return?batchId="+encodeURIComponent(o.id));
  }catch(e){
    if(e instanceof PrimaryCheckoutError&&["QUOTE_INVALID","QUOTE_CHANGED","OFFER_UNAVAILABLE","STOCK_UNAVAILABLE","CART_CHANGED"].includes(e.code)){remember(null);setQuote(null);setRetry(n=>n+1);setPayError("ข้อมูลราคาเปลี่ยนหรือหมดอายุ กรุณาตรวจสอบยอดใหม่");}
    else setPayError("ยังเปิดการชำระเงินไม่ได้ กรุณาลองรายการเดิมอีกครั้ง ไม่ต้องสร้างคำสั่งซื้อใหม่");
  }
  finally{payRef.current=false;setPayBusy(false);}
 };
 const testAmount=total?.testOnly===true?confirmedTestAmount(total.total):null;
 const testIdentity=JSON.stringify([signature,testAmount]);
 const repeatTestPay=async()=>{
  if(!terminalTest||terminalTest.identity!==testIdentity||!payload||testAmount===null||payRef.current)return;
  const selections=Object.entries(choices).sort(([a],[b])=>a.localeCompare(b)).map(([shopId,offerId])=>({shopId,offerId}));
  const exactPayload="cartItemIds" in payload?{...payload,cartItemIds:[...payload.cartItemIds!].sort()}:payload;
  const c=new AbortController();testRequestRef.current=c;payRef.current=true;setPayBusy(true);setTestError("");
  try{await repeatTestRequest(owner,[exactPayload,selections,testAmount],terminalTest.batch,terminalTest.requestId,c.signal);
   if(!c.signal.aborted){setTerminalTest(null);setTestConsent(null);}
  }catch{if(!c.signal.aborted)setTestError("ยังยืนยันรายการเดิมไม่ได้ กรุณาลองตรวจสอบอีกครั้ง");}
  finally{if(!c.signal.aborted){payRef.current=false;setPayBusy(false);}}
 };
 const startTestPay=async()=>{
  if(!testDelivery||!testReady||testConsent!==testIdentity||payRef.current||pending||!payload||testAmount===null)return;
  const selections=Object.entries(choices).sort(([a],[b])=>a.localeCompare(b)).map(([shopId,offerId])=>({shopId,offerId}));
  const c=new AbortController();testRequestRef.current=c;
  payRef.current=true;setPayBusy(true);setTestError("");
  try{
   const exactPayload="cartItemIds" in payload?{...payload,cartItemIds:[...payload.cartItemIds!].sort()}:payload;
   const requestId=await stableTestRequest(owner,[exactPayload,selections,testAmount]);
   if(c.signal.aborted)return;
   const issued=testPurchaseBatch(await testPurchaseRequest("issue",owner,{...exactPayload,selections,requestId,confirmedAmountSatang:testAmount,confirmSimulation:true},c.signal),undefined,testAmount);
   if(!issued||issued.checkoutUrl!==null)throw Error("Invalid test batch");
   if(c.signal.aborted)return;
   const receipt="/checkout/return?testBatchId="+encodeURIComponent(issued.id);
   if(terminalTestPurchase(issued)){setTerminalTest({identity:testIdentity,batch:issued,requestId});setTestConsent(null);return;}
   if(!["reserved","open"].includes(issued.status)){window.location.assign(receipt);return;}
   const started=testPurchaseBatch(await testPurchaseRequest("start",owner,{batchId:issued.id,confirmSimulation:true},c.signal),issued.id,testAmount);
   if(!started)throw Error("Invalid test session");
   if(!c.signal.aborted)window.location.assign(started.checkoutUrl??receipt);
  }catch{if(!c.signal.aborted)setTestError("ยังเปิดการชำระเงินทดสอบไม่ได้ โปรดลองรายการเดิมอีกครั้ง ระบบจะใช้รหัสเดิม");}
  finally{if(!c.signal.aborted){payRef.current=false;setPayBusy(false);}}
 };
 const displayed=payable?.preview??total;
 // Keep the original order review visible even when the server has no delivery offer.
 // This snapshot is display-only; the server still owns purchase quantity/price/stock.
 const snapshot=nav.buyNowItem;
 const displayLines=buy?(snapshot&&snapshot.productId===nav.buyNowProductId&&(snapshot.variantId??null)===(nav.buyNowVariantId??null)&&Number.isFinite(snapshot.price)&&snapshot.price>=0&&snapshot.qty===quantity?[snapshot]:[]):selected;
 const groups=new Map<string,{name:string;items:typeof displayLines}>();
 // Equal display names are not store identities; unknown IDs remain separate.
 for(const line of displayLines){const shopName=line.shopName||t("checkout.shopPending"),shopKey=line.shopId||line.id;groups.set(shopKey,{name:shopName,items:[...(groups.get(shopKey)?.items??[]),line] as typeof displayLines});}
 const allCarriersChosen=!!options?.shops.length&&options.shops.every(shop=>!!choices[shop.shopId]&&shop.deliveryAvailable!==false);
 const progress=[!!address,!!validCart,allCarriersChosen,!!displayed];
 const progressLabels=[tr("ที่อยู่","Address","လိပ်စာ"),tr("สินค้า","Items","ကုန်ပစ္စည်းများ"),tr("ขนส่ง","Delivery","ပို့ဆောင်မှု"),tr("ตรวจสอบยอด","Review total","စုစုပေါင်း စစ်ဆေးရန်")];
 const shownSubtotal=displayed?Number(displayed.subtotal):options&&!failure?Number(options.subtotal):displayLines.length?displayLines.reduce((sum,line)=>sum+line.price*line.qty,0):null;

 return <div className="min-h-screen bg-background text-slate-900"><ShopHeader/>
  <main className="mx-auto w-full max-w-6xl space-y-4 px-4 py-5 sm:px-6 sm:py-10">
   <div className="flex items-center gap-2"><Button asChild variant="ghost" size="icon"><Link to="/cart" aria-label={t("checkout.backToCart")}><ArrowLeft className="size-4"/></Link></Button><h1 className="text-xl font-bold sm:text-2xl">{t("checkout.title")}</h1></div>
   <ol aria-label={tr("ขั้นตอนชำระเงิน","Checkout progress","ငွေပေးချေမှု အဆင့်များ")} className="grid grid-cols-2 gap-2 rounded-squircle-lg border bg-card p-3 sm:grid-cols-4">{progress.map((done,i)=><li key={i} className={`flex min-w-0 items-center gap-2 rounded-squircle-sm p-2 text-xs font-medium ${done?"bg-accent text-brand-strong":"bg-secondary text-muted-foreground"}`}><span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-white text-slate-700">{i+1}</span><span>{progressLabels[i]}{done&&<span className="sr-only"> · {tr("พร้อม","Ready","အဆင်သင့်")}</span>}</span></li>)}</ol>
   <p className="rounded-squircle-lg border bg-white p-3 text-sm text-muted-foreground">{tr("เลือกราคาขนส่งสำหรับแต่ละร้าน และตรวจยอดชำระรวมครั้งเดียวก่อนยืนยัน","Choose delivery for each shop and review one combined payment before confirming.","ဆိုင်တစ်ခုချင်း ပို့ဆောင်မှုရွေးပြီး တစ်ကြိမ်တည်း စုစုပေါင်းငွေပေးချေမှု စစ်ဆေးပါ။")}</p>
   <div className="grid min-w-0 gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
    <div className="space-y-4">
     <section className="min-w-0 rounded-xl border border-slate-200 bg-white p-4">
      <h2 className="mb-3 flex items-center gap-2 font-semibold"><MapPin className="size-4 text-brand"/>{t("checkout.compactAddress")}</h2>
      {addresses===null?<Skeleton className="h-20 rounded-xl"/>:addressError?<><p role="alert">{t("checkout.addressLoadFailed")}</p><Button variant="outline" onClick={()=>setRetry(n=>n+1)}>{t("common.retry")}</Button></>:
       addresses.length===0?<Link className="text-brand underline" to="/addresses">{t("checkout.addAddress")}</Link>:
       <fieldset className="space-y-2">{addresses.map(a=><label key={a.id} className="flex cursor-pointer items-start gap-3 rounded-lg border p-3"><input className="mt-1" type="radio" name="primary-address" checked={a.id===address} disabled={payBusy||!!pending} onChange={()=>{setQuote(null);setAddress(a.id);}}/><span className="min-w-0 break-words"><span className="block font-medium">{a.recipientName} · {a.phone}</span><span className="text-sm text-slate-600">{formatAddress(a)}</span></span></label>)}</fieldset>}
     </section>
     <section className="rounded-xl border border-slate-200 bg-white p-4"><h2 className="mb-3 font-semibold"><ShoppingBag className="mr-2 inline size-4"/>รายการสินค้า</h2>
      {syncing&&!buy?<Skeleton className="h-20 rounded-lg"/>:!validCart?<Link className="text-brand underline" to="/cart">กลับไปตรวจสอบสินค้าในตะกร้า</Link>:displayLines.length? <div className="space-y-4">{[...groups].map(([shopKey,group])=><div key={shopKey} className="rounded-lg border border-slate-200">
        <div className="flex items-center gap-2 border-b border-slate-100 px-3 py-2 text-sm font-semibold"><Store className="size-4 shrink-0 text-brand"/><span className="min-w-0 break-words">{group.name}</span></div>
        {group.items.map(line=><div key={line.id} className="flex min-w-0 items-start gap-3 border-b border-slate-100 p-3 last:border-0">
          {line.imageUrl?<img src={line.imageUrl} alt={line.name} className="size-12 shrink-0 rounded-md border border-slate-100 object-cover" loading="lazy"/>:<span className="flex size-12 shrink-0 items-center justify-center rounded-md bg-slate-50"><ShoppingBag className="size-4 text-slate-400"/></span>}
          <div className="min-w-0 flex-1"><p className="break-words text-sm font-medium">{line.name}</p>{line.variantOptionLabels&&<p className="mt-1 break-words text-xs text-slate-500">{line.variantOptionLabels}</p>}<div className="mt-1 flex flex-wrap items-center justify-between gap-2 text-sm"><span>{formatBaht(line.price)}</span><span className="text-slate-500">× {line.qty}</span></div></div>
        </div>)}
       </div>)}</div>:<p className="text-sm text-slate-500">{buy?"สินค้าที่เลือกซื้อ × "+quantity:t("checkout.emptyTitle")}</p>}
     </section>
     <section className="min-w-0 rounded-xl border border-slate-200 bg-white p-4">
      <label className="mb-3 flex items-start gap-2 text-sm"><input type="checkbox" checked={testDelivery} disabled={payBusy||!!pending} onChange={e=>{setTestDelivery(e.target.checked);setChoice(null);setQuote(null);setAcceptTest(false);setTestConsent(null);setTestError("");}}/>ใช้ค่าขนส่งจำลองเพื่อทดสอบเท่านั้น (ไม่ส่งสินค้าจริง)</label>
      {options?<BuyerDeliverySelector shops={options.shops} choices={choices} onChoose={(shopId,offerId)=>{setQuote(null);setChoice({key,map:{...choices,[shopId]:offerId}})}} t={t} disabled={busy||payBusy||!!pending} testOnly={testDelivery}/>:<h2 className="font-semibold">{t("checkout.chooseCarrier")}</h2>}
      {options?.shops.some(shop=>shop.deliveryAvailable===false)&&!busy&&<Button variant="outline" onClick={()=>setRetry(n=>n+1)}>{t("common.retry")}</Button>}
      {busy&&<p role="status" className="mt-2 flex gap-2 text-sm text-slate-600"><Loader2 className="size-4 animate-spin"/>กำลังตรวจสอบค่าจัดส่ง</p>}
      {failure&&<div role="alert" className="mt-2 space-y-2 text-sm text-rose-700"><p>{failure}</p><Button variant="outline" onClick={()=>setRetry(n=>n+1)}>{t("common.retry")}</Button></div>}
      {!payload&&!failure&&<p className="mt-2 text-sm text-slate-500">เลือกที่อยู่และสินค้าที่ต้องการก่อนตรวจสอบค่าจัดส่ง</p>}
     </section>
    </div>
    <section className="self-start rounded-squircle-lg border border-slate-200 bg-white p-4 lg:sticky lg:top-32"><h2 className="mb-3 font-semibold">{t("checkout.orderSummary")}</h2>
     <dl className="space-y-2 text-sm">
      <div className="flex justify-between gap-3"><dt>{t("checkout.subtotal")}</dt><dd>{shownSubtotal===null?"—":formatBaht(shownSubtotal)}</dd></div>
      {!displayed&&<p className="text-xs text-slate-500">{options&&!failure?"ยอดสินค้าจากระบบ ยังไม่ได้เลือกขนส่งครบ":"ราคาสินค้าเบื้องต้นจากหน้าสินค้า ยังไม่ใช่ยอดชำระจริง"}</p>}
      <div className="flex justify-between gap-3"><dt>ค่าส่ง</dt><dd>{displayed?formatBaht(Number(displayed.shippingTotal)):"—"}</dd></div>
      {displayed&&<div className="flex justify-between gap-3"><dt>ส่วนลดจากการปัดเศษ</dt><dd>{formatBaht(Number(displayed.discount))}</dd></div>}
      <div className="flex justify-between gap-3 border-t pt-2 text-base font-bold"><dt>{t("checkout.total")}</dt><dd>{displayed?formatBaht(Number(displayed.total)):"—"}</dd></div>
     </dl>
     {!displayed&&<p className="mt-2 text-sm text-slate-500">เลือกขนส่งครบทุกร้านเพื่อดูยอดรวม</p>}
     {testDelivery&&testReady&&!pending?<><p className="my-4 rounded-lg bg-amber-50 p-3 text-sm text-amber-900">ขนส่งจำลองและชำระเงินผ่าน Stripe Sandbox เท่านั้น ไม่ตัดเงินจริง ไม่จัดส่งสินค้า ไม่จองสต็อก</p>
      {terminalTest?.identity===testIdentity?<div className="space-y-2"><p className="text-sm">รายการทดสอบเดิมสิ้นสุดแล้ว: {terminalTest.batch.status==="paid"?"ชำระเงินทดสอบสำเร็จ":terminalTest.batch.status==="expired"?"หมดอายุ":"ไม่สำเร็จ"}</p><Link className="text-sm underline" to={"/checkout/return?testBatchId="+terminalTest.batch.id}>ดูสถานะรายการเดิม</Link><Button className="w-full min-h-11" disabled={payBusy} onClick={repeatTestPay}>เริ่มรายการทดสอบใหม่</Button></div>:<>
      <label className="mb-3 flex items-start gap-2 text-sm"><input type="checkbox" checked={testConsent===testIdentity} disabled={payBusy||testAmount===null} onChange={e=>setTestConsent(e.target.checked?testIdentity:null)}/>ฉันยืนยันยอดชำระเงินทดสอบและเข้าใจว่าจะไม่จัดส่งสินค้าจริง</label>
      <Button className="w-full min-h-11" disabled={payBusy||testAmount===null||testConsent!==testIdentity} onClick={startTestPay}>ชำระเงินทดสอบ (ไม่จัดส่งจริง)</Button></>}
      {testError&&<p role="alert" className="mt-2 text-sm text-rose-700">{testError}</p>}
      </>:payReady&&!testDelivery?<><p className="my-4 rounded-lg bg-amber-50 p-3 text-sm text-amber-900">จำลองการชำระเงินด้วย Stripe Sandbox เท่านั้น ไม่ตัดเงินจริง</p>
      <label className="flex items-start gap-2 text-sm mb-3"><input type="checkbox" checked={acceptTest} disabled={payBusy} onChange={e=>setAcceptTest(e.target.checked)}/>ฉันเข้าใจว่าเป็นการชำระเงินทดสอบ</label>
      {(pending||payable)?<><p className="text-sm mb-2">{pending?"มีรายการที่ยังรอตรวจสอบ กรุณาดำเนินการรายการเดิม":"ตรวจสอบยอดรวมจากระบบก่อนยืนยันคำสั่งซื้อ"}</p><Button className="w-full min-h-11" disabled={payBusy||!acceptTest} onClick={startPay}>{pending?"ดำเนินการรายการเดิม":"ยืนยันและชำระเงินทดสอบ"}</Button></>:<Button className="w-full min-h-11" disabled={payBusy||!acceptTest||!total} onClick={makeQuote}>ตรวจสอบยอดก่อนสั่งซื้อ</Button>}
      {payError&&<p role="alert" className="text-sm text-rose-700 mt-2">{payError}</p>}
      </>:<><p className="my-4 rounded-lg bg-amber-50 p-3 text-sm text-amber-900">{testDelivery?"ยอดค่าขนส่งจำลอง ไม่ใช่ราคาใช้งานจริง ยังไม่เปิดชำระเงินด้วยเรตทดสอบ":"ยอดนี้เป็นการตรวจสอบเบื้องต้น ยังไม่จองสต็อก สร้างคำสั่งซื้อ หรือเปิดชำระเงิน"}</p>
     <Button disabled className="w-full min-h-11">ระบบชำระเงินยังไม่พร้อม</Button></>}
    </section>
   </div>
  </main><ShopFooter/></div>;
}

function LegacyShopCheckout() {
  const { t } = useLanguage();
  const { user, isAuthenticated, isLoading: authLoading } = useAuth();
  const { lines, total, count, clear, reload, syncing } = useCart();
  const location = useLocation();
  const navState = (location.state ?? {}) as {
    selectedCartItems?: string[];
    buyNow?: boolean;
    buyNowProductId?: string;
    buyNowVariantId?: string | null;
    buyNowQty?: number;
    buyNowItem?: BuyNowItem | null;
  };
  const myAddresses = useAction(api.customer.myAddresses);
  const checkoutAction = useAction(api.customer.checkoutAction);
  const createStripeCheckout = useAction(api.stripe.createStripeCheckoutAction);
  const fetchPaymentMethods = useAction(api.payments.methods);
  const { track } = useTracking();

  const [addresses, setAddresses] = useState<AddressRow[] | null>(null);
  const [addressError, setAddressError] = useState(false);
  const [addressSheetOpen, setAddressSheetOpen] = useState(false);
  const [selectedAddressId, setSelectedAddressId] = useState<string | null>(null);
  const [paymentMethod, setPaymentMethod] = useState("");
  const [methodOptions, setMethodOptions] = useState<PaymentMethodOption[] | null>(null);
  /** `test` or `live`; shown only so a sandbox charge is never mistaken for a sale. */
  const [stripeMode, setStripeMode] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [result, setResult] = useState<CheckoutResult | null>(null);
  /**
   * Set when the ORDER exists but its Stripe Checkout Session could not be
   * opened. It is deliberately not an error-only state: the purchase is intact
   * and resumable, so the customer gets a retry instead of a dead end.
   */
  const [paymentStartError, setPaymentStartError] = useState<{ orderId: string; orderNumber: string; method: string; message: string } | null>(null);
  const [productsExpanded, setProductsExpanded] = useState(false);

  const requestIdRef = useRef<string | null>(null);
  /**
   * First-click-wins guard. `submitting` re-renders the buttons as disabled, but
   * two clicks in the same tick would both read the pre-update state, so the
   * synchronous ref is what actually makes one press = one order.
   */
  const submitRef = useRef(false);
  useEffect(() => {
    if (!requestIdRef.current) requestIdRef.current = crypto.randomUUID();
  }, []);

  // Coming BACK from Stripe (browser Back / bfcache restore) must not leave the
  // button stuck in "preparing": the ref survives the restore, so it is cleared
  // on `pageshow`. Re-pressing is safe — the same request id replays the same
  // order and the same Checkout Session instead of creating new ones.
  useEffect(() => {
    const restore = () => {
      submitRef.current = false;
      setSubmitting(false);
    };
    window.addEventListener("pageshow", restore);
    return () => window.removeEventListener("pageshow", restore);
  }, []);

  // Ask the backend which methods are actually usable. The answer also decides
  // the initial selection, so the form never starts on a disabled method (it
  // previously defaulted to COD, which the platform does not accept).
  useEffect(() => {
    let cancelled = false;
    fetchPaymentMethods()
      .then((res: PaymentMethodsPayload) => {
        if (cancelled) return;
        const options = Array.isArray(res?.methods) ? res.methods : [];
        setMethodOptions(options);
        setStripeMode(typeof res?.stripe?.mode === "string" ? res.stripe.mode : null);
        const firstEnabled = options.find((m) => m.enabled);
        setPaymentMethod((prev) =>
          prev && options.some((m) => m.id === prev && m.enabled) ? prev : (firstEnabled?.id ?? ""),
        );
      })
      .catch(() => {
        if (!cancelled) setMethodOptions([]);
      });
    return () => { cancelled = true; };
  }, [fetchPaymentMethods]);

  const loadAddresses = useCallback(async () => {
    try {
      const rows = (await myAddresses()) as unknown as AddressRow[];
      setAddresses(rows);
      setAddressError(false);
      const def = rows.find((a) => a.isDefault) ?? rows[0];
      setSelectedAddressId((prev) => prev ?? def?.id ?? null);
    } catch (err) {
      console.error("Load addresses error:", err);
      setAddresses([]);
      setAddressError(true);
    }
  }, [myAddresses]);

  useEffect(() => {
    if (isAuthenticated && addresses === null) void loadAddresses();
  }, [isAuthenticated, addresses, loadAddresses]);

  const selectedAddress = useMemo(() => addresses?.find((a) => a.id === selectedAddressId) ?? null, [addresses, selectedAddressId]);
  const hasGps = selectedAddress?.latitude != null && selectedAddress.longitude != null;

  const checkoutLines = useMemo(() => {
    // Buy Now renders the selection the product page sent, never a cart line:
    // the quantity here is the one the customer chose, and the cart is not part
    // of this purchase at all.
    if (navState.buyNow && navState.buyNowProductId) {
      if (navState.buyNowItem) {
        const item = navState.buyNowItem;
        return [
          {
            id: item.id,
            productId: item.productId,
            variantId: item.variantId,
            variantOptionLabels: item.variantOptionLabels ?? undefined,
            name: item.name,
            unit: item.unit,
            price: item.price,
            qty: Math.max(1, Number(navState.buyNowQty) || item.qty || 1),
            stock: item.stock,
            shopName: item.shopName ?? undefined,
            imageUrl: item.imageUrl ?? undefined,
          },
        ];
      }
      // Legacy hand-off (older link with no snapshot): fall back to the matching
      // cart line, but the quantity sent to the server is still `buyNowQty`.
      return lines
        .filter((l) => {
          if (l.productId !== navState.buyNowProductId) return false;
          if (navState.buyNowVariantId != null) return l.variantId === navState.buyNowVariantId;
          return l.variantId == null;
        })
        .map((l) => ({ ...l, qty: Math.max(1, Number(navState.buyNowQty) || l.qty) }));
    }
    if (navState.selectedCartItems && navState.selectedCartItems.length > 0) {
      return lines.filter((l) => navState.selectedCartItems!.includes(l.id));
    }
    return lines;
  }, [lines, navState]);

  const checkoutTotal = useMemo(() => checkoutLines.reduce((s, l) => s + l.qty * l.price, 0), [checkoutLines]);
  const checkoutCount = useMemo(() => checkoutLines.reduce((s, l) => s + l.qty, 0), [checkoutLines]);

  /* ── Delivery quote: the ONLY source of shipping and of the payable total ──
   *
   * The page used to print "free shipping" and post an order with shipping 0.
   * Now every number the customer is asked to pay comes back from the server,
   * and the quote id travels with the order so checkout can redeem it. The
   * quote is re-requested whenever the address or the selected lines change
   * (fingerprint mismatch would otherwise be refused at submit), and it is
   * refreshed automatically when it expires.
   */
  const shippingQuoteAction = useAction(api.customer.shippingQuoteAction);
  const [quote, setQuote] = useState<ShippingQuotePayload | null>(null);
  const [deliveryOptions,setDeliveryOptions]=useState<{context:string;payload:DeliveryOptionsPayload}|null>(null);
  const [deliveryChoices,setDeliveryChoices]=useState<{context:string;values:Record<string,string>}|null>(null);
  const [confirmedSignature,setConfirmedSignature]=useState("");
  const [quoteStatus, setQuoteStatus] = useState<"idle" | "loading" | "error">("idle");
  const [quoteError, setQuoteError] = useState<string | null>(null);
  const [quoteNonce, setQuoteNonce] = useState(0);
  const quoteSeq = useRef(0);

  const buyNowQuantity = Math.max(1, Number(navState.buyNowQty) || checkoutLines[0]?.qty || 1);

  const quoteRequest = useMemo(() => {
    if (!selectedAddressId || checkoutLines.length === 0) return null;
    if (navState.buyNow && navState.buyNowProductId) {
      return {
        addressId: selectedAddressId,
        buyNow: {
          productId: navState.buyNowProductId,
          variantId: navState.buyNowVariantId ?? null,
          quantity: buyNowQuantity,
        },
      } as Record<string, unknown>;
    }
    if (navState.selectedCartItems && navState.selectedCartItems.length > 0) {
      return { addressId: selectedAddressId, cartItemIds: navState.selectedCartItems } as Record<string, unknown>;
    }
    return { addressId: selectedAddressId } as Record<string, unknown>;
  }, [selectedAddressId, navState.buyNow, navState.buyNowProductId, navState.buyNowVariantId, navState.selectedCartItems, checkoutLines.length, buyNowQuantity]);

  // Stable identity for "the same request": re-quote when the address, the
  // selected lines or their quantities/prices change — not on every render.
  const deliveryContext = useMemo(
    () => JSON.stringify([quoteRequest, checkoutLines.map((l) => [l.id, l.qty, l.price])]),
    [quoteRequest, checkoutLines],
  );
  const choices=deliveryChoices?.context===deliveryContext?deliveryChoices.values:{};
  const selections=Object.entries(choices).sort(([a],[b])=>a.localeCompare(b)).map(([shopId,offerId])=>({shopId,offerId}));
  const quoteSignature=JSON.stringify([deliveryContext,selections]);
  const options=deliveryOptions?.context===deliveryContext?deliveryOptions.payload:null;
  const chooseCarrier=(shopId:string,offerId:string)=>{
    setDeliveryChoices({context:deliveryContext,values:{...choices,[shopId]:offerId}});
    setQuote(null);setConfirmedSignature("");setQuoteStatus("loading");
  };

  const shippingQuoteRef = useRef(shippingQuoteAction);
  shippingQuoteRef.current = shippingQuoteAction;
  const tRef = useRef(t);
  tRef.current = t;

  useEffect(() => {
    if (!quoteRequest) {
      ++quoteSeq.current;
      setDeliveryOptions(null);setConfirmedSignature("");
      setQuote(null);
      setQuoteStatus("idle");
      setQuoteError(null);
      return;
    }
    const seq = ++quoteSeq.current;
    setQuote(null);setConfirmedSignature("");
    setQuoteStatus("loading");
    setQuoteError(null);
    // Small debounce: changing quantity on the cart screen or tapping through
    // addresses must not fire a request per keystroke.
    const timer = setTimeout(() => {
      // Read through refs: the action and translator are rebuilt on render, and
      // depending on them directly would re-run this effect (and re-quote) on
      // every render.
      shippingQuoteRef.current({...quoteRequest,selections})
        .then((res: unknown) => {
          if (seq !== quoteSeq.current) return;
          const payload=res as DeliveryOptionsPayload;
          if(!payload||payload.method!=="buyer_selected_carrier"||!Array.isArray(payload.shops)||!payload.shops.length
            ||payload.shops.some(shop=>!Array.isArray(shop.options)||!shop.options.length)){
            setQuote(null);setDeliveryOptions(null);setQuoteStatus("error");setQuoteError(tRef.current("checkout.shippingUnavailable"));
            return;
          }
          setDeliveryOptions({context:deliveryContext,payload});
          const complete=payload.shops.every(shop=>Boolean(choices[shop.shopId])&&shop.selectedOfferId===choices[shop.shopId]);
          if(complete&&typeof payload.quoteId==="string"&&payload.expiresAt&&typeof payload.total==="string"&&typeof payload.shippingTotal==="string"&&typeof payload.discount==="string"){
            setQuote(payload as unknown as ShippingQuotePayload);setConfirmedSignature(quoteSignature);
          }else{setQuote(null);setConfirmedSignature("");}
          setQuoteStatus("idle");
        })
        .catch((err: unknown) => {
          if (seq !== quoteSeq.current) return;
          setQuote(null);setConfirmedSignature("");
          if(selections.length){setDeliveryChoices(null);setDeliveryOptions(null);}
          setQuoteStatus("error");
          setQuoteError(
            err instanceof Error && err.message ? err.message : tRef.current("checkout.shippingUnavailable"),
          );
        });
    }, 180);
    return () => {clearTimeout(timer);if(quoteSeq.current===seq)++quoteSeq.current;};
  }, [quoteSignature, quoteNonce]);

  // Refresh shortly BEFORE expiry, so a customer who keeps the tab open pays the
  // fee the server currently holds instead of discovering an expired quote at
  // submit.
  useEffect(() => {
    if (!quote) return;
    const msLeft = new Date(quote.expiresAt).getTime() - Date.now();
    const timer = setTimeout(() => setQuoteNonce((n) => n + 1), Math.max(0, msLeft - 2000));
    return () => clearTimeout(timer);
  }, [quote]);

  const quoteReady = quote !== null && quoteStatus === "idle" && confirmedSignature===quoteSignature;
  const payableQuote=quoteReady?quote:null;

  const refreshQuote = useCallback(() => setQuoteNonce((n) => n + 1), []);

  const enabledMethods = useMemo(() => (methodOptions ?? []).filter((m) => m.enabled), [methodOptions]);
  const disabledMethods = useMemo(() => (methodOptions ?? []).filter((m) => !m.enabled), [methodOptions]);
  const isStripeMethod = paymentMethod === "CARD" || paymentMethod === "PROMPTPAY";

  const grouped = useMemo(() => {
    const map = new Map<string, typeof checkoutLines>();
    for (const line of checkoutLines) {
      const key = line.shopName ?? t("wishlist.defaultShop");
      const list = map.get(key) ?? [];
      list.push(line);
      map.set(key, list);
    }
    return Array.from(map.entries());
  }, [checkoutLines, t]);

  const checkoutTracked = useRef(false);
  useEffect(() => {
    if (checkoutTracked.current || checkoutCount === 0) return;
    checkoutTracked.current = true;
    track("CHECKOUT_START", { value: `${t("checkout.itemsCount", { count: checkoutCount })}`, context: { itemCount: checkoutCount, total: checkoutTotal } });
  }, [checkoutCount]);

  /**
   * Open (or reuse) the Stripe Checkout Session for an order and return its URL.
   *
   * The order id, the customer's OWN method and the idempotency key all travel
   * to the backend, which re-validates the method server-side and reuses an
   * already-open session rather than opening a second one. An answer without a
   * usable URL throws, so a missing URL can never become a navigation to
   * `undefined`.
   *
   * `requestKey` is per attempt: a retry after a failed attempt must use a fresh
   * key, because the first attempt already claimed the old one in
   * `checkout_requests` and a replay of an unfinished claim is answered with 409
   * by design. Duplicate sessions are still impossible — the backend keeps at
   * most one active Stripe payment per order.
   */
  const openStripeSession = async (
    target: { checkoutGroupId?: string; orderId: string },
    method: string,
    requestKey: string,
  ): Promise<string> => {
    // ONE charge for the WHOLE purchase. `checkoutGroupId` is what makes a
    // multi-shop cart a single Stripe session whose amount covers every shop's
    // order; the backend re-derives that total server-side and settles the group
    // from the verified webhook. The `orderId` form is kept for a single-shop
    // purchase and for resuming one specific order.
    const res = (await createStripeCheckout({
      ...(target.checkoutGroupId
        ? { checkoutGroupId: target.checkoutGroupId }
        : { orderId: target.orderId }),
      method,
      requestKey,
      returnPath: `/orders?order=${target.orderId}`,
    })) as unknown as { url?: string | null };
    const url = res?.url;
    if (typeof url !== "string" || url.trim() === "") {
      throw new Error(t("checkout.payStartFailed"));
    }
    return url;
  };

  const handleSubmit = async () => {
    // One press = one order. Checked before any await, so a double click in the
    // same tick cannot reach `checkoutAction()` twice.
    if (submitRef.current) return;
    if (!selectedAddressId) { toast.error(t("checkout.selectAddress")); return; }
    if (!hasGps) { toast.error(t("checkout.gpsRequired")); return; }
    if (!paymentMethod) { toast.error(t("paymentMethods.unavailable")); return; }
    // No quote, no order. The server requires it (428) and the customer must
    // have SEEN the delivery charge before being asked to pay it.
    if (!quoteReady || !quote) { toast.error(t("checkout.shippingQuoteRequired")); return; }
    if(buyerQaCommerce||options?.testOnly){toast.error(t("checkout.shippingTestOnly"));return;}

    submitRef.current = true;
    setSubmitting(true);
    setPaymentStartError(null);

    // Snapshot the rail the customer chose. Nothing below may re-read it: the
    // method that reached the order and the method sent to Stripe must be the
    // same one, and PromptPay must never fall back to card.
    const chosenMethod = paymentMethod;
    const stripeFlow = chosenMethod === "CARD" || chosenMethod === "PROMPTPAY";
    const isSelectiveCheckout =
      (navState.selectedCartItems && navState.selectedCartItems.length > 0) || navState.buyNow;

    let order: CheckoutResult | null = null;
    let redirectUrl: string | null = null;

    try {
      const checkoutPayload: Record<string, unknown> = {
        addressId: selectedAddressId,
        paymentMethod: chosenMethod,
        // The redeemed quote: it is the ONLY thing that carries the amount the
        // server agreed to charge. No total, subtotal or shipping fee is ever
        // sent from this page.
        shippingQuoteId: quote.quoteId,
        requestId: requestIdRef.current ?? crypto.randomUUID(),
      };
      if (navState.buyNow && navState.buyNowProductId) {
        // Exactly one product, exactly the chosen quantity. The server re-reads
        // the product/variant and prices it; no cart item, no price, and no
        // client-side total is sent, and the cart is left untouched.
        if (checkoutLines.length === 0) {
          submitRef.current = false;
          setSubmitting(false);
          toast.error(t("checkout.failed"));
          return;
        }
        checkoutPayload.buyNow = {
          productId: navState.buyNowProductId,
          variantId: navState.buyNowVariantId ?? null,
          quantity: Math.max(1, Number(navState.buyNowQty) || checkoutLines[0]!.qty || 1),
        };
      } else if (navState.selectedCartItems && navState.selectedCartItems.length > 0) {
        checkoutPayload.cartItemIds = navState.selectedCartItems;
      }

      order = (await checkoutAction(checkoutPayload)) as unknown as CheckoutResult;

      // The order consumed its cart items server-side, so refresh the local copy
      // immediately — the customer must see the true cart whether the payment
      // step succeeds or fails.
      if (isSelectiveCheckout) { reload(); } else { clear(); }
      // NOTE: a Buy Now order consumed no cart row (the server never touched the
      // cart), so `reload()` above only re-reads the real cart.

      if (stripeFlow) {
        // Order → Checkout Session → THIS tab, with no screen in between. A
        // "คำสั่งซื้อสำเร็จ" page here would announce a completed purchase before
        // the payment page was even shown, and would make a second press
        // necessary to reach Stripe.
        redirectUrl = await openStripeSession(
          { checkoutGroupId: order.checkoutGroupId, orderId: order.parentOrderId },
          chosenMethod,
          requestIdRef.current ?? crypto.randomUUID(),
        );
      } else {
        setResult(order);
        if (order.priceChanged) { toast.warning(t("checkout.priceChanged")); } else { toast.success(t("checkout.success")); }
      }
    } catch (err) {
      console.error("Checkout error:", err);
      const errorCode =
        err && typeof err === "object" && "code" in err ? String((err as { code?: unknown }).code ?? "") : "";
      // A quote that went stale between render and submit is the ONE failure
      // this page can repair by itself — but it must re-price and show the new
      // total, never silently retry the charge at a different amount.
      if (QUOTE_FAILURE_CODES.has(errorCode)) {
        setQuote(null);
        setQuoteStatus("loading");
        setQuoteNonce((n) => n + 1);
        toast.error(t("checkout.shippingQuoteRefresh"));
        return;
      }
      const message = err instanceof Error ? err.message : t("checkout.failed");
      if (order && stripeFlow) {
        // The order WAS created: the purchase stands, only the payment page
        // could not be opened. Surface it as resumable, never as a failed sale.
        setPaymentStartError({
          orderId: order.parentOrderId,
          orderNumber: order.parentOrderNumber,
          method: chosenMethod,
          message,
        });
      }
      toast.error(message);
      reload();
    } finally {
      // Keep the button disabled while the browser navigates away; a failed
      // attempt must allow another press.
      if (!redirectUrl) {
        setSubmitting(false);
        submitRef.current = false;
      }
    }

    // Current-tab navigation: never `window.open`, never a new tab.
    if (redirectUrl) window.location.assign(redirectUrl);
  };

  /** Retry the payment step for the order this page already created. */
  const handleRetryPayment = async () => {
    const pending = paymentStartError;
    if (!pending || submitRef.current) return;
    submitRef.current = true;
    setSubmitting(true);
    let redirectUrl: string | null = null;
    try {
      // Fresh key (see `openStripeSession`): the previous attempt's claim must
      // not block the retry, and the backend still allows one active session.
      redirectUrl = await openStripeSession(
        { orderId: pending.orderId },
        pending.method,
        crypto.randomUUID(),
      );
    } catch (err) {
      const message = err instanceof Error ? err.message : t("checkout.payStartFailed");
      setPaymentStartError({ ...pending, message });
      toast.error(message);
    } finally {
      if (!redirectUrl) {
        setSubmitting(false);
        submitRef.current = false;
      }
    }
    if (redirectUrl) window.location.assign(redirectUrl);
  };

  // ── Products for mobile compact list ────────────────────────────────────
  const MOBILE_PRODUCT_LIMIT = 3;
  const visibleMobileLines = productsExpanded ? checkoutLines : checkoutLines.slice(0, MOBILE_PRODUCT_LIMIT);
  const hiddenMobileCount = checkoutLines.length - MOBILE_PRODUCT_LIMIT;

  // ═══════════════════════════════════════════════════════════════════════
  // Success screen
  // ═══════════════════════════════════════════════════════════════════════
  if (result) {
    return (
      <div className="min-h-screen bg-background text-slate-900">
        <ShopHeader />
        <main className="mx-auto w-full max-w-2xl px-4 py-14 sm:px-6">
          <div className="flex flex-col items-center text-center">
            <span className="flex size-16 items-center justify-center rounded-full bg-accent">
              <CheckCircle2 className="size-8 text-brand" />
            </span>
            <h1 className="mt-5 text-2xl font-bold tracking-tight text-slate-900">{t("checkout.successTitle")}</h1>
            <p className="mt-2 text-sm text-slate-500">{t("checkout.successDesc")}</p>
          </div>
          <div className="mt-8 rounded-2xl border border-slate-200 bg-white p-6">
            <div className="flex items-center justify-between">
              <p className="text-sm text-slate-500">{t("checkout.orderNo")}</p>
              <p className="font-mono text-sm font-semibold text-slate-900">{result.parentOrderNumber}</p>
            </div>
            <div className="mt-3 flex items-center justify-between">
              <p className="text-sm text-slate-500">{t("checkout.totalItems", { count: result.itemCount })}</p>
              <p className="text-xl font-bold tabular-nums tracking-tight text-slate-900">{formatBaht(result.total)}</p>
            </div>
            <div className="mt-5 space-y-2 border-t border-slate-100 pt-5">
              {result.orders.map((o) => (
                <div key={o.orderId} className="flex min-w-0 items-center justify-between gap-3 text-sm">
                  <span className="flex min-w-0 items-center gap-1.5 text-slate-600">
                    <Store className="size-3.5 shrink-0 text-brand" />
                    <span className="min-w-0 truncate">{o.shopName || t("checkout.shopPending")}</span>
                  </span>
                  <span className="flex shrink-0 items-center gap-2">
                    <Badge className="rounded-full bg-amber-50 text-amber-700 ring-1 ring-inset ring-amber-600/15 hover:bg-amber-50">{t("checkoutSuccess.pending")}</Badge>
                    <span className="font-medium tabular-nums text-slate-900">{formatBaht(o.total)}</span>
                  </span>
                </div>
              ))}
            </div>
          </div>
          <div className="mt-6 flex flex-col gap-2 sm:flex-row sm:flex-wrap">
            {/*
              This screen is only reached by a rail that does not continue into
              Stripe (e.g. COD). Card / PromptPay hand off to Stripe from the
              checkout form itself, so there is no "pay again" button here.
            */}
            <Button className="flex-1 gap-1.5 bg-slate-900 text-white hover:bg-slate-800" asChild><Link to="/orders">{t("checkout.trackOrder")}</Link></Button>
            <Button variant="outline" className="flex-1 border-slate-200 text-slate-700" asChild><Link to="/orders">{t("checkout.viewOrders")}</Link></Button>
            <Button variant="outline" className="flex-1 border-slate-200 text-slate-700" asChild><Link to="/">{t("checkout.continueShopping")}</Link></Button>
          </div>
          <p className="mt-4 text-center text-xs text-slate-400">
            {t("checkout.paymentNote", { method: t(payKey(paymentMethod)) })}
          </p>
        </main>
      </div>
    );
  }

  // ═══════════════════════════════════════════════════════════════════════
  // Order created, payment page not opened (recoverable)
  // ═══════════════════════════════════════════════════════════════════════
  if (paymentStartError) {
    return (
      <div className="min-h-screen bg-background text-slate-900">
        <ShopHeader />
        <main className="mx-auto w-full max-w-2xl px-4 py-14 sm:px-6">
          <div className="flex flex-col items-center text-center">
            <span className="flex size-16 items-center justify-center rounded-full bg-amber-50">
              <AlertCircle className="size-8 text-amber-500" />
            </span>
            <h1 className="mt-5 text-2xl font-bold tracking-tight text-slate-900">{t("checkout.paymentNotStarted")}</h1>
            <p className="mt-2 text-sm leading-6 text-slate-500">{t("checkout.paymentNotStartedDesc")}</p>
          </div>
          <div className="mt-8 rounded-2xl border border-slate-200 bg-white p-6">
            <div className="flex items-center justify-between">
              <p className="text-sm text-slate-500">{t("checkout.orderNo")}</p>
              <p className="font-mono text-sm font-semibold text-slate-900">{paymentStartError.orderNumber}</p>
            </div>
            <div className="mt-3 flex items-center justify-between">
              <p className="text-sm text-slate-500">{t("checkout.paymentTitle")}</p>
              <p className="text-sm font-medium text-slate-900">{t(payKey(paymentStartError.method))}</p>
            </div>
            <p className="mt-4 rounded-lg bg-rose-50 px-3 py-2 text-xs leading-5 text-rose-700">{paymentStartError.message}</p>
          </div>
          <div className="mt-6 flex flex-col gap-2 sm:flex-row">
            <Button className="flex-1 gap-1.5 bg-slate-900 text-white hover:bg-slate-800" onClick={handleRetryPayment} disabled={submitting} aria-busy={submitting}>
              {submitting ? <Loader2 className="size-4 animate-spin" /> : <ShieldCheck className="size-4" />}
              {submitting ? t("checkout.preparingPayment") : t("checkout.retryPayment")}
            </Button>
            <Button variant="outline" className="flex-1 border-slate-200 text-slate-700" asChild>
              <Link to={`/orders/${paymentStartError.orderId}`}>{t("checkout.viewOrders")}</Link>
            </Button>
          </div>
        </main>
      </div>
    );
  }

  // ═══════════════════════════════════════════════════════════════════════
  // Empty cart
  // ═══════════════════════════════════════════════════════════════════════
  // `!submitting`: the order consumed the cart before the payment step, so
  // without this the storefront would flash the empty-cart screen while it is
  // still preparing the Stripe redirect.
  if (!syncing && !authLoading && !submitting && isAuthenticated && checkoutCount === 0) {
    return (
      <div className="min-h-screen bg-background text-slate-900">
        <ShopHeader />
        <main className="mx-auto flex w-full max-w-6xl flex-col items-center px-4 py-24 text-center sm:px-6">
          <span className="flex size-14 items-center justify-center rounded-2xl bg-slate-100"><ShoppingBag className="size-7 text-slate-400" /></span>
          <h1 className="mt-5 text-xl font-bold text-slate-900">{t("checkout.emptyTitle")}</h1>
          <p className="mt-2 text-sm text-slate-500">{t("checkout.emptyDesc")}</p>
          <Button className="mt-6 gap-1.5 bg-slate-900 text-white hover:bg-slate-800" asChild><Link to="/"><ArrowLeft className="size-4" />{t("checkout.backToShop")}</Link></Button>
        </main>
      </div>
    );
  }

  // ═══════════════════════════════════════════════════════════════════════
  // Main checkout
  // ═══════════════════════════════════════════════════════════════════════
  return (
    <div className="min-h-screen max-w-full bg-background text-slate-900">
      <ShopHeader />

      <main className="mx-auto w-full max-w-6xl px-4 pb-36 pt-4 sm:px-6 sm:pt-10 lg:pb-10 lg:pt-10">
        {/* Back + Title */}
        <div className="flex min-w-0 items-center gap-2 lg:gap-3">
          <Button variant="ghost" size="icon" className="size-8 shrink-0 text-slate-500 lg:size-9" asChild>
            <Link to="/cart" aria-label={t("checkout.backToCart")}><ArrowLeft className="size-4" /></Link>
          </Button>
          <div className="min-w-0">
            <h1 className="min-w-0 truncate text-xl font-bold tracking-tight text-slate-900 sm:text-2xl" style={{ overflowWrap: "anywhere" }}>{t("checkout.title")}</h1>
            <p className="mt-0.5 hidden min-w-0 truncate text-sm text-slate-500 sm:block" style={{ overflowWrap: "anywhere" }}>{t("checkout.desc")}</p>
          </div>
        </div>

        {/* ═══════════ MOBILE: compact flat layout ═══════════ */}
        <div className="mt-4 lg:hidden">
          {/* ── Address row ── */}
          <section className="bg-white">
            {addresses === null && !addressError ? (
              <div className="px-4 py-3"><Skeleton className="h-14 rounded-xl" /></div>
            ) : addressError ? (
              <div className="flex items-center gap-3 px-4 py-3">
                <AlertCircle className="size-4 shrink-0 text-rose-400" />
                <p className="min-w-0 flex-1 text-xs text-slate-600">{t("checkout.addressLoadFailed")}</p>
                <button type="button" className="shrink-0 text-xs font-medium text-brand" onClick={() => { setAddressError(false); setAddresses(null); void loadAddresses(); }}>{t("common.retry")}</button>
              </div>
            ) : (addresses ?? []).length === 0 ? (
              <div className="flex items-center gap-3 px-4 py-3">
                <MapPin className="size-4 shrink-0 text-slate-300" />
                <p className="min-w-0 flex-1 text-xs text-slate-500">{t("checkout.noAddress")}</p>
                <Link to="/addresses" className="shrink-0 text-xs font-medium text-brand">{t("checkout.addAddress")}</Link>
              </div>
            ) : (
              <button type="button" onClick={() => setAddressSheetOpen(true)} className="w-full px-4 py-3 text-left" aria-haspopup="dialog">
                <div className="flex items-center justify-between gap-2">
                  <p className="flex min-w-0 items-center gap-1.5 text-xs font-semibold text-slate-500">
                    <MapPin className="size-3.5 shrink-0 text-brand" />
                    {t("checkout.compactAddress")}
                    {selectedAddress?.isDefault && <Badge className="ml-1 rounded-full bg-slate-100 px-1.5 py-0 text-2xs text-slate-500">{t("checkout.defaultBadge")}</Badge>}
                  </p>
                  <span className="flex shrink-0 items-center gap-0.5 text-xs font-medium text-brand">
                    {t("checkout.changeAddress")}<ChevronDown className="size-3" />
                  </span>
                </div>
                {selectedAddress && (
                  <p className="mt-1 min-w-0 truncate text-sm text-slate-900" style={{ overflowWrap: "anywhere" }}>
                    {selectedAddress.recipientName} · {selectedAddress.phone}
                  </p>
                )}
                {selectedAddress && (
                  <p className="mt-0.5 min-w-0 truncate text-xs text-slate-400" style={{ overflowWrap: "anywhere" }}>
                    {formatAddress(selectedAddress)}
                  </p>
                )}
              </button>
            )}

            {!hasGps && selectedAddress && (
              <p className="mx-4 mb-3 flex items-center gap-1.5 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-700">
                <MapPin className="size-3 shrink-0" />{t("checkout.gpsWarning")}
              </p>
            )}

            {/* GPS warning with bottom margin if no address selected and no warning */}
            {(!selectedAddress || hasGps) && <div className="h-0" />}

            <Sheet open={addressSheetOpen} onOpenChange={setAddressSheetOpen}>
              <SheetContent side="bottom" className="max-h-[75vh] rounded-t-2xl border-slate-200 p-0 pb-[env(safe-area-inset-bottom)]">
                <SheetHeader className="border-b border-slate-100 px-5 py-4 text-left">
                  <SheetTitle className="text-base font-bold tracking-tight text-slate-900">{t("checkout.addressSheetTitle")}</SheetTitle>
                </SheetHeader>
                <div className="grid gap-2.5 overflow-y-auto px-5 py-4">
                  {(addresses ?? []).map((a) => (
                    <AddressPickerCard key={a.id} a={a} active={a.id === selectedAddressId} t={t} onClick={() => { setSelectedAddressId(a.id); setAddressSheetOpen(false); }} />
                  ))}
                </div>
              </SheetContent>
            </Sheet>
          </section>

          {/* ── Products list (compact, collapsible) ── */}
          <section className="border-t border-slate-100 bg-white px-4 py-3">
            <p className="text-xs font-semibold text-slate-500">{t("checkout.itemsCount", { count: checkoutCount })}</p>
            <div className="mt-2 space-y-2.5">
              {visibleMobileLines.map((line) => (
                <div key={line.id} className="flex min-w-0 items-center gap-3">
                  {line.imageUrl ? (
                    <img src={line.imageUrl} alt={line.name} className="size-14 shrink-0 rounded-lg border border-slate-100 object-cover" loading="lazy" />
                  ) : (
                    <span className="flex size-14 shrink-0 items-center justify-center rounded-lg bg-slate-50"><ShoppingBag className="size-4 text-slate-300" /></span>
                  )}
                  <div className="min-w-0 flex-1">
                    <p className="min-w-0 truncate text-sm font-medium text-slate-900" title={line.name} style={{ overflowWrap: "anywhere" }}>{line.name}</p>
                    {line.variantOptionLabels && <p className="min-w-0 truncate text-xs text-brand">{line.variantOptionLabels}</p>}
                    <p className="text-xs text-slate-400">× {line.qty}</p>
                  </div>
                  <span className="shrink-0 text-sm font-medium tabular-nums text-slate-900">{formatBaht(line.qty * line.price)}</span>
                </div>
              ))}
            </div>
            {!productsExpanded && hiddenMobileCount > 0 && (
              <button type="button" onClick={() => setProductsExpanded(true)}
                className="mt-2 flex w-full items-center justify-center gap-1 rounded-lg bg-slate-50 py-1.5 text-xs font-medium text-slate-500 transition-colors hover:bg-slate-100">
                {t("checkout.showMoreItems", { count: hiddenMobileCount })}
              </button>
            )}
          </section>

          {options&&<section className="border-t border-slate-100 bg-white px-4 py-3"><BuyerDeliverySelector shops={options.shops} choices={choices} onChoose={chooseCarrier} t={t} disabled={submitting} testOnly={options.testOnly}/></section>}
          {/* ── Payment (radio list) ── */}
          <section className="border-t border-slate-100 bg-white px-4 py-3">
            <p className="text-xs font-semibold text-slate-500">{t("checkout.paymentTitle")}</p>
            <div className="mt-2">
              {enabledMethods.map((m) => {
                const active = paymentMethod === m.id;
                const Icon = PAYMENT_METHOD_ICONS[m.id] ?? CreditCard;
                return (
                  <button key={m.id} type="button" onClick={() => setPaymentMethod(m.id)}
                    className={`flex w-full items-center gap-3 py-2.5 text-left transition-colors ${active ? "text-slate-900" : "text-slate-500"}`}
                    aria-checked={active} role="radio"
                  >
                    <span className={`flex size-4 shrink-0 items-center justify-center rounded-full border-2 transition-colors ${active ? "border-brand" : "border-slate-300"}`}>
                      {active && <span className="size-2 rounded-full bg-brand" />}
                    </span>
                    <span className="flex min-w-0 flex-1 items-center gap-2">
                      <Icon className="size-4 shrink-0 text-slate-400" />
                      <span className="text-sm font-medium">{t(payKey(m.id))}</span>
                      <span className="min-w-0 truncate text-xs text-slate-400">{t(`${payKey(m.id)}Desc`)}</span>
                    </span>
                  </button>
                );
              })}
              {disabledMethods.map((m) => (
                <div key={m.id} aria-disabled="true" role="radio" aria-checked={false}
                  className="flex w-full cursor-not-allowed items-center gap-3 py-2.5 text-slate-300"
                >
                  <span className="flex size-4 shrink-0 items-center justify-center rounded-full border-2 border-slate-200" />
                  <span className="flex min-w-0 flex-1 items-center gap-2">
                    <span className="text-sm font-medium">{t(payKey(m.id))}</span>
                    <span className="shrink-0 rounded-full bg-slate-100 px-2 py-0.5 text-2xs font-semibold uppercase tracking-wide text-slate-400">{t("paymentMethods.comingSoon")}</span>
                  </span>
                </div>
              ))}
              {methodOptions !== null && enabledMethods.length === 0 && (
                <p className="py-3 text-xs text-slate-400">{t("paymentMethods.unavailable")}</p>
              )}
              {stripeMode === "test" && enabledMethods.length > 0 && (
                <p className="mt-2 rounded-lg bg-amber-50 px-3 py-2 text-xs leading-5 text-amber-800" role="status">
                  {t("checkout.testModeNotice")}
                </p>
              )}
            </div>
          </section>

          {/* ── Summary (mobile) ── */}
          <section className="border-t border-slate-100 bg-white px-4 py-3">
            <PriceSummary
              quote={payableQuote}
              needsCarrier={Boolean(options&&!payableQuote)}
              status={quoteStatus}
              error={quoteStatus === "error" ? quoteError : null}
              onRetry={refreshQuote}
              itemCount={checkoutCount}
              t={t}
            />
            <p className="mt-2 text-center text-2xs leading-5 text-slate-400">{t("checkout.priceNote")}</p>
          </section>
        </div>

        {/* ═══════════ DESKTOP: card-based layout (unchanged) ═══════════ */}
        <div className="mt-8 hidden min-w-0 gap-6 lg:grid lg:grid-cols-5">
          <div className="min-w-0 space-y-6 lg:col-span-3">
            {/* Address card */}
            <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white p-6">
              <div className="flex items-center justify-between gap-2">
                <h2 className="flex min-w-0 items-center gap-2 text-base font-bold tracking-tight text-slate-900">
                  <MapPin className="size-4 shrink-0 text-brand" />
                  <span className="min-w-0 truncate" style={{ overflowWrap: "anywhere" }}>{t("checkout.addressTitle")}</span>
                </h2>
                <Button variant="ghost" size="sm" className="gap-1 text-xs text-brand hover:bg-accent" asChild>
                  <Link to="/addresses">{t("checkout.manage")}</Link>
                </Button>
              </div>
              {addresses === null && !addressError ? (
                <div className="mt-4 space-y-3"><Skeleton className="h-20 rounded-xl" /><Skeleton className="h-20 rounded-xl" /></div>
              ) : addressError ? (
                <div className="mt-4 flex flex-col items-center rounded-xl border border-dashed border-rose-200 bg-rose-50 px-6 py-10 text-center">
                  <AlertCircle className="size-6 text-rose-400" />
                  <p className="mt-3 text-sm font-medium text-slate-700">{t("checkout.addressLoadFailed")}</p>
                  <Button variant="outline" size="sm" className="mt-4 border-slate-200 text-slate-700" onClick={() => { setAddressError(false); setAddresses(null); void loadAddresses(); }}>{t("common.retry")}</Button>
                </div>
              ) : (addresses ?? []).length === 0 ? (
                <div className="mt-4 flex flex-col items-center rounded-xl border border-dashed border-slate-300 px-6 py-10 text-center">
                  <MapPin className="size-6 text-slate-300" />
                  <p className="mt-3 text-sm font-medium text-slate-600">{t("checkout.noAddress")}</p>
                  <p className="mt-1 text-xs text-slate-400">{t("checkout.noAddressDesc")}</p>
                  <Button variant="outline" size="sm" className="mt-4 border-slate-200 text-slate-700" asChild><Link to="/addresses">{t("checkout.addAddress")}</Link></Button>
                </div>
              ) : (
                <div className="mt-4 space-y-2.5">
                  {(addresses ?? []).map((a) => (
                    <AddressPickerCard key={a.id} a={a} active={a.id === selectedAddressId} t={t} onClick={() => setSelectedAddressId(a.id)} />
                  ))}
                </div>
              )}
              {!hasGps && selectedAddress && (
                <p className="mt-3 flex items-center gap-1.5 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-700"><MapPin className="size-3.5 shrink-0" />{t("checkout.gpsWarning")}</p>
              )}
            </section>

            {options&&<section className="overflow-hidden rounded-2xl border border-slate-200 bg-white p-6"><BuyerDeliverySelector shops={options.shops} choices={choices} onChoose={chooseCarrier} t={t} disabled={submitting} testOnly={options.testOnly}/></section>}
            {/* Payment card */}
            <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white p-6">
              <h2 className="flex min-w-0 items-center gap-2 text-base font-bold tracking-tight text-slate-900">
                <CreditCard className="size-4 shrink-0 text-brand" />
                <span className="min-w-0 truncate" style={{ overflowWrap: "anywhere" }}>{t("checkout.paymentTitle")}</span>
              </h2>
              <div className="mt-4 grid min-w-0 gap-2.5 sm:grid-cols-2">
                {enabledMethods.map((m) => {
                  const Icon = PAYMENT_METHOD_ICONS[m.id] ?? CreditCard;
                  const active = paymentMethod === m.id;
                  return (
                    <button key={m.id} type="button" onClick={() => setPaymentMethod(m.id)}
                      className={`flex items-start gap-3 rounded-xl border-2 p-4 text-left transition-colors ${active ? "border-brand bg-[#F0FDF9]" : "border-slate-200 bg-white hover:border-slate-300"}`}
                      aria-pressed={active}
                    >
                      <span className={`flex size-9 shrink-0 items-center justify-center rounded-md ${active ? "bg-brand text-white" : "bg-slate-100 text-slate-500"}`}>
                        <Icon className="size-4" />
                      </span>
                      <span>
                        <span className="block text-sm font-semibold text-slate-900">{t(payKey(m.id))}</span>
                        <span className="mt-0.5 block text-xs text-slate-400">{t(`${payKey(m.id)}Desc`)}</span>
                      </span>
                    </button>
                  );
                })}
                {disabledMethods.map((m) => (
                  <div key={m.id} aria-disabled="true" aria-pressed={false}
                    className="flex items-start gap-3 rounded-xl border-2 border-slate-200 border-dashed bg-slate-50 p-4 text-left opacity-70"
                  >
                    <span className="flex size-9 shrink-0 items-center justify-center rounded-md bg-slate-100 text-slate-400">
                      {(() => { const Icon = PAYMENT_METHOD_ICONS[m.id] ?? Banknote; return <Icon className="size-4" />; })()}
                    </span>
                    <span>
                      <span className="block text-sm font-semibold text-slate-500">{t(payKey(m.id))}</span>
                      <span className="mt-1 block text-2xs font-semibold uppercase tracking-wide text-slate-400">{t("paymentMethods.comingSoon")}</span>
                    </span>
                  </div>
                ))}
              </div>
              {methodOptions !== null && enabledMethods.length === 0 && (
                <p className="mt-3 text-xs text-amber-700">{t("paymentMethods.unavailable")}</p>
              )}
              {stripeMode === "test" && enabledMethods.length > 0 && (
                <p className="mt-3 rounded-lg bg-amber-50 px-3 py-2 text-xs leading-5 text-amber-800" role="status">
                  {t("checkout.testModeNotice")}
                </p>
              )}
              <p className="mt-3 min-w-0 truncate text-xs text-slate-400" title={user?.email ? t("checkout.confirmAccount", { email: user.email }) : undefined} style={{ overflowWrap: "anywhere" }}>
                {user?.email ? t("checkout.confirmAccount", { email: user.email }) : t("checkout.confirmAccount", { email: "" })}
              </p>
            </section>
          </div>

          {/* Desktop summary */}
          <div className="min-w-0 lg:col-span-2">
            <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white p-6 lg:sticky lg:top-20">
              <h2 className="text-base font-bold tracking-tight text-slate-900">{t("checkout.summaryTitle")}</h2>
              <div className="mt-4 space-y-4">
                {grouped.map(([shopName, shopLines]) => (
                  <div key={shopName}>
                    <p className="flex min-w-0 items-center gap-1.5 truncate text-xs font-semibold text-slate-500">
                      <Store className="size-3.5 shrink-0 text-brand" />
                      <span className="min-w-0 truncate">{shopName}</span>
                    </p>
                    <div className="mt-2 space-y-3">
                      {shopLines.map((line) => (
                        <div key={line.id} className="flex min-w-0 items-center gap-3 text-sm">
                          {line.imageUrl ? (
                            <img src={line.imageUrl} alt={line.name} className="size-12 shrink-0 rounded-md border border-slate-100 object-cover" loading="lazy" />
                          ) : (
                            <span className="flex size-12 shrink-0 items-center justify-center rounded-md bg-slate-50"><ShoppingBag className="size-4 text-slate-300" /></span>
                          )}
                          <div className="min-w-0 flex-1">
                            <span className="block min-w-0 truncate font-medium text-slate-700" title={line.name} style={{ overflowWrap: "anywhere" }}>{line.name}</span>
                            {line.variantOptionLabels && <span className="block min-w-0 truncate text-xs text-brand">{line.variantOptionLabels}</span>}
                            <span className="block min-w-0 truncate text-xs text-slate-400">{formatBaht(line.price)} / {line.unit} × {line.qty}</span>
                          </div>
                          <span className="shrink-0 font-medium tabular-nums text-slate-900">{formatBaht(line.qty * line.price)}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
              <div className="mt-4 border-t border-slate-100 pt-4">
                <PriceSummary
                  quote={payableQuote}
              needsCarrier={Boolean(options&&!payableQuote)}
                  status={quoteStatus}
                  error={quoteStatus === "error" ? quoteError : null}
                  onRetry={refreshQuote}
                  itemCount={checkoutCount}
                  t={t}
                  size="lg"
                />
              </div>
              <Button className="mt-5 w-full gap-1.5 bg-slate-900 text-white hover:bg-slate-800" onClick={handleSubmit} disabled={submitting || checkoutCount === 0 || addresses === null || !quoteReady || (buyerQaCommerce||Boolean(options?.testOnly)) || (methodOptions !== null && enabledMethods.length === 0)} aria-busy={submitting}>
                {submitting ? (<><Loader2 className="size-4 animate-spin" />{isStripeMethod ? t("checkout.preparingPayment") : t("checkout.submitting")}</>) : (<><ShieldCheck className="size-4" />{t("checkout.submit", { total: payableQuote ? formatBaht(Number(payableQuote.total)) : "—" })}</>)}
              </Button>
              <p className="mt-3 text-center text-2xs leading-5 text-slate-400">{t("checkout.priceNote")}</p>
            </div>
          </div>
        </div>
      </main>

      {/* ═══════════ Mobile fixed bottom CTA ═══════════ */}
      {checkoutCount > 0 && !syncing && !authLoading && (
        <div className="fixed inset-x-0 bottom-[calc(5rem+env(safe-area-inset-bottom))] z-30 px-3 lg:hidden">
          <div className="mx-auto flex w-full max-w-md items-center justify-between gap-2 rounded-2xl border border-slate-200/80 bg-white/95 p-2.5 shadow-overlay backdrop-blur sm:p-3">
            <div className="min-w-0 shrink-0">
              <p className="text-2xs text-slate-400">{t("checkout.total")}</p>
              <p className="text-lg font-bold tabular-nums tracking-tight text-slate-900">{payableQuote ? formatBaht(Number(payableQuote.total)) : "—"}</p>
            </div>
            <Button className="h-11 flex-1 gap-1.5 rounded-xl bg-slate-900 text-white hover:bg-slate-800" style={{ minWidth: 0, flexShrink: 1 }} onClick={handleSubmit} disabled={submitting || checkoutCount === 0 || addresses === null || !quoteReady || (buyerQaCommerce||Boolean(options?.testOnly)) || (methodOptions !== null && enabledMethods.length === 0)} aria-busy={submitting}>
              {submitting ? (<><Loader2 className="size-4 shrink-0 animate-spin" /><span className="min-w-0 truncate">{isStripeMethod ? t("checkout.preparingPayment") : t("checkout.submitting")}</span></>) : (<><ShieldCheck className="size-4 shrink-0" /><span className="min-w-0 truncate">{t("checkout.submit", { total: payableQuote ? formatBaht(Number(payableQuote.total)) : "—" })}</span></>)}
            </Button>
          </div>
        </div>
      )}

      <ShopFooter />
    </div>
  );
}
