import {Hono} from "hono";
import {bodyLimit} from "hono/body-limit";
import {createNeonClient,type IDatabaseClient} from "../core/database/db-client.js";
import {hashToken} from "../core/security/password.js";
import {verifyTurnstileToken} from "../core/security/turnstile.js";
import {SqlAuthRateLimiter} from "../modules/identity/rate-limiter.js";
import {provisionalKdfReadiness,provisionalPasswordHasher} from "../modules/identity/provisional-password-kdf.js";
import {PrimaryMarketplaceAccounts} from "../modules/identity/primary-marketplace-accounts.js";
import {ProvisionalBuyerAccounts} from "../modules/identity/provisional-buyer.js";
import type {Bindings,Variables} from "../types.js";

const canonical="https://velseller.pages.dev";
const inside="https://velnox-identity.internal";
const cookieName="velnox_provisional_seller";
const cookie=(value:string,maxAge:number)=>`${cookieName}=${value}; Path=/api/auth/provisional-seller; HttpOnly; Secure; SameSite=Strict; Max-Age=${maxAge}`;
const headers={"Cache-Control":"private, no-store","Referrer-Policy":"no-referrer","X-Content-Type-Options":"nosniff"};
const reject=(status:number,code:string)=>Response.json({success:false,error:{code,message:"Sandbox seller request could not be completed."}},{status,headers});
const ok=(data:unknown,extra:Record<string,string>={})=>Response.json({success:true,data},{headers:{...headers,...extra}});
const opaque=/^[0-9a-f]{64}$/;

