import {useEffect,useRef,useState} from "react";
import {useLanguage} from "@velnox/shared/lib/i18n";
import {Button} from "@velnox/shared/components/ui/button";
import {Input} from "@velnox/shared/components/ui/input";
import {Dialog,DialogContent,DialogDescription,DialogHeader,DialogTitle} from "@velnox/shared/components/ui/dialog";
import {checkFulfillmentOwner,fulfillmentRequest,originInput,parcelInput,type OriginInput,type OriginProfile,type ParcelProfile} from "@/lib/primary-seller-fulfillment";
const emptyOrigin:OriginInput={postcode:"",province:"",district:"",subdistrict:""};
const emptyParcel={weightGrams:"",lengthMm:"",widthMm:"",heightMm:""};
export default function PrimarySellerFulfillment({shopId,product,close}:{shopId:string;product:{id:string;name:string}|null;close:()=>void}){
 const {lang}=useLanguage(),tr=(th:string,en:string)=>lang==="th"?th:en;
 const [origin,setOrigin]=useState({...emptyOrigin}),[parcel,setParcel]=useState({...emptyParcel}),[variant,setVariant]=useState<string|null>(null);
 const [profile,setProfile]=useState<OriginProfile|ParcelProfile|null>(null),[busy,setBusy]=useState(true),[failed,setFailed]=useState(false),[saved,setSaved]=useState(false);
 const active=useRef<AbortController|null>(null);
 const guard=useRef<AbortController|null>(null);
 const [checking,setChecking]=useState(false);
 const clear=()=>{setFailed(true);setProfile(null);setOrigin({...emptyOrigin});setParcel({...emptyParcel});setSaved(false);};
 function fill(data:OriginProfile|ParcelProfile,selection:string|null){
  setProfile(data);
  if("origin" in data){setOrigin(data.origin?{postcode:data.origin.postcode,province:data.origin.province,district:data.origin.district,subdistrict:data.origin.subdistrict}:{...emptyOrigin});return;}
  const p=selection===null?data.parcel:data.variants.find(v=>v.id===selection)?.parcel;
  setParcel(p?{weightGrams:String(p.weightGrams),lengthMm:String(p.lengthMm),widthMm:String(p.widthMm),heightMm:String(p.heightMm)}:{...emptyParcel});
 }
 async function load(body?:ReturnType<typeof originInput>|ReturnType<typeof parcelInput>){
  if(active.current||guard.current)return;const c=new AbortController();active.current=c;
  setBusy(true);setFailed(false);setSaved(false);
  try{
   const data=await fulfillmentRequest(shopId,product?.id??null,body??undefined,c.signal);
   if(active.current!==c||c.signal.aborted)return;
   fill(data,variant);
   if(body){const confirmed="origin" in data?data.origin:variant===null?data.parcel:data.variants.find(v=>v.id===variant)?.parcel;if(!confirmed)throw Error("Missing confirmed profile");
    for(const [key,value] of Object.entries(body))if(key!=="variantId"&&(confirmed as any)[key]!==value)throw Error("Unexpected saved state");setSaved(true);}
  }catch{if(active.current===c&&!c.signal.aborted)clear();}
  finally{if(active.current===c){active.current=null;if(!c.signal.aborted)setBusy(false);}}
 }
 useEffect(()=>{
  setVariant(null);void load();
  const verify=async()=>{
   if(document.visibilityState!=="visible"||active.current||guard.current)return;
   const c=new AbortController();guard.current=c;setChecking(true);
   try{await checkFulfillmentOwner(shopId,c.signal);}
   catch{if(guard.current===c&&!c.signal.aborted)clear();}
   finally{if(guard.current===c){guard.current=null;if(!c.signal.aborted)setChecking(false);}}
  };
  const onFocus=()=>{void verify();};
  window.addEventListener("focus",onFocus);document.addEventListener("visibilitychange",onFocus);
  return()=>{window.removeEventListener("focus",onFocus);document.removeEventListener("visibilitychange",onFocus);active.current?.abort();active.current=null;guard.current?.abort();guard.current=null;};
 },[shopId,product?.id]);
 const valid=product?(variant===null||profile&&"variants" in profile&&profile.variants.some(v=>v.id===variant)?parcelInput(variant,parcel):null):originInput(origin);
 return <Dialog open onOpenChange={v=>{if(!v)close()}}><DialogContent className="max-h-[90vh] overflow-y-auto"><DialogHeader>
 <DialogTitle>{product?tr("ข้อมูลขนาดพัสดุ","Parcel dimensions"):tr("ต้นทางจัดส่งสินค้า","Dispatch origin")}</DialogTitle>
 <DialogDescription>{product?product.name:tr("เก็บข้อมูลพื้นที่ต้นทางของร้านไว้เป็นส่วนตัว","The shop's routing information remains private.")}
 {" · "}{tr("ยังไม่ใช่ค่าขนส่งหรือการจองขนส่ง","Does not set shipping fees or book a shipment.")}</DialogDescription>
 </DialogHeader>
 {busy||checking?<p role="status" className="text-sm text-slate-600">{tr("กำลังโหลดข้อมูล","Loading shipping profile")}</p>:failed?
 <div role="alert" className="space-y-2 rounded-lg border p-3 text-sm"><p>{tr("ระบบยังไม่พร้อมหรือบันทึกไม่สำเร็จ กรุณาโหลดข้อมูลอีกครั้ง","Unavailable or save not confirmed. Reload before retrying.")}</p><Button variant="outline" onClick={()=>void load()}>{tr("ลองใหม่","Retry")}</Button></div>:
 profile&&<form className="grid gap-3" onSubmit={e=>{e.preventDefault();if(profile.writable&&valid&&!busy&&!checking)void load(valid)}}>
 {product&&"variants" in profile?<>{profile.variants.length>0&&<label className="grid gap-1 text-sm">{tr("ตัวเลือกสินค้า","Product variant")}<select className="h-11 rounded-md border bg-white px-3" value={variant??""} onChange={e=>{const v=e.target.value||null;setVariant(v);fill(profile,v);setSaved(false);}}><option value="">{tr("สินค้าหลัก (ต่อชิ้น)","Base product (per item)")}</option>{profile.variants.map(v=><option key={v.id} value={v.id}>{v.name}{v.parcel?"":tr(" (ยังไม่ระบุ)"," (not set)")}</option>)}</select></label>}
 {([{key:"weightGrams",label:tr("น้ำหนักรวมบรรจุภัณฑ์ (กรัม)","Packed weight (g)")},{key:"lengthMm",label:tr("ความยาวกล่อง (มม.)","Packed length (mm)")},{key:"widthMm",label:tr("ความกว้างกล่อง (มม.)","Packed width (mm)")},{key:"heightMm",label:tr("ความสูงกล่อง (มม.)","Packed height (mm)")} ] as const).map(({key,label})=><label key={key} className="grid gap-1 text-sm">{label}<Input readOnly={!profile.writable} required inputMode="numeric" value={parcel[key]} autoComplete="off" onChange={e=>{setParcel({...parcel,[key]:e.target.value});setSaved(false);}}/></label>)}
 </>:([{key:"postcode",label:tr("รหัสไปรษณีย์ต้นทาง","Origin postcode")},{key:"province",label:tr("จังหวัด","Province")},{key:"district",label:tr("อำเภอ/เขต","District")},{key:"subdistrict",label:tr("ตำบล/แขวง","Subdistrict")}] as const).map(({key,label})=><label key={key} className="grid gap-1 text-sm">{label}<Input readOnly={!profile.writable} required inputMode={key==="postcode"?"numeric":"text"} maxLength={key==="postcode"?5:100} value={origin[key]} onChange={e=>{setOrigin({...origin,[key]:e.target.value});setSaved(false);}}/></label>)}
 <p className="text-xs text-slate-500">{tr("บันทึกค่าตามพัสดุจริง ห้ามประมาณราคาเอง ราคาขนส่งจะตรวจจากผู้ให้บริการเมื่อเชื่อมต่อแล้ว","Enter actual packed measurements. Carrier coverage and prices will be verified after integration.")}</p>
 {!profile.writable&&<p role="status" className="text-sm text-slate-600">{tr("ดูข้อมูลได้ แต่ยังไม่เปิดแก้ไข","Read-only; editing is not enabled.")}</p>}
 <Button type="submit" disabled={!profile.writable||!valid||busy||checking}>{tr("บันทึกข้อมูล","Save profile")}</Button>
 {saved&&<p role="status" className="text-sm text-brand">{tr("บันทึกข้อมูลแล้ว","Profile saved")}</p>}
 </form>}
 </DialogContent></Dialog>
}
