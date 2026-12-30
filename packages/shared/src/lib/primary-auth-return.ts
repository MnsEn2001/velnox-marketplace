// Same-tab destination continuity for primary buyer sign-in. No URL supplied by
// a provider is ever used; only known buyer UI routes and non-sensitive filters.
const origin="https://velshop.pages.dev";
const key="velnox_primary_google_return_v1";
const routes=/^\/(?:|products(?:\/[A-Za-z0-9_-]{1,128})?|categories|shops\/[A-Za-z0-9_-]{1,128}|cart|checkout(?:\/return)?|orders(?:\/[A-Za-z0-9_-]{1,128}(?:\/tracking)?)?|wishlist|addresses|profile(?:\/account)?|chat|notifications|settings|help|terms|privacy|cookies)$/;
const receiptId=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const queryKeys=new Set(["q","category","shop","min","max","inStock","sale","sort","page"]);
export function safePrimaryBuyerReturn(raw:string|null|undefined):string|null{
 if(!raw||raw.length>2000||!raw.startsWith("/")||raw.startsWith("//")||/[\\\u0000-\u001f\u007f]/.test(raw))return null;
 try{
  const u=new URL(raw,origin);
  // Reject path normalizations, encoded delimiters and foreign hosts. Strip fragments.
  if(u.origin!==origin||!routes.test(u.pathname)||raw.split(/[?#]/,1)[0]!==u.pathname)return null;
  // Checkout selection lives in the preceding page's navigation state. A
  // fresh login must never reinterpret a lost selection as "all cart lines".
  if(u.pathname==="/checkout")return "/cart";
  if(u.pathname==="/checkout/return"){
   const primary=u.searchParams.getAll("batchId"),test=u.searchParams.getAll("testBatchId");
   if(primary.length===1&&test.length===0&&receiptId.test(primary[0]!))return "/checkout/return?batchId="+primary[0]!.toLowerCase();
   if(test.length===1&&primary.length===0&&receiptId.test(test[0]!))return "/checkout/return?testBatchId="+test[0]!.toLowerCase();
   return "/orders";
  }
  const q=new URLSearchParams();
  if(u.pathname==="/products"||u.pathname==="/categories"){
   for(const [k,v] of u.searchParams)if(queryKeys.has(k)&&v.length<=250&&!q.has(k))q.set(k,v);
  }
  return u.pathname+(q.size?"?"+q.toString():"");
 }catch{return null}
}
export function savePrimaryBuyerSocialReturn(raw:string|null){
 if(typeof window==="undefined"||window.location.origin!==origin)return;
 try{const target=safePrimaryBuyerReturn(raw);if(target)sessionStorage.setItem(key,JSON.stringify({target,at:Date.now()}));else sessionStorage.removeItem(key)}catch{}
}
export function takePrimaryBuyerSocialReturn():string|null{
 if(typeof window==="undefined"||window.location.origin!==origin)return null;
 try{
  const raw=sessionStorage.getItem(key);sessionStorage.removeItem(key);const x=raw?JSON.parse(raw):null;
  return x&&typeof x.at==="number"&&Date.now()-x.at>=0&&Date.now()-x.at<=600000?safePrimaryBuyerReturn(x.target):null;
 }catch{return null}
}
