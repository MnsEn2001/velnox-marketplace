import {primaryDeliveryPreview,type PrimaryDeliveryPreview} from "./primary-delivery-preview";
const base="/api/auth/provisional/commerce/checkout/";
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
export type PrimaryQuote={quoteId:string;expiresAt:string;preview:PrimaryDeliveryPreview};
export type PrimaryOrder={id:string;amountSatang:number;status:string;checkoutUrl:string|null};
export class PrimaryCheckoutError extends Error {readonly code:string;constructor(code:string){super("Checkout unavailable");this.code=code;}}
export async function checkoutRequest(operation:"status"|"quote"|"start"|"order",body?:unknown,signal?:AbortSignal){
 const res=await fetch(base+operation,{method:body===undefined?"GET":"POST",credentials:"same-origin",cache:"no-store",redirect:"error",signal,
  ...(body===undefined?{}:{headers:{"Content-Type":"application/json"},body:JSON.stringify(body)})});
 const value=await res.json();
 if(!res.ok||value?.success!==true)throw new PrimaryCheckoutError(typeof value?.error?.code==="string"?value.error.code:"CHECKOUT_NOT_READY");
 return value;
}
export function checkoutAvailable(v:any){const d=v?.data;return v?.success===true&&d?.enabled===true&&d?.testOnly===true&&d?.paymentEnvironment==="stripe_sandbox"&&d?.currency==="THB"&&d?.realRatesAvailable===true;}
export function checkoutQuote(v:any):PrimaryQuote|null{
 const d=v?.data;
 if(v?.success!==true||d?.testOnly!==false||d?.paymentTestOnly!==true||d?.paymentEnvironment!=="stripe_sandbox"||d?.checkoutReady!==true||d?.previewOnly!==false||!uuid.test(d?.quoteId??"")||typeof d.expiresAt!=="string"||!Number.isFinite(Date.parse(d.expiresAt))||Date.parse(d.expiresAt)<=Date.now()||Date.parse(d.expiresAt)>Date.now()+310000)return null;
 const preview=primaryDeliveryPreview({success:true,data:{...d,previewOnly:true,checkoutReady:false,quoteId:null}});
 if(!preview||preview.total===null||preview.shops.some(s=>s.selectedOfferId===null))return null;
 return {quoteId:d.quoteId,expiresAt:d.expiresAt,preview};
}
export function checkoutOrder(v:any):PrimaryOrder|null{
 const d=v?.data;
 if(v?.success!==true||d?.testOnly!==true||d?.paymentEnvironment!=="stripe_sandbox"||d?.currency!=="THB"||!uuid.test(d?.id??"")||!Number.isSafeInteger(d?.amountSatang)||d.amountSatang<=0||d.amountSatang%100!==0||!["reserved","open","processing","paid","expired","failed"].includes(d?.status))return null;
 let url:string|null=null;
 if(d.checkoutUrl!=null){try{const u=new URL(d.checkoutUrl);if(d.status!=="open"||u.origin!=="https://checkout.stripe.com"||u.username||u.password)return null;url=u.href;}catch{return null;}}
 return {id:d.id,amountSatang:d.amountSatang,status:d.status,checkoutUrl:url};
}
