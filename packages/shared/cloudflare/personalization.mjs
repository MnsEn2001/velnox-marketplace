const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const obj=v=>!!v&&typeof v==="object"&&!Array.isArray(v);
const name=v=>typeof v==="string"&&v.length>=1&&v.length<=400&&!/[\u0000-\u001f\u007f-\u009f]/u.test(v);
const date=v=>typeof v==="string"&&v.length<=40&&/^\d{4}-\d{2}-\d{2}T/.test(v)&&Number.isFinite(Date.parse(v));
export function safePersonalizationAction(v){
 if(!obj(v)||typeof v.action!=="string")return null;
 if(["enable","disable","clear"].includes(v.action)&&Object.keys(v).length===1)return {action:v.action};
 if(v.action==="view"&&Object.keys(v).length===2&&typeof v.productId==="string"&&uuid.test(v.productId))return {action:"view",productId:v.productId};
 return null;
}
function rows(v,recent){
 if(!Array.isArray(v)||v.length>12)return null;
 const items=v.map(x=>obj(x)&&typeof x.productId==="string"&&uuid.test(x.productId)&&name(x.name)&&name(x.shopName)&&(!recent||date(x.viewedAt))?
 {productId:x.productId,name:x.name,shopName:x.shopName,...(recent?{viewedAt:x.viewedAt}:{})}:null);
 if(items.some(x=>!x)||new Set(items.map(x=>x.productId)).size!==items.length)return null;
 return items;
}
export function safePersonalization(v,owner){
 if(!obj(v)||!uuid.test(owner??"")||v.owner!==owner||typeof v.enabled!=="boolean"||v.windowDays!==30)return null;
 const recent=rows(v.recent,true),recommendations=rows(v.recommendations,false);
 if(!recent||!recommendations||(!v.enabled&&(recent.length||recommendations.length))||recommendations.some(x=>recent.some(y=>x.productId===y.productId)))return null;
 return {owner,enabled:v.enabled,windowDays:30,recent,recommendations};
}
