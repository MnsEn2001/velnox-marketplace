import { Button } from "@velnox/shared/components/ui/button";
import { Input } from "@velnox/shared/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@velnox/shared/components/ui/dialog";
import { Logo } from "@velnox/shared/components/Logo";
import { useLanguage, SUPPORTED_LANGUAGES, type Language } from "@velnox/shared/lib/i18n";
import { pastedCenterTotp } from "@velnox/shared/lib/center-auth-ui";
import CenterQaOverviewPanel, { canViewCenterQaOverview } from "@velnox/shared/pages/CenterQaOverview";
import CenterQaProductReview from "@velnox/shared/pages/CenterQaProductReview";
import CenterPrimaryCarrierTariffs from "@velnox/shared/pages/CenterPrimaryCarrierTariffs";
import CenterPrimaryOrderSupport from "@velnox/shared/pages/CenterPrimaryOrderSupport";
import { CenterCustomerSupportPanel } from "@velnox/shared/pages/CustomerSupportPanel";
import {
  ArrowLeft, ArrowRight, ChartNoAxesCombined, Check, ChevronDown, ChevronRight,
  CircleHelp, ClipboardList, Eye, EyeOff, Globe, LifeBuoy, Loader2, Lock,
  LogOut, PackageCheck, Search, ShieldCheck, Truck, UserRound,
} from "lucide-react";
import { useCallback, useEffect, useRef, useState, type FormEvent, type ClipboardEvent } from "react";
import { useSearchParams } from "react-router";
import "./center-portal.css";

const ORIGIN = "https://velcenter.pages.dev";
const ROLES = ["admin", "owner", "staff", "center_admin", "center_staff", "center_superadmin"] as const;
type Role = typeof ROLES[number];
type Actor = { id: string; name: string; email: string; role: Role };
type PendingLogin = { email: string; issued?: Actor };
function sameLoginActor(actor:Actor,pending:PendingLogin){
  return actor.email.trim().toLowerCase()===pending.email&&(!pending.issued||
    actor.id===pending.issued.id&&actor.role===pending.issued.role&&actor.email===pending.issued.email);
}
type Status = {
  ready: boolean;
  primary: boolean;
  overview: boolean;
  productReview: boolean;
  primaryReview: boolean;
  mediaReview: boolean;
  orderSupport: boolean;
  customerSupport: boolean;
  carrierTariffs: boolean;
};

type SectionKey = "overview" | "customer-support" | "order-support" | "carrier-tariffs" | "product-review";
const sections = [
  { id: "overview", icon: ChartNoAxesCombined, title: ["ภาพรวม", "Overview"], description: ["จำนวนบัญชี ร้านค้า สินค้า และคำสั่งซื้อ แยกข้อมูลจริงออกจากข้อมูลทดสอบ", "Account, shop, product and order counts with separate live and test data."], group: "business" },
  { id: "customer-support", icon: LifeBuoy, title: ["ช่วยเหลือลูกค้า", "Customer support"], description: ["อ่านรายละเอียดคำร้อง ตอบกลับ และปิดคำร้อง", "Read ticket details, respond and close requests."], group: "operations" },
  { id: "order-support", icon: ClipboardList, title: ["คำขอเกี่ยวกับคำสั่งซื้อ", "Order support"], description: ["ติดตามคำขอยกเลิกและคืนสินค้า โดยไม่เปลี่ยนสถานะหรือคืนเงิน", "Monitor cancellation and return requests without altering orders or refunding money."], group: "operations" },
  { id: "carrier-tariffs", icon: Truck, title: ["อัตราขนส่ง", "Carrier tariffs"], description: ["ตรวจสอบอัตราที่มีเอกสารจริง และจัดการการเปิดใช้งาน", "Inspect documented carrier rates and manage activation."], group: "operations" },
  { id: "product-review", icon: PackageCheck, title: ["ตรวจสอบสินค้า", "Product review"], description: ["ตรวจคุณสมบัติและสื่อของสินค้า ก่อนบันทึกผลอนุมัติหรือปฏิเสธ", "Check product eligibility and media before recording approval or rejection."], group: "operations" },
] as const;

const emptyStatus: Status = { ready: false, primary: false, overview: false, productReview: false, primaryReview: false, mediaReview: false, orderSupport: false, customerSupport: false, carrierTariffs: false };
function parseStatus(data: unknown): Status {
  if (!data || typeof data !== "object") return emptyStatus;
  const d = data as Record<string, unknown>;
  const ready = d.serviceConfigured === true && d.staffLogin === true;
  const primary = d.identityScope === "primary_marketplace";
  return {
    ready, primary,
    overview: ready && (!primary || d.primaryOverview === true),
    productReview: ready && d.productReview === true,
    primaryReview: d.productReviewScope === "primary_marketplace",
    mediaReview: ready && d.productMediaReview === true,
    orderSupport: ready && primary && d.orderSupport === true,
    customerSupport: ready && primary && d.customerSupport === true,
    carrierTariffs: ready && d.carrierTariffs === true,
  };
}

