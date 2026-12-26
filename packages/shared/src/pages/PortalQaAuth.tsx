import {CenterCustomerSupportPanel} from "./CustomerSupportPanel";
import SellerQaSubmitReview from "./SellerQaSubmitReview";
import SellerQaOrders from "./SellerQaOrders";
import CenterQaProductReview from "./CenterQaProductReview";
import CenterPrimaryCarrierTariffs from "./CenterPrimaryCarrierTariffs";
import CenterPrimaryOrderSupport from "./CenterPrimaryOrderSupport";
import CenterQaOverviewPanel,{canViewCenterQaOverview} from "./CenterQaOverview";
import SellerQaDraftForm from "./SellerQaDraftForm";
import { Button } from "@velnox/shared/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@velnox/shared/components/ui/card";
import { Input } from "@velnox/shared/components/ui/input";
import { Logo } from "@velnox/shared/components/Logo";
import { useLanguage, SUPPORTED_LANGUAGES, type Language } from "@velnox/shared/lib/i18n";
import { useTurnstile } from "@velnox/shared/hooks/use-turnstile";
import {TurnstileStatus} from "@velnox/shared/components/TurnstileStatus";
import { ArrowLeft, Eye, EyeOff, Globe, Loader2, Lock, ShieldCheck } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent } from "react";

