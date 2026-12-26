import {useEffect,useRef,useState} from "react";
import {Link} from "react-router";
import {Button} from "@velnox/shared/components/ui/button";
import {useAuth} from "@velnox/shared/hooks/use-auth";
import {useLanguage} from "@velnox/shared/lib/i18n";
import {safePersonalization,type PersonalizationAction,type PersonalizationData} from "../../../../../packages/shared/cloudflare/personalization.mjs";
const endpoint="/api/auth/provisional/personalization",uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
async function request(owner:string,signal:AbortSignal,action?:PersonalizationAction){
 const r=await fetch(endpoint,{method:action?"POST":"GET",credentials:"same-origin",cache:"no-store",redirect:"error",signal,headers:{"X-Velnox-Personalization-Owner":owner,...(action?{"Content-Type":"application/json"}:{})},body:action?JSON.stringify(action):undefined});if(!r.ok)return null;
 const p=await r.json();return p?.success===true?safePersonalization(p.data,owner):null;
}
// Do not send an interest event from a prefetch, guest, hidden page or an
// account without explicitly enabled server consent. Server also checks consent.
export function usePersonalizationView(productId:string|undefined,owner:string|undefined){
 useEffect(()=>{
  if(!owner||!productId||!uuid.test(owner)||!uuid.test(productId))return;
  let alive=true;let c:AbortController|null=null;let sent=false;
  async function view(){
   if(!alive||sent||c||document.visibilityState!=="visible")return;
   const ctrl=new AbortController();c=ctrl;
   const timer=setTimeout(()=>ctrl.abort(),15000);
   try{const p=await request(owner!,ctrl.signal);if(!alive||ctrl.signal.aborted||document.visibilityState!=="visible"||p?.enabled!==true)return;
    const r=await request(owner!,ctrl.signal,{action:"view",productId:productId!});if(alive&&!ctrl.signal.aborted&&r?.enabled===true)sent=true;
   }catch{/* browsing must never depend on optional history */}finally{clearTimeout(timer);if(c===ctrl)c=null;}
  }
  function visibility(){if(document.visibilityState==="hidden"){c?.abort();c=null;}else void view();}
  void view();document.addEventListener("visibilitychange",visibility);
  return()=>{alive=false;c?.abort();document.removeEventListener("visibilitychange",visibility);};
 },[owner,productId]);
}
export function PersonalizationSettings({owner}:{owner:string}){
 const {lang}=useLanguage(),tr=(th:string,en:string)=>lang==="th"?th:en;
 const [data,setData]=useState<PersonalizationData|null>(null),[busy,setBusy]=useState(true),[error,setError]=useState(false);
 const current=useRef<AbortController|null>(null);
 async function load(action?:PersonalizationAction){
  if(current.current)return;const c=new AbortController();current.current=c;setBusy(true);setError(false);const timer=setTimeout(()=>c.abort(),15000);
  try{const d=await request(owner,c.signal,action);if(current.current!==c)return;if(!d)throw Error();setData(d);}
  catch{if(current.current===c){setData(null);setError(true);}}finally{clearTimeout(timer);if(current.current===c){current.current=null;setBusy(false);}}
 }
 useEffect(()=>{void load();return()=>{current.current?.abort();current.current=null;}},[owner]);
 const region=tr("การแนะนำและความเป็นส่วนตัว","Recommendations and privacy");
 return <section id="personalization" className="scroll-mt-24 rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 space-y-3" aria-label={region}>
  <h2 className="font-semibold">{region}</h2>
  <p className="text-sm text-slate-600">{tr("ปิดไว้เป็นค่าเริ่มต้น หากเปิด ระบบจะใช้เฉพาะสินค้าที่คุณเปิดดูเพื่อแนะนำสินค้าจากหมวดที่สนใจใน 30 วันที่ผ่านมา ไม่เก็บข้อมูลที่อยู่ ข้อมูลชำระเงิน หรือคำค้น คุณปิดหรือล้างประวัติได้ตลอดเวลา","Off by default. When enabled, only product views from the last 30 days are used to recommend related products. No addresses, payment details or search terms are collected. You can disable or clear history at any time.")}</p>
  {error?<p role="alert" className="text-sm text-red-700">{tr("ไม่สามารถตรวจสอบสถานะได้","Unable to read preferences.")}</p>:data?<p role="status" className="text-sm font-medium">{data.enabled?tr("เปิดการแนะนำตามความสนใจ","Personalized recommendations enabled"):tr("ปิดการแนะนำตามความสนใจ","Personalized recommendations disabled")}</p>:<p role="status">{tr("กำลังโหลด","Loading")}</p>}
  <div className="flex flex-wrap gap-2">
   {data&&<Button type="button" disabled={busy} variant={data.enabled?"outline":"default"} onClick={()=>void load({action:data.enabled?"disable":"enable"})}>{data.enabled?tr("ปิดและล้างประวัติ","Disable and clear history"):tr("เปิดการแนะนำ","Enable recommendations")}</Button>}
   {data?.enabled&&<Button type="button" disabled={busy} variant="outline" onClick={()=>void load({action:"clear"})}>{tr("ล้างประวัติการดู","Clear view history")}</Button>}
   <Button type="button" disabled={busy} variant="outline" onClick={()=>void load()}>{tr("รีเฟรช","Refresh")}</Button>
  </div>
  {data?.enabled&&<><h3 className="text-sm font-medium">{tr("การดูล่าสุด","Recent views")}</h3>{data.recent.length?<div className="divide-y">{data.recent.map(p=><Link className="block py-2 text-sm" key={p.productId} to={"/products/"+p.productId}>{p.name}<span className="block text-xs text-slate-500">{p.shopName}</span></Link>)}</div>:<p className="text-xs text-slate-500">{tr("ยังไม่มีประวัติการดู","No recent views.")}</p>}</>}
 </section>;
}
function PersonalizedHomeOwner({owner}:{owner:string}){
 const {lang}=useLanguage(),tr=(th:string,en:string)=>lang==="th"?th:en;
 const [data,setData]=useState<PersonalizationData|null>(null);
 useEffect(()=>{
  let c:AbortController|null=null;let alive=true;
  const load=async()=>{if(c||document.visibilityState==="hidden")return;const ctrl=new AbortController();c=ctrl;const timer=setTimeout(()=>ctrl.abort(),15000);
   try{const d=await request(owner,ctrl.signal);if(alive&&c===ctrl)setData(d);}catch{if(alive&&c===ctrl)setData(null);}finally{clearTimeout(timer);if(c===ctrl)c=null;}};
  const visibility=()=>{if(document.visibilityState==="hidden"){c?.abort();c=null;setData(null);}else void load();};
  void load();window.addEventListener("focus",load);document.addEventListener("visibilitychange",visibility);
  return()=>{alive=false;c?.abort();window.removeEventListener("focus",load);document.removeEventListener("visibilitychange",visibility);};
 },[owner]);
 if(!data)return null;
 return <section className="mb-5 rounded-xl border bg-white p-4 space-y-3" aria-label={tr("สินค้าตามความสนใจ","Personalized products")}>
  <div className="flex flex-wrap justify-between gap-2 items-center"><h2 className="font-semibold">{tr("สินค้าตามความสนใจ","Personalized products")}</h2><Link className="text-sm text-brand font-medium" to="/profile/account#personalization">{tr("จัดการข้อมูลการแนะนำ","Manage preferences")}</Link></div>
  {!data.enabled?<p className="text-sm text-slate-500">{tr("คุณสามารถเปิดการแนะนำตามประวัติการดูสินค้าได้ในการตั้งค่าบัญชี","Personalized recommendations are off. Enable them in account settings if you want.")}</p>:data.recommendations.length?<div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">{data.recommendations.map(p=><Link className="rounded-lg border p-3 hover:bg-slate-50 break-words" key={p.productId} to={"/products/"+p.productId}><p className="text-sm font-medium">{p.name}</p><p className="text-xs text-slate-500">{p.shopName}</p></Link>)}</div>:<p className="text-sm text-slate-500">{tr("ลองเปิดดูสินค้าที่สนใจ เพื่อเริ่มการแนะนำ","View products you are interested in to start recommendations.")}</p>}
 </section>;
}
export function PersonalizedHome(){
 const {user}=useAuth();return user?.accountType==="marketplace"?<PersonalizedHomeOwner key={user.id} owner={user.id}/>:null;
}
