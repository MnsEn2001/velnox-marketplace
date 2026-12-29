import { ShopHeader } from "@/components/shop/ShopHeader";
import { ShopFooter } from "@/components/shop/ShopFooter";
import { useCart, type CartLine } from "@/lib/cart";
import { useLanguage } from "@/lib/i18n";
import { isCartLinePurchasable,cartLineMaxQuantity } from "@/lib/cart-availability";
import { Button } from "@velnox/shared/components/ui/button";
import { Checkbox } from "@velnox/shared/components/ui/checkbox";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@velnox/shared/components/ui/sheet";
import { useAuth } from "@velnox/shared/hooks/use-auth";
import { formatBaht } from "@velnox/shared/lib/commerce";
import {
  checkboxChecked,
  computeCartSummary,
  computeShopSummaries,
  groupLinesByShop,
  selectionState,
  toggleAll as toggleAllSelection,
  toggleLine as toggleLineSelection,
  toggleShop as toggleShopSelection,
  type SelectionState,
} from "@velnox/shared/lib/cart-selection";
import {
  AlertTriangle,
  ChevronUp,
  ImageOff,
  Loader2,
  Minus,
  Plus,
  RefreshCw,
  ShieldCheck,
  ShoppingBag,
  ShoppingCart,
  Store,
  Trash2,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, Navigate, useNavigate } from "react-router";

/** One summary row in the bottom sheet / bar breakdown. */
function SummaryRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center justify-between py-1">
      <span className="text-slate-500">{label}</span>
      <span className="font-medium tabular-nums text-slate-900">{value}</span>
    </div>
  );
}

