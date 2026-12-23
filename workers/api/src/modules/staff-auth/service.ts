import type { IDatabaseClient } from "../../core/database/db-client.js";
import { identityError, identityUnavailable } from "../../core/security/identity-policy.js";
import { generateSecureToken, hashToken, verifyPassword } from "../../core/security/password.js";
import { MACHINE_HASH_SQL_PREFIX, verifyCenterMachineCredential } from "./machine-credential.js";
import { decryptStaffTotpSeed,matchStaffTotpCounter,validStaffKey } from "./totp.js";

export const CENTER_ORIGIN="https://velcenter.pages.dev";
export const CENTER_AUDIENCE="velcenter";
export const CENTER_SESSION_COOKIE="__Host-velcenter_staff";
const SID=/^[0-9a-f]{64}$/;
const STAFF_ROLES=new Set(["center_staff","center_admin","center_superadmin","staff","admin","owner"]);
const INVALID=()=>identityError(401,"UNAUTHORIZED","Invalid staff credentials.");
const DUMMY="$pbkdf2-sha256$i=600000$"+"0".repeat(32)+"$"+"0".repeat(64);
const TTL_SECONDS=15*60;
export interface StaffAuthConfig{
 environment?:string;
 enabled?:string;
 databaseMarker?:string;
 encryptionKey?:string;
 rateLimitKey?:string;
 /** Optional service-level allowlist; mandatory for the HTTP prelaunch entry. */
 allowedEmails?:readonly string[];
 machineCredentials?:string;
 machinePasswordKey?:string;
}
interface StaffRow{
 user_id:string;
 email:string;
 name:string;
 assigned_role:string;
 password_hash:string;
 totp_secret_box:string;
 credential_version:string|number;
 last_totp_counter:string|number;
}
export interface StaffPrincipal{ sub:string; email:string; name:string; role:string; audience:typeof CENTER_AUDIENCE; method:"password+totp"; }
type LoginInput={email:string;password:string;totp:string};
function validLogin(value:unknown):value is LoginInput{
 if(!value||typeof value!=="object")return false;
 const x=value as Record<string,unknown>;
 return Object.keys(x).length===3&&typeof x.email==="string"&&x.email.length<=254&&/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(x.email.trim())&&
 typeof x.password==="string"&&x.password.length>=15&&x.password.length<=128&&typeof x.totp==="string"&&/^\d{6}$/.test(x.totp);
}
function principal(row:Pick<StaffRow,"user_id"|"email"|"name"|"assigned_role">):StaffPrincipal{
 return {sub:row.user_id,email:row.email,name:row.name,role:row.assigned_role,audience:CENTER_AUDIENCE,method:"password+totp"};
}
async function fingerprint(secret:string,input:string){
 const encoder=new TextEncoder();
 const key=await crypto.subtle.importKey("raw",encoder.encode(secret),{name:"HMAC",hash:"SHA-256"},false,["sign"]);
 return Array.from(new Uint8Array(await crypto.subtle.sign("HMAC",key,encoder.encode(input))),b=>b.toString(16).padStart(2,"0")).join("");
}
export function createStaffCookie(token:string){
 if(!SID.test(token))throw INVALID();
 return CENTER_SESSION_COOKIE+"="+token+"; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age="+TTL_SECONDS;
}
export function clearStaffCookie(){return CENTER_SESSION_COOKIE+"=; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=0";}
export class StaffAuthService{
 constructor(private readonly db:IDatabaseClient,private readonly config:StaffAuthConfig){}
 private async assertEnabled(origin:string){
   const c=this.config;
   if(origin!==CENTER_ORIGIN||c.environment!=="qa"||c.enabled!=="1"||!SID.test(c.databaseMarker??"")||
      !validStaffKey(c.encryptionKey)||!validStaffKey(c.rateLimitKey)||c.encryptionKey===c.rateLimitKey||c.databaseMarker===c.encryptionKey||c.databaseMarker===c.rateLimitKey)throw identityUnavailable();
   if(c.machineCredentials!==undefined&&c.machineCredentials!=="0"&&c.machineCredentials!=="1")throw identityUnavailable();
   if(c.machineCredentials==="1"&&(!validStaffKey(c.machinePasswordKey)||
      [c.databaseMarker,c.encryptionKey,c.rateLimitKey].includes(c.machinePasswordKey)||
      !c.allowedEmails?.length||c.allowedEmails.some(email=>email!==email.toLowerCase()||
      !/^[a-z0-9._%+-]{1,64}@(example\.invalid|[a-z0-9.-]+\.example\.invalid)$/.test(email))))throw identityUnavailable();
   // Marker must be explicitly present in the target database; no ordinary production activation.
   try{
     const marker=await this.db.query<{ok:boolean}>("SELECT EXISTS(SELECT 1 FROM public.velnox_qa_environment WHERE marker=$1) AS ok",[c.databaseMarker]);
     if(marker.rows[0]?.ok!==true)throw identityUnavailable();
   }catch{throw identityUnavailable();}
 }
 private hashPrefix(){return this.config.machineCredentials==="1"?MACHINE_HASH_SQL_PREFIX:"$pbkdf2-sha256$%";}
 async ready(origin:string):Promise<boolean>{
   try {
     await this.assertEnabled(origin);
     // A valid marker by itself is not proof an operator is actually provisioned.
     const result=await this.db.query<{ok:boolean}>(`SELECT EXISTS(SELECT 1
       FROM public.center_staff_credentials a JOIN public.users u ON u.id=a.user_id
       WHERE a.enabled AND u.status='active' AND u.role=a.assigned_role
       AND ($1::text[] IS NULL OR lower(u.email)=ANY($1::text[])) AND a.password_hash LIKE $2) AS ok`,[this.config.allowedEmails??null,this.hashPrefix()]);
     return result.rows[0]?.ok===true;
   } catch { return false; }
 }
 private emailAllowed(email:string){return !this.config.allowedEmails||this.config.allowedEmails.includes(email.toLowerCase());}
 private async rateLimit(ip:string,email:string){
   if(!ip||ip.length>64||!/^[a-f0-9.:]+$/i.test(ip))throw INVALID();
   const [ipHash,accountHash]=await Promise.all([fingerprint(this.config.rateLimitKey!,"staff-ip:"+ip),fingerprint(this.config.rateLimitKey!,"staff-account:"+email)]);
   const rows=await this.db.query<{subject_hash:string;hits:number}>(`INSERT INTO public.center_staff_login_windows(subject_hash,window_end,hits)
    SELECT x,now()+interval '15 minutes',1 FROM unnest(ARRAY[$1::text,$2::text]) AS t(x) ORDER BY x
    ON CONFLICT(subject_hash) DO UPDATE SET hits=CASE WHEN center_staff_login_windows.window_end<=now() THEN 1 ELSE LEAST(center_staff_login_windows.hits+1,1000000) END,
    window_end=CASE WHEN center_staff_login_windows.window_end<=now() THEN EXCLUDED.window_end ELSE center_staff_login_windows.window_end END
    RETURNING subject_hash,hits`,[ipHash,accountHash]);
   if(rows.rowCount!==2||rows.rows.some(row=>row.hits>(row.subject_hash===ipHash?30:5)))throw identityError(429,"RATE_LIMITED","Try again later.");
 }
 /** Only a checked same-origin gateway may supply origin/IP. Never accept role, user id or portal from form data. */
 async login(input:unknown,origin:string,ip:string){
   await this.assertEnabled(origin);
   if(!validLogin(input))throw INVALID();
   const email=input.email.trim().toLowerCase();
   await this.rateLimit(ip,email);
   return this.db.transaction(async tx=>{
     const row=this.emailAllowed(email)?(await tx.query<StaffRow>(`SELECT a.user_id,u.email,u.name,a.assigned_role,a.password_hash,a.totp_secret_box,a.credential_version,a.last_totp_counter
       FROM public.center_staff_login_user($1) u JOIN public.center_staff_credentials a ON a.user_id=u.id
       WHERE u.role=a.assigned_role AND a.enabled FOR UPDATE OF a`,[email])).rows[0]:undefined;
     // In explicit machine-only QA mode, never call PBKDF2 or fallback to it.
     // Existing human password PBKDF2 is unchanged outside this mode.
     const valid=this.config.machineCredentials==="1"
       ? await verifyCenterMachineCredential(row?.user_id,input.password,row?.password_hash,this.config.machinePasswordKey!)
       : await verifyPassword(input.password,row?.password_hash?.startsWith("$pbkdf2-sha256$")?row.password_hash:DUMMY);
     if(!row||!valid||!STAFF_ROLES.has(row.assigned_role))throw INVALID();
     let counter:number|null;
     try{
       const seed=await decryptStaffTotpSeed(row.totp_secret_box,row.user_id,this.config.encryptionKey!);
       try{counter=await matchStaffTotpCounter(seed,input.totp,Date.now(),Number(row.last_totp_counter));}finally{seed.fill(0);}
     }catch{throw INVALID();}
     if(counter===null)throw INVALID();
     const claimed=await tx.query(`UPDATE public.center_staff_credentials SET last_totp_counter=$2 WHERE user_id=$1 AND last_totp_counter<$2 AND enabled`,[row.user_id,counter]);
     if(claimed.rowCount!==1)throw INVALID();
     const token=generateSecureToken();
     const hash=await hashToken(token);
     const session=await tx.query(`INSERT INTO public.center_staff_sessions(token_hash,user_id,assigned_role,credential_version,audience,expires_at)
      VALUES($1,$2,$3,$4,'velcenter',now()+interval '15 minutes')`,[hash,row.user_id,row.assigned_role,row.credential_version]);
     if(session.rowCount!==1)throw identityUnavailable();
     return {principal:principal(row),cookie:createStaffCookie(token)};
   });
 }
 /** No JWT trust, refresh, or role claims from another portal: every request rechecks the live database. */
 async authenticate(token:string,origin:string){
   await this.assertEnabled(origin);
   if(!SID.test(token))throw INVALID();
   const row=(await this.db.query<Pick<StaffRow,"user_id"|"email"|"name"|"assigned_role">>(`SELECT a.user_id,u.email,u.name,a.assigned_role
     FROM public.center_staff_sessions s JOIN public.center_staff_credentials a ON a.user_id=s.user_id
     JOIN public.users u ON u.id=a.user_id
     WHERE s.token_hash=$1 AND s.audience='velcenter' AND s.revoked_at IS NULL AND s.expires_at>now()
       AND a.enabled AND a.credential_version=s.credential_version AND a.assigned_role=s.assigned_role
       AND u.status='active' AND u.role=a.assigned_role AND a.password_hash LIKE $2`,[await hashToken(token),this.hashPrefix()])).rows[0];
   if(!row||!STAFF_ROLES.has(row.assigned_role)||!this.emailAllowed(row.email))throw INVALID();
   return principal(row);
 }
 async logout(token:string,origin:string){
   await this.assertEnabled(origin);
   if(SID.test(token)){
     await this.db.query("UPDATE public.center_staff_sessions SET revoked_at=now() WHERE token_hash=$1 AND audience='velcenter' AND revoked_at IS NULL",[await hashToken(token)]);
   }
   return clearStaffCookie();
 }
}
