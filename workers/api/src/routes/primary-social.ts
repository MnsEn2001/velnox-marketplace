import {Hono} from "hono";
import {bodyLimit} from "hono/body-limit";
import type {Bindings,Variables} from "../types.js";
import {createNeonClient,type IDatabaseClient} from "../core/database/db-client.js";
import {hashToken,generateSecureToken} from "../core/security/password.js";
import {verifyTurnstileToken} from "../core/security/turnstile.js";
import {SqlAuthRateLimiter} from "../modules/identity/rate-limiter.js";
import {provisionalPasswordHasher,provisionalKdfReadiness} from "../modules/identity/provisional-password-kdf.js";
import {socialRandom,socialAuthorizationUrl,exchangePrimarySocial,safeGoogleFailureCode,type GoogleFailureCode,type SocialConfig,type SocialProvider} from "../modules/identity/primary-social-provider.js";

const site={web:"https://velshop.pages.dev","seller-web":"https://velseller.pages.dev"} as const;
type Surface=keyof typeof site;
const internal="https://velnox-identity.internal";
const safe={"Cache-Control":"private, no-store","Referrer-Policy":"no-referrer","X-Content-Type-Options":"nosniff"};
const fail=(status:number,code:string)=>Response.json({success:false,error:{code,message:"Social sign-in could not be completed."}},{status,headers:safe});
const good=(data:unknown,headers:Record<string,string>={})=>Response.json({success:true,data},{headers:{...safe,...headers}});
const hex=/^[a-f0-9]{64}$/;
const flag=(env:Bindings)=>env.AUTH_PRIMARY_MARKETPLACE_ENABLED==="1"&&env.AUTH_PRIMARY_SOCIAL_ENABLED==="1"&&env.AUTH_PROVISIONAL_SIGNUP_ENABLED==="1"&&!!env.AUTH_PROVISIONAL_DATABASE_URL&&
 !!env.TURNSTILE_SECRET_KEY&&!/^[123]x0000/.test(env.TURNSTILE_SECRET_KEY)&&!!env.AUTH_RATE_LIMIT_KEY&&env.AUTH_RATE_LIMIT_KEY.length>=32&&![env.JWT_SECRET,env.TURNSTILE_SECRET_KEY,env.AUTH_PROVISIONAL_PASSWORD_PEPPER].includes(env.AUTH_RATE_LIMIT_KEY);
