import {Hono} from "hono";
import type {Bindings,Variables} from "../types.js";
import {createNeonClient,type IDatabaseClient} from "../core/database/db-client.js";
import {identitySecret} from "../core/security/identity-policy.js";
import {qaPasswordEmail,requireQaDatabase} from "../modules/identity/qa-database.js";
import {generateSecureToken,hashToken} from "../core/security/password.js";
import {signJwt,verifyJwt} from "../core/security/jwt.js";
import {parseCookies} from "../core/security/cookies.js";
import {SqlAuthRateLimiter,type AuthAction} from "../modules/identity/rate-limiter.js";
import {SqlIdentityRepository} from "../modules/identity/identity-repository.js";
import {createQaPasswordBuyer} from "../modules/identity/qa-password-signup.js";
import {passwordHasher,requirePasswordKdf,type PasswordHasher} from "../core/security/password-kdf.js";
import {verifyTurnstileToken,type AuthTurnstileAction} from "../core/security/turnstile.js";
import {emailSchema,passwordSchema} from "@velnox/validation";
const origin="https://velshop.pages.dev";
const b64=/^[A-Za-z0-9_-]{43}$/;
const hex=/^[a-f0-9]{64}$/;
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const headers={"Cache-Control":"private, no-store","Referrer-Policy":"no-referrer","X-Content-Type-Options":"nosniff"};
const failure=(status:number,code:string)=>Response.json({success:false,error:{code,message:"Mobile sign-in could not be completed."}},{status,headers});
const ok=(data:unknown)=>Response.json({success:true,data},{headers});
type User={id:string,email:string,name:string|null,role:"customer",avatarUrl:null,createdAt:number};
type Grant={sid:string,user:User};
async function challenge(verifier:string){
 const bytes=new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(verifier)));
 return btoa(String.fromCharCode(...bytes)).replace(/\+/g,"-").replace(/\//g,"_").replace(/=+$/,"");
}
async function json(request:Request,fields:string[]){
 if(!/^application\/json(?:;|$)/i.test(request.headers.get("content-type")??""))return null;
 const reader=request.body?.getReader();if(!reader)return null;
 let length=0; const decoder=new TextDecoder("utf-8",{fatal:true,ignoreBOM:false});let s="";
 try{while(true){const {done,value}=await reader.read();if(done)break;length+=value.length;if(length>4096){await reader.cancel();return null;}s+=decoder.decode(value,{stream:true});}s+=decoder.decode();
 const o=JSON.parse(s);if(!o||typeof o!=="object"||Array.isArray(o)||Object.keys(o).length!==fields.length||fields.some(k=>typeof o[k]!=="string"))return null;return o as Record<string,string>;
 }catch{return null;}finally{reader.releaseLock();}
}
function eligible(grant:Grant|null|undefined,email:string):grant is Grant{
 return !!grant&&uuid.test(grant.sid)&&!!grant.user&&uuid.test(grant.user.id)&&grant.user.role==="customer"&&grant.user.email.toLowerCase()===email;
}
export function createBuyerMobileAuthRoutes(deps:{db?:(env:Bindings)=>IDatabaseClient;rate?:(db:IDatabaseClient,env:Bindings,ip:string,subject:string,action:AuthAction)=>Promise<boolean>;passwords?:(env:Bindings)=>PasswordHasher;turnstile?:typeof verifyTurnstileToken}={}){
 const routes=new Hono<{Bindings:Bindings;Variables:Variables}>();
 const dbOf=deps.db??(env=>createNeonClient(env.DATABASE_URL!,env.ENVIRONMENT));
 const rate=deps.rate??((db,env,ip,subject,action)=>new SqlAuthRateLimiter(db,env.AUTH_RATE_LIMIT_KEY!).consume(action,ip,subject));
 const dbCall=async<T>(db:IDatabaseClient,statement:string,p:unknown[])=> (await db.query<{data:T}>(statement,p)).rows[0]?.data;
 const handle=async(c:any)=>{
  const env=c.env as Bindings,email=qaPasswordEmail(env),path=c.req.path.split("/").at(-1);
  if(env?.BUYER_QA_MOBILE_AUTH_ENABLED!=="1"||env.ENVIRONMENT!=="qa"||!email||!env.DATABASE_URL||!env.AUTH_RATE_LIMIT_KEY)return failure(503,"UNAVAILABLE");
  // Worker is private. Only the exact Pages gateway may call this namespace.
  if(c.req.header("X-Velnox-Mobile-Gateway")!=="v1")return failure(403,"FORBIDDEN");
  if((path==="authorize"||path==="exchange")&&env.BUYER_QA_MOBILE_BROWSER_ENABLED!=="1")return failure(503,"UNAVAILABLE");
  const browser=path==="authorize",req=c.req.raw as Request;
  if(browser){
   if(c.req.header("Origin")!==origin||c.req.header("Sec-Fetch-Site")==="cross-site"||c.req.header("Authorization"))return failure(403,"FORBIDDEN");
  }else if(c.req.header("Origin")||c.req.header("Cookie")||c.req.header("Sec-Fetch-Site"))return failure(403,"FORBIDDEN");
  let stage="AUTH_DATABASE_UNAVAILABLE";
  try{
   const secret=identitySecret(env),db=dbOf(env),marker=env.AUTH_QA_DB_MARKER!;
   await requireQaDatabase(env,db);
   const turnstileRequired=env.BUYER_QA_MOBILE_TURNSTILE_REQUIRED!=="0";
   if(path==="status"&&c.req.method==="GET"){
    if(c.req.header("Authorization"))return failure(403,"FORBIDDEN");
    requirePasswordKdf(env);
    return ok({passwordLogin:true,loginTurnstileRequired:turnstileRequired,registerTurnstileRequired:turnstileRequired});
   }
   const guard=async(subject:string,action:AuthAction="refresh")=>{
    const ip=c.req.header("CF-Connecting-IP");
    if(!ip||!env.AUTH_RATE_LIMIT_KEY||env.AUTH_RATE_LIMIT_KEY.length<32||env.AUTH_RATE_LIMIT_KEY===secret)return false;
    return rate(db,env,ip,"mobile:"+subject,action);
   };
   const access=async(token:string,native:boolean)=>{
    try{const p=await verifyJwt(token,secret);
     if(p.type!=="access"||p.role!=="customer"||p.email.toLowerCase()!==email||p.iss!=="velnox-api"||p.aud!=="velnox-marketplace"||!uuid.test(p.sub)||typeof p.sid!=="string"||!uuid.test(p.sid)|| (native?p.client!=="mobile":p.client==="mobile"))return null;
     return {id:p.sub,sid:p.sid};
    }catch{return null;}
   };
   if(path==="authorize"&&c.req.method==="POST"){
    const p=await access(parseCookies(c.req.header("Cookie")).velnox_session??"",false);
    if(!p)return failure(401,"UNAUTHORIZED");
    const b=await json(req,["challenge"]);if(!b||!b64.test(b.challenge!))return failure(400,"VALIDATION_ERROR");
    if(!await guard(p.id))return failure(429,"RATE_LIMITED");
    const code=generateSecureToken(32);
    const allowed=await dbCall<boolean>(db,"SELECT public.buyer_mobile_authorize($1,$2,$3,$4,$5,$6) AS data",[marker,p.id,p.sid,email,await hashToken(code),b.challenge]);
    return allowed?ok({code}):failure(401,"UNAUTHORIZED");
   }
   if(path==="me"&&c.req.method==="GET"){
    const bearer=c.req.header("Authorization")??"";
    const p=await access(bearer.startsWith("Bearer ")?bearer.slice(7):"",true);
    if(!p)return failure(401,"UNAUTHORIZED");
    const user=await dbCall<User>(db,"SELECT public.buyer_mobile_user($1,$2,$3,$4) AS data",[marker,p.id,p.sid,email]);
    return user?.id===p.id&&user.role==="customer"?ok({user}):failure(401,"UNAUTHORIZED");
   }
   if(c.req.method!=="POST")return failure(404,"NOT_FOUND");
   if(path==="login"||path==="register"){
    if(c.req.header("Authorization"))return failure(403,"FORBIDDEN");
    const register=path==="register";
    const b=await json(req,register?["email","name","password","turnstileToken"]:["email","password","turnstileToken"]);
    if(!b)return failure(400,"VALIDATION_ERROR");
    const address=b.email!.trim().toLowerCase(),password=b.password!,human=b.turnstileToken!;
    if(!emailSchema.safeParse(address).success||address.length>254||!password||password.length>128||
       (turnstileRequired&&!human)||human.length>2048|| (register&&(!passwordSchema.min(8).max(128).safeParse(password).success||!b.name?.trim()||b.name.trim().length>100)))
       return failure(400,"VALIDATION_ERROR");
    stage="AUTH_RATE_LIMIT_UNAVAILABLE";
    requirePasswordKdf(env);
    if(!await guard(address,register?"email_start":"login"))return failure(429,"RATE_LIMITED");
    // Fixed canonical hostname and distinct mobile action, not a caller-controlled Origin.
    // Only the explicitly allowlisted private QA pilot may omit this challenge.
    if(!turnstileRequired&&address!==email)return failure(401,"UNAUTHORIZED");
    const action:AuthTurnstileAction=register?"mobile_password_register":"mobile_password_login";
    if(turnstileRequired&&!await (deps.turnstile??verifyTurnstileToken)(human,env.TURNSTILE_SECRET_KEY,c.req.header("CF-Connecting-IP"),origin,action))
       return failure(400,"VALIDATION_ERROR");
    stage="KDF_UNAVAILABLE";
    const passwords=(deps.passwords??passwordHasher)(env);
    if(register){
     if(address!==email)return failure(401,"UNAUTHORIZED");
     const measuredPasswords:PasswordHasher={hashPassword:async p=>{stage="KDF_UNAVAILABLE";const h=await passwords.hashPassword(p);stage="AUTH_DATABASE_UNAVAILABLE";return h;},verifyPassword:passwords.verifyPassword};
     stage="AUTH_DATABASE_UNAVAILABLE";
     const created=await createQaPasswordBuyer(db,env,{email:address,name:b.name!.trim(),password},measuredPasswords);
     return created?Response.json({success:true,data:{message:"Test account created; sign in to continue."}},{status:201,headers}):failure(409,"CONFLICT");
    }
    stage="AUTH_DATABASE_UNAVAILABLE";
    const user=await new SqlIdentityRepository(db,email).findUserByEmail(address);
    const dummy="$pbkdf2-sha256$i=600000$"+"00".repeat(16)+"$"+"00".repeat(32);
    stage="KDF_UNAVAILABLE";
    const checked=await passwords.verifyPassword(password,user?.password_hash||dummy);
    if(!user||!user.password_hash||!checked||user.role!=="customer"||user.status!=="active"||user.email.toLowerCase()!==email)
      return failure(401,"UNAUTHORIZED");
    stage="AUTH_DATABASE_UNAVAILABLE";
    const refreshToken=generateSecureToken(32),newHash=await hashToken(refreshToken);
    const grant=await dbCall<Grant>(db,"SELECT public.buyer_mobile_issue($1,$2,$3,$4,$5) AS data",[marker,user.id,email,user.password_hash,newHash]);
    if(!eligible(grant,email))return failure(401,"UNAUTHORIZED");
    const accessToken=await signJwt({sub:grant.user.id,email:grant.user.email,role:"customer",type:"access",sid:grant.sid,iss:"velnox-api",aud:"velnox-marketplace",client:"mobile"},secret,900);
    return ok({user:grant.user,tokens:{accessToken,refreshToken,tokenType:"Bearer",expiresIn:900}});
   }
   if(path==="exchange"||path==="refresh"){
    if(c.req.header("Authorization"))return failure(403,"FORBIDDEN");
    const b=await json(req,path==="exchange"?["code","verifier"]:["refreshToken"]);
    if(!b||(path==="exchange"?(!hex.test(b.code!)||!b64.test(b.verifier!)):!hex.test(b.refreshToken!)))return failure(400,"VALIDATION_ERROR");
    const tokenKey=await hashToken(path==="exchange"?b.code!:b.refreshToken!);
    if(!await guard(tokenKey))return failure(429,"RATE_LIMITED");
    const refreshToken=generateSecureToken(32);
    const newHash=await hashToken(refreshToken);
    const grant=path==="exchange"
     ?await dbCall<Grant>(db,"SELECT public.buyer_mobile_exchange($1,$2,$3,$4,$5) AS data",[marker,email,tokenKey,await challenge(b.verifier!),newHash])
     :await dbCall<Grant>(db,"SELECT public.buyer_mobile_refresh($1,$2,$3,$4) AS data",[marker,email,tokenKey,newHash]);
    if(!eligible(grant,email))return failure(401,"UNAUTHORIZED");
    const accessToken=await signJwt({sub:grant.user.id,email:grant.user.email,role:"customer",type:"access",sid:grant.sid,iss:"velnox-api",aud:"velnox-marketplace",client:"mobile"},secret,900);
    const tokens={accessToken,refreshToken,tokenType:"Bearer",expiresIn:900};
    return path==="exchange"?ok({user:grant.user,tokens}):ok(tokens);
   }
   if(path==="logout"){
    const b=await json(req,["refreshToken"]);if(!b||!hex.test(b.refreshToken!))return failure(400,"VALIDATION_ERROR");
    const tokenKey=await hashToken(b.refreshToken!);
    if(!await guard(tokenKey))return failure(429,"RATE_LIMITED");
    await dbCall<boolean>(db,"SELECT public.buyer_mobile_logout($1,$2,$3) AS data",[marker,email,tokenKey]);
    return ok({});
   }
   return failure(404,"NOT_FOUND");
  }catch(err){const kind=err&&typeof err==="object"&&"kdfFailureKind" in err?err.kdfFailureKind:null;return failure(503,stage==="KDF_UNAVAILABLE"&&typeof kind==="string"&&/^KDF_[A-Z_]+$/.test(kind)?kind:stage);}
 };
 routes.get("/status",handle);routes.post("/login",handle);routes.post("/register",handle);routes.post("/authorize",handle);routes.post("/exchange",handle);routes.get("/me",handle);routes.post("/refresh",handle);routes.post("/logout",handle);
 return routes;
}
export const buyerMobileAuthRoutes=createBuyerMobileAuthRoutes();
