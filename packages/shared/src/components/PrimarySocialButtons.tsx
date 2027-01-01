import {decodeSellerSession} from "@velnox/shared/lib/provisional-seller";
import {provisionalUser} from "@velnox/shared/lib/provisional-auth";
import {savePrimaryBuyerSocialReturn} from "@velnox/shared/lib/primary-auth-return";
import {useEffect,useRef,useState} from "react";
import {Button} from "@velnox/shared/components/ui/button";
import {Input} from "@velnox/shared/components/ui/input";
import {TurnstileStatus} from "@velnox/shared/components/TurnstileStatus";
import {useTurnstile} from "@velnox/shared/hooks/use-turnstile";
import {useLanguage} from "@velnox/shared/lib/i18n";
import {Loader2,MessageCircle} from "lucide-react";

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

type Provider="google"|"line";
type Availability={enabled:boolean;linked:boolean;canRegister?:boolean;passwordless?:boolean;canSetPassword?:boolean;passwordStatusKnown?:boolean};
const providers=["google","line"] as const;
const absent={enabled:false,linked:false};
const setupMarker="velnox_google_password_setup_attempt_v1";
function hasSetupAttempt(owner:string|undefined){
 if(!owner)return false;
 try{const x=JSON.parse(sessionStorage.getItem(setupMarker)??"null");return x?.owner===owner&&typeof x.at==="number"&&Date.now()-x.at>=0&&Date.now()-x.at<600000}catch{return false}
}
function clearSetupAttempt(){try{sessionStorage.removeItem(setupMarker)}catch{}}
const name=(p:Provider)=>p==="google"?"Google":"LINE";
function endpoint(p:Provider,op:string){return "/api/auth/"+(window.location.origin==="https://velshop.pages.dev"?"provisional":"provisional-seller")+"/social/"+p+"/"+op}