export function createProvisionalSellerPortal(deps:{
 db?:(env:Bindings)=>IDatabaseClient;verify?:typeof verifyTurnstileToken;
}={}){
 const routes=new Hono<{Bindings:Bindings;Variables:Variables}>();
 routes.use("*",bodyLimit({maxSize:4096,onError:()=>reject(413,"VALIDATION_ERROR")}));
 routes.all("/:operation",async c=>{
  const operation=c.req.param("operation");
  if(!["status","login","me","logout"].includes(operation)||c.req.url.includes("?"))return reject(404,"NOT_FOUND");
  if(c.req.method!==(["status","me"].includes(operation)?"GET":"POST"))return reject(405,"METHOD_NOT_ALLOWED");
  if(new URL(c.req.url).origin!==inside||c.req.header("X-Velnox-Provisional-Seller-Gateway")!=="1"||
     c.req.header("Origin")!==canonical||c.req.header("Authorization"))return reject(403,"FORBIDDEN");
  const env=c.env,key=env.AUTH_RATE_LIMIT_KEY;
  const primary=env.AUTH_PRIMARY_MARKETPLACE_ENABLED==="1";
  if(env.AUTH_PROVISIONAL_SIGNUP_ENABLED!=="1"||(!primary&&env.AUTH_PROVISIONAL_SELLER_SANDBOX!=="1")||env.AUTH_PROVISIONAL_SELLER_WEB!=="1"||
     !env.AUTH_PROVISIONAL_DATABASE_URL||!key||key.length<32||
     [env.JWT_SECRET,env.AUTH_PASSWORD_KDF_SECRET,env.TURNSTILE_SECRET_KEY,env.AUTH_PROVISIONAL_PASSWORD_PEPPER].includes(key)||
     !env.TURNSTILE_SECRET_KEY||/^[123]x0000/.test(env.TURNSTILE_SECRET_KEY))return reject(503,"UNAVAILABLE");
  try{
   const kdf=provisionalKdfReadiness(env);
   const db=(deps.db??(e=>createNeonClient(e.AUTH_PROVISIONAL_DATABASE_URL!,e.ENVIRONMENT)))(env);
   if(primary&&kdf.mode!=="pgcrypto-bcrypt12")return reject(503,"UNAVAILABLE");
   if(operation==="status"&&primary){
    const ready=(await db.query<{ready:boolean}>(`SELECT
      has_function_privilege(to_regprocedure('velnox_marketplace_auth.my_shop(text,text)'),'EXECUTE')
      AND has_function_privilege(to_regprocedure('velnox_marketplace_auth.test_payment_balance(text,text)'),'EXECUTE')
      AND has_function_privilege(to_regprocedure('velnox_marketplace_auth.issue_session(uuid,text,text,text)'),'EXECUTE')
      AND has_function_privilege(to_regprocedure('velnox_marketplace_auth.password_lookup(text)'),'EXECUTE')
      AND has_function_privilege(to_regprocedure('velnox_marketplace_auth.revoke_session(text,text)'),'EXECUTE') AS ready`)).rows[0]?.ready;
    return ready?ok({enabled:true,turnstileRequired:true,accountType:"marketplace"}):reject(503,"UNAVAILABLE");
   }
   if(operation==="status"){
    const {rows}=await db.query<{ready:boolean}>(`SELECT
      has_function_privilege(to_regprocedure('velnox_provisional_seller.portal_summary(text)'),'EXECUTE')
        AND (NOT $1::boolean OR has_function_privilege(
          to_regprocedure('velnox_provisional_kdf.bcrypt12(text,text)'),'EXECUTE')) AS ready`,[kdf.mode==="pgcrypto-bcrypt12"]);
    return rows[0]?.ready?ok({enabled:true,turnstileRequired:true}):reject(503,"UNAVAILABLE");
   }
   const passwords=provisionalPasswordHasher(env,db);
   const primaryAccounts=primary?new PrimaryMarketplaceAccounts(db,passwords,kdf.dummy):null;
   const accounts=primaryAccounts??new ProvisionalBuyerAccounts(db,passwords,kdf.dummy);
   async function summary(token:string){
    if(primaryAccounts){
      const shop=await primaryAccounts.shop("seller-web",token);
      return shop?{shop,accountType:"marketplace",balance:await primaryAccounts.testBalance("seller-web",token)}:null;
    }
    const {rows}=await db.query<{summary:unknown}>("SELECT velnox_provisional_seller.portal_summary($1) AS summary",[await hashToken(token)]);
    return rows[0]?.summary??null;
   }
   if(operation==="login"){
    if(!/^application\/json(?:;|$)/i.test(c.req.header("Content-Type")??""))return reject(400,"VALIDATION_ERROR");
    const body=await c.req.json().catch(()=>null);
    if(!body||typeof body!=="object"||Array.isArray(body)||Object.keys(body).length!==3||
       !["email","password","turnstileToken"].every(field=>typeof body[field]==="string"))return reject(400,"VALIDATION_ERROR");
    const email=body.email.trim().toLowerCase(),password=body.password;
    if(email.length>254||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||!password||password.length>128)return reject(400,"VALIDATION_ERROR");
    const ip=c.req.header("CF-Connecting-IP");
    if(!ip||!/^[0-9a-f:.]{3,45}$/i.test(ip))return reject(503,"UNAVAILABLE");
    if(!await new SqlAuthRateLimiter(db,key).consume("login",ip,"provisional:"+email))return reject(429,"RATE_LIMITED");
    if(!await (deps.verify??verifyTurnstileToken)(body.turnstileToken,env.TURNSTILE_SECRET_KEY,ip,canonical,"password_login"))
      return reject(400,"VALIDATION_ERROR");
    const token=await accounts.login("seller-web",email,password);
    const result=token?await summary(token):null;
    if(!token||!result){
     if(token)await accounts.logout("seller-web",token);
     return reject(401,"UNAUTHORIZED");
    }
    return ok(result,{"Set-Cookie":cookie(token,86400)});
   }
   const values=(c.req.header("Cookie")??"").split(";").map(v=>v.trim()).filter(v=>v.startsWith(cookieName+"="));
   const value=values.length===1?values[0]?.slice(cookieName.length+1):undefined;
   const token=value&&opaque.test(value)?value:"";
   if(operation==="logout"){
    await accounts.logout("seller-web",token);
    return ok({},{"Set-Cookie":cookie("",0)});
   }
   const result=token?await summary(token):null;
   return result?ok(result):reject(401,"UNAUTHORIZED");
  }catch{return reject(503,"UNAVAILABLE");}
 });
 return routes;
}
export const provisionalSellerPortal=createProvisionalSellerPortal();
