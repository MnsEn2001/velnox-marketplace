import {safePrimaryBuyerReturn,takePrimaryBuyerSocialReturn} from "@velnox/shared/lib/primary-auth-return";
import {PrimarySocialButtons} from "@velnox/shared/components/PrimarySocialButtons";
import { Button } from "@velnox/shared/components/ui/button";
import ProvisionalSellerAuth from "./ProvisionalSellerAuth";
import ProvisionalSellerEnroll from "./ProvisionalSellerEnroll";
import CenterOwnerEnrollment from "./CenterOwnerEnrollment";
import PortalQaAuth, { portalQaKind } from "./PortalQaAuth";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@velnox/shared/components/ui/card";
import { Input } from "@velnox/shared/components/ui/input";
import { Label } from "@velnox/shared/components/ui/label";
import { Separator } from "@velnox/shared/components/ui/separator";

import { Logo } from "@velnox/shared/components/Logo";
import { SITE_URLS, authBaseUrl as apiBaseUrl, apiUrl, firstPartyAuth, qaAuthOnly, buyerQaCommerce } from "@velnox/shared/lib/sites";
import {
  SUPPORTED_LANGUAGES,
  languageLabel,
  useLanguage,
  type Language,
} from "@velnox/shared/lib/i18n";
import { useAuth } from "@velnox/shared/hooks/use-auth";
import { getStoredAccessToken, refetchCurrentUser } from "@velnox/shared/lib/api-client";
import { publicOnly } from "@velnox/shared/lib/public-catalog";
import { credentialErrorKey, EMAIL_VERIFICATION_CODE, parseAuthReadiness, unavailableAuth } from "@velnox/shared/lib/auth-readiness";
import {
  GOOGLE_AUTH_START_KEY,
  classifyGoogleError,
  recentGoogleAuthStart,
  type GoogleAuthErrorKind,
} from "@velnox/shared/lib/auth-flow";
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeft,
  Check,
  Eye,
  EyeOff,
  Globe,
  Loader2,
  Lock,
  Mail,
  MessageCircle,
} from "lucide-react";
import { Suspense, useCallback, useEffect, useRef, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router";
import { provisionalPrefix, provisionalAvailable, provisionalUser, registrationAccepted, type ProvisionalUser } from "@velnox/shared/lib/provisional-auth";
import { useTurnstile } from "@velnox/shared/hooks/use-turnstile";
import {TurnstileStatus} from "@velnox/shared/components/TurnstileStatus";

/** Which of the 3 SEPARATE apps this auth page is running inside. */
function currentSite(): "velshop" | "velseller" | "velcenter" {
  const host = window.location.hostname;
  // Production domains (Vercel preview + custom domains)
  if (/seller/i.test(host)) return "velseller";
  if (/center/i.test(host)) return "velcenter";
  // Path-based detection (legacy portal and local dev with basenames)
  const path = window.location.pathname;
  if (path.startsWith("/velseller") || path.startsWith("/seller")) return "velseller";
  if (path.startsWith("/velcenter") || path.startsWith("/center")) return "velcenter";
  return "velshop";
}

/**
 * Where to land after sign-in when no explicit returnTo was requested.
 * The 3 sites are separate apps, so cross-site homes are real entry URLs
 * (full page load) while in-app homes stay client-side routes.
 */
function roleHome(role: string | undefined): string {
  const isCenterRole = role === "owner" || role === "admin" || role === "staff";
  const site = currentSite();

  // velcenter: the company dashboard lives at the site root.
  if (site === "velcenter") return "/";
  // velseller: merchants land on their goals dashboard; company staff go to velcenter.
  if (site === "velseller") return isCenterRole ? SITE_URLS.velcenter : "/seller/goals";
  // velshop (and the portal): customers stay in the shop; send merchants and
  // company staff to the site that matches their role. The shop's own routes
  // live at the domain root (standalone deploy), so the home is "/".
  if (isCenterRole) return SITE_URLS.velcenter;
  if (role === "seller") return SITE_URLS.velseller;
  return "/";
}

/**
 * Official Google "G" logo (brand colors) — the sign-in button must carry
 * Google's own branding per Google's brand guidelines.
 */
function GoogleIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden="true" focusable="false">
      <path
        fill="#4285F4"
        d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92a5.06 5.06 0 0 1-2.2 3.32v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.1Z"
      />
      <path
        fill="#34A853"
        d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84A11 11 0 0 0 12 23Z"
      />
      <path
        fill="#FBBC05"
        d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18a11 11 0 0 0 0 9.87l3.66-2.85Z"
      />
      <path
        fill="#EA4335"
        d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15A11 11 0 0 0 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53Z"
      />
    </svg>
  );
}

/**
 * User-facing copy for every Google sign-in error kind. Only safe, friendly
 * messages — never request ids, env-var names, OAuth secrets, provider
 * responses or stack traces.
 */
const ERROR_MESSAGE_KEYS: Record<GoogleAuthErrorKind, string> = {
  cancelled: "auth.googleCancelled",
  network: "auth.networkError",
  generic: "auth.googleError",
};

/**
 * Map a server Turnstile/preauth failure code to the message the customer
 * should read.
 *
 * The previous code turned EVERY rejection into "please complete the bot
 * verification first", including the cases where the challenge had already
 * been solved and the SERVER refused it (missing secret, wrong hostname,
 * nonce store unavailable). That message blamed the customer for a
 * configuration or infrastructure fault.
 */
const TURNSTILE_MESSAGE_KEYS: Record<string, string> = {
  TURNSTILE_REQUIRED: "auth.turnstile.required",
  TURNSTILE_INVALID: "auth.turnstile.error",
  TURNSTILE_EXPIRED: "auth.turnstile.expired",
  TURNSTILE_REPLAYED: "auth.turnstile.expired",
  TURNSTILE_HOSTNAME_MISMATCH: "auth.turnstile.wrongSite",
  BOT_VERIFICATION_FAILED: "auth.turnstile.error",
  TURNSTILE_ACTION_MISMATCH: "auth.turnstile.wrongSite",
  TURNSTILE_TIMEOUT: "auth.turnstile.networkError",
  TURNSTILE_UNAVAILABLE: "auth.turnstile.networkError",
  TURNSTILE_NOT_CONFIGURED: "auth.turnstile.notConfigured",
  PREAUTH_NOT_CONFIGURED: "auth.turnstile.notConfigured",
  PREAUTH_STORE_UNAVAILABLE: "auth.turnstile.notConfigured",
  PREAUTH_FAILED: "auth.turnstile.notConfigured",
};

function turnstileMessageKey(code: string | undefined): string | null {
  return code ? TURNSTILE_MESSAGE_KEYS[code] ?? null : null;
}

