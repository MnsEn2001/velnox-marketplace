import CustomerSupportPanel from "@velnox/shared/pages/CustomerSupportPanel";
import { ShopFooter } from "@/components/shop/ShopFooter";
import { ShopHeader } from "@/components/shop/ShopHeader";
import { useLanguage } from "@/lib/i18n";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@velnox/shared/components/ui/accordion";
import { Button } from "@velnox/shared/components/ui/button";
import { Input } from "@velnox/shared/components/ui/input";
import {
  BadgePercent,
  CreditCard,
  Truck,
  ShieldCheck,
  ArrowRight,
  Headphones,
  LifeBuoy,
  MessageCircle,
  Package,
  RefreshCw,
  Search,
  SearchX,
  ShoppingBag,
  UserRound,
  type LucideIcon,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router";
import { setSeo } from "@/lib/seo";

interface HelpArticle {
  id: string;
  titleKey: string;
  descKey: string;
}

interface HelpCategory {
  id: string;
  icon: LucideIcon;
  titleKey: string;
  descKey: string;
  articles: HelpArticle[];
}

/** Original Help Center: localized article search and real owned support tickets. */
const CATEGORIES: HelpCategory[] = [
  {
    id: "orders",
    icon: Package,
    titleKey: "help.catOrders",
    descKey: "help.catOrdersDesc",
    articles: [
      { id: "orders-where", titleKey: "help.ordersWhere", descKey: "help.ordersWhereA" },
      { id: "orders-status", titleKey: "help.ordersStatus", descKey: "help.ordersStatusA" },
      { id: "orders-delivery", titleKey: "help.ordersDelivery", descKey: "help.ordersDeliveryA" },
      { id: "orders-cancel", titleKey: "help.ordersCancel", descKey: "help.ordersCancelA" },
      { id: "orders-return", titleKey: "help.ordersReturn", descKey: "help.ordersReturnA" },
    ],
  },
  {
    id: "payments",
    icon: CreditCard,
    titleKey: "help.catPayments",
    descKey: "help.catPaymentsDesc",
    articles: [
      { id: "pay-methods", titleKey: "help.payMethods", descKey: "help.payMethodsA" },
      { id: "pay-problem", titleKey: "help.payProblem", descKey: "help.payProblemA" },
      { id: "pay-cod", titleKey: "help.payCod", descKey: "help.payCodA" },
      { id: "pay-refund", titleKey: "help.payRefund", descKey: "help.payRefundA" },
    ],
  },
  {
    id: "account",
    icon: UserRound,
    titleKey: "help.catAccount",
    descKey: "help.catAccountDesc",
    articles: [
      { id: "acct-login", titleKey: "help.acctLogin", descKey: "help.acctLoginA" },
      { id: "acct-profile", titleKey: "help.acctProfile", descKey: "help.acctProfileA" },
      { id: "acct-avatar", titleKey: "help.acctAvatar", descKey: "help.acctAvatarA" },
      { id: "acct-security", titleKey: "help.acctSecurity", descKey: "help.acctSecurityA" },
    ],
  },
  {
    id: "shopping",
    icon: ShoppingBag,
    titleKey: "help.catShopping",
    descKey: "help.catShoppingDesc",
    articles: [
      { id: "shop-info", titleKey: "help.shopInfo", descKey: "help.shopInfoA" },
      { id: "shop-wishlist", titleKey: "help.shopWishlist", descKey: "help.shopWishlistA" },
      { id: "shop-cart", titleKey: "help.shopCart", descKey: "help.shopCartA" },
      { id: "shop-availability", titleKey: "help.shopAvailability", descKey: "help.shopAvailabilityA" },
    ],
  },
];

export default function ShopHelp() {
  const { t, lang } = useLanguage();
  const [query, setQuery] = useState("");
  useEffect(()=>{setSeo({title:t("help.title")+" — VelShop",description:t("help.desc")});},[t]);
  const tr=(th:string,en:string,my:string)=>lang==="th"?th:lang==="my"?my:en;
  const tasks=[{icon:Truck,title:tr("ติดตามคำสั่งซื้อ","Track an order","အော်ဒါ ခြေရာခံရန်"),description:tr("ดูสถานะและขนส่งที่เลือก","View status and selected delivery","အခြေအနေနှင့် ရွေးထားသော ပို့ဆောင်မှုကို ကြည့်ရန်"),to:"/orders"},{icon:Package,title:tr("ยกเลิกหรือคืนสินค้า","Cancellation or return","ပယ်ဖျက်ရန် သို့မဟုတ် ပြန်ပို့ရန်"),description:tr("ส่งคำขอจากรายละเอียดออเดอร์","Submit a request from order details","အော်ဒါအသေးစိတ်မှ တောင်းဆိုမှု ပေးပို့ရန်"),to:"/orders"},{icon:ShieldCheck,title:tr("จัดการบัญชี","Manage account","အကောင့် စီမံရန်"),description:tr("ตั้งค่าและความเป็นส่วนตัว","Settings and privacy","ဆက်တင်နှင့် ကိုယ်ရေးကိုယ်တာ"),to:"/settings"}];


  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return CATEGORIES;
    return CATEGORIES.map((cat) => ({
      ...cat,
      articles: cat.articles.filter((a) => {
        const haystack = [
          t(a.titleKey),
          t(a.descKey),
          t(cat.titleKey),
          t(cat.descKey),
        ].join(" ").toLowerCase();
        return haystack.includes(q);
      }),
    })).filter((cat) => cat.articles.length > 0);
  }, [query, t]);

  return (
    <div className="min-h-screen bg-background pb-24 text-slate-900 md:pb-0">
      <ShopHeader />

      <main className="mx-auto w-full max-w-4xl px-4 py-5 sm:px-6 sm:py-6">
        {/* Hero */}
        <section className="overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-soft">
          <div className="bg-gradient-to-r from-brand-deep via-brand to-brand-light px-4 py-5 sm:px-6">
            <p className="flex items-center gap-1.5 text-sm font-medium text-emerald-50">
              <Headphones className="size-4" />
              {t("help.eyebrow")}
            </p>
            <h1 className="mt-1 text-2xl font-bold tracking-tight text-white sm:text-3xl">
              {t("help.title")}
            </h1>
            <p className="mt-1.5 text-sm leading-6 text-emerald-50/90">{t("help.desc")}</p><Link to="/settings" className="mt-2 inline-flex min-h-11 items-center text-sm font-medium text-white underline">{lang==="th"?"ตั้งค่าและความเป็นส่วนตัว":lang==="my"?"ဆက်တင်များနှင့် ကိုယ်ရေးကိုယ်တာ":"Settings and privacy"}</Link>
            <div className="relative mt-2 max-w-xl">
              <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-slate-400" />
              <Input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={t("help.searchPlaceholder")}
                className="h-11 rounded-lg border-white/40 bg-white pl-9 pr-3 text-sm shadow-sm"
                aria-label={t("help.searchPlaceholder")}
              />
            </div>
          </div>
        </section>

        <section className="mt-5" aria-label={tr("งานที่ใช้บ่อย","Popular tasks","အသုံးများသော လုပ်ဆောင်မှုများ")}>
          <h2 className="mb-3 text-lg font-semibold">{tr("งานที่ใช้บ่อย","Popular tasks","အသုံးများသော လုပ်ဆောင်မှုများ")}</h2>
          <div className="grid gap-2 sm:grid-cols-3">{tasks.map(({icon:Icon,title,description,to})=><Link key={title} to={to} className="group flex min-w-0 items-start gap-2 rounded-squircle-lg border bg-card p-3 hover:border-brand"><span className="flex size-9 shrink-0 items-center justify-center rounded-squircle bg-accent text-brand-strong"><Icon className="size-4" aria-hidden/></span><span className="min-w-0 flex-1"><span className="block text-sm font-semibold">{title}</span><span className="mt-1 block text-xs text-muted-foreground">{description}</span></span><ArrowRight className="mt-1 size-4 shrink-0 text-muted-foreground" aria-hidden/></Link>)}</div>
        </section>

        {/* Categories */}
        <section className="mt-6 space-y-6">
          {filtered.length === 0 ? (
            <div className="flex flex-col items-center rounded-2xl border border-dashed border-slate-300 bg-white px-6 py-16 text-center">
              <span className="flex size-12 items-center justify-center rounded-2xl bg-slate-100">
                <SearchX className="size-6 text-slate-400" />
              </span>
              <p className="mt-4 text-sm font-semibold text-slate-900">{t("help.searchEmpty")}</p>
              <p className="mt-1 max-w-sm text-sm leading-6 text-slate-500">{t("help.searchEmptyDesc")}</p>
            </div>
          ) : (
            filtered.map((cat) => {
              const Icon = cat.icon;
              return (
                <section key={cat.id} className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
                  <div className="flex items-start gap-3 px-5 pt-5 pb-3 sm:px-6">
                    <span className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-accent text-accent-foreground">
                      <Icon className="size-[18px]" />
                    </span>
                    <div className="min-w-0">
                      <h2 className="text-sm font-bold text-slate-900">{t(cat.titleKey)}</h2>
                      <p className="mt-0.5 text-sm leading-5 text-slate-600">{t(cat.descKey)}</p>
                    </div>
                  </div>
                  <Accordion type="single" collapsible className="border-t border-slate-100 px-1">
                    {cat.articles.map((article) => (
                      <AccordionItem key={article.id} value={article.id} className="border-b border-slate-100 last:border-b-0">
                        <AccordionTrigger className="px-4 py-3.5 text-left text-sm font-medium text-slate-800 hover:no-underline [&[data-state=open]>svg]:text-brand">
                          {t(article.titleKey)}
                        </AccordionTrigger>
                        <AccordionContent className="px-4 pb-4 text-sm leading-6 text-slate-500">
                          {t(article.descKey)}
                        </AccordionContent>
                      </AccordionItem>
                    ))}
                  </Accordion>
                </section>
              );
            })
          )}
        </section>

        {/* Contact support */}
        <section id="contact" className="mt-6 overflow-hidden rounded-2xl border border-slate-200 bg-white p-5 sm:p-6">
          <div className="flex items-start gap-3">
            <span className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-slate-500">
              <LifeBuoy className="size-[18px]" />
            </span>
            <div className="min-w-0 flex-1">
              <h2 className="text-sm font-bold text-slate-900">{t("help.contactTitle")}</h2>
              <p className="mt-0.5 text-sm leading-5 text-slate-600">{lang==="th"?"ส่งคำร้องและติดตามคำตอบจากระบบฝ่ายช่วยเหลือ":"Submit and track a support ticket."}</p>
            </div>
          </div>
          <div className="mt-4 flex flex-wrap gap-2.5">
            <Button variant="outline" className="gap-1.5 border-slate-200 text-slate-700" asChild>
              <Link to="/orders">
                <BadgePercent className="size-4" />
                {t("help.viewOrders")}
              </Link>
            </Button>
          </div>
          <CustomerSupportPanel/>
        </section>

        <p className="mt-6 flex items-center justify-center gap-1.5 text-center text-xs text-slate-500">
          <MessageCircle className="size-3.5 text-brand" />
          {lang==="th"?"คำร้องจะถูกบันทึกในบัญชีของคุณ ไม่ใช่แชทสด":"Tickets are saved to your account; this is not live chat."}
        </p>
        <nav aria-label={tr("ข้อมูลนโยบาย","Policies","မူဝါဒများ")} className="mt-4 flex flex-wrap justify-center gap-x-4 gap-y-1 text-sm text-muted-foreground">
          <Link className="inline-flex min-h-11 items-center hover:underline" to="/terms">{tr("ข้อกำหนดการใช้งาน","Terms of use","အသုံးပြုရန် စည်းကမ်းများ")}</Link>
          <Link className="inline-flex min-h-11 items-center hover:underline" to="/privacy">{tr("นโยบายความเป็นส่วนตัว","Privacy policy","ကိုယ်ရေးကိုယ်တာ မူဝါဒ")}</Link>
          <Link className="inline-flex min-h-11 items-center hover:underline" to="/cookies">{tr("นโยบายคุกกี้","Cookie policy","ကွတ်ကီး မူဝါဒ")}</Link>
        </nav>
      </main>

      <ShopFooter />
    </div>
  );
}