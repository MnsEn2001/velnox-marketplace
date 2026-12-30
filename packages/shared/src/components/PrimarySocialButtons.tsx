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
type Availability={enabled:boolean;linked:boolean;canRegister?:boolean;passwordless?:boolean};
const providers=["google","line"] as const;
const absent={enabled:false,linked:false};
const name=(p:Provider)=>p==="google"?"Google":"LINE";
function endpoint(p:Provider,op:string){return "/api/auth/"+(window.location.origin==="https://velshop.pages.dev"?"provisional":"provisional-seller")+"/social/"+p+"/"+op}

export function PrimarySocialButtons({linkedAccount=false,onIntentChange,disabled=false}:{linkedAccount?:boolean;onIntentChange?:(active:boolean)=>void;disabled?:boolean}){
 const {lang}=useLanguage();const txt=(th:string,en:string)=>lang==="th"?th:en;
 const [available,setAvailable]=useState<Record<Provider,Availability>>({google:absent,line:absent});
 const [intent,setIntent]=useState<Provider|null>(null),[password,setPassword]=useState(""),[error,setError]=useState(""),[busy,setBusy]=useState(false);
 const active=useRef(false);
 const challenge=useTurnstile({enabled:!!intent,action:"social_start",appearance:"interaction-only"});
 useEffect(()=>{
  if(!["https://velshop.pages.dev","https://velseller.pages.dev"].includes(window.location.origin))return;
  const ctl=new AbortController();const timeout=setTimeout(()=>ctl.abort(),15000);
  Promise.all(providers.map(async p=>{
    try{const r=await fetch(endpoint(p,"status"),{credentials:"same-origin",cache:"no-store",redirect:"error",signal:ctl.signal});
      const j=await r.json();return [p,r.ok&&j.success===true&&j.data?.provider===p&&j.data.enabled===true?{enabled:true,linked:j.data.linked===true,canRegister:j.data.canRegister===true,passwordless:j.data.passwordless===true}:absent] as const;
    }catch{return [p,absent] as const}
  })).then(entries=>{if(!ctl.signal.aborted)setAvailable(Object.fromEntries(entries) as Record<Provider,Availability>)}).finally(()=>clearTimeout(timeout));
  return()=>{ctl.abort();clearTimeout(timeout)};
 },[linkedAccount]);
 const outcome=typeof window!=="undefined"?new URLSearchParams(window.location.search).get("social"):null;
 const notice=outcome==="not-linked"?txt("อีเมลนี้มีบัญชี Velnox อยู่แล้ว กรุณาเข้าด้วยรหัสผ่านเดิม แล้วเชื่อม Google ในหน้าบัญชี","An existing Velnox account needs linking. Sign in with its original password and connect Google."):outcome==="needs-shop"?txt("ยังไม่พบร้านค้าที่ใช้งานได้ กรุณาเข้าสู่ VelShop ด้วย Google แล้วสมัครร้านค้าก่อน หรือเชื่อม Google กับบัญชีร้านค้าเดิม","No eligible shop found. Sign in with Google on VelShop and enroll a shop, or connect Google to the existing seller account."):outcome==="email-unavailable"?txt("Google ไม่ได้ส่งอีเมลที่ยืนยันแล้ว กรุณาเลือกบัญชี Google อื่น หรือใช้บัญชี Velnox เดิม","Google did not provide a verified email. Choose another Google account or use your existing Velnox account."):outcome==="conflict"?txt("บัญชีนี้เชื่อมกับบัญชีอื่นแล้ว หรือเซสชันหมดอายุ","Identity already linked elsewhere or session expired."):outcome==="cancelled"?txt("ยกเลิกการเข้าสู่ระบบแล้ว","Sign-in cancelled."):outcome==="failed"?txt("เข้าสู่ระบบไม่สำเร็จ กรุณาลองใหม่","Could not complete sign-in. Try again."):null;
 async function start(){
  if(!intent||disabled||active.current||available[intent].passwordless||!available[intent].enabled||linkedAccount&&!password)return;
  const token=challenge.token??challenge.peek();if(!token)return;
  const p=intent,unlink=linkedAccount&&available[p].linked;active.current=true;setBusy(true);setError("");
  try{
   const r=await fetch(endpoint(p,"start"),{method:"POST",credentials:"same-origin",cache:"no-store",redirect:"error",headers:{"Content-Type":"application/json"},body:JSON.stringify({mode:unlink?"unlink":linkedAccount?"link":"login",turnstileToken:token,...(linkedAccount?{password}:{})}),signal:AbortSignal.timeout(15000)});
   const j=await r.json();
   if(!r.ok||j.success!==true)throw Error(r.status===401?"password":"failed");
   if(unlink){
    if(j.data?.unlinked!==true||j.data?.otherSessionsRevoked!==true)throw Error();
    setAvailable(old=>({...old,[p]:{enabled:true,linked:false}}));setIntent(null);onIntentChange?.(false);return;
   }
   const u=new URL(j.data?.authorizationUrl),expected=p==="google"?"https://accounts.google.com/o/oauth2/v2/auth":"https://access.line.me/oauth2/v2.1/authorize";
   if(u.origin+u.pathname!==expected||u.username||u.password||u.hash||u.searchParams.get("redirect_uri")!==window.location.origin+endpoint(p,"callback"))throw Error();
   window.location.assign(u.toString());
  }catch(e){
   setError(e instanceof Error&&e.message==="password"?txt("ตรวจสอบรหัสผ่านและบัญชีอีกครั้ง","Check your password and account."):txt("เชื่อมต่อไม่สำเร็จ กรุณาลองใหม่","Connection failed. Try again."));
   challenge.consume();
  }finally{setPassword("");setBusy(false);active.current=false}
 }
 return <section className="grid gap-2" aria-label={txt("บัญชีที่เชื่อมต่อ","Connected accounts")}>
 {notice&&<p role="alert" className="rounded-lg bg-amber-50 p-2 text-sm text-amber-900">{notice}</p>}
 {!linkedAccount&&!notice&&available.google.enabled&&!intent&&<p className="text-xs text-slate-600">{available.google.canRegister?txt("สมัครหรือเข้าสู่ระบบด้วย Google ได้ทันที สำหรับบัญชีเดิมให้เชื่อมในหน้าบัญชีก่อน","Create an account or sign in with Google. Existing accounts must connect Google first."):txt("เชื่อม Google กับบัญชีร้านค้าเดิมก่อน หรือสมัครร้านค้าผ่าน VelShop","Connect Google to an existing seller account or enroll your shop on VelShop.")}</p>}
 {outcome==="needs-shop"&&<a href="https://velshop.pages.dev/auth" className="text-sm text-brand underline">{txt("ไปที่ VelShop","Go to VelShop")}</a>}
 {linkedAccount&&available.google.passwordless&&<p className="text-xs text-slate-600">{txt("บัญชีนี้สมัครด้วย Google ให้ใช้ Google เข้าสู่ระบบ ไม่ต้องใช้รหัสผ่าน Velnox","This account was created with Google. Sign in using Google, without a Velnox password.")}</p>}
 {outcome==="linked"&&linkedAccount&&providers.some(p=>available[p].linked)&&<p role="status" className="text-xs text-brand">{txt("มีบัญชีที่เชื่อมต่อแล้ว ตรวจสอบสถานะด้านล่าง","Connected account confirmed. See status below.")}</p>}
 {providers.map(p=><Button key={p} type="button" variant="outline" className={"min-h-11 w-full h-auto "+(p==="line"?"bg-[#06C755] text-white hover:bg-[#05b34c]":"bg-white text-slate-700")} disabled={disabled||!available[p].enabled||busy||intent===p||linkedAccount&&available[p].passwordless===true} onClick={()=>{setIntent(p);onIntentChange?.(true);setPassword("");setError("");if(intent)challenge.reset()}}>{p==="google"?<GoogleIcon className="size-4 shrink-0"/>:<MessageCircle className="size-4 shrink-0"/>}{linkedAccount?(available[p].passwordless?txt("เข้าสู่ระบบด้วย ","Signed in with "):available[p].linked?txt("เชื่อมแล้ว · ยกเลิก ","Connected · Disconnect "):txt("เชื่อม ","Connect ")):txt("เข้าสู่ระบบด้วย ","Sign in with ")}{name(p)}{!available[p].enabled?" · "+txt("ยังไม่พร้อม","Unavailable"):""}</Button>)}
 {intent&&<div className="grid gap-2 rounded-lg border p-3">
 <p className="text-xs text-slate-600">{name(intent)}: {linkedAccount?(available[intent].linked?txt("ยืนยันรหัสผ่านเพื่อยกเลิกการเชื่อมต่อและออกจากระบบในอุปกรณ์อื่น","Confirm your password to disconnect and sign out other devices."):txt("ยืนยันรหัสผ่านของบัญชี Velnox ก่อนเชื่อม","Confirm your Velnox password to connect.")):txt("ตรวจความปลอดภัยก่อนดำเนินการ","Security check before continuing.")}</p>
 {linkedAccount&&<Input type="password" autoComplete="current-password" maxLength={128} aria-label={txt("รหัสผ่าน Velnox","Velnox password")} value={password} onChange={e=>setPassword(e.target.value)}/>}
 <div ref={challenge.containerRef} className="max-w-full overflow-x-auto" data-testid="social-turnstile-widget"/><TurnstileStatus verification={challenge} busy={busy}/>
 <Button type="button" disabled={disabled||busy||!challenge.ready||linkedAccount&&!password} onClick={start}>{busy&&<Loader2 className="size-4 animate-spin"/>}{linkedAccount&&available[intent].linked?txt("ยืนยันยกเลิกการเชื่อมต่อ","Confirm disconnect"):txt("ดำเนินการต่อ","Continue")}</Button>
 <Button type="button" variant="ghost" disabled={busy} onClick={()=>{setIntent(null);onIntentChange?.(false);setPassword("");setError("")}}>{txt("ยกเลิก","Cancel")}</Button></div>}
 {error&&<p role="alert" className="text-xs text-red-700">{error}</p>}
 </section>;
}
