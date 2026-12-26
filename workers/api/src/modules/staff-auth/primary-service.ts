/** Real operator authentication; no use of QA credentials, marker or tables. */
import type { IDatabaseClient } from "../../core/database/db-client.js";
import { identityError, identityUnavailable } from "../../core/security/identity-policy.js";
import { generateSecureToken, hashToken } from "../../core/security/password.js";
import { CENTER_ORIGIN, createStaffCookie, clearStaffCookie, type StaffPrincipal } from "./service.js";
import { decryptPrimaryStaffTotpSeed, encryptStaffTotpSeed, matchStaffTotpCounter, validStaffKey } from "./totp.js";

const TOKEN=/^[0-9a-f]{64}$/;
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ROLE=new Set(["admin","owner","center_admin","center_superadmin"]);
const forbidden=()=>identityError(401,"UNAUTHORIZED","Invalid staff credentials.");
export interface PrimaryStaffConfig {
  enabled?:string; marker?:string; encryptionKey?:string; rateLimitKey?:string;
  passwordPepper?:string; ownerEnrollmentEnabled?:string; allowedEmails?:readonly string[]; qaSecrets?:readonly (string|undefined)[];
}
export function realCenterEmail(email:unknown):email is string{
 return typeof email==="string"&&email.length<=254&&email===email.trim().toLowerCase()
   &&/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
   &&! /\.(invalid|test|example|localhost)$/.test(email)
   &&! /@(.*\.)?example\.(com|net|org)$/.test(email);
}
export function readPrimaryAllowlist(raw:string|undefined):string[]|null{
 if(!raw||raw.length>2048)return null;
 const list=raw.split(",").map(x=>x.trim());
 return list.length>0&&list.length<=8&&new Set(list).size===list.length&&list.every(realCenterEmail)?list:null;
}
async function hmac(secret:string,input:string){
 const bytes=new TextEncoder();
 const key=await crypto.subtle.importKey("raw",bytes.encode(secret),{name:"HMAC",hash:"SHA-256"},false,["sign"]);
 return Array.from(new Uint8Array(await crypto.subtle.sign("HMAC",key,bytes.encode(input))),b=>b.toString(16).padStart(2,"0")).join("");
}
/** Exported for secret-safe offline provisioning; this is input to bcrypt, not a password hash. */
export async function primaryStaffPasswordPrehash(password:string,pepper:string):Promise<string>{
 if(!validStaffKey(pepper)||password.length<8||password.length>128)throw Error("Invalid primary staff credential.");
 return hmac(pepper,"velcenter-primary-password:v1:"+password);
}
function validLogin(value:unknown):value is {email:string;password:string;totp:string}{
 if(!value||typeof value!=="object"||Array.isArray(value))return false;
 const x=value as Record<string,unknown>;
 return Object.keys(x).length===3&&typeof x.email==="string"&&x.email.length<=254&&/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(x.email.trim())
   &&typeof x.password==="string"&&x.password.length>=8&&x.password.length<=128&&typeof x.totp==="string"&&/^\d{6}$/.test(x.totp);
}
function parsePrincipal(row:unknown):StaffPrincipal{
 if(!row||typeof row!=="object"||Array.isArray(row))throw forbidden();
 const r=row as Record<string,unknown>;
 if(typeof r.id!=="string"||!UUID.test(r.id)||!realCenterEmail(r.email)||typeof r.name!=="string"||r.name.length>255
   ||typeof r.role!=="string"||!ROLE.has(r.role))throw forbidden();
 return {sub:r.id,email:r.email,name:r.name,role:r.role,audience:"velcenter",method:"password+totp"};
}
export class PrimaryStaffAuthService {
 constructor(private readonly db:IDatabaseClient,private readonly config:PrimaryStaffConfig){}
 private assertEnabled(origin:string){
  const x=this.config,keys=[x.marker,x.encryptionKey,x.rateLimitKey,x.passwordPepper];
  if(origin!==CENTER_ORIGIN||x.enabled!=="1"||keys.some(k=>!validStaffKey(k))||new Set(keys).size!==keys.length
    ||keys.some(k=>x.qaSecrets?.includes(k))||!x.allowedEmails?.length||!x.allowedEmails.every(realCenterEmail))throw identityUnavailable();
 }
 private async assertRuntime(){
  // Runtime must be the dedicated primary role and have no raw data access.
  // Reject an accidentally supplied owner or QA connection even if RPCs exist.
  const row=(await this.db.query<{ok:boolean}>(`SELECT current_user='velnox_center_primary_runtime'
    AND NOT EXISTS (SELECT 1 FROM unnest(ARRAY[
      'public.users','public.products','public.orders','public.sellers','public.shops',
      'public.platform_delivery_offers','public.product_moderation_events',
      'public.center_staff_credentials','public.center_staff_sessions',
      'public.center_primary_environment','public.center_primary_operator_grants',
      'public.center_primary_staff_credentials','public.center_primary_staff_sessions',
      'public.center_primary_staff_challenges','public.center_primary_staff_login_windows',
      'public.center_primary_product_reviewer_grants','public.center_primary_owner_invites'
    ]) AS protected(relation)
    WHERE has_any_column_privilege(current_user,relation,'SELECT,INSERT,UPDATE,REFERENCES')
       OR has_table_privilege(current_user,relation,'DELETE,TRUNCATE,TRIGGER'))
    AS ok`)).rows[0];
  if(row?.ok!==true)throw identityUnavailable();
 }
 private allowed(email:string){return this.config.allowedEmails?.includes(email)===true;}
 async ready(origin:string):Promise<boolean>{
  try{
   this.assertEnabled(origin);
   await this.assertRuntime();
   const row=(await this.db.query<{ok:boolean}>("SELECT public.center_primary_staff_ready($1,$2) AS ok",[this.config.marker,this.config.allowedEmails])).rows[0];
   return row?.ok===true;
  }catch{return false;}
 }
 private check(p:StaffPrincipal){if(!this.allowed(p.email))throw forbidden();return p;}
 /** One-time private owner appointment. No role/email is accepted from callers. */
 async ownerEnrollment(input:unknown,origin:string,ip:string,finish:boolean){
  this.assertEnabled(origin);
  if(this.config.ownerEnrollmentEnabled!=="1")throw identityUnavailable();
  if(!ip||ip.length>64||!/^[a-f0-9.:]+$/i.test(ip))throw forbidden();
  await this.assertRuntime();
  const restricted=(await this.db.query<{ok:boolean}>(`SELECT EXISTS(SELECT 1 FROM pg_catalog.pg_roles WHERE rolname=current_user AND NOT (rolsuper OR rolcreaterole OR rolcreatedb OR rolbypassrls OR rolreplication OR rolinherit))
   AND NOT EXISTS(SELECT 1 FROM pg_catalog.pg_auth_members m JOIN pg_catalog.pg_roles r ON r.oid=m.member WHERE r.rolname=current_user)
   AND NOT has_schema_privilege(current_user,'public','CREATE') AS ok`)).rows[0];
  if(restricted?.ok!==true)throw identityUnavailable();
  if(!input||typeof input!=="object"||Array.isArray(input))throw forbidden();
  const x=input as Record<string,unknown>,token=x.inviteToken;
  const hasAlgorithm=Object.hasOwn(x,"algorithm");
  if(Object.keys(x).length!==(finish?(hasAlgorithm?5:4):1)||typeof token!=="string"||!TOKEN.test(token)||hasAlgorithm&&(!finish||x.algorithm!=="SHA-1"&&x.algorithm!=="SHA-256"))throw forbidden();
  const algorithm=x.algorithm==="SHA-1"?"SHA-1":"SHA-256";
  if(finish&&(typeof x.password!=="string"||x.password.length<8||x.password.length>128||typeof x.seedHex!=="string"||!TOKEN.test(x.seedHex)||/^0+$/.test(x.seedHex)||typeof x.totp!=="string"||!/^\d{6}$/.test(x.totp)))throw forbidden();
  const digest=await hashToken(token),c=this.config;
  const info=(await this.db.query<{result:unknown}>("SELECT public.center_primary_owner_invite_info($1,$2,$3) AS result",[c.marker,digest,await hmac(c.rateLimitKey!,"primary-owner-invite-ip:"+ip)])).rows[0]?.result as Record<string,unknown>|undefined;
  if(!info||typeof info.ownerId!=="string"||!UUID.test(info.ownerId)||!realCenterEmail(info.email)||!this.allowed(info.email)||typeof info.name!=="string"||info.name.length>120)throw forbidden();
  if(!finish)return {email:info.email,name:info.name};
  const seed=new Uint8Array((x.seedHex as string).match(/../g)!.map(n=>parseInt(n,16)));
  try{
   const counter=await matchStaffTotpCounter(seed,x.totp as string,Date.now(),-1,algorithm);
   if(counter===null)throw forbidden();
   const prehash=await primaryStaffPasswordPrehash(x.password as string,c.passwordPepper!);
   const box=await encryptStaffTotpSeed(seed,info.ownerId,c.encryptionKey!,algorithm);
   const result=(await this.db.query<{ok:boolean}>("SELECT public.center_primary_owner_invite_finish($1,$2,$3,$4,$5,$6) AS ok",[c.marker,digest,info.ownerId,prehash,box,counter])).rows[0];
   if(result?.ok!==true)throw forbidden();
   return {enrolled:true};
  }finally{seed.fill(0);}
 }
 async login(input:unknown,origin:string,ip:string){
  this.assertEnabled(origin);
  await this.assertRuntime();
  if(!validLogin(input)||!ip||ip.length>64||!/^[a-f0-9.:]+$/i.test(ip))throw forbidden();
  const email=input.email.trim().toLowerCase(),c=this.config,allowed=this.allowed(email);
  const [prehash,iphash,accountHash]=await Promise.all([
    primaryStaffPasswordPrehash(input.password,c.passwordPepper!),
    hmac(c.rateLimitKey!,"primary-staff-ip:"+ip),hmac(c.rateLimitKey!,"primary-staff-account:"+(allowed?email:"not-allowlisted:"+ip)),
  ]);
  const result=(await this.db.query<{result:unknown}>("SELECT public.center_primary_staff_begin($1,$2,$3,$4,$5) AS result",
    [c.marker,allowed?email:"",prehash,iphash,accountHash])).rows[0]?.result as Record<string,unknown>|undefined;
  if(result?.error==="RATE_LIMITED")throw identityError(429,"RATE_LIMITED","Try again later.");
  if(result?.error==="UNAVAILABLE")throw identityUnavailable();
  if(!result||typeof result.challengeId!=="string"||!UUID.test(result.challengeId)||typeof result.userId!=="string"||!UUID.test(result.userId)
    ||typeof result.totpSecretBox!=="string"||!Number.isSafeInteger(Number(result.lastTotpCounter)))throw forbidden();
  let counter:number|null;
  try{
    const {seed,algorithm}=await decryptPrimaryStaffTotpSeed(result.totpSecretBox,result.userId,c.encryptionKey!);
    try{counter=await matchStaffTotpCounter(seed,input.totp,Date.now(),Number(result.lastTotpCounter),algorithm);}finally{seed.fill(0);}
  }catch{throw forbidden();}
  if(counter===null)throw forbidden();
  const token=generateSecureToken(),row=(await this.db.query<{result:unknown}>("SELECT public.center_primary_staff_finish($1,$2,$3,$4) AS result",
    [c.marker,result.challengeId,counter,await hashToken(token)])).rows[0]?.result;
  const p=this.check(parsePrincipal(row));
  if(p.sub!==result.userId||p.email!==email)throw forbidden();
  return {principal:p,cookie:createStaffCookie(token)};
 }
 async authenticate(token:string,origin:string){
  this.assertEnabled(origin);
  await this.assertRuntime();
  if(!TOKEN.test(token))throw forbidden();
  const row=(await this.db.query<{result:unknown}>("SELECT public.center_primary_staff_principal($1,$2) AS result",[this.config.marker,await hashToken(token)])).rows[0]?.result;
  return this.check(parsePrincipal(row));
 }
 async logout(token:string,origin:string){
  this.assertEnabled(origin);
  await this.assertRuntime();
  if(TOKEN.test(token))await this.db.query("SELECT public.center_primary_staff_logout($1,$2)",[this.config.marker,await hashToken(token)]);
  return clearStaffCookie();
 }
}
