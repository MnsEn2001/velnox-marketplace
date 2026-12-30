import { CoverImage } from "@velnox/shared/components/ui/cover-image";
import { ShopFooter } from "@/components/shop/ShopFooter";
import { ShopHeader } from "@/components/shop/ShopHeader";
import { useLanguage } from "@/lib/i18n";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@velnox/shared/components/ui/alert-dialog";
import { Button } from "@velnox/shared/components/ui/button";
import { Skeleton } from "@velnox/shared/components/ui/skeleton";
import { api } from "@velnox/shared/lib/api-routes";
import { useAuth } from "@velnox/shared/hooks/use-auth";
import { useChatUnread } from "@velnox/shared/hooks/use-chat-unread";
import { useAction } from "@velnox/shared/lib/api-routes";
import { AvatarImage } from "@velnox/shared/components/ui/avatar-image";
import {
  Bell,
  CalendarDays,
  ChevronRight,
  CircleCheck,
  CircleUserRound,
  FileText,
  Heart,
  LifeBuoy,
  LogOut,
  MapPin,
  MessageCircle,
  Package,
  RefreshCw,
  Settings2,
  Truck,
  ShieldCheck,
  Store,
  ShoppingBag,
  ShoppingCart,
  LockKeyhole,
  UserRound,
  Wallet,
  type LucideIcon,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { Link, useLocation } from "react-router";
import { toast } from "@velnox/shared/lib/flash-toast";

/**
 * Append a cache-busting ?v= param to force the browser to refetch.
 * Database stores the canonical URL without ?v=; this param is display-only.
 */
function bust(url: string | null | undefined): string | null {
  if (!url) return null;
  const clean = url.replace(/[?&]v=\d+/, "").replace(/\?$/, "");
  return `${clean}?v=${Date.now()}`;
}

/**
 * ShopProfile — customer account center.
 *
 * Identity header (cover · avatar · name/email · status · member since) and
 * a clean account menu grouped into Shopping / Communication / Account /
 * Session. No dashboard statistic cards — the only numbers shown are small
 * real unread badges (notifications) derived from the backend.
 *
 * Avatar/cover editing lives on the Account page (/profile/account).
 * Help points to the real Help Center (/help).
 */
interface ProfileRow {
  to: string;
  /** Absolute URL — rendered as <a target=_blank> instead of a router Link. */
  external?: boolean;
  labelKey: string;
  descKey: string;
  icon: LucideIcon;
}

const SHOPPING: ProfileRow[] = [
  { to: "/cart", labelKey: "nav.cart", descKey: "cart.title", icon: ShoppingCart },
  { to: "/orders", labelKey: "profile.orders", descKey: "profile.ordersDesc", icon: Package },
  { to: "/wishlist", labelKey: "profile.wishlist", descKey: "profile.wishlistDesc", icon: Heart },
  { to: "/addresses", labelKey: "profile.addresses", descKey: "profile.addressesDesc", icon: MapPin },
];

const COMMUNICATION: ProfileRow[] = [
  { to: "/chat", labelKey: "profile.chat", descKey: "profile.chatDesc", icon: MessageCircle },
  { to: "/notifications", labelKey: "profile.notifications", descKey: "profile.notificationsDesc", icon: Bell },
  { to: "/help", labelKey: "profile.help", descKey: "profile.helpDesc", icon: LifeBuoy },
];

const ACCOUNT: ProfileRow[] = [
  { to: "/settings", labelKey: "velcenter.nav.settings", descKey: "cookies.desc", icon: Settings2 },
  { to: "/profile/account", labelKey: "profile.account", descKey: "profile.accountDesc", icon: CircleUserRound },
  { to: "/cookies", labelKey: "profile.cookies", descKey: "profile.cookiesDesc", icon: ShieldCheck },
  { to: "/terms", labelKey: "profile.terms", descKey: "profile.termsDesc", icon: FileText },
  { to: "/privacy", labelKey: "profile.privacy", descKey: "profile.privacyDesc", icon: ShieldCheck },
];

interface NotificationRow {
  id: string;
  isRead: boolean;
}

export default function ShopProfile() {
  const {user}=useAuth();
  return <ShopProfileOwner key={user?.id??"guest"}/>;
}
function ShopProfileOwner() {
  const { t, lang } = useLanguage();
  const tr=(th:string,en:string,my:string)=>lang==="th"?th:lang==="my"?my:en;
  const { user, isLoading, isAuthenticated, signOut } = useAuth();
  const myProfile = useAction(api.customer.myProfile);
  const myNotifications = useAction(api.customer.myNotifications);
  const [profile, setProfile] = useState<{
    name: string | null;
    email: string | null;
    phone: string | null;
    avatarUrl: string | null;
    coverUrl: string | null;
    memberSince: number | null;
  } | null>(null);
  const [notifications, setNotifications] = useState<NotificationRow[] | null>(null);
  const [signOutOpen, setSignOutOpen] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const location = useLocation();

  // Re-fetch profile + unread notifications when navigating back to this
  // page (e.g. from Account after an avatar/cover upload).
  useEffect(() => {
    if (!isAuthenticated) return;
    let alive = true;
    Promise.allSettled([myProfile(user?.accountType==="marketplace"?{expectedOwner:user.id}:undefined), myNotifications(user?.accountType==="marketplace"?{expectedOwner:user.id}:undefined)])
      .then(([profileRes, notifRes]) => {
        if (!alive) return;
        if (profileRes.status === "fulfilled") {
          const data = profileRes.value as {
            name: string | null;
            email: string | null;
            phone: string | null;
            avatarUrl: string | null;
            coverUrl: string | null;
            memberSince: number;
          };
          setProfile({
            name: data.name,
            email: data.email,
            phone: data.phone,
            avatarUrl: data.avatarUrl ?? null,
            coverUrl: data.coverUrl ?? null,
            memberSince: data.memberSince ?? null,
          });
        } else {
          console.error("Load profile error:", profileRes.reason);
        }
        if (notifRes.status === "fulfilled") {
          const res = notifRes.value as { items?: NotificationRow[] };
          setNotifications(res.items ?? []);
        } else {
          console.error("Load notifications error:", notifRes.reason);
          setNotifications([]);
        }
      });
    return () => {
      alive = false;
    };
  }, [myProfile, myNotifications, isAuthenticated, location.pathname,user?.id,user?.accountType]);

  const handleSignOut = async () => {
    setSigningOut(true);
    try {
      await signOut();
      setProfile(null);
      setNotifications(null);
      toast.success(t("profile.signedOut"));
    } finally {
      setSigningOut(false);
      setSignOutOpen(false);
    }
  };

  const displayName = profile?.name ?? user?.name ?? user?.email ?? "";
  const displayEmail = profile?.email ?? user?.email ?? "";
  const memberSince = profile?.memberSince ?? null;

  // Use cache-busted URLs so the browser always fetches the latest image
  // when navigating to this page (e.g. after uploading a new avatar/cover
  // on the Account page). The database stores canonical URLs without ?v=.
  const avatarSrc = useMemo(
    () => bust(profile?.avatarUrl ?? user?.avatarUrl ?? user?.image ?? null),
    [profile?.avatarUrl, user?.avatarUrl, user?.image],
  );
  const coverSrc = useMemo(
    () => bust(profile?.coverUrl ?? user?.coverUrl ?? null),
    [profile?.coverUrl, user?.coverUrl],
  );

  const formatMemberSince = (ms: number) =>
    new Intl.DateTimeFormat(lang==="th"?"th-TH":lang==="my"?"my-MM":"en-US", { day: "numeric", month: "long", year: "numeric" }).format(
      new Date(ms),
    );

  // Real unread count only — the badge is omitted entirely when there is
  // nothing unread (no fake numbers on the profile page).
  const notificationsBadge = notifications?.filter((n) => !n.isRead).length ?? 0;
  // Chat unread is a DIFFERENT number from the bell: it counts unread chat
  // messages (server-derived, `null` until the server confirms a value), never
  // notification rows. Nothing renders while it is unknown.
  const { count: chatUnread } = useChatUnread("customer");

  const renderRow = (row: ProfileRow, showBadge = 0) => {
    const Icon = row.icon;
    const body = (
      <>
        <span className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-slate-500">
          <Icon className="size-[18px]" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-semibold text-slate-900">{t(row.labelKey)}</span>
          <span className="mt-0.5 block break-words text-xs text-slate-500">{t(row.descKey)}</span>
        </span>
        {showBadge > 0 && (
          <span className="flex size-5 shrink-0 items-center justify-center rounded-full bg-brand text-2xs font-bold text-white">
            {showBadge > 99 ? "99+" : showBadge}
          </span>
        )}
        <ChevronRight className="size-4 shrink-0 text-slate-300" />
      </>
    );
    const className = "flex items-center gap-3.5 px-5 py-4 transition-colors hover:bg-background";
    if (row.external) {
      return (
        <a key={row.to + row.labelKey} href={row.to} target="_blank" rel="noreferrer" className={className}>
          {body}
        </a>
      );
    }
    return (
      <Link key={row.to + row.labelKey} to={row.to} className={className}>
        {body}
      </Link>
    );
  };

  return (
    <div className="min-h-screen bg-background text-slate-900">
      <ShopHeader />

      <main className="mx-auto w-full max-w-6xl px-4 pb-28 pt-6 sm:px-6 md:pb-10">
        <div className="mb-5"><h1 className="text-2xl font-bold tracking-tight sm:text-3xl">{tr("บัญชีของฉัน","My account","ကျွန်ုပ်၏အကောင့်")}</h1><p className="mt-1 text-sm text-muted-foreground">{tr("ดูคำสั่งซื้อ จัดการบัญชี และติดต่อร้านค้า","Track orders, manage your account and contact shops","အော်ဒါများ၊ အကောင့်နှင့် ဆိုင်များကို စီမံပါ")}</p></div>
        {isLoading ? (
          <div className="space-y-4">
            <div className="overflow-hidden rounded-3xl border border-slate-200 bg-white">
              <Skeleton className="h-40 rounded-none sm:h-44" />
              <div className="px-5 pb-6">
                <div className="-mt-12">
                  <Skeleton className="size-24 rounded-full border-4 border-white bg-slate-200" />
                </div>
                <Skeleton className="mt-4 h-6 w-44" />
                <Skeleton className="mt-2 h-4 w-64" />
                <Skeleton className="mt-6 h-10 w-36 rounded-md" />
              </div>
            </div>
            <Skeleton className="h-24 rounded-3xl" />
            <Skeleton className="h-64 rounded-3xl" />
          </div>
        ) : isAuthenticated ? (
          <>
            {/* Identity header — cover · avatar · name/email/status */}
            <section className="overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-soft">
              <div className="relative h-36 bg-gradient-to-r from-brand-deep via-brand to-brand-light sm:h-44">
                <CoverImage
                  src={coverSrc}
                  alt={t("profile.coverAlt", { name: displayName || "VelShop" })}
                  className="absolute inset-0 size-full object-cover"
                />
              </div>

              <div className="px-5 pb-5 sm:px-6">
                <div className="flex flex-wrap items-end justify-between gap-3">
                  <div className="relative -mt-12 flex w-fit">
                    <span
                      className={`flex size-24 shrink-0 items-center justify-center overflow-hidden rounded-full border-4 border-white shadow-sm ${
                        avatarSrc
                          ? "bg-transparent"
                          : "bg-accent text-3xl font-bold text-brand"
                      }`}
                    >
                      {avatarSrc ? (
                        <AvatarImage
                          src={avatarSrc}
                          alt={t("profile.avatarAlt", { name: displayName || "VelShop" })}
                          className="size-full object-cover"
                          fallback={<>{(displayName || "?").slice(0, 1).toUpperCase()}</>}
                        />
                      ) : (
                        <>{(displayName || "?").slice(0, 1).toUpperCase()}</>
                      )}
                    </span>
                  </div>
                  <Button
                    variant="outline"
                    size="sm"
                    className="mb-1 gap-1.5 border-slate-200 text-slate-600 hover:bg-slate-50 hover:text-slate-900"
                    asChild
                  >
                    <Link to="/profile/account">
                      <Settings2 className="size-3.5" />
                      {t("profile.editProfile")}
                    </Link>
                  </Button>
                </div>

                <div className="mt-3">
                  <p className="truncate text-lg font-bold tracking-tight text-slate-900">
                    {displayName || t("profile.member")}
                  </p>
                  {displayEmail && <p className="truncate text-sm text-slate-500">{displayEmail}</p>}
                  <div className="mt-2 flex flex-wrap items-center gap-2">
                    <span className="inline-flex items-center gap-1 rounded-full bg-accent px-2.5 py-1 text-2xs font-medium text-emerald-700">
                      <ShieldCheck className="size-3" />
                      {t("profile.statusActive")}
                    </span>
                    {memberSince && (
                      <span className="inline-flex items-center gap-1 text-2xs text-slate-400">
                        <CalendarDays className="size-3" />
                        {t("profile.memberSince", { date: formatMemberSince(memberSince) })}
                      </span>
                    )}
                  </div>
                </div>
              </div>
            </section>

            {user?.accountType==="marketplace"&&<section className="mt-4 grid gap-2 rounded-2xl border bg-white p-4 sm:grid-cols-2" aria-label={tr("จัดการการเข้าสู่ระบบและร้านค้า","Manage sign-in and shops","ဝင်ရောက်မှုနှင့် ဆိုင်များ စီမံပါ")}>
              <Link to="/profile/account#login-methods" className="flex min-h-11 items-center gap-2 rounded-lg px-2 text-sm font-medium text-brand-strong hover:bg-slate-50"><LockKeyhole className="size-4 shrink-0" aria-hidden/><span className="min-w-0 flex-1 break-words">{tr("ช่องทางเข้าสู่ระบบ","Sign-in methods","ဝင်ရောက်မှုနည်းလမ်းများ")}</span><ChevronRight className="size-4 shrink-0" aria-hidden/></Link>
              <Link to="/auth" className="flex min-h-11 items-center gap-2 rounded-lg px-2 text-sm font-medium text-brand-strong hover:bg-slate-50"><Store className="size-4 shrink-0" aria-hidden/><span className="min-w-0 flex-1 break-words">{tr("ร้านค้าของฉันและบัญชีที่เชื่อมต่อ","My shop and connected accounts","ကျွန်ုပ်၏ဆိုင်နှင့် ချိတ်ဆက်ထားသော အကောင့်များ")}</span><ChevronRight className="size-4 shrink-0" aria-hidden/></Link>
            </section>}
            {/* Actual order filters in the primary Marketplace account. Legacy
                account shortcuts remain a single link, never pretending to filter. */}
            {user?.accountType==="marketplace" && <section className="mt-5 overflow-hidden rounded-squircle-lg border bg-white">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b px-4 py-3">
                <h2 className="text-base font-semibold">{t("profile.orders")}</h2>
                <Link to="/orders" className="flex min-h-11 items-center gap-1 text-sm font-medium text-brand-strong">{t("common.viewAll")} <ChevronRight className="size-4" aria-hidden/></Link>
              </div>
              <div className="grid grid-cols-2 divide-x divide-slate-100 sm:grid-cols-4">
                {[
                  { icon: Wallet, labelKey: "profile.orderTiles.pendingPayment", status:"pending_payment" },
                  { icon: Package, labelKey: "profile.orderTiles.toBeShipped", status:"processing" },
                  { icon: Truck, labelKey: "profile.orderTiles.toReceive", status:"shipped" },
                  { icon: CircleCheck, labelKey: "profile.orderTiles.completed", status:"delivered" },
                ].map(({icon:Icon,labelKey,status})=><Link key={status} to={"/orders?status="+status} className="flex min-h-20 flex-col items-center justify-center gap-1.5 px-2 py-3 text-center transition-colors hover:bg-slate-50">
                  <Icon className="size-6 text-brand" strokeWidth={1.75} aria-hidden/><span className="text-xs font-medium leading-snug">{t(labelKey)}</span>
                </Link>)}
              </div>
            </section>}
            <div className="grid gap-4 lg:grid-cols-2">
            <div>
            {/* Shopping */}
            <section className="mt-6">
              <p className="px-1 text-xs font-semibold uppercase tracking-wide text-slate-400">
                {t("profile.groupShopping")}
              </p>
              <div className="mt-2 overflow-hidden rounded-2xl border border-slate-200 bg-white">
                {SHOPPING.map((row, i) => (
                  <div key={row.to} className={i > 0 ? "border-t border-slate-100" : ""}>
                    {renderRow(row)}
                  </div>
                ))}
              </div>
            </section>

            {/* Communication */}
            <section className="mt-6">
              <p className="px-1 text-xs font-semibold uppercase tracking-wide text-slate-400">
                {t("profile.groupCommunication")}
              </p>
              <div className="mt-2 overflow-hidden rounded-2xl border border-slate-200 bg-white">
                {COMMUNICATION.map((row, i) => (
                  <div key={row.to} className={i > 0 ? "border-t border-slate-100" : ""}>
                    {renderRow(
                      row,
                      row.to === "/notifications"
                        ? notificationsBadge
                        : row.to === "/chat"
                          ? (chatUnread ?? 0)
                          : 0,
                    )}
                  </div>
                ))}
              </div>
            </section>

            </div>
            <div>
            {/* Account */}
            <section className="mt-6">
              <p className="px-1 text-xs font-semibold uppercase tracking-wide text-slate-400">
                {t("profile.groupAccount")}
              </p>
              <div className="mt-2 overflow-hidden rounded-2xl border border-slate-200 bg-white">
                {ACCOUNT.map((row, i) => (
                  <div key={row.to} className={i > 0 ? "border-t border-slate-100" : ""}>
                    {renderRow(row)}
                  </div>
                ))}
              </div>
            </section>

            {/* Session */}
            <section className="mt-6 overflow-hidden rounded-2xl border border-slate-200 bg-white">
              <div className="px-5 py-4">
                <p className="text-xs font-semibold uppercase tracking-wide text-slate-400">
                  {t("profile.session")}
                </p>
                <Button
                  variant="outline"
                  className="mt-3 w-full gap-1.5 border-red-200 text-red-600 hover:bg-red-50 hover:text-red-600"
                  onClick={() => setSignOutOpen(true)}
                >
                  <LogOut className="size-4" />
                  {t("profile.signOut")}
                </Button>
              </div>
            </section>

            </div></div>

            <p className="mt-6 flex items-center justify-center gap-1.5 text-center text-xs text-slate-400">
              <ShoppingBag className="size-3.5 text-brand" />
              {t("profile.accountNote")}
            </p>
          </>
        ) : (
          <div className="mt-8 flex flex-col items-center rounded-2xl border border-dashed border-slate-300 bg-white px-6 py-16 text-center">
            <span className="flex size-14 items-center justify-center rounded-2xl bg-slate-100">
              <UserRound className="size-7 text-slate-400" />
            </span>
            <p className="mt-3 text-sm text-slate-500">{t("profile.notSignedIn")}</p>
            <Button className="mt-5 bg-slate-900 text-white hover:bg-slate-800" asChild>
              <Link to="/auth?returnTo=/profile">{t("profile.signIn")}</Link>
            </Button>
          </div>
        )}
      </main>

      {/* Sign-out confirmation */}
      <AlertDialog open={signOutOpen} onOpenChange={setSignOutOpen}>
        <AlertDialogContent className="bg-white sm:max-w-sm">
          <AlertDialogHeader>
            <AlertDialogTitle className="text-slate-900">{t("profile.signOutTitle")}</AlertDialogTitle>
            <AlertDialogDescription>{t("profile.signOutDesc")}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={signingOut}>{t("common.cancel")}</AlertDialogCancel>
            <AlertDialogAction
              className="bg-red-600 text-white hover:bg-red-700"
              onClick={handleSignOut}
              disabled={signingOut}
            >
              {t("profile.signOutConfirm")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <ShopFooter />
    </div>
  );
}