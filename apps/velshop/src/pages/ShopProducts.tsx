import {cartAddMessage} from "@/lib/cart-add-result";
import {useWishlist} from "@/lib/primary-wishlist";
import { publicOnly } from "@velnox/shared/lib/public-catalog";
import { ProductCard } from "@/components/shop/ProductCard";
import { ShopHeader } from "@/components/shop/ShopHeader";
import { ShopFooter } from "@/components/shop/ShopFooter";
import { CategoryStrip } from "@/components/shop/CategoryStrip";
import { Button } from "@velnox/shared/components/ui/button";
import { Checkbox } from "@velnox/shared/components/ui/checkbox";
import { Input } from "@velnox/shared/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@velnox/shared/components/ui/select";
import {
  Sheet,
  SheetClose,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@velnox/shared/components/ui/sheet";
import { api } from "@velnox/shared/lib/api-routes";
import { useCart } from "@/lib/cart";
import { useLanguage } from "@/lib/i18n";
import { useTracking } from "@velnox/shared/lib/track";
import {
  PRODUCT_CATEGORY_META,
  formatBaht,
  type StoreProduct,
  type StoreProductCategory,
} from "@velnox/shared/lib/commerce";
import { setSeo } from "@/lib/seo";
import { useAction } from "@velnox/shared/lib/api-routes";
import {
  ChevronLeft,
  ChevronRight,
  Filter,
  RotateCcw,
  Search,
  SlidersHorizontal,
  Star,
  Store,
  Tag,
  X,
} from "lucide-react";
import { useAuth } from "@velnox/shared/hooks/use-auth";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router";
import { toast } from "@velnox/shared/lib/flash-toast";
import { ProductGridSkeleton } from "@velnox/shared/components/ui/loading-skeleton";
import { EmptyState } from "@velnox/shared/components/ui/empty-state";

const PAGE_SIZE = 24;

const SORT_OPTIONS: Array<{ value: string; label: string }> = [
  { value: "newest", label: "products.sortNewest" },
  { value: "popular", label: "products.sortPopular" },
  { value: "rating", label: "products.sortRating" },
  { value: "price_asc", label: "products.sortPriceAsc" },
  { value: "price_desc", label: "products.sortPriceDesc" },
  { value: "discount", label: "products.sortDiscount" },
];

/**
 * Standard marketplace price bands. Typing two numbers into two boxes is the
 * slowest way to filter by price; every marketplace ships the bands instead.
 */
const PRICE_BANDS: Array<{ id: string; min: string; max: string }> = [
  { id: "u200", min: "", max: "200" },
  { id: "200-500", min: "200", max: "500" },
  { id: "500-1000", min: "500", max: "1000" },
  { id: "1000-3000", min: "1000", max: "3000" },
  { id: "o3000", min: "3000", max: "" },
];

/** Rating bands, in the order customers actually use them. */
const RATING_BANDS = ["4", "3"];

interface ShopRow {
  id: string;
  name: string;
  productCount: number;
}

interface CatalogResult {
  items: StoreProduct[];
  total: number;
}

/** Normalize catalog response: backend may return array or {items, total}. */
function normalizeCatalog(raw: unknown): CatalogResult {
  if (Array.isArray(raw)) return { items: raw as StoreProduct[], total: raw.length };
  if (raw && typeof raw === "object" && "items" in raw && Array.isArray(raw.items) && "total" in raw && Number.isSafeInteger(raw.total) && (raw.total as number)>=0) return raw as CatalogResult;
  throw Error("Invalid catalogue response");
}

export default function ShopProducts() {
  const [params, setParams] = useSearchParams();
  const catalog = useAction(api.commerce.catalogProductsAction);
  const publicShops = useAction(api.customer.publicShops);
  const categoryTree = useAction(api.customer.categoryTreeAction);
  const { add } = useCart();
  const { t, lang } = useLanguage();
  const { track } = useTracking();
  const navigate = useNavigate();

  const q = params.get("q") ?? "";
  const category = params.get("category") ?? "all";
  const shopId = params.get("shop") ?? "";
  const minPrice = params.get("min") ?? "";
  const maxPrice = params.get("max") ?? "";
  const inStock = params.get("inStock") === "1";
  const minRating = params.get("rating") ?? "";
  const onSale = params.get("sale") === "1";
  const sortBy = params.get("sort") ?? "newest";
  const rawPage = Number(params.get("page") ?? "1");
  const page = !publicOnly && Number.isSafeInteger(rawPage) && rawPage > 0 ? Math.min(rawPage,100000) : 1;

  const [data, setData] = useState<CatalogResult | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [shops, setShops] = useState<ShopRow[]>([]);
  const [queryInput, setQueryInput] = useState(q);
  useEffect(()=>setQueryInput(q),[q]);
  const [catNameMap,setCatNameMap]=useState<Map<string,string>>(new Map());
  const { isAuthenticated } = useAuth();
  const wishlist=useWishlist();
  const wishlistIds=wishlist.ids, wishTogglingId=wishlist.busyId;

  const handleWishlist = async (product: StoreProduct) => {
    if (!isAuthenticated) {
      navigate("/auth?returnTo=" + encodeURIComponent("/products"));
      return;
    }
    if(!wishlist.rows){void wishlist.retry();toast.error(t("productDetail.wishlistFailed"));return;}
    if(wishlist.busyId||!wishlist.writable)return;
    try {
      const saved=await wishlist.change(product.id,!wishlistIds.has(product.id));
      toast.success(saved ? t("productDetail.wishlistAdded") : t("productDetail.wishlistRemoved"));
    } catch {toast.error(t("productDetail.wishlistFailed"));}
  };

  // live search box → URL param (debounced)
  useEffect(() => {
    const timer = setTimeout(() => {
      if (queryInput.trim() === q) return;
      setParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          if (queryInput.trim()) next.set("q", queryInput.trim());
          else next.delete("q");
          next.delete("page");
          return next;
        },
        { replace: true },
      );
    }, 350);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [queryInput]);

  const [revision,setRevision]=useState(0);
  const load = ()=>setRevision(v=>v+1);
  // Single request owns both product tiles and total. Every filter/refresh
  // starts a new generation and late responses cannot overwrite fresh results.
  useEffect(() => {
    let alive = true;
    setLoading(true);
    setError(null);
    setData(null);
    (async () => {
      try {
        const raw=await catalog({
          q: q || undefined,
          category: category !== "all" ? category : undefined,
          shopId: shopId || undefined,
          minPrice: minPrice || undefined,
          maxPrice: maxPrice || undefined,
          inStock: inStock || undefined,
          minRating: minRating || undefined,
          onSale: onSale || undefined,
          sortBy,
          limit: PAGE_SIZE,
          offset: (page - 1) * PAGE_SIZE,
        });
        if(alive)setData(normalizeCatalog(raw));
      } catch {
        if(alive)setError(t("products.loadError"));
      } finally {if(alive)setLoading(false);}
    })();
    return()=>{alive=false;};
  },[catalog,q,category,shopId,minPrice,maxPrice,inStock,minRating,onSale,sortBy,page,t,revision]);

  useEffect(() => {
    const categoryLabel =
      category !== "all" ? (catNameMap.get(category) ?? PRODUCT_CATEGORY_META[category as StoreProductCategory]?.label ?? category) : null;
    setSeo({
      title: categoryLabel
        ? t("products.seoCatTitle", { cat: categoryLabel })
        : q
          ? t("products.seoSearchTitle", { q })
          : t("products.seoTitle"),
      description: t("products.seoDesc"),
    });
  }, [q, category, t, catNameMap]);

  // CPNS: completed searches + category views are interest signals.
  const lastSearchTracked = useRef("");
  useEffect(() => {
    const term = q.trim();
    if (term && term !== lastSearchTracked.current) {
      lastSearchTracked.current = term;
      track("SEARCH", { value: term.slice(0, 60) });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q]);

  const lastCategoryTracked = useRef<string | null>(null);
  useEffect(() => {
    if (category === "all" || category === lastCategoryTracked.current) return;
    lastCategoryTracked.current = category;
    track("CATEGORY_VIEW", {
      entityId: category,
      value: category,
      context: { label: catNameMap.get(category) ?? PRODUCT_CATEGORY_META[category as StoreProductCategory]?.label },
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [category]);

  useEffect(() => {
    if (shops.length > 0) return;
    publicShops()
      .then((rows) => {
        const list = Array.isArray(rows) ? rows as ShopRow[] : [];
        setShops(list);
      })
      .catch(() => setShops([]));
  }, [publicShops, shops.length]);

  const updateParam = useCallback(
    (key: string, value: string | null) => {
      setParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          if (value === null || value === "" || value === "all") next.delete(key);
          else next.set(key, value);
          next.delete("page");
          return next;
        },
        { replace: true },
      );
    },
    [setParams],
  );

  const updatePrice=useCallback((min:string,max:string)=>{
    setParams(prev=>{const next=new URLSearchParams(prev);if(min)next.set("min",min);else next.delete("min");if(max)next.set("max",max);else next.delete("max");next.delete("page");return next;},{replace:true});
  },[setParams]);
  const goToPage=(nextPage:number)=>{
    setParams(prev=>{const next=new URLSearchParams(prev);if(nextPage<=1)next.delete("page");else next.set("page",String(nextPage));return next;});
    window.scrollTo({top:0,behavior:"instant"});
  };
  const resetFilters = () => {
    setQueryInput("");
    setParams(new URLSearchParams(), { replace: true });
  };

  const hasFilters =
    q !== "" || category !== "all" || shopId !== "" || minPrice !== "" || maxPrice !== "" || inStock || minRating !== "" || onSale;

  const activeFilterCount =
    (category !== "all" ? 1 : 0) +
    (shopId !== "" ? 1 : 0) +
    (minPrice !== "" ? 1 : 0) +
    (maxPrice !== "" ? 1 : 0) +
    (inStock ? 1 : 0) +
    (minRating !== "" ? 1 : 0) +
    (onSale ? 1 : 0);

  const totalPages = publicOnly ? 1 : Math.max(1, Math.ceil((data?.total ?? 0) / PAGE_SIZE));
  const pageNumbers = useMemo(() => {
    const pages: number[] = [];
    for (let i = Math.max(1, page - 2); i <= Math.min(totalPages, page + 2); i++) pages.push(i);
    return pages;
  }, [page, totalPages]);

  // Localized category name map (slug → display_name)
  useEffect(() => {
    let alive = true;
    categoryTree({ lang: lang }).then((tree: any[]) => {
      if (!alive || !Array.isArray(tree)) return;
      const m = new Map<string, string>();
      const walk = (nodes: any[]) => {
        for (const n of nodes) {
          if (n.slug) m.set(n.slug, n.display_name ?? n.name);
          if (n.children?.length) walk(n.children);
        }
      };
      walk(tree);
      setCatNameMap(m);
    }).catch(() => {});
    return () => { alive = false; };
  }, [categoryTree, lang]);

  const categoryOptions = useMemo(
    () =>
      [
        { id: "all" as const, label: t("common.all") },
        ...(catNameMap.size ? [...catNameMap].map(([id,label])=>({id:id as StoreProductCategory,label}))
          : Object.entries(PRODUCT_CATEGORY_META).map(([id, meta]) => ({
          id: id as StoreProductCategory,
          label: catNameMap.get(id) ?? meta.label,
        }))),
      ],
    [t, catNameMap],
  );

  const sortOptions = useMemo(
    () => SORT_OPTIONS.filter(option => !publicOnly || ["newest","price_asc","price_desc"].includes(option.value)).map((o) => ({ value: o.value, label: t(o.label) })),
    [t],
  );

  /**
   * Everything the customer has narrowed by, as removable chips. Without this
   * a filtered list looks like a broken list: the reason it is short is buried
   * in a sidebar that is a closed sheet on mobile.
   */
  const activeChips = useMemo(() => {
    const chips: Array<{ key: string; label: string; clear: () => void }> = [];
    if (q) {
      chips.push({
        key: "q",
        label: `“${q}”`,
        clear: () => {
          setQueryInput("");
          updateParam("q", null);
        },
      });
    }
    if (category !== "all") {
      chips.push({
        key: "category",
        label: categoryOptions.find((c) => c.id === category)?.label ?? category,
        clear: () => updateParam("category", null),
      });
    }
    if (shopId) {
      chips.push({
        key: "shop",
        label: shops.find((shop) => shop.id === shopId)?.name ?? t("products.shop"),
        clear: () => updateParam("shop", null),
      });
    }
    if (minPrice || maxPrice) {
      const lo = minPrice ? formatBaht(Number(minPrice)) : "";
      const hi = maxPrice ? formatBaht(Number(maxPrice)) : "";
      chips.push({
        key: "price",
        label: lo && hi ? `${lo} – ${hi}` : lo ? t("products.priceOver", { amount: lo }) : t("products.priceUnder", { amount: hi }),
        clear: () => {
          updatePrice("","");
        },
      });
    }
    if (minRating) {
      chips.push({
        key: "rating",
        label: `★ ${minRating}+`,
        clear: () => updateParam("rating", null),
      });
    }
    if (onSale) {
      chips.push({ key: "sale", label: t("products.onSaleOnly"), clear: () => updateParam("sale", null) });
    }
    if (inStock) {
      chips.push({ key: "stock", label: t("products.inStockOnly"), clear: () => updateParam("inStock", null) });
    }
    return chips;
  }, [
    q,
    category,
    shopId,
    minPrice,
    maxPrice,
    minRating,
    onSale,
    inStock,
    categoryOptions,
    shops,
    updateParam,
    updatePrice,
    t,
  ]);

  const FiltersPanel = (
    <div className="space-y-6">
      {/* Category */}
      <div>
        <p className="text-xs font-semibold uppercase tracking-wide text-slate-400">{t("products.category")}</p>
        <div className="mt-3 flex flex-wrap gap-1.5 lg:max-h-[340px] lg:flex-col lg:items-stretch lg:gap-1 lg:overflow-y-auto lg:overflow-x-hidden lg:pr-1">
          {categoryOptions.map((c) => (
            <button
              key={c.id}
              type="button"
              onClick={() => updateParam("category", c.id === "all" ? null : c.id)}
              className={`rounded-full px-3 py-2 text-xs font-medium transition-colors lg:w-full lg:rounded-md lg:text-left ${
                category === c.id
                  ? "border border-brand bg-brand text-white"
                  : "border border-transparent bg-slate-50 text-slate-600 hover:bg-slate-100 hover:text-slate-900"
              }`}
            >
              {c.label}
            </button>
          ))}
        </div>
      </div>

      {!publicOnly && <>
      {/* Shop */}
      <div>
        <p className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-slate-400">
          <Store className="size-3.5" />
          {t("products.shop")}
        </p>
        <Select value={shopId || "all"} onValueChange={(val) => updateParam("shop", val === "all" ? null : val)}>
          <SelectTrigger className="mt-3 h-10 w-full rounded-md border-slate-200 text-sm">
            <SelectValue placeholder={t("products.allShops")} />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">{t("products.allShops")}</SelectItem>
            {shops.map((s) => (
              <SelectItem key={s.id} value={s.id}>
                {s.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      </>}
      {/* Price */}
      <div>
        <p className="text-xs font-semibold uppercase tracking-wide text-slate-400">{t("products.priceRange")}</p>
        <div className="mt-3 flex flex-wrap gap-1.5">
          {PRICE_BANDS.map((band) => {
            const active = minPrice === band.min && maxPrice === band.max;
            const label =
              band.min === ""
                ? t("products.priceUnder", { amount: formatBaht(Number(band.max)) })
                : band.max === ""
                  ? t("products.priceOver", { amount: formatBaht(Number(band.min)) })
                  : `${formatBaht(Number(band.min))} – ${formatBaht(Number(band.max))}`;
            return (
              <button
                key={band.id}
                type="button"
                aria-pressed={active}
                onClick={() => {
                  if (active) {
                    updatePrice("","");
                  } else {
                    updatePrice(band.min,band.max);
                  }
                }}
                className={`rounded-squircle-sm px-2.5 py-1.5 text-2xs font-medium transition-colors ${
                  active
                    ? "bg-brand text-white"
                    : "bg-slate-50 text-slate-600 hover:bg-slate-100 hover:text-slate-900"
                }`}
              >
                {label}
              </button>
            );
          })}
        </div>
        <div className="mt-2 flex items-center gap-2">
          <Input
            type="number"
            min={0}
            value={minPrice}
            onChange={(e) => updateParam("min", e.target.value || null)}
            placeholder={t("products.minPrice")}
            className="h-10 rounded-md border-slate-200 text-sm"
          />
          <span className="text-slate-300">–</span>
          <Input
            type="number"
            min={0}
            value={maxPrice}
            onChange={(e) => updateParam("max", e.target.value || null)}
            placeholder={t("products.maxPrice")}
            className="h-10 rounded-md border-slate-200 text-sm"
          />
        </div>
      </div>

      {!publicOnly && <>
      {/* Rating */}
      <div>
        <p className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-slate-400">
          <Star className="size-3.5" />
          {t("products.ratingFilter")}
        </p>
        <div className="mt-3 flex flex-wrap gap-1.5">
          {RATING_BANDS.map((band) => {
            const active = minRating === band;
            return (
              <button
                key={band}
                type="button"
                aria-pressed={active}
                onClick={() => updateParam("rating", active ? null : band)}
                className={`inline-flex items-center gap-1 rounded-squircle-sm px-2.5 py-1.5 text-2xs font-medium transition-colors ${
                  active
                    ? "bg-brand text-white"
                    : "bg-slate-50 text-slate-600 hover:bg-slate-100 hover:text-slate-900"
                }`}
              >
                <Star className={`size-3 ${active ? "fill-current" : ""}`} />
                {t("products.ratingUp", { n: band })}
              </button>
            );
          })}
        </div>
      </div>

      {/* Availability + discount */}
      <div className="space-y-3">
        <label className="flex cursor-pointer items-center gap-2.5 text-sm text-slate-600">
          <Checkbox
            checked={inStock}
            onCheckedChange={(v) => updateParam("inStock", v ? "1" : null)}
            className="border-slate-300 data-[state=checked]:bg-brand data-[state=checked]:border-brand"
          />
          {t("products.inStockOnly")}
        </label>
        <label className="flex cursor-pointer items-center gap-2.5 text-sm text-slate-600">
          <Checkbox
            checked={onSale}
            onCheckedChange={(v) => updateParam("sale", v ? "1" : null)}
            className="border-slate-300 data-[state=checked]:bg-brand data-[state=checked]:border-brand"
          />
          <span className="inline-flex items-center gap-1.5">
            <Tag className="size-3.5 text-rose-500" />
            {t("products.onSaleOnly")}
          </span>
        </label>
      </div>

      </>}
      {hasFilters && (
        <Button
          variant="outline"
          className="w-full gap-1.5 border-slate-200 text-slate-500"
          onClick={resetFilters}
        >
          <RotateCcw className="size-3.5" />
          {t("products.clearFilters")}
        </Button>
      )}
    </div>
  );

  return (
    <div className="flex min-h-screen flex-col bg-background pb-28 text-slate-900 md:pb-12">
      <ShopHeader />

      {/* Page header */}
      <section className="border-b border-slate-100 bg-white">
        <div className="mx-auto w-full max-w-6xl px-4 py-6 sm:px-6 sm:py-8">
          <p className="flex items-center gap-1.5 text-sm font-medium text-slate-400">
            <Search className="size-4 text-brand" />
            {t("products.eyebrow")}
          </p>
          <h1 className="mt-1 text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">
            {t("products.title")}
          </h1>

          <div className="relative mt-5 w-full sm:max-w-xl">
            <Search className="absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-slate-400" />
            <Input
              value={queryInput}
              onChange={(e) => setQueryInput(e.target.value)}
              aria-label={t("header.ariaSearch")} placeholder={t("products.searchPlaceholder")}
              className="h-11 rounded-lg border-slate-200 bg-white pl-10 pr-9"
            />
            {queryInput && (
              <button
                type="button"
                onClick={() => setQueryInput("")}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
                aria-label={t("products.clearSearch")}
              >
                <X className="size-4" />
              </button>
            )}
          </div>
        </div>
      </section>

      {/* Category Strip — sticky under header, horizontal scrollable pills */}
      <CategoryStrip
        categories={categoryOptions
          .filter((c) => c.id !== "all")
          .map((c) => ({ ...c, count: undefined }))}
        activeCategory={category as StoreProductCategory | "all"}
        onCategoryChange={(id) => {
          if (id === "all") {
            updateParam("category", null);
          } else {
            updateParam("category", id);
          }
        }}
        allLabel={t("categories.allCategories")}
      />

      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-6 sm:px-6 sm:py-8">
        <div className="grid gap-8 lg:grid-cols-[240px_1fr]">
          {/* Sidebar (desktop) */}
          <aside className="hidden lg:block">
            <div className="sticky top-32 rounded-2xl border border-slate-200 bg-white p-5">{FiltersPanel}</div>
          </aside>

          {/* Results */}
          <div>
            {/* Toolbar */}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="text-sm text-slate-500">
                {loading ? (
                  t("common.loading")
                ) : error ? t("products.loadError") : (
                  <>
                    {t("products.found", { count: data?.total ?? 0 })}
                    {q && (
                      <>
                        {" "}
                        {t("products.for", { q })}
                      </>
                    )}
                  </>
                )}
              </p>
              <div className="flex min-w-0 flex-wrap items-center gap-2">
                {/* Mobile filter (full-screen sheet, safe spacing + sticky apply/reset) */}
                <Sheet>
                  <SheetTrigger asChild>
                    <Button variant="outline" className="gap-1.5 border-slate-200 text-slate-600 lg:hidden">
                      <SlidersHorizontal className="size-4" />
                      {t("products.filters")}
                      {activeFilterCount > 0 && (
                        <span className="flex size-5 items-center justify-center rounded-full bg-brand text-2xs font-bold text-white">
                          {activeFilterCount}
                        </span>
                      )}
                    </Button>
                  </SheetTrigger>
                  <SheetContent side="left" className="flex w-[320px] flex-col bg-white p-0">
                    <SheetHeader className="border-b border-slate-100 px-5 py-4">
                      <SheetTitle className="flex items-center gap-2 text-slate-900">
                        <Filter className="size-4 text-brand" />
                        {t("products.filterTitle")}
                        {activeFilterCount > 0 && (
                          <span className="ml-1 flex size-5 items-center justify-center rounded-full bg-brand text-2xs font-bold text-white">
                            {activeFilterCount}
                          </span>
                        )}
                      </SheetTitle>
                    </SheetHeader>
                    <div className="flex-1 overflow-y-auto px-5 py-5">{FiltersPanel}</div>
                    <div className="flex gap-2 border-t border-slate-100 bg-white px-5 py-4">
                      <Button
                        variant="outline"
                        className="flex-1 gap-1.5 border-slate-200 text-slate-600"
                        onClick={resetFilters}
                      >
                        <RotateCcw className="size-3.5" />
                        {t("products.resetFilters")}
                      </Button>
                      <SheetClose asChild>
                        <Button className="flex-1 gap-1.5 bg-slate-900 text-white hover:bg-slate-800">
                          {t("products.applyFilters")}
                        </Button>
                      </SheetClose>
                    </div>
                  </SheetContent>
                </Sheet>

                <Select value={sortBy} onValueChange={(val) => updateParam("sort", val)}>
                  <SelectTrigger className="h-10 w-[180px] rounded-md border-slate-200 text-sm">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {sortOptions.map((s) => (
                      <SelectItem key={s.value} value={s.value}>
                        {s.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            {/* Active filters — removable, so a short list always explains itself */}
            {activeChips.length > 0 && (
              <div className="mt-4 flex flex-wrap items-center gap-1.5" aria-label={t("products.activeFilters")}>
                {activeChips.map((chip) => (
                  <button
                    key={chip.key}
                    type="button"
                    onClick={chip.clear}
                    className="inline-flex items-center gap-1 rounded-squircle-sm border border-slate-200 bg-white px-2.5 py-1.5 text-2xs font-medium text-slate-600 transition-colors hover:border-rose-200 hover:bg-rose-50 hover:text-rose-600"
                  >
                    {chip.label}
                    <X className="size-3" aria-hidden />
                    <span className="sr-only">{t("products.clearFilters")}</span>
                  </button>
                ))}
                <button
                  type="button"
                  onClick={resetFilters}
                  className="ml-1 text-2xs font-semibold text-brand-strong underline-offset-2 hover:underline"
                >
                  {t("products.clearAll")}
                </button>
              </div>
            )}

            {/* Catalogue response is authoritative for cards and pagination. */}
            <div className="mt-5" aria-busy={loading}>
              {loading?<ProductGridSkeleton count={8}/>:error?<EmptyState icon={Search} title={t("products.errorTitle")} description={error} action={{label:t("common.retry"),onClick:load,variant:"outline"}} size="lg"/>:
                !data?.items.length?<EmptyState icon={Search} title={t("products.noResultsTitle")} description={t("products.noResultsDesc")} action={{label:hasFilters?t("products.clearFilters"):t("common.retry"),onClick:hasFilters?resetFilters:load,variant:"outline"}} size="lg"/>:
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-4">
                  {data.items.map(product=><ProductCard key={product.id} product={product}
                    onOpen={p=>{track("PRODUCT_CLICK",{entityId:p.id,value:p.name,context:{category:p.category}});navigate(`/products/${p.id}`);}}
                    onAdd={async(p)=>{
                      if(window.location.origin==="https://velshop.pages.dev"){navigate(`/products/${p.id}`);return;}
                      const result=await add({id:p.id,name:p.name,unit:p.unit,price:p.price,stock:p.inventory?.available??p.inventory?.quantity??0},1);
                      if(!result.ok){toast.error(t(cartAddMessage(result)));return;}toast.success(t("cart.added"));
                    }} wishlisted={wishlistIds.has(product.id)} onWishlist={handleWishlist} wishToggling={wishTogglingId===product.id}
                    wishlistDisabled={wishlist.loading||!!wishlist.busyId||(isAuthenticated&&wishlist.rows!==null&&!wishlist.writable)}
                    wishlistUnknown={isAuthenticated&&!wishlist.rows}/>)}
                </div>}
              {!loading&&!error&&totalPages>1&&<nav aria-label={lang==="th"?"หน้าสินค้า":lang==="my"?"ကုန်ပစ္စည်းစာမျက်နှာများ":"Catalogue pages"} className="mt-6 flex flex-wrap items-center justify-center gap-1">
                <Button variant="outline" className="size-11" aria-label={lang==="th"?"หน้าก่อนหน้า":lang==="my"?"ယခင်":"Previous page"} disabled={page<=1} onClick={()=>goToPage(page-1)}><ChevronLeft className="size-4"/></Button>
                {pageNumbers.map(n=><Button key={n} variant={n===page?"default":"outline"} className="size-11" aria-current={n===page?"page":undefined} onClick={()=>goToPage(n)}>{n}</Button>)}
                <Button variant="outline" className="size-11" aria-label={lang==="th"?"หน้าถัดไป":lang==="my"?"နောက်တစ်ခု":"Next page"} disabled={page>=totalPages} onClick={()=>goToPage(page+1)}><ChevronRight className="size-4"/></Button>
              </nav>}
            </div>
          </div>
        </div>
      </main>

      {!publicOnly && <ShopFooter />}
    </div>
  );
}