export type RolePortal = "seller" | "center";
export function portalQaKind(host: string, enabled: boolean): RolePortal | null {
  if (!enabled) return null;
  return host === "velseller.pages.dev" ? "seller" : host === "velcenter.pages.dev" ? "center" : null;
}
type PilotUser = { id: string; email: string; name: string | null; role: "seller" | "admin" | "owner" | "staff" | "center_admin" | "center_staff" | "center_superadmin" };
function userFrom(value: unknown, portal: RolePortal): PilotUser | null {
  if (!value || typeof value !== "object") return null;
  const v = value as Record<string, unknown>;
  if (typeof v.id !== "string" || !v.id || typeof v.email !== "string" ||
      !(portal === "seller" ? v.role === "seller" : ["admin", "owner", "staff", "center_admin", "center_staff", "center_superadmin"].includes(String(v.role)))) return null;
  return { id: v.id, email: v.email, name: typeof v.name === "string" ? v.name : null, role: v.role as PilotUser["role"] };
}
type Result = { success?: boolean; data?: unknown; error?: { code?: string } };
type ShopSnapshot = { shops?: Array<{ id: string; name: string; status: string }>; status?: string };
type ProductSnapshot = { id: string; name: string; status: string; price?: number };
/** The private prelaunch transports never forward caller tokens or use browser storage. */
async function request(portal: RolePortal, route: "status" | "me" | "login" | "logout" | "shop" | "products", body?: Record<string, string>) {
  const path = portal === "seller" ? "/api/seller-qa/" : "/api/center-qa/";
  const res = await fetch(path + route, {
    method: body ? "POST" : "GET", credentials: "same-origin", cache: "no-store", redirect: "error",
    headers: body ? { "Content-Type": "application/json", Accept: "application/json" } : { Accept: "application/json" },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(15000),
  });
  const raw = await res.json().catch(() => null) as Result | null;
  if (!raw || typeof raw !== "object") return { ok: false, status: res.status, code: "UNAVAILABLE", data: undefined };
  return { ok: res.ok && raw.success === true, status: res.status, code: raw.error?.code, data: raw.data };
}
export default function PortalQaAuth({ portal }: { portal: RolePortal }) {
  const { t, lang, setLang } = useLanguage();
  const th = lang === "th";
  const txt = (a: string,b: string) => th ? a : b;
  const seller = portal === "seller";
  const unavailableText=seller?txt("ระบบเข้าสู่ระบบผู้ขายยังไม่พร้อม กรุณาลองใหม่","Seller sign-in is temporarily unavailable. Try again."):txt("ระบบเข้าสู่ระบบ VelCenter ยังไม่พร้อม กรุณาลองใหม่หรือติดต่อผู้ดูแลระบบ","VelCenter sign-in is temporarily unavailable. Try again or contact your administrator.");
  const [ready, setReady] = useState(false);
  const [centerProductReview,setCenterProductReview]=useState(false);
  const [primaryReview,setPrimaryReview]=useState(false);
  const [productMediaReview,setProductMediaReview]=useState(false);
  const [primaryIdentity,setPrimaryIdentity]=useState(false);
  const [primaryOverview,setPrimaryOverview]=useState(false);
  const [orderSupport,setOrderSupport]=useState(false);
  const [customerSupport,setCustomerSupport]=useState(false);
  const [carrierTariffs,setCarrierTariffs]=useState(false);
  const [centerOverviewRevision,setCenterOverviewRevision]=useState(0);
  const [loading, setLoading] = useState(true);
  const [readinessRevision,setReadinessRevision]=useState(0);
  const [session, setSession] = useState<PilotUser | null>(null);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [totp, setTotp] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [shops, setShops] = useState<ShopSnapshot | null>(null);
  const [products, setProducts] = useState<ProductSnapshot[] | null>(null);
  const [dataError, setDataError] = useState(false);
  const [sellerRevision,setSellerRevision]=useState(0);
  const [sellerDataOwner,setSellerDataOwner]=useState<string|null>(null);
  const inFlight = useRef(false);
  const verification = useTurnstile({ action: "password_login", enabled: seller && ready && !session });
  function errorText(status: number, code?: string) {
    if (status === 429 || code === "RATE_LIMITED") return t("auth.rateLimited");
    if (status === 400 || status === 415) return txt("ข้อมูลเข้าสู่ระบบไม่ถูกต้อง", "Invalid sign-in details.");
    if (status === 401) return txt("อีเมล รหัสผ่าน หรือรหัสยืนยันไม่ถูกต้อง", "Email, password or verification code is incorrect.");
    if (status === 403) return txt("ไม่สามารถยืนยันการเข้าถึงได้", "Access verification failed.");
    return unavailableText;
  }
  useEffect(() => {
    let active = true;
    setLoading(true);
    (async () => {
      try {
        const status = await request(portal, "status");
        const d = status.data as Record<string, unknown> | undefined;
        const available = status.ok && d?.serviceConfigured === true && (seller ? d.sellerLogin === true : d.staffLogin === true);
        if (!active) return;
        setReady(available);
        setCenterProductReview(!seller&&available&&d?.productReview===true);
        setPrimaryReview(!seller&&d?.productReviewScope==="primary_marketplace");
        setProductMediaReview(!seller&&available&&d?.productMediaReview===true);
        setPrimaryIdentity(!seller&&d?.identityScope==="primary_marketplace");
        setPrimaryOverview(!seller&&available&&d?.identityScope==="primary_marketplace"&&d?.primaryOverview===true);
        setOrderSupport(!seller&&available&&d?.identityScope==="primary_marketplace"&&d?.orderSupport===true);
        setCustomerSupport(!seller&&available&&d?.identityScope==="primary_marketplace"&&d?.customerSupport===true);
        setCarrierTariffs(!seller&&available&&d?.carrierTariffs===true);
        if (!available) return;
        const me = await request(portal, "me");
        if (active && me.ok) setSession(userFrom((me.data as { user?: unknown })?.user, portal));
      } catch { if (active) setReady(false); }
      finally { if (active) setLoading(false); }
    })();
    return () => { active = false; };
  }, [portal, seller, readinessRevision]);
  useEffect(() => {
    if (!seller || !session) return;
    let active = true;
    setDataError(false);
    Promise.all([request(portal,"shop"),request(portal,"products")]).then(([s,p]) => {
      if (!active) return;
      if (s.status === 401 || p.status === 401) { setSession(null);setSellerDataOwner(null);setShops(null);setProducts(null);return; }
      if (!s.ok || !p.ok || !Array.isArray(p.data)) {setDataError(true);return;}
      setShops(s.data as ShopSnapshot);
      setProducts(p.data as ProductSnapshot[]);
      setSellerDataOwner(session.id);
    }).catch(()=>{if(active)setDataError(true)});
    return () => { active = false; };
  }, [portal, seller, session, sellerRevision]);
  async function login(e: FormEvent) {
    e.preventDefault();
    if (!ready || inFlight.current || session) return;
    const token = seller ? verification.token ?? verification.peek() : null;
    if (seller && !token) {setError(t("auth.turnstile.required"));return;}
    if (!seller && !/^\d{6}$/.test(totp)) {setError(txt("กรอกรหัสยืนยัน 6 หลัก","Enter the six-digit authenticator code."));return;}
    inFlight.current = true; setBusy(true);setError(null);
    try {
      const body: Record<string,string> = {email: email.trim().toLowerCase(), password};
      if (seller) body.turnstileToken = token!; else body.totp = totp;
      const loginResult = await request(portal, "login", body);
      if (!loginResult.ok) {setError(errorText(loginResult.status,loginResult.code));return;}
      // Confirm the host-only session exists. A response isn't proof of login.
      const me = await request(portal,"me");
      const user = me.ok ? userFrom((me.data as {user?:unknown})?.user,portal) : null;
      if (!user) {setError(unavailableText);return;}
      setSession(user);
    } catch {setError(unavailableText);}
    finally {setPassword("");setTotp("");if(seller)verification.consume();setBusy(false);inFlight.current=false;}
  }
  async function logout() {
    if (inFlight.current) return;
    inFlight.current=true;setBusy(true);setError(null);
    try {
      const r=await request(portal,"logout",{});
      if (!r.ok) {setError(errorText(r.status,r.code));return;}
      const check=await request(portal,"me");
      if (check.status !== 401) {setError(unavailableText);return;}
      setSession(null);setSellerDataOwner(null);setShops(null);setProducts(null);setEmail("");
    } catch {setError(unavailableText);}
    finally {setBusy(false);inFlight.current=false;}
  }
  const centerSections=(!seller&&session&&canViewCenterQaOverview(session.role))?[
    {id:"center-overview",enabled:!primaryIdentity||primaryOverview,label:txt("ภาพรวม","Overview")},
    {id:"center-customer-support",enabled:primaryIdentity&&customerSupport,label:txt("ช่วยเหลือลูกค้า","Customer support")},
    {id:"center-order-support",enabled:primaryIdentity&&orderSupport,label:txt("คำขอเกี่ยวกับคำสั่งซื้อ","Order support")},
    {id:"center-carrier-tariffs",enabled:primaryIdentity&&carrierTariffs,label:txt("อัตราขนส่ง","Carrier tariffs")},
    {id:"center-product-review",enabled:centerProductReview,label:txt("ตรวจสอบสินค้า","Product review")},
  ].filter(section=>section.enabled):[];
  return <div className={`min-h-[100dvh] flex justify-center bg-background px-3 py-6 ${!seller&&session?"items-start":"items-center"}`}>
    <Card className={`relative w-full min-w-0 gap-0 border py-0 shadow-sm ${!seller&&session?"max-w-6xl":"max-w-[380px]"}`}>
      <CardHeader className="relative px-4 pb-0.5 pt-3">
        <div className="mb-1.5 flex items-center justify-between gap-2">
          <a href="https://velshop.pages.dev/" className="-ml-1.5 flex min-h-11 items-center gap-1 rounded-squircle-sm px-1.5 py-1 text-xs text-slate-500 hover:bg-slate-100"><ArrowLeft className="size-3.5"/>{t("auth.back")}</a>
          <label className="flex items-center gap-1 text-xs text-slate-600"><Globe className="size-3" aria-hidden/><select aria-label={t("auth.languageSelector")} className="min-h-11 rounded-squircle-sm border border-slate-200 bg-white px-2 py-1" value={lang} onChange={e=>setLang(e.target.value as Language)}>{SUPPORTED_LANGUAGES.map(o=><option key={o.code} value={o.code}>{o.label}</option>)}</select></label>
        </div>
        <div className="mb-1 flex justify-center"><Logo className="scale-[0.92]"/></div>
        <CardTitle className="text-center text-lg font-bold tracking-tight">{!seller&&session?txt("ศูนย์จัดการ VelCenter","VelCenter management"):seller?txt("เข้าสู่ระบบ VelSeller","Sign in to VelSeller"):t("auth.centerLoginTitle")}</CardTitle>
        <CardDescription className="text-center">{!seller&&session?txt("จัดการฟังก์ชันที่ได้รับสิทธิ์ของบริษัท","Manage enabled company functions"):seller?txt("บัญชีผู้ขายที่ได้รับอนุญาต","Approved seller accounts"):t("auth.centerLoginDesc")}</CardDescription>
      </CardHeader>
      <CardContent className={`grid min-w-0 px-4 pb-3 pt-2.5 ${!seller&&session?"gap-4":"gap-2.5"}`}>
        <div role="status" className="rounded-squircle-sm bg-amber-50 px-3 py-2 text-xs text-amber-900">{primaryIdentity?txt("บัญชีผู้ปฏิบัติงานจริงที่ได้รับอนุญาตและยืนยันตัวตนหลายขั้นตอน (MFA)","Authorized real operators only. Multi-factor authentication required."):txt("ทดสอบก่อนเปิดตัวบนฐานข้อมูลหลัก เฉพาะบัญชีที่ได้รับอนุญาต ยังไม่เปิดฟังก์ชันทั้งหมด","Prelaunch testing on the primary database, approved accounts only. Not all features are enabled.")}</div>
        {loading?<div className="flex justify-center py-3"><Loader2 className="size-5 animate-spin"/></div>:session?
          <>
            <div className="flex items-center gap-2 text-sm font-medium text-brand"><ShieldCheck className="size-5"/>{txt("ยืนยันเซสชันจริงแล้ว","Live session verified")}</div>
            <p className="break-all text-sm">{session.email}</p><p className="text-xs text-slate-600">{txt("สิทธิ์","Role")}: {session.role}</p>
            {seller&&(dataError?<p role="alert" className="text-xs text-red-700">{txt("ข้อมูลร้านค้ายังไม่พร้อม","Shop data unavailable")}</p>:sellerDataOwner===session.id&&shops&&products?<div className="rounded-squircle-sm border p-3 text-sm"><p className="font-medium">{txt("ร้านค้าของบัญชีนี้","Your shops")}</p>{(shops.shops??[]).map(x=><p key={x.id}>{x.name}</p>)}<p className="mt-2">{txt("จำนวนสินค้าที่อ่านได้","Products returned")}: {products.length}</p><ul className="mt-1 max-h-40 overflow-y-auto text-xs">{products.map(p=><li key={p.id} className="border-b py-1 last:border-b-0">{p.name} · {p.status}{p.status==="draft"&&<SellerQaSubmitReview productId={p.id} thai={th} onExpired={()=>{setSession(null);setSellerDataOwner(null);setShops(null);setProducts(null)}} onSubmitted={()=>setSellerRevision(n=>n+1)}/>}</li>)}</ul></div>:<Loader2 className="size-4 animate-spin"/>)}
            {seller&&sellerDataOwner===session.id&&shops?.shops?.length&&products?<SellerQaDraftForm key={session.id} shops={shops.shops} th={th} onExpired={()=>{setSession(null);setSellerDataOwner(null);setShops(null);setProducts(null)}} onSaved={()=>setSellerRevision(n=>n+1)}/>:null}
            {seller&&sellerDataOwner===session.id&&shops?.shops?.length?<SellerQaOrders key={session.id} sessionId={session.id} shops={shops.shops} thai={th} onExpired={()=>{setSession(null);setSellerDataOwner(null);setShops(null);setProducts(null)}}/>:null}
            {centerSections.length>0&&<nav aria-label={txt("เมนูจัดการบริษัท","Company management navigation")} className="flex flex-wrap gap-2 border-b pb-3">{centerSections.map(section=><button type="button" key={section.id} className="min-h-11 rounded-md border px-3 py-2 text-sm font-medium text-brand hover:bg-slate-50 focus-visible:outline-2" onClick={()=>{const target=document.getElementById(section.id);target?.focus({preventScroll:true});target?.scrollIntoView({block:"start"});}}>{section.label}</button>)}</nav>}
            {!seller&&(!primaryIdentity||primaryOverview)&&<div id="center-overview" tabIndex={-1} className="min-w-0 scroll-mt-4"><CenterQaOverviewPanel primary={primaryIdentity} key={session.id+":"+centerOverviewRevision} role={session.role} sessionId={session.id} thai={th} onExpired={setSession}/></div>}
            {!seller&&primaryIdentity&&customerSupport&&<div id="center-customer-support" tabIndex={-1} className="min-w-0 scroll-mt-4"><CenterCustomerSupportPanel key={session.id} role={session.role} sessionId={session.id} thai={th} onExpired={setSession}/></div>}
            {!seller&&primaryIdentity&&orderSupport&&<div id="center-order-support" tabIndex={-1} className="min-w-0 scroll-mt-4"><CenterPrimaryOrderSupport key={session.id} role={session.role} sessionId={session.id} thai={th} onExpired={setSession}/></div>}
            {!seller&&primaryIdentity&&carrierTariffs&&<div id="center-carrier-tariffs" tabIndex={-1} className="min-w-0 scroll-mt-4"><CenterPrimaryCarrierTariffs key={session.id} role={session.role} sessionId={session.id} thai={th} onExpired={setSession}/></div>}
            {!seller&&centerProductReview&&<div id="center-product-review" tabIndex={-1} className="min-w-0 scroll-mt-4"><CenterQaProductReview key={session.id} primary={primaryReview} mediaReview={productMediaReview} role={session.role} sessionId={session.id} thai={th} onExpired={setSession} onChanged={()=>setCenterOverviewRevision(n=>n+1)}/></div>}
            {!seller&&<p className="text-xs text-slate-500">{primaryIdentity?txt("แสดงเฉพาะฟังก์ชันที่เปิดใช้งานและได้รับสิทธิ์ การจัดการระบบส่วนอื่นยังไม่เปิด","Only provisioned capabilities are available. Other management functions are not yet enabled."):txt("ยืนยันสิทธิ์และ MFA แล้ว ส่วนเมนูจัดการจะเปิดเมื่อผ่านการทดสอบ API แต่ละส่วน","Session and MFA verified. Management features await dedicated API validation.")}</p>}
            <Button variant="outline" disabled={busy} onClick={logout}>{txt("ออกจากระบบ","Sign out")}</Button>
          </>:
          <form className="grid gap-2.5" onSubmit={login}>
            {!ready&&<div role="status" className="rounded-squircle-sm bg-slate-100 px-3 py-2 text-sm text-slate-700">{unavailableText}<Button type="button" variant="outline" className="mt-2 min-h-11 w-full" onClick={()=>setReadinessRevision(n=>n+1)}>{txt("ลองใหม่","Try again")}</Button></div>}
            <Input type="email" aria-label={txt("อีเมล","Email")} placeholder={txt("อีเมล","Email")} autoComplete="username" required disabled={!ready||busy} value={email} onChange={e=>setEmail(e.target.value)} className="min-h-11 rounded-squircle"/>
            <div className="relative"><Input type={showPassword?"text":"password"} aria-label={txt("รหัสผ่าน","Password")} placeholder={txt("รหัสผ่าน","Password")} autoComplete="current-password" required minLength={15} maxLength={128} disabled={!ready||busy} value={password} onChange={e=>setPassword(e.target.value)} className="min-h-11 rounded-squircle pr-12"/>
              <button type="button" className="absolute inset-y-0 right-0 flex w-11 items-center justify-center text-slate-500" disabled={!ready||busy} aria-label={txt("แสดงหรือซ่อนรหัสผ่าน","Show or hide password")} onClick={()=>setShowPassword(!showPassword)}>{showPassword?<EyeOff className="size-4"/>:<Eye className="size-4"/>}</button></div>
            {!seller&&<Input type="text" inputMode="numeric" pattern="[0-9]{6}" maxLength={6} autoComplete="one-time-code" placeholder={txt("รหัสแอปยืนยันตัวตน 6 หลัก","Six-digit authenticator code")} aria-label={txt("รหัสแอปยืนยันตัวตน 6 หลัก","Six-digit authenticator code")} required disabled={!ready||busy} value={totp} onChange={e=>setTotp(e.target.value)} className="min-h-11 rounded-squircle"/>}
            {seller&&ready&&<div ref={verification.containerRef} className="min-h-[65px] min-w-0 max-w-full overflow-x-auto"/>}
            {seller&&ready&&<TurnstileStatus verification={verification} busy={busy}/>}
            <Button type="submit" disabled={!ready||busy||!email||password.length<15||(seller?!verification.ready&&!verification.peek():!/^\d{6}$/.test(totp))} className="min-h-11 w-full rounded-squircle bg-brand text-white hover:bg-brand-strong">{busy?<Loader2 className="size-4 animate-spin"/>:<Lock className="size-4"/>}{txt("เข้าสู่ระบบ","Sign in")}</Button>
          </form>}
        {seller&&!session&&<a href="/auth?marketplace=1" className="text-sm text-brand underline">{txt("เข้าสู่ระบบบัญชี Velnox","Velnox account sign-in")}</a>}
        {error&&<p role="alert" className="rounded-squircle-sm bg-red-50 p-2 text-xs text-red-700">{error}</p>}
      </CardContent>
    </Card>
  </div>;
}
