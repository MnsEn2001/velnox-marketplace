import { publicOnly } from "@velnox/shared/lib/public-catalog";
import { ShopHeader } from "@/components/shop/ShopHeader";
import { ShopFooter } from "@/components/shop/ShopFooter";
import { Button } from "@velnox/shared/components/ui/button";
import { Skeleton } from "@velnox/shared/components/ui/skeleton";
import { api } from "@velnox/shared/lib/api-routes";
import { useLanguage } from "@/lib/i18n";
import { setSeo } from "@/lib/seo";
import { useAction } from "@velnox/shared/lib/api-routes";
import { ArrowRight, Boxes, LayoutGrid, Package, Search, X } from "lucide-react";
import { CategoryIcon } from "@velnox/shared/components/ui/category-icon";
import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router";

interface CategoryNode {
  id: string;
  name: string;
  slug: string | null;
  description: string | null;
  display_name?: string;
  display_description?: string;
  icon?: string | null;
  image_url?: string | null;
  parentId: string | null;
  level: number;
  productCount: number;
  children: CategoryNode[];
}

export default function ShopCategories() {
  const categoryStats = useAction(api.customer.categoryStatsAction);
  const { t, lang } = useLanguage();
  const [tree, setTree] = useState<CategoryNode[] | null>(null);
  const [loading, setLoading] = useState(true);

  const [error, setError] = useState(false);
  const [query, setQuery] = useState("");
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    let active=true;
    setLoading(true);
    setError(false);
    void (async()=>{
      try {
        const rows=await categoryStats({lang});
        if (!Array.isArray(rows)) throw Error("Invalid categories");
        if(active)setTree(rows as CategoryNode[]);
      } catch {
        if(active){setTree(null);setError(true);}
      } finally {if(active)setLoading(false);}
    })();
    return ()=>{active=false;};
  },[categoryStats,lang,revision]);

  useEffect(() => {
    setSeo({
      title: t("categories.seoTitle"),
      description: t("categories.seoDesc"),
    });
  }, [t]);



  const countFor = (node: CategoryNode): number =>
    node.productCount + node.children.reduce((sum, c) => sum + countFor(c), 0);

  const term=query.trim().toLocaleLowerCase();
  const matches=(n:CategoryNode):boolean=>[n.display_name,n.name,n.slug].some(v=>v?.toLocaleLowerCase().includes(term))||n.children.some(matches);
  const visible=(tree??[]).filter(matches);
  return (
    <div className="flex min-h-screen flex-col bg-background pb-24 text-slate-900 md:pb-0">
      <ShopHeader />

      <section className="border-b border-slate-100 bg-white">
        <div className="mx-auto w-full max-w-6xl px-4 py-6 sm:px-6 sm:py-5">
          <p className="flex items-center gap-1.5 text-sm font-medium text-slate-400">
            <LayoutGrid className="size-4 text-brand" />
            {t("categories.eyebrow")}
          </p>
          <h1 className="mt-2 text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">
            {t("categories.title")}
          </h1>
          <p className="mt-2 max-w-lg text-sm leading-6 text-slate-500">{t("categories.desc")}</p>
          <div className="relative mt-4 max-w-xl">
            <Search className="absolute left-3 top-3.5 size-4 text-slate-500" aria-hidden/>
            <input type="search" aria-label={t("categories.searchPlaceholder")} placeholder={t("categories.searchPlaceholder")}
              value={query} onChange={e=>setQuery(e.target.value)} className="min-h-11 w-full rounded-lg border border-slate-200 pl-9 pr-12 text-sm focus:outline-brand"/>
            {query&&<button type="button" className="absolute right-0 top-0 flex size-11 items-center justify-center text-slate-500" aria-label={t("products.clearSearch")} onClick={()=>setQuery("")}><X className="size-4"/></button>}
          </div>
        </div>
      </section>

      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-6 sm:px-6 sm:py-5">
        {loading ? (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {Array.from({ length: 6 }).map((_, i) => (
              <Skeleton key={i} className="h-44 rounded-2xl" />
            ))}
          </div>
        ) : error ? (
          <div role="alert" className="rounded-xl border bg-white p-6 text-center">
            <p>{t("products.loadError")}</p><Button variant="outline" className="mt-3 min-h-11" onClick={()=>setRevision(v=>v+1)}>{t("common.retry")}</Button>
          </div>
        ) : visible.length === 0 ? (
          <div className="flex flex-col items-center rounded-2xl border border-dashed border-slate-300 bg-white px-6 py-16 text-center">
            <Boxes className="size-8 text-slate-300" />
            <h2 className="mt-4 text-lg font-semibold text-slate-900">{term?t("products.noResultsTitle"):t("categories.empty")}</h2>
            <p className="mt-1.5 text-sm text-slate-500">{term?t("products.noResultsDesc"):t("categories.emptyDesc")}</p>
            {term&&<Button variant="outline" className="mt-3 min-h-11" onClick={()=>setQuery("")}>{t("products.clearSearch")}</Button>}
          </div>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {visible.map((root) => {
              const total = countFor(root);
              const to = `/products?category=${encodeURIComponent(root.slug ?? root.id)}`;
              return (
                <div
                  key={root.id}
                  className="flex flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white transition-[transform,border-color,box-shadow,background-color] duration-200 hover:-translate-y-0.5 hover:shadow-float"
                >
                  <Link to={to} className="block">
                    <div className="flex min-h-20 items-center gap-3 border-b bg-accent px-4 py-4">
                      {root.icon || root.image_url ? (
                        <CategoryIcon icon={root.icon} imageUrl={root.image_url} className="size-12 rounded-lg" />
                      ) : (
                        <span className="flex size-12 items-center justify-center rounded-lg bg-white">
                          <Package className="size-6 text-brand-strong" />
                        </span>
                      )}
                      <div className="min-w-0">
                        <h2 className="break-words text-base font-bold tracking-tight text-slate-900">{root.display_name ?? root.name}</h2>
                        <p className="text-sm text-slate-600">
                          {t("categories.count", { count: total })}
                          {(root.display_description ?? root.description) ? ` · ${root.display_description ?? root.description}` : ""}
                        </p>
                      </div>
                    </div>
                  </Link>

                  {root.children.length > 0 && (
                    <div className="flex flex-wrap gap-1.5 px-4 pt-3">
                      {root.children.map((child) => (
                        <Link
                          key={child.id}
                          to={`/products?category=${encodeURIComponent(child.slug ?? child.id)}`}
                          className="inline-flex min-h-11 items-center rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm font-medium text-slate-600 transition-colors hover:border-brand/40 hover:bg-accent hover:text-emerald-700"
                        >
                          {child.display_name ?? child.name} · {countFor(child)}
                        </Link>
                      ))}
                    </div>
                  )}

                  <div className="mt-auto p-3">
                    <Button
                      variant="ghost"
                      className="min-h-11 w-full gap-1 text-sm text-slate-500 hover:bg-accent hover:text-emerald-700"
                      asChild
                    >
                      <Link to={to}>
                        {t("categories.viewProducts")}
                        <ArrowRight className="size-3.5" />
                      </Link>
                    </Button>
                  </div>
                </div>
              );
            })}
          {/* VelShop Verified card — REMOVED (design decision 2026-11-11):
              the storefront no longer shows the V anywhere. Seller identity
              verification still lives in VelCenter's review queue; it is simply
              not a shopping filter or badge on VelShop. */}
          </div>
        )}
      </main>

      {!publicOnly && <ShopFooter />}
    </div>
  );
}
