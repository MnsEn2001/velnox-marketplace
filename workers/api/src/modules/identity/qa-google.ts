import type { Bindings } from "../../types.js";
import type { IDatabaseClient } from "../../core/database/db-client.js";
import { identityUnavailable } from "../../core/security/identity-policy.js";
import { qaPasswordEmail, requireQaDatabase } from "./qa-database.js";
import type { UserRecord } from "./types.js";

export const GOOGLE_ORIGIN="https://velshop.pages.dev";
export const GOOGLE_CALLBACK=GOOGLE_ORIGIN+"/api/auth/google/callback";
export const GOOGLE_STATE_COOKIE="__Host-velnox_google_state";
const STATE_TTL=600;
const hex64=/^[a-f0-9]{64}$/;
const text=new TextEncoder();
const base64url=(bytes:Uint8Array)=>btoa(String.fromCharCode(...bytes)).replace(/\+/g,"-").replace(/\//g,"_").replace(/=+$/g,"");
const random=()=>Array.from(crypto.getRandomValues(new Uint8Array(32)),x=>x.toString(16).padStart(2,"0")).join("");
const hash=async(value:string)=>base64url(new Uint8Array(await crypto.subtle.digest("SHA-256",text.encode(value))));
const unauthorized=()=>Object.assign(Error("Google sign-in could not be completed."),{status:401,code:"UNAUTHORIZED"});
export function qaGoogleConfig(env?:Bindings){
  const email=qaPasswordEmail(env);
  if(!email||env?.AUTH_QA_GOOGLE_ENABLED!=="1"||env.GOOGLE_REDIRECT_URI!==GOOGLE_CALLBACK||
     !env.GOOGLE_CLIENT_ID||!/^[0-9]+-[a-z0-9]+\.apps\.googleusercontent\.com$/i.test(env.GOOGLE_CLIENT_ID)||
     !env.GOOGLE_CLIENT_SECRET||env.GOOGLE_CLIENT_SECRET.length>512)return null;
  return {email,clientId:env.GOOGLE_CLIENT_ID,clientSecret:env.GOOGLE_CLIENT_SECRET,redirectUri:GOOGLE_CALLBACK};
}
export type GoogleConfig=NonNullable<ReturnType<typeof qaGoogleConfig>>;
export const googleStateCookie=(binding:string)=>`${GOOGLE_STATE_COOKIE}=${binding}; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=${binding?STATE_TTL:0}`;
export async function startQaGoogle(db:IDatabaseClient,env:Bindings){
  const config=qaGoogleConfig(env);if(!config)throw identityUnavailable();
  await requireQaDatabase(env,db);
  const state=random(),binding=random(),nonce=random(),verifier=random();
  // Both browser-bound state and its PKCE verifier expire; consumed state is
  // deleted atomically before exchange. No raw state or cookie is retained.
  await db.query("DELETE FROM public.velnox_qa_google_states WHERE expires_at<=NOW()");
  await db.query(`INSERT INTO public.velnox_qa_google_states(state_hash,browser_hash,verifier,nonce,expires_at)
    VALUES($1,$2,$3,$4,NOW()+($5::int*INTERVAL '1 second'))`,[await hash(state),await hash(binding),verifier,nonce,STATE_TTL]);
  const q=new URLSearchParams({client_id:config.clientId,redirect_uri:config.redirectUri,response_type:"code",scope:"openid email profile",state,nonce,code_challenge:await hash(verifier),code_challenge_method:"S256",prompt:"select_account"});
  return {authorizationUrl:"https://accounts.google.com/o/oauth2/v2/auth?"+q.toString(),cookie:googleStateCookie(binding)};
}
export async function consumeQaGoogle(db:IDatabaseClient,env:Bindings,state:string,binding:string){
  if(!qaGoogleConfig(env)||!hex64.test(state)||!hex64.test(binding))throw unauthorized();
  await requireQaDatabase(env,db);
  const res=await db.query<{verifier:string;nonce:string}>(`DELETE FROM public.velnox_qa_google_states
    WHERE state_hash=$1 AND browser_hash=$2 AND expires_at>NOW() RETURNING verifier,nonce`,[await hash(state),await hash(binding)]);
  if(res.rows.length!==1||!hex64.test(res.rows[0]!.verifier)||!hex64.test(res.rows[0]!.nonce))throw unauthorized();
  return res.rows[0]!;
}

function decodeBase64Url(part:string):Uint8Array{
  if(!/^[a-zA-Z0-9_-]+$/.test(part))throw unauthorized();
  const padded=part.replace(/-/g,"+").replace(/_/g,"/")+"=".repeat((4-part.length%4)%4);
  const decoded=Uint8Array.from(atob(padded),c=>c.charCodeAt(0));
  if(base64url(decoded)!==part)throw unauthorized();
  return decoded;
}
function decodeObject(part:string):Record<string,unknown>{
  const value=JSON.parse(new TextDecoder("utf-8",{fatal:true,ignoreBOM:true}).decode(decodeBase64Url(part)));
  if(!value||typeof value!=="object"||Array.isArray(value))throw unauthorized();
  return value;
}
export async function verifyGoogleIdToken(raw:string,config:GoogleConfig,nonce:string,providerFetch:typeof fetch=fetch,now=Date.now()){
  if(typeof raw!=="string"||raw.length>16000||!raw)throw unauthorized();
  try{
    const parts=raw.split(".");if(parts.length!==3)throw unauthorized();
    const [h,p,s]=parts as [string,string,string];
    const header=decodeObject(h),claim=decodeObject(p);
    if(header.alg!=="RS256"||typeof header.kid!=="string"||header.kid.length<1||header.kid.length>256||header.crit!==undefined)throw unauthorized();
    const res=await providerFetch("https://www.googleapis.com/oauth2/v3/certs",{redirect:"error",signal:AbortSignal.timeout(8000)});
    if(!res.ok)throw unauthorized();
    const json=await res.json() as {keys?:Array<JsonWebKey&{kid?:string}>};
    const keys=json.keys?.filter(k=>k.kid===header.kid&&k.kty==="RSA"&&k.alg==="RS256"&&k.use==="sig");
    if(!keys||keys.length!==1)throw unauthorized();
    const key=await crypto.subtle.importKey("jwk",keys[0]!,{name:"RSASSA-PKCS1-v1_5",hash:"SHA-256"},false,["verify"]);
    if(!await crypto.subtle.verify("RSASSA-PKCS1-v1_5",key,decodeBase64Url(s),text.encode(h+"."+p)))throw unauthorized();
    const seconds=Math.floor(now/1000);
    if(!["accounts.google.com","https://accounts.google.com"].includes(claim.iss as string)||
       claim.aud!==config.clientId||(claim.azp!==undefined&&claim.azp!==config.clientId)||
       typeof claim.exp!=="number"||!Number.isSafeInteger(claim.exp)||claim.exp<=seconds||
       typeof claim.iat!=="number"||!Number.isSafeInteger(claim.iat)||claim.iat>seconds+60||claim.iat<seconds-STATE_TTL-60||claim.exp<=claim.iat||
       (claim.nbf!==undefined&&(typeof claim.nbf!=="number"||!Number.isSafeInteger(claim.nbf)||claim.nbf>seconds))||
       claim.nonce!==nonce||claim.email_verified!==true||typeof claim.email!=="string"||
       claim.email.toLowerCase()!==config.email||
       typeof claim.sub!=="string"||claim.sub.length<1||claim.sub.length>255)throw unauthorized();
    // Google must be authoritative for this email. Do not treat an arbitrary
    // third-party email on a Google account as current proof of ownership.
    const domain=config.email.split("@")[1];
    if(domain!=="gmail.com"&&domain!=="googlemail.com"&&claim.hd!==domain)throw unauthorized();
    const name=typeof claim.name==="string"?claim.name.trim().slice(0,100):"";
    return {subject:claim.sub,email:config.email,name:name||"Google User"};
  }catch{throw unauthorized();}
}
export async function exchangeQaGoogleCode(config:GoogleConfig,code:string,state:{verifier:string;nonce:string},providerFetch:typeof fetch=fetch){
  if(!code||code.length>2048||!hex64.test(state.verifier)||!hex64.test(state.nonce))throw unauthorized();
  try{
    const answer=await providerFetch("https://oauth2.googleapis.com/token",{method:"POST",redirect:"error",signal:AbortSignal.timeout(10000),
      body:new URLSearchParams({code,client_id:config.clientId,client_secret:config.clientSecret,redirect_uri:config.redirectUri,grant_type:"authorization_code",code_verifier:state.verifier})});
    if(!answer.ok)throw unauthorized();
    const body=await answer.json() as {id_token?:string};
    return await verifyGoogleIdToken(body.id_token??"",config,state.nonce,providerFetch);
  }catch{throw unauthorized();}
}
/** An existing password account with the same email is not implicitly linked.
 * Both INSERTs are atomic, also when a concurrent registration wins the race. */
export async function resolveQaGoogleBuyer(db:IDatabaseClient,env:Bindings,identity:{subject:string;email:string;name:string}):Promise<UserRecord>{
  const config=qaGoogleConfig(env);
  if(!config||identity.email!==config.email)throw unauthorized();
  await requireQaDatabase(env,db);
  return db.transaction(async tx=>{
    const lookup=async()=>tx.query<UserRecord>(`SELECT u.* FROM public.users u JOIN public.auth_identities i ON u.id=i.user_id
      WHERE i.provider='google' AND i.provider_user_id=$1 AND LOWER(i.email)=$2 AND LOWER(u.email)=$2
      AND u.role='customer' AND u.status='active' AND u.password_hash IS NULL AND u.email_verified_at IS NOT NULL`,[identity.subject,identity.email]);
    const existing=await lookup();
    if(existing.rows.length===1)return existing.rows[0]!;
    const conflict=()=>Object.assign(Error("This address already has a different account. Sign in using its original method."),{status:409,code:"CONFLICT"});
    const created=await tx.query<UserRecord>(`INSERT INTO public.users(email,name,role,email_verified_at)
      VALUES($1,$2,'customer',NOW()) ON CONFLICT DO NOTHING RETURNING *`,[identity.email,identity.name]);
    if(created.rows.length!==1){
      // Retry lookup only for the exact provider subject (same identity race).
      const raced=await lookup();if(raced.rows.length===1)return raced.rows[0]!;
      throw conflict();
    }
    const inserted=await tx.query(`INSERT INTO public.auth_identities(user_id,provider,provider_user_id,email)
      VALUES($1,'google',$2,$3) ON CONFLICT DO NOTHING RETURNING user_id`,[created.rows[0]!.id,identity.subject,identity.email]);
    if(inserted.rows.length!==1)throw conflict(); // transaction rolls back new user
    return created.rows[0]!;
  });
}