export default function ShopCart() {
  const { lines, count, setQty, remove, syncing, mutating, error: cartError, reload } = useCart();
  const { user, isAuthenticated, isLoading } = useAuth();
  const primary=user?.accountType==="marketplace";
  const { t,lang } = useLanguage();
  const tr=(th:string,en:string,my:string)=>lang==="th"?th:lang==="my"?my:en;
  const navigate = useNavigate();


  // ── Selection state ──────────────────────────────────────────────
  // The Set is the ONLY stored state. Shop and "select all" checkboxes are
  // derived from it every render, so they can never disagree with the items
  // behind them (ticking/unticking one item updates both automatically).
  // Pure view state: nothing here writes to the cart, the database, an order
  // or a payment.
  const [selection, setSelection] = useState<{owner:string|null;ids:ReadonlySet<string>}>({owner:null,ids:new Set()});
  const owner=user?.id??null;
  const purchasable=useMemo(()=>lines.filter(isCartLinePurchasable),[lines]);
  const purchaseIds=useMemo(()=>new Set(purchasable.map(l=>l.id)),[purchasable]);
  const selectedKeys=useMemo(()=>new Set(selection.owner===owner?[...selection.ids].filter(id=>purchaseIds.has(id)):[]),[owner,selection,purchaseIds]);
  useEffect(()=>{setSelection(prev=>{
    if(prev.owner!==owner)return {owner,ids:new Set()};
    const ids=new Set([...prev.ids].filter(id=>purchaseIds.has(id)));
    return ids.size===prev.ids.size?prev:{owner,ids};
  });},[owner,purchaseIds]);
  const unavailableCount=lines.length-purchasable.length;
  const checkoutBlocked=isLoading||syncing||mutating||!!cartError;

  /**
   * Order size cap — mirrors `backend/lib/order-limits.ts`
   * (`MAX_ORDER_UNITS = 100`). The server is authoritative; this copy exists so
   * the customer is stopped at the CART instead of at payment.
   */
  const MAX_ORDER_UNITS = 100;
  const [summaryOpen, setSummaryOpen] = useState(false);

  const fallbackShopName = t("productDetail.defaultShop");

  // Grouped by shop_id — the same key `POST /api/customer/checkout` groups its
  // orders by, so what is shown here is how the order will actually be split.
  const grouped = useMemo(
    () => groupLinesByShop(lines, fallbackShopName),
    [lines, fallbackShopName],
  );

  const allState = useMemo(() => selectionState(purchasable, selectedKeys), [purchasable, selectedKeys]);

  const shopStates = useMemo(() => {
    const map = new Map<string, SelectionState>();
    for (const group of grouped) map.set(group.key, selectionState(group.lines.filter(isCartLinePurchasable), selectedKeys));
    return map;
  }, [grouped, selectedKeys]);

  const selectedLines = useMemo(
    () => lines.filter((l) => selectedKeys.has(l.id)),
    [lines, selectedKeys],
  );

  // Every figure below is derived from the CURRENT selection — nothing is
  // shown as a total unless it was calculated from what the user ticked.
  const summary = useMemo(
    () => computeCartSummary(lines, selectedKeys),
    [lines, selectedKeys],
  );

  const shopSummaries = useMemo(
    () => computeShopSummaries(lines, selectedKeys, fallbackShopName),
    [lines, selectedKeys, fallbackShopName],
  );

  /** Total units in the CURRENT selection (all shops together). */
  const selectedUnits = useMemo(
    () => selectedLines.reduce((sum, line) => sum + (Number(line.qty) || 0), 0),
    [selectedLines],
  );
  const overUnitLimit = selectedUnits > MAX_ORDER_UNITS;

  const handleSelectItem = useCallback((id: string) => {
    if(purchaseIds.has(id)&&!checkoutBlocked)setSelection({owner,ids:toggleLineSelection(selectedKeys,id)});
  }, [owner,selectedKeys,purchaseIds,checkoutBlocked]);

  const handleSelectShop = useCallback((shopLines: readonly CartLine[]) => {
    if(!checkoutBlocked)setSelection({owner,ids:toggleShopSelection(selectedKeys,shopLines.filter(isCartLinePurchasable))});
  }, [owner,selectedKeys,checkoutBlocked]);

  const handleSelectAll = useCallback(() => {
    if(!checkoutBlocked)setSelection({owner,ids:toggleAllSelection(selectedKeys,purchasable)});
  }, [owner,selectedKeys,purchasable,checkoutBlocked]);

  // ── Redirect unauthenticated ─────────────────────────────────────
  if (!isLoading && !isAuthenticated) {
    return <Navigate to="/auth?returnTo=%2Fcart" replace />;
  }

  const handleSetQty = (line: CartLine, qty: number) => {
    if(checkoutBlocked)return;
    const max=cartLineMaxQuantity(line);
    if(qty>=1&&max>=1)setQty(line.productId,Math.min(qty,max),line.variantId);
  };

  const handleCheckout = () => {
    if (!isAuthenticated) {navigate("/auth?returnTo=/checkout");return;}
    if (checkoutBlocked||overUnitLimit||selectedLines.length===0) return;
    navigate("/checkout", { state: { selectedCartItems: selectedLines.map(l=>l.id) } });
  };

  return (
    <div className="flex min-h-screen max-w-full flex-col bg-background pb-44 text-slate-900 md:pb-32">
      <ShopHeader />

      <main className="mx-auto w-full max-w-6xl flex-1 px-4 pt-8 sm:px-6 sm:pt-10">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">{t("cart.title")}</h1>
          <p className="mt-0.5 text-sm text-slate-500">
            {syncing
              ? t("cartPage.loading")
              : count > 0
                ? t("cartPage.summary", { count, shops: grouped.length })
                : t("cartPage.allHere")}
          </p>
        </div>

        {unavailableCount>0&&!syncing&&<p role="status" className="mt-4 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">{tr(`${unavailableCount} รายการยังไม่พร้อมซื้อ กรุณาปรับจำนวนหรือลบรายการออก`,`${unavailableCount} item(s) cannot be purchased. Adjust quantity or remove them.`,`${unavailableCount} ပစ္စည်း ဝယ်ယူ၍မရပါ။ အရေအတွက် ပြောင်းလဲပါ သို့မဟုတ် ဖယ်ရှားပါ။`)}</p>}
        {primary&&lines.length>0&&<div className="mt-4 flex items-start gap-3 rounded-squircle-lg border bg-card p-3 text-sm"><ShoppingBag className="mt-0.5 size-5 shrink-0 text-brand" aria-hidden/><div className="min-w-0"><p className="font-semibold">{tr("ตะกร้าเดียว หลายร้าน","One cart, multiple shops","ခြင်းတစ်ခု၊ ဆိုင်အများအပြား")}</p><p className="mt-1 text-muted-foreground">{tr("เลือกสินค้าจากร้านที่ต้องการ แล้วเลือกขนส่งแยกตามร้านก่อนตรวจสอบยอดรวมครั้งเดียว (Stripe Sandbox เท่านั้น)","Select products across shops, choose delivery per shop, and review one combined total (Stripe Sandbox only).","ဆိုင်အလိုက် ကုန်ပစ္စည်းနှင့် ပို့ဆောင်မှုရွေးပြီး စုစုပေါင်းကို တစ်ကြိမ်တည်း စစ်ဆေးပါ (Stripe Sandbox သာ)။")}</p></div></div>}

        {/* A failed refresh with items already on screen: keep them, flag it. */}
        {!syncing && cartError && lines.length > 0 && (
          <div className="mt-4 flex flex-wrap items-center gap-2 rounded-xl border border-amber-200 bg-amber-50/70 px-4 py-3">
            <AlertTriangle className="size-4 shrink-0 text-amber-600" />
            <p className="text-sm text-amber-800">{tr("ยังยืนยันข้อมูลตะกร้าไม่ได้ กรุณารีเฟรชก่อนชำระเงิน","The cart could not be confirmed. Refresh before checkout.","ခြင်းကို အတည်မပြုနိုင်ပါ။ ပြန်လည်စစ်ဆေးပါ။")}</p>
            <button
              type="button"
              onClick={reload}
              className="ml-auto rounded-md border border-amber-300 px-3 py-1.5 text-xs font-semibold text-amber-800 transition-colors hover:bg-amber-100"
            >
              {t("common.retry")}
            </button>
          </div>
        )}

        {syncing ? (
          <div className="mt-10 flex items-center justify-center gap-2 text-sm text-slate-400">
            <Loader2 className="size-4 animate-spin" />
            {t("cartPage.loading")}
          </div>
        ) : cartError && lines.length === 0 ? (
          <div className="mt-10 flex flex-col items-center rounded-2xl border border-slate-200 bg-white px-6 py-20 text-center">
            <span className="flex size-14 items-center justify-center rounded-2xl bg-amber-50">
              <AlertTriangle className="size-7 text-amber-600" />
            </span>
            <h2 className="mt-5 text-lg font-semibold text-slate-900">{t("common.error")}</h2>
            <p className="mt-1.5 max-w-sm text-sm leading-6 text-slate-500">{t("cartPage.allHere")}</p>
            <Button className="mt-6 gap-1.5 bg-slate-900 text-white hover:bg-slate-800" onClick={reload}>
              <RefreshCw className="size-4" />
              {t("common.retry")}
            </Button>
          </div>
        ) : lines.length === 0 ? (
          <div className="mt-10 flex flex-col items-center rounded-2xl border border-dashed border-slate-300 bg-white px-6 py-20 text-center">
            <span className="flex size-14 items-center justify-center rounded-2xl bg-slate-100">
              <ShoppingBag className="size-7 text-slate-400" />
            </span>
            <h2 className="mt-5 text-lg font-semibold text-slate-900">{t("cartPage.emptyTitle")}</h2>
            <p className="mt-1.5 max-w-sm text-sm leading-6 text-slate-500">{t("cartDrawer.emptyDesc")}</p>
            <Button className="mt-6 gap-1.5 bg-slate-900 text-white hover:bg-slate-800" asChild>
              <Link to="/">
                <ShoppingBag className="size-4" />
                {t("cartPage.goShopping")}
              </Link>
            </Button>
          </div>
        ) : (
          <div className="mx-auto mt-8 w-full max-w-3xl space-y-5">
            {/* Select All bar */}
            <div className="flex items-center gap-3 rounded-2xl border border-slate-200 bg-white px-5 py-3">
              <Checkbox
                checked={checkboxChecked(allState)}
                onCheckedChange={handleSelectAll}
                disabled={checkoutBlocked||purchasable.length===0}
                aria-label={t("cartPage.selectAll")}
                // size-5 visible box + a transparent 12px halo = a 44px touch
                // target, so the box is easy to hit one-handed. The halo lives
                // on the button itself, so it only adds hit area — no layout shift.
                className="relative size-5 after:absolute after:-inset-3 after:content-['']"
              />
              <span className="text-sm font-medium text-slate-700">
                {allState === "all" ? t("cartPage.deselectAll") : unavailableCount>0?tr("เลือกสินค้าที่ซื้อได้ทั้งหมด","Select all available items","ဝယ်နိုင်သမျှ ရွေးပါ"):t("cartPage.selectAll")}
              </span>
              <span className="ml-auto text-xs text-slate-400">
                {t("cartPage.itemsCount", { count })}
              </span>
            </div>

            {/* Lines grouped by shop_id */}
            {grouped.map((group) => {
              const shopState = shopStates.get(group.key) ?? "none";
              const shopItemCount = group.lines.reduce((s, l) => s + l.qty, 0);
              return (
                <div
                  key={group.key}
                  className="overflow-hidden rounded-2xl border border-slate-200 bg-white"
                >
                  {/* Shop header = shop-wide checkbox */}
                  <div className="flex min-w-0 items-center gap-3 border-b border-slate-100 px-5 py-3">
                    <Checkbox
                      checked={checkboxChecked(shopState)}
                      onCheckedChange={() => handleSelectShop(group.lines)}
                      disabled={checkoutBlocked||!group.lines.some(isCartLinePurchasable)}
                      aria-label={`${t("cartPage.selectAll")} · ${group.shopName}`}
                      className="relative size-5 after:absolute after:-inset-3 after:content-['']"
                    />
                    <Store className="size-4 shrink-0 text-brand" />
                    <p className="min-w-0 truncate text-sm font-semibold text-slate-900">
                      {group.shopName}
                    </p>
                    <span className="ml-auto shrink-0 text-xs text-slate-400">
                      {t("cartPage.itemsCount", { count: shopItemCount })}
                    </span>
                  </div>

                  <div className="divide-y divide-slate-100">
                    {group.lines.map((line) => {
                      const isSelected = selectedKeys.has(line.id);
                      const max=cartLineMaxQuantity(line);
                      const available=isCartLinePurchasable(line);
                      const isBusy=checkoutBlocked;
                      return (
                        <div
                          key={line.id}
                          className={`grid min-w-0 grid-cols-[auto_auto_minmax(0,1fr)] items-start gap-2 overflow-hidden px-3 py-4 transition-colors sm:grid-cols-[auto_auto_minmax(0,1fr)_auto] sm:items-center sm:gap-4 sm:px-5 ${
                            isSelected ? "bg-[#F0FDF9]" : ""
                          }`}
                        >
                          {/* Checkbox */}
                          <div className="mt-1 shrink-0 sm:mt-0">
                            <Checkbox
                              checked={isSelected}
                              disabled={isBusy||!available}
                              onCheckedChange={() => handleSelectItem(line.id)}
                              aria-label={line.name}
                              className="relative size-5 after:absolute after:-inset-3 after:content-['']"
                            />
                          </div>

                          {/* Image */}
                          {line.imageUrl ? (
                            <img
                              src={line.imageUrl}
                              alt={line.name}
                              className="size-12 shrink-0 sm:size-16 rounded-md border border-slate-100 object-cover"
                              loading="lazy"
                            />
                          ) : (
                            <span className="flex size-12 shrink-0 sm:size-16 items-center justify-center rounded-md bg-slate-50">
                              <ImageOff className="size-5 text-slate-300" />
                            </span>
                          )}

                          {/* Info */}
                          <div className="min-w-0 flex-1">
                            <Link
                              to={`/products/${line.productId}`}
                              className="block min-w-0 max-w-full truncate text-sm font-semibold text-slate-900 hover:text-brand"
                              title={line.name}
                              style={{ overflowWrap: "anywhere" }}
                            >
                              {line.name}
                            </Link>
                            {line.variantOptionLabels && (
                              <p className="mt-0.5 text-xs font-medium text-brand">
                                {line.variantOptionLabels}
                              </p>
                            )}
                            {line.wholesale && line.packSize != null && (
                              <p className="mt-0.5 inline-flex items-center gap-1 rounded-full bg-accent px-2 py-0.5 text-2xs font-semibold text-accent-foreground">
                                {t("cart.wholesaleBadge", {
                                  packs: line.packs ?? 0,
                                  size: line.packSize,
                                  price: line.pricePerPack ?? "",
                                })}
                              </p>
                            )}
                            <p className="mt-0.5 text-xs text-slate-400">
                              {line.eligible===false?"—":formatBaht(line.price)} {line.eligible!==false&&t("cart.perUnit", { unit: line.unit })}
                              {available&&line.qty >= max && (
                                <span className="ml-2 font-medium text-amber-600">
                                  {t("cartPage.maxStock")}
                                </span>
                              )}
                            </p>
                            {!available&&<p className="mt-1 text-xs font-medium text-amber-700">{line.eligible===false||max===0?tr("สินค้าไม่พร้อมซื้อ","Unavailable","ဝယ်ယူ၍မရပါ"):tr(`เหลือ ${max} ชิ้น · ปรับจำนวนก่อนซื้อ`,`Only ${max} available · adjust quantity`,`${max} ခုသာ ကျန်ပါသည်`)}</p>}
                            <div className="mt-2 flex items-center gap-1">
                              <Button
                                variant="outline"
                                size="icon"
                                className="size-11 shrink-0 border-slate-200 text-slate-600"
                                onClick={() => void handleSetQty(line, line.qty - 1)}
                                disabled={isBusy||line.qty<=1||max===0}
                                aria-label={t("cartDrawer.ariaDecrease")}
                              >
                                <Minus className="size-3" />
                              </Button>
                              <span className="w-8 text-center text-sm font-semibold tabular-nums text-slate-900">
                                {line.qty}
                              </span>
                              <Button
                                variant="outline"
                                size="icon"
                                className="size-11 shrink-0 border-slate-200 text-slate-600"
                                onClick={() => void handleSetQty(line, line.qty + 1)}
                                disabled={isBusy || line.qty >= max}
                                aria-label={t("cartDrawer.ariaIncrease")}
                              >
                                <Plus className="size-3" />
                              </Button>
                            </div>
                          </div>

                          {/* Price + remove */}
                          <div className="col-start-3 flex min-w-0 items-center justify-between gap-2 sm:col-start-auto sm:flex-col sm:items-end">
                            <p className="text-sm font-bold tabular-nums text-slate-900">
                              {available?formatBaht(line.qty * line.price):"—"}
                            </p>
                            <Button
                              variant="ghost"
                              size="icon"
                              className="size-11 text-slate-400 hover:text-red-600"
                              disabled={isBusy}
                              onClick={() => remove(line.productId, line.variantId)}
                              aria-label={t("cartDrawer.ariaRemove", { name: line.name })}
                            >
                              <Trash2 className="size-3.5" />
                            </Button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </main>

      {/* ── Sticky summary bar — the single summary surface ────────────
          The old in-content summary box is gone. Tapping the left zone ONLY
          opens the detail sheet; order creation stays on the checkout button,
          which keeps the existing `/checkout` flow. */}
      {!syncing && lines.length > 0 && (
        <div className="fixed inset-x-0 bottom-[calc(5rem+env(safe-area-inset-bottom))] z-30 max-w-full px-3 md:bottom-[calc(1rem+env(safe-area-inset-bottom))]">
          <div className="mx-auto flex w-full max-w-md flex-wrap items-center gap-2 rounded-2xl border border-slate-200/80 bg-white/95 p-2.5 shadow-overlay backdrop-blur sm:p-3">
            <button
              type="button"
              onClick={() => setSummaryOpen(true)}
              aria-haspopup="dialog"
              aria-label={t("cartPage.orderSummary")}
              className="min-w-0 flex-1 rounded-xl px-2 py-0.5 text-left transition-colors hover:bg-slate-50 focus-visible:ring-2 focus-visible:ring-brand focus-visible:outline-none"
            >
              <p className="truncate text-2xs text-slate-500">
                {t("cartPage.selectedItems", { count: summary.itemCount })}
              </p>
              <p className="truncate text-lg font-bold tabular-nums tracking-tight text-slate-900">
                {formatBaht(primary?summary.subtotal:summary.total)}
              </p>
              <p className="text-2xs leading-tight text-slate-500">
                {primary?tr("ค่าสินค้าเท่านั้น · ยังไม่รวมค่าจัดส่ง","Items only · delivery excluded","ပစ္စည်းတန်ဖိုးသာ · ပို့ဆောင်ခမပါ"):<>{t("cart.subtotal")} {formatBaht(summary.subtotal)} · {t("cart.discount")}{" "}
                {formatBaht(summary.discount)} · {t("cart.shipping")} {formatBaht(summary.shipping)}</>}
              </p>
              <span className="mt-0.5 flex items-center gap-1 text-2xs font-medium text-brand">
                {t("cartPage.orderSummary")}
                <ChevronUp className="size-3" />
              </span>
            </button>

{overUnitLimit && (
              <p className="order-last w-full flex items-start gap-1.5 rounded-lg bg-amber-50 px-3 py-2 text-2xs font-medium text-amber-700">
                <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
                {t("cartPage.overUnitLimit", { count: selectedUnits, limit: MAX_ORDER_UNITS })}
              </p>
            )}
            <Button
              className="h-12 flex-1 gap-1.5 rounded-xl bg-slate-900 text-white hover:bg-slate-800"
              style={{ minWidth: 0, flexShrink: 1 }}
              disabled={checkoutBlocked || selectedLines.length === 0 || overUnitLimit}
              onClick={handleCheckout}
            >
              <ShoppingCart className="size-4 shrink-0" />
              <span className="min-w-0 truncate">
                {selectedLines.length > 0
                  ? t("cartPage.checkoutSelected", { count: summary.itemCount })
                  : t("cart.checkout")}
              </span>
            </Button>
          </div>
        </div>
      )}

      {/* ── Order summary bottom sheet ────────────────────────────────
          Read-only breakdown of what is currently ticked, grouped by shop. */}
      <Sheet open={summaryOpen} onOpenChange={setSummaryOpen}>
        <SheetContent
          side="bottom"
          className="max-h-[85vh] rounded-t-2xl border-slate-200 p-0 pb-[env(safe-area-inset-bottom)]"
        >
          <SheetHeader className="border-b border-slate-100 px-5 py-4 text-left">
            <SheetTitle className="text-base font-bold tracking-tight text-slate-900">
              {t("cartPage.orderSummary")}
            </SheetTitle>
            <SheetDescription className="text-xs">
              {t("cartPage.selectedItems", { count: summary.itemCount })}
            </SheetDescription>
          </SheetHeader>

          <div className="min-h-0 flex-1 overflow-y-auto px-5 pb-2">
            {shopSummaries.length === 0 ? (
              <p className="py-8 text-center text-sm text-slate-400">{t("cartPage.selectAll")}</p>
            ) : (
              <div className="space-y-4">
                {shopSummaries.map((shop) => (
                  <section key={shop.key} className="overflow-hidden rounded-xl border border-slate-200">
                    <div className="flex min-w-0 items-center gap-2 border-b border-slate-100 bg-slate-50 px-4 py-2.5">
                      <Store className="size-3.5 shrink-0 text-brand" />
                      <p className="min-w-0 truncate text-xs font-semibold text-slate-700">
                        {shop.shopName}
                      </p>
                      <span className="ml-auto shrink-0 text-xs font-bold tabular-nums text-slate-900">
                        {formatBaht(shop.summary.subtotal)}
                      </span>
                    </div>
                    <ul className="divide-y divide-slate-100">
                      {shop.lines.map((line) => (
                        <li key={line.id} className="flex items-start justify-between gap-3 px-4 py-3">
                          <div className="min-w-0">
                            <p className="truncate text-sm font-medium text-slate-900">{line.name}</p>
                            {line.variantOptionLabels && (
                              <p className="mt-0.5 truncate text-xs text-brand">
                                {line.variantOptionLabels}
                              </p>
                            )}
                            <p className="mt-0.5 text-xs tabular-nums text-slate-400">
                              {formatBaht(line.price)} × {line.qty}
                            </p>
                            {line.wholesale && line.packSize != null && (
                              <p className="mt-0.5 text-2xs font-semibold text-accent-foreground">
                                {t("cart.wholesaleBadge", {
                                  packs: line.packs ?? 0,
                                  size: line.packSize,
                                  price: line.pricePerPack ?? "",
                                })}
                              </p>
                            )}
                          </div>
                          <p className="shrink-0 text-sm font-semibold tabular-nums text-slate-900">
                            {formatBaht(line.qty * line.price)}
                          </p>
                        </li>
                      ))}
                    </ul>
                  </section>
                ))}
              </div>
            )}
          </div>

          <div className="border-t border-slate-100 px-5 py-4 text-sm">
            <SummaryRow label={t("cart.subtotal")} value={formatBaht(summary.subtotal)} />
            {!primary&&<SummaryRow label={t("cart.discount")} value={formatBaht(summary.discount)} />}
            <SummaryRow
              label={t("cart.shipping")}
              value={primary?tr("ตรวจสอบในขั้นตอนเลือกขนส่ง","Calculated after delivery selection","ပို့ဆောင်မှုရွေးချယ်ပြီးမှ စစ်ဆေးမည်"):summary.shipping > 0 ? formatBaht(summary.shipping) : t("checkout.shippingFree")}
            />
            <div className="mt-3 flex items-center justify-between border-t border-slate-100 pt-3">
              <span className="text-sm font-medium text-slate-500">{primary?tr("ยอดสินค้า (ไม่รวมค่าจัดส่ง)","Items subtotal (delivery excluded)","ပစ္စည်းစုစုပေါင်း (ပို့ဆောင်ခမပါ)"):t("cart.total")}</span>
              <span className="text-xl font-bold tabular-nums tracking-tight text-slate-900">
                {formatBaht(primary?summary.subtotal:summary.total)}
              </span>
            </div>
          </div>

          <div className="flex flex-col gap-2 px-5 pb-1">
{overUnitLimit && (
              <p className="flex items-start gap-1.5 rounded-lg bg-amber-50 px-3 py-2 text-2xs font-medium text-amber-700">
                <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
                {t("cartPage.overUnitLimit", { count: selectedUnits, limit: MAX_ORDER_UNITS })}
              </p>
            )}
          </div>
          <div className="flex flex-col gap-2 border-t border-slate-100 px-5 py-4">
            <Button
              className="w-full gap-1.5 bg-slate-900 text-white hover:bg-slate-800"
              disabled={checkoutBlocked || selectedLines.length === 0 || overUnitLimit}
              onClick={handleCheckout}
            >
              <ShieldCheck className="size-4" />
              {selectedLines.length > 0
                ? t("cartPage.checkoutSelected", { count: summary.itemCount })
                : t("cart.checkout")}
            </Button>
            {allState !== "all" && (
              <Button
                variant="outline"
                className="w-full border-slate-200 text-slate-700"
                disabled={checkoutBlocked||purchasable.length===0}
                onClick={handleSelectAll}
              >
                {tr("เลือกทุกสินค้าที่ซื้อได้","Select all available items","ဝယ်ယူနိုင်သမျှ ရွေးပါ")}
              </Button>
            )}
            <p className="flex items-center justify-center gap-1 text-center text-2xs text-slate-400">
              <ShieldCheck className="size-3.5 text-brand" />
              {t("cartPage.checkoutNote")}
            </p>
          </div>
        </SheetContent>
      </Sheet>

      <ShopFooter />
    </div>
  );
}