const callback=(surface:Surface,provider:SocialProvider)=>site[surface]+"/api/auth/"+(surface==="web"?"provisional":"provisional-seller")+"/social/"+provider+"/callback";
export function primarySocialConfig(env:Bindings,surface:Surface,provider:SocialProvider):SocialConfig|null{
 if(!flag(env)||(surface==="seller-web"&&env.AUTH_PROVISIONAL_SELLER_WEB!=="1"))return null;
 const clientId=provider==="google"?env.PRIMARY_GOOGLE_CLIENT_ID:env.PRIMARY_LINE_CHANNEL_ID;
 const clientSecret=provider==="google"?env.PRIMARY_GOOGLE_CLIENT_SECRET:env.PRIMARY_LINE_CHANNEL_SECRET;
 if(!clientId||!clientSecret||clientSecret.length>512||!(provider==="google"?/^[0-9]+-[a-z0-9]+\.apps\.googleusercontent\.com$/i:/^[0-9]{4,20}$/).test(clientId))return null;
 return {provider,clientId,clientSecret,redirectUri:callback(surface,provider)};
}
const stateCookie=(p:SocialProvider)=>"__Host-velnox_social_"+p;
const stateHeader=(p:SocialProvider,v:string)=>stateCookie(p)+"="+v+"; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age="+(v?600:0);
const sessionName=(s:Surface)=>s==="web"?"velnox_provisional":"velnox_provisional_seller";
const sessionHeader=(s:Surface,v:string)=>sessionName(s)+"="+v+"; Path=/api/auth/"+(s==="web"?"provisional":"provisional-seller")+"; HttpOnly; Secure; SameSite=Strict; Max-Age=86400";
function singleCookie(header:string|undefined,name:string){
 const values=(header??"").split(";").map(v=>v.trim()).filter(v=>v.startsWith(name+"=")).map(v=>v.slice(name.length+1));
 return values.length===1&&hex.test(values[0]!)?values[0]!:null;
}
async function permissions(db:IDatabaseClient){
 return (await db.query<{ready:boolean}>(`SELECT
 has_function_privilege(to_regprocedure('velnox_marketplace_auth.social_start(text,text,text,text,text,text,text)'),'EXECUTE') AND
 has_function_privilege(to_regprocedure('velnox_marketplace_auth.social_consume(text,text,text,text)'),'EXECUTE') AND
 has_function_privilege(to_regprocedure('velnox_marketplace_auth.social_link(text,text,text,text)'),'EXECUTE') AND
 has_function_privilege(to_regprocedure('velnox_marketplace_auth.social_issue(text,text,text,text)'),'EXECUTE') AND
 has_function_privilege(to_regprocedure('velnox_marketplace_auth.social_linked(text,text,text)'),'EXECUTE') AND
 has_function_privilege(to_regprocedure('velnox_marketplace_auth.social_unlink(text,text,text,text)'),'EXECUTE') AND
 has_function_privilege(to_regprocedure('velnox_marketplace_auth.social_google_signup(text,text,text,text,text)'),'EXECUTE') AND
 has_function_privilege(to_regprocedure('velnox_marketplace_auth.social_google_only(text,text)'),'EXECUTE') AND
 has_function_privilege(to_regprocedure('velnox_marketplace_auth.principal(text,text)'),'EXECUTE') AND
 has_function_privilege(to_regprocedure('velnox_marketplace_auth.password_lookup(text)'),'EXECUTE') AS ready`)).rows[0]?.ready===true;
}
// Optional readiness must not disable ordinary login during staged rollout.
async function setupPermissions(db:IDatabaseClient){
 return (await db.query<{setup_ready:boolean}>(`SELECT
 has_function_privilege(to_regprocedure('velnox_marketplace_auth.social_google_password_start(text,text,text,text,text,text)'),'EXECUTE') AND
 has_function_privilege(to_regprocedure('velnox_marketplace_auth.social_consume_v2(text,text,text,text)'),'EXECUTE') AND
 has_function_privilege(to_regprocedure('velnox_marketplace_auth.social_google_set_password(text,text,text)'),'EXECUTE') AND
 has_function_privilege(to_regprocedure('velnox_provisional_kdf.bcrypt12(text,text)'),'EXECUTE') AS setup_ready`)).rows[0]?.setup_ready===true;
}
type CallbackOutcome="signed-in"|"linked"|"conflict"|"not-linked"|"cancelled"|"failed"|"email-unavailable"|"needs-shop"|"password-set";
type CallbackFailureCode=GoogleFailureCode|"G01"|"G02"|"G07"|"G08"|"G09";
type CallbackStage="initial"|"state_invalid"|"state_consume"|"state_rejected"|"provider_error"|"provider_exchange"|"session_issue"|"link"|"signup"|"password_setup";
const validNewPassword=(value:unknown):value is string=>typeof value==="string"&&value.length<=128&&Array.from(value).length>=8&&/[A-Za-z]/.test(value)&&/[0-9]/.test(value);
const taggedHash=/^\$velnox-bcrypt12-hmac-v1\$\$2a\$12\$[./A-Za-z0-9]{53}$/;
export function createPrimarySocialRoutes(deps:{db?:(env:Bindings)=>IDatabaseClient;verify?:typeof verifyTurnstileToken;exchange?:typeof exchangePrimarySocial}={}){
 const r=new Hono<{Bindings:Bindings;Variables:Variables}>();
 r.use("*",bodyLimit({maxSize:4096,onError:()=>fail(413,"VALIDATION_ERROR")}));
 r.all("/:surface/:provider/:operation",async c=>{
  const {surface:rawSurface,provider:rawProvider,operation}=c.req.param();
  if(rawSurface!=="web"&&rawSurface!=="seller-web"||rawProvider!=="google"&&rawProvider!=="line"||!["status","start","callback"].includes(operation))return fail(404,"NOT_FOUND");
  const surface=rawSurface as Surface,provider=rawProvider as SocialProvider;
  if(new URL(c.req.url).origin!==internal||c.req.header("X-Velnox-Primary-Social-Gateway")!=="1"||c.req.header("Origin")!==site[surface]||c.req.header("Authorization"))return fail(403,"FORBIDDEN");
  if(c.req.method!==(operation==="start"?"POST":"GET")||(operation!=="callback"&&new URL(c.req.url).search))return fail(405,"METHOD_NOT_ALLOWED");
  const env=c.env,config=primarySocialConfig(env,surface,provider);
  if(!config)return fail(503,"UNAVAILABLE");
  let stage:CallbackStage="initial";
  const finish=(outcome:CallbackOutcome,session?:string,providerFailure?:GoogleFailureCode)=>{
   // Fixed coarse code only, never a provider or database error string.
   const reason:CallbackFailureCode=stage==="state_invalid"?"G01":stage==="state_rejected"?"G01":stage==="state_consume"?"G02":stage==="provider_error"?"G08":stage==="provider_exchange"?providerFailure??"G06":stage==="signup"?"G07":"G09";
   const diagnostic=provider==="google"&&outcome==="failed"?"&reason="+reason:"";
   // Coarse allowlisted stage and outcome only; never log request/claims/errors.
   console.info("primary_social_callback", surface, provider, outcome, stage, diagnostic?reason:"none");
   const h=new Headers({...safe,Location:site[surface]+"/auth?social="+outcome+(surface==="seller-web"?"&account=1":"")+diagnostic});
   h.append("Set-Cookie",stateHeader(provider,""));if(session)h.append("Set-Cookie",sessionHeader(surface,session));
   return new Response(null,{status:303,headers:h});
  };
  try{
   const db=(deps.db??(e=>createNeonClient(e.AUTH_PROVISIONAL_DATABASE_URL!,e.ENVIRONMENT)))(env);
   const kdf=provisionalKdfReadiness(env);
   if(kdf.mode!=="pgcrypto-bcrypt12"||!await permissions(db))return fail(503,"UNAVAILABLE");
   if(operation==="status"){
    const token=singleCookie(c.req.header("Cookie"),sessionName(surface));
    const linked=token?(await db.query<{linked:boolean}>("SELECT velnox_marketplace_auth.social_linked($1,$2,$3) AS linked",[await hashToken(token),surface,provider])).rows[0]?.linked===true:false;
    const passwordless=provider==="google"&&token&&linked?(await db.query<{passwordless:boolean}>("SELECT velnox_marketplace_auth.social_google_only($1,$2) AS passwordless",[await hashToken(token),surface])).rows[0]?.passwordless===true:false;
    const canSetPassword=provider==="google"&&surface==="web"&&passwordless&&await setupPermissions(db);
    return good({enabled:true,provider,linked,linkRequiresPassword:true,canRegister:provider==="google"&&surface==="web",passwordless,canSetPassword});
   }
   if(operation==="callback"){
    const q=new URL(c.req.url).searchParams,state=q.get("state")??"",binding=singleCookie(c.req.header("Cookie"),stateCookie(provider));
    stage="state_invalid";
    if(q.getAll("state").length!==1||q.getAll("code").length>1||q.getAll("error").length>1||!hex.test(state)||!binding)return finish("failed");
    stage="state_consume";
    const setupReady=provider==="google"&&surface==="web"&&await setupPermissions(db);
    // The legacy consumer excludes setup rows (including during rollback).
    const consumed=(await db.query<{verifier:string;nonce:string;link_digest:string|null;password_setup_hash?:string|null}>(
     setupReady?"SELECT * FROM velnox_marketplace_auth.social_consume_v2($1,$2,$3,$4)":"SELECT * FROM velnox_marketplace_auth.social_consume($1,$2,$3,$4)",
     [await hashToken(state),await hashToken(binding),provider,surface])).rows;
    if(consumed.length!==1){stage="state_rejected";return finish("failed");}
    if(q.has("error")){stage="provider_error";return finish(q.get("error")==="access_denied"&&!q.has("code")?"cancelled":"failed");}
    stage="provider_exchange";
    const proof=consumed[0]!,identity=await (deps.exchange??exchangePrimarySocial)(config,q.get("code")??"",{verifier:proof.verifier,nonce:proof.nonce});
    if(identity.provider!==provider)return finish("failed");
    if(proof.password_setup_hash!=null){
     stage="password_setup";
     if(!setupReady||!proof.link_digest||!hex.test(proof.link_digest)||!taggedHash.test(proof.password_setup_hash))return finish("failed");
     const changed=(await db.query<{ok:boolean}>("SELECT velnox_marketplace_auth.social_google_set_password($1,$2,$3) AS ok",
      [proof.link_digest,identity.subject,proof.password_setup_hash])).rows[0]?.ok===true;
     return finish(changed?"password-set":"conflict");
    }
    if(proof.link_digest){
     stage="link";
     const linked=(await db.query<{ok:boolean}>("SELECT velnox_marketplace_auth.social_link($1,$2,$3,$4) AS ok",[proof.link_digest,surface,provider,identity.subject])).rows[0]?.ok;
     return finish(linked?"linked":"conflict");
    }
    stage="session_issue";
    const token=generateSecureToken(32);
    const issued=(await db.query<{ok:boolean}>("SELECT velnox_marketplace_auth.social_issue($1,$2,$3,$4) AS ok",[provider,identity.subject,await hashToken(token),surface])).rows[0]?.ok;
    if(issued)return finish("signed-in",token);
    if(provider==="google"&&surface==="web"){
     stage="signup";
     if(!identity.registration)return finish("email-unavailable");
     // A secret random password is never disclosed or retained. Existing
     // password-account sign-in remains unchanged; Google-only users use Google.
     const randomHash=await provisionalPasswordHasher(env,db).hashPassword(socialRandom());
     const result=(await db.query<{result:string}>("SELECT velnox_marketplace_auth.social_google_signup($1,$2,$3,$4,$5) AS result",
      [identity.subject,identity.registration.email,identity.registration.name,randomHash,await hashToken(token)])).rows[0]?.result;
     return result==="signed-in"?finish("signed-in",token):finish(result==="not-linked"?"not-linked":"failed");
    }
    return finish(surface==="seller-web"?"needs-shop":"not-linked");
   }
   if(!/^application\/json(?:;|$)/i.test(c.req.header("Content-Type")??""))return fail(400,"VALIDATION_ERROR");
   const b=await c.req.json().catch(()=>null);
   if(!b||typeof b!=="object"||Array.isArray(b)||!["login","link","unlink","set-password"].includes(b.mode)||typeof b.turnstileToken!=="string"||Object.keys(b).length!==(b.mode==="login"?2:3))return fail(400,"VALIDATION_ERROR");
   const setup=b.mode==="set-password";
   if(setup&&(!validNewPassword(b.newPassword)||provider!=="google"||surface!=="web"))return fail(400,"VALIDATION_ERROR");
   const ip=c.req.header("CF-Connecting-IP");
   if(!ip||!/^[a-f0-9:.]{3,45}$/i.test(ip))return fail(503,"UNAVAILABLE");
   let digest:string|null=null;
   const token=singleCookie(c.req.header("Cookie"),sessionName(surface));
   if(b.mode!=="login"){
    if(!token||(!setup&&(typeof b.password!=="string"||!b.password||b.password.length>128)))return fail(401,"UNAUTHORIZED");
    digest=await hashToken(token);
   }else if(token){
    const active=(await db.query("SELECT * FROM velnox_marketplace_auth.principal($1,$2)",[await hashToken(token),surface])).rows.length;
    if(active)return fail(409,"SIGN_OUT_FIRST");
   }
   if(!await new SqlAuthRateLimiter(db,env.AUTH_RATE_LIMIT_KEY!).consume("login",ip,"social:"+(digest??ip)))return fail(429,"RATE_LIMITED");
   if(!await (deps.verify??verifyTurnstileToken)(b.turnstileToken,env.TURNSTILE_SECRET_KEY!,ip,site[surface],"social_start"))return fail(400,"VALIDATION_ERROR");
   if(setup){
    if(!digest||!await setupPermissions(db))return fail(503,"UNAVAILABLE");
    if((await db.query<{passwordless:boolean}>("SELECT velnox_marketplace_auth.social_google_only($1,$2) AS passwordless",
     [digest,"web"])).rows[0]?.passwordless!==true)return fail(401,"UNAUTHORIZED");
    const hash=await provisionalPasswordHasher(env,db).hashPassword(b.newPassword);
    const state=socialRandom(),binding=socialRandom(),verifier=socialRandom(),nonce=socialRandom();
    const started=(await db.query<{ok:boolean}>("SELECT velnox_marketplace_auth.social_google_password_start($1,$2,$3,$4,$5,$6) AS ok",
     [await hashToken(state),await hashToken(binding),digest,verifier,nonce,hash])).rows[0]?.ok===true;
    return started?good({authorizationUrl:await socialAuthorizationUrl(config,state,nonce,verifier)},{"Set-Cookie":stateHeader(provider,binding)}):fail(401,"UNAUTHORIZED");
   }
   if(digest){
    const owner=(await db.query<{user_id:string;email:string}>("SELECT * FROM velnox_marketplace_auth.principal($1,$2)",[digest,surface])).rows[0];
    const credential=owner?(await db.query<{user_id:string;password_hash:string}>("SELECT * FROM velnox_marketplace_auth.password_lookup($1)",[owner.email])).rows[0]:null;
    const verified=await provisionalPasswordHasher(env,db).verifyPassword(b.password,credential?.password_hash??kdf.dummy);
    if(!owner||!credential||owner.user_id!==credential.user_id||!verified)return fail(401,"UNAUTHORIZED");
    if(b.mode==="unlink"){
     const success=(await db.query<{ok:boolean}>("SELECT velnox_marketplace_auth.social_unlink($1,$2,$3,$4) AS ok",[digest,surface,provider,credential.password_hash])).rows[0]?.ok;
     return success?good({unlinked:true,otherSessionsRevoked:true}):fail(409,"CONFLICT");
    }
   }
   const state=socialRandom(),binding=socialRandom(),verifier=socialRandom(),nonce=socialRandom();
   const started=(await db.query<{ok:boolean}>("SELECT velnox_marketplace_auth.social_start($1,$2,$3,$4,$5,$6,$7) AS ok",[await hashToken(state),await hashToken(binding),provider,surface,digest,verifier,nonce])).rows[0]?.ok;
   return started?good({authorizationUrl:await socialAuthorizationUrl(config,state,nonce,verifier)},{"Set-Cookie":stateHeader(provider,binding)}):fail(401,"UNAUTHORIZED");
  }catch(error){return operation==="callback"?finish("failed",undefined,stage==="provider_exchange"?safeGoogleFailureCode(error):undefined):fail(503,"UNAVAILABLE");}
 });
 return r;
}
export const primarySocialRoutes=createPrimarySocialRoutes();
