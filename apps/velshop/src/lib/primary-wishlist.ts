import {useCallback,useEffect,useRef,useState} from "react";
import {useAuth} from "@velnox/shared/hooks/use-auth";
import {getAuthState} from "@velnox/shared/lib/api-client";
import {api,useAction} from "@velnox/shared/lib/api-routes";
import {chatId,chatIdentity} from "@velnox/shared/lib/primary-chat";

export interface WishlistRow {
 id:string;productId:string;productName:string;price:number;unit:string;shopName?:string|null;
 productImageUrl?:string|null;rating?:number|null;soldCount?:number|null;availableStock?:number|null;
 hasVariants?:boolean;unavailable?:boolean;priceSatang?:string;inStock?:boolean;
}
const base="/api/auth/provisional/commerce/wishlist/items";
const record=(v:unknown):Record<string,unknown>|null=>v!==null&&typeof v==="object"&&!Array.isArray(v)?v as Record<string,unknown>:null;
const label=(v:unknown):v is string=>typeof v==="string"&&v.trim().length>0&&v.length<=4000;
const ownerMatches=(id:string)=>getAuthState().isAuthenticated&&getAuthState().user?.id===id&&getAuthState().user?.accountType==="marketplace";
async function request(owner:string,path:string,signal:AbortSignal,body?:object){
 if(location.origin!=="https://velshop.pages.dev"||!chatId(owner)||!ownerMatches(owner))throw Error("Account changed");
 if(await chatIdentity("buyer",signal)!==owner||!ownerMatches(owner))throw Error("Account changed");
 const response=await fetch(base+path,{credentials:"same-origin",cache:"no-store",redirect:"error",signal:AbortSignal.any([signal,AbortSignal.timeout(15000)]),method:body?"POST":"GET",headers:{"X-Velnox-Wishlist-Owner":owner,...(body?{"Content-Type":"application/json"}:{})},body:body?JSON.stringify(body):undefined});
 if(!response.ok)throw Error("Wishlist unavailable");
 const json=record(await response.json()),data=json?.success===true?record(json.data):null;
 if(!data||await chatIdentity("buyer",signal)!==owner||!ownerMatches(owner)||signal.aborted)throw Error("Account changed");
 return data;
}
export function decodeWishlistPage(data:Record<string,unknown>){
 if(!Array.isArray(data.items)||data.items.length>30||(data.nextCursor!==null&&!chatId(data.nextCursor)))throw Error("Invalid wishlist page");
 const rows:WishlistRow[]=[],seen=new Set<string>();
 for(const item of data.items){
  const r=record(item);
  if(!r||!chatId(r.productId)||seen.has(r.productId)||typeof r.savedAt!=="string"||!Number.isFinite(Date.parse(r.savedAt)))throw Error("Invalid wishlist row");
  seen.add(r.productId);
  if(r.product===null){rows.push({id:r.productId,productId:r.productId,productName:"",price:0,unit:"",unavailable:true});continue;}
  const p=record(r.product);
  if(!p||p.id!==r.productId||!chatId(p.shopId)||!label(p.name)||!label(p.shopName)||p.currency!=="THB"||typeof p.priceSatang!=="string"||!/^\d{1,16}$/.test(p.priceSatang)||!Number.isSafeInteger(Number(p.priceSatang))||typeof p.inStock!=="boolean"||(p.imageMediaId!==null&&!chatId(p.imageMediaId)))throw Error("Invalid public product");
  rows.push({id:r.productId,productId:r.productId,productName:p.name,price:Number(p.priceSatang)/100,priceSatang:p.priceSatang,unit:"",shopName:p.shopName,productImageUrl:p.imageMediaId?"/api/product-media/"+p.imageMediaId:null,inStock:p.inStock});
 }
 if(data.nextCursor!==null&&(rows.length!==30||rows[29]?.productId!==data.nextCursor))throw Error("Invalid cursor");
 return {rows,cursor:data.nextCursor as string|null,writable:data.writable===true};
}
export function exactWishlistPrice(value:string){
 const satang=BigInt(value),whole=satang/100n,remainder=satang%100n;
 return "฿"+whole.toLocaleString("th-TH")+(remainder?"."+remainder.toString().padStart(2,"0"):"");
}
async function list(owner:string,signal:AbortSignal){
 const rows:WishlistRow[]=[],seen=new Set<string>();let cursor:string|null=null,writable=true;
 for(let i=0;i<10;i++){
  const page=decodeWishlistPage(await request(owner,cursor?"?cursor="+encodeURIComponent(cursor):"",signal));
  writable=writable&&page.writable;
  for(const row of page.rows){if(seen.has(row.productId))throw Error("Repeated cursor");seen.add(row.productId);rows.push(row);}
  if(!page.cursor)return {rows,writable};cursor=page.cursor;
 }
 throw Error("Wishlist page limit");
}
export function useWishlist(){
 const {user,isAuthenticated}=useAuth(),legacyList=useAction(api.customer.myWishlist),legacyToggle=useAction(api.customer.toggleWishlistAction);
 const primary=location.origin==="https://velshop.pages.dev"||user?.accountType==="marketplace";
 const owner=isAuthenticated&&user?.id&&(!primary||user.accountType==="marketplace")?user.id:null;
 const key=owner?(primary?"primary:":"legacy:")+owner:null;
 const scope=useRef<{key:string|null;controller:AbortController;pending:string|null}>({key:null,controller:new AbortController(),pending:null});
 const [state,setState]=useState<{key:string|null;rows:WishlistRow[]|null;error:boolean;busy:string|null;writable?:boolean}>({key:null,rows:null,error:false,busy:null});
 const current=state.key===key?state:{key,rows:null,error:false,busy:null};
 const retry=useCallback(async ()=>{
  const s=scope.current;if(!owner||s.key!==key||s.controller.signal.aborted||s.pending)return;
  s.pending="load";setState({key,rows:null,error:false,busy:null});
  try{
   const result=primary?await list(owner,s.controller.signal):{rows:await legacyList() as WishlistRow[],writable:true};
   const rows=result.rows;
   if(scope.current===s&&!s.controller.signal.aborted)setState({key,rows:rows??[],error:false,busy:null,writable:result.writable});
  }catch{if(scope.current===s&&!s.controller.signal.aborted)setState({key,rows:null,error:true,busy:null});}
  finally{s.pending=null;}
 },[owner,key,primary,legacyList]);
 useEffect(()=>{
  const s={key,controller:new AbortController(),pending:null};scope.current=s;
  setState({key,rows:null,error:!!isAuthenticated&&!owner,busy:null});if(owner)void retry();
  return ()=>s.controller.abort();
 },[key,owner,isAuthenticated,retry]);
 const change=async(id:string,desired:boolean)=>{
  const s=scope.current;
  if(!owner||s.key!==key||s.controller.signal.aborted||s.pending||!current.rows||primary&&current.writable!==true)throw Error("Wishlist unavailable");
  s.pending=id;setState(v=>v.key===key?{...v,busy:id}:v);
  try{
   let saved:boolean;
   if(primary){
    if(!chatId(id))throw Error("Invalid item");
    const r=await request(owner,"/state",s.controller.signal,{productId:id,saved:desired});
    if(r.productId!==id||r.saved!==desired)throw Error("Unexpected saved state");
    saved=desired;
   }else{saved=(await legacyToggle({productId:id})).added;}
   if(scope.current!==s||s.controller.signal.aborted)throw Error("Account changed");
   // The mutation returns only the boolean, never fabricate catalog metadata.
   // Reload; a failed refresh is shown as an unavailable list, not a guessed state.
   const result=primary?await list(owner,s.controller.signal):{rows:await legacyList() as WishlistRow[],writable:true};
   const rows=result.rows;
   if(scope.current!==s||s.controller.signal.aborted)throw Error("Account changed");
   setState({key,rows:rows??[],error:false,busy:null,writable:result.writable});return saved;
  }catch(e){if(scope.current===s&&!s.controller.signal.aborted)setState({key,rows:null,error:true,busy:null});throw e;}
  finally{s.pending=null;}
 };
 return {primary,writable:!primary||current.writable===true,rows:current.rows,error:current.error,busyId:current.busy,loading:!!owner&&!current.rows&&!current.error,retry,change,ids:new Set((current.rows??[]).map(r=>r.productId))};
}
