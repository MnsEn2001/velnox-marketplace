import {Hono} from "hono";
import {bodyLimit} from "hono/body-limit";
import {createNeonClient,type IDatabaseClient} from "../core/database/db-client.js";
import type {PasswordHasher} from "../core/security/password-kdf.js";
import {hashToken} from "../core/security/password.js";
import {verifyTurnstileToken,verifyTurnstileDetailed} from "../core/security/turnstile.js";
import {SqlAuthRateLimiter} from "../modules/identity/rate-limiter.js";
import {provisionalKdfReadiness,provisionalPasswordHasher} from "../modules/identity/provisional-password-kdf.js";
import {PrimaryMarketplaceAccounts} from "../modules/identity/primary-marketplace-accounts.js";
import {ProvisionalBuyerAccounts} from "../modules/identity/provisional-buyer.js";
import type {Bindings,Variables} from "../types.js";

const canonical="https://velshop.pages.dev";
const inside="https://velnox-identity.internal";
const cookieName="velnox_provisional";
const cookie=(value:string,maxAge:number)=>`${cookieName}=${value}; Path=/api/auth/provisional; HttpOnly; Secure; SameSite=Strict; Max-Age=${maxAge}`;
const headers={"Cache-Control":"private, no-store","Referrer-Policy":"no-referrer","X-Content-Type-Options":"nosniff"};
const reject=(status:number,code:string,diagnostic?:string)=>Response.json({success:false,error:{code,message:"Provisional account request could not be completed.",...(diagnostic?{diagnostic}:{})}},{status,headers});
const ok=(data:unknown,status=200,extra:Record<string,string>={})=>Response.json({success:true,data},{status,headers:{...headers,...extra}});
const opaque=/^[0-9a-f]{64}$/;

