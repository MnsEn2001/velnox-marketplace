import { CatalogFixtureNotice } from "@/components/shop/CatalogFixtureNotice";
import {cartAddMessage} from "@/lib/cart-add-result";
import {useWishlist} from "@/lib/primary-wishlist";
import { ShopFooter } from "@/components/shop/ShopFooter";
import { ShopHeader } from "@/components/shop/ShopHeader";
import { ProductCard } from "@/components/shop/ProductCard";
import { ProductSelectionSheet } from "@/components/shop/ProductSelectionSheet";
import { useLanguage } from "@/lib/i18n";
import { Badge } from "@velnox/shared/components/ui/badge";
import { Button } from "@velnox/shared/components/ui/button";
import { Skeleton } from "@velnox/shared/components/ui/skeleton";
import { api } from "@velnox/shared/lib/api-routes";
import { useCart } from "@/lib/cart";
import { formatBaht, type StoreProduct } from "@velnox/shared/lib/commerce";
import { useTracking } from "@velnox/shared/lib/track";
import { setSeo } from "@/lib/seo";
import { useAction } from "@velnox/shared/lib/api-routes";
import { ArrowLeft, ChevronDown, ChevronUp, MessageCircle, Package, Search, Store, X } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router";
import {startPrimaryChat} from "@velnox/shared/lib/primary-chat";
import { useAuth } from "@velnox/shared/hooks/use-auth";
import { toast } from "@velnox/shared/lib/flash-toast";

interface ShopRow {
  id: string;
  sellerId: string;
  name: string;
  slug: string | null;
  description: string | null;
  logo: string | null;
  cover: string | null;
  imageUrl: string | null;
  announcement: string | null;
  status: string;
  currency: string;
  createdAt: number;
  productCount: number;
  orderCount: number;
  rating: number | null;
  reviewCount: number;
}

