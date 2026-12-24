import {useEffect,useRef,useState} from "react";
import {Button} from "@velnox/shared/components/ui/button";
import {Badge} from "@velnox/shared/components/ui/badge";
import {Dialog,DialogContent,DialogDescription,DialogHeader,DialogTitle} from "@velnox/shared/components/ui/dialog";
import {useLanguage} from "@velnox/shared/lib/i18n";
import {ImageOff,ImagePlus,Loader2,RefreshCw,Star,Trash2} from "lucide-react";
import {primarySellerRequest,primarySession,productList,type Product} from "@/lib/primary-seller-products";
import {decodeProductMedia,IMAGE_TYPES,mediaRequest,validImageFile,verifiedMediaBlob,MAX_GALLERY_IMAGES,type ProductMedia} from "@/lib/primary-product-media";
type Translate=(th:string,en:string)=>string;
function AssetImage({shopId,productId,asset,expired,txt}:{shopId:string;productId:string;asset:ProductMedia;expired:()=>void;txt:Translate}){
 const [url,setUrl]=useState<string|null>(null),[failed,setFailed]=useState(false);
 useEffect(()=>{let objectUrl:string|undefined;const c=new AbortController();setUrl(null);setFailed(false);
 (async()=>{try{const r=await mediaRequest(shopId,productId,"GET",asset.id,false,undefined,c.signal);if(r.status===401){if(!c.signal.aborted)expired();return;}const b=await verifiedMediaBlob(r,asset);if(!b||c.signal.aborted)throw Error("Invalid image");
 objectUrl=URL.createObjectURL(b);setUrl(objectUrl);
 }catch{if(!c.signal.aborted)setFailed(true);}})();return()=>{c.abort();if(objectUrl)URL.revokeObjectURL(objectUrl);};},[shopId,productId,asset.id,asset.contentType,asset.sizeBytes]);
 return <div className="aspect-square overflow-hidden rounded-lg bg-slate-100 flex items-center justify-center">{url&&!failed?<img src={url} alt={txt("รูปสินค้า","Product image")} className="h-full w-full object-contain" onError={()=>setFailed(true)}/>:failed?<div className="text-xs text-slate-500 text-center"><ImageOff className="mx-auto size-5"/>{txt("ไม่สามารถโหลดรูปได้","Image unavailable")}</div>:<Loader2 className="size-5 animate-spin text-slate-400"/>}</div>;
}
export default function PrimarySellerProductGallery({product,shopId,close,expired}:{product:Product;shopId:string;close:()=>void;expired:()=>void}){
 const {lang}=useLanguage(),txt:Translate=(th,en)=>lang==="th"?th:en;
 const [items,setItems]=useState<ProductMedia[]|null>(null),[editable,setEditable]=useState(false),[busy,setBusy]=useState(true),[error,setError]=useState(""),[file,setFile]=useState<File|null>(null),[remove,setRemove]=useState<string|null>(null);
 const lock=useRef(false),controller=useRef<AbortController|null>(null),epoch=useRef(0),input=useRef<HTMLInputElement>(null);
 const unavailable=()=>txt("ระบบรูปสินค้ายังไม่พร้อม กรุณาลองใหม่","Product images are unavailable. Please try again.");
 async function verifySession(signal:AbortSignal){
 const me=await primarySellerRequest("me","GET",undefined,signal);if(signal.aborted)throw Error("Aborted");
 if(me.status===401){expired();throw Error("Unauthorized");}
 const s=me.ok?primarySession(me.payload):null;if(!s||s.shop.id!==shopId||product.shopId!==shopId){expired();throw Error("Session changed");}
 const p=await primarySellerRequest("products","GET",undefined,signal,shopId);if(signal.aborted)throw Error("Aborted");
 if(p.status===401){expired();throw Error("Unauthorized");}
 const current=p.ok?productList(p.payload)?.find(x=>x.id===product.id&&x.shopId===shopId):null;
 if(!current)throw Error("Product unavailable");return current.status==="draft";
 }
 async function list(signal:AbortSignal){const response=await mediaRequest(shopId,product.id,"GET",undefined,false,undefined,signal);if(signal.aborted)throw Error("Aborted");if(response.status===401){expired();throw Error("Unauthorized");}const data=response.ok?decodeProductMedia(await response.json().catch(()=>null)):null;if(!data)throw Error("Unavailable");return data;}
 async function run(action?:"upload"|"delete"|"primary",assetId?:string){
 if(lock.current)return;lock.current=true;setBusy(true);setError("");setRemove(null);if(action!=="upload"){setFile(null);if(input.current)input.current.value="";}setEditable(false);setItems(null);const c=new AbortController(),generation=++epoch.current;controller.current?.abort();controller.current=c;
 try{
 const draft=await verifySession(c.signal);if(c.signal.aborted)return;
 if(action){if(!draft||!items)throw Error("Not editable");if(action==="upload"&&(items.length>=MAX_GALLERY_IMAGES||!file||!await validImageFile(file)))throw Error("Invalid file");if(action!=="upload"&&!items.some(i=>i.id===assetId))throw Error("Invalid asset");
 const response=await mediaRequest(shopId,product.id,action==="delete"?"DELETE":"POST",assetId,action==="primary",action==="upload"?file!:undefined,c.signal);
 if(c.signal.aborted)return;if(response.status===401){expired();throw Error("Unauthorized");}if(!response.ok)throw Error("Mutation failed");
 // Confirm a successful upload response, then use the authoritative read.
 const changed=decodeProductMedia(await response.json().catch(()=>null));if(!changed)throw Error("Mutation result unavailable");
 const fresh=await list(c.signal);
 if(action==="delete"&&changed.some(i=>i.id===assetId)||action==="primary"&&!changed.some(i=>i.id===assetId&&i.isPrimary)||action==="upload"&&!fresh.some(i=>changed.some(u=>u.id===i.id)&&!items.some(old=>old.id===i.id))||action==="delete"&&fresh.some(i=>i.id===assetId)||action==="primary"&&!fresh.some(i=>i.id===assetId&&i.isPrimary))throw Error("Result unavailable");
 if(c.signal.aborted||epoch.current!==generation)return;
 setItems(fresh);if(action==="upload"){setFile(null);if(input.current)input.current.value="";}
 }else{const fresh=await list(c.signal);if(c.signal.aborted||epoch.current!==generation)return;setItems(fresh);}
 setEditable(draft&&product.status==="draft");
 }catch{if(!c.signal.aborted&&epoch.current===generation){setItems(null);setEditable(false);setError(action?txt("ไม่สามารถยืนยันผลการแก้ไขได้ โปรดรีเฟรชก่อนลองใหม่","Could not confirm the change. Refresh before trying again."):unavailable());if(action==="upload"){setFile(null);if(input.current)input.current.value="";}}}
 finally{if(!c.signal.aborted&&epoch.current===generation){lock.current=false;setBusy(false);}}
 }
 useEffect(()=>{lock.current=false;void run();return()=>{epoch.current++;controller.current?.abort();};},[product.id,shopId]);
 return <Dialog open onOpenChange={v=>{if(!v&&!busy)close();}}><DialogContent className="max-w-2xl max-h-[90vh] overflow-auto"><DialogHeader><DialogTitle>{txt("รูปสินค้า","Product images")}</DialogTitle><DialogDescription>{product.name} · {txt("จัดการรูปได้เฉพาะสินค้าฉบับร่าง","Image changes are available on draft products only.")}</DialogDescription></DialogHeader>
 <div className="flex justify-between items-center gap-2"><p className="text-sm text-slate-500">{items?txt("รูปทั้งหมด","Total images")+": "+items.length:txt("กำลังตรวจสอบข้อมูล","Checking gallery")}</p><Button variant="outline" disabled={busy} onClick={()=>void run()}><RefreshCw className="size-4"/>{txt("รีเฟรช","Refresh")}</Button></div>
 {busy&&<p role="status" className="flex items-center gap-2 text-sm text-slate-500"><Loader2 className="size-4 animate-spin"/>{txt("กำลังดำเนินการ","Working…")}</p>}
 {error&&<p role="alert" className="rounded-xl border border-rose-200 p-3 text-sm text-rose-700">{error}</p>}
 {items&&items.length===0&&!busy&&<p className="text-sm text-slate-500">{txt("ยังไม่มีรูปสินค้า","No product images yet")}</p>}
 {items&&<div className="grid grid-cols-2 sm:grid-cols-3 gap-3">{items.map(asset=><div key={asset.id} className="rounded-xl border p-2 space-y-2"><AssetImage shopId={shopId} productId={product.id} asset={asset} expired={expired} txt={txt}/>{asset.isPrimary&&<Badge variant="outline">{txt("รูปหลัก","Primary image")}</Badge>}<div className="flex flex-wrap gap-1">{!asset.isPrimary&&<Button size="sm" variant="ghost" disabled={!editable||busy} onClick={()=>void run("primary",asset.id)}><Star className="size-4"/>{txt("ตั้งรูปหลัก","Set primary")}</Button>}<Button size="sm" variant="ghost" disabled={!editable||busy} onClick={()=>setRemove(asset.id)}><Trash2 className="size-4"/>{txt("นำออก","Remove")}</Button></div>{remove===asset.id&&<div className="rounded bg-slate-50 p-2 text-xs"><p>{txt("นำรูปนี้ออกจากสินค้าใช่ไหม?","Remove this image from the product?")}</p><div className="flex gap-1 mt-1"><Button size="sm" variant="outline" onClick={()=>setRemove(null)}>{txt("ยกเลิก","Cancel")}</Button><Button size="sm" variant="destructive" disabled={busy||!editable} onClick={()=>void run("delete",asset.id)}>{txt("ยืนยัน","Confirm")}</Button></div></div>}</div>)}</div>}
 {editable&&items&&items.length>=MAX_GALLERY_IMAGES&&<p className="text-sm text-slate-500">{txt("เพิ่มรูปได้สูงสุด 8 รูป","Maximum 8 images")}</p>}
 {editable&&items&&items.length<MAX_GALLERY_IMAGES&&<form className="grid gap-2 border-t pt-3" onSubmit={e=>{e.preventDefault();void run("upload")}}><label className="text-sm font-medium">{txt("เพิ่มรูปสินค้า","Add product image")}<input ref={input} type="file" accept={IMAGE_TYPES.join(",")} className="block w-full mt-2 text-sm" disabled={busy} onChange={e=>{const f=e.target.files?.[0]??null;setFile(f);setError("");if(f){const selected=f;void validImageFile(f).then(ok=>{if(!ok&&input.current?.files?.[0]===selected){setFile(null);setError(txt("เลือกไฟล์ PNG, JPEG หรือ WebP ขนาดไม่เกิน 5 MB","Choose PNG, JPEG or WebP up to 5 MB."));if(input.current)input.current.value="";}});}}}/></label><p className="text-xs text-slate-500">PNG / JPEG / WebP · 5 MB · {txt("สูงสุด 4096 พิกเซลต่อด้านและ 12 ล้านพิกเซล","Max 4096 px per side and 12 MP")}</p><Button type="submit" disabled={busy||!file}><ImagePlus className="size-4"/>{txt("อัปโหลดรูป","Upload image")}</Button></form>}
 <Button variant="outline" disabled={busy} onClick={close}>{txt("ปิด","Close")}</Button>
 </DialogContent></Dialog>;
}
