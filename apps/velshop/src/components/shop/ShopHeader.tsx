import { publicOnly } from "@velnox/shared/lib/public-catalog";
import { CartDrawer } from "@/components/shop/CartDrawer";
import { LanguageSwitcher } from "@/components/shop/LanguageSwitcher";
import { NotificationBell } from "@/components/shop/NotificationBell";
import { Logo } from "@velnox/shared/components/Logo";
import { Button } from "@velnox/shared/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle, SheetTrigger, SheetClose } from "@velnox/shared/components/ui/sheet";
import { useAuth } from "@velnox/shared/hooks/use-auth";
import { useChatUnread } from "@velnox/shared/hooks/use-chat-unread";
import { useCart } from "@/lib/cart";
import { useLanguage } from "@/lib/i18n";
import { Bell, ChevronRight, Heart, Home, LayoutGrid, LifeBuoy, MapPin, Menu, MessageCircle, ReceiptText, Search, Settings2, ShoppingCart, Store, User, type LucideIcon } from "lucide-react";
import { useEffect, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router";

export function ShopHeader() {
  const { isAuthenticated, isLoading, user } = useAuth();
  const { count } = useCart();
  const { t, lang } = useLanguage();
  const location = useLocation();
  const navigate = useNavigate();
  const [cartOpen, setCartOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const { count: chatUnread } = useChatUnread("customer");
  const tr = (th: string, en: string, my: string) => lang === "th" ? th : lang === "my" ? my : en;
  const loginTo = "/auth?returnTo=" + encodeURIComponent(location.pathname + location.search + location.hash);
  const onProducts = location.pathname === "/products";
  const urlQ = onProducts ? (new URLSearchParams(location.search).get("q") ?? "") : "";
  const [query, setQuery] = useState(urlQ);
  useEffect(() => setQuery(urlQ), [urlQ]);
  useEffect(() => setMenuOpen(false), [location.pathname, location.search]);
  const active = (to: string) => to === "/" ? location.pathname === "/" : location.pathname === to || location.pathname.startsWith(to + "/");
  type Entry = { to: string; label: string; icon: LucideIcon; badge?: number | null; };
  const browsing: Entry[] = [
    { to: "/", label: t("nav.home"), icon: Home },
    { to: "/products", label: t("nav.market"), icon: Store },
    { to: "/categories", label: t("nav.categories"), icon: LayoutGrid },
  ];
  const shopping: Entry[] = publicOnly ? [] : [
    { to: "/orders", label: t("nav.orders"), icon: ReceiptText },
    { to: "/wishlist", label: t("profile.wishlist"), icon: Heart },
    { to: "/cart", label: t("nav.cart"), icon: ShoppingCart, badge: count },
    { to: "/chat", label: t("profile.chat"), icon: MessageCircle, badge: chatUnread },
    { to: "/notifications", label: t("profile.notifications"), icon: Bell },
  ];
  const account: Entry[] = [
    ...(!publicOnly ? [
      { to: "/profile", label: t("nav.profile"), icon: User },
      { to: "/addresses", label: t("profile.addresses"), icon: MapPin },
      { to: "/help", label: t("profile.help"), icon: LifeBuoy },
    ] : []),
    { to: "/settings", label: tr("ตั้งค่า", "Settings", "ဆက်တင်များ"), icon: Settings2 },
  ];

  const badge = (num?: number | null) => num != null && num > 0 ? (
    <span className="ml-1 rounded-squircle-xs bg-brand px-1.5 py-0.5 text-2xs font-bold leading-none text-white">{num > 99 ? "99+" : num}</span>
  ) : null;

  const navItem = ({ to, label, icon: Icon, badge: n }: Entry) => (
    <Link key={to} to={to} aria-current={active(to) ? "page" : undefined}
      className={`flex min-h-11 shrink-0 items-center gap-2 whitespace-nowrap border-b-2 px-3 text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-brand ${active(to) ? "border-brand text-brand" : "border-transparent text-slate-600 hover:border-slate-200 hover:text-brand"}`}>
      <Icon className="size-4 shrink-0" aria-hidden />{label}{badge(n)}
    </Link>
  );

  const handleSearch = (e: React.FormEvent) => {
    e.preventDefault();
    if (!query.trim()) return;
    navigate("/products?q=" + encodeURIComponent(query.trim()));
  };
  const search = (className: string) => (
    <form role="search" onSubmit={handleSearch} className={className}>
      <div className="relative flex min-w-0 flex-1 items-center">
        <input type="search" value={query} onChange={(e) => setQuery(e.target.value)}
          placeholder={t("header.searchPlaceholder")} aria-label={t("header.ariaSearch")} enterKeyHint="search"
          className="h-11 w-full min-w-0 appearance-none rounded-squircle bg-white pl-4 pr-12 text-sm text-slate-900 outline-none placeholder:text-slate-400 focus-visible:ring-2 focus-visible:ring-white/70 [&::-webkit-search-cancel-button]:hidden" />
        <button type="submit" aria-label={t("header.ariaSearch")} className="absolute right-0 flex size-11 cursor-pointer items-center justify-center rounded-squircle text-slate-500 transition-colors hover:text-brand"><Search className="size-5" /></button>
      </div>
    </form>
  );
  const cart = !publicOnly && <button type="button" onClick={() => setCartOpen(true)} aria-label={t("header.ariaCart") ?? "Cart"}
    className="relative flex size-11 shrink-0 items-center justify-center rounded-squircle text-white transition-colors hover:bg-white/15">
    <ShoppingCart className="size-5" />
    {count > 0 && <span className="absolute right-1 top-1 flex h-4 min-w-4 items-center justify-center rounded-squircle-xs bg-white px-1 text-2xs font-bold leading-none text-brand">{count > 99 ? "99+" : count}</span>}
  </button>;
  const identity = publicOnly || isLoading ? null : isAuthenticated && user ? (
    <Link to="/profile" className="flex size-11 shrink-0 items-center justify-center rounded-squircle text-white hover:bg-white/15" aria-label={t("header.ariaProfile")}>
      <img src={user.avatarUrl ?? "/logo.svg"} alt="" className="size-9 rounded-full object-cover border border-white/20"
        onError={(e) => { if (!e.currentTarget.src.endsWith("/logo.svg")) e.currentTarget.src = "/logo.svg"; }} />
    </Link>
  ) : <Button variant="outline" className="h-11 border-0 bg-white text-brand hover:bg-white/90 hover:text-brand" asChild><Link to={loginTo}>{t("header.login")}</Link></Button>;

  return (
    <header className="sticky top-0 z-40">
      <div className="bg-brand">
        <div className="mx-auto flex min-h-14 w-full max-w-6xl items-center gap-1 px-3 sm:gap-3 sm:px-6 md:min-h-16">
          <Link to="/" aria-label={t("header.ariaHome", { name: "VelShop" })} className="shrink-0">
            <Logo tone="light" wordmarkClassName="max-w-[115px] overflow-hidden truncate" />
          </Link>
          {search("mx-3 hidden min-w-0 flex-1 md:flex")}
          <div className="ml-auto flex min-w-0 items-center gap-0.5 sm:gap-1.5">
            <div className="hidden lg:block"><LanguageSwitcher variant="desktop" tone="brand" /></div>
            {cart}
            {!publicOnly && <NotificationBell tone="brand" />}
            <div className={isAuthenticated?"hidden md:block":"shrink-0"}>{identity}</div>
            <Sheet open={menuOpen} onOpenChange={setMenuOpen}>
              <SheetTrigger asChild><button aria-label={tr("เมนูทั้งหมด", "All menus", "မီနူးအားလုံး")} className="flex size-11 shrink-0 items-center justify-center rounded-squircle text-white hover:bg-white/15 lg:hidden"><Menu className="size-5" /></button></SheetTrigger>
              <SheetContent side="right" className="z-[60] w-full max-w-sm gap-0 overflow-y-auto bg-white p-0">
                <SheetHeader className="border-b px-5 py-4 text-left">
                  <SheetTitle>{tr("เมนู VelShop", "VelShop menu", "VelShop မီနူး")}</SheetTitle>
                  <SheetDescription>{tr("สินค้า คำสั่งซื้อ และบัญชีของคุณ", "Products, orders and your account", "ကုန်ပစ္စည်း၊ အော်ဒါနှင့် သင့်အကောင့်")}</SheetDescription>
                </SheetHeader>
                {!publicOnly && !isLoading && !isAuthenticated && <SheetClose asChild>
                  <Link to={loginTo} className="mx-4 mt-4 flex min-h-11 items-center justify-center rounded-squircle bg-primary text-sm font-semibold text-primary-foreground">{t("header.login")}</Link>
                </SheetClose>}
                {[browsing,shopping,account].filter(group=>group.length).map((group,i)=><nav key={i} className="border-b px-3 py-2">
                  {group.map(({to,label,icon:Icon,badge:n})=><SheetClose asChild key={to}>
                    <Link to={to} aria-current={active(to)?"page":undefined} className={`flex min-h-11 items-center gap-3 rounded-squircle px-3 py-2.5 text-sm font-medium ${active(to)?"bg-accent text-brand":"text-slate-700 hover:bg-slate-50"}`}>
                      <Icon className="size-5 shrink-0" aria-hidden/><span className="min-w-0 flex-1">{label}</span>{badge(n)}<ChevronRight className="size-4 shrink-0 text-slate-400" aria-hidden/>
                    </Link>
                  </SheetClose>)}
                </nav>)}
                <div className="px-4 py-3"><LanguageSwitcher variant="desktop"/></div>
              </SheetContent>
            </Sheet>
          </div>
        </div>
        {location.pathname === "/" && search("mx-auto flex w-full px-3 pb-2 md:hidden")}
      </div>
      <div className="hidden border-b border-slate-200 bg-white shadow-sm md:block">
        <nav aria-label={tr("เมนู VelShop", "VelShop navigation", "VelShop မီနူး")} className="mx-auto flex max-w-6xl items-center gap-1 overflow-x-auto px-4 sm:px-6">
          {browsing.map(navItem)}
          {!publicOnly && <span className="mx-1 h-5 shrink-0 border-l border-slate-200"/>}
          {shopping.filter(item=>item.to!=="/cart"&&item.to!=="/notifications").map(navItem)}
          <span className="flex-1"/>
          {account.filter(item=>item.to==="/settings"||item.to==="/help").map(navItem)}
        </nav>
      </div>
      {!publicOnly && <CartDrawer open={cartOpen} onOpenChange={setCartOpen} />}
    </header>
  );
}