export function createProvisionalAuthRoutes(deps:{
  db?:(env:Bindings)=>IDatabaseClient;
  passwords?:(env:Bindings)=>PasswordHasher;
  verify?:typeof verifyTurnstileToken;
}={}){
  const routes=new Hono<{Bindings:Bindings;Variables:Variables}>();
  routes.use("*",bodyLimit({maxSize:4096,onError:()=>reject(413,"VALIDATION_ERROR")}));
  routes.all("/:surface/:operation",async c=>{
    const {surface,operation}=c.req.param();
    if((surface!=="web"&&surface!=="mobile")||!["status","register","login","me","logout","seller","seller-enroll","change-password","session-summary","revoke-other-sessions"].includes(operation)
      ||c.req.url.includes("?"))return reject(404,"NOT_FOUND");
    if(c.req.method!==(["status","me","seller","session-summary"].includes(operation)?"GET":"POST"))return reject(405,"METHOD_NOT_ALLOWED");
    if(new URL(c.req.url).origin!==inside||c.req.header("X-Velnox-Provisional-Gateway")!=="1")return reject(403,"FORBIDDEN");
    if(surface==="web"?c.req.header("Origin")!==canonical||!!c.req.header("Authorization"):!!c.req.header("Origin")||!!c.req.header("Cookie"))return reject(403,"FORBIDDEN");
    const env=c.env,key=env.AUTH_RATE_LIMIT_KEY;
    if(env.AUTH_PROVISIONAL_SIGNUP_ENABLED!=="1"||!env.AUTH_PROVISIONAL_DATABASE_URL||!key||key.length<32||
       [env.JWT_SECRET,env.AUTH_PASSWORD_KDF_SECRET,env.TURNSTILE_SECRET_KEY].includes(key)||
       !env.TURNSTILE_SECRET_KEY||/^[123]x0000/.test(env.TURNSTILE_SECRET_KEY))return reject(503,"UNAVAILABLE");
    try{
      const kdf=provisionalKdfReadiness(env);
      const db=(deps.db??(e=>createNeonClient(e.AUTH_PROVISIONAL_DATABASE_URL!,e.ENVIRONMENT)))(env);
      const primary=env.AUTH_PRIMARY_MARKETPLACE_ENABLED==="1";
      if(primary&&kdf.mode!=="pgcrypto-bcrypt12")return reject(503,"UNAVAILABLE");
      if(operation==="status"&&primary){
        const ready=(await db.query<{ready:boolean}>(`SELECT
          has_function_privilege(to_regprocedure('velnox_marketplace_auth.register_buyer(text,text,text)'),'EXECUTE')
          AND has_function_privilege(to_regprocedure('velnox_marketplace_auth.password_lookup(text)'),'EXECUTE')
          AND has_function_privilege(to_regprocedure('velnox_marketplace_auth.issue_session(uuid,text,text,text)'),'EXECUTE')
          AND has_function_privilege(to_regprocedure('velnox_marketplace_auth.principal(text,text)'),'EXECUTE')
          AND has_function_privilege(to_regprocedure('velnox_marketplace_auth.revoke_session(text,text)'),'EXECUTE')
          AND has_function_privilege(to_regprocedure('velnox_marketplace_auth.enroll_shop(text,text)'),'EXECUTE')
          AND has_function_privilege(to_regprocedure('velnox_marketplace_auth.my_shop(text,text)'),'EXECUTE')
          AND has_function_privilege(to_regprocedure('velnox_marketplace_auth.test_payment_balance(text,text)'),'EXECUTE')
          AND has_function_privilege(to_regprocedure('velnox_provisional_kdf.bcrypt12(text,text)'),'EXECUTE') AS ready`)).rows[0]?.ready;
        const passwordChange=ready===true&&(await db.query<{ready:boolean}>(`SELECT coalesce(has_function_privilege(to_regprocedure('velnox_marketplace_auth.change_password(text,text,uuid,text,text)'),'EXECUTE'),false) AS ready`)).rows[0]?.ready===true;
        const sessionManagement=ready===true&&(await db.query<{ready:boolean}>(`SELECT coalesce(has_function_privilege(to_regprocedure('velnox_marketplace_auth.manage_sessions(text,text,uuid,text,text)'),'EXECUTE'),false) AS ready`)).rows[0]?.ready===true;
        return ready?ok({enabled:true,turnstileRequired:true,accountType:"marketplace",...(passwordChange?{passwordChange:true}:{}),...(sessionManagement?{sessionManagement:true}:{})}):reject(503,"UNAVAILABLE");
      }
      if(operation==="status"){
        const readiness=await db.query<{ready:boolean}>(`SELECT to_regclass('velnox_provisional.accounts') IS NOT NULL
          AND to_regclass('velnox_provisional.sessions') IS NOT NULL AND to_regclass('public.auth_rate_windows') IS NOT NULL
          AND has_table_privilege(to_regclass('velnox_provisional.accounts'),'SELECT') AND has_table_privilege(to_regclass('velnox_provisional.accounts'),'INSERT') AND has_table_privilege(to_regclass('velnox_provisional.accounts'),'UPDATE')
          AND has_table_privilege(to_regclass('velnox_provisional.sessions'),'SELECT') AND has_table_privilege(to_regclass('velnox_provisional.sessions'),'INSERT') AND has_table_privilege(to_regclass('velnox_provisional.sessions'),'DELETE')
          AND has_table_privilege(to_regclass('public.auth_rate_windows'),'SELECT') AND has_table_privilege(to_regclass('public.auth_rate_windows'),'INSERT') AND has_table_privilege(to_regclass('public.auth_rate_windows'),'UPDATE')
          AND (NOT $1::boolean OR (
            to_regprocedure('velnox_provisional_kdf.bcrypt12(text,text)') IS NOT NULL
            AND has_function_privilege(to_regprocedure('velnox_provisional_kdf.bcrypt12(text,text)'), 'EXECUTE')
          )) AS ready`,[kdf.mode==="pgcrypto-bcrypt12"]);
        return readiness.rows[0]?.ready?ok({enabled:true,turnstileRequired:true}):reject(503,"UNAVAILABLE");
      }
      if(operation==="seller"||operation==="seller-enroll"){
        if(surface!=="web"||(!primary&&env.AUTH_PROVISIONAL_SELLER_SANDBOX!=="1"))return reject(404,"NOT_FOUND");
        const tokens=(c.req.header("Cookie")??"").split(";").map(v=>v.trim()).filter(v=>v.startsWith(cookieName+"="));
        const token=tokens.length===1?tokens[0]?.slice(cookieName.length+1):undefined;
        if(!token||!opaque.test(token))return reject(401,"UNAUTHORIZED");
        const digest=await hashToken(token);
        if(primary){
          const accounts=new PrimaryMarketplaceAccounts(db,provisionalPasswordHasher(env,db),kdf.dummy);
          if(!await accounts.account("web",token))return reject(401,"UNAUTHORIZED");
          if(operation==="seller"){const balance=await accounts.testBalance("web",token);return ok({shop:await accounts.shop("web",token),accountType:"marketplace",balanceAvailable:balance!==null,balance});}
          if(!/^application\/json(?:;|$)/i.test(c.req.header("Content-Type")??""))return reject(400,"VALIDATION_ERROR");
          const body=await c.req.json().catch(()=>null);
          const name=typeof body?.name==="string"?body.name.trim():"";
          if(!body||Object.keys(body).length!==2||body.acceptPaymentTestOnly!==true||name.length<2||name.length>80||/[\u0000-\u001f\u007f]/u.test(name))return reject(400,"VALIDATION_ERROR");
          const ip=c.req.header("CF-Connecting-IP");
          if(!ip||!/^[0-9a-f:.]{3,45}$/i.test(ip))return reject(503,"UNAVAILABLE");
          if(!await new SqlAuthRateLimiter(db,key).consume("email_start",ip,"marketplace-seller:"+digest))return reject(429,"RATE_LIMITED");
          const shop=await accounts.enroll(token,name);
          return shop?ok({shop,accountType:"marketplace",balanceAvailable:true,balance:await accounts.testBalance("web",token)}):reject(401,"UNAUTHORIZED");
        }
        if(operation==="seller"){
          const session=(await db.query<{active:boolean}>(`SELECT EXISTS (
            SELECT 1 FROM velnox_provisional.sessions s JOIN velnox_provisional.accounts a
              ON a.id=s.account_id AND a.lease_id=s.lease_id
            WHERE s.token_hash=$1 AND s.surface='web' AND s.expires_at>statement_timestamp()
              AND a.expires_at>statement_timestamp()
          ) AS active`,[digest])).rows[0]?.active;
          if(!session)return reject(401,"UNAUTHORIZED");
          const {rows}=await db.query<{shop:unknown;balance:unknown}>(`SELECT
            velnox_provisional_seller.my_shop($1) AS shop,velnox_provisional_seller.my_test_balance($1) AS balance`,[digest]);
          const balance=rows[0]?.balance??null;
          return ok({shop:rows[0]?.shop??null,balanceAvailable:balance!==null,balance});
        }
        if(!/^application\/json(?:;|$)/i.test(c.req.header("Content-Type")??""))return reject(400,"VALIDATION_ERROR");
        const body=await c.req.json().catch(()=>null);
        const name=typeof body?.name==="string"?body.name.trim():"";
        if(!body||Object.keys(body).length!==2||body.acceptSandboxOnly!==true||name.length<2||
           name.length>80||/[\u0000-\u001f\u007f]/u.test(name))return reject(400,"VALIDATION_ERROR");
        const ip=c.req.header("CF-Connecting-IP");
        if(!ip||!/^[0-9a-f:.]{3,45}$/i.test(ip))return reject(503,"UNAVAILABLE");
        if(!await new SqlAuthRateLimiter(db,key).consume("email_start",ip,"provisional-seller:"+digest))return reject(429,"RATE_LIMITED");
        const {rows}=await db.query<{shop:unknown}>("SELECT velnox_provisional_seller.enroll($1,$2) AS shop",[digest,name]);
        return rows[0]?.shop?ok({shop:rows[0].shop,balanceAvailable:false}):reject(401,"UNAUTHORIZED");
      }
      const passwords=deps.passwords?.(env)??provisionalPasswordHasher(env,db);
      const service=primary?new PrimaryMarketplaceAccounts(db,passwords,kdf.dummy):new ProvisionalBuyerAccounts(db,passwords,kdf.dummy);
      if(operation==="register"||operation==="login"){
        if(c.req.header("Authorization")||!/^application\/json(?:;|$)/i.test(c.req.header("Content-Type")??""))return reject(400,"VALIDATION_ERROR");
        const body=await c.req.json().catch(()=>null);
        const fields=operation==="register"?["email","name","password","turnstileToken"]:["email","password","turnstileToken"];
        if(!body||typeof body!=="object"||Array.isArray(body)||Object.keys(body).length!==fields.length||
           !fields.every(field=>typeof body[field]==="string"))return reject(400,"VALIDATION_ERROR");
        const email=body.email.trim().toLowerCase(),password=body.password;
        if(email.length>254||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||!password||password.length>128||
           (operation==="register"&&(Array.from(password).length<8||!/[A-Za-z]/.test(password)||!/[0-9]/.test(password)||!body.name.trim()||body.name.trim().length>100)))return reject(400,"VALIDATION_ERROR");
        const ip=c.req.header("CF-Connecting-IP");
        if(!ip||!/^[0-9a-f:.]{3,45}$/i.test(ip))return reject(503,"UNAVAILABLE");
        if(!await new SqlAuthRateLimiter(db,key).consume(operation==="register"?"email_start":"login",ip,"provisional:"+email))
          return reject(429,"RATE_LIMITED");
        const action=operation==="register"?(surface==="mobile"?"mobile_password_register":"password_register"):(surface==="mobile"?"mobile_password_login":"password_login");
        // The optional Siteverify remoteip is not forwarded from a second
        // service-bound Worker for canonical marketplace signups. A native WebView
        // and its HTTP client may use different network egress; the provider still
        // validates the actual one-time token, secret, exact hostname and action.
        // Keep the independent trusted gateway IP rate limiter above.
        const checked=deps.verify
          ? (await deps.verify(body.turnstileToken,env.TURNSTILE_SECRET_KEY,primary?undefined:ip,canonical,action)?{ok:true as const}:{ok:false as const,reason:"invalid_token" as const})
          : await verifyTurnstileDetailed(body.turnstileToken,env.TURNSTILE_SECRET_KEY,primary?undefined:ip,canonical,action);
        if(!checked.ok){
          // Stable, safe diagnostic class (never raw provider JSON, credential,
          // token, IP or email). Older mobile clients retain their 400/503 mapping.
          const unavailable=checked.reason==="configuration"||checked.reason==="provider_unavailable";
          const code=checked.reason==="configuration"?"TURNSTILE_NOT_CONFIGURED":checked.reason==="provider_unavailable"?"TURNSTILE_UNAVAILABLE":
            checked.reason==="expired_or_duplicate"?"TURNSTILE_EXPIRED":checked.reason==="hostname_mismatch"?"TURNSTILE_HOSTNAME_MISMATCH":
            checked.reason==="action_mismatch"?"TURNSTILE_ACTION_MISMATCH":"BOT_VERIFICATION_FAILED";
          return reject(unavailable?503:400,surface==="mobile"&&!unavailable?"BOT_VERIFICATION_FAILED":code,"diagnostic" in checked?checked.diagnostic:undefined);
        }
        if(operation==="register")return ok(await service.register({email,name:body.name,password}),202);
        const token=await service.login(surface,email,password);
        const user=token?await service.account(surface,token):null;
        if(!token||!user)return reject(401,"UNAUTHORIZED");
        return surface==="mobile"?ok({user,accessToken:token,tokenType:"Bearer",expiresIn:86400}):ok({user},200,{"Set-Cookie":cookie(token,86400)});
      }
      const submitted=surface==="mobile"?(c.req.header("Authorization")??"").match(/^Bearer ([0-9a-f]{64})$/)?.[1]??"":
        (c.req.header("Cookie")??"").split(";").map(v=>v.trim()).find(v=>v.startsWith(cookieName+"="))?.slice(cookieName.length+1)??"";
      const token=opaque.test(submitted)?submitted:"";
      if(operation==="session-summary"||operation==="revoke-other-sessions"){
        if(!primary||!(service instanceof PrimaryMarketplaceAccounts))return reject(503,"UNAVAILABLE");
        if(!token)return reject(401,"UNAUTHORIZED");
        const owner=c.req.header("X-Velnox-Session-Owner");
        if(!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(owner??""))return reject(400,"VALIDATION_ERROR");
        const revoke=operation==="revoke-other-sessions";
        let currentPassword:string|undefined;
        if(revoke){
          if(!/^application\/json(?:;|$)/i.test(c.req.header("Content-Type")??""))return reject(400,"VALIDATION_ERROR");
          const input=await c.req.json().catch(()=>null);
          if(!input||typeof input!=="object"||Array.isArray(input)||Object.keys(input).length!==1||typeof input.currentPassword!=="string"||!input.currentPassword||input.currentPassword.length>128)return reject(400,"VALIDATION_ERROR");
          currentPassword=input.currentPassword;
        }
        const account=await service.account(surface,token);
        if(!account)return reject(401,"UNAUTHORIZED");
        if(account.accountId!==owner)return reject(403,"FORBIDDEN");
        if(revoke){
          const ip=c.req.header("CF-Connecting-IP");
          if(!ip||!/^[0-9a-f:.]{3,45}$/i.test(ip))return reject(503,"UNAVAILABLE");
          if(!await new SqlAuthRateLimiter(db,key).consume("login",ip,"provisional:"+account.email))return reject(429,"RATE_LIMITED");
        }
        const result=await service.manageSessions(surface,token,owner!,revoke?"revoke-others":"read",currentPassword) as Record<string,unknown>|null;
        if(typeof result?.error==="string"){const map:Record<string,number>={UNAUTHORIZED:401,FORBIDDEN:403,INVALID_CURRENT_PASSWORD:400,VALIDATION_ERROR:400,CREDENTIAL_CHANGED:409};return reject(map[result.error]??503,map[result.error]?result.error:"UNAVAILABLE");}
        const keys=["webCount","mobileCount","sellerCount","otherCount",...(revoke?["revokedCount"]:[])];
        if(!result||result.owner!==owner||result.currentSurface!==surface||typeof result.currentExpiresAt!=="string"||!Number.isFinite(Date.parse(result.currentExpiresAt))||
           keys.some(k=>!Number.isSafeInteger(result[k])||Number(result[k])<0)||Number(result.webCount)+Number(result.mobileCount)+Number(result.sellerCount)!==Number(result.otherCount)+1)return reject(503,"UNAVAILABLE");
        return ok({owner,currentSurface:surface,currentExpiresAt:result.currentExpiresAt,...Object.fromEntries(keys.map(k=>[k,result[k]]))});
      }
      if(operation==="change-password"){
        if(!primary||!(service instanceof PrimaryMarketplaceAccounts))return reject(503,"UNAVAILABLE");
        if(!token)return reject(401,"UNAUTHORIZED");
        const owner=c.req.header("X-Velnox-Password-Owner");
        if(!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(owner??"")
          ||!/^application\/json(?:;|$)/i.test(c.req.header("Content-Type")??""))return reject(400,"VALIDATION_ERROR");
        const body=await c.req.json().catch(()=>null);
        if(!body||typeof body!=="object"||Array.isArray(body)||Object.keys(body).length!==2
         ||typeof body.currentPassword!=="string"||!body.currentPassword||body.currentPassword.length>128
         ||typeof body.newPassword!=="string"||body.newPassword.length>128||Array.from(body.newPassword).length<8
         ||!/[A-Za-z]/.test(body.newPassword)||!/[0-9]/.test(body.newPassword)||body.newPassword===body.currentPassword)return reject(400,"VALIDATION_ERROR");
        const user=await service.account(surface,token);
        if(!user)return reject(401,"UNAUTHORIZED");
        if(user.accountId!==owner)return reject(403,"FORBIDDEN");
        const ip=c.req.header("CF-Connecting-IP");
        if(!ip||!/^[0-9a-f:.]{3,45}$/i.test(ip))return reject(503,"UNAVAILABLE");
        if(!await new SqlAuthRateLimiter(db,key).consume("login",ip,"provisional:"+user.email))return reject(429,"RATE_LIMITED");
        const result=await service.changePassword(surface,token,owner!,body.currentPassword,body.newPassword) as {error?:string;owner?:string;changed?:boolean;reauthenticate?:boolean}|null;
        if(result?.error){const map:Record<string,number>={UNAUTHORIZED:401,FORBIDDEN:403,INVALID_CURRENT_PASSWORD:400,VALIDATION_ERROR:400,CREDENTIAL_CHANGED:409};return reject(map[result.error]??503,map[result.error]?result.error:"UNAVAILABLE");}
        if(result?.owner!==owner||result.changed!==true||result.reauthenticate!==true)return reject(503,"UNAVAILABLE");
        return ok({owner,changed:true,reauthenticate:true},200,surface==="web"?{"Set-Cookie":cookie("",0)}:{});
      }
      if(operation==="logout"){
        await service.logout(surface,token);
        return ok({},200,surface==="web"?{"Set-Cookie":cookie("",0)}:{});
      }
      const user=await service.account(surface,token);
      return user?ok({user}):reject(401,"UNAUTHORIZED");
    }catch{return reject(503,"UNAVAILABLE");}
  });
  return routes;
}
export const provisionalAuthRoutes=createProvisionalAuthRoutes();
