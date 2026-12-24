import {useEffect,useState} from "react";
import {useLanguage} from "@velnox/shared/lib/i18n";
import type {UseTurnstileResult} from "@velnox/shared/hooks/use-turnstile";

/** Visible feedback outside the provider iframe, including keyboard/screen reader users. */
export function TurnstileStatus({verification,busy=false}:{verification:UseTurnstileResult;busy?:boolean}){
 const {t}=useLanguage();
 const [slow,setSlow]=useState(false),[attempt,setAttempt]=useState(0);
 useEffect(()=>{
  setSlow(false);
  if(verification.state!=="loading"&&verification.state!=="verifying")return;
  const handle=window.setTimeout(()=>setSlow(true),12000);
  return ()=>window.clearTimeout(handle);
 },[verification.state,verification.reset,attempt]);
 const retry=slow||["expired","error","unavailable"].includes(verification.state);
 const status=verification.state==="verifying"?t("auth.turnstile.instructions"):t("auth.turnstile."+verification.state);
 return <div className="mt-1 flex flex-wrap items-center justify-center gap-x-2 gap-y-1 text-center text-xs text-slate-600">
  <span role="status" aria-live="polite">{status}</span>
  {retry&&!verification.ready&&<button type="button" className="font-medium text-brand underline underline-offset-2" disabled={busy} onClick={()=>{setSlow(false);setAttempt(n=>n+1);verification.reset();}}>{t("common.retry")}</button>}
 </div>;
}
