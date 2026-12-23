export const sandboxPrefix="/api/auth/provisional/sandbox";
export const canonicalBuyer=()=>typeof window!=="undefined" && window.location.origin==="https://velshop.pages.dev";
export const uuid=(x:unknown):x is string=>typeof x==="string"&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(x);
export const validPostal=(x:string)=>/^[0-9]{5}$/.test(x);
export const satang=(x:unknown):x is number=>typeof x==="number"&&Number.isSafeInteger(x)&&x>=0;
export function money(x:number){return (x/100).toLocaleString("th-TH",{minimumFractionDigits:2,maximumFractionDigits:2})+" บาท";}
function object(x:unknown):Record<string,unknown>|null{return x!==null&&typeof x==="object"&&!Array.isArray(x)?x as Record<string,unknown>:null;}
export function envelope(x:unknown){const result=object(x);return result?.success===true?object(result.data):null;}
export function sandboxReady(x:unknown){const d=envelope(x);return d?.enabled===true&&d.testOnly===true&&d.currency==="THB"&&d.scope==="one-product";}
export type Offer={id:string;carrier:string;service:string;feeSatang:number};
export type Quote={quoteId:string;amountSatang:number;shippingSatang:number;carrier:string;service:string};
export type Order={status:"reserved"|"open"|"processing"|"paid"|"expired"|"failed";amountSatang:number;shippingSatang:number;carrier:string;service:string};
const label=(x:unknown):x is string=>typeof x==="string"&&!!x.trim()&&x.length<=200;
export function readOffers(x:unknown):Offer[]|null{
 const d=envelope(x);if(d?.testOnly!==true||!Array.isArray(d.offers)||d.offers.length>100)return null;
 const offers:Offer[]=[];
 for(const x of d.offers){const o=object(x);if(!o||!uuid(o.id)||!label(o.carrier)||!label(o.service)||!satang(o.feeSatang)||offers.some(v=>v.id===o.id))return null;offers.push({id:o.id,carrier:o.carrier,service:o.service,feeSatang:o.feeSatang});}return offers;
}
function totals(d:Record<string,unknown>){return d.testOnly===true&&d.currency==="THB"&&satang(d.amountSatang)&&satang(d.shippingSatang)&&d.amountSatang>=d.shippingSatang&&label(d.carrier)&&label(d.service)?{amountSatang:d.amountSatang,shippingSatang:d.shippingSatang,carrier:d.carrier,service:d.service}:null;}
export function readQuote(x:unknown):Quote|null{const d=envelope(x);if(!d||!uuid(d.quoteId))return null;const t=totals(d);return t?{quoteId:d.quoteId,...t}:null;}
export function readOrder(x:unknown):Order|null{const d=envelope(x);if(!d)return null;const t=totals(d);const status=d.status;if(!t||typeof status!=="string"||!["reserved","open","processing","paid","expired","failed"].includes(status))return null;return {status:status as Order["status"],...t};}
export function readStart(x:unknown):{orderId:string;checkoutUrl:string}|null{
 const d=envelope(x);if(d?.testOnly!==true||!uuid(d.orderId)||typeof d.checkoutUrl!=="string")return null;
 try{const u=new URL(d.checkoutUrl);if(u.origin!=="https://checkout.stripe.com"||u.username||u.password||!/^\/c\/pay\/cs_test_[A-Za-z0-9_]+$/.test(u.pathname))return null;return {orderId:d.orderId,checkoutUrl:u.toString()};}catch{return null;}
}
export async function sandboxFetch(action:string,body?:Record<string,unknown>,signal?:AbortSignal){
 if(!canonicalBuyer())throw Error("unavailable");
 const r=await fetch(sandboxPrefix+"/"+action,{method:body?"POST":"GET",credentials:"same-origin",headers:body?{"Content-Type":"application/json"}:undefined,body:body?JSON.stringify({sandbox:true,...body}):undefined,cache:"no-store",redirect:"error",signal});
 const data=await r.json().catch(()=>null);return {status:r.status,data,ok:r.ok};
}
