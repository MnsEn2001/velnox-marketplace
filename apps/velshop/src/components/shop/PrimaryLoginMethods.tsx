import { useEffect, useRef, useState } from "react";
import { ArrowRight, KeyRound, RefreshCw, Store } from "lucide-react";
import { Link } from "react-router";
import { Button } from "@velnox/shared/components/ui/button";
import { provisionalUser } from "@velnox/shared/lib/provisional-auth";
import { useLanguage } from "@/lib/i18n";

type LoginMethod = { kind: "loading" | "unknown" | "changed" } | { kind: "password" | "google-only"; linked: boolean; canSetPassword?:boolean };
const prefix = "/api/auth/provisional";

/** Social status intentionally contains no account ID. Confirm the cookie's
 * owner both before and after reading it; never infer the login method from
 * an email address, local storage, or the Google callback URL. */
export function usePrimaryLoginMethod(owner?: string) {
  const [method, setMethod] = useState<LoginMethod>({ kind: "loading" });
  const [revision, setRevision] = useState(0);
  const controller = useRef<AbortController | null>(null);
  useEffect(() => {
    if (!owner) return;
    if (window.location.origin !== "https://velshop.pages.dev") {setMethod({kind:"unknown"});return;}
    const sameOwner = async (signal: AbortSignal) => {
      const r = await fetch(prefix + "/me", { credentials: "same-origin", cache: "no-store", redirect: "error", signal });
      if (r.status === 401 || r.status === 403) return false;
      if (!r.ok) throw Error("Account read failed");
      const user = provisionalUser(await r.json());
      return user?.accountType === "marketplace" && user.accountId === owner;
    };
    const load = async (showLoading=false) => {
      controller.current?.abort();
      const c = new AbortController();
      controller.current = c;
      const signal = AbortSignal.any([c.signal, AbortSignal.timeout(10000)]);
      if(showLoading)setMethod({ kind: "loading" });
      try {
        if (!await sameOwner(signal)) {
          if (!c.signal.aborted) setMethod({ kind: "changed" });
          return;
        }
        const r = await fetch(prefix + "/social/google/status", { credentials: "same-origin", cache: "no-store", redirect: "error", signal });
        const payload = r.ok ? await r.json().catch(() => null) : null;
        // Unknown / disabled provider does not mean a password exists.
        // Keep ordinary password operations available only through the
        // existing password-required API, with explicit conditional guidance.
        const d = payload?.success === true ? payload.data : null;
        const valid = d?.provider === "google" && d.enabled === true &&
          typeof d.linked === "boolean" && typeof d.passwordless === "boolean" && (!d.passwordless || d.linked);
        if (!await sameOwner(signal)) {
          if (!c.signal.aborted) setMethod({ kind: "changed" });
          return;
        }
        if (!c.signal.aborted) setMethod(valid ? {kind:d.passwordless ? "google-only" : "password", linked:d.linked,canSetPassword:d.linked===true&&d.passwordless===true&&d.canSetPassword===true} : {kind:"unknown"});
      } catch {
        if (!c.signal.aborted) setMethod({ kind: "unknown" });
      }
    };
    const onResume = () => { if (document.visibilityState !== "hidden") void load(); };
    const onVisibility = () => {
      if (document.visibilityState === "hidden") controller.current?.abort();
      else onResume();
    };
    if(document.visibilityState!=="hidden")void load(true);
    window.addEventListener("focus", onResume);
    window.addEventListener("pageshow", onResume);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      controller.current?.abort();
      window.removeEventListener("focus", onResume);
      window.removeEventListener("pageshow", onResume);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [owner, revision]);
  return { method, retry: () => setRevision(n => n + 1) };
}

export function PrimaryLoginMethods({method,retry}:{method:LoginMethod;retry:()=>void}) {
  const {lang}=useLanguage(), tr=(th:string,en:string,my:string)=>lang==="th"?th:lang==="my"?my:en;
  const description =
    method.kind === "loading" ? tr("กำลังตรวจสอบบัญชีและช่องทางเข้าสู่ระบบ…","Checking your account and sign-in method…","အကောင့်နှင့် ဝင်ရောက်မှုနည်းလမ်းကို စစ်ဆေးနေသည်…") :
    method.kind === "changed" ? tr("บัญชีเปลี่ยนหรือเซสชันหมดอายุ กรุณาเข้าสู่ระบบอีกครั้ง","Your account changed or your session expired. Sign in again.","အကောင့် ပြောင်းသွားသည် သို့မဟုတ် သက်တမ်းကုန်သွားသည်။ ပြန်ဝင်ပါ။") :
    method.kind === "google-only" ? tr("บัญชีนี้สมัครด้วย Google เท่านั้น ให้ใช้ Google ในการเข้าสู่ระบบ โดยไม่มีรหัสผ่าน Velnox","This account was created with Google. Continue with Google; it has no Velnox password.","ဤအကောင့်သည် Google ဖြင့် ဖန်တီးထားသည်။ Velnox စကားဝှက်မရှိပါ။ Google ဖြင့် ဝင်ရောက်ပါ။") :
    method.kind === "password" ? (method.linked ?
      tr("บัญชี Google เชื่อมต่อแล้ว คุณยังใช้อีเมลและรหัสผ่าน Velnox เดิมได้","Google is connected. You can also use your existing Velnox email and password.","Google ချိတ်ဆက်ပြီးပါပြီ။ မူလ Velnox အီးမေးလ်နှင့် စကားဝှက်ကိုလည်း အသုံးပြုနိုင်သည်။") :
      tr("ยังไม่ได้เชื่อม Google กับบัญชีนี้ เข้าจัดการการเชื่อมต่อด้วยรหัสผ่าน Velnox เดิมได้","Google is not connected. Manage the connection using your existing Velnox password.","Google မချိတ်ဆက်ရသေးပါ။ မူလ Velnox စကားဝှက်ဖြင့် ချိတ်ဆက်မှုကို စီမံနိုင်သည်။")) :
    tr("ยังยืนยันช่องทาง Google ไม่ได้ หากสมัครด้วย Google อย่างเดียว ให้ใช้ Google แทนรหัสผ่าน Velnox","Google sign-in information is unavailable. If you registered only with Google, use Google instead of a Velnox password.","Google ဝင်ရောက်မှု အချက်အလက်ကို မရနိုင်ပါ။ Google ဖြင့်သာ စာရင်းသွင်းပါက Google ဖြင့် ဝင်ရောက်ပါ။");
  return (
    <section id="login-methods" className="scroll-mt-24 mt-5 rounded-2xl border bg-white p-4 sm:p-5" aria-label={tr("ช่องทางเข้าสู่ระบบ","Sign-in methods","ဝင်ရောက်မှုနည်းလမ်းများ")}>
      <h2 className="flex items-center gap-2 text-sm font-bold"><KeyRound className="size-4 shrink-0 text-brand" aria-hidden />{tr("ช่องทางเข้าสู่ระบบ","Sign-in methods","ဝင်ရောက်မှုနည်းလမ်းများ")}</h2>
      <p role={method.kind==="changed"?"alert":"status"} className="mt-2 break-words text-sm text-slate-600">{description}</p>
      {method.kind==="google-only"&&method.canSetPassword&&<Button asChild className="mt-3 min-h-11 w-full"><Link to="/auth">{tr("ตั้งรหัสผ่านเพื่อเข้าแอป Velnox","Set a password for the Velnox app","Velnox အက်ပ်အတွက် စကားဝှက်သတ်မှတ်ပါ")}</Link></Button>}
      {method.kind==="unknown"&&<Button type="button" variant="outline" className="mt-3 min-h-11" onClick={retry}><RefreshCw className="size-4" aria-hidden/>{tr("ตรวจสอบอีกครั้ง","Check again","ထပ်မံစစ်ဆေးပါ")}</Button>}
      {method.kind!=="loading"&&<Button variant="outline" asChild className="mt-3 min-h-11 h-auto w-full whitespace-normal justify-between text-left">
        <Link to="/auth"><Store className="size-4 shrink-0 text-brand" aria-hidden/><span className="flex-1 min-w-0">{method.kind==="changed"?tr("เข้าสู่ระบบอีกครั้ง","Sign in again","ပြန်လည်ဝင်ရောက်ပါ"):tr("จัดการบัญชีที่เชื่อมต่อและร้านค้าของฉัน","Manage connected accounts and my shop","ချိတ်ဆက်ထားသော အကောင့်များနှင့် ဆိုင်ကို စီမံပါ")}</span><ArrowRight className="size-4 shrink-0" aria-hidden/></Link>
      </Button>}
    </section>
  );
}
