import {useEffect,useRef,useState,type FormEvent} from "react";
import {Link,useNavigate} from "react-router";
import {Store,ShieldCheck,Save,Loader2,ArrowUpRight,Truck,Boxes,UserCircle,RotateCcw} from "lucide-react";
import {Button} from "@velnox/shared/components/ui/button";
import {Input} from "@velnox/shared/components/ui/input";
import {Textarea} from "@velnox/shared/components/ui/textarea";
import {useLanguage} from "@velnox/shared/lib/i18n";
import {primarySellerRequest,primarySession,dataOf,id} from "@/lib/primary-seller-products";
import PrimarySellerHeader from "@/components/PrimarySellerHeader";

type Profile={id:string;name:string;description:string;slug:string;status:"active";verificationStatus:"unverified"|"pending"|"verified"|"rejected";revision:string};
function decodeProfile(raw:unknown,shop:string):Profile|null{
 const value=dataOf(raw);if(!value||typeof value!=="object")return null;
 const v=value as Record<string,unknown>;
 if(v.id!==shop||!id(v.id)||typeof v.name!=="string"||!v.name.trim()||v.name.length>160||typeof v.description!=="string"||v.description.length>4000||
  typeof v.slug!=="string"||!v.slug||v.slug.length>256||v.status!=="active"||!["unverified","pending","verified","rejected"].includes(String(v.verificationStatus))||
  typeof v.revision!=="string"||!/^[a-f0-9]{64}$/.test(v.revision))return null;
 return {id:v.id,name:v.name,description:v.description,slug:v.slug,status:"active",verificationStatus:v.verificationStatus as Profile["verificationStatus"],revision:v.revision};
}
export default function PrimarySellerProfile(){
 const {lang}=useLanguage(),th=lang==="th",txt=(a:string,b:string)=>th?a:b,navigate=useNavigate();
 const [profile,setProfile]=useState<Profile|null>(null),[name,setName]=useState(""),[description,setDescription]=useState("");
 const [loading,setLoading]=useState(true),[checking,setChecking]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState(""),[notice,setNotice]=useState("");
 const op=useRef(false),controller=useRef<AbortController|null>(null);
 const failure=txt("ไม่สามารถโหลดข้อมูลร้านค้าได้ กรุณาลองใหม่","Unable to load shop profile. Try again.");
 function clear(){setProfile(null);setName("");setDescription("");setNotice("");}
 function expired(){clear();navigate("/auth?marketplace=1&account=1",{replace:true});}
 async function session(signal:AbortSignal){const r=await primarySellerRequest("me","GET",undefined,signal);if(r.status===401){if(!signal.aborted)expired();return null;}return r.ok?primarySession(r.payload):null;}
 function display(p:Profile){setProfile(p);setName(p.name);setDescription(p.description);}
 async function load(){
  controller.current?.abort();const c=new AbortController();controller.current=c;
  clear();setLoading(true);setError("");
  try{
   const s=await session(c.signal);if(c.signal.aborted)return;if(!s){setError(failure);return;}
   const r=await primarySellerRequest("shops/"+s.shop.id+"/profile","GET",undefined,c.signal,s.shop.id);
   if(c.signal.aborted)return;if(r.status===401){expired();return;}
   const p=r.ok?decodeProfile(r.payload,s.shop.id):null;
   if(!p){setError(failure);return;}
   // Account may have changed while reading the profile.
   const current=await session(c.signal);if(c.signal.aborted)return;if(!current||current.shop.id!==p.id){clear();setError(failure);return;}display(p);
  }catch{if(!c.signal.aborted)setError(failure);}finally{if(!c.signal.aborted){setLoading(false);setChecking(false);}}
 }
 useEffect(()=>{void load();return()=>controller.current?.abort()},[]);
 // On tab resume, make sure a different shop has not signed into this origin.
 // Do not discard a safe draft when the owner is unchanged.
 useEffect(()=>{
  if(!profile)return;
  const original=profile;
  let probe:AbortController|null=null;
  async function check(){
    if(document.visibilityState==="hidden"||op.current)return;
    probe?.abort();const p=new AbortController();probe=p;setChecking(true);
    try{const current=await session(p.signal);if(!p.signal.aborted&&!op.current&&(!current||current.shop.id!==original.id)){clear();setError(txt("บัญชีร้านค้าเปลี่ยน กรุณาโหลดใหม่","Shop account changed. Reload."));}}
    catch{if(!p.signal.aborted&&!op.current){clear();setError(failure);}}
    finally{if(!p.signal.aborted&&!document.hidden&&!op.current)setChecking(false);}
  }
  const visible=()=>{if(document.visibilityState==="visible")void check();else{probe?.abort();setChecking(true);}};
  window.addEventListener("focus",check);window.addEventListener("pageshow",check);document.addEventListener("visibilitychange",visible);
  return()=>{probe?.abort();window.removeEventListener("focus",check);window.removeEventListener("pageshow",check);document.removeEventListener("visibilitychange",visible)};
 },[profile?.id]);
 async function save(e:FormEvent){
  e.preventDefault();if(op.current||!profile||!name.trim()||name.trim().length>160||description.length>4000)return;
  const original=profile,submitted={revision:original.revision,name:name.trim(),description};
  op.current=true;setBusy(true);setError("");setNotice("");
  controller.current?.abort();const c=new AbortController();controller.current=c;
  try{
   const s=await session(c.signal);if(c.signal.aborted)return;
   if(!s||s.shop.id!==original.id){clear();setError(txt("บัญชีร้านค้าเปลี่ยน กรุณาโหลดใหม่","Shop account changed. Reload."));return;}
   const r=await primarySellerRequest("shops/"+original.id+"/profile","PATCH",submitted,c.signal,original.id);
   if(c.signal.aborted)return;if(r.status===401){expired();return;}
   if(r.status===404||r.status===403){clear();setError(txt("บัญชีร้านค้าเปลี่ยน กรุณาโหลดใหม่","Shop account changed. Reload."));return;}
   if(r.status===409){clear();setError(txt("ข้อมูลร้านค้าถูกแก้ไขแล้ว กรุณาโหลดใหม่","Shop profile changed. Reload."));return;}
   const p=r.ok?decodeProfile(r.payload,original.id):null;
   if(!p||p.name!==submitted.name||p.description!==submitted.description||p.slug!==original.slug){clear();setError(failure);return;}
   const current=await session(c.signal);if(c.signal.aborted)return;
   if(!current||current.shop.id!==original.id){clear();setError(failure);return;}
   display(p);setNotice(txt("บันทึกข้อมูลร้านค้าแล้ว","Shop profile saved."));
  }catch{if(!c.signal.aborted){clear();setError(txt("ยืนยันการบันทึกไม่ได้ กรุณาโหลดข้อมูลใหม่","Could not confirm the save. Reload."));}}
  finally{op.current=false;if(!c.signal.aborted){setBusy(false);setChecking(false);}}
 }
 const verification=profile?({unverified:txt("ยังไม่ยืนยันตัวตน","Unverified"),pending:txt("รอตรวจสอบ","Pending review"),verified:txt("ยืนยันตัวตนแล้ว","Verified"),rejected:txt("ไม่ผ่านการยืนยัน","Not verified")} as const)[profile.verificationStatus]:"";
 return <div className="primary-seller-page min-h-screen bg-background text-slate-900">
 <PrimarySellerHeader/>
 <main className="mx-auto w-full max-w-3xl px-4 py-6 sm:px-6 sm:py-8 space-y-5">
 <div className="flex flex-wrap items-start justify-between gap-3"><div><p className="text-xs font-semibold tracking-wide text-brand-deep">SELLER CENTER</p><h1 className="mt-1 text-2xl font-bold">{txt("โปรไฟล์ร้านค้า","Shop profile")}</h1><p className="mt-1 text-sm text-slate-500">{txt("จัดการข้อมูลที่ลูกค้าเห็นและการตั้งค่าร้านค้าของคุณ","Manage your public storefront identity and shop settings.")}</p></div><Button variant="outline" className="min-h-11" disabled={busy||loading} onClick={()=>void load()}><RotateCcw className="size-4"/>{txt("รีเฟรช","Refresh")}</Button></div>
 {(loading||checking)&&<div aria-busy="true" className="space-y-3"><div className="h-28 animate-pulse rounded-squircle-lg border bg-white"/><div className="h-48 animate-pulse rounded-squircle-lg border bg-white"/></div>}
 {error&&<div role="alert" className="rounded-squircle-lg border border-red-200 bg-white p-3 text-sm text-red-800">{error} <Button variant="outline" className="mt-2 min-h-11" disabled={busy||loading} onClick={()=>void load()}>{txt("โหลดใหม่","Reload")}</Button></div>}
 {profile&&!checking&&<><section aria-label={txt("ข้อมูลร้านค้า","Shop identity")} className="space-y-4 rounded-squircle-lg border bg-white p-4 sm:p-5">
 <div className="flex flex-wrap items-start justify-between gap-3"><div className="flex min-w-0 items-center gap-3"><span className="flex size-12 shrink-0 items-center justify-center rounded-squircle bg-emerald-50 text-brand-deep"><Store className="size-6" aria-hidden/></span><div className="min-w-0"><h2 className="break-words text-xl font-bold">{profile.name}</h2><p className="break-all text-xs text-slate-500">/{profile.slug}</p></div></div><span className={"inline-flex max-w-full items-center gap-1.5 rounded-squircle-xs px-3 py-1.5 text-xs font-medium "+(profile.verificationStatus==="verified"?"bg-emerald-50 text-brand-deep":profile.verificationStatus==="pending"?"bg-amber-50 text-amber-800":"bg-slate-100 text-slate-700")}><ShieldCheck className="size-4 shrink-0"/>{verification}</span></div>
 {profile.description&&<p className="whitespace-pre-wrap break-words text-sm text-slate-600">{profile.description}</p>}
 <div className="rounded-squircle border bg-slate-50 p-3 text-xs leading-relaxed text-slate-600">{txt("ยังไม่รองรับการแสดงและเปลี่ยนรูปปกหรือโลโก้ในหน้านี้","Cover and logo display and editing are not yet available here.")}</div>
 </section>
 <form onSubmit={save} className="space-y-4 rounded-squircle-lg border bg-white p-4 sm:p-5" aria-label={txt("แก้ไขข้อมูลสาธารณะร้านค้า","Edit public shop profile")}>
 <h2 className="text-lg font-semibold">{txt("แก้ไขข้อมูลร้านค้า","Edit shop information")}</h2><label className="block space-y-1 text-sm font-medium">{txt("ชื่อร้านค้า","Shop name")}<Input required className="min-h-11" value={name} maxLength={160} onChange={e=>setName(e.target.value)} disabled={busy}/><span className="block text-right text-xs font-normal text-slate-500" aria-hidden="true">{name.length}/160</span></label>
 <label className="block space-y-1 text-sm font-medium">{txt("คำอธิบายร้านค้า","Shop description")}<Textarea className="min-h-28" value={description} maxLength={4000} onChange={e=>setDescription(e.target.value)} disabled={busy}/><span className="block text-right text-xs font-normal text-slate-500" aria-hidden="true">{description.length}/4000</span></label>
 <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end"><Button type="button" variant="outline" className="min-h-11" disabled={busy||(profile.name===name&&profile.description===description)} onClick={()=>{setName(profile.name);setDescription(profile.description);setNotice("");}}>{txt("คืนค่าก่อนแก้ไข","Discard changes")}</Button><Button type="submit" className="min-h-11 gap-2" disabled={busy||!name.trim()||name.trim().length>160||(profile.name===name.trim()&&profile.description===description)}>{busy?<Loader2 className="size-4 animate-spin"/>:<Save className="size-4"/>}{txt("บันทึกข้อมูล","Save changes")}</Button></div>
 {notice&&<p role="status" className="text-sm text-brand-deep">{notice}</p>}
 <p className="text-xs text-slate-500">{txt("การยืนยันตัวตนและข้อมูลจัดส่งไม่เปลี่ยนตามข้อมูลสาธารณะ","Identity verification and delivery settings are not changed by public profile edits.")}</p></form>
 <section aria-label={txt("ตั้งค่าที่เกี่ยวข้อง","Related settings")} className="space-y-3 rounded-squircle-lg border bg-white p-4 sm:p-5"><h2 className="text-lg font-semibold">{txt("ตั้งค่าที่เกี่ยวข้อง","Related settings")}</h2>
 {[{to:"/seller/fulfillment",name:txt("การจัดส่ง","Shipping profile"),description:txt("ต้นทางและขนาดพัสดุ","Origin and package dimensions"),Icon:Truck},{to:"/seller/inventory",name:txt("คลังสินค้า","Inventory"),description:txt("จัดการสินค้าคงเหลือของร้าน","Manage your shop stock"),Icon:Boxes},{to:"/auth?marketplace=1&account=1",name:txt("จัดการบัญชีร้านค้า","Manage seller account"),description:txt("ดูข้อมูลบัญชีและออกจากระบบ","View account details and sign out"),Icon:UserCircle}].map(({to,name,description,Icon})=><Link key={to} to={to} className="flex min-h-11 items-start gap-3 rounded-squircle border p-3 hover:border-brand focus-visible:outline-2 focus-visible:outline-brand"><span className="flex size-10 shrink-0 items-center justify-center rounded-squircle-sm bg-slate-100 text-brand-deep"><Icon className="size-5"/></span><span className="min-w-0 flex-1"><span className="block text-sm font-medium">{name}</span><span className="mt-1 block text-xs text-slate-500">{description}</span></span><ArrowUpRight className="size-4 shrink-0 text-slate-400"/></Link>)}
 </section></>}
 </main></div>;
}
