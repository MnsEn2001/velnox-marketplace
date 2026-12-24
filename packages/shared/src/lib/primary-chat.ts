import {provisionalUser} from "./provisional-auth";
import {decodeSellerSession} from "./provisional-seller";
export type Side="buyer"|"seller";
export const chatId=(x:unknown):x is string=>typeof x==="string"&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(x);
const object=(x:unknown):Record<string,unknown>|null=>x!==null&&typeof x==="object"&&!Array.isArray(x)?x as Record<string,unknown>:null;
const label=(x:unknown):x is string=>typeof x==="string"&&x.trim().length>0&&x.length<=4000;
const date=(x:unknown):number|null=>typeof x==="string"&&x.length<=45&&Number.isFinite(Date.parse(x))?Date.parse(x):null;
export type ChatThread={id:string;shopId:string;shopName:string;counterpartyName:string;lastMessageAt:number};
export type ChatText={id:string;threadId:string;clientId:string|null;senderRole:Side;own:boolean;body:string;createdAt:number};
export type Page<T>={items:T[];nextCursor:string|null};
export class ChatAccessError extends Error{}
export class ChatApiError extends Error{status:number;constructor(status:number){super("Chat unavailable");this.status=status;}}
const payload=(x:unknown)=>{const o=object(x);return o?.success===true?object(o.data):null;};
export function decodeThread(x:unknown):ChatThread|null{
 const r=object(x),ms=date(r?.lastMessageAt);
 return r&&chatId(r.id)&&chatId(r.shopId)&&label(r.shopName)&&label(r.counterpartyName)&&ms!==null?{id:r.id,shopId:r.shopId,shopName:r.shopName,counterpartyName:r.counterpartyName,lastMessageAt:ms}:null;
}
export function decodeMessage(x:unknown,thread:string,side:Side):ChatText|null{
 const r=object(x),ms=date(r?.createdAt);
 if(!r||!chatId(r.id)||r.threadId!==thread||!label(r.body)||ms===null||typeof r.own!=="boolean"||!(r.senderRole==="buyer"||r.senderRole==="seller")||r.own!==(r.senderRole===side)||(r.own?!chatId(r.clientId):r.clientId!==null))return null;
 if(new TextEncoder().encode(r.body).byteLength>16000)return null;
 return {id:r.id,threadId:thread,clientId:r.clientId as string|null,senderRole:r.senderRole,own:r.own,body:r.body,createdAt:ms};
}
function decodePage<T extends{id:string}>(r:Record<string,unknown>|null,max:number,parse:(x:unknown)=>T|null):Page<T>|null{
 if(!r||!Array.isArray(r.items)||r.items.length>max||(r.nextCursor!==null&&!chatId(r.nextCursor)))return null;
 const items:T[]=[];
 for(const row of r.items){const value=parse(row);if(!value||items.some(v=>v.id===value.id))return null;items.push(value);}
 if(r.nextCursor!==null&&(items.length!==max||items[items.length-1]?.id!==r.nextCursor))return null;
 return {items,nextCursor:r.nextCursor as string|null};
}
export const threads=(x:unknown)=>decodePage(payload(x),30,decodeThread);
export function messages(x:unknown,id:string,side:Side){
 const data=payload(x),thread=decodeThread(data?.thread),page=decodePage(data,50,m=>decodeMessage(m,id,side));
 return thread?.id===id&&page?{...page,thread}:null;
}
export function started(x:unknown,shop:string){const t=decodeThread(payload(x)?.thread);return t?.shopId===shop?t:null;}
export function sent(x:unknown,id:string,side:Side,client:string,body:string){const m=decodeMessage(payload(x)?.message,id,side);return m?.own&&m.clientId===client&&m.body===body?m:null;}
export function mergeById<T extends{id:string}>(fresh:T[],old:T[]):T[]{const seen=new Set(fresh.map(x=>x.id));return [...fresh,...old.filter(x=>!seen.has(x.id))];}
const base=(side:Side)=>side==="seller"?"/api/auth/provisional-seller":"/api/auth/provisional";
const origin=(side:Side)=>side==="seller"?"https://velseller.pages.dev":"https://velshop.pages.dev";
async function request(side:Side,path:string,signal:AbortSignal,body?:object,expected?:string):Promise<unknown>{
 if(window.location.origin!==origin(side))throw new ChatAccessError("Wrong site");
 const r=await fetch(base(side)+path,{method:body?"POST":"GET",credentials:"same-origin",cache:"no-store",redirect:"error",signal:AbortSignal.any([signal,AbortSignal.timeout(15000)]),headers:{...(body?{"Content-Type":"application/json"}:{}),...(expected?{"X-Velnox-Chat-Owner":expected}:{})},body:body?JSON.stringify(body):undefined});
 if(r.status===401||r.status===403)throw new ChatAccessError("Session unavailable");
 if(!r.ok)throw new ChatApiError(r.status);
 return r.json();
}
export async function chatIdentity(side:Side,signal:AbortSignal):Promise<string>{
 const r=await request(side,"/me",signal);
 const user=side==="buyer"?provisionalUser(r):null,seller=side==="seller"?decodeSellerSession(r):null;
 const id=side==="buyer"?user?.accountType==="marketplace"?user.accountId:null:seller?.accountType==="marketplace"&&seller.shop.status==="active"&&seller.shop.verificationStatus==="verified"?seller.shop.id:null;
 if(!chatId(id))throw new ChatAccessError("Not an eligible marketplace session");
 return id;
}
export async function chatRequest(side:Side,identity:string,path:string,signal:AbortSignal,body?:object):Promise<unknown>{
 if(await chatIdentity(side,signal)!==identity)throw new ChatAccessError("Account changed");
 if(!chatId(identity))throw new ChatAccessError("Invalid owner");
 const data=await request(side,(side==="buyer"?"/commerce":"")+"/chat/"+path,signal,body,identity);
 if(await chatIdentity(side,signal)!==identity)throw new ChatAccessError("Account changed");
 return data;
}
export async function startPrimaryChat(identity:string,shop:string,signal:AbortSignal){
 if(!chatId(identity)||!chatId(shop))throw new ChatAccessError("Invalid store");
 const t=started(await chatRequest("buyer",identity,"threads/start",signal,{shopId:shop}),shop);
 if(!t)throw Error("Invalid chat response");return t;
}
