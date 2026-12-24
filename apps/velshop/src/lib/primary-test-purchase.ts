const base="/api/auth/provisional/commerce/test-purchase/";
export const testBatchId=(v:unknown):v is string=>typeof v==="string"&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(v);
function isolated(d:any){return d?.testOnly===true&&d.shippingEnvironment==="simulation"&&d.paymentEnvironment==="stripe_sandbox"&&d.currency==="THB"&&d.fulfillable===false;}
export function testPurchaseAvailable(v:any){return v?.success===true&&v.data?.enabled===true&&isolated(v.data);}
export type TestPurchaseBatch={id:string;amountSatang:number;expiresAt:string;status:"reserved"|"open"|"processing"|"paid"|"expired"|"failed";checkoutUrl:string|null};
export function testPurchaseBatch(v:any,expectedId?:string,expectedAmount?:number):TestPurchaseBatch|null{
 const d=v?.data;
 if(v?.success!==true||!isolated(d)||!testBatchId(d.id)||(expectedId!==undefined&&d.id!==expectedId)||
  !Number.isSafeInteger(d.amountSatang)||d.amountSatang<100||d.amountSatang>99999900||d.amountSatang%100!==0||
  (expectedAmount!==undefined&&d.amountSatang!==expectedAmount)||typeof d.expiresAt!=="string"||!Number.isFinite(Date.parse(d.expiresAt))||
  !["reserved","open","processing","paid","expired","failed"].includes(d.status))return null;
 let checkoutUrl:string|null=null;
 if(d.checkoutUrl!=null){try{if(typeof d.checkoutUrl!=="string")return null;const u=new URL(d.checkoutUrl);if(d.status!=="open"||u.origin!=="https://checkout.stripe.com"||u.username||u.password)return null;checkoutUrl=u.href;}catch{return null;}}
 return {id:d.id,amountSatang:d.amountSatang,expiresAt:d.expiresAt,status:d.status,checkoutUrl};
}
export async function testPurchaseRequest(operation:"status"|"issue"|"start"|"receipt",owner:string,body?:unknown,signal?:AbortSignal){
 if(!testBatchId(owner))throw Error("Invalid account");
 const r=await fetch(base+operation,{method:operation==="status"?"GET":"POST",credentials:"same-origin",cache:"no-store",redirect:"error",signal,
  headers:{"X-Velnox-Test-Purchase-Owner":owner,...(body===undefined?{}:{"Content-Type":"application/json"})},...(body===undefined?{}:{body:JSON.stringify(body)})});
 const v=await r.json();
 if(!r.ok||v?.success!==true)throw Error("Test purchase unavailable");
 return v;
}
// Only an opaque fingerprint and random request ID are retained, per account.
// Storage failure fails closed before issuing a payment, since an ambiguous response
// must be safely retryable across reloads.
async function testRequestKey(owner:string,identity:unknown):Promise<string>{
 if(!testBatchId(owner))throw Error("Account unavailable");
 const digest=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(JSON.stringify(identity)));
 return "velnox.testPurchase."+owner+"."+Array.from(new Uint8Array(digest),v=>v.toString(16).padStart(2,"0")).join("");
}
export async function stableTestRequest(owner:string,identity:unknown):Promise<string>{
 const key=await testRequestKey(owner,identity);
 const previous=sessionStorage.getItem(key);
 if(testBatchId(previous))return previous;
 const requestId=crypto.randomUUID();sessionStorage.setItem(key,requestId);
 if(sessionStorage.getItem(key)!==requestId)throw Error("Retry storage unavailable");
 return requestId;
}
export function terminalTestPurchase(batch:TestPurchaseBatch){return ["paid","expired","failed"].includes(batch.status);}
export async function repeatTestRequest(owner:string,identity:unknown,prior:TestPurchaseBatch,expectedRequestId:string,signal?:AbortSignal){
 const key=await testRequestKey(owner,identity);
 const verified=testPurchaseBatch(await testPurchaseRequest("receipt",owner,{batchId:prior.id},signal),prior.id,prior.amountSatang);
 if(!verified||!terminalTestPurchase(verified)||signal?.aborted||sessionStorage.getItem(key)!==expectedRequestId)throw Error("Prior test still unresolved");
 // The server checks this owned terminal batch and exact quote before issuing a successor.
 sessionStorage.setItem(key,prior.id);
 if(sessionStorage.getItem(key)!==prior.id)throw Error("Retry storage unavailable");
}
export function confirmedTestAmount(total:unknown):number|null{
 if(typeof total!=="string"||!/^\d{1,6}\.00$/.test(total))return null;
 const amount=Number(total)*100;
 return Number.isSafeInteger(amount)&&amount>=100&&amount<=99999900?amount:null;
}
