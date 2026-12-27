import { publicOnly } from "@velnox/shared/lib/public-catalog";
import { CenterFlashHost } from "@velnox/shared/lib/flash-toast";
import { useAuth } from "@velnox/shared/hooks/use-auth";
import { RequireAuth } from "@velnox/shared/components/RequireAuth";
import { uuid } from "@/lib/provisional-sandbox";
import { CartProvider } from "@/lib/cart";
import { CookieConsentProvider } from "@/lib/cookie-consent";
import { LanguageProvider, useLanguage } from "@/lib/i18n";
import {
  RootErrorBoundary,
  RouteSyncer,
  SiteSuspense,
} from "@velnox/shared/lib/app-shell";
import { siteBasename, buyerQaCommerce } from "@velnox/shared/lib/sites";
import { initMonitoring } from "@velnox/shared/lib/monitoring";

if (!publicOnly) initMonitoring();
import { MobileTabBar, type MobileTabItem } from "@velnox/shared/components/MobileTabBar";
import { RealtimeProvider } from "@velnox/shared/components/RealtimeProvider";
import { CUSTOMER_MEMORY_ENABLED } from "@velnox/shared/lib/features";
import { IdentityMerge } from "@velnox/shared/lib/track";
import { Home, ReceiptText, ShoppingCart, Store, User } from "lucide-react";
import { lazy, useEffect } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter, Route, Routes, useLocation, Navigate } from "react-router";
import "../../../packages/shared/src/index.css";

/**
 * VelShop mobile bottom navigation — app-like fixed tab bar.
 *
 * Five tabs: home · market · orders · cart · profile, matching the
 * storefront split (Home = discovery, Market = the complete catalogue). Cart
 * stays in the bottom tab bar for quick access. Active tab uses the Velnox
 * accent; the bar is hidden from `md` up, where the header navigation takes over.
 */
function ShopTabBar() {
  const { t } = useLanguage();
  const items: MobileTabItem[] = [
    { to: "/", label: t("nav.home"), icon: Home, activeMatch: (p) => p === "/" },
    { to: "/products", label: t("nav.market"), icon: Store },
    { to: "/orders", label: t("nav.orders"), icon: ReceiptText },
    { to: "/cart", label: t("nav.cart"), icon: ShoppingCart },
    { to: "/profile", label: t("nav.profile"), icon: User },
  ];
  return <MobileTabBar items={publicOnly ? items.slice(0, 2) : items} />;
}

/**
 * Global route scroll restoration — every page navigation (incl. back/forward)
 * starts at the top. Keyed on pathname only so in-page state changes
 * (sheets, drawers, modals, query updates) never reset scroll.
 */
function ScrollToTop() {
  const { pathname } = useLocation();
  useEffect(() => {
    if ("scrollRestoration" in history) history.scrollRestoration = "manual";
    window.scrollTo({ top: 0, left: 0, behavior: "instant" });
  }, [pathname]);
  return null;
}

const ShopHome = lazy(() => import("@/pages/ShopHome"));
const ShopProducts = lazy(() => import("@/pages/ShopProducts"));
const ShopCategories = lazy(() => import("@/pages/ShopCategories"));
const ShopProductDetail = lazy(() => import("@/pages/ShopProductDetail"));
const ShopDetail = lazy(() => import("@/pages/ShopDetail"));
const ShopSandboxCheckout=lazy(()=>import("@/pages/ShopSandboxCheckout"));
function SandboxReturn({children}:{children:React.ReactNode}){
  const {search}=useLocation();
  const c=new URLSearchParams(search).get("checkout");
  // This flag is never proof of payment. Only the authenticated order endpoint is.
  if(window.location.origin==="https://velshop.pages.dev"&&(c==="return"||c==="cancel")){
    try{const orderId=sessionStorage.getItem("velnox.provisional.sandbox.order");if(uuid(orderId))return <Navigate replace to={"/sandbox-checkout?orderId="+encodeURIComponent(orderId)}/>;}catch{}
  }
  return children;
}
const ShopCart = lazy(() => import("@/pages/ShopCart"));
const ShopCheckout = lazy(() => import("@/pages/ShopCheckout"));
const ShopPrimaryCheckoutReturn = lazy(() => import("@/pages/ShopPrimaryCheckoutReturn"));
const ShopCheckoutSuccess = lazy(() => import("@/pages/ShopCheckoutSuccess"));
const ShopCheckoutCancel = lazy(() => import("@/pages/ShopCheckoutCancel"));
const PrimaryBuyerOrders=lazy(()=>import("@/pages/PrimaryBuyerOrders"));
function BuyerOrderSurface({children,detail=false,mode="detail"}:{children:React.ReactNode;detail?:boolean;mode?:"detail"|"tracking"|"payment"}){const {user,isLoading}=useAuth();return isLoading?null:user?.accountType==="marketplace"?<PrimaryBuyerOrders detail={detail} mode={mode}/>:children;}
const MyOrders = lazy(() => import("@/pages/MyOrders"));
const ShopOrderDetail = lazy(() => import("@/pages/ShopOrderDetail"));
const ShopTracking = lazy(() => import("@/pages/ShopTracking"));
const ShopPaymentQr = lazy(() => import("@/pages/ShopPaymentQr"));
const ShopWishlist = lazy(() => import("@/pages/ShopWishlist"));
const ShopAddresses = lazy(() => import("@/pages/ShopAddresses"));
const ShopProfile = lazy(() => import("@/pages/ShopProfile"));
const ShopAccount = lazy(() => import("@/pages/ShopAccount"));
const ShopHelp = lazy(() => import("@/pages/ShopHelp"));
const ShopNotifications = lazy(() => import("@/pages/ShopNotifications"));
const ShopChat = lazy(() => import("@/pages/ShopChat"));
const PrimaryBuyerChat=lazy(()=>import("@/pages/PrimaryBuyerChat"));
function BuyerChatSurface(){const {user,isLoading}=useAuth();return isLoading?null:user?.accountType==="marketplace"?<PrimaryBuyerChat/>:<ShopChat/>;}
const ShopSettings=lazy(()=>import("@/pages/ShopSettings"));
const CookiePolicy = lazy(() => import("@/pages/CookiePolicy"));
const PrelaunchPolicy = lazy(() => import("@/pages/PrelaunchPolicy"));
const AuthPage = lazy(() => import("@velnox/shared/pages/Auth"));
const NotFound = lazy(() => import("@velnox/shared/pages/NotFound"));

