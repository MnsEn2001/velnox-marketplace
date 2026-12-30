import { CatalogFixtureNotice } from "@/components/shop/CatalogFixtureNotice";
import {PersonalizedHome} from "@/components/shop/PrimaryPersonalization";
import {cartAddMessage} from "@/lib/cart-add-result";
import {useWishlist} from "@/lib/primary-wishlist";
import { publicOnly } from "@velnox/shared/lib/public-catalog";
import { loadPublicProducts } from "@velnox/shared/lib/public-catalog";
import { ProductCard } from "@/components/shop/ProductCard";
import { AnnouncementCarousel, type Announcement } from "@/components/shop/AnnouncementCarousel";
import { HomePromoStrip, type PromoStripBanner } from "@/components/shop/HomePromoStrip";
import { CategoryStrip } from "@/components/shop/CategoryStrip";
import { TopBanner } from "@/components/shop/TopBanner";
import { ShopHeader } from "@/components/shop/ShopHeader";
import { useAuth } from "@velnox/shared/hooks/use-auth";
import { useCart } from "@/lib/cart";
import { useLanguage } from "@/lib/i18n";
import {
  PRODUCT_CATEGORY_META,
  type StoreProduct,
  type StoreProductCategory,
} from "@velnox/shared/lib/commerce";
import { setSeo } from "@/lib/seo";
import { useTracking } from "@velnox/shared/lib/track";
import {
  Armchair,
  Baby,
  BookOpen,
  Briefcase,
  Car,
  Cpu,
  Dumbbell,
  Fish,
  Flower2,
  Footprints,
  Gamepad2,
  Gem,
  Headphones,
  Heart,
  LayoutGrid,
  ReceiptText,
  Tag,
  MessageCircle,
  LifeBuoy,
  Home,
  Laptop,
  Map as MapIcon,
  Shirt,
  Wrench,
  MapPin,
  Monitor,
  Package,
  PackageOpen,
  PawPrint,
  PenTool,
  RefreshCw,
  ShoppingBag,
  ShoppingBasket,
  Smartphone,
  Sparkles,
  Stamp,
  Sprout,
  Star,
  TrendingUp,
  Truck,
  UtensilsCrossed,
  type LucideIcon,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate } from "react-router";
import { toast } from "@velnox/shared/lib/flash-toast";
import { apiBaseUrl as API_BASE } from "@velnox/shared/lib/sites";
import { api } from "@velnox/shared/lib/api-routes";
import { useAction } from "@velnox/shared/lib/api-routes";
import { ProductGridSkeleton } from "@velnox/shared/components/ui/loading-skeleton";
import { EmptyState } from "@velnox/shared/components/ui/empty-state";
import { HorizontalRail, RailCard } from "@/components/shop/HorizontalRail";
import { ProductGrid } from "@velnox/shared/components/shop/ProductGrid";

const CATEGORY_ICONS: Partial<Record<StoreProductCategory, LucideIcon>> = {
  general: Package,
  food: UtensilsCrossed,
  "food-beverage": UtensilsCrossed,
  daily: ShoppingBasket,
  "grocery-household": ShoppingBasket,
  beauty: Sparkles,
  "beauty-personal-care": Sparkles,
  "health-wellness": Heart,
  fashion: Shirt,
  "shoes-bags": Footprints,
  "jewelry-accessories": Gem,
  electronics: Cpu,
  "phones-accessories": Smartphone,
  "computers-accessories": Monitor,
  "home-appliances": Home,
  "home-living": Home,
  furniture: Armchair,
  "garden-outdoor": Flower2,
  "baby-kids": Baby,
  "toys-games": Gamepad2,
  pets: PawPrint,
  "sports-outdoors": Dumbbell,
  automotive: Car,
  "tools-hardware": Wrench,
  "stationery-office": PenTool,
  "business-equipment": Briefcase,
  packaging: PackageOpen,
  "books-media": BookOpen,
  "hobbies-collectibles": Stamp,
  agriculture: Sprout,
  "local-products": MapPin,
  services: Headphones,
  other: Package,
};

/** Local fetch helper that unwraps the {success, data} envelope. */
async function apiGet<T>(path: string): Promise<T> {
  const p = path.startsWith("/api") ? path.slice(4) : path;
  const res = await fetch(`${API_BASE}${p}`, { credentials: "include" });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const json = await res.json();
  return (json.data !== undefined ? json.data : json) as T;
}

function useCommerceData<T>(load: () => Promise<T>) {
  const [data, setData] = useState<T | null>(null);
  const [loading, setLoading] = useState(true);
  const [version, setVersion] = useState(0);
  const loadRef = useRef(load);
  loadRef.current = load;
  useEffect(() => {
    let alive = true;
    loadRef.current()
      .then((d) => alive && setData(d))
      .catch(() => alive && setData(null))
      .finally(() => alive && setLoading(false));
    return () => { alive = false; };
  }, [version]);
  const reload = useCallback(() => { setLoading(true); setVersion((v) => v + 1); }, []);
  return { data, loading, reload };
}

