import {useEffect,useRef,useState,type FormEvent} from "react";
import {LockKeyhole,Loader2} from "lucide-react";
import {Button} from "@velnox/shared/components/ui/button";
import {Input} from "@velnox/shared/components/ui/input";
import {useLanguage} from "@velnox/shared/lib/i18n";

const prefix="/api/auth/provisional/";
export default function PrimaryPasswordChange({owner}:{owner:string}){
 const {lang}=useLanguage(),thai=lang==="th",txt=(a:string,b:string)=>thai?a:b;
 const [enabled,setEnabled]=useState(false),[current,setCurrent]=useState(""),[next,setNext]=useState(""),[confirm,setConfirm]=useState("");
 const [busy,setBusy]=useState(false),[error,setError]=useState("");
 const lock=useRef(false),controller=useRef<AbortController|null>(null);
 useEffect(()=>{
  const c=new AbortController();controller.current=c;
  fetch(prefix+"status",{credentials:"same-origin",cache:"no-store",redirect:"error",signal:AbortSignal.any([c.signal,AbortSignal.timeout(10000)])})
   .then(async r=>{const d=r.ok?(await r.json()).data:null;if(!c.signal.aborted)setEnabled(d?.accountType==="marketplace"&&d?.passwordChange===true);}).catch(()=>{});
  return()=>{controller.current?.abort();};
 },[owner]);
 const valid=!!current&&current.length<=128&&next.length<=128&&Array.from(next).length>=8&&/[A-Za-z]/.test(next)&&/[0-9]/.test(next)&&next===confirm&&current!==next;
 async function change(e:FormEvent){
  e.preventDefault();if(lock.current||!enabled||!valid)return;
  lock.current=true;setBusy(true);setError("");
  const c=new AbortController();controller.current=c;
  const body={currentPassword:current,newPassword:next};
  function clear(){setCurrent("");setNext("");setConfirm("");}
  try{
   const me=await fetch(prefix+"me",{credentials:"same-origin",cache:"no-store",redirect:"error",signal:AbortSignal.any([c.signal,AbortSignal.timeout(10000)])});
   const meData=me.ok?(await me.json()).data?.user:null;
   if(c.signal.aborted)return;
   if(meData?.accountType!=="marketplace"||meData?.accountId!==owner){clear();setError(txt("บัญชีเปลี่ยน กรุณาเข้าสู่ระบบอีกครั้ง","Account changed. Sign in again."));setEnabled(false);return;}
   const result=await fetch(prefix+"change-password",{method:"POST",credentials:"same-origin",cache:"no-store",redirect:"error",signal:AbortSignal.any([c.signal,AbortSignal.timeout(20000)]),headers:{"Content-Type":"application/json","X-Velnox-Password-Owner":owner},body:JSON.stringify(body)});
   const payload=await result.json().catch(()=>null);if(c.signal.aborted)return;clear();
   if(result.ok&&payload?.success===true&&payload.data?.owner===owner&&payload.data?.changed===true&&payload.data?.reauthenticate===true){
    window.location.replace("/auth?marketplace=1");return;
   }
   if(result.status===401||result.status===403||result.status===409){setEnabled(false);setError(txt("บัญชีหรือรหัสผ่านเปลี่ยน กรุณาเข้าสู่ระบบอีกครั้ง","Account or password changed. Sign in again."));return;}
   setError(result.status===429?txt("ลองหลายครั้งเกินไป กรุณารอแล้วลองใหม่","Too many attempts. Try later."):payload?.error?.code==="INVALID_CURRENT_PASSWORD"?txt("รหัสผ่านปัจจุบันไม่ถูกต้อง","Current password is incorrect."):txt("ยืนยันการเปลี่ยนรหัสผ่านไม่ได้ กรุณาตรวจสอบการเข้าสู่ระบบใหม่","Could not confirm the password change. Check your sign-in."));
  }catch{if(!c.signal.aborted){clear();setError(txt("ยืนยันการเปลี่ยนรหัสผ่านไม่ได้ กรุณาเข้าสู่ระบบใหม่ก่อนลองอีกครั้ง","Could not confirm the change. Sign in again before retrying."));setEnabled(false);}}
  finally{lock.current=false;if(!c.signal.aborted)setBusy(false);}
 }
 if(!enabled&&!error)return null;
 return <section id="password" className="scroll-mt-24 mt-5 rounded-2xl border bg-white p-4 sm:p-5" aria-label={txt("ความปลอดภัยบัญชี","Account security")}>
 <h2 className="flex items-center gap-2 text-sm font-bold text-slate-900"><LockKeyhole className="size-4"/>{txt("เปลี่ยนรหัสผ่าน","Change password")}</h2>
 <p className="mt-2 text-xs text-slate-600">{txt("เมื่อบันทึกสำเร็จ จะออกจากระบบบนทุกอุปกรณ์และต้องเข้าสู่ระบบด้วยรหัสผ่านใหม่","After saving, all devices will be signed out. Sign in with your new password.")}</p>
 {enabled&&<form className="mt-4 grid gap-3" onSubmit={change}>
 <label className="grid gap-1 text-sm">{txt("รหัสผ่านปัจจุบัน","Current password")}<Input type="password" autoComplete="current-password" required maxLength={128} value={current} disabled={busy} onChange={e=>setCurrent(e.target.value)}/></label>
 <label className="grid gap-1 text-sm">{txt("รหัสผ่านใหม่","New password")}<Input type="password" autoComplete="new-password" required maxLength={128} value={next} disabled={busy} onChange={e=>setNext(e.target.value)}/></label>
 <p className="text-xs text-slate-500">{txt("ตั้งแต่ 8 ตัวอักษร มีตัวอักษรภาษาอังกฤษและตัวเลข","At least 8 characters, including an English letter and a number.")}</p>
 <label className="grid gap-1 text-sm">{txt("ยืนยันรหัสผ่านใหม่","Confirm new password")}<Input type="password" autoComplete="new-password" required maxLength={128} value={confirm} disabled={busy} onChange={e=>setConfirm(e.target.value)}/></label>
 <Button type="submit" className="w-full" disabled={!valid||busy}>{busy&&<Loader2 className="size-4 animate-spin"/>}{txt("บันทึกรหัสผ่านใหม่","Save new password")}</Button></form>}
 {error&&<p role="alert" className="mt-3 text-sm text-rose-700">{error}</p>}
 {!enabled&&error&&<a href="/auth?marketplace=1" className="mt-2 inline-block text-sm text-brand underline">{txt("เข้าสู่ระบบอีกครั้ง","Sign in again")}</a>}
 </section>;
}
