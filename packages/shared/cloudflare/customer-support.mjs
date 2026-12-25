const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const categories=new Set(["account","shopping","payment","delivery","other"]),states=new Set(["open","acknowledged","withdrawn","closed"]);
const plain=(v,min,max)=>typeof v==="string"&&v.trim()===v&&Array.from(v).length>=min&&Array.from(v).length<=max&&!/[\u0000-\u001f\u007f-\u009f]/u.test(v);
const object=v=>!!v&&typeof v==="object"&&!Array.isArray(v);
const date=v=>typeof v==="string"&&v.length<=40&&/^\d{4}-\d{2}-\d{2}T/.test(v)&&Number.isFinite(Date.parse(v));
const keys=(v,k)=>object(v)&&Object.keys(v).length===k.length&&k.every(x=>Object.hasOwn(v,x));
export function safeCustomerSupportBody(v){
 if(keys(v,["action","clientId","category","description"])&&v.action==="submit"&&uuid.test(v.clientId??"")&&categories.has(v.category)&&plain(v.description,10,500))return {action:v.action,clientId:v.clientId,category:v.category,description:v.description};
 if(keys(v,["action","ticketId"])&&v.action==="withdraw"&&uuid.test(v.ticketId??""))return {action:v.action,ticketId:v.ticketId};
 return null;
}
export function safeCenterSupportBody(v){
 if(keys(v,["action","ticketId"])&&v.action==="detail"&&uuid.test(v.ticketId??""))return {action:v.action,ticketId:v.ticketId};
 if(keys(v,["action","ticketId","response"])&&["acknowledge","close"].includes(v.action)&&uuid.test(v.ticketId??"")&&plain(v.response,1,500))return {action:v.action,ticketId:v.ticketId,response:v.response};
 return null;
}
function ticket(v,detail){
 if(!object(v)||!uuid.test(v.id??"")||!categories.has(v.category)||!states.has(v.state)||!date(v.createdAt)||!date(v.updatedAt)||Date.parse(v.updatedAt)<Date.parse(v.createdAt))return null;
 const base={id:v.id,category:v.category,state:v.state,createdAt:v.createdAt,updatedAt:v.updatedAt};
 if(!detail)return base;
 if(!plain(v.description,10,500)||!(v.response===null||plain(v.response,1,500)))return null;
 if(v.state==="open"&&v.response!==null||["acknowledged","closed"].includes(v.state)&&v.response===null)return null;
 return {...base,description:v.description,response:v.response};
}
function items(v,max,detail){
 if(!Array.isArray(v)||v.length>max)return null;
 const result=v.map(x=>ticket(x,detail));return result.some(x=>!x)||new Set(result.map(x=>x.id)).size!==result.length?null:result;
}
export function safeCustomerSupport(v,owner){
 if(!object(v)||!uuid.test(owner??"")||v.owner!==owner)return null;
 const rows=items(v.items,30,true);return rows?{owner,items:rows}:null;
}
export function safeCenterSupport(v,actor,id=null){
 if(!object(v)||!uuid.test(actor??"")||v.actorId!==actor||v.scope!=="primary_marketplace")return null;
 if(id===null){const rows=items(v.items,100,false);return rows?{actorId:actor,scope:v.scope,items:rows}:null;}
 const row=ticket(v.ticket,true);return row?.id===id?{actorId:actor,scope:v.scope,ticket:row}:null;
}