createRoot(document.getElementById("root")!).render(
  <RootErrorBoundary>
    <LanguageProvider>
      {/* PARKED (2026-10-14): Customer Memory is off, so the guest → account
          identity merge is not mounted. The component stays in the bundle-ready
          source and the flag restores it. */}
      {!publicOnly && !buyerQaCommerce && CUSTOMER_MEMORY_ENABLED && <IdentityMerge />}
      <BrowserRouter basename={publicOnly ? "/" : siteBasename("velshop")}>
      <ScrollToTop />
      {!publicOnly && <RouteSyncer />}
      {!publicOnly && !buyerQaCommerce && <RealtimeProvider />}
      <CartProvider>
      <CookieConsentProvider>
      <div className="site-app">
      <SiteSuspense>
        <Routes>
          <Route path="/" element={<ShopHome />} />
          <Route path="/products" element={<ShopProducts />} />
          <Route path="/categories" element={<ShopCategories />} />
          <Route path="/terms" element={<PrelaunchPolicy kind="terms" />} />
          <Route path="/privacy" element={<PrelaunchPolicy kind="privacy" />} />
          <Route path="/settings" element={<ShopSettings/>}/>
          {!publicOnly && <><Route path="/products/:productId" element={<ShopProductDetail />} />
          <Route path="/shops/:shopId" element={<ShopDetail />} />
          <Route path="/cart" element={<SandboxReturn><ShopCart /></SandboxReturn>} />
          <Route path="/sandbox-checkout" element={<ShopSandboxCheckout/>}/>
          <Route
            path="/checkout"
            element={
              <RequireAuth>
                <ShopCheckout />
              </RequireAuth>
            }
          />
          <Route path="/checkout/return" element={<RequireAuth><ShopPrimaryCheckoutReturn/></RequireAuth>} />
          <Route path="/checkout/success" element={<ShopCheckoutSuccess />} />
          <Route path="/checkout/cancel" element={<ShopCheckoutCancel />} />
          <Route
            path="/orders"
            element={
              <SandboxReturn><RequireAuth>
                <BuyerOrderSurface><MyOrders /></BuyerOrderSurface>
              </RequireAuth></SandboxReturn>
            }
          />
          <Route
            path="/orders/:orderId"
            element={
              <RequireAuth>
                <BuyerOrderSurface detail><ShopOrderDetail /></BuyerOrderSurface>
              </RequireAuth>
            }
          />
          <Route
            path="/orders/:orderId/tracking"
            element={
              <RequireAuth>
                <BuyerOrderSurface detail mode="tracking"><ShopTracking /></BuyerOrderSurface>
              </RequireAuth>
            }
          />
          <Route
            path="/orders/:orderId/pay"
            element={
              <RequireAuth>
                <BuyerOrderSurface detail mode="payment"><ShopPaymentQr /></BuyerOrderSurface>
              </RequireAuth>
            }
          />
          <Route
            path="/wishlist"
            element={
              <RequireAuth>
                <ShopWishlist />
              </RequireAuth>
            }
          />
          <Route
            path="/addresses"
            element={
              <RequireAuth>
                <ShopAddresses />
              </RequireAuth>
            }
          />
          <Route
            path="/profile"
            element={
              <RequireAuth>
                <ShopProfile />
              </RequireAuth>
            }
          />
          <Route
            path="/profile/account"
            element={
              <RequireAuth>
                <ShopAccount />
              </RequireAuth>
            }
          />
          <Route
            path="/chat"
            element={
              <RequireAuth>
                <BuyerChatSurface />
              </RequireAuth>
            }
          />
          <Route
            path="/notifications"
            element={
              <RequireAuth>
                <ShopNotifications />
              </RequireAuth>
            }
          />
          <Route path="/help" element={<ShopHelp />} />
          <Route path="/auth" element={<AuthPage />} />
          <Route path="/cookies" element={<CookiePolicy />} />
          </>}
          <Route path="*" element={publicOnly ? <ShopProducts /> : <NotFound />} />
        </Routes>
      </SiteSuspense>
      </div>
      <ShopTabBar />
      </CookieConsentProvider>
    </CartProvider>
    </BrowserRouter>
    {/* ONE notification surface for the whole shop: every `toast.*` call
        renders as the centred flash, the same one "added to cart" uses. */}
    <CenterFlashHost />
    </LanguageProvider>
  </RootErrorBoundary>,
);
