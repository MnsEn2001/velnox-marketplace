import { useEffect,useState } from "react";

const UUID=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const TYPES=new Set(["image/png","image/jpeg","image/webp"]);
const MAX=5242880;
type Item={id:string;contentType:string;sizeBytes:number;isPrimary:boolean};
type Photo=Item&{url:string};
export function parseCenterMediaList(value:unknown,productId:string):Item[]|null{
 const d=value as {productId?:unknown;items?:unknown};
 if(d?.productId!==productId||!Array.isArray(d.items)||d.items.length>8)return null;
 const ids=new Set<string>();let primary=0;
 const items:Item[]=[];
 for(const x of d.items){
  if(!x||typeof x.id!=="string"||!UUID.test(x.id)||ids.has(x.id)||!TYPES.has(x.contentType)||
    !Number.isSafeInteger(x.sizeBytes)||x.sizeBytes<1||x.sizeBytes>MAX||typeof x.isPrimary!=="boolean")return null;
  ids.add(x.id);if(x.isPrimary)primary++;
  items.push({id:x.id,contentType:x.contentType,sizeBytes:x.sizeBytes,isPrimary:x.isPrimary});
 }
 return primary===(items.length?1:0)?items:null;
}
async function post(route:"list"|"read",body:Record<string,string>,signal:AbortSignal,actor:string){
 return fetch("/api/center-qa/product-review/media/"+route,{method:"POST",credentials:"same-origin",cache:"no-store",redirect:"error",
 headers:{"Content-Type":"application/json","X-Velnox-Center-Actor":actor},body:JSON.stringify(body),signal});
}
export default function CenterProductMediaReview({productId,sessionId,thai,onExpired,onReviewed}:{productId:string;sessionId:string;thai:boolean;onExpired:(value:null)=>void;onReviewed:(value:string[]|null)=>void}){
 const [photos,setPhotos]=useState<Photo[]|null>(null);
 const [loaded,setLoaded]=useState<string[]>([]);
 const [error,setError]=useState(false);
 const [checked,setChecked]=useState(false);
 const [revision,setRevision]=useState(0);
 useEffect(()=>{
  let active=true;
  const ctl=new AbortController(),urls:string[]=[];
  const timer=setTimeout(()=>ctl.abort(),30000);
  setPhotos(null);setLoaded([]);setError(false);setChecked(false);onReviewed(null);
  (async()=>{
   try{
    const result=await post("list",{productId},ctl.signal,sessionId);
    if(result.status===401){if(active)onExpired(null);return;}
    const payload=await result.json().catch(()=>null);
    const items=result.ok&&payload?.success===true?parseCenterMediaList(payload.data,productId):null;
    if(!items)throw Error();
    const next:Photo[]=[];
    for(const item of items){
     const res=await post("read",{productId,assetId:item.id},ctl.signal,sessionId);
     if(res.status===401){if(active)onExpired(null);return;}
     if(!res.ok||res.headers.get("Content-Type")!==item.contentType||Number(res.headers.get("Content-Length"))!==item.sizeBytes)throw Error();
     const blob=await res.blob();
     if(!active)return;
     if(blob.size!==item.sizeBytes||blob.type!==item.contentType)throw Error();
     const url=URL.createObjectURL(blob);urls.push(url);
     next.push({...item,url});
    }
    if(active)setPhotos(next);
   }catch{if(active)setError(true);}
   finally{clearTimeout(timer);}
  })();
  return()=>{active=false;ctl.abort();clearTimeout(timer);urls.forEach(URL.revokeObjectURL);};
 },[productId,sessionId,revision,onExpired,onReviewed]);
 const t=(th:string,en:string)=>thai?th:en;
 const ready=photos!==null&&!error&&loaded.length===photos.length;
 function check(value:boolean){
  setChecked(value);
  onReviewed(value&&ready?photos!.map(x=>x.id):null);
 }
 return <div className="my-3 space-y-2 rounded-squircle-sm border bg-white p-2" aria-label={t("ตรวจรูปสินค้า","Review product photos")}>
  <p className="font-medium">{t("ตรวจรูปสินค้า","Review product photos")}</p>
  {error?<div role="alert" className="text-xs text-red-700">{t("อ่านรูปสินค้าไม่สำเร็จ ยังอนุมัติไม่ได้","Photos unavailable; approval blocked.")} <button type="button" onClick={()=>{onReviewed(null);setRevision(n=>n+1);}} className="underline">{t("ลองอีกครั้ง","Retry")}</button></div>:
  photos===null?<p role="status" className="text-xs">{t("กำลังโหลดรูปสินค้า","Loading product photos")}</p>:
  photos.length===0?<p className="text-xs text-slate-600">{t("สินค้านี้ไม่มีรูปที่แนบไว้","No attached product photos.")}</p>:
  <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2">{photos.map((photo,i)=><li key={photo.id}>
   <a href={photo.url} target="_blank" rel="noopener noreferrer" className="block rounded-squircle-sm border"><img src={photo.url} alt={t("รูปสินค้า "+(i+1),"Product photo "+(i+1))} className="aspect-square w-full object-contain" onLoad={()=>setLoaded(old=>old.includes(photo.id)?old:[...old,photo.id])} onError={()=>{setError(true);setChecked(false);onReviewed(null);}}/></a>
   <p className="text-xs text-slate-600">{photo.isPrimary?t("รูปหลัก","Primary photo"):t("รูปเพิ่มเติม","Additional photo")}</p>
  </li>)}</ul>}
  <label className="flex items-start gap-2 text-xs"><input type="checkbox" checked={checked} disabled={!ready} onChange={e=>check(e.target.checked)}/>{photos?.length===0?t("ยืนยันว่าไม่มีรูปสินค้าแนบไว้","I confirm there are no attached photos."):t("ฉันตรวจรูปทั้งหมดแล้วและยืนยันว่าชุดภาพนี้เหมาะสมสำหรับเผยแพร่","I reviewed all photos and confirm this gallery is appropriate to publish.")}</label>
 </div>;
}