export function PrimarySocialButtons({linkedAccount=false,onIntentChange,disabled=false,expectedOwner}:{linkedAccount?:boolean;onIntentChange?:(active:boolean)=>void;disabled?:boolean;expectedOwner?:string}){
 const {lang}=useLanguage();const txt=(th:string,en:string)=>lang==="th"?th:en;
 const [available,setAvailable]=useState<Record<Provider,Availability>>({google:absent,line:absent});
 const [intent,setIntent]=useState<Provider|null>(null),[password,setPassword]=useState(""),[error,setError]=useState(""),[busy,setBusy]=useState(false);
 const active=useRef(false),autoArmed=useRef(false);
 const [setupReturned]=useState(()=>linkedAccount&&hasSetupAttempt(expectedOwner));
 const [setupIntent,setSetupIntent]=useState(false),[newPassword,setNewPassword]=useState(""),[confirmPassword,setConfirmPassword]=useState("");
 const passwordValid=newPassword.length>=8&&newPassword.length<=128&&/[A-Za-z]/.test(newPassword)&&/[0-9]/.test(newPassword)&&newPassword===confirmPassword;
 const buyer=typeof window!=="undefined"&&window.location.origin==="https://velshop.pages.dev";
 async function confirmLinkedOwner(signal:AbortSignal){
  if(!linkedAccount||!expectedOwner)throw Error("owner");
  const r=await fetch("/api/auth/"+(buyer?"provisional":"provisional-seller")+"/me",{credentials:"same-origin",cache:"no-store",redirect:"error",signal});
  const raw=r.ok?await r.json().catch(()=>null):null;
  const u=buyer?provisionalUser(raw):null;
  const seller=buyer?null:decodeSellerSession(raw);
  if(signal.aborted||(buyer?u?.accountType!=="marketplace"||u.accountId!==expectedOwner:seller?.accountType!=="marketplace"||seller.shop.id!==expectedOwner))throw Error("owner");
 }
 const [statusPending,setStatusPending]=useState(true),[statusRetry,setStatusRetry]=useState(0),[statusError,setStatusError]=useState(false);
 const challenge=useTurnstile({enabled:!!intent,action:"social_start",appearance:"interaction-only"});
 // Each provider reports independently: paused/unconfigured LINE must never
 // delay Google's status or disable it when its own request succeeded.
 useEffect(()=>{
  if(!["https://velshop.pages.dev","https://velseller.pages.dev"].includes(window.location.origin)){setStatusPending(false);return;}
  const ctl=new AbortController();
  const children=new Set<AbortController>();
  setStatusPending(true);setStatusError(false);setAvailable({google:absent,line:absent});
  for(const p of providers){
    (async()=>{
      const requestController=new AbortController();children.add(requestController);
      const timer=window.setTimeout(()=>requestController.abort(),10000);
      try{
        if(linkedAccount)await confirmLinkedOwner(requestController.signal);
        const r=await fetch(endpoint(p,"status"),{credentials:"same-origin",cache:"no-store",redirect:"error",signal:requestController.signal});
        const j=await r.json().catch(()=>null);
        if(linkedAccount)await confirmLinkedOwner(requestController.signal);
        if(ctl.signal.aborted)return;
        const valid=r.ok&&j?.success===true&&j.data?.provider===p&&j.data?.enabled===true;
        setAvailable(old=>({...old,[p]:valid?{enabled:true,linked:j.data.linked===true,canRegister:j.data.canRegister===true,passwordless:j.data.passwordless===true,canSetPassword:buyer&&linkedAccount&&j.data.linked===true&&j.data.passwordless===true&&j.data.canSetPassword===true,passwordStatusKnown:typeof j.data.passwordless==="boolean"&&typeof j.data.canSetPassword==="boolean"}:absent}));
        if(p==="google")setStatusError(!valid);
      }catch{
        if(ctl.signal.aborted)return;
        setAvailable(old=>({...old,[p]:absent}));if(p==="google")setStatusError(true);
      }finally{
        window.clearTimeout(timer);children.delete(requestController);
        if(p==="google"&&!ctl.signal.aborted)setStatusPending(false);
      }
    })();
  }
  return()=>{ctl.abort();for(const c of children)c.abort()};
 },[linkedAccount,statusRetry,expectedOwner,buyer]);
 // Back/forward cache may restore an earlier sign-in screen after Google
 // cancellation or navigation. Never reuse a previous challenge or attempt.
 useEffect(()=>{
  const restore=(e:PageTransitionEvent)=>{if(e.persisted){active.current=false;autoArmed.current=false;setIntent(null);onIntentChange?.(false);setBusy(false);setPassword("");setSetupIntent(false);setNewPassword("");setConfirmPassword("");if(new URLSearchParams(window.location.search).get("social")!=="password-set")clearSetupAttempt();setError("");setStatusRetry(n=>n+1)}};
  window.addEventListener("pageshow",restore);return()=>window.removeEventListener("pageshow",restore);
 },[onIntentChange]);
 const outcome=typeof window!=="undefined"?new URLSearchParams(window.location.search).get("social"):null;
 const reason=outcome==="failed"?new URLSearchParams(window.location.search).get("reason"):null;
 const diagnostic=reason==="G01"?txt("การยืนยัน Google หมดอายุหรือกลับมาไม่ตรงกับเบราว์เซอร์เดิม กรุณาลองใหม่ในเบราว์เซอร์เดิม","Google sign-in expired or returned to a different browser. Try again in the same browser."):reason==="G02"?txt("ระบบตรวจสอบข้อมูลการเข้าสู่ระบบชั่วคราวไม่สำเร็จ","Could not check the sign-in state."):reason==="G03"?txt("ระบบยืนยันการเชื่อมต่อ Google ไม่สำเร็จ ผู้ดูแลต้องตรวจสอบการตั้งค่า OAuth","Google client authentication failed. The administrator needs to check OAuth configuration."):reason==="G04"?txt("รหัสยืนยันจาก Google ใช้ไม่ได้หรือหมดอายุ กรุณาเริ่มเข้าสู่ระบบใหม่","The authorization code is invalid or expired. Start a fresh sign-in."):reason==="G05"?txt("ระบบเชื่อมต่อบริการ Google ไม่สำเร็จ กรุณารอสักครู่","Could not reach Google services. Please wait."):reason==="G06"?txt("ระบบตรวจสอบหลักฐานยืนยันตัวตนจาก Google ไม่สำเร็จ","Google identity proof could not be verified."):reason==="G07"?txt("ระบบสร้างบัญชี Velnox ไม่สำเร็จ","Could not create the Velnox account."):reason==="G08"?txt("Google ไม่อนุญาตให้ดำเนินการเข้าสู่ระบบต่อ","Google did not approve this sign-in."):reason==="G09"?txt("ระบบสร้างเซสชันหรือเชื่อมบัญชี Velnox ไม่สำเร็จ","Could not create or link the Velnox session."):null;
 const confirmedSetup=setupReturned&&available.google.passwordStatusKnown&&available.google.linked&&!available.google.passwordless&&!available.google.canSetPassword;
 useEffect(()=>{
  if(outcome==="password-set"&&confirmedSetup||setupReturned&&["failed","conflict","cancelled"].includes(outcome??""))clearSetupAttempt();
 },[outcome,confirmedSetup,setupReturned]);
 const notice=setupReturned&&outcome==="conflict"?txt("ไม่สามารถตั้งรหัสผ่านได้ โปรดเลือกบัญชี Google เดิมที่เชื่อมกับ Velnox หรือเข้าสู่ระบบใหม่","Password setup could not be completed. Choose the original linked Google account or sign in again."):outcome==="not-linked"&&linkedAccount?txt("เข้าสู่บัญชีเดิมแล้ว เลือกเชื่อม Google และยืนยันรหัสผ่านเพื่อใช้ครั้งถัดไป","You signed in to the existing account. Connect Google and confirm its password to use next time."):outcome==="not-linked"?txt("อีเมลนี้มีบัญชี Velnox อยู่แล้ว กรุณาเข้าด้วยรหัสผ่านเดิม แล้วเชื่อม Google ในหน้าบัญชี","An existing Velnox account needs linking. Sign in with its original password and connect Google."):outcome==="needs-shop"?txt("ยังไม่พบร้านค้าที่ใช้งานได้ กรุณาเข้าสู่ VelShop ด้วย Google แล้วสมัครร้านค้าก่อน หรือเชื่อม Google กับบัญชีร้านค้าเดิม","No eligible shop found. Sign in with Google on VelShop and enroll a shop, or connect Google to the existing seller account."):outcome==="email-unavailable"?txt("Google ไม่ได้ส่งอีเมลที่ยืนยันแล้ว กรุณาเลือกบัญชี Google อื่น หรือใช้บัญชี Velnox เดิม","Google did not provide a verified email. Choose another Google account or use your existing Velnox account."):outcome==="conflict"?txt("บัญชีนี้เชื่อมกับบัญชีอื่นแล้ว หรือเซสชันหมดอายุ","Identity already linked elsewhere or session expired."):outcome==="cancelled"?txt("ยกเลิกการเข้าสู่ระบบแล้ว","Sign-in cancelled."):outcome==="failed"?(diagnostic?diagnostic+" ("+reason+")":txt("เข้าสู่ระบบไม่สำเร็จ กรุณาลองใหม่","Could not complete sign-in. Try again.")):null;
 async function start(){
  if(!intent||disabled||active.current||!available[intent].enabled)return;
  if(setupIntent){if(!buyer||!linkedAccount||intent!=="google"||!available.google.canSetPassword||!passwordValid)return;}
  else if(available[intent].passwordless||linkedAccount&&!password)return;
  const token=challenge.token??challenge.peek();if(!token)return;
  const p=intent,unlink=!setupIntent&&linkedAccount&&available[p].linked;active.current=true;autoArmed.current=false;setBusy(true);setError("");let redirected=false;
  try{
   const signal=AbortSignal.timeout(15000);
   if(linkedAccount)await confirmLinkedOwner(signal);
   const body=setupIntent?{mode:"set-password",newPassword,turnstileToken:token}:{mode:unlink?"unlink":linkedAccount?"link":"login",turnstileToken:token,...(linkedAccount?{password}:{})};
   const r=await fetch(endpoint(p,"start"),{method:"POST",credentials:"same-origin",cache:"no-store",redirect:"error",headers:{"Content-Type":"application/json"},body:JSON.stringify(body),signal});
   const j=await r.json();
   if(!r.ok||j.success!==true)throw Error(r.status===401?(setupIntent?"owner":"password"):r.status===429?"rate-limited":"failed");
   if(unlink){
    if(j.data?.unlinked!==true||j.data?.otherSessionsRevoked!==true)throw Error();
    await confirmLinkedOwner(signal);
    setAvailable(old=>({...old,[p]:{enabled:true,linked:false}}));setIntent(null);onIntentChange?.(false);return;
   }
   const u=new URL(j.data?.authorizationUrl),expected=p==="google"?"https://accounts.google.com/o/oauth2/v2/auth":"https://access.line.me/oauth2/v2.1/authorize";
   if(u.origin+u.pathname!==expected||u.username||u.password||u.hash||u.searchParams.get("redirect_uri")!==window.location.origin+endpoint(p,"callback"))throw Error();
   if(setupIntent&&expectedOwner){try{sessionStorage.setItem(setupMarker,JSON.stringify({owner:expectedOwner,at:Date.now()}))}catch{}}
   if(!linkedAccount&&p==="google")savePrimaryBuyerSocialReturn(new URLSearchParams(window.location.search).get("returnTo"));
   window.location.assign(u.toString());redirected=true;
  }catch(e){
   if(e instanceof Error&&e.message==="owner"){setAvailable({google:absent,line:absent});autoArmed.current=false;setIntent(null);setSetupIntent(false);onIntentChange?.(false);setStatusError(true);}
   setError(e instanceof Error&&e.message==="owner"?txt("ไม่สามารถยืนยันบัญชีปัจจุบัน กรุณาออกแล้วเข้าสู่ระบบใหม่","Could not confirm the current account. Sign in again."):e instanceof Error&&e.message==="password"?txt("ตรวจสอบรหัสผ่านและบัญชีอีกครั้ง","Check your password and account."):e instanceof Error&&e.message==="rate-limited"?txt("ลองหลายครั้งเกินไป กรุณารอสักครู่แล้วลองใหม่","Too many attempts. Wait a while before retrying."):txt("เชื่อมต่อไม่สำเร็จ กรุณาลองใหม่","Connection failed. Try again."));
   challenge.consume();
  }finally{setPassword("");setNewPassword("");setConfirmPassword("");if(!redirected){setBusy(false);active.current=false}}
 }
 // One deliberate click starts guest Google sign-in; once Cloudflare returns
 // a fresh token, start exactly once. An error never automatically retries.
 // Connected accounts/unlink still require an explicit password confirmation.
 useEffect(()=>{
  if(!linkedAccount&&intent==="google"&&autoArmed.current&&challenge.ready&&!disabled&&!busy){
    autoArmed.current=false;void start();
  }
 },[linkedAccount,intent,challenge.ready,disabled,busy,available.google.enabled]);
 return <section className="grid gap-2" aria-label={txt("บัญชีที่เชื่อมต่อ","Connected accounts")}>
 {notice&&<p role={linkedAccount&&outcome==="not-linked"?"status":"alert"} className="rounded-lg bg-amber-50 p-2 text-sm text-amber-900">{notice}</p>}
 {statusPending&&<p role="status" className="text-xs text-slate-600">{txt("กำลังตรวจสอบ Google…","Checking Google…")}</p>}
 {statusError&&!intent&&<div className="flex items-center justify-between gap-2 text-xs text-slate-600"><span>{txt("Google ยังไม่พร้อม ใช้อีเมลได้","Google unavailable. Use email instead.")}</span><Button type="button" size="sm" variant="ghost" disabled={statusPending||disabled} onClick={()=>setStatusRetry(n=>n+1)}>{txt("ลอง Google อีกครั้ง","Retry Google")}</Button></div>}
 {!linkedAccount&&!notice&&available.google.enabled&&!intent&&<p className="text-xs text-slate-600">{available.google.canRegister?txt("สมัครหรือเข้าสู่ระบบด้วย Google ได้ทันที สำหรับบัญชีเดิมให้เชื่อมในหน้าบัญชีก่อน","Create an account or sign in with Google. Existing accounts must connect Google first."):txt("เชื่อม Google กับบัญชีร้านค้าเดิมก่อน หรือสมัครร้านค้าผ่าน VelShop","Connect Google to an existing seller account or enroll your shop on VelShop.")}</p>}
 {outcome==="needs-shop"&&<a href="https://velshop.pages.dev/auth" className="text-sm text-brand underline">{txt("ไปที่ VelShop","Go to VelShop")}</a>}
 {outcome==="password-set"&&linkedAccount&&buyer&&!statusPending&&<p role="status" className={confirmedSetup?"rounded-lg bg-emerald-50 p-3 text-sm text-emerald-900":"rounded-lg bg-amber-50 p-3 text-sm text-amber-900"}>{confirmedSetup?txt("ยืนยันการตั้งรหัสผ่านแล้ว คุณใช้ Google หรืออีเมลกับรหัสผ่านใหม่ได้ เซสชันอุปกรณ์อื่นถูกยกเลิก","Password setup confirmed. You can now sign in with Google or your email and new password. Other sessions were signed out."):txt("ยังไม่สามารถยืนยันว่าตั้งรหัสผ่านสำเร็จ กรุณาตรวจสถานะหรือเข้า Google ใหม่","Password setup has not been confirmed. Check status or sign in with Google again.")}</p>}
 {linkedAccount&&available.google.passwordless&&<p className="text-xs text-slate-600">{txt("บัญชีนี้สมัครด้วย Google ให้ใช้ Google เข้าสู่ระบบ ไม่ต้องใช้รหัสผ่าน Velnox","This account was created with Google. Sign in using Google, without a Velnox password.")}</p>}
 {linkedAccount&&buyer&&available.google.canSetPassword&&!intent&&<Button type="button" className="min-h-11" disabled={disabled||busy||statusPending} onClick={()=>{autoArmed.current=false;setSetupIntent(true);setIntent("google");onIntentChange?.(true);setError("")}}>{txt("ตั้งรหัสผ่าน Velnox สำหรับแอป","Set a Velnox password for the app")}</Button>}
 {outcome==="linked"&&linkedAccount&&providers.some(p=>available[p].linked)&&<p role="status" className="text-xs text-brand">{txt("มีบัญชีที่เชื่อมต่อแล้ว ตรวจสอบสถานะด้านล่าง","Connected account confirmed. See status below.")}</p>}
 {providers.map(p=><Button key={p} type="button" variant="outline" className={"min-h-11 w-full h-auto "+(p==="line"?"bg-[#06C755] text-white hover:bg-[#05b34c]":"bg-white text-slate-700")} disabled={disabled||!available[p].enabled||busy||!!intent||p==="google"&&statusPending||linkedAccount&&available[p].passwordless===true} onClick={()=>{autoArmed.current=!linkedAccount&&p==="google";setSetupIntent(false);setIntent(p);onIntentChange?.(true);setPassword("");setError("")}}>{p==="google"?<GoogleIcon className="size-4 shrink-0"/>:<MessageCircle className="size-4 shrink-0"/>}{linkedAccount?(available[p].passwordless?txt("เข้าสู่ระบบด้วย ","Signed in with "):available[p].linked?txt("เชื่อมแล้ว · ยกเลิก ","Connected · Disconnect "):txt("เชื่อม ","Connect ")):txt("เข้าสู่ระบบด้วย ","Sign in with ")}{name(p)}{!available[p].enabled?" · "+txt("ยังไม่พร้อม","Unavailable"):""}</Button>)}
 {intent&&<div className="grid gap-2 rounded-lg border p-3">
 <p className="text-xs text-slate-600">{name(intent)}: {setupIntent?txt("ตั้งรหัสผ่านใหม่ แล้วเลือกบัญชี Google เดิมเพื่อยืนยัน ก่อนออกจากระบบในอุปกรณ์อื่น","Set a new password, then choose the same Google account to confirm and sign out other sessions."):linkedAccount?(available[intent].linked?txt("ยืนยันรหัสผ่านเพื่อยกเลิกการเชื่อมต่อและออกจากระบบในอุปกรณ์อื่น","Confirm your password to disconnect and sign out other devices."):txt("ยืนยันรหัสผ่านของบัญชี Velnox ก่อนเชื่อม","Confirm your Velnox password to connect.")):txt("กำลังตรวจความปลอดภัย หากต้องยืนยันให้ทำเพียงครั้งเดียว","Checking security. Complete the challenge if needed.")}</p>
 {setupIntent&&<div className="grid gap-2"><label className="grid gap-1 text-sm">{txt("รหัสผ่านใหม่","New password")}<Input type="password" autoComplete="new-password" minLength={8} maxLength={128} value={newPassword} disabled={busy} onChange={e=>setNewPassword(e.target.value)}/></label><label className="grid gap-1 text-sm">{txt("ยืนยันรหัสผ่านใหม่","Confirm new password")}<Input type="password" autoComplete="new-password" minLength={8} maxLength={128} value={confirmPassword} disabled={busy} onChange={e=>setConfirmPassword(e.target.value)}/></label><p className="text-xs text-slate-600">{txt("อย่างน้อย 8 ตัวอักษร มีตัวอักษรภาษาอังกฤษและตัวเลข","At least 8 characters with a letter and a number.")}</p>{confirmPassword&&newPassword!==confirmPassword&&<p role="alert" className="text-xs text-red-700">{txt("รหัสผ่านไม่ตรงกัน","Passwords do not match.")}</p>}</div>}
 {linkedAccount&&!setupIntent&&<Input type="password" autoComplete="current-password" maxLength={128} aria-label={txt("รหัสผ่าน Velnox","Velnox password")} value={password} onChange={e=>setPassword(e.target.value)}/>}
 <div ref={challenge.containerRef} className="max-w-full overflow-x-auto" data-testid="social-turnstile-widget"/><TurnstileStatus verification={challenge} busy={busy}/>
 {(linkedAccount||intent!=="google"||error)&&<Button type="button" disabled={disabled||busy||!challenge.ready||(setupIntent?!passwordValid:linkedAccount&&!password)} onClick={start}>{busy&&<Loader2 className="size-4 animate-spin"/>}{setupIntent?txt("ยืนยันกับ Google","Confirm with Google"):linkedAccount&&available[intent].linked?txt("ยืนยันยกเลิกการเชื่อมต่อ","Confirm disconnect"):txt("ดำเนินการต่อ","Continue")}</Button>}
 {!linkedAccount&&intent==="google"&&busy&&<p role="status" className="flex items-center gap-2 text-sm text-brand"><Loader2 className="size-4 animate-spin"/>{txt("กำลังเปิด Google…","Opening Google…")}</p>}
 <Button type="button" variant="ghost" disabled={busy} onClick={()=>{autoArmed.current=false;setIntent(null);setSetupIntent(false);setNewPassword("");setConfirmPassword("");onIntentChange?.(false);setPassword("");setError("")}}>{txt("ยกเลิก","Cancel")}</Button></div>}
 {error&&<p role="alert" className="text-xs text-red-700">{error}</p>}
 </section>;
}
