import {usePersonalizationView} from "@/components/shop/PrimaryPersonalization";
import {cartAddMessage} from "@/lib/cart-add-result";
import {withFlatProductVariants} from "@/lib/flat-product-variants";
import {useWishlist} from "@/lib/primary-wishlist";
import { ShopHeader } from "@/components/shop/ShopHeader";
import { SandboxCheckoutLink } from "@/components/shop/SandboxCheckoutLink";
import { ShopFooter } from "@/components/shop/ShopFooter";
import { ProductCard } from "@/components/shop/ProductCard";
import { ProductBannerSlot } from "@/components/shop/ProductBannerSlot";
import { ProductGallery } from "@velnox/shared/components/shop/ProductGallery";
import { ProductDescriptionContent, type DescriptionBlock } from "@velnox/shared/components/shop/ProductDescriptionEditor";
import { Badge } from "@velnox/shared/components/ui/badge";
import { Button } from "@velnox/shared/components/ui/button";
import { Skeleton } from "@velnox/shared/components/ui/skeleton";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@velnox/shared/components/ui/sheet";
import { api, ApiError } from "@velnox/shared/lib/api-routes";
import {startPrimaryChat} from "@velnox/shared/lib/primary-chat";
import { useAuth } from "@velnox/shared/hooks/use-auth";
import { useCart } from "@/lib/cart";
import { useLanguage } from "@/lib/i18n";
import { useTracking } from "@velnox/shared/lib/track";
import { useCartFlyAnimation } from "@/components/shop/CartFlyAnimation";
import {
  PRODUCT_CATEGORY_META,
  formatBaht,
  formatRelativeTime,
  type StoreProduct,
} from "@velnox/shared/lib/commerce";
import { resetSeo, setSeo } from "@/lib/seo";
import { ACTION_BUTTON_CLASSES } from "@/lib/productActions";
import { useAction } from "@velnox/shared/lib/api-routes";
import { GalleryLightbox } from "@velnox/shared/components/shop/GalleryLightbox";
import {
  ArrowLeft,
  AlertTriangle,
  Truck,
  BadgeCheck,
  CalendarClock,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Heart,
  ImageOff,
  Loader2,
  Maximize2,
  MessageCircle,
  Minimize2,
  Minus,
  Plus,
  RefreshCw,
  Share2,
  ShoppingCart,
  Star,
  Store,
  Zap,
  LayoutGrid,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { toast } from "@velnox/shared/lib/flash-toast";

/* ─── Types ────────────────────────────────────────────────────────────── */

interface ReviewRow {
  id: string;
  productId: string;
  shopId: string;
  userId: string;
  orderId: string | null;
  rating: number;
  comment: string | null;
  images: string[];
  status: string;
  createdAt: number;
  customerName?: string | null;
  customerAvatar?: string | null;
  verifiedPurchase?: boolean;
  mine?: boolean;
}

interface ReviewSummary {
  total: number;
  avgRating: number;
  distribution: Record<number, number>;
}

type TabKey = "recommend" | "details" | "reviews";
type PendingAction = "cart" | "buy" | null;

/* ─── Expandable Title ─────────────────────────────────────────────────── */

function ProductTitle({ name, t }: { name: string; t: (k: string) => string }) {
  const [expanded, setExpanded] = useState(false);
  const needsExpand = name.length > 60;
  if (!needsExpand) return <h1 className="min-w-0 flex-1 break-words text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">{name}</h1>;
  return (
    <button
      type="button"
      onClick={() => setExpanded((v) => !v)}
      className="flex min-w-0 flex-1 items-start gap-2 text-left"
      aria-expanded={expanded}
    >
      <h1 className={`min-w-0 flex-1 text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl ${!expanded && needsExpand ? "line-clamp-2" : ""}`}>
        {name}
      </h1>
      {needsExpand && (
        <span className="mt-1 inline-flex shrink-0 items-center gap-1 text-sm font-medium text-brand transition-colors">
          {expanded ? <ChevronUp className="size-3.5" /> : <ChevronDown className="size-3.5" />}
        </span>
      )}
    </button>
  );
}

/* ─── Expandable Description ───────────────────────────────────────────── */

function ExpandableDescription({ text, t }: { text: string; t: (k: string, v?: Record<string, string | number>) => string }) {
  const [expanded, setExpanded] = useState(false);
  const needsExpand = text.length > 200;
  if (!text) return <p className="text-sm text-slate-400 italic">{t("productDetail.noDetails")}</p>;
  return (
    <div>
      <div className={expanded ? "" : "max-h-32 overflow-hidden"}>
        <p className="whitespace-pre-line text-sm leading-6 text-slate-600">{text}</p>
      </div>
      {needsExpand && (
        <button type="button" onClick={() => setExpanded((v) => !v)} className="mt-2 inline-flex items-center gap-1 text-sm font-medium text-brand transition-colors hover:text-brand-strong">
          {expanded ? t("productDetail.hideDetails") : t("productDetail.seeAllDetails")}
          {expanded ? <ChevronUp className="size-3.5" /> : <ChevronDown className="size-3.5" />}
        </button>
      )}
    </div>
  );
}

/* ─── Horizontal Carousel ──────────────────────────────────────────────── */

function ProductCarousel({ title, viewAllLink, products, emptyText, t }: {
  title: string; viewAllLink?: string; products: StoreProduct[];
  emptyText: string; t: (k: string, v?: Record<string, string | number>) => string;
}) {
  const scrollRef = useRef<HTMLDivElement>(null);
  if (products.length === 0) return null;
  const scroll = (dir: "left" | "right") => {
    if (!scrollRef.current) return;
    scrollRef.current.scrollBy({ left: dir === "left" ? -200 : 200, behavior: "smooth" });
  };
  return (
    <section>
      <div className="flex items-center justify-between">
        <h3 className="text-base font-bold text-slate-900">{title}</h3>
        <div className="flex items-center gap-2">
          {viewAllLink && <Link to={viewAllLink} className="text-xs font-medium text-brand transition-colors hover:text-brand-strong">{t("productDetail.viewAll")}</Link>}
          <button type="button" onClick={() => scroll("left")} className="flex size-7 items-center justify-center rounded-squircle-sm border border-slate-200 text-slate-400 transition-colors hover:border-slate-300 hover:text-slate-600" aria-label="Scroll left">
            <ChevronDown className="size-3.5 -rotate-90" />
          </button>
          <button type="button" onClick={() => scroll("right")} className="flex size-7 items-center justify-center rounded-squircle-sm border border-slate-200 text-slate-400 transition-colors hover:border-slate-300 hover:text-slate-600" aria-label="Scroll right">
            <ChevronDown className="size-3.5 rotate-90" />
          </button>
        </div>
      </div>
      <div ref={scrollRef} className="mt-3 flex gap-3 overflow-x-auto scroll-smooth pb-2 [-webkit-overflow-scrolling:touch] [&::-webkit-scrollbar]:hidden" style={{ scrollbarWidth: "none" }}>
        {products.map((p) => (
          <div key={p.id} className="w-40 shrink-0 sm:w-48">
            <ProductCard product={p} />
          </div>
        ))}
      </div>
    </section>
  );
}

/* ─── Star Rating Distribution ─────────────────────────────────────────── */

function RatingDistribution({ summary, t }: { summary: ReviewSummary; t: (k: string, v?: Record<string, string | number>) => string }) {
  if (summary.total === 0) return null;
  const distribution = [5, 4, 3, 2, 1].map((star) => ({ star, count: summary.distribution[star] ?? 0 }));
  return (
    <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:gap-6">
      <div className="flex items-center gap-3">
        <span className="text-3xl font-bold tabular-nums text-slate-900">{summary.avgRating.toFixed(1)}</span>
        <div>
          <div className="flex items-center gap-0.5">
            {Array.from({ length: 5 }).map((_, i) => (
              <Star key={i} className={`size-4 ${i < Math.round(summary.avgRating) ? "fill-amber-400 text-amber-400" : "text-slate-200"}`} />
            ))}
          </div>
          <p className="mt-0.5 text-xs text-slate-400">{t("productDetail.fromReviews", { count: summary.total })}</p>
        </div>
      </div>
      <div className="flex-1 space-y-1">
        {distribution.map(({ star, count }) => {
          const pct = summary.total > 0 ? (count / summary.total) * 100 : 0;
          return (
            <div key={star} className="flex items-center gap-2 text-xs">
              <span className="w-3 text-right tabular-nums text-slate-400">{star}</span>
              <Star className="size-3 fill-amber-400 text-amber-400" />
              <div className="h-2 flex-1 overflow-hidden rounded-full bg-slate-100">
                <div className="h-full rounded-full bg-amber-400 transition-[width]" style={{ width: `${pct}%` }} />
              </div>
              <span className="w-9 text-right tabular-nums text-slate-400">{Math.round(pct)}%</span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

/* ─── Main Component ───────────────────────────────────────────────────── */

export default function ShopProductDetail() {
  const { productId } = useParams<{ productId: string }>();
  const navigate = useNavigate();
  const { isAuthenticated,user } = useAuth();
  const { t, lang } = useLanguage();
  const tr=(th:string,en:string,my:string)=>lang==="th"?th:lang==="my"?my:en;
  const categoryTree=useAction(api.customer.categoryTreeAction);
  const [categoryNames,setCategoryNames]=useState<Map<string,string>>(new Map());
  useEffect(()=>{
    let active=true;
    categoryTree({lang}).then((tree:any[])=>{
      if(!active||!Array.isArray(tree))return;
      const names=new Map<string,string>();
      const walk=(nodes:any[])=>{for(const n of nodes){if(typeof n?.slug==="string"&&typeof (n.display_name??n.name)==="string")names.set(n.slug,n.display_name??n.name);if(Array.isArray(n?.children))walk(n.children);}};
      walk(tree);setCategoryNames(names);
    }).catch(()=>{if(active)setCategoryNames(new Map());});
    return()=>{active=false;};
  },[categoryTree,lang]);
  const getProduct = useAction(api.commerce.getProductDetail);
  const productReviews = useAction(api.customer.productReviews);
  const createConversation = useAction(api.customer.createConversationAction);
  const catalogProducts = useAction(api.commerce.catalogProductsAction);
  const { add } = useCart();
  const { track } = useTracking();
  const { fly } = useCartFlyAnimation();

  /* ── Core state ─────────────────────────────────────────────────── */
  const [product, setProduct] = useState<StoreProduct | null>(null);
  usePersonalizationView(product&&product.id===productId?product.id:undefined,user?.accountType==="marketplace"?user.id:undefined);
  const chatStartRef=useRef<AbortController|null>(null);
  const [chatStarting,setChatStarting]=useState(false);
  useEffect(()=>{setChatStarting(false);return()=>{chatStartRef.current?.abort();chatStartRef.current=null}},[productId,user?.id]);
  const [loading, setLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const [failedImageUrls, setFailedImageUrls] = useState<Set<string>>(() => new Set());
  // Sheet-preview image failures tracked separately so a broken preview URL
  // never removes the same image from the main Product Gallery.
  const [sheetFailedImageUrls, setSheetFailedImageUrls] = useState<Set<string>>(() => new Set());
  const [mainImageLoaded, setMainImageLoaded] = useState(false);
  const galleryTouchRef = useRef<{ startX: number; startY: number; startTime: number } | null>(null);
  const thumbStripRef = useRef<HTMLDivElement>(null);
  const [reviews, setReviews] = useState<ReviewRow[]>([]);
  const [reviewSummary, setReviewSummary] = useState<ReviewSummary>({ total: 0, avgRating: 0, distribution: { 5: 0, 4: 0, 3: 0, 2: 0, 1: 0 } });
  const [reviewHasMore, setReviewHasMore] = useState(false);
  const [reviewCursor, setReviewCursor] = useState<number | null>(null);
  const [reviewsLoading, setReviewsLoading] = useState(true);
  const [reviewsLoadingMore, setReviewsLoadingMore] = useState(false);
  const [reviewsError, setReviewsError] = useState(false);

  const wishlist=useWishlist();
  const wishlisted=wishlist.ids.has(productId??""), wishToggling=wishlist.busyId===productId;
  const [activeTab, setActiveTab] = useState<TabKey>("details");
  useEffect(()=>setActiveTab("details"),[productId]);

  /* ── Variant state ──────────────────────────────────────────────── */
  const [optionGroups, setOptionGroups] = useState<any[]>([]);
  const [variantOptions, setVariantOptions] = useState<Record<string, any>>({});
  const [selectedOptions, setSelectedOptions] = useState<Record<string, string>>({});
  const [autoSelectedVariant, setSelectedVariant] = useState<any>(null);

  /* ── Variant sheet state ────────────────────────────────────────── */
  const [variantSheetOpen, setVariantSheetOpen] = useState(false);
  const [sheetQty, setSheetQty] = useState(1);
  const [pendingAction, setPendingAction] = useState<PendingAction>(null);
  const [compactSheet, setCompactSheet] = useState(false);
  const [purchaseBusy, setPurchaseBusy] = useState(false);
  const purchaseLock = useRef(false);
  const addBtnRef = useRef<HTMLButtonElement>(null);

  /* ── Gallery Lightbox state ─────────────────────────────────────── */
  const [galleryOpen, setGalleryOpen] = useState(false);

  /* ── Recommendation state ───────────────────────────────────────── */
  const [recommended, setRecommended] = useState<StoreProduct[]>([]);
  const [similar, setSimilar] = useState<StoreProduct[]>([]);

  /* ── Load product + dependent data ──────────────────────────────── */

  /** Load the reviews page + rating summary. */
  const loadReviews = useCallback(async () => {
    if (!productId) return;
    try {
      const revData = (await productReviews({ productId })) as any;
      setReviewsError(false);
      if (Array.isArray(revData)) {
        // Legacy array shape (defensive)
        setReviews(revData as ReviewRow[]);
        setReviewSummary((s) => ({ ...s, total: revData.length }));
      } else {
        if (!revData || !Array.isArray(revData.items)) throw new Error("Review data unavailable");
        const items = revData.items;
        setReviews(items as ReviewRow[]);
        setReviewSummary({
          total: Number(revData.total ?? items.length),
          avgRating: Number(revData.avgRating ?? 0),
          distribution: revData.distribution ?? { 5: 0, 4: 0, 3: 0, 2: 0, 1: 0 },
        });
        setReviewHasMore(!!revData.hasMore);
        setReviewCursor(revData.nextCursor ?? null);
      }
    } catch (err) {
      console.error("Load reviews error:", err);
      setReviews([]);setReviewSummary({total:0,avgRating:0,distribution:{5:0,4:0,3:0,2:0,1:0}});setReviewHasMore(false);setReviewCursor(null);
      setReviewsError(true);
    } finally {
      setReviewsLoading(false);
    }
  }, [productId, productReviews]);

  const load = useCallback(async () => {
    if (!productId) return;
    setLoading(true);setLoadFailed(false);
    setRecommended([]);setSimilar([]);setReviewsLoading(true);setReviewsError(false);
    try {
      const p = await getProduct({ productId });
      if (!p || p.status !== "published") { setProduct(null); return; }
      const normalized=withFlatProductVariants(p,lang==="th"?"ตัวเลือกสินค้า":"Product options");
      setProduct(normalized);
      setOptionGroups([]);setVariantOptions({});setSelectedOptions({});setSelectedVariant(null);
      const pAny = normalized as any;
      if (Array.isArray(pAny.optionGroups) && pAny.optionGroups.length > 0) {
        setOptionGroups(pAny.optionGroups);
      }
      if (pAny.variantOptions && typeof pAny.variantOptions === "object") {
        setVariantOptions(pAny.variantOptions);
      }
      // Auto-select options for featured variant so Product Detail opens with it
      if (pAny.featuredVariant && pAny.variantOptions && Array.isArray(pAny.optionGroups) && pAny.optionGroups.length > 0) {
        const fvId = pAny.featuredVariant.id;
        const fvOpts = pAny.variantOptions[fvId];
        if (fvOpts && typeof fvOpts === "object") {
          const initialSelections: Record<string, string> = {};
          for (const group of pAny.optionGroups) {
            if (fvOpts[group.id]) initialSelections[group.id] = fvOpts[group.id];
          }
          if (Object.keys(initialSelections).length > 0) setSelectedOptions(initialSelections);
        }
      }
      // For products without option groups, auto-select the first variant (or featured)
      if (Array.isArray(pAny.variants) && pAny.variants.length > 0 && (!Array.isArray(pAny.optionGroups) || pAny.optionGroups.length === 0)) {
        const autoVariant = pAny.featuredVariant ?? pAny.variants[0];
        setSelectedVariant(autoVariant);
      }
      await loadReviews();

      const fetches: Promise<void>[] = [];
      const catalogRows=(result:unknown):StoreProduct[]=>Array.isArray(result)?result as StoreProduct[]:result&&typeof result==="object"&&"items" in result&&Array.isArray(result.items)?result.items as StoreProduct[]:[];
      if (p.categorySlug || p.category) {
        fetches.push(
          catalogProducts({ category: p.categorySlug || p.category, limit: 12 })
            .then((result) => { setRecommended(catalogRows(result).filter((item: StoreProduct) => item.id !== p.id && item.status === "published")); })
            .catch(() => {}),
        );
      }
      if (p.shopId) {
        fetches.push(
          catalogProducts({ shopId: p.shopId, limit: 12 })
            .then((result) => { setSimilar(catalogRows(result).filter((item: StoreProduct) => item.id !== p.id && item.status === "published").slice(0, 8)); })
            .catch(() => {}),
        );
      }
      await Promise.all(fetches);
    } catch (err) {
      console.error("Load product error:", err);
      setLoadFailed(!(err instanceof ApiError && err.status === 404));setProduct(null);
    } finally {
      setLoading(false);
    }
  }, [productId, getProduct, loadReviews, isAuthenticated, user?.accountType, catalogProducts,lang]);

  useEffect(() => { void load(); }, [load]);

  /* ── Review handlers ──────────────────────────────────────────────── */

  const loadMoreReviews = useCallback(async () => {
    if (!productId || reviewCursor == null || reviewsLoadingMore) return;
    setReviewsLoadingMore(true);
    try {
      const revs = await productReviews({ productId, before: String(reviewCursor) });
      const revData = (revs ?? {}) as any;
      const items = Array.isArray(revData.items) ? revData.items : [];
      if (items.length > 0) {
        setReviews((prev) => {
          const seen = new Set(prev.map((r) => r.id));
          return [...prev, ...items.filter((i: ReviewRow) => !seen.has(i.id))];
        });
      }
      setReviewHasMore(!!revData.hasMore);
      setReviewCursor(revData.nextCursor ?? null);
    } catch (err) {
      console.error("Load more reviews error:", err);
      toast.error(t("productDetail.reviewsFailed"));
    } finally {
      setReviewsLoadingMore(false);
    }
  }, [productId, reviewCursor, reviewsLoadingMore, productReviews, t]);



  /* ── Product view tracking ──────────────────────────────────────── */

  const viewedRef = useRef<string | null>(null);
  useEffect(() => {
    if (!product || viewedRef.current === product.id) return;
    viewedRef.current = product.id;
    track("PRODUCT_VIEW", { entityId: product.id, value: product.name, context: { category: product.category, price: product.price, shopId: product.shopId } });
  }, [product, track]);

  /* ── Variant resolution ─────────────────────────────────────────── */

  const resolveVariant = useCallback(() => {
    // For products without option groups, keep existing auto-selected variant (single variant or no variants)
    if (optionGroups.length === 0) return undefined;
    const pVariants = (product as any)?.variants;
    if (!Array.isArray(pVariants) || pVariants.length === 0) return null;
    if (optionGroups.some((g: any) => g.required && !selectedOptions[g.id])) return null;
    const entries = Object.entries(selectedOptions).filter(([, value]) => Boolean(value));
    if (entries.length === 0) return null;
    return pVariants.find((v: any) => {
      const vOpts = variantOptions[v.id];
      if (!vOpts || typeof vOpts !== "object" || Array.isArray(vOpts)) return false;
      return entries.every(([gId, vId]) => vOpts[gId] === vId);
    }) ?? null;
  }, [optionGroups, selectedOptions, product, variantOptions]);

  // Derive the selected variant synchronously to avoid displaying or submitting
  // a previous variant for a newly selected option.
  const selectedVariant = optionGroups.length ? resolveVariant() : autoSelectedVariant;

  /* ── Derived values ─────────────────────────────────────────────── */

  // Gallery images: ordered as [preview/gallery] + [variant] + [detail]
  const images = useMemo(() => {
    const allRaw: Array<{ img: any; group: number }> = [];

    // Group 0: Product gallery/preview images (sorted by sortOrder)
    const previewImages = product?.images && product.images.length > 0
      ? [...product.images].sort((a: any, b: any) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0))
      : product?.primaryImage ? [product.primaryImage!] : [];
    for (const img of previewImages) allRaw.push({ img, group: 0 });

    // Group 1: Variant images (from selected variant, sorted by sortOrder)
    if (selectedVariant?.images?.length > 0) {
      const vImgs = [...selectedVariant.images].sort((a: any, b: any) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0));
      for (let i = 0; i < vImgs.length; i++) {
        const img = vImgs[i];
        allRaw.push({
          img: {
            id: `vi-${(img.id as string) ?? i}`,
            productId: product?.id ?? '',
            url: img.url,
            displayUrl: img.url,
            thumbUrl: img.url,
            storageProvider: 'r2' as const,
            storageKey: (img.storageKey as string) ?? '',
            alt: (img.alt as string) || '',
            sortOrder: i,
            isPrimary: false,
            width: null,
            height: null,
            createdAt: Date.now(),
          },
          group: 1,
        });
      }
    }

    // Group 2 (detail images) is DELIBERATELY not added here: the gallery and the
    // long description are separate surfaces, and mixing them put the seller's
    // detail shots into the thumbnail strip. `detailImages` is built below and
    // rendered in order, with the description text.
    return allRaw;
  }, [product, selectedVariant]);

  /** Detail images in their stored order — used by the rich description only. */
  const detailImages = useMemo(() => {
    const raw = (product as any)?.detailImages as Array<Record<string, unknown>> | undefined;
    if (!Array.isArray(raw)) return [];
    return [...raw]
      .sort((a, b) => ((a.sortOrder as number) ?? 0) - ((b.sortOrder as number) ?? 0))
      .map((img, i) => ({
        id: `di-${(img.id as string) ?? i}`,
        url: (img.url as string) ?? "",
        displayUrl: (img.displayUrl as string) ?? (img.url as string) ?? "",
        alt: (img.alt as string) ?? "",
      }))
      .filter((img) => img.url);
  }, [product]);
  // Clamp active index only if the image list shrinks — never auto-moves on selection.
  useEffect(() => {
    if (activeIndex >= images.length && images.length > 0) setActiveIndex(0);
  }, [images.length, activeIndex]);



  /* ── Option value image map (variant-based + option-value-based) ── */
  const optionValueImageMap = useMemo(() => {
    const map: Record<string, string> = {};
    // Source 1: Map from variant images (variant → option value IDs)
    const pVariants = (product as any)?.variants as Array<Record<string, any>> | undefined;
    if (Array.isArray(pVariants)) {
      for (const v of pVariants) {
        const imgs = (v as any).images as Array<{ url: string }> | undefined;
        if (!imgs || imgs.length === 0) continue;
        const imgUrl = imgs[0].url;
        if (!imgUrl) continue;
        const vMapping = variantOptions[v.id] as Record<string, string> | undefined;
        if (!vMapping) continue;
        for (const optionValueId of Object.values(vMapping)) {
          if (!map[optionValueId]) map[optionValueId] = imgUrl;
        }
      }
    }
    // Source 2: Map from option value imageUrl (option group values)
    if (Array.isArray(optionGroups)) {
      for (const group of optionGroups) {
        if (!Array.isArray(group.values)) continue;
        for (const val of group.values) {
          if (val.imageUrl && !map[val.id]) map[val.id] = val.imageUrl;
        }
      }
    }
    return map;
  }, [product, variantOptions, optionGroups]);

  /* ── Gallery: single source of truth (activeIndex) + failure handling ── */

  const validGallery = useMemo(() => {
    return images.filter((entry) => {
      const u = entry.img?.url;
      if (!u || typeof u !== "string" || !u.trim()) return false;
      if (failedImageUrls.has(u)) return false;
      return true;
    });
  }, [images, failedImageUrls]);

  const activeImage = useMemo(() => {
    if (validGallery.length === 0) return null;
    const idx = Math.min(Math.max(0, activeIndex), validGallery.length - 1);
    return validGallery[idx]?.img ?? validGallery[0]?.img ?? null;
  }, [validGallery, activeIndex]);

  const activeValidIndex = useMemo(() => {
    if (validGallery.length === 0) return 0;
    return Math.min(Math.max(0, activeIndex), validGallery.length - 1);
  }, [validGallery.length, activeIndex]);

  useEffect(() => {
    if (validGallery.length === 0) {
      if (activeIndex !== 0) setActiveIndex(0);
      return;
    }
    if (activeIndex >= validGallery.length) setActiveIndex(validGallery.length - 1);
  }, [validGallery.length, activeIndex]);

  const prevProductIdRef = useRef<string | null>(null);
  useEffect(() => {
    const pid = (product as any)?.id ?? null;
    if (pid && pid !== prevProductIdRef.current) {
      prevProductIdRef.current = pid;
      setFailedImageUrls(new Set());
      setSheetFailedImageUrls(new Set());
      setActiveIndex(0);
      setMainImageLoaded(false);
    }
  }, [product]);

  useEffect(() => {
    setMainImageLoaded(false);
  }, [activeImage?.url]);

  // NOTE: No variant → main-gallery sync here (deliberate). Selecting an option
  // or resolving a variant must NOT move the Main Product Gallery's activeIndex.
  // The gallery stays fully under the user's control (thumbnails, prev/next,
  // swipe). The Variant Bottom Sheet preview reacts to the selection via
  // `variantSheetPreviewImage` (see below) — the two image systems are decoupled.
  // Variant images themselves still appear in the gallery (group 1 of `images`).

  useEffect(() => {
    if (!thumbStripRef.current) return;
    const el = thumbStripRef.current.querySelector(`[data-thumb-index="${activeValidIndex}"]`);
    if (el) el.scrollIntoView({ behavior: "smooth", inline: "center", block: "nearest" });
  }, [activeValidIndex]);

  const handleMainImageError = useCallback(() => {
    const bad = activeImage?.url;
    if (!bad) return;
    setFailedImageUrls((prev) => {
      if (prev.has(bad)) return prev;
      const next = new Set(prev);
      next.add(bad);
      return next;
    });
  }, [activeImage]);

  const handleThumbError = useCallback((url: string) => {
    if (!url) return;
    setFailedImageUrls((prev) => {
      if (prev.has(url)) return prev;
      const next = new Set(prev);
      next.add(url);
      return next;
    });
  }, []);

  const goToImage = useCallback((idx: number) => {
    if (validGallery.length === 0) return;
    const clamped = Math.min(Math.max(0, idx), validGallery.length - 1);
    setActiveIndex(clamped);
  }, [validGallery.length]);

  const goPrev = useCallback(() => {
    if (validGallery.length <= 1) return;
    setActiveIndex((prev) => (prev - 1 + validGallery.length) % validGallery.length);
  }, [validGallery.length]);

  const goNext = useCallback(() => {
    if (validGallery.length <= 1) return;
    setActiveIndex((prev) => (prev + 1) % validGallery.length);
  }, [validGallery.length]);

  const canSwipe = validGallery.length > 1;
  const onGalleryTouchStart = useCallback((e: React.TouchEvent) => {
    if (!canSwipe) return;
    const t = e.touches[0];
    if (!t) return;
    galleryTouchRef.current = { startX: t.clientX, startY: t.clientY, startTime: Date.now() };
  }, [canSwipe]);

  const onGalleryTouchEnd = useCallback((e: React.TouchEvent) => {
    if (!canSwipe || !galleryTouchRef.current) return;
    const t = e.changedTouches[0];
    if (!t) { galleryTouchRef.current = null; return; }
    const dx = t.clientX - galleryTouchRef.current.startX;
    const dy = t.clientY - galleryTouchRef.current.startY;
    const dt = Date.now() - galleryTouchRef.current.startTime;
    galleryTouchRef.current = null;
    if (Math.abs(dx) < 36) return;
    if (Math.abs(dx) < Math.abs(dy) * 1.2) return;
    if (dt > 600) return;
    if (dx < 0) goNext(); else goPrev();
  }, [canSwipe, goNext, goPrev]);

  /* ── Variant Sheet preview: derived from the current selection, no extra state ──
     Priority:
       1. Exact fully-selected variant image (every option group selected + matching)
       2. Selected option value's own imageUrl (works with partial selections)
       3. Option-value image from variant mapping (optionValueImageMap)
       4. Main gallery's current image
       5. First valid product image
       6. null → no-image fallback UI                                    */
  const variantSheetPreviewImage = useMemo(() => {
    // Returns the image object only for valid, non-failed URLs.
    const pick = (u?: string, displayUrl?: string, alt?: string) => {
      if (!u || typeof u !== "string" || !u.trim()) return null;
      if (sheetFailedImageUrls.has(u) || failedImageUrls.has(u)) return null;
      return { url: u, displayUrl: displayUrl || u, thumbUrl: displayUrl || u, alt: alt || product?.name || "" } as any;
    };

    // 1) Exact fully-selected variant image.
    //    With option groups: used ONLY when every group is selected and the
    //    variant's mapping matches each one — never for partial selections and
    //    never for a stale variant from the previous selection.
    //    Without option groups: the auto-selected single/first variant is the
    //    product's own image, so its first valid image is the preview.
    let exactVariant: any = null;
    if (optionGroups.length === 0) {
      exactVariant = selectedVariant;
    } else {
      const pVariants = (product as any)?.variants;
      if (Array.isArray(pVariants)) {
        exactVariant = pVariants.find((v: any) => {
          const vOpts = variantOptions[v.id];
          if (!vOpts || typeof vOpts !== "object" || Array.isArray(vOpts)) return false;
          return optionGroups.every((g: any) => {
            const valId = selectedOptions[g.id];
            return !!valId && vOpts[g.id] === valId;
          });
        }) ?? null;
      }
    }
    if (exactVariant) {
      const vImgs: any[] = (exactVariant as any)?.images;
      if (Array.isArray(vImgs)) {
        for (const img of vImgs) {
          const hit = pick((img as any)?.url, (img as any)?.displayUrl, (img as any)?.alt ?? (exactVariant as any)?.name);
          if (hit) return hit;
        }
      }
    }

    // 2) Image directly on a selected option value (image-type options such as
    //    Color) — applies immediately even when not all required options are
    //    selected yet.
    for (const group of optionGroups) {
      const valId = selectedOptions[group.id];
      if (!valId) continue;
      const val = Array.isArray(group.values) ? group.values.find((v: any) => v.id === valId) : undefined;
      const hit = pick(val?.imageUrl, undefined, val?.label ?? val?.value);
      if (hit) return hit;
    }

    // 3) Option-value image from variant mapping (optionValueImageMap) for a
    //    selected option value that has no imageUrl of its own.
    for (const group of optionGroups) {
      const valId = selectedOptions[group.id];
      if (!valId) continue;
      const val = Array.isArray(group.values) ? group.values.find((v: any) => v.id === valId) : undefined;
      const hit = pick(optionValueImageMap[valId], undefined, val?.label ?? val?.value);
      if (hit) return hit;
    }

    // 4) Main gallery's current image (respects the user's gallery selection)
    if (activeImage) {
      const hit = pick(activeImage.url, activeImage.displayUrl, activeImage.alt);
      if (hit) return hit;
    }

    // 5) First valid product gallery image
    if (validGallery.length > 0) {
      const first = validGallery[0]?.img;
      const hit = pick(first?.url, first?.displayUrl, first?.alt);
      if (hit) return hit;
    }

    // 6) No valid image at all — JSX renders the no-image fallback.
    return null as any;
  }, [selectedVariant, optionGroups, selectedOptions, variantOptions, optionValueImageMap, activeImage, validGallery, failedImageUrls, sheetFailedImageUrls, product]);

  const handleSheetPreviewError = useCallback(() => {
    const bad = (variantSheetPreviewImage as any)?.url;
    if (!bad) return;
    // Track sheet-preview failures in their own set so a broken preview URL
    // never removes the same image from the main Product Gallery.
    setSheetFailedImageUrls((prev) => {
      if (prev.has(bad)) return prev;
      const next = new Set(prev);
      next.add(bad);
      return next;
    });
  }, [variantSheetPreviewImage]);

  /* ── Cart image: first IMAGE option value image, fallback to product image ── */
  const cartImageUrl = useMemo(() => {
    for (const group of optionGroups) {
      if (group.displayType !== "image") continue;
      const valId = selectedOptions[group.id];
      if (valId && optionValueImageMap[valId]) return optionValueImageMap[valId];
    }
    return product?.images?.[0]?.url ?? product?.primaryImage?.url ?? undefined;
  }, [optionGroups, selectedOptions, optionValueImageMap, product]);

  const baseAvailable = product?.inventory?.available ?? product?.inventory?.quantity ?? 0;
  const displayPrice = selectedVariant?.price ?? product?.price ?? 0;
  const priceLabel = formatBaht(displayPrice);
  const displayCompareAt = selectedVariant?.compareAtPrice ?? null;
  const displayDiscountPct = selectedVariant?.discountPercent ?? null;
  const displayStock = selectedVariant?.stock ?? baseAvailable;
  const maxSheetQty = Math.max(0, Math.min(99, displayStock));
  const outOfStock = displayStock <= 0;
  const lowStock = !outOfStock && displayStock <= 5;
  const avgRating = reviewSummary.total > 0 ? reviewSummary.avgRating : null;
  const hasOptionGroups = optionGroups.length > 0;
  const allRequiredSelected = useMemo(() => {
    if (!hasOptionGroups) return true;
    return optionGroups.every((g: any) => !g.required || selectedOptions[g.id]);
  }, [hasOptionGroups, optionGroups, selectedOptions]);
  const needsVariant = hasOptionGroups && (!allRequiredSelected || !selectedVariant);
  const canConfirm = !needsVariant && !outOfStock && Number.isSafeInteger(sheetQty) && sheetQty > 0 && sheetQty <= maxSheetQty && Number.isFinite(displayPrice) && displayPrice > 0 && !purchaseBusy;
  /* ── SEO ────────────────────────────────────────────────────────── */

  useEffect(() => {
    if (!product) return;
    setSeo({
      title: `${product.name} — VelShop`,
      description: product.description ?? t("productDetail.seoDesc", { name: product.name, price: formatBaht(product.price), unit: product.unit, shop: product.shopName ?? t("productDetail.defaultShop") }),
      // No Product/Offer schema or merchant availability during prelaunch:
      // stock by itself cannot establish whether an item is really buyable.
      ogImage: (activeImage?.displayUrl || activeImage?.url || validGallery[0]?.img?.displayUrl) ?? undefined,
    });
    return resetSeo;
  }, [product, validGallery, activeImage, t]);

  /* ── Scroll restoration for refresh + back/forward ───────────────── */
  useEffect(() => {
    if ('scrollRestoration' in history) {
      history.scrollRestoration = 'manual';
    }
    // Scroll to top on fresh navigation (new product ID)
    if (!loading && product) {
      window.scrollTo({ top: 0, behavior: 'instant' });
    }
  }, [loading, product, productId]);

  /* ── Compact selector thumbnails ────────────────────────────────── */

  const compactThumbnails = useMemo(() => {
    if (optionGroups.length === 0) return [];
    const firstGroup = optionGroups[0];
    if (!firstGroup?.values) return [];
    return firstGroup.values.slice(0, 5).map((val: any) => ({
      id: val.id,
      label: val.label,
      imageUrl: val.imageUrl || optionValueImageMap[val.id] || null,
      groupId: firstGroup.id,
      selected: selectedOptions[firstGroup.id] === val.id,
    }));
  }, [optionGroups, selectedOptions, optionValueImageMap]);

  const totalOptionValues = useMemo(() => {
    return optionGroups.reduce((sum: number, g: any) => sum + (Array.isArray(g.values) ? g.values.length : 0), 0);
  }, [optionGroups]);


  const selectedSummary = useMemo(() => {
    if (!hasOptionGroups || Object.keys(selectedOptions).length === 0) return null;
    const parts: string[] = [];
    for (const group of optionGroups) {
      const valId = selectedOptions[group.id];
      if (valId) {
        const val = group.values?.find((v: any) => v.id === valId);
        if (val) parts.push(val.label || val.value);
      }
    }
    return parts.length > 0 ? parts.join(" / ") : null;
  }, [hasOptionGroups, optionGroups, selectedOptions]);

  /* ── Handlers ───────────────────────────────────────────────────── */

  const openVariantSheet = useCallback((action?: PendingAction) => {
    setPendingAction(action ?? null);
    setSheetQty(1);
    setVariantSheetOpen(true);
  }, []);

  // Auto-clip qty when variant stock changes while sheet is open
  useEffect(() => {
    if (variantSheetOpen && sheetQty > maxSheetQty && maxSheetQty > 0) {
      setSheetQty(maxSheetQty);
    }
  }, [variantSheetOpen, maxSheetQty, sheetQty]);

  const handleAddToCart = useCallback(() => {
    if (!product) return;
    if (!isAuthenticated) { navigate("/auth?returnTo=" + encodeURIComponent(`/products/${product.id}`)); return; }
    if (outOfStock && !needsVariant) return;
    openVariantSheet("cart");
  }, [product, isAuthenticated, navigate, outOfStock, needsVariant, openVariantSheet]);

  const handleBuyNow = useCallback(() => {
    if (!product) return;
    if (!isAuthenticated) { navigate("/auth?returnTo=" + encodeURIComponent(`/products/${product.id}`)); return; }
    if (outOfStock && !needsVariant) return;
    openVariantSheet("buy");
  }, [product, isAuthenticated, navigate, outOfStock, needsVariant, openVariantSheet]);

  /**
   * The Buy Now payload. `buyNowItem` is a DISPLAY snapshot for the checkout
   * summary only — the server re-reads product, variant, price, stock and
   * publication state from Neon, so the snapshot can never become the price
   * authority. The cart is deliberately NOT touched: a direct purchase must not
   * append to it or overwrite an existing line's quantity.
   */
  const buyNowState = useCallback(() => {
    if (!product) return null;
    const variantId = selectedVariant?.id ?? null;
    return {
      buyNow: true as const,
      buyNowProductId: product.id,
      buyNowVariantId: variantId,
      buyNowQty: sheetQty,
      buyNowItem: {
        id: `buynow-${product.id}-${variantId ?? "base"}`,
        productId: product.id,
        variantId,
        // Pre-formatted "Size / Color" label, the same string a cart row shows.
        variantOptionLabels: selectedSummary,
        name: product.name,
        unit: product.unit ?? "",
        price: displayPrice,
        qty: sheetQty,
        stock: displayStock,
        shopName: product.shopName ?? null,
        imageUrl: cartImageUrl ?? null,
      },
    };
  }, [product, selectedVariant, sheetQty, displayPrice, displayStock, cartImageUrl, selectedSummary]);

  // A single purchase handler for both entry modes. Lock synchronously so a
  // fast second tap cannot create another cart mutation before React renders.
  const handleSheetAction = useCallback(async (action: PendingAction) => {
    if (!product || !action || purchaseLock.current || !canConfirm) return;
    if (!isAuthenticated) {
      navigate("/auth?returnTo=" + encodeURIComponent(`/products/${product.id}`));
      return;
    }
    purchaseLock.current = true;
    setPurchaseBusy(true);
    try {
      if (action === "cart") {
        const result = await add({
          id: product.id, name: product.name, unit: product.unit,
          price: displayPrice, stock: displayStock,
          variantId: selectedVariant?.id ?? null, imageUrl: cartImageUrl,
        }, sheetQty);
        if (!result.ok) { toast.error(t(cartAddMessage(result))); return; }
        fly(addBtnRef.current);
        setVariantSheetOpen(false);
        setPendingAction(null);
        toast.success(t("productDetail.addedFlash"), {
          description: t("productDetail.addedFlashDesc", { qty: sheetQty }),
        });
      } else {
        // Buy Now passes a display-only snapshot; the server remains the
        // authority for price, stock and delivery. Never mutate the cart.
        const state = buyNowState();
        if (state) {
          setVariantSheetOpen(false);
          setPendingAction(null);
          navigate("/checkout", { state });
        }
      }
    } catch {
      toast.error(t("cart.addFailed"));
    } finally {
      purchaseLock.current = false;
      setPurchaseBusy(false);
    }
  }, [product, isAuthenticated, navigate, canConfirm, displayPrice, displayStock, selectedVariant, cartImageUrl, add, buyNowState, sheetQty, fly, t]);

  const handleOptionSelect = useCallback((groupId: string, valueText: string) => {
    setSelectedOptions((prev) => ({
      ...prev,
      [groupId]: prev[groupId] === valueText ? "" : valueText,
    }));
  }, []);

  const handleWishlist = async () => {
    if (!product) return;
    if (!isAuthenticated) { navigate("/auth?returnTo=" + encodeURIComponent(`/products/${product.id}`)); return; }
    if(!wishlist.rows){void wishlist.retry();toast.error(t("productDetail.wishlistFailed"));return;}
    if(wishlist.busyId||!wishlist.writable)return;
    try{
      const saved=await wishlist.change(product.id,!wishlisted);
      toast.success(saved?t("productDetail.wishlistAdded"):t("productDetail.wishlistRemoved"));
    }catch{toast.error(t("productDetail.wishlistFailed"));}
  };

  const handleShare = () => {
    if (navigator.share && product) { navigator.share({ title: product.name, url: window.location.href }); }
    else { navigator.clipboard?.writeText(window.location.href); toast.success(t("productDetail.linkCopied")); }
  };

  /* ── Loading skeleton ───────────────────────────────────────────── */

  if (loading) {
    return (
      <div className="min-h-screen bg-background text-slate-900">
        <ShopHeader />
        <main className="mx-auto w-full max-w-6xl px-4 py-10 sm:px-6">
          <div className="grid gap-8 lg:grid-cols-2">
            <Skeleton className="aspect-square rounded-2xl" />
            <div className="space-y-4"><Skeleton className="h-8 w-2/3" /><Skeleton className="h-6 w-1/3" /><Skeleton className="h-24 w-full" /><Skeleton className="h-12 w-full" /></div>
          </div>
        </main>
      </div>
    );
  }

  /* ── Not found ──────────────────────────────────────────────────── */

  if (!product) {
    return (
      <div className="min-h-screen bg-background text-slate-900">
        <ShopHeader />
        <main className="mx-auto flex w-full max-w-6xl flex-col items-center px-4 py-24 text-center sm:px-6">
          <span className="flex size-14 items-center justify-center rounded-2xl bg-slate-100"><ImageOff className="size-7 text-slate-400" /></span>
          <h1 className="mt-5 text-xl font-bold text-slate-900">{loadFailed ? tr("โหลดสินค้าไม่สำเร็จ","Could not load product","ကုန်ပစ္စည်း မဖွင့်နိုင်ပါ") : t("productDetail.notFound")}</h1>
          <p className="mt-2 text-sm text-slate-500">{loadFailed ? tr("กรุณาตรวจสอบการเชื่อมต่อแล้วลองอีกครั้ง","Check your connection and try again.","ချိတ်ဆက်မှုစစ်ပြီး ထပ်စမ်းပါ။") : t("productDetail.notFoundDesc")}</p>
          {loadFailed && <Button className="mt-4 min-h-11 gap-2" onClick={() => void load()}><RefreshCw className="size-4"/>{tr("ลองอีกครั้ง","Retry","ထပ်စမ်းပါ")}</Button>}
          <Button className="mt-6 gap-1.5 bg-slate-900 text-white hover:bg-slate-800" asChild><Link to="/"><ArrowLeft className="size-4" />{t("productDetail.backToShop")}</Link></Button>
        </main>
      </div>
    );
  }

  /* ── Main render ────────────────────────────────────────────────── */

  const categoryKey = (product.categorySlug ?? product.category) as StoreProduct["category"];
  const categoryMeta = PRODUCT_CATEGORY_META[categoryKey];
  const tabs: { key: TabKey; label: string }[] = [
    { key: "details", label: t("productDetail.tabsDetails") },
    { key: "reviews", label: t("productDetail.tabsReviews") },
    { key: "recommend", label: t("productDetail.tabsRecommend") },
  ];

  return (
    <div className="flex min-h-screen flex-col bg-background text-slate-900">
      <ShopHeader />
      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-6 sm:px-6 sm:py-10">
        {/* Back button */}
        <button type="button" onClick={() => navigate("/products")} className="flex min-h-11 items-center gap-1.5 py-1 text-sm text-slate-500 transition-colors hover:text-slate-900">
          <ArrowLeft className="size-4" />{tr("กลับตลาด","Back to marketplace","ဈေးကွက်သို့ ပြန်သွားပါ")}
        </button>

        {/* ═══════════ TOP: Gallery + Info + Purchase ═══════════ */}
        <div className="mt-5 grid gap-6 lg:grid-cols-2 lg:gap-8">
          {/* Gallery — main image LEFT, the other images as a VERTICAL column on
              the right, separated by a real divider. One shared component (used by
              the VelSeller preview too), so the seller sees what the buyer sees. */}
          <ProductBannerSlot placement="product_above_gallery" label="เหนือแกลเลอรี" />
          <ProductGallery
            images={validGallery.map((entry) => ({
              id: entry.img.id ?? entry.img.url,
              url: entry.img.url,
              displayUrl: entry.img.displayUrl,
              thumbUrl: entry.img.thumbUrl,
              alt: entry.img.alt,
            }))}
            activeIndex={activeValidIndex}
            initialIndex={0}
            onIndexChange={goToImage}
            onOpenZoom={() => setGalleryOpen(true)}
            labels={{
              mainImageAlt: product.name,
              thumbAlt: (n: number) => t("productDetail.imageAlt", { n }),
              prev: (t as any)("productDetail.prevImage") ?? "รูปก่อนหน้า",
              next: (t as any)("productDetail.nextImage") ?? "รูปถัดไป",
              noImage: (t as any)("productDetail.noImage") ?? "ไม่มีรูปภาพสินค้า",
            }}
            thumbSize={72}
            className={validGallery.length === 0 ? "aspect-[5/3] lg:aspect-square" : undefined}
          />
          <ProductBannerSlot placement="product_below_image" label="ใต้รูปสินค้า" />

          {/* Product Info */}
          <div className="flex min-w-0 flex-col">
            <div className="flex flex-wrap items-center gap-2">
              <Badge className="rounded-squircle-xs bg-slate-100 text-slate-600 ring-1 ring-inset ring-slate-600/10">{categoryNames.get(categoryKey) ?? categoryMeta?.label ?? product.categorySlug ?? product.category}</Badge>
              {product.supplier && <Badge className="rounded-squircle-xs bg-accent text-emerald-700 ring-1 ring-inset ring-emerald-600/15">{product.supplier}</Badge>}
            </div>
            <div className="mt-3 flex items-start gap-3">
              <ProductTitle name={product.name} t={t} />
              <button type="button" aria-label={t("product.ariaWishlist")} aria-pressed={isAuthenticated&&!wishlist.rows?undefined:wishlisted} disabled={wishToggling||wishlist.loading||!!wishlist.busyId||(isAuthenticated&&wishlist.rows!==null&&!wishlist.writable)} onClick={handleWishlist} className="ml-auto flex size-11 shrink-0 items-center justify-center rounded-squircle border border-slate-200 bg-white hover:bg-slate-50">
                <Heart className={"size-5 "+(wishlisted?"fill-rose-500 text-rose-500":"text-slate-500")} />
              </button>
            </div>

            {/* Price + Rating */}
            <div className="mt-4 rounded-2xl border border-slate-200 bg-white p-4">
              <div className="flex items-end justify-between gap-3">
                <div className="min-w-0 flex-1">
                  <div className="flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-1">
                    <div className="flex items-baseline gap-x-1">
                      <span className="text-2xl font-bold tabular-nums tracking-tight text-red-600" style={{ overflowWrap: "anywhere" }}>{priceLabel}</span>
                    </div>
                    <span className="text-xs font-normal text-slate-500">/{product.unit}</span>
                    {needsVariant&&<span className="text-xs font-medium text-muted-foreground">{tr("ราคาจริงตามตัวเลือกที่เลือก","Price depends on selected option","ဈေးနှုန်းသည် ရွေးထားသော အမျိုးအစားအပေါ် မူတည်ပါသည်")}</span>}
                  </div>
                  {(displayCompareAt && displayCompareAt > displayPrice) || (displayDiscountPct && displayDiscountPct > 0) ? (
                    <div className="mt-1 flex min-w-0 flex-wrap items-center gap-2">
                      {displayCompareAt && displayCompareAt > displayPrice && (
                        <span className="text-sm text-slate-400 line-through" style={{ overflowWrap: "anywhere" }}>{formatBaht(displayCompareAt)}</span>
                      )}
                      <span className="rounded bg-red-50 px-1.5 py-0.5 text-xs font-semibold text-red-600">
                        -{Math.round(displayDiscountPct ?? ((displayCompareAt! - displayPrice) / displayCompareAt!) * 100)}%
                      </span>
                    </div>
                  ) : null}
                  <p className={`mt-1.5 text-xs ${outOfStock ? "font-medium text-red-500" : lowStock ? "font-medium text-amber-600" : "text-slate-400"}`}>
                    {needsVariant?tr("เลือกตัวเลือกเพื่อตรวจสอบสต็อกและราคาที่แน่นอน","Select an option to check exact price and stock","ဈေးနှုန်းနှင့် လက်ကျန်အတိအကျကြည့်ရန် ရွေးချယ်ပါ"):outOfStock ? t("productDetail.outOfStockDesc") : lowStock ? t("productDetail.lowStock", { count: displayStock, unit: product.unit }) : t("productDetail.inStock", { count: displayStock, unit: product.unit })}
                  </p>
                </div>
                <div className="flex shrink-0 items-center gap-3">
                  {product.soldCount != null && product.soldCount > 0 && <span className="hidden text-xs text-slate-400 sm:inline">{t("productDetail.sold", { count: product.soldCount })}</span>}
                  {reviewSummary.total > 0 && (
                    <div className="flex items-center gap-1 text-sm">
                      <Star className="size-4 fill-amber-400 text-amber-400" />
                      <span className="font-semibold tabular-nums text-slate-900">{avgRating?.toFixed(1)}</span>
                      <span className="text-xs text-slate-400">({reviewSummary.total})</span>
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* ═══════════ COMPACT VARIANT SELECTOR ═══════════ */}
            {hasOptionGroups && (
              <button
                type="button"
                onClick={() => openVariantSheet(null)}
                className="mt-3 flex w-full items-center gap-3 rounded-2xl border border-slate-200 bg-white p-4 text-left transition-colors hover:border-slate-300"
                aria-label={t("productDetail.selectOptions")}
              >
                <LayoutGrid className="size-4 shrink-0" />
                <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5"><span className="w-full text-sm font-medium">{selectedSummary||t("productDetail.selectOptions")}</span>
                  {compactThumbnails.map((thumb: { id: string; label: string; imageUrl: string | null; groupId: string; selected: boolean }) => (
                    <span
                      key={thumb.id}                        className={`${thumb.imageUrl?"size-10":"min-h-10 max-w-[9rem] px-2 flex items-center"} shrink-0 overflow-hidden rounded-lg border transition-colors ${thumb.selected ? "border-brand ring-1 ring-brand/30" : "border-slate-200"}`}
                    >
                      {thumb.imageUrl ? (
                        <img src={thumb.imageUrl} alt={thumb.label} className="size-full object-cover" />
                      ) : (
                        <span className="max-w-full truncate text-xs font-medium text-slate-600">{thumb.label}</span>
                      )}
                    </span>
                  ))}
                  {totalOptionValues > 5 && (
                    <span className="flex size-10 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                      +{totalOptionValues - 5}
                    </span>
                  )}
                </div>
                <ChevronRight className="size-4 shrink-0 text-slate-300" />
              </button>
            )}

            {/* ═══════════ SELECTED VARIANT SUMMARY ═══════════ */}
            {selectedSummary && (
              <div className="mt-2 rounded-xl bg-accent px-3 py-2 text-xs font-medium text-accent-foreground">
                {selectedSummary}
              </div>
            )}

            {product.shopId&&<Link to={`/shops/${product.shopId}`} className="mt-3 flex min-h-11 items-center gap-3 rounded-squircle-lg border bg-card p-3 transition-colors hover:border-slate-300"><span className="flex size-10 shrink-0 items-center justify-center rounded-squircle bg-accent text-brand-strong"><Store className="size-5" aria-hidden/></span><span className="min-w-0 flex-1"><span className="block break-words text-sm font-semibold">{product.shopName??t("productDetail.defaultShop")}</span><span className="text-xs text-muted-foreground">{t("productDetail.viewShop")}</span></span><ChevronRight className="size-4 shrink-0" aria-hidden/></Link>}
            {/* Carrier and cost are only known after the buyer selects an address and rate. */}
            <div className="mt-3 flex items-start gap-3 rounded-squircle-lg border bg-card p-4 text-sm">
              <Truck className="mt-0.5 size-5 shrink-0 text-brand" aria-hidden/>
              <div className="min-w-0"><p className="font-semibold">{tr("เลือกขนส่งด้วยตัวเอง","Choose your delivery","ပို့ဆောင်မှုကို ကိုယ်တိုင်ရွေးချယ်ပါ")}</p><p className="mt-1 text-muted-foreground">{tr("ค่าจัดส่งและตัวเลือกขนส่งจะแสดงหลังเลือกที่อยู่ในขั้นตอนชำระเงิน","Available delivery options and fees are shown after selecting an address at checkout.","ငွေပေးချေချိန် လိပ်စာရွေးပြီးမှ ပို့ဆောင်မှုနှင့် အခများကို ပြသပါမည်။")}</p></div>
            </div>
            {/^\s*(\[ทดสอบ\]|\[test\])/i.test(product.name)&&<p className="mt-3 flex items-start gap-2 rounded-squircle-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900"><AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden/><span>{tr("สินค้าทดสอบเท่านั้น ไม่ตัดเงินจริงหรือจัดส่งจริง","Test item only. No actual charge or physical dispatch.","စမ်းသပ် ကုန်ပစ္စည်းသာဖြစ်သည်။ ငွေကောက်ခံခြင်းနှင့် ပို့ဆောင်ခြင်း မရှိပါ။")}</span></p>}

            <ProductBannerSlot placement="product_below_price" label="ใต้ราคา" />
            <SandboxCheckoutLink productId={product.id}/>

            {/* ═══════════ STICKY BOTTOM ACTION BAR ═══════════ */}
            <div className="sticky bottom-[calc(4.75rem+env(safe-area-inset-bottom))] z-40 -mx-4 mt-4 border-t border-slate-200 bg-white/95 px-4 py-3 pb-4 backdrop-blur md:static md:mx-0 md:mt-4 md:border-0 md:bg-transparent md:p-0 md:pb-0 md:backdrop-blur-none">
              <div className="flex gap-2">
                <Button
                  ref={addBtnRef}
                  className={`flex-1 min-w-0 max-w-full min-h-11 gap-1.5 shrink basis-0 ${ACTION_BUTTON_CLASSES.buy}`}
                  onClick={handleBuyNow}
                  disabled={outOfStock && !needsVariant}
                >
                  <Zap className="size-4 shrink-0" />
                  <span className="min-w-0 max-w-full truncate">{t("productDetail.buyNow")}</span>
                </Button>
                <Button
                  className={`flex-1 min-w-0 max-w-full min-h-11 gap-1.5 shrink basis-0 ${ACTION_BUTTON_CLASSES.cart}`}
                  onClick={handleAddToCart}
                  disabled={outOfStock && !needsVariant}
                >
                  <ShoppingCart className="size-4 shrink-0" />
                  <span className="min-w-0 max-w-full truncate hidden sm:inline">{t("productDetail.addToCart")}</span>
                  <span className="min-w-0 max-w-full truncate sm:hidden">{t("productDetail.addToCartSm")}</span>
                </Button>
              </div>
            </div>
          </div>
        </div>

        <ProductBannerSlot placement="product_above_tabs" label="เหนือแท็บรายละเอียด" />

        {/* ═══════════ TABS ═══════════ */}
        <section className="mt-8">
          <div className="flex border-b border-slate-200" aria-label={tr("ข้อมูลสินค้า","Product information","ကုန်ပစ္စည်း အချက်အလက်")}>
            {tabs.map((tab) => (
              <button key={tab.key} type="button" aria-pressed={activeTab===tab.key} onClick={() => setActiveTab(tab.key)} className={`flex-1 min-w-0 min-h-11 px-2 py-3 sm:px-4 text-center text-sm font-semibold transition-colors ${activeTab === tab.key ? "border-b-2 border-brand text-slate-900" : "text-slate-400 hover:text-slate-600"}`}>
                {tab.label}
                {tab.key === "reviews" && reviewSummary.total > 0 && <span className="ml-1.5 rounded-squircle-xs bg-slate-100 px-1.5 py-0.5 text-2xs font-medium tabular-nums text-slate-500">{reviewSummary.total}</span>}
              </button>
            ))}
          </div>
          <div className="mt-6">
            {/* Tab: Recommend */}
            {activeTab === "recommend" && (
              <div className="space-y-8">
                <ProductCarousel title={t("productDetail.recommendedProducts")} products={recommended} emptyText={t("productDetail.noRecommendedProducts")} t={t} />
                <ProductCarousel title={t("productDetail.similarProducts")} products={similar} emptyText={t("productDetail.noSimilarProducts")} t={t} />
                {recommended.length === 0 && similar.length === 0 && (
                  <div className="rounded-2xl border border-dashed border-slate-300 bg-white px-6 py-12 text-center"><p className="text-sm font-medium text-slate-500">{t("productDetail.noRecommendedProducts")}</p></div>
                )}
              </div>
            )}

            {/* Tab: Details */}
            {activeTab === "details" && (
              <div className="rounded-2xl border border-slate-200 bg-white p-5">
                <h3 className="mb-3 text-base font-bold text-slate-900">{t("productDetail.detailsTabTitle")}</h3>
                {/* Rich description: the seller's content blocks in their own
                    order (heading / text / image / image+caption / image+text),
                    then any detail images uploaded before blocks existed, then
                    the plain description as the summary. Detail images are NOT
                    part of the gallery — that separation is the point. */}
                <ProductDescriptionContent
                  blocks={((product as any)?.descriptionBlocks ?? []) as DescriptionBlock[]}
                  labels={{
                    imageAlt: (n: number) => t("productDetail.imageAlt", { n }),
                    noImage: (t as any)("productDetail.noImage") ?? "ไม่มีรูปภาพสินค้า",
                  }}
                />
                {detailImages.length > 0 && (
                  <div className="mt-4 space-y-3">
                    {detailImages.map((img, i) => (
                      <figure key={img.id} className="overflow-hidden rounded-xl border border-slate-200 bg-white">
                        <img
                          src={img.displayUrl || img.url}
                          alt={img.alt || t("productDetail.imageAlt", { n: i + 1 })}
                          className="w-full object-contain"
                          loading="lazy"
                          decoding="async"
                        />
                      </figure>
                    ))}
                  </div>
                )}
                {((product as any)?.descriptionBlocks ?? []).length === 0 && (
                  <ExpandableDescription text={product.description ?? ""} t={t} />
                )}
                <div className="mt-5 grid grid-cols-2 gap-3 border-t border-slate-100 pt-5 text-sm">
                  <div><span className="text-slate-400">{t("productDetail.name")}</span><p className="mt-0.5 font-medium text-slate-900">{product.name}</p></div>
                  <div><span className="text-slate-500">{tr("การจัดส่ง","Delivery","ပို့ဆောင်မှု")}</span><p className="mt-0.5 font-medium text-slate-900">{tr("เลือกขนส่งที่ชำระเงิน","Choose at checkout","ငွေပေးချေချိန် ရွေးချယ်ပါ")}</p></div>
                  <div><span className="text-slate-400">{t("productDetail.category")}</span><p className="mt-0.5 font-medium text-slate-900">{categoryNames.get(categoryKey) ?? categoryMeta?.label ?? product.categorySlug ?? product.category}</p></div>
                  {product.supplier && <div><span className="text-slate-400">{t("productDetail.supplier")}</span><p className="mt-0.5 font-medium text-slate-900">{product.supplier}</p></div>}
                </div>
              </div>
            )}

            {/* Tab: Reviews */}
            {activeTab === "reviews" && (
              <div className="space-y-5">
                <div role="status" className="rounded-2xl border border-slate-200 bg-white p-4 text-sm text-slate-600">
                  <p className="flex items-center gap-2 font-semibold text-slate-800"><BadgeCheck className="size-4 shrink-0 text-slate-500" aria-hidden="true"/>{tr("การเขียนรีวิวยังไม่เปิดให้บริการ","Writing reviews is not available yet","သုံးသပ်ချက်ရေးသားခြင်းကို မဖွင့်လှစ်ရသေးပါ")}</p>
                  <p className="mt-1">{tr("เมื่อเปิดให้บริการ จะรองรับรีวิวจากผู้ซื้อที่ได้รับสินค้าแล้วเท่านั้น","When available, reviews will require a delivered purchase.","ဖွင့်လှစ်ပြီးပါက ပစ္စည်းလက်ခံရရှိပြီးသော ဝယ်သူများသာ သုံးသပ်ချက်ရေးနိုင်ပါမည်။")}</p>
                </div>
                {reviewsLoading ? (
                  <div className="flex items-center justify-center gap-2 rounded-2xl border border-slate-200 bg-white px-6 py-12 text-sm text-slate-400">
                    <Loader2 className="size-4 animate-spin" />
                    {t("productDetail.loadingReviews")}
                  </div>
                ) : reviewsError ? (
                  <div className="rounded-2xl border border-dashed border-slate-300 bg-white px-6 py-10 text-center">
                    <p className="text-sm text-slate-500">{t("productDetail.reviewsFailed")}</p>
                    <button type="button" onClick={() => { setReviewsError(false); setReviewsLoading(true); void loadReviews(); }} className="mt-3 inline-flex items-center gap-1 rounded-md border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50">
                      <RefreshCw className="size-3.5" />
                      {t("productDetail.reviewsRetry")}
                    </button>
                  </div>
                ) : (
                  <>
                    {/* Summary + list */}
                    {reviewSummary.total > 0 && <div className="rounded-2xl border border-slate-200 bg-white p-5"><RatingDistribution summary={reviewSummary} t={t} /></div>}
                    {reviews.length === 0 ? (
                      <div className="rounded-2xl border border-dashed border-slate-300 bg-white px-6 py-10 text-center">
                        <Star className="mx-auto size-7 text-slate-300" />
                        <p className="mt-3 text-sm font-medium text-slate-600">{t("productDetail.noReviews")}</p>
                        <p className="mt-1 text-xs text-slate-400">{t("productDetail.noReviewsDesc")}</p>
                      </div>
                    ) : (
                      <div className="space-y-3">
                        {reviews.map((r) => (
                          <div key={r.id} className="rounded-xl border border-slate-200 bg-white p-4">
                            <div className="flex items-start justify-between gap-2">
                              <div className="flex min-w-0 items-center gap-2.5">
                                {r.customerAvatar ? (
                                  <img src={r.customerAvatar} alt="" className="size-8 shrink-0 rounded-full object-cover" />
                                ) : (
                                  <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-slate-100 text-xs font-semibold text-slate-400">
                                    {(r.customerName ?? "?").charAt(0).toUpperCase()}
                                  </span>
                                )}
                                <div className="min-w-0">
                                  <div className="flex items-center gap-1">
                                    {Array.from({ length: 5 }).map((_, i) => (
                                      <Star key={i} className={`size-3 ${i < r.rating ? "fill-amber-400 text-amber-400" : "text-slate-200"}`} />
                                    ))}
                                  </div>
                                  <p className="mt-0.5 truncate text-xs font-medium text-slate-500">{r.customerName ?? t("productDetail.customer")}</p>
                                </div>
                              </div>
                              <span className="shrink-0 text-2xs text-slate-400">{formatRelativeTime(r.createdAt, lang, t)}</span>
                            </div>
                            {r.verifiedPurchase && (
                              <p className="mt-2 flex items-center gap-1 text-2xs font-medium text-emerald-700">
                                <BadgeCheck className="size-3.5" />
                                {t("productDetail.verifiedPurchase")}
                              </p>
                            )}
                            {r.comment && <p className="mt-1.5 whitespace-pre-line text-sm leading-6 text-slate-600">{r.comment}</p>}
                            {Array.isArray(r.images) && r.images.length > 0 && (
                              <div className="mt-3 flex flex-wrap gap-2">
                                {r.images.map((img, i) => (
                                  <img key={i} src={img} alt="" loading="lazy" className="size-16 shrink-0 rounded-lg border border-slate-200 object-cover" />
                                ))}
                              </div>
                            )}

                          </div>
                        ))}
                        {reviewHasMore && (
                          <button
                            type="button"
                            onClick={() => void loadMoreReviews()}
                            disabled={reviewsLoadingMore}
                            className="mx-auto flex items-center gap-1.5 text-sm font-medium text-brand transition-colors hover:text-brand-strong disabled:opacity-50"
                          >
                            {reviewsLoadingMore ? <Loader2 className="size-3.5 animate-spin" /> : <ChevronDown className="size-3.5" />}
                            {t("productDetail.loadMoreReviews")}
                          </button>
                        )}
                      </div>
                    )}
                  </>
                )}
              </div>
            )}
          </div>
        </section>

        {/* ═══════════ SHOP SECTION ═══════════ */}
        <section className="mt-8 space-y-3">
          <h2 className="text-base font-semibold">{tr("สอบถามเกี่ยวกับสินค้านี้","Questions about this product","ကုန်ပစ္စည်းအကြောင်း မေးမြန်းရန်")}</h2>
          <Button
            type="button"
            variant="outline"
            className="w-full gap-1.5 border-slate-200 text-slate-700"
            onClick={() => void (async () => {
              if (!product.shopId||chatStartRef.current) return;
              if(!isAuthenticated){navigate("/auth?returnTo="+encodeURIComponent(window.location.pathname));return;}
              const c=new AbortController();chatStartRef.current=c;setChatStarting(true);
              try {
                const conv = user?.accountType==="marketplace"?await startPrimaryChat(user.id,product.shopId,AbortSignal.any([c.signal,AbortSignal.timeout(20000)])):await createConversation({ shopId: product.shopId, productId: product.id });
                if(c.signal.aborted)return;
                navigate(`/chat${conv?.id ? `?conv=${encodeURIComponent(conv.id)}` : ""}`);
              } catch (err) {
                if(!c.signal.aborted)toast.error(t("chat.sendError"));
              }finally{if(chatStartRef.current===c){chatStartRef.current=null;setChatStarting(false)}}
            })()}
            disabled={chatStarting}
          >
            <MessageCircle className="size-4" />
            {t("chat.chatWithShop")}
          </Button>
        </section>
      </main>

      {/* ═══════════ VARIANT BOTTOM SHEET ═══════════ */}
      <Sheet open={variantSheetOpen} onOpenChange={(o) => { if (!o && purchaseLock.current) return; setVariantSheetOpen(o); if (!o) setPendingAction(null); }}>
        <SheetContent side="bottom" aria-busy={purchaseBusy} className="mx-auto max-h-[90dvh] gap-0 overflow-hidden rounded-t-2xl border-t border-slate-200 p-0 md:bottom-auto md:top-1/2 md:max-w-xl md:-translate-y-1/2 md:rounded-2xl [&>button:last-child]:flex [&>button:last-child]:size-11 [&>button:last-child]:items-center [&>button:last-child]:justify-center [&>button:last-child]:top-2 [&>button:last-child]:right-2">
          <div className="shrink-0 px-4 pt-4 pr-16 sm:px-6 sm:pr-16"><SheetTitle className="text-base">{t("productDetail.options")}</SheetTitle><SheetDescription className="mt-1 line-clamp-2">{product.name}</SheetDescription></div>

          {/* Drag handle */}
          <div className="flex justify-center pt-2 pb-1 md:hidden">
            <div className="h-1 w-10 rounded-full bg-slate-300" />
          </div>

          {/* ── Sticky product preview header ── */}
          <div className="relative shrink-0 border-b border-slate-200 bg-white px-4 pt-2 pb-3 shadow-sm sm:px-6">
            {/* Product header — larger preview (stacks on narrow screens so
                the 180px image + price column can never exceed the viewport) */}
            <div className="flex flex-row items-start gap-3">
              <div className="h-[96px] w-[96px] shrink-0 self-start overflow-hidden rounded-xl border border-slate-200 bg-slate-50 sm:h-[100px] sm:w-[100px]">
                {variantSheetPreviewImage ? (
                  <img
                    key={variantSheetPreviewImage.url}
                    src={(variantSheetPreviewImage as any).displayUrl || variantSheetPreviewImage.url}
                    alt={(variantSheetPreviewImage as any).alt || product.name}
                    className="size-full object-contain p-1.5"
                    loading="lazy"
                    decoding="async"
                    onError={handleSheetPreviewError}
                  />
                ) : (
                  <span className="flex size-full flex-col items-center justify-center gap-1.5 bg-slate-50 px-2 text-center"><ImageOff className="size-8 text-slate-300" /><span className="text-2xs font-medium text-slate-400">{(t as any)("productDetail.noImage") ?? "no image"}</span></span>
                )}
              </div>
              <div className="min-w-0 flex-1">
                {/* Selected summary */}
                {selectedSummary && (
                  <p className="mb-1 text-xs font-medium text-accent-foreground" style={{ overflowWrap: "anywhere" }}>{selectedSummary}</p>
                )}
                <div className="flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-1">
                    <div className="flex items-baseline gap-x-1">
                      <span className="text-xl font-bold tabular-nums tracking-tight text-red-600" style={{ overflowWrap: "anywhere" }}>{priceLabel}</span>
                    </div>
                    <span className="text-xs font-normal text-slate-400">/{product.unit}</span>
                  </div>
                {displayCompareAt && displayCompareAt > displayPrice && (
                  <div className="mt-1 flex min-w-0 flex-wrap items-center gap-2">
                    <span className="text-sm text-slate-400 line-through" style={{ overflowWrap: "anywhere" }}>{formatBaht(displayCompareAt)}</span>
                    <span className="rounded bg-red-50 px-1.5 py-0.5 text-xs font-semibold text-red-600">-{Math.round(((displayCompareAt - displayPrice) / displayCompareAt) * 100)}%</span>
                  </div>
                )}
                {!displayCompareAt && displayDiscountPct && displayDiscountPct > 0 && (
                  <div className="mt-1">
                    <span className="rounded bg-red-50 px-1.5 py-0.5 text-xs font-semibold text-red-600">-{Math.round(displayDiscountPct)}%</span>
                  </div>
                )}
                <p className={`mt-2 text-xs ${outOfStock ? "font-medium text-red-500" : displayStock <= 5 ? "font-medium text-amber-600" : "text-slate-400"}`}>
                  {needsVariant ? tr("เลือกตัวเลือกเพื่อตรวจสอบราคาและสต็อก","Select an option to check price and stock","ဈေးနှုန်းနှင့် လက်ကျန်စစ်ရန် ရွေးပါ") : outOfStock ? t("product.outOfStock") : displayStock <= 5 ? t("product.lowStock", { count: displayStock, unit: product.unit }) : t("product.inStockShort")}
                </p>
              </div>
            </div>

          </div>

          {/* ── Scrollable options area ── */}
          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pb-4 sm:px-6">

            {/* Option groups with thumbnails */}
            {hasOptionGroups && (
              <div className="mt-4 space-y-4 border-t border-slate-100 pt-4">
                {optionGroups.map((group: any) => (
                  <div key={group.id}>
                    <div className="flex items-center justify-between">
                      <p className="text-xs font-semibold text-slate-700">
                        {group.name}
                        {group.required && <span className="ml-1 text-red-400">*</span>}
                      </p>
                      {group === optionGroups[0] && (
                        <button
                          type="button"
                          onClick={() => setCompactSheet((c) => !c)}
                          className="flex size-11 items-center justify-center rounded-lg text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-600"
                          aria-label={compactSheet ? t("productDetail.expandOptions") : t("productDetail.collapseOptions")}
                        >
                          {compactSheet ? <Maximize2 className="size-3.5" /> : <Minimize2 className="size-3.5" />}
                        </button>
                      )}
                    </div>
                    <div className={`mt-2 flex flex-wrap ${compactSheet ? "gap-2" : "gap-3"}`}>
                      {(Array.isArray(group.values) ? group.values : []).map((val: any) => {
                        const isSelected = selectedOptions[group.id] === val.id;
                        // Check in-stock availability using real variant combinations
                        const pVariants = (product as any)?.variants as Array<Record<string, any>> | undefined;
                        const vOptsMap = (product as any)?.variantOptions as Record<string, Record<string, string>> | undefined;
                        let valueInStock = true;
                        let valueStock = 0;
                        if (pVariants && vOptsMap) {
                          valueInStock=false;
                          // Build candidate options: current selection + this candidate value
                          const candidateOptions = { ...selectedOptions, [group.id]: val.id };
                          for (const v of pVariants) {
                            const vOpts = vOptsMap[v.id];
                            if (!vOpts) continue;
                            const matches = Object.entries(candidateOptions).every(([gId, vId]) => {
                              if (!vId) return true;
                              return vOpts[gId] === vId;
                            });
                            if (matches && (v.stock ?? 0) > 0) {
                              valueStock += Number(v.stock);
                              valueInStock = true;
                            }
                          }
                        }
                        const isImageGroup = group.displayType === "image";
                        const valStockLabel = !valueInStock ? (
                          <span className={`${compactSheet ? "text-2xs" : "text-2xs"} text-red-400`}>{t("productDetail.stockOut")}</span>
                        ) : valueStock > 0 ? (
                          <span className={`${compactSheet ? "text-2xs" : "text-2xs"} ${valueStock <= 5 ? "text-amber-600" : "text-slate-400"}`}>
                            {valueStock <= 5 ? t("productDetail.stockLeft", { count: valueStock }) : `${valueStock} ${product.unit ?? ""}`}
                          </span>
                        ) : null;

                        if (isImageGroup) {
                          // IMAGE option: image + text card layout
                          return (
                            <button
                              key={val.id}
                              type="button"
                              disabled={!valueInStock || purchaseBusy}
                              onClick={() => handleOptionSelect(group.id, val.id)}
                              className={`${compactSheet ? "w-[88px] min-h-[96px] p-1.5" : "w-[112px] min-h-[128px] p-2"} flex flex-col items-center justify-center gap-1.5 rounded-xl border transition-colors ${
                                isSelected
                                  ? "border-brand bg-accent ring-1 ring-brand/30"
                                  : valueInStock
                                    ? "border-slate-200 bg-white hover:border-slate-300 active:bg-slate-50"
                                    : "border-slate-100 bg-slate-50 opacity-40"
                              }`}
                              aria-pressed={isSelected}
                              aria-label={`${val.label || val.value}${!valueInStock ? " - หมด" : ""}`}
                            >
                              {val.imageUrl || optionValueImageMap[val.id] ? (
                                <img src={val.imageUrl || optionValueImageMap[val.id]} alt="" className={`${compactSheet ? "size-14" : "size-[72px]"} rounded-lg object-contain bg-slate-50`} loading="lazy" />
                              ) : (
                                <span className={`${compactSheet ? "size-14 text-2xs" : "size-[72px] text-sm"} flex items-center justify-center rounded-lg bg-slate-100 font-semibold text-slate-500`}>
                                  {(val.label || val.value).slice(0, 3)}
                                </span>
                              )}
                              <span className={`max-w-full truncate ${compactSheet ? "text-2xs" : "text-xs"} font-medium ${isSelected ? "text-brand" : valueInStock ? "text-slate-700" : "text-slate-400 line-through"}`}>
                                {val.label || val.value}
                              </span>
                              {valStockLabel}
                            </button>
                          );
                        }

                        // TEXT option: compact pill/chip — no image, no placeholder
                        return (
                          <button
                            key={val.id}
                            type="button"
                            disabled={!valueInStock || purchaseBusy}
                            onClick={() => handleOptionSelect(group.id, val.id)}
                            className={`flex min-h-11 max-w-full items-center gap-1.5 rounded-lg border px-3 py-1.5 ${compactSheet ? "text-2xs" : "text-xs"} font-medium transition-colors ${
                              isSelected
                                ? "border-brand bg-accent text-brand ring-1 ring-brand/30"
                                : valueInStock
                                  ? "border-slate-200 bg-white text-slate-700 hover:border-slate-300 active:bg-slate-50"
                                  : "border-slate-100 bg-slate-50 text-slate-400 opacity-50"
                            }`}
                            aria-pressed={isSelected}
                              aria-label={`${val.label || val.value}${!valueInStock ? " - หมด" : ""}`}
                          >
                            <span className="truncate">{val.label || val.value}</span>
                            {valStockLabel}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>
            )}

            {/* Quantity selector */}
            {!outOfStock && (
              <div className="mt-4 border-t border-slate-100 pt-4">
                <div className="flex items-center justify-between">
                  <div className="min-w-0"><p className="text-xs font-semibold text-slate-700">{t("cartDrawer.quantity")}</p>{displayStock > 99 && <p className="mt-1 text-xs text-slate-500">{tr("สูงสุด 99 ชิ้นต่อรายการ","Max 99 per line","တစ်ကြောင်းလျှင် အများဆုံး 99")}</p>}</div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setSheetQty((q) => Math.max(1, q - 1))}
                      disabled={sheetQty <= 1 || needsVariant || purchaseBusy}
                      className="flex size-11 items-center justify-center rounded-lg border border-slate-200 text-slate-600 transition-colors hover:bg-slate-50 disabled:opacity-40"
                      aria-label={t("cartDrawer.ariaDecrease")}
                    >
                      <Minus className="size-3.5" />
                    </button>
                    <span className="w-8 text-center text-sm font-semibold tabular-nums text-slate-900">{sheetQty}</span>
                    <button
                      type="button"
                      onClick={() => setSheetQty((q) => Math.min(maxSheetQty, q + 1))}
                      disabled={sheetQty >= maxSheetQty || needsVariant || purchaseBusy}
                      className="flex size-11 items-center justify-center rounded-lg border border-slate-200 text-slate-600 transition-colors hover:bg-slate-50 disabled:opacity-40"
                      aria-label={t("cartDrawer.ariaIncrease")}
                    >
                      <Plus className="size-3.5" />
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Sticky confirm area — one action per entry mode; all three in “options” mode */}
          <div className="shrink-0 border-t border-slate-200 bg-white px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:px-6 sm:py-4">
            {purchaseBusy && <p role="status" className="mb-2 flex items-center gap-2 text-sm text-slate-600"><Loader2 className="size-4 animate-spin" aria-hidden/>{tr("กำลังตรวจสอบรายการ โปรดรอสักครู่","Confirming your item. Please wait.","รายการကို အတည်ပြုနေသည်။ ခေတ္တစောင့်ပါ။")}</p>}
            <div className="mb-3 flex items-baseline justify-between gap-3" aria-live="polite"><span className="text-sm font-medium text-slate-600">{tr("ยอดสินค้า (ไม่รวมค่าจัดส่ง)","Items subtotal (excluding delivery)","ပစ္စည်းစုစုပေါင်း (ပို့ဆောင်ခ မပါ)")}</span><strong className="shrink-0 text-lg font-bold tabular-nums text-slate-900">{needsVariant ? "—" : formatBaht(displayPrice * sheetQty)}</strong></div>
            {outOfStock && !needsVariant ? (
              <Button className="w-full bg-slate-100 text-slate-400" disabled>{t("product.outOfStock")}</Button>
            ) : pendingAction === null ? (
              /* ── Options mode: show all 3 action buttons ── */
              <div className="flex flex-col gap-2">
                <div className="flex gap-2">
                  <Button
                    className={`min-w-0 min-h-11 flex-1 gap-1.5 ${ACTION_BUTTON_CLASSES.buy}`}
                    disabled={!canConfirm}
                    onClick={() => handleSheetAction("buy")}
                  >
                    <Zap className="size-4" />
                    {t("productDetail.buyNow")}
                  </Button>
                  <Button
                    className={`min-w-0 min-h-11 flex-1 gap-1.5 ${ACTION_BUTTON_CLASSES.cart}`}
                    disabled={!canConfirm}
                    onClick={() => handleSheetAction("cart")}
                  >
                    <ShoppingCart className="size-4" />
                    {t("productDetail.addToCart")}
                  </Button>
                </div>
              </div>
            ) : (
              /* ── Direct mode: show single action button ── */

              <Button
                className={`w-full min-h-11 gap-1.5 ${ACTION_BUTTON_CLASSES[pendingAction]}`}
                disabled={!canConfirm}
                onClick={() => handleSheetAction(pendingAction)}
              >
                {pendingAction === "buy" ? (
                  <><Zap className="size-4" />{t("productDetail.buyNow")}</>
                ) : (
                  <>
                    <ShoppingCart className="size-4" />
                    {t("productDetail.addToCart")}
                  </>
                )}
              </Button>
            )}
          </div>
        </SheetContent>
      </Sheet>

      {/* Gallery Lightbox */}
      <GalleryLightbox
        images={validGallery.map((entry) => ({
          src: entry.img.displayUrl || entry.img.url,
          alt: entry.img.alt || product.name,
          thumb: entry.img.thumbUrl || entry.img.displayUrl || entry.img.url,
        }))}
        initialIndex={activeValidIndex}
        open={galleryOpen}
        onOpenChange={setGalleryOpen}
        productTitle={product.name}
        productId={product.id}
      />

      <ShopFooter />

    </div>
  );
}
