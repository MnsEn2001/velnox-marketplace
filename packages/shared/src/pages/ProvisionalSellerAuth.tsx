import {Button} from "@velnox/shared/components/ui/button";
import {Card,CardContent,CardDescription,CardHeader,CardTitle} from "@velnox/shared/components/ui/card";
import {Input} from "@velnox/shared/components/ui/input";
import {Logo} from "@velnox/shared/components/Logo";
import {useLanguage,SUPPORTED_LANGUAGES,type Language} from "@velnox/shared/lib/i18n";
import {decodeSellerSession,simulatedBalanceAmount,type SellerSession} from "@velnox/shared/lib/provisional-seller";
import {useTurnstile} from "@velnox/shared/hooks/use-turnstile";
import {TurnstileStatus} from "@velnox/shared/components/TurnstileStatus";
import {ArrowLeft,Eye,EyeOff,Loader2,Lock,Wallet} from "lucide-react";
import {useEffect,useRef,useState,type FormEvent} from "react";
const prefix="/api/auth/provisional-seller";
async function request(action:string,body?:Record<string,string>,post=false,signal?:AbortSignal){
 if(window.location.origin!=="https://velseller.pages.dev")throw Error("unavailable");
 const r=await fetch(prefix+"/"+action,{method:body||post?"POST":"GET",credentials:"same-origin",cache:"no-store",redirect:"error",headers:body?{"Content-Type":"application/json"}:undefined,body:body?JSON.stringify(body):undefined,signal:signal??AbortSignal.timeout(15000)});
 return {ok:r.ok,status:r.status,data:await r.json().catch(()=>null)};
}
export default function ProvisionalSellerAuth(){
 const {lang,t,setLang}=useLanguage();const txt=(th:string,en:string)=>lang==="th"?th:en;
 const [primary,setPrimary]=useState(false);const [readinessRevision,setReadinessRevision]=useState(0);
 const [ready,setReady]=useState(false),[loading,setLoading]=useState(true),[session,setSession]=useState<SellerSession|null>(null);
 const [email,setEmail]=useState(""),[password,setPassword]=useState(""),[show,setShow]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState("");
 const running=useRef(false);
 const challenge=useTurnstile({action:"password_login",enabled:ready&&!session});
 useEffect(()=>{setLoading(true);const c=new AbortController();const timer=setTimeout(()=>{c.abort();setLoading(false)},15000);(async()=>{try{
  const r=await request("status",undefined,false,c.signal);const d=r.data?.data;
  const available=r.ok&&r.data?.success===true&&d?.enabled===true&&d?.turnstileRequired===true;
  if(c.signal.aborted)return;setReady(available);setPrimary(available&&d?.accountType==="marketplace");
  if(available){const me=await request("me",undefined,false,c.signal);if(!c.signal.aborted&&me.ok)setSession(decodeSellerSession(me.data));}
 }catch{}finally{clearTimeout(timer);if(!c.signal.aborted)setLoading(false);}})();return()=>{clearTimeout(timer);c.abort()}},[readinessRevision]);
 useEffect(()=>{if(primary&&session?.accountType==="marketplace"&&session.shop.status==="active"&&new URLSearchParams(window.location.search).get("account")!=="1")window.location.replace("/seller/shop");},[primary,session]);
 async function login(e:FormEvent){e.preventDefault();if(!ready||session||running.current)return;const token=challenge.token??challenge.peek();if(!token)return;
  running.current=true;setBusy(true);setError("");try{
   const r=await request("login",{email:email.trim().toLowerCase(),password,turnstileToken:token});
   if(!r.ok){setError(r.status===401?(primary?txt("อีเมลหรือรหัสผ่านไม่ถูกต้อง หรือยังไม่ได้สมัครร้านค้า","Incorrect credentials or no shop enrollment."):txt("อีเมลหรือรหัสผ่านไม่ถูกต้อง หรือยังไม่ได้สมัครร้านค้าทดสอบ","Incorrect credentials or no sandbox shop enrollment.")):txt("ระบบเข้าสู่ระบบผู้ขายยังไม่พร้อม กรุณาลองใหม่","Seller sign-in is temporarily unavailable. Try again."));return;}
   const a=decodeSellerSession(r.data);const me=await request("me");const s=me.ok?decodeSellerSession(me.data):null;
   if(!a||!s||a.shop.id!==s.shop.id)throw Error();setSession(s);
  }catch{setError(txt("ระบบเข้าสู่ระบบผู้ขายยังไม่พร้อม กรุณาลองใหม่","Seller sign-in is temporarily unavailable. Try again."))}finally{setPassword("");challenge.consume();setBusy(false);running.current=false}
 }
 async function logout(){if(running.current)return;running.current=true;setBusy(true);setError("");try{const r=await request("logout",undefined,true);if(!r.ok)throw Error();const me=await request("me");if(me.status!==401)throw Error();setSession(null);setEmail("");}catch{setError(txt("ระบบเข้าสู่ระบบผู้ขายยังไม่พร้อม กรุณาลองใหม่","Seller sign-in is temporarily unavailable. Try again."))}finally{setBusy(false);running.current=false}}
 async function refresh(){if(running.current)return;running.current=true;setBusy(true);setError("");try{const me=await request("me");if(me.status===401){setSession(null);return;}const s=me.ok?decodeSellerSession(me.data):null;if(!s||s.shop.id!==session?.shop.id)throw Error();setSession(s);}catch{setError(txt("ระบบเข้าสู่ระบบผู้ขายยังไม่พร้อม กรุณาลองใหม่","Seller sign-in is temporarily unavailable. Try again."))}finally{setBusy(false);running.current=false}}
 return <div className="min-h-[100dvh] flex items-center justify-center bg-background px-4 py-6"><Card className="relative w-full max-w-[380px] gap-0 border py-0 shadow-sm"><CardHeader className="px-4 pt-3 pb-0.5"><div className="flex flex-wrap items-center justify-between gap-2"><a className="flex min-h-11 items-center gap-1 text-xs text-slate-500" href="/auth?qa=1"><ArrowLeft className="size-3.5"/>{txt("เข้าสู่ระบบผู้ขายที่ยืนยันแล้ว","Verified seller sign-in")}</a><select aria-label={t("auth.languageSelector")} className="min-h-11 rounded-squircle-sm border border-slate-200 bg-white px-2 text-xs" value={lang} onChange={e=>setLang(e.target.value as Language)}>{SUPPORTED_LANGUAGES.map(x=><option key={x.code} value={x.code}>{x.label}</option>)}</select></div><div className="flex justify-center"><Logo className="scale-[0.92]"/></div><CardTitle className="text-center text-lg font-bold">{primary?"VelSeller":txt("VelSeller Sandbox","VelSeller Sandbox")}</CardTitle><CardDescription className="text-center">{primary?txt("เข้าสู่ระบบด้วยบัญชี Velnox ของร้านค้า","Sign in with your Velnox marketplace account"):txt("ใช้บัญชี Velnox ที่สมัครร้านค้าทดสอบไว้","Use your enrolled Velnox sandbox-shop account")}</CardDescription></CardHeader><CardContent className="grid gap-2.5 px-4 pt-2.5 pb-3">
 <p className="rounded-squircle-sm bg-amber-50 p-3 text-xs text-amber-900">{primary?txt("ร้านค้าระบบหลัก การชำระเงิน Stripe ยังเป็นโหมดทดสอบและไม่สามารถถอนเงินได้","Marketplace shop. Stripe payments are test-only; withdrawals unavailable."):txt("ร้านค้า Sandbox เท่านั้น ยอดเงินจำลอง ไม่สามารถถอนหรือรับชำระเงินจริง","Sandbox shop only. Simulated balance, no withdrawal or real payments.")}</p>
 {loading?<Loader2 className="size-5 animate-spin"/>:session?<><p className="font-semibold break-words">{session.shop.name}</p>{session.accountType==="marketplace"&&session.shop.status==="active"&&<a href="/seller/shop" className="text-sm font-medium text-brand underline">{txt("จัดการสินค้า","Manage products")}</a>}<div className="rounded-xl border p-3"><div className="flex gap-2 text-sm items-center"><Wallet className="size-4"/>{txt("ยอดเงินจำลอง","Simulated balance")}</div>{session.balance?<p className="text-xl font-bold mt-2">{simulatedBalanceAmount(session.balance.totalSatang)} THB</p>:<p className="text-xs text-slate-500">{txt("ยังไม่สามารถอ่านยอดเงินได้","Balance unavailable")}</p>}<p className="text-xs text-slate-500">{txt("ถอนไม่ได้","Non-withdrawable")}</p></div><Button variant="outline" disabled={busy} onClick={refresh}>{txt("อัปเดตยอดเงิน","Refresh balance")}</Button><Button variant="outline" disabled={busy} onClick={logout}>{txt("ออกจากระบบ","Sign out")}</Button></>:<form onSubmit={login} className="grid gap-2.5">
 {!ready&&<div role="status" className="text-sm">{txt("ระบบเข้าสู่ระบบผู้ขายยังไม่พร้อม กรุณาลองใหม่","Seller sign-in is temporarily unavailable. Try again.")}<Button type="button" variant="outline" className="mt-2 min-h-11 w-full" onClick={()=>setReadinessRevision(n=>n+1)}>{txt("ลองใหม่","Try again")}</Button></div>}
 <Input type="email" required aria-label={txt("อีเมล","Email")} placeholder={txt("อีเมล","Email")} autoComplete="username" value={email} onChange={e=>setEmail(e.target.value)} className="min-h-11" disabled={!ready||busy}/>
 <div className="relative"><Input type={show?"text":"password"} required minLength={8} maxLength={128} aria-label={txt("รหัสผ่าน","Password")} placeholder={txt("รหัสผ่าน","Password")} autoComplete="current-password" value={password} onChange={e=>setPassword(e.target.value)} className="min-h-11 pr-12" disabled={!ready||busy}/><button type="button" className="absolute inset-y-0 right-0 flex w-11 items-center justify-center text-slate-500" disabled={!ready||busy} aria-label={txt("แสดงหรือซ่อนรหัสผ่าน","Show or hide password")} onClick={()=>setShow(v=>!v)}>{show?<EyeOff className="size-4"/>:<Eye className="size-4"/>}</button></div>
 {ready&&<div ref={challenge.containerRef} className="min-h-[65px] min-w-0 max-w-full overflow-x-auto"/>}{ready&&<TurnstileStatus verification={challenge} busy={busy}/>}
 <Button type="submit" className="min-h-11" disabled={!ready||busy||!email||password.length<8||(!challenge.ready&&!challenge.peek())}><Lock className="size-4"/>{primary?txt("เข้าสู่ระบบ","Sign in"):txt("เข้าสู่ระบบ Sandbox","Sign in to Sandbox")}</Button>
 <a className="text-sm text-brand underline" href="https://velshop.pages.dev/auth">{primary?txt("สมัครร้านค้าผ่าน VelShop","Create a shop on VelShop"):txt("สมัครร้านค้าทดสอบผ่าน VelShop","Enroll a sandbox shop on VelShop")}</a>
 </form>}
 {error&&<p role="alert" className="rounded-squircle-sm bg-red-50 p-2 text-xs text-red-700">{error}</p>}
 </CardContent></Card></div>;
}