export default function ShopHome() {
  const { isAuthenticated, isLoading: authLoading } = useAuth();
  const { t, lang } = useLanguage();
  const { track } = useTracking();
  const navigate = useNavigate();
  const { add } = useCart();

  const productsData = useCommerceData(
    useCallback(() => publicOnly ? loadPublicProducts().then(x=>x.items) : apiGet<any[]>("/api/products/catalog?status=published&limit=100"), []),
  );

  const categoryTree = useAction(api.customer.categoryTreeAction);
  const wishlist=useWishlist();
  const wishlistIds=wishlist.ids, wishTogglingId=wishlist.busyId;

  // Localized category name map (slug → display_name)
  const [catNameMap, setCatNameMap] = useState<Map<string, string>>(new Map());
  // Real category icons set via VelCenter: either an uploaded image URL
  // (categories.icon = R2 URL) or a Lucide icon name. Keep the raw value so the
  // shared CategoryIcon can resolve URLs vs names consistently.
  const [catIconMap, setCatIconMap] = useState<Map<string, string>>(new Map());
  useEffect(() => {
    let alive = true;
    categoryTree({ lang }).then((tree: any[]) => {
      if (!alive || !Array.isArray(tree)) return;
      const m = new Map<string, string>();
      const im = new Map<string, string>();
      const walk = (nodes: any[]) => {
        for (const n of nodes) {
          if (n.slug) m.set(n.slug, n.display_name ?? n.name);
          if (n.slug && typeof n.icon === "string" && n.icon.trim()) {
            im.set(n.slug, n.icon.trim());
          }
          if (n.slug && typeof n.image_url === "string" && n.image_url.trim()) {
            im.set(n.slug, n.image_url.trim());
          }
          if (n.children?.length) walk(n.children);
        }
      };
      walk(tree);
      setCatNameMap(m);
      setCatIconMap(im);
    }).catch(() => {});
    return () => { alive = false; };
  }, [categoryTree, lang]);


  // The catalog API returns a paginated { items, total } envelope; the
  // legacy endpoint can also return an array. Never iterate the envelope.
  const products = useMemo<StoreProduct[]>(() => {
    const raw: unknown = productsData.data;
    if (Array.isArray(raw)) return raw;
    if (raw && typeof raw === "object" && "items" in raw && Array.isArray(raw.items)) {
      return raw.items;
    }
    return [];
  }, [productsData.data]);

  const popularCategories = useMemo(() => {
    const counts = new globalThis.Map<string, number>();
    for (const p of products) { counts.set(p.category, (counts.get(p.category) ?? 0) + 1); }
    return Array.from(counts.entries()).sort((a, b) => b[1] - a[1]).slice(0, 6);
  }, [products]);

  const recentProducts = useMemo(
    () => products.filter(p => (p.inventory?.available ?? p.inventory?.quantity ?? 0) > 0).sort((a,b) => b.createdAt-a.createdAt).slice(0,8),
    [products],
  );

  // Owner-managed banners (VelCenter → Marketing) come from
  // GET /api/announcements. With none published, the storefront falls back to
  // honest platform facts it already has — never a fabricated campaign.
  const announcementsData = useCommerceData(
    useCallback(async () => {
      if (publicOnly) return [];
      try {
        return await apiGet<any[]>("/api/announcements");
      } catch {
        return [];
      }
    }, []),
  );

  const announcements = useMemo<Announcement[]>(() => {
    const raw = announcementsData.data;
    const remote = (Array.isArray(raw) ? raw : (raw as any)?.items ?? []) as any[];
    const published: Announcement[] = remote
      // home_hero placement (the v1 default) drives the carousel
      .filter((row) => row && (row.placement ?? "home_hero") === "home_hero")
      .map((row): Announcement | null => {
        const title = typeof row.title === "string" ? row.title.trim() : "";
        const subtitle = typeof row.subtitle === "string" ? row.subtitle.trim() : "";
        const imageUrl = typeof row.imageUrl === "string" && row.imageUrl ? row.imageUrl : null;
        // An empty banner never renders — the backend also rejects it on save.
        if (!title && !subtitle && !imageUrl) return null;
        const typeKey =
          row.type === "promotion" ? "marketing.typePromotion" : row.type === "ad" ? "marketing.typeAd" : "marketing.typeAnnouncement";
        return {
          id: String(row.id ?? title ?? imageUrl),
          // The type eyebrow only sits above text — an image-only slide stays clean.
          eyebrow: title || subtitle ? t(typeKey) : "",
          title,
          subtitle,
          href: typeof row.ctaUrl === "string" && row.ctaUrl ? row.ctaUrl : undefined,
          ctaLabel: typeof row.ctaLabel === "string" && row.ctaLabel ? row.ctaLabel : null,
          imageUrl,
        };
      })
      .filter((item): item is Announcement => item !== null);
    if (published.length > 0) return published;

    const fallback: Announcement[] = [
      {
        id: "welcome",
        eyebrow: t("announce.eyebrow"),
        title: t("announce.welcomeTitle"),
        subtitle: t("announce.welcomeDesc"),
      },
    ];
    if (products.length > 0) {
      fallback.push({
        id: "catalogue",
        eyebrow: t("announce.eyebrow"),
        title: t("announce.catalogueTitle"),
        subtitle: t("announce.catalogueDesc", { count: products.length }),
        href: "/products",
      });
    }
    return fallback;
  }, [announcementsData.data, products, t]);

  const stripBanners = useMemo<PromoStripBanner[]>(() => {
    const raw = announcementsData.data;
    const remote = (Array.isArray(raw) ? raw : (raw as any)?.items ?? []) as any[];
    return remote
      .filter((row) => row && row.placement === "home_strip")
      .map((row) => ({
        id: String(row.id ?? row.title ?? row.imageUrl ?? "strip"),
        title: typeof row.title === "string" ? row.title.trim() : "",
        subtitle: typeof row.subtitle === "string" ? row.subtitle.trim() : "",
        imageUrl: typeof row.imageUrl === "string" && row.imageUrl ? row.imageUrl : null,
        href: typeof row.ctaUrl === "string" && row.ctaUrl ? row.ctaUrl : undefined,
        ctaLabel: typeof row.ctaLabel === "string" && row.ctaLabel ? row.ctaLabel : null,
      }))
      .filter((b) => b.title || b.subtitle || b.imageUrl);
  }, [announcementsData.data]);

  const handleCategory = (id: StoreProductCategory) => {
    track("CATEGORY_VIEW", { entityId: id, value: id, context: { label: catNameMap.get(id) ?? PRODUCT_CATEGORY_META[id]?.label ?? id } });
  };

  const handleAdd = async (product: StoreProduct, qty = 1) => {
    if(window.location.origin==="https://velshop.pages.dev"){navigate(`/products/${product.id}`);return;}
    const result=await add({ id: product.id, name: product.name, unit: product.unit, price: product.price, stock: product.inventory?.available ?? product.inventory?.quantity ?? 0 }, qty);
    if(!result.ok)toast.error(t(cartAddMessage(result)));
  };

  const openProduct = (product: StoreProduct, source: string) => {
    track("PRODUCT_CLICK", { entityId: product.id, value: product.name, context: { category: product.category, source } });
    navigate(`/products/${product.id}`);
  };

  const handleWishlist = async (product: StoreProduct) => {
    if (!isAuthenticated) {
      navigate("/auth?returnTo=" + encodeURIComponent("/"));
      return;
    }
    if(!wishlist.rows){void wishlist.retry();toast.error(t("productDetail.wishlistFailed"));return;}
    if(wishlist.busyId||!wishlist.writable)return;
    try {
      const saved=await wishlist.change(product.id,!wishlistIds.has(product.id));
      toast.success(saved ? t("productDetail.wishlistAdded") : t("productDetail.wishlistRemoved"));
    } catch {toast.error(t("productDetail.wishlistFailed"));}
  };

  useEffect(() => { setSeo({ title: t("home.seoTitle", { shop: "VelShop" }), description: t("home.seoDesc", { tagline: lang==="th"?"ตลาด Velnox ปลีกและส่ง":lang==="my"?"Velnox ဈေးကွက်":"Velnox marketplace" }) }); }, [t,lang]);

  return (
    <div className="flex min-h-screen flex-col bg-background pb-28 text-slate-900 md:pb-12">
      <ShopHeader />

      {/* Hero — Announcement Carousel (single slot, platform-level messages only) */}
      <section className="bg-white">
        <div className="mx-auto w-full max-w-6xl px-4 pt-2.5 sm:px-6 sm:pt-3">
          <AnnouncementCarousel items={announcements} />
          {!productsData.loading&&<div className="mt-3"><CatalogFixtureNotice items={products}/></div>}
        </div>
      </section>

      {/* Discovery and customer-service shortcuts: actual catalogue filters
          and existing account routes, not dummy promotions or action cards. */}
      <nav aria-label={lang==="th"?"ทางลัดการช้อป":lang==="my"?"စျေးဝယ်ဖြတ်လမ်း":"Shopping shortcuts"} className="mx-auto w-full max-w-6xl px-4 pt-4 sm:px-6">
        <div className="grid grid-cols-3 gap-2 rounded-squircle-lg border bg-card p-2 sm:grid-cols-6 sm:p-3">
          {[
            {to:"/categories",icon:LayoutGrid,label:t("nav.categories")},
            {to:"/products?sort=newest&inStock=1",icon:Sparkles,label:t("products.sortNewest")},
            ...(!publicOnly?[
              {to:"/products?sale=1",icon:Tag,label:t("products.onSaleOnly")},
              {to:"/orders",icon:ReceiptText,label:t("nav.orders")},
              {to:"/wishlist",icon:Heart,label:t("profile.wishlist")},
              {to:"/chat",icon:MessageCircle,label:t("profile.chat")},
            ]:[]),
          ].map(({to,icon:Icon,label})=><Link key={to} to={to} className="flex min-h-20 min-w-0 flex-col items-center justify-center gap-2 rounded-squircle px-1 py-2 text-center text-xs font-medium leading-snug transition-colors hover:bg-secondary focus-visible:outline-2 focus-visible:outline-brand">
            <span className="flex size-11 items-center justify-center rounded-squircle bg-accent text-brand-strong"><Icon className="size-5" strokeWidth={1.8} aria-hidden/></span>
            <span className="break-words">{label}</span>
          </Link>)}
        </div>
      </nav>

      {/* Category Strip — horizontal scrollable pills, max 6 categories */}
      {!productsData.loading && popularCategories.length > 0 && (
        <CategoryStrip
          categories={popularCategories.map(([id, count]) => {
            const raw = catIconMap.get(id) ?? "";
            const isUrl = raw.startsWith("http") || raw.startsWith("data:");
            return {
              id: id as StoreProductCategory,
              label: catNameMap.get(id) ?? (PRODUCT_CATEGORY_META as Record<string, { label: string }>)[id]?.label ?? id,
              imageUrl: isUrl ? raw : undefined,
              iconName: !isUrl && raw ? raw : undefined,
              icon: (CATEGORY_ICONS as Record<string, LucideIcon>)[id] ?? Package,
              count,
            };
          })}
          activeCategory="all"
          onCategoryChange={(id) => {
            if (id === "all") {
              handleCategory("all" as StoreProductCategory);
              navigate("/products");
            } else {
              handleCategory(id as StoreProductCategory);
              navigate(`/products?category=${id}`);
            }
          }}
          allLabel={t("thaimartUi.categoryStrip.all")}
        />
      )}

      {/* Promo Strip — optional home_strip placement below category strip */}
      {stripBanners.length > 0 && <HomePromoStrip banners={stripBanners} />}

      {/* Single Featured Rail — recent in-stock products; no fabricated demand */}
      {!publicOnly && !productsData.loading && recentProducts.length > 0 && (
        <HorizontalRail
          icon={TrendingUp}
          title={t("home.newTitle")}
          description={t("home.newDesc")}
          viewAllHref="/products?sort=newest&inStock=1"
          viewAllLabel={t("common.viewAll")}
        >
          {recentProducts.slice(0, 10).map((product) => (
            <RailCard key={product.id}>
              <ProductCard product={product} onOpen={(p) => openProduct(p, "home-new")} onAdd={handleAdd} wishlisted={wishlistIds.has(product.id)} onWishlist={handleWishlist} wishToggling={wishTogglingId === product.id} wishlistDisabled={wishlist.loading||!!wishlist.busyId||(isAuthenticated&&wishlist.rows!==null&&!wishlist.writable)} wishlistUnknown={isAuthenticated&&!wishlist.rows} />
            </RailCard>
          ))}
        </HorizontalRail>
      )}

      {/* Product Grid — Server-paginated via ProductGrid component */}
      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-6 sm:px-6 sm:py-8">
        <PersonalizedHome/>
        <ProductGrid
          embedded
          initialProducts={products.slice(0, 8)}
          initialMeta={{ total: products.length, hasMore: !publicOnly && products.length > 8 }}
          title={t("home.allProductsTitle") ?? "All products"}
          description={t("home.allProductsDesc") ?? "Browse all available products"}
          icon={ShoppingBag}
          viewAllHref="/products"
          viewAllLabel={t("common.viewAll")}
          onProductClick={(product) => {
            track("PRODUCT_CLICK", {
              entityId: product.id,
              value: product.name,
              context: { category: product.category, source: "home-grid" },
            });
            openProduct(product, "home-all");
          }}
          onAddToCart={handleAdd}
          wishlistIds={wishlistIds}
          onWishlistToggle={handleWishlist}
          wishTogglingId={wishTogglingId} wishlistDisabled={wishlist.loading||!!wishlist.busyId||(isAuthenticated&&wishlist.rows!==null&&!wishlist.writable)} wishlistUnknown={isAuthenticated&&!wishlist.rows}
        />
      </main>
      {/* Seller onboarding is secondary to the buying journey. */}
      {!publicOnly && <TopBanner catalogOnly={publicOnly} />}
    </div>
  );
}
