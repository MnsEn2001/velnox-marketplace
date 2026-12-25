const id=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const obj=v=>!!v&&typeof v==="object"&&!Array.isArray(v);
export function safeReorderBody(v){
 if(!obj(v)||Object.keys(v).length!==2||typeof v.orderId!=="string"||!id.test(v.orderId)||typeof v.requestId!=="string"||!id.test(v.requestId))return null;
 return {orderId:v.orderId,requestId:v.requestId};
}
export function safeReorderResult(v,owner,body){
 if(!obj(v)||!id.test(owner??"")||v.owner!==owner||v.orderId!==body?.orderId||v.requestId!==body?.requestId||v.cartOnly!==true||typeof v.alreadyApplied!=="boolean"||
 !Number.isSafeInteger(v.addedLines)||v.addedLines<1||v.addedLines>100||!Number.isSafeInteger(v.addedUnits)||v.addedUnits<v.addedLines||v.addedUnits>v.addedLines*99)return null;
 return {owner,orderId:v.orderId,requestId:v.requestId,cartOnly:true,alreadyApplied:v.alreadyApplied,addedLines:v.addedLines,addedUnits:v.addedUnits};
}