export default function ShopDetail() {
  const { t,lang } = useLanguage();
  const { shopId } = useParams<{ shopId: string }>();
  const shopDetail = useAction(api.customer.shopDetail);
  const { add } = useCart();
  const { track } = useTracking();
  const navigate = useNavigate();
  const { isAuthenticated,user } = useAuth();
  const createConversation = useAction(api.customer.createConversationAction);
  const [shop, setShop] = useState<ShopRow | null>(null);
  const [products, setProducts] = useState<StoreProduct[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const wishlist=useWishlist();
  const wishlistIds=wishlist.ids, wishTogglingId=wishlist.busyId;
  const [descExpanded, setDescExpanded] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [sortBy, setSortBy] = useState<string>("newest");
  const [stockOnly, setStockOnly] = useState(false);
  const [revision, setRevision] = useState(0);
  const [selectedProduct, setSelectedProduct] = useState<StoreProduct | null>(null);
  const [chatStarting, setChatStarting] = useState(false);
  const chatStartRef=useRef<AbortController|null>(null);
  useEffect(()=>{setChatStarting(false);return()=>{chatStartRef.current?.abort();chatStartRef.current=null}},[user?.id,shopId]);


  /** Storefront → shop thread. The product context is optional; the shop is not. */
  const startShopChat = useCallback(async () => {
    if (!shop||chatStartRef.current) return;
    if (!isAuthenticated) {
      navigate("/auth?returnTo=" + encodeURIComponent(`/shops/${shopId}`));
      return;
    }
    const c=new AbortController();chatStartRef.current=c;setChatStarting(true);
    try {
      const conv = user?.accountType==="marketplace"?await startPrimaryChat(user.id,shop.id,AbortSignal.any([c.signal,AbortSignal.timeout(20000)])):await createConversation({ shopId: shop.id });
      if(c.signal.aborted)return;
      navigate(`/chat?conv=${encodeURIComponent(conv.id)}`);
    } catch (err) {
      if(!c.signal.aborted)toast.error(t("chat.startError"));
    } finally {
      if(chatStartRef.current===c){chatStartRef.current=null;setChatStarting(false)}
    }
  }, [shop, isAuthenticated, user, navigate, shopId, createConversation, t]);

  const handleWishlist = async (product: StoreProduct) => {
    if (!isAuthenticated) {
      navigate("/auth?returnTo=" + encodeURIComponent(`/shops/${shopId}`));
      return;
    }
    if(!wishlist.rows){void wishlist.retry();toast.error(t("productDetail.wishlistFailed"));return;}
    if(wishlist.busyId||!wishlist.writable)return;
    try {
      const saved=await wishlist.change(product.id,!wishlistIds.has(product.id));
      toast.success(saved ? t("productDetail.wishlistAdded") : t("productDetail.wishlistRemoved"));
    } catch {toast.error(t("productDetail.wishlistFailed"));}
  };

  useEffect(() => {
    if (!shopId) return;
    let active = true;
    setLoading(true);
    setError(null);
    setShop(null);
    setProducts([]);
    void (async () => {
      try {
        const res = await shopDetail({ shopId });
        if (!active) return;
        if (!res?.shop || res.shop.id !== shopId || !Array.isArray(res.products)) throw Error("Invalid storefront");
        setShop(res.shop as ShopRow);
        setProducts((res.products as StoreProduct[]).filter(p=>p.shopId===shopId));
      } catch {
        if (active) setError(t("shopDetail.loadError"));
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => { active = false; };
  }, [shopId, shopDetail, t, revision]);

  useEffect(() => {
    setSearchQuery("");
    setSortBy("newest");
    setStockOnly(false);
    setDescExpanded(false);
  }, [shopId]);

  useEffect(() => {
    if (!shop) return;
    setSeo({
      title: `${shop.name} — VelShop`,
      description: shop.description ?? t("shopDetail.notFoundDesc"),
      ogType: "website",
    });
  }, [shop, t]);


  // Track shop visit
  useEffect(() => {
    if (!shop) return;
    track("SHOP_VIEW", { entityId: shop.id, value: shop.name });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shop?.id]);

  const handleAdd = async (product: StoreProduct) => {
    if(window.location.origin==="https://velshop.pages.dev"){navigate(`/products/${product.id}`);return;}
    const result=await add(
      { id: product.id, name: product.name, unit: product.unit, price: product.price, stock: product.inventory?.available ?? product.inventory?.quantity ?? 0 },
      1,
    );
    if(!result.ok){toast.error(t(cartAddMessage(result)));return;}
    toast.success(t("shopDetail.added"));
  };

  // Filter + sort products
  const filteredProducts = products
    .filter((p) => {
      if (stockOnly && (p.inventory?.available ?? p.inventory?.quantity ?? 0) <= 0) return false;
      return p.name.toLocaleLowerCase().includes(searchQuery.trim().toLocaleLowerCase());
    })
    .sort((a, b) => {
      if (sortBy === "price_asc") return a.price - b.price;
      if (sortBy === "price_desc") return b.price - a.price;
      return b.createdAt - a.createdAt; // newest
    });

  // ── Loading state ──
  if (loading || (shop && shop.id !== shopId)) {
    return (
      <div className="min-h-screen bg-background pb-28 text-slate-900 md:pb-12">
        <ShopHeader />
        <main className="mx-auto w-full max-w-6xl px-4 py-10 sm:px-6">
          {/* Cover skeleton */}
          <Skeleton className="h-24 rounded-2xl sm:h-32" />
          {/* Logo + info skeleton */}
          <div className="relative -mt-10 flex flex-col gap-4 px-4 sm:px-6">
            <Skeleton className="size-20 shrink-0 rounded-2xl border-4 border-white sm:size-24" />
            <div className="space-y-2">
              <Skeleton className="h-6 w-48" />
              <Skeleton className="h-4 w-32" />
              <Skeleton className="h-4 w-64" />
            </div>
          </div>
          {/* Product skeletons */}
          <div className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
            {Array.from({ length: 8 }).map((_, i) => (
              <Skeleton key={i} className="aspect-square rounded-xl" />
            ))}
          </div>
        </main>
      </div>
    );
  }

  // ── Error state ──
  if (error || !shop) {
    return (
      <div className="min-h-screen bg-background pb-28 text-slate-900 md:pb-12">
        <ShopHeader />
        <main className="mx-auto flex w-full max-w-6xl flex-col items-center px-4 py-24 text-center sm:px-6">
          <Store className="size-10 text-slate-300" />
          <h1 className="mt-4 text-xl font-bold text-slate-900">{t("shopDetail.notFound")}</h1>
          <p className="mt-2 text-sm text-slate-500">{error ?? t("shopDetail.notFoundDesc")}</p>
          {error && <Button className="mt-6 min-h-11" onClick={()=>setRevision(v=>v+1)}>{t("common.retry")}</Button>}
          <Button className="mt-3 gap-1.5 bg-slate-900 text-white hover:bg-slate-800" asChild>
            <Link to="/">
              <ArrowLeft className="size-4" />
              {t("shopDetail.backHome")}
            </Link>
          </Button>
        </main>
      </div>
    );
  }

  const coverUrl = shop.cover || shop.imageUrl;
  const logoUrl = shop.logo || shop.imageUrl;
  const descriptionLong = (shop.description ?? "").length > 120;

  return (
    <div className="min-h-screen bg-background pb-28 text-slate-900 md:pb-12">
      <ShopHeader />

      <main className="mx-auto w-full max-w-6xl px-4 py-4 sm:px-6 sm:py-6">
        {/* Back navigation */}
        <Link to="/products" className="inline-flex min-h-11 items-center gap-1.5 text-sm text-slate-600 transition-colors hover:text-slate-900">
          <ArrowLeft className="size-4" />
          {t("nav.market")}
        </Link>

        <CatalogFixtureNotice items={products} shopName={shop.name}/>
        {/* ── Shop Header (compact) ── */}
        <section className="mt-3 overflow-hidden rounded-xl border border-slate-200 bg-white">
          {/* Cover image — smaller on mobile */}
          <div className={`relative w-full overflow-hidden ${coverUrl ? "h-24 sm:h-36" : "h-5 sm:h-7"}`}>
            {coverUrl ? (
              <img src={coverUrl} alt="" className="size-full object-cover" />
            ) : (
              <div className="size-full bg-gradient-to-r from-brand-deep via-brand to-brand-light" />
            )}
          </div>

          {/* Logo + Info */}
          <div className="relative flex flex-row items-start gap-3 px-3 pb-4 sm:flex-row sm:items-start sm:px-6 sm:pb-5 pt-3">
            {/* Logo — smaller on mobile */}
            <span className="flex size-16 shrink-0 items-center justify-center overflow-hidden rounded-xl border-3 border-white bg-accent shadow-sm sm:size-20">
              {logoUrl ? (
                <img src={logoUrl} alt={shop.name} className="size-full object-cover" />
              ) : (
                <Store className="size-6 text-brand sm:size-7" />
              )}
            </span>

            {/* Name + Stats */}
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-1.5">
                <h1 className="text-lg font-bold tracking-tight text-slate-900 sm:text-xl">{shop.name}</h1>
              </div>

              {/* Stats row */}
              <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-slate-600 sm:mt-1.5 sm:text-sm">
                <span className="flex items-center gap-1">
                  <Package className="size-3" />
                  {t("shopDetail.productCount", { count: shop.productCount })}
                </span>
              </div>

              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => void startShopChat()}
                disabled={chatStarting}
                className="mt-3 min-h-11 gap-1.5 rounded-lg border-slate-200 text-sm font-semibold text-slate-700 hover:bg-slate-50"
              >
                <MessageCircle className="size-3.5 text-brand" />
                {chatStarting ? t("common.loading") : t("chat.chatWithShop")}
              </Button>

              {/* Description — max 2 lines */}
              {shop.description && (
                <div className="mt-2">
                  <p
                    className={`max-w-2xl text-xs leading-5 text-slate-500 sm:text-sm sm:leading-6 ${!descExpanded && descriptionLong ? "line-clamp-2" : ""}`}
                  >
                    {shop.description}
                  </p>
                  {descriptionLong && (
                    <button
                      type="button"
                      onClick={() => setDescExpanded(!descExpanded)}
                      aria-expanded={descExpanded}
                      className="mt-0.5 flex min-h-11 items-center gap-0.5 text-sm font-medium text-brand hover:text-emerald-700"
                    >
                      {descExpanded ? t("shopDetail.showLess") : t("shopDetail.showMore")}
                      {descExpanded ? <ChevronUp className="size-3" /> : <ChevronDown className="size-3" />}
                    </button>
                  )}
                </div>
              )}

              {/* Announcement — compact */}
              {shop.announcement && (
                <p className="mt-1.5 inline-flex rounded-full bg-amber-50 px-2.5 py-0.5 text-2xs font-medium text-amber-700 sm:text-xs">
                  {shop.announcement}
                </p>
              )}
            </div>
          </div>
        </section>

        {/* ── Products Section ── */}
        <section className="mt-5" aria-labelledby="store-products">
          <div className="rounded-xl border border-slate-200 bg-white p-3 sm:p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 id="store-products" className="text-base font-bold tracking-tight text-slate-900 sm:text-lg">
                {t("shopDetail.productsTitle")}
              </h2>
              <p aria-live="polite" className="text-sm text-slate-600">{t("products.found", {count:filteredProducts.length})} / {products.length}</p>
            </div>
            {products.length > 0 && (
              <div className="mt-3 grid gap-2 sm:grid-cols-[minmax(0,1fr)_auto_auto] sm:items-center">
                <div className="relative min-w-0">
                  <Search aria-hidden className="absolute left-3 top-3.5 size-4 text-slate-500"/>
                  <input type="search" value={searchQuery} onChange={e=>setSearchQuery(e.target.value)}
                    aria-label={t("shopDetail.searchProducts")} placeholder={t("shopDetail.searchProducts")}
                    className="min-h-11 w-full rounded-lg border border-slate-200 bg-white pl-9 pr-3 text-sm focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand/20"/>
                </div>
                <select value={sortBy} onChange={e=>setSortBy(e.target.value)} aria-label={t("shopDetail.sortLabel")}
                  className="min-h-11 min-w-0 rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-700 focus:border-brand">
                  <option value="newest">{t("shopDetail.sortNewest")}</option>
                  <option value="price_asc">{t("shopDetail.sortPriceLow")}</option>
                  <option value="price_desc">{t("shopDetail.sortPriceHigh")}</option>
                </select>
                <label className="flex min-h-11 cursor-pointer items-center gap-2 rounded-lg border border-slate-200 px-3 text-sm text-slate-700">
                  <input type="checkbox" checked={stockOnly} onChange={e=>setStockOnly(e.target.checked)} className="size-4 accent-brand"/>
                  {t("products.inStockOnly")}
                </label>
              </div>
            )}
            {shop.productCount>products.length&&<Link className="mt-2 inline-flex min-h-11 items-center text-sm font-medium text-brand-strong underline" to={`/products?shop=${encodeURIComponent(shop.id)}`}>{t("common.viewAll")} ({shop.productCount})</Link>}
            {(searchQuery || stockOnly || sortBy !== "newest") && <Button type="button" variant="ghost"
              className="mt-2 min-h-11 gap-2 text-brand-strong" onClick={()=>{setSearchQuery("");setStockOnly(false);setSortBy("newest");}}>
              <X className="size-4" aria-hidden/>{t("products.clearAll")}
            </Button>}
          </div>

          {filteredProducts.length === 0 ? (
            <div className="mt-3 flex flex-col items-center rounded-xl border border-dashed border-slate-300 bg-white px-6 py-10 text-center">
              <Package className="size-6 text-slate-300" />
              <p className="mt-2 text-sm font-medium text-slate-600">
                {(searchQuery || stockOnly) ? t("shopDetail.noSearchResults") : t("shopDetail.noProducts")}
              </p>
              {(searchQuery || stockOnly) && (
                <Button
                  variant="ghost"
                  size="sm"
                  className="mt-1.5 text-brand"
                  onClick={() => {setSearchQuery("");setStockOnly(false)}}
                >
                  {t("products.clearFilters")}
                </Button>
              )}
            </div>
          ) : (
            <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
              {filteredProducts.map((product) => (
                <ProductCard
                  key={product.id}
                  product={product}
                  onOpen={() => window.location.origin==="https://velshop.pages.dev"?navigate(`/products/${product.id}`):setSelectedProduct(product)}
                  onAdd={handleAdd}
                  wishlisted={wishlistIds.has(product.id)}
                  onWishlist={handleWishlist}
                  wishToggling={wishTogglingId === product.id} wishlistDisabled={wishlist.loading||!!wishlist.busyId||(isAuthenticated&&wishlist.rows!==null&&!wishlist.writable)} wishlistUnknown={isAuthenticated&&!wishlist.rows}
                  showShop={false}
                />
              ))}
            </div>
          )}
        </section>
      </main>

      {selectedProduct&&<ProductSelectionSheet
        product={selectedProduct}
        open={selectedProduct !== null}
        onOpenChange={(open) => { if (!open) setSelectedProduct(null); }}
        entryMode="options"
      />}
      <ShopFooter />
    </div>
  );
}