function parseActor(data: unknown): Actor | null {
  if (!data || typeof data !== "object") return null;
  const u = (data as Record<string, unknown>).user;
  if (!u || typeof u !== "object") return null;
  const v = u as Record<string, unknown>;
  if (typeof v.id !== "string" || !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(v.id) ||
    typeof v.email !== "string" || typeof v.name !== "string" ||
    !ROLES.includes(v.role as Role) || v.audience !== "velcenter" || v.method !== "password+totp") return null;
  return { id: v.id, name: v.name, email: v.email, role: v.role as Role };
}

async function centerRequest(route: "status" | "me" | "login" | "logout", body?: Record<string, string>, signal?: AbortSignal) {
  if (window.location.origin !== ORIGIN) throw new Error("Center origin not permitted");
  const r = await fetch("/api/center-qa/" + route, {
    method: body ? "POST" : "GET", credentials: "same-origin", cache: "no-store", redirect: "error",
    headers: { Accept: "application/json", ...(body ? { "Content-Type": "application/json" } : {}) },
    body: body ? JSON.stringify(body) : undefined, signal: signal ?? AbortSignal.timeout(15000),
  });
  const p = await r.json().catch(() => null);
  return { status: r.status, ok: r.ok && p?.success === true, data: p?.data as unknown, code: p?.error?.code };
}

function availableSections(status:Status, actor:Actor) {
  if (!canViewCenterQaOverview(actor.role)) return [];
  return sections.filter(s => ({
    "overview": status.overview,
    "customer-support": status.customerSupport,
    "order-support": status.orderSupport,
    "carrier-tariffs": status.carrierTariffs,
    "product-review": status.productReview,
  })[s.id]);
}

function LanguageSelect() {
  const { lang, setLang, t } = useLanguage();
  return <label className="flex items-center gap-1.5 text-xs text-slate-600">
    <Globe className="size-4 shrink-0" aria-hidden />
    <select aria-label={t("auth.languageSelector")} value={lang} onChange={e => setLang(e.target.value as Language)}
      className="min-h-11 max-w-[126px] rounded-squircle border bg-white px-2">
      {SUPPORTED_LANGUAGES.map(o => <option key={o.code} value={o.code}>{o.label}</option>)}
    </select>
  </label>;
}

/** A page finder, not a record search. It never queries or indexes customer data. */
function WorkspaceSearch({available,onSelect,thai}:{available:ReturnType<typeof availableSections>;onSelect:(id:SectionKey)=>void;thai:boolean}) {
  const [open,setOpen]=useState(false), [query,setQuery]=useState("");
  const trigger=useRef<HTMLButtonElement>(null), input=useRef<HTMLInputElement>(null), pending=useRef<SectionKey|null>(null);
  const tr=(a:string,b:string)=>thai?a:b;
  const normalized=query.trim().toLocaleLowerCase();
  const matches=available.filter(section=>[...section.title,...section.description,section.id].some(value=>value.toLocaleLowerCase().includes(normalized)));
  function changeOpen(value:boolean) {
    setOpen(value);
    if(!value)setQuery("");
    else pending.current=null;
  }
  function choose(id:SectionKey){pending.current=id;changeOpen(false);}
  useEffect(()=>{
    function shortcut(event:KeyboardEvent){
      if((event.ctrlKey||event.metaKey)&&event.key.toLowerCase()==="k"){
        event.preventDefault();pending.current=null;setOpen(true);
      }
    }
    window.addEventListener("keydown",shortcut);
    return()=>window.removeEventListener("keydown",shortcut);
  },[]);
  return <Dialog open={open} onOpenChange={changeOpen}>
    <DialogTrigger asChild>
      <Button ref={trigger} variant="outline" className="min-h-11 min-w-11 justify-start gap-1.5 rounded-squircle bg-white px-2 sm:px-3 text-sm text-muted-foreground lg:min-w-56" aria-label={tr("ค้นหาเมนูจัดการ","Search management pages")}>
        <Search className="size-4 shrink-0" aria-hidden/><span className="flex-1 text-left">{tr("ค้นหา","Find")}</span><kbd className="hidden rounded-squircle-xs bg-muted px-1.5 py-1 text-xs sm:inline">Ctrl K</kbd>
      </Button>
    </DialogTrigger>
    <DialogContent className="max-h-[85dvh] overflow-y-auto rounded-squircle-lg bg-card p-4 sm:p-6" onOpenAutoFocus={event=>{event.preventDefault();input.current?.focus();}} onCloseAutoFocus={event=>{event.preventDefault();const id=pending.current;pending.current=null;if(id)onSelect(id);else trigger.current?.focus();}}>
      <DialogHeader className="pr-6 text-left">
        <DialogTitle>{tr("ไปยังหน้าจัดการ","Go to a management page")}</DialogTitle>
        <DialogDescription>{tr("ค้นหาเฉพาะเมนูที่บัญชีของคุณมีสิทธิ์เปิด","Find only the pages available to your account.")}</DialogDescription>
      </DialogHeader>
      <div className="relative"><Search className="absolute left-3 top-3.5 size-4 text-slate-500" aria-hidden/><Input ref={input} autoComplete="off" className="min-h-11 rounded-squircle pl-9" aria-label={tr("พิมพ์ชื่อเมนู","Type a page name")} placeholder={tr("เช่น คำสั่งซื้อ","e.g. Orders")} value={query} onChange={event=>setQuery(event.target.value)} onKeyDown={event=>{if(event.key==="Enter"&&matches.length===1){event.preventDefault();choose(matches[0].id);}}}/></div>
      <ul className="max-h-[50dvh] overflow-y-auto space-y-1">
        {matches.map(section=><li key={section.id}><Button type="button" variant="ghost" className="w-full min-h-12 h-auto items-start justify-start gap-3 rounded-squircle p-2.5 text-left whitespace-normal" onClick={()=>choose(section.id)}><section.icon className="mt-0.5 size-5 shrink-0 text-brand-strong" aria-hidden/><span className="min-w-0 flex-1"><span className="block font-semibold">{section.title[thai?0:1]}</span><span className="mt-0.5 block text-xs font-normal leading-5 text-slate-500">{section.description[thai?0:1]}</span></span><ChevronRight className="mt-1 size-4 shrink-0 text-slate-400" aria-hidden/></Button></li>)}
      </ul>
      {!matches.length&&<p role="status" className="rounded-squircle bg-muted p-3 text-sm text-muted-foreground">{tr("ไม่พบเมนูที่ได้รับสิทธิ์","No matching accessible pages.")}</p>}
    </DialogContent>
  </Dialog>;
}

