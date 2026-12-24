import {useEffect,useRef,useState,type FormEvent} from "react";
import {Link,useNavigate} from "react-router";
import {Store,UserCircle,ShieldCheck,Save,Loader2,ShoppingBag,MessageCircle,Wallet,ImageOff} from "lucide-react";
import {Logo} from "@velnox/shared/components/Logo";
import {Button} from "@velnox/shared/components/ui/button";
import {Input} from "@velnox/shared/components/ui/input";
import {Textarea} from "@velnox/shared/components/ui/textarea";
import {useLanguage} from "@velnox/shared/lib/i18n";
import {primarySellerRequest,primarySession,dataOf,id} from "@/lib/primary-seller-products";
import PrimarySellerNotificationBell from "./PrimarySellerNotificationBell";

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
 const {t,lang}=useLanguage(),th=lang==="th",txt=(a:string,b:string)=>th?a:b,navigate=useNavigate();
 const [profile,setProfile]=useState<Profile|null>(null),[name,setName]=useState(""),[description,setDescription]=useState("");
 const [loading,setLoading]=useState(true),[busy,setBusy]=useState(false),[error,setError]=useState(""),[notice,setNotice]=useState("");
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
  }catch{if(!c.signal.aborted)setError(failure);}finally{if(!c.signal.aborted)setLoading(false);}
 }
 useEffect(()=>{void load();return()=>controller.current?.abort()},[]);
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
  finally{op.current=false;if(!c.signal.aborted)setBusy(false);}
 }
 const verification=profile?({unverified:txt("ยังไม่ยืนยันตัวตน","Unverified"),pending:txt("รอตรวจสอบ","Pending review"),verified:txt("ยืนยันตัวตนแล้ว","Verified"),rejected:txt("ไม่ผ่านการยืนยัน","Not verified")} as const)[profile.verificationStatus]:"";
 return <div className="min-h-screen bg-background text-slate-900">
 <header className="sticky top-0 z-40 border-b border-white/15 bg-brand text-white"><div className="mx-auto max-w-6xl px-4 sm:px-6"><div className="flex h-16 items-center justify-between"><Link to="/seller/shop"><Logo tone="light"/></Link><div className="flex items-center gap-1"><PrimarySellerNotificationBell/><Link to="/auth?marketplace=1&account=1" aria-label={txt("เข้าสู่บัญชีและออกจากระบบ","Account and sign out")}><UserCircle className="size-6"/></Link></div></div><nav className="flex gap-2 overflow-auto pb-2">{[{to:"/seller/shop",label:t("sellerNav.shop"),Icon:Store},{to:"/seller/orders",label:t("sellerNav.orders"),Icon:ShoppingBag},{to:"/seller/chat",label:t("sellerNav.chat"),Icon:MessageCircle},{to:"/seller/income",label:t("sellerNav.income"),Icon:Wallet},{to:"/seller/profile",label:t("sellerNav.profile"),Icon:UserCircle}].map(({to,label,Icon})=><Link key={to} to={to} aria-current={to==="/seller/profile"?"page":undefined} className="flex shrink-0 items-center gap-1.5 rounded-md px-3 py-2 text-sm font-medium hover:bg-white/20"><Icon className="size-4"/>{label}</Link>)}</nav></div></header>
 <main className="mx-auto w-full max-w-3xl px-4 py-6 sm:px-6 sm:py-8 space-y-5">
 <h1 className="text-xl font-bold">{txt("โปรไฟล์ร้านค้า","Shop profile")}</h1>
 {loading&&<p role="status" className="flex items-center gap-2"><Loader2 className="size-4 animate-spin"/>{txt("กำลังโหลดข้อมูล","Loading profile")}</p>}
 {error&&<div role="alert" className="rounded-xl border border-rose-200 bg-white p-3 text-sm text-rose-800">{error} <Button variant="outline" size="sm" disabled={busy||loading} onClick={()=>void load()}>{txt("โหลดใหม่","Reload")}</Button></div>}
 {profile&&<><section aria-label={txt("ข้อมูลร้านค้า","Shop identity")} className="space-y-4 rounded-2xl border bg-white p-4 sm:p-5">
 <div className="relative"><div className="h-36 sm:h-44 rounded-xl bg-slate-200 flex items-center justify-center text-slate-500"><ImageOff className="size-5" aria-hidden/></div><div className="absolute -bottom-6 left-4 flex size-16 rounded-2xl border-4 border-white bg-slate-100 items-center justify-center shadow-sm"><Store className="size-7 text-slate-400" aria-hidden/></div></div>
 <div className="pt-6 flex flex-wrap items-start justify-between gap-2"><div className="min-w-0"><h2 className="text-xl font-bold break-words">{profile.name}</h2><p className="text-xs text-slate-500 break-words">/{profile.slug}</p></div><span className="inline-flex items-center gap-1.5 rounded-full bg-slate-100 px-3 py-1 text-xs font-medium"><ShieldCheck className="size-4"/>{verification}</span></div>
 <p className="text-sm text-slate-600 whitespace-pre-wrap break-words">{profile.description}</p><p className="text-xs text-slate-500">{txt("ยังไม่รองรับการแสดงและเปลี่ยนรูปปกหรือโลโก้ในหน้านี้","Cover and logo display and editing are not yet available here.")}</p>
 </section>
 <form onSubmit={save} className="rounded-2xl border bg-white p-4 sm:p-5 space-y-4" aria-label={txt("แก้ไขข้อมูลสาธารณะร้านค้า","Edit public shop profile")}>
 <h2 className="font-semibold">{txt("แก้ไขข้อมูลร้านค้า","Edit shop information")}</h2><label className="block space-y-1 text-sm font-medium">{txt("ชื่อร้านค้า","Shop name")}<Input required value={name} maxLength={160} onChange={e=>setName(e.target.value)} disabled={busy}/></label>
 <label className="block space-y-1 text-sm font-medium">{txt("คำอธิบายร้านค้า","Shop description")}<Textarea value={description} maxLength={4000} onChange={e=>setDescription(e.target.value)} disabled={busy}/></label>
 <Button type="submit" className="w-full gap-2" disabled={busy||!name.trim()||name.trim().length>160||(profile.name===name.trim()&&profile.description===description)}>{busy?<Loader2 className="size-4 animate-spin"/>:<Save className="size-4"/>}{txt("บันทึกข้อมูล","Save changes")}</Button>
 {notice&&<p role="status" className="text-sm text-brand">{notice}</p>}
 <p className="text-xs text-slate-500">{txt("การยืนยันตัวตนและข้อมูลจัดส่งไม่เปลี่ยนตามข้อมูลสาธารณะ","Identity verification and delivery settings are not changed by public profile edits.")}</p></form>
 <Button asChild variant="outline" className="w-full"><Link to="/auth?marketplace=1&account=1">{txt("จัดการบัญชีร้านค้า","Manage seller account")}</Link></Button></>}
 </main></div>;
}
