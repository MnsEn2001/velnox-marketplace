import { Logo } from "@velnox/shared/components/Logo";
import { Button } from "@velnox/shared/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@velnox/shared/components/ui/sheet";
import { useAuth } from "@velnox/shared/hooks/use-auth";
import { useCart } from "@/lib/cart";
import { isCartLinePurchasable,cartLineMaxQuantity } from "@/lib/cart-availability";
import { useLanguage } from "@/lib/i18n";
import { formatBaht } from "@velnox/shared/lib/shop";
import { ImageOff, LogIn, Minus, Plus, ShoppingCart, Trash2, UserPlus, Loader2, RefreshCw } from "lucide-react";
import { useLocation, useNavigate } from "react-router";

interface CartDrawerProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function CartDrawer({ open, onOpenChange }: CartDrawerProps) {
  const { lines, count, setQty, remove, syncing, mutating, error, reload } = useCart();
  const { isAuthenticated, isLoading } = useAuth();
  const { t,lang } = useLanguage();
  const tr=(th:string,en:string,my:string)=>lang==="th"?th:lang==="my"?my:en;
  const blocked=syncing||mutating||!!error||isLoading;
  const available=lines.filter(isCartLinePurchasable);
  const total=available.reduce((sum,line)=>sum+line.qty*line.price,0);
  const navigate = useNavigate();
  const location=useLocation();
  const returnTo=encodeURIComponent(location.pathname+location.search);

  const goCheckout = () => {
    onOpenChange(false);
    navigate(isAuthenticated ? "/cart" : "/auth?returnTo=/cart");
  };

  const goLogin = () => {
    onOpenChange(false);
    navigate("/auth?returnTo="+returnTo);
  };

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent className="flex w-full max-w-full flex-col gap-0 overflow-hidden p-0 sm:max-w-md">
        <SheetHeader className="border-b border-slate-200 px-5 py-4 text-left">
          <SheetTitle className="flex items-center gap-2 text-base">
            <ShoppingCart className="size-4 text-brand" />
            {t("cart.title")}
            {count > 0 && (
              <span className="rounded-full bg-slate-900 px-2 py-0.5 text-xs font-semibold text-white">
                {count}
              </span>
            )}
          </SheetTitle>
          <SheetDescription className="sr-only">{t("cartDrawer.summary")}</SheetDescription>
        </SheetHeader>