/** This is a host-local workspace backed by the existing gateway. No credentials,
 * capability decisions, MFA secrets or session identifiers are stored client-side. */
export default function CenterPortal() {
  const { lang, t } = useLanguage();
  const thai = lang === "th", tr = (a: string, b: string) => thai ? a : b;
  const [status, setStatus] = useState<Status>(emptyStatus);
  const [actor, setActor] = useState<Actor|null>(null);
  const [loading, setLoading] = useState(true);
  const [reload, setReload] = useState(0);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [totp, setTotp] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [overviewRevision, setOverviewRevision] = useState(0);
  const [sessionNotice,setSessionNotice] = useState<"expired"|"signedOut"|null>(null);
  const [pendingLogin,setPendingLogin] = useState<PendingLogin|null>(null);
  const loginPassword=useRef<HTMLInputElement>(null);
  const inFlight = useRef(false);
  const [params, setParams] = useSearchParams();
  const unavailable = tr("ระบบเข้าสู่ระบบ VelCenter ยังไม่พร้อม กรุณาลองใหม่หรือติดต่อผู้ดูแลระบบ", "VelCenter sign-in is temporarily unavailable. Try again or contact your administrator.");
  const clearActor = useCallback(() => {
    setActor(null); setPassword(""); setTotp("");setShowPassword(false);setPendingLogin(null);
    setError("");
  }, []);
  const expired = useCallback(() => {
    clearActor();setSessionNotice("expired");
  }, [clearActor]);
  useEffect(() => {
    let active=true;
    const ctrl=new AbortController();
    const timer=setTimeout(()=>ctrl.abort(),15000);
    setLoading(true); setActor(null); setStatus(emptyStatus); setError("");
    (async () => {
      try {
        const r = await centerRequest("status", undefined, ctrl.signal);
        if (!active || !r.ok) return;
        const next = parseStatus(r.data);
        setStatus(next);
        if (!next.ready) return;
        const me = await centerRequest("me", undefined, ctrl.signal);
        if (active && me.ok) setActor(parseActor(me.data));
      } catch { /* Ready remains false if status failed; no session on failure. */ }
      finally { if (active) setLoading(false); clearTimeout(timer); }
    })();
    return () => {active=false;clearTimeout(timer);ctrl.abort();};
  }, [reload]);

  // Revalidate host-only session and permission gates when the operator
  // returns to the tab; an expired or replaced actor cannot retain workspace data.
  useEffect(() => {
    if (!actor || !status.ready) return;
    let active=true, checking=false;
    let ctrl: AbortController | null=null;
    const check=async()=>{
      if (!active||checking||inFlight.current||document.visibilityState!=="visible") return;
      checking=true;ctrl=new AbortController();
      const timer=setTimeout(()=>ctrl?.abort(),15000);
      try {
        const readiness=await centerRequest("status",undefined,ctrl.signal);
        if(!active||inFlight.current)return;
        if(!readiness.ok){expired();setStatus(emptyStatus);return;}
        const next=parseStatus(readiness.data);
        if(!next.ready){setStatus(next);expired();return;}
        const me=await centerRequest("me",undefined,ctrl.signal);
        if(!active||inFlight.current)return;
        const verified=me.ok?parseActor(me.data):null;
        if(!verified||verified.id!==actor.id||verified.role!==actor.role){expired();return;}
        // Update capability visibility only after confirming the same MFA actor.
        setStatus(next);
      }catch{if(active&&!inFlight.current){expired();setStatus(emptyStatus);}}
      finally{clearTimeout(timer);checking=false;}
    };
    const onVisible=()=>{if(document.visibilityState==="visible")void check();};
    window.addEventListener("focus",onVisible);
    document.addEventListener("visibilitychange",onVisible);
    const poll=window.setInterval(()=>void check(),60000);
    return()=>{active=false;ctrl?.abort();window.clearInterval(poll);window.removeEventListener("focus",onVisible);document.removeEventListener("visibilitychange",onVisible);};
  },[actor,status.ready,expired]);

  const available=actor?availableSections(status,actor):[];
  // Keep safe deep-links through the previous protected entry-point's returnTo.
  let requested=params.get("tab");
  if (!requested) {
    const returnTo=params.get("returnTo");
    if (returnTo?.startsWith("/?")) requested=new URLSearchParams(returnTo.slice(2)).get("tab");
  }
  if (requested==="orders") requested="order-support";
  const active=available.find(s=>s.id===requested)??available[0];
  const unavailableSection=!!requested&&!available.some(s=>s.id===requested);
  const currentKey=active?.id;
  const focusTarget=useRef<SectionKey|null>(null);
  const focusSection=(id:SectionKey)=>{
    const node=document.getElementById("center-"+id);
    node?.focus({preventScroll:true});
    node?.scrollIntoView({block:"start"});
  };
  useEffect(()=>{
    if(currentKey&&focusTarget.current===currentKey){focusTarget.current=null;focusSection(currentKey);}
  },[currentKey]);
  function selectSection(id:SectionKey) {
    if(!available.some(section=>section.id===id))return;
    if(currentKey===id){focusSection(id);if(params.get("tab")===id&&!params.has("returnTo"))return;}
    else focusTarget.current=id;
    setParams(previous=>{const next=new URLSearchParams(previous);next.set("tab",id);next.delete("returnTo");return next;});
  }

  function errorText(response: { status: number; code?: string }) {
    if (response.status === 429 || response.code === "RATE_LIMITED") return t("auth.rateLimited");
    if (response.status === 400 || response.status === 415) return tr("ข้อมูลเข้าสู่ระบบไม่ถูกต้อง", "Invalid sign-in details.");
    if (response.status === 401||response.status === 403) return tr("ไม่สามารถยืนยันบัญชีได้ ตรวจอีเมล รหัสผ่าน และรหัส Authenticator 6 หลักปัจจุบัน","Could not verify sign-in. Check the email, password and current six-digit authenticator code.");
    return unavailable;
  }

  const valid = email.trim().length > 0 && password.length >= 8 && password.length <= 128 && /^\d{6}$/.test(totp);
  const unconfirmed=tr("ผลการเข้าสู่ระบบยังไม่ยืนยัน ตรวจสถานะเซสชันก่อนส่งรหัสใหม่","Sign-in result is not confirmed. Check the session before submitting a new code.");
  function holdLogin(pending:PendingLogin){
    setPendingLogin(pending);setError(unconfirmed);
  }
  function finishLogin(confirmed:Actor) {
    setActor(confirmed);setSessionNotice(null);setPendingLogin(null);setError("");
  }
  function freshLogin() {
    setPendingLogin(null);setPassword("");setTotp("");setShowPassword(false);
    setError(tr("กรอกรหัสผ่านและรหัส Authenticator ใหม่เพื่อเข้าสู่ระบบ","Enter your password and a fresh authenticator code to sign in."));
    requestAnimationFrame(()=>loginPassword.current?.focus({preventScroll:true}));
  }
  async function login(e: FormEvent) {
    e.preventDefault();
    if (!status.ready || !valid || inFlight.current || actor || pendingLogin) return;
    const expected:PendingLogin={email:email.trim().toLowerCase()};
    inFlight.current=true;setBusy(true);setError("");
    try {
      const r=await centerRequest("login",{email:expected.email,password,totp});
      if (!r.ok) {
        // A network/service failure or a malformed 2xx can occur after the
        // server created the cookie and consumed the MFA code. Never repeat
        // that login automatically or imply the previous write failed.
        if(r.status>=500||r.status>=200&&r.status<300)holdLogin(expected);
        else setError(errorText(r));
        return;
      }
      const issued=parseActor(r.data);
      if(issued)expected.issued=issued;
      if(!issued||!sameLoginActor(issued,expected)){holdLogin(expected);return;}
      // Bind the host-only cookie readback to the actor returned by this
      // particular login, as well as to the email the operator submitted.
      const me=await centerRequest("me");
      const confirmed=me.ok?parseActor(me.data):null;
      if (!confirmed||!sameLoginActor(confirmed,expected)) {holdLogin(expected);return;}
      finishLogin(confirmed);
    } catch {holdLogin(expected);}
    finally {setPassword("");setTotp("");setShowPassword(false);setBusy(false);inFlight.current=false;}
  }
  async function checkPendingLogin(){
    if(!pendingLogin||actor||inFlight.current)return;
    const expected=pendingLogin;
    inFlight.current=true;setBusy(true);setError("");
    try{
      const me=await centerRequest("me");
      if(me.status===401||me.status===403){freshLogin();return;}
      const confirmed=me.ok?parseActor(me.data):null;
      if(confirmed&&sameLoginActor(confirmed,expected)){finishLogin(confirmed);return;}
      if(confirmed){
        // Another tab may have changed the signed-in staff account. Do not
        // display that account's data under the submitted identity.
        setPendingLogin(null);
        setError(tr("เซสชันไม่ตรงกับบัญชีที่พยายามเข้าสู่ระบบ กรุณาเข้าสู่ระบบใหม่ด้วยบัญชีที่ถูกต้อง","The current session does not match the account submitted. Sign in again with the correct account."));
      }else setError(unconfirmed);
    }catch{setError(unconfirmed);}
    finally{setBusy(false);inFlight.current=false;}
  }
  function pasteOtp(e:ClipboardEvent<HTMLInputElement>){
    e.preventDefault();const value=pastedCenterTotp(e.clipboardData.getData("text"));
    if(value===null){setTotp("");setError(tr("กรุณาวางรหัส 6 หลักจาก Authenticator เท่านั้น","Paste exactly six authenticator digits."));return;}
    setTotp(value);setError("");
  }
  async function logout() {
    if (inFlight.current) return;
    inFlight.current=true;setBusy(true);setError("");
    try {
      const r=await centerRequest("logout",{});
      const me=await centerRequest("me");
      if (me.status===401||me.status===403) {clearActor();setSessionNotice("signedOut");setEmail("");return;}
      const verified=me.ok?parseActor(me.data):null;
      if(!verified||verified.id!==actor?.id||verified.role!==actor?.role){expired();}
      setError(r.ok?unavailable:errorText(r));
    } catch {expired();setStatus(emptyStatus);setError(unavailable);}
    finally {setBusy(false);inFlight.current=false;}
  }

  if (!actor || loading) return <main className="min-h-[100dvh] bg-background px-3 py-5 sm:p-8 flex items-center justify-center">
      <div className="w-full max-w-5xl grid overflow-hidden rounded-squircle-lg border bg-white shadow-float lg:grid-cols-[0.95fr_1.05fr]">
        <aside className="hidden min-w-0 flex-col justify-between bg-primary text-white p-10 lg:flex">
          <div><Logo tone="light"/><p className="mt-2 text-xs font-semibold uppercase tracking-widest text-brand-light">VelCenter</p>
            <h1 className="mt-12 text-3xl font-semibold leading-snug">{tr("พื้นที่ทำงานสำหรับบริษัท","The company workspace")}</h1>
            <p className="mt-4 text-sm leading-6 text-slate-300">{tr("จัดการตลาด คำร้องผู้ซื้อ และการดำเนินงานจากบัญชีที่ได้รับอนุญาต","Manage marketplace operations and customer requests through an authorized account.")}</p>
            <ul className="mt-8 space-y-4 text-sm">
              {[[ShieldCheck,tr("บัญชีและสิทธิ์แยกจากผู้ซื้อ","Separate staff access")],[Lock,tr("ใช้รหัสยืนยันสองขั้นตอน","Authenticator verification")],[ChartNoAxesCombined,tr("อ่านข้อมูลตามสิทธิ์ของบัญชี","Role-scoped marketplace data")]].map(([Icon,label]) => {
                const Mark=Icon as typeof Lock;
                return <li key={String(label)} className="flex items-center gap-3"><Mark className="size-5 shrink-0 text-brand-light" aria-hidden/>{String(label)}</li>;
              })}
            </ul>
          </div>
          <p className="mt-12 text-xs text-slate-400">{tr("ระบบภายในบริษัท Velnox","Velnox internal operations")}</p>
        </aside>
        <div className="min-w-0 px-5 pb-8 pt-5 sm:px-12 lg:py-10">
          <div className="flex flex-wrap items-center justify-between gap-x-1 gap-y-2">
            <a href="https://velshop.pages.dev/" className="flex min-h-11 items-center gap-1.5 rounded-squircle text-xs text-slate-500 hover:text-slate-900"><ArrowLeft className="size-4"/>{t("auth.back")}</a>
            <LanguageSelect/>
          </div>
          <div className="my-6 flex items-center gap-2 lg:hidden"><Logo/><span className="text-sm font-medium text-slate-500">VelCenter</span></div>
          <div className="mt-4 mb-5">
            <h2 className="text-xl font-bold tracking-tight">{t("auth.centerLoginTitle")}</h2>
            <p className="mt-2 text-sm leading-6 text-slate-500">{t("auth.centerLoginDesc")}</p>
          </div>
          {loading?<div role="status" className="flex items-center gap-2 py-5 text-sm text-slate-500"><Loader2 className="size-5 animate-spin"/>{tr("กำลังตรวจสอบระบบ","Checking service")}</div>:
            <form className="grid gap-4" onSubmit={login}>
              {sessionNotice&&<p role="status" className="rounded-squircle border bg-slate-50 p-3 text-sm text-slate-700">{sessionNotice==="expired"?tr("เซสชันหมดอายุหรือสิทธิ์เปลี่ยนแปลง กรุณาเข้าสู่ระบบอีกครั้ง","Your session ended or access changed. Sign in again."):tr("ออกจากระบบแล้ว","Signed out.")}</p>}
              {!status.ready&&<div role="status" className="rounded-squircle border bg-slate-50 p-3 text-sm">{unavailable}<Button type="button" variant="outline" className="mt-3 min-h-11 w-full rounded-squircle" onClick={()=>setReload(n=>n+1)}>{tr("ลองใหม่","Try again")}</Button></div>}
              {pendingLogin&&<div className="grid gap-2 rounded-squircle border bg-amber-50 p-3 text-sm text-amber-900">
                <p>{tr("หากเซสชันถูกสร้างแล้ว ไม่ต้องใช้รหัส 6 หลักซ้ำ","If a session was created, you do not need to reuse the six-digit code.")}</p>
                <Button type="button" variant="outline" className="min-h-11 h-auto whitespace-normal" disabled={busy} onClick={()=>void checkPendingLogin()}>{busy?<Loader2 className="size-4 animate-spin" aria-hidden/>:null}{tr("ตรวจสถานะการเข้าสู่ระบบ","Check sign-in status")}</Button>
                <Button type="button" variant="ghost" className="min-h-11 h-auto whitespace-normal" disabled={busy} onClick={freshLogin}>{tr("ใช้รหัสใหม่เพื่อเข้าสู่ระบบ","Use a fresh code to sign in")}</Button>
              </div>}
              <label className="grid gap-1.5 text-sm font-medium">{tr("อีเมล","Email")}<Input type="email" aria-label={tr("อีเมล","Email")} autoComplete="username" required disabled={!status.ready||busy||!!pendingLogin} value={email} onChange={e=>setEmail(e.target.value)} className="min-h-11 rounded-squircle"/></label>
              <label className="grid gap-1.5 text-sm font-medium">{tr("รหัสผ่าน","Password")}
                <span className="relative"><Input ref={loginPassword} type={showPassword?"text":"password"} aria-label={tr("รหัสผ่าน","Password")} autoComplete="current-password" required minLength={8} maxLength={128} disabled={!status.ready||busy||!!pendingLogin} value={password} onChange={e=>setPassword(e.target.value)} className="min-h-11 rounded-squircle pr-12"/>
                <button type="button" className="absolute inset-y-0 right-0 flex w-11 items-center justify-center text-slate-500" disabled={!status.ready||busy||!!pendingLogin} aria-label={tr("แสดงหรือซ่อนรหัสผ่าน","Show or hide password")} aria-pressed={showPassword} onClick={()=>setShowPassword(v=>!v)}>{showPassword?<EyeOff className="size-4"/>:<Eye className="size-4"/>}</button></span>
              </label>
              <label className="grid gap-1.5 text-sm font-medium">{tr("รหัสแอปยืนยันตัวตน 6 หลัก","Six-digit authenticator code")}<Input type="text" inputMode="numeric" pattern="[0-9]{6}" maxLength={6} autoComplete="one-time-code" aria-label={tr("รหัสแอปยืนยันตัวตน 6 หลัก","Six-digit authenticator code")} required disabled={!status.ready||busy||!!pendingLogin} value={totp} onChange={e=>setTotp(e.target.value.replace(/\D/g,""))} onPaste={pasteOtp} className="min-h-11 rounded-squircle tracking-[.25em]"/>
                <span className="font-normal text-xs leading-5 text-slate-500">{tr("กรอกรหัสปัจจุบันจากบัญชี VelCenter ในแอป Authenticator ของคุณ","Enter the current code for your VelCenter account in your authenticator app.")}</span>
              </label>
              <details className="rounded-squircle border bg-white px-3 py-1">
                <summary className="min-h-11 flex cursor-pointer items-center justify-between gap-2 text-sm font-medium">{tr("มีปัญหากับรหัส Authenticator?","Authenticator code not working?")}<ChevronDown className="size-4 shrink-0" aria-hidden/></summary>
                <ul className="list-disc space-y-1 pb-3 pl-4 text-xs leading-5 text-muted-foreground">
                  <li>{tr("เลือกบัญชี VelCenter เดิมในแอป Authenticator และใช้คีย์/อัลกอริทึมที่ตั้งไว้ตอนสร้างบัญชี","Choose the existing VelCenter entry with the key and algorithm used at setup.")}</li>
                  <li>{tr("เปิดวันที่และเวลาอัตโนมัติบนโทรศัพท์ แล้วรอรหัส 6 หลักชุดใหม่ก่อนลอง","Enable automatic date and time, then wait for a fresh six-digit code.")}</li>
                  <li>{tr("หากทำโทรศัพท์หรือคีย์หาย ให้ติดต่อผู้ดูแลบัญชี ไม่ต้องส่งรหัสหรือคีย์ให้ผู้อื่น","If you lost your phone or key, contact your account administrator. Never share codes or keys.")}</li>
                </ul>
              </details>
              {error&&<p role="alert" className="rounded-squircle bg-red-50 p-3 text-sm text-red-700">{error}</p>}
              <Button type="submit" disabled={!status.ready||busy||!!pendingLogin||!valid} className="min-h-11 rounded-squircle bg-primary text-white">{busy?<Loader2 className="size-4 animate-spin"/>:<Lock className="size-4"/>}{tr("เข้าสู่ระบบ","Sign in")}</Button>
            </form>}
        </div>
      </div>
    </main>;

  const panelProps={role:actor.role,sessionId:actor.id,thai,onExpired:expired};
  const roleLabel=actor.role==="owner"||actor.role==="center_superadmin"?tr("เจ้าของระบบ","Owner"):actor.role==="admin"||actor.role==="center_admin"?tr("ผู้ดูแลระบบ","Administrator"):tr("พนักงาน","Staff");

  return <div className="center-workspace min-h-[100dvh] bg-background">
    <header className="sticky top-0 z-30 border-b bg-white">
      <div className="mx-auto max-w-[1600px] min-w-0 flex flex-wrap items-center justify-between gap-2 px-3 py-2 sm:px-6 min-h-16">
        <div className="flex min-w-0 flex-wrap items-center gap-2 sm:gap-3"><Logo/><span className="h-5 w-px bg-border" aria-hidden/><span className="text-sm font-semibold text-slate-700">VelCenter</span></div>
        <div className="flex min-w-0 items-center flex-wrap gap-2 sm:gap-3">
          {available.length>0&&<WorkspaceSearch key={actor.id} available={available} onSelect={selectSection} thai={thai}/>}
          <span className="hidden items-center gap-1.5 text-xs font-medium text-emerald-800 sm:flex"><ShieldCheck className="size-4"/>{tr("ยืนยันเซสชันจริงแล้ว","Live session verified")}</span>
          <LanguageSelect/>
          <Button variant="outline" className="min-h-11 min-w-11 rounded-squircle px-2 sm:px-3" disabled={busy} onClick={()=>void logout()} aria-label={tr("ออกจากระบบ","Sign out")}>{busy?<Loader2 className="size-4 animate-spin"/>:<LogOut className="size-4"/>}<span className="hidden sm:inline">{tr("ออกจากระบบ","Sign out")}</span></Button>
        </div>
      </div>
    </header>
    <div className="mx-auto max-w-[1600px] grid min-w-0 lg:grid-cols-[248px_minmax(0,1fr)]">
      <aside className="border-b bg-white px-3 py-3 lg:sticky lg:top-16 lg:self-start lg:max-h-[calc(100dvh-64px)] lg:overflow-y-auto lg:min-h-[calc(100dvh-64px)] lg:border-r lg:border-b-0 lg:px-4 lg:py-6">
        <div className="rounded-squircle border bg-slate-50 p-3 mb-4">
          <div className="flex gap-2 items-center"><span className="grid size-9 shrink-0 place-items-center rounded-squircle border bg-white"><UserRound className="size-4 text-brand-strong"/></span><div className="min-w-0"><p className="font-semibold text-sm break-words">{actor.name||roleLabel}</p><p className="text-xs text-slate-500 break-all">{actor.email}</p></div></div>
          <div className="mt-3 flex flex-wrap items-center gap-1.5"><span className="rounded-squircle-xs bg-white border px-2 py-1 text-xs font-medium">{roleLabel}</span><span className="flex items-center gap-1 rounded-squircle-xs bg-accent px-2 py-1 text-xs font-medium text-emerald-800"><ShieldCheck className="size-3.5"/>MFA</span></div>
          <p className="mt-2 text-xs text-slate-600">{tr("สิทธิ์","Role")}: {actor.role}</p>
          <p className="mt-2 flex items-center justify-between gap-2 text-sm"><span>{tr("ส่วนงานที่ใช้งานได้","Available workspaces")}</span><strong className="tabular-nums text-brand-strong">{available.length}</strong></p>
        </div>
        {available.length>0&&<nav aria-label={tr("เมนูจัดการบริษัท","Company management navigation")} className="grid grid-cols-2 gap-1.5 sm:flex sm:flex-wrap lg:flex-col">
          {(["business","operations"] as const).map(group=>{
            const items=available.filter(section=>section.group===group);
            if(!items.length)return null;
            return <div key={group} className="contents lg:block lg:mb-4">
              <p className="hidden lg:block px-2 mb-2 text-xs font-semibold text-slate-600">{group==="business"?tr("ภาพรวมธุรกิจ","Business"):tr("การปฏิบัติงาน","Operations")}</p>
              {items.map(section=><button key={section.id} type="button" aria-current={currentKey===section.id?"page":undefined} onClick={()=>selectSection(section.id)} className={"flex min-h-11 min-w-0 items-center gap-1.5 rounded-squircle px-2 py-2 text-left text-xs sm:text-sm lg:gap-2 lg:px-3 font-medium transition-colors focus-visible:outline-brand focus-visible:outline-2 lg:w-full lg:mb-1 "+(currentKey===section.id?"bg-accent text-emerald-900 ring-1 ring-inset ring-emerald-200":"text-slate-600 hover:bg-slate-100")}><section.icon className="size-[18px] shrink-0" aria-hidden/><span className="min-w-0 flex-1">{section.title[thai?0:1]}</span><ChevronRight className="hidden size-4 shrink-0 lg:block" aria-hidden/></button>)}
            </div>;
          })}
        </nav>}
        <details className="mt-4 rounded-squircle border p-3">
          <summary className="flex cursor-pointer min-h-11 list-none items-center gap-2 text-sm font-medium text-slate-700"><CircleHelp className="size-4 text-slate-500"/>{tr("ขอบเขตการเข้าถึง","Access scope")}<ChevronDown className="size-4 ml-auto"/></summary>
          <p className="mt-2 text-xs leading-5 text-slate-500">{status.primary?tr("ข้อมูลจากตลาดจริง เฉพาะสิทธิ์ที่เปิดใช้งาน","Primary marketplace data, enabled permissions only."):tr("ข้อมูลทดสอบก่อนเปิดตัวเท่านั้น","Synthetic prelaunch data only.")}</p>
          <ul className="mt-2 space-y-2 text-xs">{sections.map(section=><li key={section.id} className="flex min-w-0 items-start gap-2 justify-between"><span className="min-w-0 break-words">{section.title[thai?0:1]}</span><span className={available.some(a=>a.id===section.id)?"text-emerald-800":"text-slate-500"}>{available.some(a=>a.id===section.id)?tr("เปิดใช้","Enabled"):tr("ยังไม่เปิด","Unavailable")}</span></li>)}</ul>
        </details>
      </aside>
      <main className="min-w-0 px-3 py-5 sm:px-6 lg:px-8 lg:py-7">
        <p className="flex items-center gap-2 text-xs font-medium text-slate-500">VelCenter <ChevronRight className="size-3.5" aria-hidden/>{active?.title[thai?0:1]??tr("บัญชี","Account")}</p>
        <div className="mt-3 mb-5 flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <h1 className="text-2xl font-bold tracking-tight">{active?.title[thai?0:1]??tr("ศูนย์จัดการ VelCenter","VelCenter management")}</h1>
            <p className="mt-2 max-w-3xl text-sm leading-6 text-slate-600">{active?.description[thai?0:1]??tr("บัญชีนี้ยังไม่มีสิทธิ์เข้าถึงฟังก์ชันจัดการที่เปิดใช้งาน","There are no provisioned management capabilities for this account.")}</p>
          </div>
          <span className="inline-flex items-center gap-1.5 rounded-squircle-xs bg-accent px-2.5 py-1 text-xs font-medium text-emerald-800"><Check className="size-3.5"/>{tr("ยืนยันเซสชันจริงแล้ว","Live session verified")}</span>
        </div>
        {unavailableSection&&<p role="status" className="mb-4 rounded-squircle border bg-amber-50 px-4 py-3 text-sm text-amber-900">{tr("ส่วนงานที่เปิดจากลิงก์ยังไม่พร้อมสำหรับบัญชีนี้ แสดงส่วนงานที่ได้รับสิทธิ์แทน","The requested workspace is not available for this account. Showing an accessible workspace instead.")}</p>}
        {error&&<p role="alert" className="mb-4 rounded-squircle bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p>}
        {currentKey==="overview"&&available.length>1&&<section className="hidden lg:block mb-6" aria-label={tr("ไปยังงานที่ได้รับสิทธิ์","Available workflows")}>
          <h2 className="mb-3 text-base font-semibold">{tr("ไปยังงานที่ได้รับสิทธิ์","Available workflows")}</h2>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">{available.filter(section=>section.id!=="overview").map(section=><button key={section.id} type="button" onClick={()=>selectSection(section.id)} className="flex gap-3 min-h-24 min-w-0 rounded-squircle border bg-white p-4 text-left hover:border-emerald-300 hover:shadow-soft focus-visible:outline-brand focus-visible:outline-2"><span className="grid size-10 shrink-0 place-items-center rounded-squircle bg-accent"><section.icon className="size-5 text-brand-strong"/></span><span className="min-w-0 flex-1"><span className="block text-sm font-semibold">{section.title[thai?0:1]}</span><span className="mt-1 block text-xs leading-5 text-slate-500">{section.description[thai?0:1]}</span></span><ArrowRight className="size-4 shrink-0 text-slate-400"/></button>)}</div>
        </section>}
        <div id={currentKey?"center-"+currentKey:"center-account"} tabIndex={-1} className="scroll-mt-36 sm:scroll-mt-[88px] min-w-0 focus-visible:outline-brand focus-visible:outline-2">
          {currentKey==="overview"&&<CenterQaOverviewPanel {...panelProps} primary={status.primary} onProductReview={available.some(section=>section.id==="product-review")?()=>selectSection("product-review"):undefined} key={actor.id+":"+overviewRevision}/>}
          {currentKey==="customer-support"&&<CenterCustomerSupportPanel {...panelProps} key={actor.id}/>}
          {currentKey==="order-support"&&<CenterPrimaryOrderSupport {...panelProps} key={actor.id}/>}
          {currentKey==="carrier-tariffs"&&<CenterPrimaryCarrierTariffs {...panelProps} key={actor.id}/>}
          {currentKey==="product-review"&&<CenterQaProductReview {...panelProps} key={actor.id} primary={status.primaryReview} mediaReview={status.mediaReview} onChanged={()=>setOverviewRevision(n=>n+1)}/>}
          {!currentKey&&<div className="rounded-squircle border bg-white p-5"><ShieldCheck className="size-6 text-brand-strong"/><h2 className="mt-3 text-base font-semibold">{tr("บัญชีพร้อมใช้งาน","Account is active")}</h2><p className="mt-1 text-sm text-slate-600">{tr("ฟังก์ชันจัดการจะแสดงเมื่อเปิดใช้งานและคุณได้รับสิทธิ์","Management modules appear when enabled and granted to your account.")}</p></div>}
        </div>
        <p className="mt-6 flex gap-2 text-xs leading-5 text-slate-500"><ShieldCheck className="size-4 shrink-0"/>{tr("แสดงเฉพาะฟังก์ชันที่เปิดใช้งานและได้รับสิทธิ์ การจัดการระบบส่วนอื่นยังไม่เปิด","Only provisioned capabilities are available. Other management functions are not yet enabled.")}</p>
      </main>
    </div>
  </div>;
}
