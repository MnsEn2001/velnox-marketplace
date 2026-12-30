import { useEffect } from "react";
import { Link } from "react-router";
import { Bell, ChevronRight, Cookie, FileText, Globe, LifeBuoy, LockKeyhole, MapPin, Settings2, ShieldCheck, UserRound } from "lucide-react";
import { ShopHeader } from "@/components/shop/ShopHeader";
import { useCookieConsent } from "@/lib/cookie-consent";
import { SUPPORTED_LANGUAGES, useLanguage, type Language } from "@/lib/i18n";
import { useAuth } from "@velnox/shared/hooks/use-auth";
import { Button } from "@velnox/shared/components/ui/button";

export default function ShopSettings(){
  const {t,lang,setLang}=useLanguage();
  const {isAuthenticated,user}=useAuth();
  const {consent,openSettings}=useCookieConsent();
  const tr=(th:string,en:string,my:string)=>lang==="th"?th:lang==="my"?my:en;
  const title=tr("ตั้งค่า","Settings","ဆက်တင်များ");
  useEffect(()=>{document.title=title+" | VelShop";},[title]);
  const protectedLink=(to:string)=>isAuthenticated?to:"/auth?returnTo="+encodeURIComponent(to);
  const rows=[
    {to:protectedLink("/profile/account"),label:t("profile.account"),icon:UserRound},
    ...(user?.accountType==="marketplace"?[
      {to:"/profile/account#login-methods",label:tr("ช่องทางเข้าสู่ระบบ","Sign-in methods","ဝင်ရောက်မှုနည်းလမ်းများ"),icon:UserRound},
      {to:"/profile/account#password",label:tr("ความปลอดภัยบัญชี","Account security","အကောင့် လုံခြုံရေး"),icon:LockKeyhole},
      {to:"/profile/account#sessions",label:tr("อุปกรณ์ที่เข้าสู่ระบบ","Signed-in devices","ဝင်ရောက်ထားသော စက်များ"),icon:ShieldCheck},
      {to:"/profile/account#personalization",label:tr("ความสนใจและคำแนะนำ","Interests and recommendations","စိတ်ဝင်စားမှုနှင့် အကြံပြုချက်များ"),icon:Settings2},
    ]:[]),
    {to:protectedLink("/addresses"),label:t("profile.addresses"),icon:MapPin},
    {to:protectedLink("/notifications"),label:t("profile.notifications"),icon:Bell},
  ];
  const policyRows=[
    {to:"/cookies",label:t("cookies.pageTitle"),icon:Cookie},
    {to:"/privacy",label:t("profile.privacy"),icon:ShieldCheck},
    {to:"/terms",label:t("profile.terms"),icon:FileText},
    {to:"/help",label:t("profile.help"),icon:LifeBuoy},
  ];
  const group=(name:string,items:typeof rows)=><section className="min-w-0 rounded-xl border bg-white"><h2 className="border-b px-4 py-3 text-sm font-semibold">{name}</h2><nav aria-label={name} className="divide-y">{items.map(({to,label,icon:Icon})=><Link key={to} to={to} className="flex min-h-12 items-center gap-3 px-4 py-2.5 text-sm font-medium hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-brand"><Icon className="size-5 shrink-0 text-slate-500" aria-hidden/><span className="min-w-0 flex-1 break-words">{label}</span><ChevronRight className="size-4 shrink-0 text-slate-400" aria-hidden/></Link>)}</nav></section>;
  return <div className="min-h-screen bg-background pb-24 text-slate-900 md:pb-0">
    <ShopHeader/>
    <main className="mx-auto w-full max-w-4xl px-4 py-5 sm:px-6 sm:py-6">
      <h1 className="flex items-center gap-2 text-2xl font-bold"><Settings2 className="size-5 text-brand" aria-hidden/>{title}</h1>
      <p className="mt-1 text-sm text-slate-600">{tr("จัดการบัญชี ภาษา และความเป็นส่วนตัว","Manage your account, language and privacy","အကောင့်၊ ဘာသာစကားနှင့် ကိုယ်ရေးကိုယ်တာကို စီမံပါ")}</p>
      <section className="mt-5 rounded-2xl border bg-white p-4">
        <label className="grid gap-2 text-sm font-medium"><span className="flex items-center gap-2"><Globe className="size-4 text-brand" aria-hidden/>{t("auth.languageSelector")}</span><select aria-label={t("auth.languageSelector")} value={lang} onChange={e=>setLang(e.target.value as Language)} className="min-h-11 w-full min-w-0 rounded-lg border px-3 text-base">{SUPPORTED_LANGUAGES.map(l=><option key={l.code} value={l.code}>{l.label}</option>)}</select></label>
        <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t pt-4">
          <div><h2 className="text-sm font-medium">{t("cookies.settings")}</h2><p className="mt-1 text-xs text-slate-600">{!consent?tr("ยังไม่ได้เลือก","Not set","မသတ်မှတ်ရသေး"):tr("บันทึกการเลือกบนเบราว์เซอร์นี้แล้ว","Saved in this browser","ဤဘရောက်ဇာတွင် သိမ်းထားသည်")}</p></div>
          <Button type="button" variant="outline" className="min-h-11" onClick={openSettings}>{t("cookies.settings")}</Button>
        </div>
      </section>
      <div className="mt-4 grid items-start gap-4 md:grid-cols-2">
        {group(tr("บัญชีและความปลอดภัย","Account & security","အကောင့်နှင့် လုံခြုံရေး"),rows)}
        {group(tr("ความเป็นส่วนตัวและความช่วยเหลือ","Privacy & support","ကိုယ်ရေးကိုယ်တာနှင့် အကူအညီ"),policyRows)}
      </div>
    </main>
  </div>;
}
