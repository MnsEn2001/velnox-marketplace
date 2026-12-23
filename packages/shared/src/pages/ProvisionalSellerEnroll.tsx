import {useEffect,useRef,useState} from "react";
import {Button} from "@velnox/shared/components/ui/button";
import {Input} from "@velnox/shared/components/ui/input";
import {Store} from "lucide-react";
import {provisionalPrefix} from "@velnox/shared/lib/provisional-auth";
type Shop={id:string;name:string;sandboxOnly?:true;verificationStatus?:string;status?:string};
function enrollment(payload:unknown,primary:boolean):{shop:Shop|null}|null{
 const x=payload as {success?:unknown;data?:{shop?:unknown;accountType?:string}};
 if(x?.success!==true||!x.data||(primary&&x.data.accountType!=="marketplace"))return null;
 if(x.data.shop===null)return {shop:null};
 const s=x.data.shop as Partial<Shop>|null;
 if(!s||typeof s.id!=="string"||!s.id||typeof s.name!=="string"||!s.name.trim()||(primary?typeof s.verificationStatus!=="string"||typeof s.status!=="string":s.sandboxOnly!==true))return null;
 return {shop:{id:s.id,name:s.name,...(primary?{verificationStatus:s.verificationStatus,status:s.status}:{sandboxOnly:true as const})}};
}
export default function ProvisionalSellerEnroll({thai,primary=false}:{thai:boolean;primary?:boolean}){
 const [current,setCurrent]=useState<{shop:Shop|null}|null>(null);
 const [name,setName]=useState(""),[accepted,setAccepted]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState(false);
 const pending=useRef(false);
 useEffect(()=>{const c=new AbortController();fetch(provisionalPrefix+"/seller",{credentials:"same-origin",cache:"no-store",redirect:"error",signal:c.signal}).then(async r=>{const data=r.ok?enrollment(await r.json(),primary):null;if(!c.signal.aborted)setCurrent(data);}).catch(()=>{});return()=>c.abort()},[primary]);
 async function create(){if(pending.current||!current||current.shop||!accepted||!name.trim()||name.trim().length>80)return;
  pending.current=true;setBusy(true);setError(false);try{
  const r=await fetch(provisionalPrefix+"/seller-enroll",{method:"POST",credentials:"same-origin",headers:{"Content-Type":"application/json"},body:JSON.stringify(primary?{name:name.trim(),acceptPaymentTestOnly:true}:{name:name.trim(),acceptSandboxOnly:true}),redirect:"error"});
  const data=r.ok?enrollment(await r.json(),primary):null;if(!data?.shop)throw Error();
  setCurrent(data);
  }catch{setError(true)}finally{pending.current=false;setBusy(false)}
 }
 if(!current)return null;
 return <section className="grid gap-2 rounded-xl border p-3"><p className="flex items-center gap-2 font-medium text-sm"><Store className="size-4"/>{primary?(thai?"ร้านค้าของฉัน":"My shop"):(thai?"ร้านค้าทดสอบ Sandbox":"Sandbox seller shop")}</p>
 <p className="text-xs text-slate-600">{primary?(thai?"ร้านค้าบนระบบหลัก การชำระเงินเป็นโหมดทดสอบและยังถอนเงินไม่ได้":"Your real marketplace shop; test payments only, no withdrawals."):(thai?"ทดสอบระบบร้านค้าเท่านั้น ไม่ขายจริง ไม่ถอนเงินหรือรับเงินเข้าบัญชีจริง":"Sandbox only. No real sale, payout or withdrawal.")}</p>
 {current.shop?<><p className="text-sm break-words">{current.shop.name}</p><a href={primary?"https://velseller.pages.dev/auth":"https://velseller.pages.dev/auth?sandbox=1"} className="text-sm text-brand underline">{thai?"เข้าสู่ VelSeller แยกต่างหาก":"Sign in separately to VelSeller"}</a></>:<><Input value={name} onChange={e=>setName(e.target.value)} maxLength={80} disabled={busy} placeholder={thai?"ชื่อร้านค้า":"Shop name"} aria-label={thai?"ชื่อร้านค้า":"Shop name"}/><label className="flex gap-2 items-start text-xs"><input type="checkbox" checked={accepted} onChange={e=>setAccepted(e.target.checked)} disabled={busy}/>{primary?(thai?"รับทราบว่าการชำระเงินยังเป็นโหมดทดสอบ":"I understand payments are in test mode."):(thai?"ยอมรับการทดสอบ Sandbox เท่านั้น":"I accept Sandbox-only testing.")}</label><Button variant="outline" disabled={!accepted||!name.trim()||busy} onClick={create}>{primary?(thai?"สมัครร้านค้า":"Create shop"):(thai?"สมัครร้านค้าทดสอบ":"Enroll sandbox shop")}</Button></>}
 {error&&<p role="alert" className="text-xs text-red-600">{thai?"ยังไม่สามารถสมัครร้านค้าได้ กรุณาลองใหม่":"Could not enroll the shop. Please try again."}</p>}</section>
}