        {!isAuthenticated ? (
          <div className="flex flex-1 flex-col items-center justify-center gap-5 px-6 py-16 text-center">
            <span className="flex size-14 items-center justify-center rounded-2xl bg-slate-100">
              <ShoppingCart className="size-6 text-slate-400" />
            </span>
            <div>
              <p className="text-sm font-semibold text-slate-900">{t("cartDrawer.authRequired")}</p>
              <p className="mt-1 text-xs leading-5 text-slate-400">{t("cartDrawer.authDesc")}</p>
            </div>
            <div className="flex w-full flex-col gap-2 sm:flex-row sm:justify-center">
              <Button
                className="gap-1.5 bg-slate-900 text-white hover:bg-slate-800"
                onClick={goLogin}
              >
                <LogIn className="size-4" />
                {t("cartDrawer.loginCta")}
              </Button>
              <Button
                variant="outline"
                className="gap-1.5 border-slate-200 text-slate-700"
                onClick={() => {
                  onOpenChange(false);
                  navigate("/auth?mode=register&returnTo="+returnTo);
                }}
              >
                <UserPlus className="size-4" />
                {t("cartDrawer.registerCta")}
              </Button>
            </div>
          </div>
        ) : syncing ? (<div className="flex flex-1 items-center justify-center gap-2 text-sm text-slate-600" role="status"><Loader2 className="size-4 animate-spin"/>{t("cartPage.loading")}</div>
        ) : error&&lines.length===0 ? (<div role="alert" className="flex flex-1 flex-col items-center justify-center gap-4 p-5 text-center text-sm text-amber-800"><p>{tr("ยืนยันตะกร้าไม่ได้ กรุณาลองใหม่","Cart unavailable. Please retry.","ခြင်းကို မဖွင့်နိုင်ပါ။ ထပ်မံစမ်းပါ။")}</p><Button onClick={reload} className="min-h-11 gap-2" variant="outline"><RefreshCw className="size-4"/>{t("common.retry")}</Button></div>
        ) : lines.length === 0 ? (
          <div className="flex flex-1 flex-col items-center justify-center gap-4 px-6 py-16 text-center">
            <span className="flex size-14 items-center justify-center rounded-2xl bg-slate-100">
              <ShoppingCart className="size-6 text-slate-400" />
            </span>
            <div>
              <p className="text-sm font-semibold text-slate-900">{t("cartDrawer.emptyTitle")}</p>
              <p className="mt-1 text-xs leading-5 text-slate-400">{t("cartDrawer.emptyDesc")}</p>
            </div>
            <Button
              variant="outline"
              className="border-slate-200 text-slate-700"
              onClick={() => {
                onOpenChange(false);
                navigate("/");
              }}
            >
              {t("cartDrawer.viewProducts")}
            </Button>
          </div>
        ) : (
          <>
            <div className="flex-1 space-y-4 overflow-y-auto px-4 py-4">
              {error&&<div role="alert" className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800"><p>{tr("ยืนยันตะกร้าไม่ได้ กรุณาลองใหม่","Cart could not be confirmed. Please retry.","ခြင်းကို အတည်မပြုနိုင်ပါ။")}</p><Button variant="outline" className="mt-2 min-h-11" onClick={reload}>{t("common.retry")}</Button></div>}
              {lines.length>available.length&&<p className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800">{tr("มีสินค้าที่ซื้อไม่ได้ กรุณาจัดการรายการในตะกร้า","Some items cannot be purchased. Review your cart.","ဝယ်ယူ၍မရသောပစ္စည်းများရှိပါသည်။")}</p>}
              {lines.map((line) => (
                <div
                  key={`${line.productId}::${line.variantId ?? ""}`}
                  className="grid min-w-0 grid-cols-[auto_minmax(0,1fr)] items-start gap-3 rounded-xl border border-slate-200 p-3"
                >
                  {line.imageUrl ? (
                    <img
                      src={line.imageUrl}
                      alt={line.name}
                      className="size-14 shrink-0 rounded-lg border border-slate-100 object-cover"
                      loading="lazy"
                    />
                  ) : (
                    <span className="flex size-14 shrink-0 items-center rounded-lg bg-slate-50">
                      <ImageOff className="size-4 text-slate-300" />
                    </span>
                  )}
                  <div className="min-w-0 flex-1">
                    <p className="block min-w-0 max-w-full truncate text-sm font-medium text-slate-900" title={line.name} style={{ overflowWrap: "anywhere" }}>{line.name}</p>
                    {line.variantOptionLabels && (
                      <p className="mt-0.5 text-xs text-brand font-medium">{line.variantOptionLabels}</p>
                    )}
                    <p className="mt-0.5 text-xs text-slate-400">
                      {line.eligible===false?"—":formatBaht(line.price)} {line.eligible!==false&&t("cart.perUnit", { unit: line.unit })}
                    </p>
                    {!isCartLinePurchasable(line)&&<p className="mt-1 text-xs font-medium text-amber-700">{tr("กรุณาตรวจสอบสต็อก","Check availability","လက်ကျန်စစ်ဆေးပါ")}</p>}
                    <div className="mt-2 flex items-center gap-1">
                      <Button
                        variant="outline"
                        size="icon"
                        className="size-11 shrink-0 border-slate-200 text-slate-600"
                        disabled={blocked||line.qty<=1||cartLineMaxQuantity(line)===0}
                        onClick={() => setQty(line.productId, Math.min(line.qty-1,cartLineMaxQuantity(line)), line.variantId)}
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
                        onClick={() => setQty(line.productId, line.qty + 1, line.variantId)}
                        disabled={blocked||line.qty>=cartLineMaxQuantity(line)}
                        aria-label={t("cartDrawer.ariaIncrease")}
                      >
                        <Plus className="size-3" />
                      </Button>
                    </div>
                  </div>
                  <div className="col-start-2 flex min-w-0 items-center justify-between gap-2">
                    <p className="text-sm font-semibold tabular-nums text-slate-900">
                      {isCartLinePurchasable(line)?formatBaht(line.qty * line.price):"—"}
                    </p>
                    <Button
                      variant="ghost"
                      size="icon"
                      className="size-11 text-slate-400 hover:text-red-600"
                      disabled={blocked}
                      onClick={() => remove(line.productId, line.variantId)}
                      aria-label={t("cartDrawer.ariaRemove", { name: line.name })}
                    >
                      <Trash2 className="size-3.5" />
                    </Button>
                  </div>
                </div>
              ))}
            </div>

            <div className="border-t border-slate-200 px-5 py-4">
              <div className="flex items-center justify-between">
                <p className="text-sm text-slate-500">{tr("ยอดสินค้าที่ซื้อได้ (ไม่รวมค่าส่ง)","Available items subtotal (excl. delivery)","ဝယ်နိုင်သောပစ္စည်း စုစုပေါင်း")}</p>
                <p className="text-xl font-bold tabular-nums tracking-tight text-slate-900">
                  {formatBaht(total)}
                </p>
              </div>
              <Button
                className="mt-3 w-full gap-1.5 bg-slate-900 text-white hover:bg-slate-800"
                onClick={goCheckout}
                disabled={isLoading}
              >
                <ShoppingCart className="size-4" />
                {tr("ดูและเลือกสินค้าในตะกร้า","Review and select cart items","ခြင်းတွင်ပစ္စည်းရွေးပါ")}
              </Button>
            </div>
          </>
        )}

        <div className="flex items-center justify-center gap-2 border-t border-slate-100 bg-slate-50 px-5 py-3">
          <Logo />
          <p className="text-2xs text-slate-400">{t("cartDrawer.tagline")}</p>
        </div>
      </SheetContent>
    </Sheet>
  );
}
