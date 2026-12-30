import {useEffect,useRef,useState,type FormEvent} from "react";
import {ShieldCheck,Loader2} from "lucide-react";
import {Link} from "react-router";
import {Button} from "@velnox/shared/components/ui/button";
import {Input} from "@velnox/shared/components/ui/input";
import {useLanguage} from "@velnox/shared/lib/i18n";
type Summary={owner:string;currentSurface:"web";currentExpiresAt:string;webCount:number;mobileCount:number;sellerCount:number;otherCount:number;revokedCount?:number};
const prefix="/api/auth/provisional/";
function decode(raw:unknown,owner:string,revoke:boolean):Summary|null{
 if(!raw||typeof raw!=="object")return null;const d=raw as Record<string,unknown>,keys=["webCount","mobileCount","sellerCount","otherCount",...(revoke?["revokedCount"]:[])];
 if(d.owner!==owner||d.currentSurface!=="web"||typeof d.currentExpiresAt!=="string"||!Number.isFinite(Date.parse(d.currentExpiresAt))||
 keys.some(k=>!Number.isSafeInteger(d[k])||Number(d[k])<0)||Number(d.webCount)<1||Number(d.webCount)+Number(d.mobileCount)+Number(d.sellerCount)!==Number(d.otherCount)+1)return null;
 return {owner,currentSurface:"web",currentExpiresAt:d.currentExpiresAt,webCount:Number(d.webCount),mobileCount:Number(d.mobileCount),sellerCount:Number(d.sellerCount),otherCount:Number(d.otherCount),...(revoke?{revokedCount:Number(d.revokedCount)}:{})};
}
export default function PrimarySessionManagement({owner,passwordless=false}:{owner:string;passwordless?:boolean}){
 const {lang}=useLanguage(),th=lang==="th",txt=(a:string,b:string)=>th?a:b;
 const [enabled,setEnabled]=useState(false),[summary,setSummary]=useState<Summary|null>(null),[password,setPassword]=useState(""),[busy,setBusy]=useState(false),[error,setError]=useState(""),[notice,setNotice]=useState("");
 const lock=useRef(false),controller=useRef<AbortController|null>(null);
 const fallback=txt("ไม่สามารถยืนยันข้อมูลเซสชันได้ กรุณาโหลดใหม่","Unable to confirm sessions. Reload.");
 function clear(){setSummary(null);setPassword("");setNotice("");}
 async function request(revoke:boolean,signal:AbortSignal){
  const me=await fetch(prefix+"me",{credentials:"same-origin",cache:"no-store",redirect:"error",signal});
  const user=me.ok?(await me.json()).data?.user:null;
  if(user?.accountType!=="marketplace"||user?.accountId!==owner)throw Error("account changed");
  const res=await fetch(prefix+(revoke?"revoke-other-sessions":"session-summary"),{method:revoke?"POST":"GET",credentials:"same-origin",cache:"no-store",redirect:"error",signal,headers:{"X-Velnox-Session-Owner":owner,...(revoke?{"Content-Type":"application/json"}:{})},...(revoke?{body:JSON.stringify({currentPassword:password})}:{})});
  return {res,data:await res.json().catch(()=>null)};
 }
 async function load(){
  controller.current?.abort();const c=new AbortController();controller.current=c;setError("");clear();
  try{const status=await fetch(prefix+"status",{credentials:"same-origin",cache:"no-store",redirect:"error",signal:AbortSignal.any([c.signal,AbortSignal.timeout(10000)])});
   const capability=status.ok?(await status.json()).data:null;if(c.signal.aborted)return;
   if(capability?.accountType!=="marketplace"||capability?.sessionManagement!==true){setEnabled(false);return;}setEnabled(true);
   const {res,data}=await request(false,AbortSignal.any([c.signal,AbortSignal.timeout(15000)]));if(c.signal.aborted)return;
   const s=res.ok&&data?.success===true?decode(data.data,owner,false):null;if(!s)throw Error("invalid summary");setSummary(s);
  }catch{if(!c.signal.aborted)setError(fallback);}
 }
 useEffect(()=>{void load();return()=>controller.current?.abort()},[owner]);
 async function revoke(e:FormEvent){
  e.preventDefault();if(passwordless||lock.current||!summary||summary.otherCount===0||!password||password.length>128)return;
  lock.current=true;setBusy(true);setError("");setNotice("");
  const c=new AbortController();controller.current=c;
  try{const {res,data}=await request(true,AbortSignal.any([c.signal,AbortSignal.timeout(20000)]));if(c.signal.aborted)return;
   setPassword("");
   if(res.status===400&&data?.error?.code==="INVALID_CURRENT_PASSWORD"){setError(txt("รหัสผ่านปัจจุบันไม่ถูกต้อง","Current password is incorrect."));return;}
   if(res.status===429){setError(txt("ลองหลายครั้งเกินไป กรุณารอแล้วลองใหม่","Too many attempts. Try later."));return;}
   const s=res.ok&&data?.success===true?decode(data.data,owner,true):null;if(!s)throw Error("invalid response");
   setSummary(s);setNotice(txt("ออกจากเซสชันอื่นแล้ว "+s.revokedCount+" รายการ","Signed out "+s.revokedCount+" other sessions."));
  }catch{if(!c.signal.aborted){clear();setError(fallback);}}finally{lock.current=false;if(!c.signal.aborted)setBusy(false);}
 }
 if(!enabled)return null;
 return <section id="sessions" className="scroll-mt-24 mt-5 rounded-2xl border bg-white p-4 sm:p-5" aria-label={txt("เซสชันที่ใช้งานอยู่","Active sessions")}>
 <h2 className="flex items-center gap-2 text-sm font-bold"><ShieldCheck className="size-4"/>{txt("เซสชันที่ใช้งานอยู่","Active sessions")}</h2>
 <p className="mt-2 text-xs text-slate-500">{txt("นับเฉพาะเซสชันที่ยังไม่หมดอายุ ไม่ใช่รายชื่ออุปกรณ์จริง","Counts active sessions only; device names are not collected.")}</p>
 {summary?<><dl className="grid grid-cols-2 gap-2 mt-3 text-sm">{[[txt("เว็บผู้ซื้อ","Buyer web"),summary.webCount],[txt("มือถือ","Mobile"),summary.mobileCount],[txt("เว็บผู้ขาย","Seller web"),summary.sellerCount],[txt("เซสชันอื่น","Other sessions"),summary.otherCount]].map(([label,value])=><div key={label} className="rounded-lg border p-2"><dt>{label}</dt><dd className="font-semibold text-lg">{value}</dd></div>)}</dl>
 <p className="mt-2 text-xs">{txt("เซสชันนี้หมดอายุ","Current session expires")}: {new Date(summary.currentExpiresAt).toLocaleString(th?"th-TH":"en-US")}</p>
 {summary.otherCount>0&&passwordless&&<div className="mt-3 grid gap-2 text-sm text-slate-600"><p>{txt("การออกจากเซสชันอื่นต้องใช้รหัสผ่าน Velnox และยังไม่รองรับบัญชี Google เท่านั้น คุณสามารถออกจากระบบอุปกรณ์นี้ได้ในหน้าโปรไฟล์","Signing out other sessions currently requires a Velnox password and is unavailable to Google-only accounts. You can sign out this device from your profile.")}</p><Button variant="outline" className="min-h-11" asChild><Link to="/profile">{txt("กลับไปหน้าโปรไฟล์","Go to profile")}</Link></Button></div>}
 {summary.otherCount>0&&!passwordless&&<form onSubmit={revoke} className="mt-4 grid gap-2"><label className="grid gap-1 text-sm">{txt("รหัสผ่านปัจจุบันเพื่อออกจากระบบอื่น","Current password to sign out other sessions")}<Input type="password" autoComplete="current-password" maxLength={128} required value={password} onChange={e=>setPassword(e.target.value)} disabled={busy}/></label>
 <Button type="submit" variant="outline" disabled={!password||busy}>{busy&&<Loader2 className="size-4 animate-spin"/>}{txt("ออกจากระบบเซสชันอื่นทั้งหมด","Sign out all other sessions")}</Button></form>}</>:<Button variant="outline" className="mt-3" disabled={busy} onClick={()=>void load()}>{txt("โหลดใหม่","Reload")}</Button>}
 {notice&&<p role="status" className="mt-2 text-sm text-brand">{notice}</p>}{error&&<p role="alert" className="mt-2 text-sm text-rose-700">{error}</p>}
 </section>;
}