function Auth() {
  const { t, lang, setLang } = useLanguage();
  const { isLoading: authLoading, isAuthenticated, user, signIn } = useAuth();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const returnTo = searchParams.get("returnTo");
  const provisional = typeof window !== "undefined" && window.location.origin === "https://velshop.pages.dev" && searchParams.get("qa") !== "1";
  const qaPilot=!provisional&&qaAuthOnly&&(searchParams.get("qa")==="1"||buyerQaCommerce);
  const [provisionalEnabled,setProvisionalEnabled]=useState(false);
  const [primaryMarketplace,setPrimaryMarketplace]=useState(false);
  const [provisionalSession,setProvisionalSession]=useState<ProvisionalUser|null>(null);
  const [provisionalSessionLoading,setProvisionalSessionLoading]=useState(provisional);
  const [provisionalNotice,setProvisionalNotice]=useState(false);
  async function readProvisionalSession(signal?:AbortSignal){
    const r=await fetch(provisionalPrefix+"/me",{credentials:"same-origin",cache:"no-store",redirect:"error",signal});
    return r.ok?provisionalUser(await r.json()):null;
  }
  useEffect(()=>{
    if(!provisional){setProvisionalSession(null);setProvisionalSessionLoading(false);return;}
    const controller=new AbortController();
    const timer=setTimeout(()=>{controller.abort();setProvisionalSessionLoading(false);},10000);
    setProvisionalSessionLoading(true);
    readProvisionalSession(controller.signal).then(u=>{if(!controller.signal.aborted)setProvisionalSession(u);})
      .catch(()=>{}).finally(()=>{clearTimeout(timer);if(!controller.signal.aborted)setProvisionalSessionLoading(false);});
    return ()=>{clearTimeout(timer);controller.abort();};
  },[provisional]);
  useEffect(()=>{
    if(provisionalSession?.accountType!=="marketplace")return;
    if(searchParams.get("social")==="signed-in"){
      window.location.replace(takePrimaryBuyerSocialReturn()??"/");return;
    }
    // Preserve a legitimate explicit password login destination. A returned
    // account-link callback instead stays on its confirmation/account screen.
    if(!searchParams.has("social")){
      const target=safePrimaryBuyerReturn(returnTo);
      if(target)window.location.replace(target);
    }
  },[provisionalSession,searchParams,returnTo]);
  async function logoutProvisional(){
    setSubmitting(true);setError(null);
    try {
      const r=await fetch(provisionalPrefix+"/logout",{method:"POST",credentials:"same-origin",redirect:"error"});
      if(!r.ok)throw Error("logout");
      const check=await fetch(provisionalPrefix+"/me",{credentials:"same-origin",cache:"no-store",redirect:"error"});
      if(check.status!==401)throw Error("logout");
      setProvisionalSession(null);setPassword("");setEmail("");await refetchCurrentUser();
    }catch{setError(t("auth.serviceUnavailable"));}
    finally{setSubmitting(false);}
  }
  const [qaSession,setQaSession]=useState<{name?:string;email?:string;role?:string}|null>(null);
  const [qaSessionBusy,setQaSessionBusy]=useState(false);
  async function readQaSession(){
    const get=()=>fetch(`${apiBaseUrl}/auth/me`,{credentials:"include",cache:"no-store",redirect:"error"});
    let r=await get();
    if(r.status===401){
      const refresh=await fetch(`${apiBaseUrl}/auth/refresh`,{method:"POST",credentials:"include",headers:{"Content-Type":"application/json"},body:"{}",redirect:"error"});
      if(refresh.ok)r=await get();
    }
    const data=await r.json().catch(()=>null);
    if(!r.ok||data?.success!==true||!data?.data?.user?.id)return null;
    return data.data.user;
  }
  useEffect(()=>{if(qaPilot&&!buyerQaCommerce)readQaSession().then(setQaSession).catch(()=>{});},[qaPilot]);
  async function logoutQa(){
    setQaSessionBusy(true);
    try{const r=await fetch(`${apiBaseUrl}/auth/logout`,{method:"POST",credentials:"include",headers:{"Content-Type":"application/json"},body:"{}",redirect:"error"});
      if(!r.ok)throw Error("logout");
      setQaSession(null);setRegistrationNotice(null);setEmail("");setPassword("");
    }catch{setError("ไม่สามารถยืนยันการออกจากระบบได้ กรุณาลองใหม่");}
    finally{setQaSessionBusy(false);}
  }

  const handleBack = () => {
    if (window.history.length > 1) {
      navigate(-1);
    } else {
      navigate("/");
    }
  };

  const [mode, setMode] = useState<"login" | "register">(()=>currentSite()!=="velcenter"&&searchParams.get("mode")==="register"?"register":"login");
  const [googleIntent,setGoogleIntent]=useState(false);
  const [primarySocialIntent,setPrimarySocialIntent]=useState(false);
  const [error, setError] = useState<string | null>(null);
  const [readiness, setReadiness] = useState(unavailableAuth);
  const [readinessLoading, setReadinessLoading] = useState(true);
  const [verificationSent, setVerificationSent] = useState(false);
  const [verificationCode, setVerificationCode] = useState("");
  const [registrationNotice, setRegistrationNotice] = useState<string | null>(null);
  const [displayName, setDisplayName] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    let active = true;
    const timeout = setTimeout(() => controller.abort(), 10000);
    setReadinessLoading(true);setProvisionalEnabled(false);setPrimaryMarketplace(false);
    fetch(provisional ? provisionalPrefix+"/status" : `${apiBaseUrl}/auth/status`, {
      signal: controller.signal, credentials:"omit", cache:"no-store", redirect:"error",
    }).then(async res => {
      if (!res.ok) throw new Error("Service unavailable");
      const payload=await res.json();
      if(provisional){if(active){setProvisionalEnabled(provisionalAvailable(payload));setPrimaryMarketplace(payload?.success===true&&payload.data?.accountType==="marketplace");}return;}
      const actual=parseAuthReadiness(payload, firstPartyAuth && (qaAuthOnly ? qaPilot : !publicOnly));
      if(active)setReadiness(actual);
    }).catch(() => {if(active)setReadiness(unavailableAuth);})
      .finally(() => {clearTimeout(timeout);if(active)setReadinessLoading(false);});
    return () => { active=false;clearTimeout(timeout); controller.abort(); };
  }, [qaPilot,provisional]);

  /** True while the visible error is the "complete the challenge" one. */
  const [turnstileBlockedMessage, setTurnstileBlockedMessage] = useState(false);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  // Sign-up asks for the password twice and never for a display name: the
  // name can be set later from the profile, and a typo in an unverified
  // password locks the customer out of the account they just created.
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [signingIn, setSigningIn] = useState(false); // Google flow in progress
  const signingInRef = useRef(false); // double-click / double-start guard
  const passwordSubmitRef = useRef(false); // synchronous guard: React state updates may batch
  // Member login (VelCenter only). The form is always visible there — there is
  // no toggle any more, because VelCenter has no other way in.
  const [memberIdentifier, setMemberIdentifier] = useState("");
  const [memberPassword, setMemberPassword] = useState("");
  const memberLoading = false;
  const [memberError, setMemberError] = useState<string | null>(null);

  // An action-specific token must not survive a signup step or login mode change.
  const isCenter = currentSite() === "velcenter";
  useEffect(()=>{document.title=(isCenter?t("auth.centerLoginTitle"):t(`auth.${mode}.title`))+" | Velnox";},[isCenter,mode,t]);
  const qaPasswordSignup=qaPilot&&readiness.qaPasswordSignup===true;
  const directSignup=qaPasswordSignup||provisional;
  const modeAvailable = !isCenter && (provisional ? provisionalEnabled : mode === "login" ? readiness.passwordLogin : readiness.verifiedSignup || qaPasswordSignup);
  const googleReady=qaPilot&&currentSite()==="velshop"&&firstPartyAuth&&readiness.qaGoogleLogin===true;
  const passwordChallengeRequired = provisional || !(qaPasswordSignup && readiness.qaPasswordTurnstileRequired === false);
  const challengeAction = googleReady&&googleIntent ? "google_start" : mode === "login" ? "password_login" : directSignup ? "password_register" : verificationSent ? "email_signup_complete" : "email_signup_start";
  const turnstile = useTurnstile({ action: challengeAction, enabled: !primarySocialIntent&&!provisionalSession&&((modeAvailable&&passwordChallengeRequired)||(googleReady&&googleIntent)), appearance: provisional ? "interaction-only" : "always" });
  const turnstileRef = turnstile.containerRef;
  const turnstileReady = turnstile.ready;

  /**
   * A usable challenge response.
   *
   * `turnstile.ready` is React state and can lag Cloudflare by a render (the
   * widget shows a green tick before the callback lands, and a `reset()` can
   * leave the widget solved while state still says "verifying"). Reading the
   * widget closes that window: the value is Cloudflare's own response, so a
   * button enabled by it is still gated on a real challenge — never a bypass.
   */
  const challengePassed = (!googleIntent&&!passwordChallengeRequired) || turnstileReady || turnstile.peek() !== null;

  /**
   * Clear the "please verify first" message once a real token exists.
   *
   * The message used to stay on screen after the widget had been solved, so a
   * customer who did exactly what it asked still saw "กรุณายืนยันว่าไม่ใช่บอทก่อน"
   * and concluded the login was broken.
   */
  useEffect(() => {
    if (!turnstileBlockedMessage) return;
    const hasToken = turnstile.ready || turnstile.token !== null || turnstile.peek() !== null;
    if (!hasToken) return;
    setTurnstileBlockedMessage(false);
    setError(null);
  }, [turnstileBlockedMessage, turnstile]);
  const [langOpen, setLangOpen] = useState(false);
  const langMenuRef = useRef<HTMLDivElement>(null);

  // ---- Redirect after auth session is created -------------
  useEffect(() => {
    if (provisional || authLoading || !isAuthenticated) return;
    const target =
      returnTo?.startsWith("/") && !returnTo.startsWith("//") && !returnTo.includes("\\") && !returnTo.startsWith("/auth")
        ? returnTo
        : roleHome(user?.role);
    // Cross-app entry URLs (e.g. a legacy /velseller/... path or another
    // app's route) belong to a different app — a client-side navigate would
    // render 404 inside this router instead.
    if (target.startsWith("/vel") || !target.startsWith("/")) {
      window.location.assign(target);
    } else {
      navigate(target);
    }
  }, [authLoading, isAuthenticated, navigate, returnTo, user?.role, provisional]);

  // A blocked Google start comes back as `?error=preauth_required` — the
  // challenge was not solved (or the proof expired), so say so plainly instead
  // of leaving the customer on a silent page.
  useEffect(() => {
    if (qaPilot) {
      const callbackError=searchParams.get("error");
      const key=callbackError==="google_cancelled"?"auth.googleCancelled":callbackError==="google_conflict"?"auth.googleConflict":callbackError==="google_failed"?"auth.googleError":null;
      if(key)setError(t(key));
      return;
    }
    if (searchParams.get("error") === "preauth_required") {
      setError(t("auth.turnstile.required"));
    }
  }, [searchParams, t, qaPilot]);

  // Close the language menu on an outside click or Escape.
  useEffect(() => {
    if (!langOpen) return;
    const onPointerDown = (event: MouseEvent | TouchEvent) => {
      if (!langMenuRef.current?.contains(event.target as Node)) setLangOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setLangOpen(false);
    };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("touchstart", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("touchstart", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [langOpen]);

  // ---- Cancellation detection -------------------------------------------
  // A Google flow started from this tab navigates AWAY to accounts.google.com
  // and comes back through the OAuth callback. If we return to /auth
  // without a session and without an in-flight `code`, the user cancelled at
  // Google's Account Chooser. The marker survives the navigation
  // (sessionStorage) and is removed once the state settles.
  useEffect(() => {
    if (authLoading || qaPilot || provisional) return;
    const raw = sessionStorage.getItem(GOOGLE_AUTH_START_KEY);
    if (raw === null) return;
    const hasToken = getStoredAccessToken() !== null;
    if (isAuthenticated || hasToken || searchParams.has("token") || searchParams.has("code")) {
      sessionStorage.removeItem(GOOGLE_AUTH_START_KEY);
      return;
    }
    if (recentGoogleAuthStart(raw, Date.now()) === null) {
      // Stale marker (tab was closed mid-flow, then reopened) — ignore it.
      sessionStorage.removeItem(GOOGLE_AUTH_START_KEY);
      return;
    }
    // Give the backend redirect a moment before concluding the user
    // cancelled at Google's Account Chooser.
    const timer = window.setTimeout(() => {
      if (sessionStorage.getItem(GOOGLE_AUTH_START_KEY) === null) return; // completed meanwhile
      sessionStorage.removeItem(GOOGLE_AUTH_START_KEY);
      setError(t("auth.googleCancelled"));
    }, 4000);
    return () => window.clearTimeout(timer);
  }, [authLoading, isAuthenticated, searchParams, t, qaPilot, provisional]);

  /**
   * Start the Google OAuth flow.
   * Redirects the browser to the backend /auth/google endpoint which
   * constructs the Google OAuth URL server-side (where GOOGLE_CLIENT_ID
   * is securely stored), handles the callback, creates a session cookie,
   * and redirects back to the frontend.
   */
  /**
   * The token to submit with.
   *
   * `turnstile.token` is React state; Cloudflare can already hold a valid
   * response when the callback has not landed yet. Asking the widget closes
   * that gap — the value is still Cloudflare's, and the server re-validates it.
   */
  const resolveTurnstileToken = useCallback((): string | null => {
    return turnstile.token ?? turnstile.peek();
  }, [turnstile]);

  /** Show the "verify first" message and remember that it is a Turnstile one. */
  const requireTurnstile = useCallback(
    (setter: (message: string) => void) => {
      setter(t("auth.turnstile.required"));
      setTurnstileBlockedMessage(true);
    },
    [t],
  );

  const handleGoogleSignIn = async () => {
    if (!googleReady||signingInRef.current||submitting) return;
    setError(null);
    if (!googleIntent) {
      // A password or registration token cannot authorize Google OAuth.
      // The first click switches the existing widget to google_start.
      setGoogleIntent(true);
      setTurnstileBlockedMessage(false);
      return;
    }
    const googleToken=resolveTurnstileToken();
    if(!googleToken){requireTurnstile(setError);return;}
    signingInRef.current=true;setSigningIn(true);
    try {
      const res=await fetch(`${apiBaseUrl}/auth/google/start`,{
        method:"POST",credentials:"include",headers:{"Content-Type":"application/json"},redirect:"error",
        body:JSON.stringify({turnstileToken:googleToken}),
      });
      const data=await res.json().catch(()=>null);
      if(!res.ok||data?.success!==true){
        const key=turnstileMessageKey(data?.error?.code);
        throw new Error(t(key??(res.status===429?"auth.rateLimited":res.status>=500?"auth.serviceUnavailable":"auth.googleError")));
      }
      const target=new URL(data?.data?.authorizationUrl);
      if(target.origin!=="https://accounts.google.com"||target.pathname!=="/o/oauth2/v2/auth"||
         target.searchParams.get("redirect_uri")!=="https://velshop.pages.dev/api/auth/google/callback"||
         target.username||target.password||target.hash)throw new Error(t("auth.googleError"));
      window.location.assign(target.toString());
    }catch(error){
      const kind=classifyGoogleError(error);
      setError(error instanceof Error&&!(error instanceof TypeError)?error.message:t(ERROR_MESSAGE_KEYS[kind]));
      turnstile.consume();
    }finally{
      signingInRef.current=false;setSigningIn(false);
    }
  };

  const handleLineSignIn = async () => {
    if (!firstPartyAuth) return;
    if (signingInRef.current) return;
    const lineToken = resolveTurnstileToken();
    if (!lineToken) {
      requireTurnstile(setError);
      return;
    }
    signingInRef.current = true;
    setSigningIn(true);
    setError(null);
    try {
      const proofRes = await fetch(`${apiBaseUrl}/auth/preauth`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ turnstileToken: lineToken }),
      });
      if (!proofRes.ok) {
        const payload = await proofRes.json().catch(() => null);
        const code = payload?.error?.code as string | undefined;
        turnstile.consume();
        const messageKey = turnstileMessageKey(code);
        throw new Error(messageKey ? t(messageKey) : t("auth.turnstile.notConfigured"));
      }

      sessionStorage.setItem(GOOGLE_AUTH_START_KEY, String(Date.now()));
      const apiBase = apiBaseUrl;
      const backendReturnTo = returnTo || "/";
      const origin = window.location.origin;
      window.location.href = `${apiBase}/auth/line?returnTo=${encodeURIComponent(backendReturnTo)}&origin=${encodeURIComponent(origin)}`;
    } catch (error) {
      console.error(`[auth] LINE sign-in failed:`, error);
      sessionStorage.removeItem(GOOGLE_AUTH_START_KEY);
      setError(error instanceof Error && error.message ? error.message : "LINE Sign-in failed");
    } finally {
      signingInRef.current = false;
      setSigningIn(false);
    }
  };

  const handleEmailPasswordLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (googleIntent || primarySocialIntent) return;
    if (provisional ? !provisionalEnabled : !firstPartyAuth || !readiness.passwordLogin) { setError(t("auth.serviceUnavailable")); return; }
    // Double-submit guard (a second Enter press while in flight).
    if (passwordSubmitRef.current || submitting || signingIn || memberLoading) return;
    // Real gate: no token, no request. There is no placeholder token any more.
    const token = passwordChallengeRequired ? resolveTurnstileToken() : "";
    if (passwordChallengeRequired && !token) {
      requireTurnstile(setError);
      return;
    }
    passwordSubmitRef.current=true;
    setSubmitting(true);
    setError(null);
    try {
      const body: Record<string, string> = {
        email: email.trim().toLowerCase(),
        password,
        turnstileToken: token ?? "",
      };
      const res = await fetch(provisional ? provisionalPrefix+"/login" : `${apiBaseUrl}/auth/password-login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include", redirect:"error",
        body: JSON.stringify(body),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || data?.success !== true) {
        const code = data?.error?.code as string | undefined;
        throw new Error(t(turnstileMessageKey(code) ?? credentialErrorKey(res.status, code, "login")));
      }
      if(provisional){
        const returned=provisionalUser(data);
        if(!returned)throw new Error(t("auth.sessionUnavailable"));
        const confirmed=await readProvisionalSession();
        if(!confirmed||confirmed.accountId!==returned.accountId)throw new Error(t("auth.sessionUnavailable"));
        setProvisionalSession(confirmed);setPassword("");turnstile.consume();if(confirmed.accountType==="marketplace")await refetchCurrentUser();return;
      }
      if(qaPilot&&!buyerQaCommerce){
        const testUser=await readQaSession();
        if(!testUser)throw new Error(t("auth.sessionUnavailable"));
        setQaSession(testUser);setPassword("");turnstile.consume();return;
      }
      const confirmedUser = await refetchCurrentUser();
      if (!confirmedUser) throw new Error(t("auth.sessionUnavailable"));
      const target =
        returnTo?.startsWith("/") && !returnTo.startsWith("//") && !returnTo.includes("\\")
          ? returnTo
          : roleHome(confirmedUser.role);
      if (target.startsWith("/vel") || !target.startsWith("/")) {
        window.location.assign(target);
      } else {
        navigate(target);
      }
    } catch (err) {
      setError(err instanceof Error && !(err instanceof TypeError) ? err.message : t("auth.serviceUnavailable"));
      // The token is single-use and already spent — a fresh challenge must be
      // solved before the next attempt.
      turnstile.consume();
    } finally {
      passwordSubmitRef.current=false;
      setSubmitting(false);
    }
  };

  const handleEmailPasswordRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    if (passwordSubmitRef.current || submitting || signingIn || memberLoading || googleIntent || primarySocialIntent) return;
    if (provisional ? !provisionalEnabled : !firstPartyAuth || (!readiness.verifiedSignup&&!qaPasswordSignup)) { setError(t("auth.serviceUnavailable")); return; }
    const token = passwordChallengeRequired ? resolveTurnstileToken() : "";
    if (passwordChallengeRequired && !token) { requireTurnstile(setError); return; }
    if (verificationSent || directSignup) {
      if (password.length < 8 || password.length > 128 || !/[A-Za-z]/.test(password) || !/[0-9]/.test(password)) {setError(t(directSignup?"auth.qaStrongPassword":"auth.strongPassword"));return;}
      if (password !== confirmPassword) {setError(t("auth.passwordMismatch"));return;}
      if (!displayName.trim() || (!directSignup&&!EMAIL_VERIFICATION_CODE.test(verificationCode.trim()))) {
        setError(t("auth.registrationInvalid"));return;
      }
    }
    passwordSubmitRef.current=true;
    setSubmitting(true);setError(null);
    try {
      const body = directSignup ? {email:email.trim().toLowerCase(),name:displayName.trim(),password,turnstileToken:token??""} : verificationSent ? {
        token:verificationCode.trim().toLowerCase(), name:displayName.trim(), password,turnstileToken:token
      } : { email:email.trim().toLowerCase(),turnstileToken:token??"" };
      const res = await fetch(provisional ? provisionalPrefix+"/register" : `${apiBaseUrl}/auth/${qaPasswordSignup?"password-register":verificationSent?"email/complete":"email/start"}`, {
        method:"POST", headers:{"Content-Type":"application/json"},credentials:"include",redirect:"error",
        body:JSON.stringify(body),
      });
      const data=await res.json().catch(()=>null);
      if(!res.ok||data?.success!==true) {
        const code=data?.error?.code;
        throw new Error(t(turnstileMessageKey(code)??credentialErrorKey(res.status,code,"register")));
      }
      if(provisional){
        if(!registrationAccepted(res.status,data))throw new Error(t("auth.serviceUnavailable"));
        setMode("login");setPassword("");setConfirmPassword("");setDisplayName("");setProvisionalNotice(true);return;
      }
      if (!verificationSent&&!qaPasswordSignup) {
        setVerificationSent(true);setRegistrationNotice("auth.verificationSent");
      } else {
        setMode("login");setVerificationSent(false);setVerificationCode("");setPassword("");setConfirmPassword("");
        setDisplayName("");setRegistrationNotice(qaPasswordSignup?"auth.qaRegistrationComplete":"auth.verificationComplete");
      }
    } catch(err) {
      setError(err instanceof Error && !(err instanceof TypeError)?err.message:t("auth.serviceUnavailable"));
    } finally {
      // Both requests spend their own Turnstile token; never reuse it.
      turnstile.consume();passwordSubmitRef.current=false;setSubmitting(false);
    }
  };

  const handleMemberLogin = (e: React.FormEvent) => {
    e.preventDefault();
    setMemberError(t("auth.staffUnavailable"));
  };

  const busy = signingIn || memberLoading || submitting;
  /** VelCenter is staff-only: no Google, no self-registration. */
  const passwordsMatch = password.length > 0 && password === confirmPassword;
  const submitDisabled = busy || googleIntent || primarySocialIntent || !modeAvailable || readinessLoading || !challengePassed;

  // No login-form flash (spec §92–§97, §99–§100): while the session is still
  // loading — or right after authentication resolved but before the redirect
  // effect navigates — show a quiet loading state instead of the login form.
  // The auth state is the source of truth; the form only ever renders for a
  // confirmed UNAUTHENTICATED session.
  if(qaPilot&&!buyerQaCommerce&&qaSession){
    return <div className="min-h-screen flex flex-col items-center justify-center bg-background px-4"><Card className="w-full max-w-md"><CardHeader><Logo/><CardTitle>เข้าสู่ระบบทดสอบสำเร็จ</CardTitle><CardDescription>บัญชีทดสอบบนฐานข้อมูลหลัก ยังไม่สามารถซื้อขายหรือเข้าถึงหลังบ้านได้</CardDescription></CardHeader><CardContent className="grid gap-3"><p>{qaSession.name}</p><p className="text-sm break-all">{qaSession.email}</p><p className="text-sm">บทบาท: {qaSession.role}</p>{error&&<p role="alert">{error}</p>}<Button disabled={qaSessionBusy} onClick={logoutQa}>ออกจากระบบทดสอบ</Button></CardContent></Card></div>;
  }
  if(provisional&&provisionalSession){
    return <div className="min-h-screen flex flex-col items-center justify-center bg-background px-4"><Card className="w-full max-w-md"><CardHeader><Logo/><CardTitle>{lang==="th"?"เข้าสู่ระบบแล้ว":"Signed in"}</CardTitle><CardDescription>{provisionalSession.accountType==="marketplace"?(lang==="th"?"บัญชี Velnox บนระบบหลัก ยังไม่ยืนยันอีเมล การชำระเงินจะใช้ Stripe โหมดทดสอบเท่านั้น":"Your marketplace account is active. Email verification is pending; only Stripe test payments are supported."):(lang==="th"?"บัญชี Velnox ยังไม่ยืนยันอีเมล สิทธิ์การจองอีเมลหมดอายุใน 30 วัน ดูสินค้าและทดสอบเฉพาะ Sandbox เมื่อพร้อม ไม่รับชำระเงินจริงหรือเข้าถึงระบบส่วนตัว":"Email unverified. Email claim expires in 30 days. Browse and eligible Sandbox tests only; no real payments or private actions.")}</CardDescription></CardHeader><CardContent className="grid gap-3"><p>{provisionalSession.name}</p><p className="text-sm break-all">{provisionalSession.email}</p><ProvisionalSellerEnroll thai={lang==="th"} primary={provisionalSession.accountType==="marketplace"}/>{provisionalSession.accountType==="marketplace"&&<PrimarySocialButtons linkedAccount expectedOwner={provisionalSession.accountId} onIntentChange={setPrimarySocialIntent}/>}{error&&<p role="alert">{error}</p>}<Button disabled={primarySocialIntent} onClick={()=>navigate("/")}>{lang==="th"?"ดูสินค้า":"Browse products"}</Button><Button variant="outline" disabled={submitting||primarySocialIntent} onClick={logoutProvisional}>{lang==="th"?"ออกจากระบบ":"Sign out"}</Button></CardContent></Card></div>;
  }
  if (provisional ? provisionalSessionLoading : authLoading || isAuthenticated) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center bg-background px-4">
        <Logo />
        <Loader2 className="mt-8 size-6 animate-spin text-muted-foreground" />
        <p className="mt-3 text-sm text-muted-foreground">{t("common.loading")}</p>
      </div>
    );
  }

  /**
   * The Cloudflare widget, once.
   *
   * The instructions line and the "waiting for verification" status are gone:
   * the widget already says what it is doing, and the status text was a second
   * line that only pushed the form down. What remains is the widget itself and
   * — because they are actionable — the three failure states. Everything else
   * (loading / verifying / verified) is visible on the widget.
   */
  const turnstileBlock = (
    <div className="w-full">
      <div
        ref={turnstileRef}
        className="flex min-h-0 w-full min-w-0 items-center justify-center overflow-x-auto"
        data-testid="turnstile-widget"
        data-state={turnstile.state}
      />
      <TurnstileStatus verification={turnstile} busy={busy}/>
    </div>
  );

  const errorBox = (message: string) => (
    <div className="flex items-center gap-2 rounded-squircle-sm bg-red-50 px-3 py-2 text-red-600 text-xs" role="alert">
      <AlertCircle className="size-3.5 shrink-0" />
      <span className="min-w-0">{message}</span>
    </div>
  );

  const passwordToggle = (shown: boolean, onToggle: () => void, label: string) => (
    <button
      type="button"
      onClick={onToggle}
      className="absolute inset-y-0 right-0 flex w-11 items-center justify-center rounded-squircle-sm text-slate-400 transition-colors hover:text-slate-600"
      aria-label={label}
    >
      {shown ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
    </button>
  );

  return (
    <div className="min-h-[100dvh] bg-background">
      {/* One compact card that fits a phone without scrolling. Removed on
          purpose: the logo block, the mode description, the Turnstile
          instructions, the verification status text and the Cloudflare footer.
          Every remaining line either takes input or is actionable. */}
      <div className="flex min-h-[100dvh] items-center justify-center px-3 py-3 pb-[max(env(safe-area-inset-bottom),0.75rem)]">
        <Card className="relative w-full max-w-[380px] gap-0 border py-0 shadow-sm">
          <CardHeader className="relative px-4 pb-0.5 pt-3">
            <div className="mb-1.5 flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={handleBack}
                className="-ml-1.5 flex items-center gap-1 rounded-squircle-sm px-1.5 py-1 text-xs text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-700"
                aria-label={t("auth.backAria")}
              >
                <ArrowLeft className="size-3.5" aria-hidden />
                {t("auth.back")}
              </button>

              {/* Language selector — instant switch, persisted by the shared
                  i18n provider; never reloads, never resets the form, never
                  touches the URL or returnTo. */}
              <div ref={langMenuRef}>
                <button
                  type="button"
                  onClick={() => setLangOpen((open) => !open)}
                  aria-haspopup="listbox"
                  aria-expanded={langOpen}
                  aria-label={t("auth.languageSelector")}
                  className="flex items-center gap-1 rounded-squircle-sm border border-slate-200 bg-white px-2 py-1 text-2xs font-medium text-slate-600 transition-colors hover:bg-slate-50"
                >
                  <Globe className="size-3" aria-hidden />
                  <span>{languageLabel(lang)}</span>
                </button>
                {langOpen && (
                  <ul
                    role="listbox"
                    aria-label={t("auth.languageSelector")}
                    className="absolute right-3 z-20 mt-1 w-40 overflow-hidden rounded-squircle border border-slate-200 bg-white py-1 shadow-float"
                  >
                    {SUPPORTED_LANGUAGES.map((option) => {
                      const selected = option.code === lang;
                      return (
                        <li key={option.code}>
                          <button
                            type="button"
                            role="option"
                            aria-selected={selected}
                            onClick={() => {
                              setLang(option.code as Language);
                              setLangOpen(false);
                            }}
                            className={`flex w-full items-center justify-between gap-2 px-3 py-1.5 text-left text-xs transition-colors ${
                              selected
                                ? "bg-brand/10 font-semibold text-brand-strong"
                                : "text-slate-600 hover:bg-slate-50"
                            }`}
                          >
                            <span>{option.label}</span>
                            {selected && <Check className="size-3 shrink-0" aria-hidden />}
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
            </div>

            {/* Brand mark — present on both login and register. Kept small so
                the card still fits one screen. */}
            <div className="mb-1 flex justify-center">
              <Logo className="scale-[0.92]" />
            </div>

            <CardTitle className="text-center text-lg font-bold tracking-tight">
              {isCenter ? t("auth.centerLoginTitle") : t(`auth.${mode}.title`)}
            </CardTitle>
            {isCenter && (
              <p className="mt-1 text-center text-xs text-slate-500">
                {t("auth.centerLoginDesc")}
              </p>
            )}
          </CardHeader>

          <CardContent className="grid gap-2.5 px-4 pb-3 pt-2.5">
            {provisional&&<div role="status" className="rounded-squircle-sm bg-amber-50 px-3 py-2 text-xs text-amber-900">{primaryMarketplace?(lang==="th"?"สมัครบัญชี Velnox บนระบบหลักได้โดยยังไม่ต้องยืนยันอีเมล ระบบไม่เรียกเก็บเงินจริง":"Create a Velnox marketplace account without email verification. No real payment charges."):(lang==="th"?"บัญชี Velnox ยังไม่ยืนยันอีเมล สิทธิ์การจองอีเมลหมดอายุใน 30 วัน เปิดให้ดูสินค้าและทดสอบเฉพาะ Sandbox เมื่อพร้อม ไม่รับชำระเงินจริง":"Velnox account: email unverified. Email claim expires in 30 days. Browsing and eligible Sandbox tests only; no real payments.")}</div>}
            {provisionalNotice&&<p role="status" className="text-xs text-brand-strong">{lang==="th"?"รับคำขอสมัครแล้ว หากเป็นบัญชีใหม่ กรุณาเข้าสู่ระบบ":"Registration request accepted. If this was a new account, please sign in."}</p>}
            {qaPilot&&<div role="status" className="rounded-squircle-sm bg-amber-50 px-3 py-2 text-xs text-amber-900">สำหรับทดสอบเท่านั้น: ใช้บัญชีที่ได้รับอนุญาตบนฐานข้อมูลหลัก ยังไม่รับชำระเงินจริง ห้ามใช้รหัสผ่านที่ใช้กับบริการอื่น{qaPasswordSignup&&" · สมัครโดยไม่ยืนยันว่าเป็นเจ้าของอีเมล"}</div>}
            {!readinessLoading && !modeAvailable && <div role="status" className="rounded-squircle-sm bg-slate-100 px-3 py-2 text-xs text-slate-600">{t(isCenter ? "auth.staffUnavailable" : "auth.serviceUnavailable")}</div>}
            {registrationNotice && <p role="status" className="text-xs text-brand-strong">{t(registrationNotice)}</p>}
            {!isCenter && (
              <div
                className="flex gap-1 rounded-squircle bg-slate-100 p-1"
                role="tablist"
                aria-label={t("auth.modeSwitcherLabel")}
              >
                <button
                  role="tab"
                  aria-selected={mode === "login"}
                  disabled={primarySocialIntent||busy}
                  onClick={() => { setProvisionalNotice(false); setGoogleIntent(false); setMode("login"); setError(null); setRegistrationNotice(null); setVerificationSent(false); setVerificationCode(""); }}
                  className={`flex-1 min-h-11 rounded-squircle-sm py-1.5 text-sm font-medium transition-colors ${
                    mode === "login" ? "bg-white text-slate-900 shadow-sm" : "text-slate-500 hover:text-slate-700"
                  }`}
                >
                  {t("auth.login.title")}
                </button>
                <button
                  role="tab"
                  aria-selected={mode === "register"}
                  disabled={primarySocialIntent||busy}
                  onClick={() => { setProvisionalNotice(false); setGoogleIntent(false); setMode("register"); setError(null); setRegistrationNotice(null); }}
                  className={`flex-1 min-h-11 rounded-squircle-sm py-1.5 text-sm font-medium transition-colors ${
                    mode === "register" ? "bg-white text-slate-900 shadow-sm" : "text-slate-500 hover:text-slate-700"
                  }`}
                >
                  {t("auth.register.title")}
                </button>
              </div>
            )}

            {provisional&&primaryMarketplace&&searchParams.get("social")==="signed-in"&&!provisionalSession&&<p role="alert" className="text-sm text-red-700">{lang==="th"?"ไม่สามารถยืนยันเซสชันหลังกลับจาก Google กรุณาลองใหม่":"Could not confirm the session after returning from Google. Try again."}</p>}
            {provisional&&primaryMarketplace?<PrimarySocialButtons onIntentChange={setPrimarySocialIntent} disabled={busy}/>:<><div className="grid grid-cols-1 gap-2">
              <Button
                type="button"
                variant="outline"
                className="min-h-11 h-auto w-full whitespace-normal gap-2.5 rounded-squircle border-slate-300 bg-white text-sm font-medium text-slate-700 shadow-sm transition-colors hover:bg-slate-50"
                onClick={handleGoogleSignIn}
                disabled={!googleReady||busy||(googleIntent&&!challengePassed)}
              >
                {signingIn ? (
                  <>
                    <Loader2 className="size-4 animate-spin text-slate-400" />
                    {t("auth.signingInGoogle")}
                  </>
                ) : (
                  <>
                    <GoogleIcon className="size-4 shrink-0" />
                    {t("auth.googleContinue")}
                  </>
                )}
              </Button>
              <Button
                type="button"
                variant="outline"
                className="min-h-11 h-auto w-full whitespace-normal gap-2.5 rounded-squircle border-[#06C755] bg-[#06C755] text-sm font-semibold text-white shadow-sm transition-colors hover:bg-[#05b34c]"
                onClick={handleLineSignIn}
                disabled
              >
                <MessageCircle className="size-4 shrink-0 text-white fill-white" />
                LINE Login
              </Button>
            </div>
            {!googleReady&&<p className="text-xs text-slate-600">{lang==="th"?"เข้าสู่ระบบด้วย Google หรือ LINE ยังไม่พร้อม ใช้อีเมลและรหัสผ่านได้เมื่อระบบบัญชีพร้อม":"Google and LINE sign-in are unavailable. Use email and password when the account service is ready."}</p>}
            </>}
            {googleIntent&&googleReady&&<div role="status" className="text-xs text-muted-foreground">
              {t("auth.googleVerifyFirst")}
              <button type="button" className="ml-2 text-brand underline" disabled={busy} onClick={()=>{setGoogleIntent(false);setError(null);setTurnstileBlockedMessage(false);}}>{t("auth.usePasswordInstead")}</button>
            </div>}

            <div className={primarySocialIntent?"hidden":"relative"}>
              <div className="absolute inset-0 flex items-center">
                <span className="w-full border-t border-slate-200" />
              </div>
              <div className="relative flex justify-center text-2xs uppercase tracking-wide text-slate-400">
                <span className="bg-card px-2">{t("auth.or")}</span>
              </div>
            </div>

            {isCenter ? (
              /* ── VelCenter: staff credentials form ──────────────────────
                 Staff without OAuth can sign in with employee ID/email + password.
                 Owners & OAuth users sign in with Google/LINE above. */
              <form onSubmit={handleMemberLogin} className="grid gap-2.5">
                <Input
                  type="text"
                  value={memberIdentifier}
                  onChange={(e) => setMemberIdentifier(e.target.value)}
                  placeholder={t("auth.memberIdentifierPlaceholder")}
                  aria-label={t("auth.memberIdentifierPlaceholder")}
                  className="h-11 rounded-squircle border-slate-200 bg-white px-3 text-sm placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-brand/40"
                  autoComplete="username"
                  required
                  disabled
                />
                <div className="relative">
                  <Input
                    type={showPassword ? "text" : "password"}
                    value={memberPassword}
                    onChange={(e) => setMemberPassword(e.target.value)}
                    placeholder={t("auth.memberPasswordPlaceholder")}
                    aria-label={t("auth.memberPasswordPlaceholder")}
                    className="h-11 rounded-squircle border-slate-200 bg-white pl-3 pr-12 text-base placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-brand/40"
                    autoComplete="current-password"
                    required
                    disabled
                  />
                  {passwordToggle(showPassword, () => setShowPassword(!showPassword), showPassword ? t("auth.hidePassword") : t("auth.showPassword"))}
                </div>

                {!primarySocialIntent&&((modeAvailable&&passwordChallengeRequired)||(googleReady&&googleIntent)) && turnstileBlock}

                {memberError && errorBox(memberError)}

                <Button
                  type="submit"
                  className="min-h-11 w-full rounded-squircle bg-brand text-sm font-medium text-white hover:bg-brand-strong disabled:opacity-50"
                  disabled
                >
                  {memberLoading ? (
                    <>
                      <Loader2 className="mr-2 size-4 animate-spin" />
                      {t("auth.memberSubmit")}
                    </>
                  ) : (
                    t("auth.memberSubmit")
                  )}
                </Button>
              </form>
            ) : (
              <form
                onSubmit={mode === "login" ? handleEmailPasswordLogin : handleEmailPasswordRegister}
                className={primarySocialIntent?"hidden":"grid gap-2.5"}
              >
                <Input
                  id="email"
                  type="email"
                  value={email}
                  onChange={(e) => { setEmail(e.target.value); setVerificationSent(false); setVerificationCode(""); setRegistrationNotice(null); }}
                  placeholder={t(`auth.${mode}.email`)}
                  aria-label={t(`auth.${mode}.email`)}
                  className="min-h-11 w-full rounded-squircle border border-slate-200 bg-white px-3 text-sm placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-brand/40"
                  autoComplete="email"
                  required
                  disabled={busy || primarySocialIntent || !modeAvailable}
                />

                {mode === "register" && (verificationSent||directSignup) && (
                  <>
                    <Input value={displayName} onChange={e=>setDisplayName(e.target.value)} placeholder={t("auth.displayName")} aria-label={t("auth.displayName")} required maxLength={100} autoComplete="name" disabled={busy || primarySocialIntent || !modeAvailable}/>
                    {!directSignup&&<><Input value={verificationCode} onChange={e=>setVerificationCode(e.target.value)} placeholder={t("auth.verificationCode")} aria-label={t("auth.verificationCode")} required minLength={64} maxLength={64} autoComplete="one-time-code" disabled={busy || primarySocialIntent || !modeAvailable}/>
                    <button type="button" className="text-xs text-brand" onClick={()=>{setVerificationSent(false);setVerificationCode("");setRegistrationNotice(null);turnstile.consume();}} disabled={busy}>{t("auth.resendNow")}</button></>}
                  </>
                )}
                {(mode === "login" || verificationSent || directSignup) && <div className="grid gap-1">
                  <div className="relative">
                    <Input
                      id="password"
                      type={showPassword ? "text" : "password"}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder={t(`auth.${mode}.password`)}
                      aria-label={t(`auth.${mode}.password`)}
                      className="min-h-11 w-full rounded-squircle border border-slate-200 bg-white pl-3 pr-12 text-base placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-brand/40"
                      autoComplete={mode === "login" ? "current-password" : "new-password"}
                      required
                      disabled={busy || primarySocialIntent || !modeAvailable}
                    />
                    {passwordToggle(showPassword, () => setShowPassword(!showPassword), showPassword ? t("auth.hidePassword") : t("auth.showPassword"))}
                  </div>
                  {mode === "register" && <p className="text-2xs text-slate-500">{t(directSignup?"auth.qaStrongPassword":"auth.strongPassword")}</p>}
                  {mode === "login" && (
                    <span aria-disabled="true" className="justify-self-end text-xs font-medium text-slate-500">{t("auth.login.forgotPassword")} ({lang==="th"?"ยังไม่เปิดให้บริการ":"Unavailable"})</span>
                  )}
                </div>}

                {mode === "register" && (verificationSent||directSignup) && (
                  <div className="grid gap-1">
                    <div className="relative">
                      <Input
                        id="confirm-password"
                        type={showConfirmPassword ? "text" : "password"}
                        value={confirmPassword}
                        onChange={(e) => setConfirmPassword(e.target.value)}
                        placeholder={t("auth.register.confirmPassword")}
                        aria-label={t("auth.register.confirmPassword")}
                        className="min-h-11 w-full rounded-squircle border border-slate-200 bg-white pl-3 pr-12 text-base placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-brand/40"
                        autoComplete="new-password"
                        required
                        disabled={busy || primarySocialIntent || !modeAvailable}
                        aria-invalid={confirmPassword.length > 0 && !passwordsMatch}
                      />
                      {passwordToggle(showConfirmPassword, () => setShowConfirmPassword(!showConfirmPassword), showConfirmPassword ? t("auth.hidePassword") : t("auth.showPassword"))}
                    </div>
                    {confirmPassword.length > 0 && !passwordsMatch && (
                      <p className="text-2xs font-medium text-red-600" role="alert">
                        {t("auth.passwordMismatch")}
                      </p>
                    )}
                  </div>
                )}

                {!primarySocialIntent&&((modeAvailable&&passwordChallengeRequired)||(googleReady&&googleIntent)) && turnstileBlock}

                {error && errorBox(error)}

                <Button
                  type="submit"
                  className="min-h-11 w-full rounded-squircle bg-brand text-sm font-medium text-white hover:bg-brand-strong disabled:opacity-50"
                  disabled={submitDisabled}
                >
                  {submitting ? (
                    <>
                      <Loader2 className="mr-2 size-4 animate-spin" />
                      {mode === "login" ? t("auth.login.signingIn") : t("auth.register.signingUp")}
                    </>
                  ) : (
                    mode === "register" && !verificationSent && !directSignup ? t("auth.sendVerification") : t(`auth.${mode}.submit`)
                  )}
                </Button>
              </form>
            )}

            {!isCenter && (
              <>
                <p className="text-center text-2xs leading-4 text-slate-400">
                  <a href={`${SITE_URLS.velshop}/terms`} target="_blank" rel="noopener noreferrer" className="underline hover:text-brand">
                    {t("auth.termsLink")}
                  </a>
                  {" · "}
                  <a href={`${SITE_URLS.velshop}/privacy`} target="_blank" rel="noopener noreferrer" className="underline hover:text-brand">
                    {t("auth.privacyLink")}
                  </a>
                </p>

                <p className="text-center text-xs text-slate-500">
                  {mode === "login" ? t("auth.login.noAccount") : t("auth.register.already")}
                  <button
                    type="button"
                    disabled={primarySocialIntent||busy}
                    onClick={() => { setProvisionalNotice(false); setMode(mode === "login" ? "register" : "login"); setError(null); setRegistrationNotice(null); setVerificationSent(false); setVerificationCode(""); }}
                    className="ml-1 font-medium text-brand hover:underline"
                  >
                    {mode === "login" ? t("auth.register.title") : t("auth.login.title")}
                  </button>
                </p>
              </>
            )}
            {currentSite()==="velshop"&&<Link to="/settings" className="min-h-11 flex items-center justify-center text-sm text-brand underline">{lang==="th"?"ตั้งค่าและความเป็นส่วนตัว":lang==="my"?"ဆက်တင်များနှင့် ကိုယ်ရေးကိုယ်တာ":"Settings and privacy"}</Link>}
          </CardContent>
        </Card>
      </div>
    </div>
  );

}

export default function AuthPage() {
  const portal = portalQaKind(typeof window === "undefined" ? "" : window.location.hostname,
    import.meta.env.VITE_PORTAL_QA_AUTH === "1");
  const seller = typeof window !== "undefined" && window.location.origin === "https://velseller.pages.dev";
  const query = typeof window === "undefined" ? new URLSearchParams() : new URLSearchParams(window.location.search);
  const pilot = query.get("qa") === "1";
  const explicit = seller&&(query.get("marketplace")==="1"||query.get("sandbox")==="1");
  const [ownerInvite] = useState<string|null>(()=>portal==="center"&&typeof window!=="undefined"?/^#owner-invite=([a-f0-9]{64})$/.exec(window.location.hash)?.[1]??null:null);
  useEffect(()=>{if(ownerInvite)window.history.replaceState(window.history.state,"",window.location.pathname+window.location.search);},[ownerInvite]);
  const [marketplace,setMarketplace] = useState<boolean|null>(seller&&!pilot&&!explicit?null:false);
  useEffect(()=>{
    if(!seller||pilot||explicit)return;
    const controller=new AbortController();
    const timer=setTimeout(()=>{controller.abort();setMarketplace(false);},10000);
    fetch("/api/auth/provisional-seller/status",{credentials:"same-origin",cache:"no-store",redirect:"error",signal:controller.signal})
      .then(async r=>{const data=r.ok?await r.json():null;if(!controller.signal.aborted)setMarketplace(data?.success===true&&data.data?.enabled===true&&data.data?.accountType==="marketplace");})
      .catch(()=>{if(!controller.signal.aborted)setMarketplace(false);}).finally(()=>clearTimeout(timer));
    return()=>{clearTimeout(timer);controller.abort();};
  },[seller,pilot,explicit]);
  if(ownerInvite)return <CenterOwnerEnrollment token={ownerInvite}/>;
  if(marketplace===null)return <main className="flex min-h-screen items-center justify-center bg-background"><Loader2 className="size-6 animate-spin text-muted-foreground"/></main>;
  return <Suspense>{explicit||marketplace?<ProvisionalSellerAuth/>:portal?<PortalQaAuth portal={portal}/>:<Auth/>}</Suspense>;
}
