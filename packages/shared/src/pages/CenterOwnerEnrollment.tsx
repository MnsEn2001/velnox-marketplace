import {useEffect,useRef,useState,type FormEvent,type ClipboardEvent} from "react";
import {Card,CardContent,CardHeader,CardTitle} from "@velnox/shared/components/ui/card";
import {Input} from "@velnox/shared/components/ui/input";
import {Button} from "@velnox/shared/components/ui/button";
import {Logo} from "@velnox/shared/components/Logo";
import {useLanguage,SUPPORTED_LANGUAGES,type Language} from "@velnox/shared/lib/i18n";
import {pastedCenterTotp} from "@velnox/shared/lib/center-auth-ui";
import {Eye,EyeOff,Loader2,ShieldCheck} from "lucide-react";

const TOKEN=/^[a-f0-9]{64}$/;
const TIMEOUT_MS=15000;
type InviteInfo={email:string;name:string};
type InvitePhase="checking"|"ready"|"retry"|"unavailable"|"uncertain";
type ErrorKind="invalid"|"checkFailed"|"rateLimited"|"changed"|"wrongCode"|"crypto"|"finishDenied"|"finishUnknown"|"paste"|"clipboard";
function base32(bytes:Uint8Array){
 const alphabet="ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";let bits=0,acc=0,output="";
 for(const byte of bytes){acc=(acc<<8)|byte;bits+=8;while(bits>=5){bits-=5;output+=alphabet[(acc>>bits)&31];}}
 if(bits)output+=alphabet[(acc<<(5-bits))&31];return output;
}
// Local preflight only. The server still independently verifies TOTP, the
// one-use invitation and rate limits, and makes enrollment atomic.
// Match the existing new-invitation algorithm; existing staff algorithms are
// selected from their encrypted stored enrollment by the server, not the UI.
async function matchesCurrentCode(seed:Uint8Array,code:string){
 const key=await crypto.subtle.importKey("raw",new Uint8Array(seed),{name:"HMAC",hash:"SHA-1"},false,["sign"]);
 const counter=Math.floor(Date.now()/30000);
 for(const step of [counter,counter-1,counter+1]){
  const input=new ArrayBuffer(8);new DataView(input).setBigUint64(0,BigInt(step),false);
  const mac=new Uint8Array(await crypto.subtle.sign("HMAC",key,input));
  const offset=mac[mac.length-1]!&15;
  const value=new DataView(mac.buffer).getUint32(offset,false)&0x7fffffff;
  if(String(value%1000000).padStart(6,"0")===code)return true;
 }
 return false;
}
function parseInfo(value:unknown):InviteInfo|null{
 if(!value||typeof value!=="object"||Array.isArray(value))return null;
 const v=value as Record<string,unknown>;
 if(typeof v.email!=="string"||v.email.length>254||!v.email.includes("@")||
    typeof v.name!=="string"||!v.name.trim()||v.name.length>120)return null;
 return {email:v.email,name:v.name};
}
export default function CenterOwnerEnrollment({token}:{token:string}){
 const {lang,setLang,t}=useLanguage();
 const tr=(th:string,en:string)=>lang==="th"?th:en;
 const [info,setInfo]=useState<InviteInfo|null>(null),[seed,setSeed]=useState<Uint8Array|null>(null);
 const [password,setPassword]=useState(""),[confirm,setConfirm]=useState(""),[totp,setTotp]=useState("");
 const [showPassword,setShowPassword]=useState(false),[showConfirm,setShowConfirm]=useState(false);
 const [busy,setBusy]=useState(false),[error,setError]=useState<ErrorKind|null>(null),[done,setDone]=useState(false),[copied,setCopied]=useState(false);
 const [phase,setPhase]=useState<InvitePhase>("checking"),[checkRevision,setCheckRevision]=useState(0),[rechecked,setRechecked]=useState(false);
 const inFlight=useRef(false),seedRef=useRef<Uint8Array|null>(null),infoRef=useRef<InviteInfo|null>(null),finishController=useRef<AbortController|null>(null),mounted=useRef(false);
 const otpInput=useRef<HTMLInputElement>(null);
 useEffect(()=>{
  mounted.current=true;
  return()=>{mounted.current=false;seedRef.current?.fill(0);seedRef.current=null;infoRef.current=null;finishController.current?.abort();};
 },[]);
 function clearSensitive(){
  seedRef.current?.fill(0);seedRef.current=null;setSeed(null);setPassword("");setConfirm("");setTotp("");setShowPassword(false);setShowConfirm(false);setCopied(false);
 }
 useEffect(()=>{
  const controller=new AbortController();let active=true;
  if(!TOKEN.test(token)){setPhase("unavailable");setError("invalid");return;}
  setPhase("checking");setError(null);setRechecked(false);
  const timer=setTimeout(()=>controller.abort(),TIMEOUT_MS);
  (async()=>{
   try{
    const r=await fetch("/api/center-qa/owner-invite/info",{method:"POST",headers:{"Content-Type":"application/json",Accept:"application/json"},credentials:"same-origin",cache:"no-store",redirect:"error",body:JSON.stringify({inviteToken:token}),signal:controller.signal});
    const d=await r.json().catch(()=>null);
    if(!active)return;
    if([400,401,403,404,409].includes(r.status)){
     setPhase("unavailable");setError("invalid");clearSensitive();return;
    }
    if(r.status===429){setPhase("retry");setError("rateLimited");return;}
    const next=r.ok&&d?.success===true?parseInfo(d.data):null;
    if(!next)throw Error();
    // After an unconfirmed finish, verify that the very same invitation is
    // still usable before another write. Never regenerate the authenticator key.
    if(infoRef.current){
     if(infoRef.current.email!==next.email||infoRef.current.name!==next.name||!seedRef.current){
      setPhase("unavailable");setError("changed");clearSensitive();return;
     }
     setRechecked(true);
    }else{
     const generated=crypto.getRandomValues(new Uint8Array(32));
     infoRef.current=next;seedRef.current=generated;setInfo(next);setSeed(generated);
    }
    setPhase("ready");
   }catch{if(active){setPhase("retry");setError("checkFailed");}}
   finally{clearTimeout(timer);}
  })();
  return()=>{active=false;clearTimeout(timer);controller.abort();};
 },[token,checkRevision]);
 useEffect(()=>{if(phase==="ready"&&rechecked)otpInput.current?.focus({preventScroll:true});},[phase,rechecked]);
 function checkAgain(){
  if(busy||inFlight.current||phase==="checking")return;
  setPhase("checking");setError(null);setRechecked(false);setTotp("");setCheckRevision(n=>n+1);
 }
 async function enroll(e:FormEvent){
  e.preventDefault();
  if(inFlight.current||phase!=="ready"||!info||!seed||password.length<8||password.length>128||password!==confirm||!/^\d{6}$/.test(totp))return;
  inFlight.current=true;setBusy(true);setError(null);setRechecked(false);
  const controller=new AbortController();finishController.current=controller;
  let submitted=false,timer:ReturnType<typeof setTimeout>|undefined;
  try{
   if(!await matchesCurrentCode(seed,totp)){
    if(mounted.current)setError("wrongCode");
    return;
   }
   if(!mounted.current||controller.signal.aborted)return;
   const seedHex=Array.from(seed,x=>x.toString(16).padStart(2,"0")).join("");
   submitted=true;timer=setTimeout(()=>controller.abort(),TIMEOUT_MS);
   const r=await fetch("/api/center-qa/owner-invite/finish",{method:"POST",headers:{"Content-Type":"application/json",Accept:"application/json"},credentials:"same-origin",cache:"no-store",redirect:"error",body:JSON.stringify({inviteToken:token,password,seedHex,totp,algorithm:"SHA-1"}),signal:controller.signal});
   const d=await r.json().catch(()=>null);
   if(!mounted.current)return;
   if(r.ok&&d?.success===true&&d.data?.enrolled===true){
    clearSensitive();setDone(true);return;
   }
   setPhase("uncertain");setError(r.status===429?"rateLimited":[400,401,403,404,409].includes(r.status)?"finishDenied":"finishUnknown");
  }catch{if(mounted.current){if(submitted){setPhase("uncertain");setError("finishUnknown");}else setError("crypto");}}
  finally{
   if(timer!==undefined)clearTimeout(timer);
   if(finishController.current===controller)finishController.current=null;
   inFlight.current=false;
   if(mounted.current){setTotp("");setShowPassword(false);setShowConfirm(false);setBusy(false);}
  }
 }
 const messages:Record<ErrorKind,string>={
  invalid:tr("คำเชิญไม่ถูกต้อง หมดอายุ หรือถูกใช้ไปแล้ว หากเคยส่งการตั้งค่าและไม่ได้รับผล ให้ลองเข้าสู่ระบบด้วย Authenticator เดิม","The invitation is invalid, expired, or already used. If you previously submitted setup without confirmation, try signing in with the existing authenticator."),
  checkFailed:tr("ยังตรวจคำเชิญไม่สำเร็จ กรุณาลองตรวจคำเชิญเดิมอีกครั้งโดยไม่รีเฟรชหน้านี้","Could not check the invitation. Retry the same invitation without reloading this page."),
  rateLimited:tr("มีคำขอมากเกินไป กรุณารอสักครู่แล้วตรวจคำเชิญเดิมอีกครั้ง","Too many requests. Wait before checking the same invitation again."),
  changed:tr("รายละเอียดคำเชิญเปลี่ยนแปลง ไม่สามารถตั้งค่าต่อได้","The invitation details changed. Setup cannot continue."),
  wrongCode:tr("รหัส 6 หลักไม่ตรงกับคีย์บนหน้านี้ ตรวจสอบ SHA-1, เวลาอัตโนมัติ และลองรหัสใหม่จากแอป Authenticator","The code does not match this setup key. Check SHA-1 and automatic time, then use a fresh authenticator code."),
  crypto:tr("ไม่สามารถตรวจรหัสบนอุปกรณ์นี้ได้ กรุณาลองใหม่","Could not verify the authenticator code on this device. Try again."),
  finishDenied:tr("ระบบยังไม่สามารถยืนยันบัญชีได้ ตรวจคำเชิญเดิมก่อนส่งอีกครั้ง หรือเข้าสู่ระบบด้วย Authenticator เดิมหากตั้งค่าไปแล้ว","Enrollment was not confirmed. Check the same invitation before submitting again, or sign in using the existing authenticator if setup was completed."),
  finishUnknown:tr("ผลการตั้งค่ายังไม่ยืนยัน อย่าสร้างคีย์ Authenticator ใหม่ หากตั้งค่าไปแล้วให้ลองเข้าสู่ระบบก่อน หรือเช็กคำเชิญเดิมก่อนส่งอีกครั้ง","The setup result is unknown. Do not create a new authenticator key. Try signing in if setup completed, or check the same invitation before submitting again."),
  paste:tr("กรุณาวางรหัส 6 หลักจาก Authenticator เท่านั้น","Paste exactly six authenticator digits."),
  clipboard:tr("คัดลอกอัตโนมัติไม่ได้ กรุณาเลือกคัดลอกคีย์ด้านบน","Automatic copying failed. Select and copy the key above."),
 };
 const disabled=busy||phase!=="ready";
 const validPassword=password.length>=8&&password.length<=128;
 const mismatch=!!confirm&&password!==confirm;
 function pasteOtp(e:ClipboardEvent<HTMLInputElement>){
  e.preventDefault();const value=pastedCenterTotp(e.clipboardData.getData("text"));
  if(value===null){setTotp("");setError("paste");return;}
  setTotp(value);if(error==="paste")setError(null);
 }
 const loginLink=tr("เข้าสู่ VelCenter","Sign in to VelCenter");
 return <main className="min-h-[100dvh] flex items-center justify-center bg-background px-3 py-6 sm:px-4 sm:py-8">
  <Card className="w-full max-w-lg min-w-0 rounded-squircle-lg"><CardHeader className="px-4 sm:px-6"><div className="flex flex-wrap items-center justify-between gap-2"><Logo/><select className="min-h-11 rounded-squircle border bg-white px-2 text-sm" aria-label={t("auth.languageSelector")} value={lang} onChange={e=>setLang(e.target.value as Language)}>{SUPPORTED_LANGUAGES.map(l=><option key={l.code} value={l.code}>{l.label}</option>)}</select></div><CardTitle>{tr("ตั้งค่าบัญชีเจ้าของบริษัท","Set up company owner account")}</CardTitle></CardHeader>
   <CardContent className="grid min-w-0 gap-4 px-4 sm:px-6">
    {done?<><p role="status" className="flex gap-2 rounded-squircle bg-accent p-3 text-sm"><ShieldCheck className="size-5 shrink-0 text-brand-strong" aria-hidden/>{tr("สร้างบัญชีเจ้าของบริษัทเรียบร้อยแล้ว รอรหัสยืนยันใหม่จากแอป Authenticator ก่อนเข้าสู่ระบบ","Owner account set up. Wait for a fresh authenticator code before signing in.")}</p><Button asChild className="min-h-11"><a href="/auth">{loginLink}</a></Button></>:
    <>
     {error&&<p role="alert" className="rounded-squircle bg-red-50 p-3 text-sm text-red-800">{messages[error]}</p>}
     {phase==="checking"&&<p role="status" className="flex items-center gap-2 text-sm"><Loader2 className="size-4 animate-spin" aria-hidden/>{tr("กำลังตรวจคำเชิญ…","Checking invitation…")}</p>}
     {(phase==="retry"||phase==="uncertain")&&<div className="grid gap-2 rounded-squircle border bg-muted p-3 text-sm">
      <p>{info?tr("เก็บรายการ Authenticator เดิมไว้ และอย่ารีเฟรชหน้านี้","Keep your existing authenticator entry and do not reload this page."):tr("ตรวจคำเชิญเดิมใหม่โดยไม่ต้องเปิดลิงก์ซ้ำ","Check the same invitation again without reopening its link.")}</p>
      <Button type="button" variant="outline" className="min-h-11 h-auto whitespace-normal" disabled={busy} onClick={checkAgain}>{info?tr("ตรวจคำเชิญก่อนส่งอีกครั้ง","Check invitation before retrying"):tr("ตรวจคำเชิญอีกครั้ง","Retry invitation check")}</Button>
      {info&&<Button asChild variant="ghost" className="min-h-11"><a href="/auth">{loginLink}</a></Button>}
     </div>}
     {rechecked&&phase==="ready"&&<p role="status" className="rounded-squircle bg-accent p-3 text-sm">{tr("คำเชิญเดิมยังใช้งานได้ ใช้คีย์เดิมและกรอกรหัสใหม่จาก Authenticator","The same invitation is still usable. Keep the current key and enter a fresh authenticator code.")}</p>}
     {info&&seed&&phase!=="unavailable"&&<form className="grid min-w-0 gap-3" onSubmit={enroll}>
      <p className="text-sm break-all">{info.name} · {info.email}</p>
      <p className="text-sm">{tr("ตั้งรหัสผ่าน 8–128 ตัวอักษร แนะนำรหัสผ่านที่ยาวและไม่ใช้ซ้ำ จากนั้นเพิ่มบัญชีใหม่ด้วย Google Authenticator หรือแอป Authenticator ทั่วไป","Choose a unique password of 8–128 characters and add a new account in Google Authenticator or another authenticator app.")}</p>
      <div className="rounded-squircle border p-3 text-sm min-w-0"><p className="font-medium">{tr("คีย์สำหรับ Authenticator (เก็บไว้ในอุปกรณ์ของคุณเท่านั้น)","Authenticator key (keep it only on your device)")}</p><code className="block break-all select-all">{base32(seed)}</code>
       <div className="mt-3 grid gap-2 sm:flex sm:flex-wrap">
        <Button type="button" variant="outline" className="min-h-11 h-auto whitespace-normal" disabled={busy} onClick={async()=>{try{if(!navigator.clipboard)throw Error();await navigator.clipboard.writeText(base32(seed));setCopied(true);if(error==="clipboard")setError(null);}catch{setError("clipboard");}}}>{copied?tr("คัดลอกแล้ว","Copied"):tr("คัดลอกคีย์","Copy key")}</Button>
        <Button asChild variant="outline" className="min-h-11 h-auto whitespace-normal"><a href={"otpauth://totp/"+encodeURIComponent("Velnox:"+info.email)+"?secret="+base32(seed)+"&issuer=Velnox&algorithm=SHA1&digits=6&period=30"}>{tr("เปิดแอป Authenticator","Open authenticator app")}</a></Button>
       </div>{copied&&<p role="status" className="mt-1 text-xs text-muted-foreground">{tr("คัดลอกคีย์ไว้ในคลิปบอร์ดแล้ว อย่าส่งต่อให้ผู้อื่น","Key copied to your clipboard. Do not share it.")}</p>}
       <ol className="mt-2 list-decimal space-y-1 pl-5 text-xs text-muted-foreground">
        <li>{tr("เพิ่มบัญชีใหม่ในแอป Authenticator แบบกรอกคีย์เอง แล้วใส่คีย์จากด้านบนให้ครบ","Add an account manually and enter the entire key above.")}</li>
        <li>{tr("เลือก TOTP (ตามเวลา), SHA-1 (ค่ามาตรฐาน), 6 หลัก, 30 วินาที หากแอปไม่มีตัวเลือก SHA-1 ให้ใช้ค่าเริ่มต้น","Choose time-based TOTP, SHA-1 (standard), six digits, 30 seconds. If the app has no SHA-1 option, use its default.")}</li>
        <li>{tr("เปิดการตั้งวันที่และเวลาอัตโนมัติ แล้วกรอกรหัส 6 หลักที่เพิ่งแสดงในแอป","Enable automatic date and time and enter a fresh six-digit code.")}</li>
       </ol><p className="mt-2 text-xs font-medium">{tr("อย่ารีเฟรชหรือเปิดหน้านี้ใหม่ระหว่างตั้งค่า เพราะจะสร้างคีย์ใหม่ หากเปิดใหม่แล้วให้เพิ่มบัญชีด้วยคีย์ปัจจุบันอีกครั้ง","Do not reload or reopen during setup: that would generate a new key. If you reopen, use the current displayed key.")}</p>
      </div>
      <div className="grid gap-1 text-sm">
       <label htmlFor="owner-new-password">{tr("รหัสผ่านใหม่","New password")}</label>
       <div className="relative"><Input id="owner-new-password" aria-label={tr("รหัสผ่านใหม่","New password")} required minLength={8} maxLength={128} type={showPassword?"text":"password"} autoComplete="new-password" value={password} onChange={e=>setPassword(e.target.value)} disabled={disabled} aria-describedby="owner-password-help" aria-invalid={!!password&&!validPassword} className="min-h-11 pr-12"/>
        <button type="button" className="absolute inset-y-0 right-0 w-11 flex items-center justify-center text-slate-500" aria-label={tr("แสดงหรือซ่อนรหัสผ่านใหม่","Show or hide new password")} aria-pressed={showPassword} disabled={disabled} onClick={()=>setShowPassword(x=>!x)}>{showPassword?<EyeOff className="size-4"/>:<Eye className="size-4"/>}</button>
       </div>
       <p id="owner-password-help" className={"text-xs "+(password&&!validPassword?"text-red-700":"text-muted-foreground")}>{tr("อย่างน้อย 8 ตัวอักษร สูงสุด 128 ตัวอักษร","At least eight characters, maximum 128.")}</p>
      </div>
      <div className="grid gap-1 text-sm">
       <label htmlFor="owner-confirm-password">{tr("ยืนยันรหัสผ่าน","Confirm password")}</label>
       <div className="relative"><Input id="owner-confirm-password" aria-label={tr("ยืนยันรหัสผ่าน","Confirm password")} required minLength={8} maxLength={128} type={showConfirm?"text":"password"} autoComplete="new-password" value={confirm} onChange={e=>setConfirm(e.target.value)} disabled={disabled} aria-invalid={mismatch} aria-describedby={mismatch?"owner-confirm-help":undefined} className="min-h-11 pr-12"/>
        <button type="button" className="absolute inset-y-0 right-0 w-11 flex items-center justify-center text-slate-500" aria-label={tr("แสดงหรือซ่อนยืนยันรหัสผ่าน","Show or hide confirmation password")} aria-pressed={showConfirm} disabled={disabled} onClick={()=>setShowConfirm(x=>!x)}>{showConfirm?<EyeOff className="size-4"/>:<Eye className="size-4"/>}</button>
       </div>
       {mismatch&&<p id="owner-confirm-help" className="text-xs text-red-700">{tr("รหัสผ่านทั้งสองช่องไม่ตรงกัน","The two passwords do not match.")}</p>}
      </div>
      <label className="grid gap-1 text-sm">{tr("รหัส Authenticator 6 หลัก","Six-digit authenticator code")}<Input ref={otpInput} required inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} value={totp} onChange={e=>{setTotp(e.target.value.replace(/\D/g,""));if(error==="paste")setError(null);}} onPaste={pasteOtp} disabled={disabled} className="min-h-11 tracking-[.25em]" aria-label={tr("รหัส Authenticator 6 หลัก","Six-digit authenticator code")}/></label>
      <Button className="min-h-11 h-auto whitespace-normal" disabled={disabled||!validPassword||password!==confirm||!/^\d{6}$/.test(totp)} type="submit">{busy?tr("กำลังตั้งค่า…","Setting up…"):tr("สร้างบัญชีเจ้าของบริษัท","Set up owner account")}</Button>
     </form>}
     <a className="inline-flex min-h-11 items-center text-sm underline" href="/auth">{tr("กลับหน้าเข้าสู่ระบบ","Back to sign-in")}</a>
    </>}
   </CardContent>
  </Card>
 </main>;
}
