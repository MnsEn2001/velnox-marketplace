import {randomUUID} from "node:crypto";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { ProvisionalBuyerAccounts } from "../../workers/api/src/modules/identity/provisional-buyer.ts";
import { hashPassword, verifyPassword } from "../../workers/api/src/core/security/password.ts";
import {Hono} from "hono";
import {createProvisionalSellerPortal} from "../../workers/api/src/routes/provisional-seller-portal.ts";
import {provisionalSellerGateway} from "../../packages/shared/cloudflare/provisional-seller-gateway.mjs";
import {createPrimaryBuyerCartAddressRoutes} from "../../workers/api/src/routes/primary-buyer-cart-address.ts";
import {primaryBuyerGateway} from "../../packages/shared/cloudflare/primary-buyer-gateway.mjs";
import {createProvisionalAuthRoutes} from "../../workers/api/src/routes/provisional-auth.ts";
import {verifyTurnstileToken} from "../../workers/api/src/core/security/turnstile.ts";
import {provisionalAuthGateway} from "../../packages/shared/cloudflare/provisional-auth-gateway.mjs";
import type { Bindings } from "../../workers/api/src/types.ts";
import type { IDatabaseClient } from "../../workers/api/src/core/database/db-client.ts";

const require=createRequire(import.meta.url);
assert.equal(process.env.VELNOX_PROVISIONAL_DISPOSABLE,"1");
const port=Number(process.env.VELNOX_PROVISIONAL_PORT);
assert(Number.isSafeInteger(port)&&port>1024&&port<65536);
const pg=require(process.env.VELNOX_PROVISIONAL_PG_MODULE||"pg");
const client=new pg.Client({host:"127.0.0.1",port,user:"velnox_qa",database:"postgres",ssl:false});
await client.connect();
try{
  await client.query(readFileSync("database/clean-migrations/0001_identity.sql","utf8"));
  await client.query(readFileSync("database/clean-migrations/0010_identity_verification_limits.sql","utf8"));
  await client.query(readFileSync("database/clean-migrations/0024_provisional_buyer_accounts.sql","utf8"));
  await client.query(readFileSync("database/clean-migrations/0026_provisional_bcrypt12_kdf.sql","utf8"));
  await client.query(readFileSync("database/clean-migrations/0028_provisional_sandbox_seller.sql","utf8"));
  for(const migration of ["0002_marketplace_core.sql","0027_provisional_sandbox_boundary.sql","0029_provisional_sandbox_orders.sql","0030_provisional_test_credit_ledger.sql","0031_provisional_seller_portal_sessions.sql"]){
    await client.query(readFileSync("database/clean-migrations/"+migration,"utf8"));
  }
  const kdfArgs:unknown[][]=[];
  const db:IDatabaseClient={
    async query<T>(sql:string,params?:unknown[]){
      if(sql.startsWith("SELECT velnox_provisional_kdf.bcrypt12"))kdfArgs.push(params!);
      const result=await client.query(sql,params);
      return {rows:result.rows as T[],rowCount:result.rowCount??0};
    },
    async transaction(){throw new Error("Unexpected multi-statement transaction");},
  };
  const service=new ProvisionalBuyerAccounts(db,{hashPassword,verifyPassword});
  const email="synthetic@example.invalid",password="Synthetic!Pass1";
  await assert.rejects(service.register({email,name:"Buyer",password:"short"}));
  assert.deepEqual(await service.register({email,name:"Initial Buyer",password}),{accepted:true,emailVerified:false});
  assert.deepEqual(await service.register({email,name:"Reserved Attempt",password:"Different!Pass1"}),{accepted:true,emailVerified:false});
  assert.equal(await service.login("web",email,"Different!Pass1"),null);
  const web=await service.login("web",email,password);
  const mobile=await service.login("mobile",email,password);
  assert(web&&mobile&&web!==mobile);
  assert.equal(await service.account("mobile",web),null);
  assert.equal(await service.account("web",mobile),null);
  const before=await service.account("web",web);
  assert.equal(before?.name,"Initial Buyer");
  assert.equal(before?.emailVerified,false);
  assert.equal(before?.scope,"provisional-browse");
  assert.equal((await client.query("SELECT count(*)::int AS n FROM public.users")).rows[0].n,0);
  assert.equal((await client.query("SELECT count(*)::int AS n FROM public.auth_identities")).rows[0].n,0);
  // The provisional email does not reserve or link the separate verified identity namespace.
  await client.query("INSERT INTO public.users(email) VALUES($1)",[email]);
  await service.logout("mobile",web);
  assert(await service.account("web",web));
  await service.logout("mobile",mobile);
  assert.equal(await service.account("mobile",mobile),null);
  await client.query("UPDATE velnox_provisional.accounts SET expires_at=now()-interval '1 minute'");
  assert.equal(await service.account("web",web),null);
  await service.register({email,name:"New Buyer",password:"Different!Pass1"});
  const replacement=await service.login("web",email,"Different!Pass1");
  assert(replacement);
  const after=await service.account("web",replacement);
  assert(after&&after.accountId!==before?.accountId);
  assert.equal(await service.account("web",web),null);
  assert.equal(await service.login("web",email,password),null);
  const app=new Hono();
  app.route("/api/provisional-auth",createProvisionalAuthRoutes({db:()=>db,verify:(token,key,ip,host,action)=>
    verifyTurnstileToken(token,key,ip,host,action,async (_url,options)=>{
      const payload=options?.body as URLSearchParams;
      return Response.json({success:true,hostname:"velshop.pages.dev",action:payload.get("response")});
    })
  }));
  app.route("/api/provisional-seller",createProvisionalSellerPortal({db:()=>db,
    verify:(token,key,ip,host,action)=>verifyTurnstileToken(token,key,ip,host,action,async (_url,options)=>{
      const payload=options?.body as URLSearchParams;
      const challenge=payload.get("response");
      return Response.json({success:true,hostname:challenge==="seller-login"?"velseller.pages.dev":"velshop.pages.dev",action:"password_login"});
    })
  }));
  const canon="https://velshop.pages.dev";
  const webEnv:Bindings={ENVIRONMENT:"test",AUTH_PROVISIONAL_SIGNUP_ENABLED:"0",DATABASE_URL:"unused-local-injected",AUTH_PROVISIONAL_DATABASE_URL:"unused-local-injected",
    AUTH_RATE_LIMIT_KEY:"synthetic-rate-limit-key-at-least-32-characters",TURNSTILE_SECRET_KEY:"synthetic-challenge-key"};
  const call=(surface:string,op:string,body?:unknown,headers:Record<string,string>={},site=canon)=>{
    const read=op==="status"||op==="me"||op==="seller";
    return provisionalAuthGateway({request:new Request(site+"/api/"+surface+"/provisional/"+op,{
      method:read?"GET":"POST",headers:{"CF-Connecting-IP":"192.0.2.123",
        ...(surface==="auth"?{Origin:site}:{}),...(body?{"Content-Type":"application/json"}:{}),...headers},
      body:body?JSON.stringify(body):undefined}),env:{VELNOX_API:{fetch:request=>app.fetch(request,webEnv)}}});
  };
  assert.equal((await call("auth","status")).status,503);
  webEnv.AUTH_PROVISIONAL_SIGNUP_ENABLED="1";
  assert.equal((await call("auth","status",undefined,{},"https://untrusted.example.invalid")).status,404);
  assert.deepEqual((await (await call("auth","status")).json()).data,{enabled:true,turnstileRequired:true});
  assert.equal((await call("mobile-auth","status",undefined,{Origin:canon})).status,403);
  const apiEmail="route@example.invalid",apiPass="DemoPassword123";
  const wrongChallenge=await call("auth","register",{email:apiEmail,password:apiPass,name:"Route Buyer",turnstileToken:"mobile_password_register"});
  assert.equal(wrongChallenge.status,400);
  assert.equal((await wrongChallenge.json()).error.code,"BOT_VERIFICATION_FAILED");
  const invalidFields=await call("auth","register",{email:apiEmail,password:"short",name:"Route Buyer",turnstileToken:"password_register"});
  assert.equal(invalidFields.status,400);
  assert.equal((await invalidFields.json()).error.code,"VALIDATION_ERROR");
  assert.equal((await call("auth","register",{email:apiEmail,password:apiPass,name:"Route Buyer",turnstileToken:"password_register"})).status,202);
  const webLogin=await call("auth","login",{email:apiEmail,password:apiPass,turnstileToken:"password_login"});
  assert.equal(webLogin.status,200);
  const webCookie=webLogin.headers.get("Set-Cookie")!.split(";")[0]!;
  assert.equal((await webLogin.json()).data.accessToken,undefined);
  assert.equal((await call("auth","me",undefined,{Cookie:webCookie})).status,200);
  assert.equal((await call("mobile-auth","me",undefined,{Cookie:webCookie})).status,403);
  const mobileLogin=await call("mobile-auth","login",{email:apiEmail,password:apiPass,turnstileToken:"mobile_password_login"});
  assert.equal(mobileLogin.status,200);
  assert.equal(mobileLogin.headers.get("Set-Cookie"),null);
  const {accessToken,expiresIn}= (await mobileLogin.json()).data;
  assert.match(accessToken,/^[a-f0-9]{64}$/);
  assert.equal(expiresIn,86400);
  const bearer={Authorization:"Bearer "+accessToken};
  assert.equal((await call("mobile-auth","me",undefined,bearer)).status,200);
  assert.equal((await call("auth","me",undefined,bearer)).status,403);
  assert.equal((await call("mobile-auth","logout",undefined,bearer)).status,200);
  assert.equal((await call("mobile-auth","me",undefined,bearer)).status,401);
  assert.equal((await call("auth","me",undefined,{Cookie:webCookie})).status,200);
  const ownerHeaders={Cookie:webCookie};
  assert.equal((await call("auth","seller",undefined,ownerHeaders)).status,404);
  webEnv.AUTH_PROVISIONAL_SELLER_SANDBOX="1";
  assert.equal((await call("auth","seller")).status,401);
  assert.deepEqual((await (await call("auth","seller",undefined,ownerHeaders)).json()).data,{shop:null,balanceAvailable:false,balance:null});
  assert.equal((await call("auth","seller-enroll",{name:"Demo Thai Shop",acceptSandboxOnly:false},ownerHeaders)).status,400);
  assert.equal((await call("mobile-auth","seller",undefined,bearer)).status,404);
  const enrollment=await call("auth","seller-enroll",{name:"Demo Thai Shop",acceptSandboxOnly:true},ownerHeaders);
  assert.equal(enrollment.status,200);
  const shop=(await enrollment.json()).data.shop;
  assert.equal(shop.name,"Demo Thai Shop");
  assert.equal(shop.sandboxOnly,true);
  const duplicate=await call("auth","seller-enroll",{name:"Should Not Rename",acceptSandboxOnly:true},ownerHeaders);
  assert.equal((await duplicate.json()).data.shop.id,shop.id);
  assert.equal((await (await call("auth","seller",undefined,ownerHeaders)).json()).data.shop.name,"Demo Thai Shop");
  const secondToken=await service.login("web",email,"Different!Pass1");
  assert(secondToken);
  const secondHeaders={Cookie:"velnox_provisional="+secondToken};
  assert.deepEqual((await (await call("auth","seller",undefined,secondHeaders)).json()).data,{shop:null,balanceAvailable:false,balance:null});
  const balance=async(headers:Record<string,string>)=>(await (await call("auth","seller",undefined,headers)).json()).data.balance;
  assert.deepEqual(await balance(ownerHeaders),{currency:"THB",testOnly:true,withdrawable:false,totalSatang:"0"});
  const publicOwner=randomUUID(),publicSeller=randomUUID(),publicShop=randomUUID(),category=randomUUID(),product=randomUUID(),rate=randomUUID();
  await client.query("INSERT INTO public.users(id,email) VALUES($1,'catalog-supplier@example.invalid')",[publicOwner]);
  await client.query("INSERT INTO public.sellers(id,user_id,business_name,business_type,verification_status) VALUES($1,$2,'Catalog','individual','verified')",[publicSeller,publicOwner]);
  await client.query("INSERT INTO public.shops(id,seller_id,name,slug) VALUES($1,$2,'Catalog',$1::uuid::text)",[publicShop,publicSeller]);
  await client.query("INSERT INTO public.categories(id,name,slug) VALUES($1,'Catalog',$1::uuid::text)",[category]);
  await client.query("INSERT INTO public.products(id,shop_id,category_id,name,slug,price,status,total_quantity) VALUES($1,$2,$3,'Catalog',$1::uuid::text,10111,'published',75)",[product,publicShop,category]);
  await client.query("INSERT INTO velnox_sandbox.product_test_inventory(product_id,test_units,enabled) VALUES($1,7,true)",[product]);
  await client.query("INSERT INTO velnox_sandbox.delivery_rates(id,shop_id,postal_prefix,carrier_label,service_label,fee_satang,enabled) VALUES($1,$2,'10','Sandbox','Test',500,true)",[rate,publicShop]);
  const createOrder=async()=>{
    const quote=randomUUID(),order=randomUUID(),tag=order.replaceAll("-","");
    const session="cs_test_"+tag,event="evt_"+tag,intent="pi_"+tag;
    await client.query(`INSERT INTO velnox_sandbox.checkout_quotes
      (id,lease_id,cart_revision,product_id,shop_id,quantity,unit_satang,rate_id,postal_code,carrier_label,service_label,shipping_satang,amount_satang)
      VALUES($1,$2,$3,$4,$5,1,10111,$6,'10100','Sandbox','Test',500,10600)`,[quote,after.accountId,randomUUID(),product,publicShop,rate]);
    await client.query("INSERT INTO velnox_sandbox.checkout_orders(id,quote_id,lease_id) VALUES($1,$2,$3)",[order,quote,after.accountId]);
    await client.query("UPDATE velnox_sandbox.checkout_orders SET stripe_session_id=$2,status='open' WHERE id=$1",[order,session]);
    await client.query("INSERT INTO velnox_sandbox.checkout_events(id,order_id,stripe_session_id,event_type) VALUES($1,$2,$3,'checkout.session.completed')",[event,order,session]);
    return {order,session,event,intent};
  };
  const markPaid=(o:Awaited<ReturnType<typeof createOrder>>)=>client.query("UPDATE velnox_sandbox.checkout_orders SET status='paid',stripe_payment_intent_id=$2 WHERE id=$1",[o.order,o.intent]);
  const credit=async(o:Awaited<ReturnType<typeof createOrder>>,amount=10600)=>(await client.query(
    "SELECT velnox_provisional_seller.record_test_credit($1,$2,$3,$4,$5) AS created",[o.order,o.event,o.session,o.intent,amount])).rows[0].created;
  const unallocated=await createOrder();
  await markPaid(unallocated);
  assert.equal(await credit(unallocated),false);
  await client.query("INSERT INTO velnox_provisional_seller.inventory_allocations(product_id,shop_id,enabled) VALUES($1,$2,true)",[product,shop.id]);
  assert.equal(await credit(unallocated),false,"late allocation cannot credit an old order");
  const allocated=await createOrder();
  await assert.rejects(credit(allocated),{code:"22023"});
  await markPaid(allocated);
  await assert.rejects(credit(allocated,10601),{code:"22023"});
  await assert.rejects(credit({...allocated,session:"cs_live_wrong"}),{code:"22023"});
  await client.query("UPDATE velnox_provisional_seller.inventory_allocations SET enabled=false WHERE product_id=$1",[product]);
  assert.equal(await credit(allocated),true);
  assert.equal(await credit(allocated),false,"duplicate must not append");
  assert.deepEqual(await balance(ownerHeaders),{currency:"THB",testOnly:true,withdrawable:false,totalSatang:"10111"});
  assert.equal(await balance(secondHeaders),null);
  await assert.rejects(client.query("DELETE FROM velnox_provisional_seller.test_credits"),{code:"55000"});
  assert.equal((await client.query("SELECT total_quantity FROM public.products WHERE id=$1",[product])).rows[0].total_quantity,75);
  const sellerOrigin="https://velseller.pages.dev";
  const sellerCall=(op:string,body?:unknown,headers:Record<string,string>={},site=sellerOrigin)=>{
    const read=op==="status"||op==="me";
    return provisionalSellerGateway({request:new Request(site+"/api/auth/provisional-seller/"+op,{
      method:read?"GET":"POST",headers:{"CF-Connecting-IP":"192.0.2.124",Origin:site,
        ...(body?{"Content-Type":"application/json"}:{}),...headers},
      body:body?JSON.stringify(body):undefined}),env:{VELNOX_API:{fetch:request=>app.fetch(request,webEnv)}}});
  };
  assert.equal((await sellerCall("status")).status,503);
  webEnv.AUTH_PROVISIONAL_SELLER_WEB="1";
  assert.deepEqual((await (await sellerCall("status")).json()).data,{enabled:true,turnstileRequired:true});
  assert.equal((await sellerCall("me",undefined,ownerHeaders)).status,401);
  const sellerBody={email:apiEmail,password:apiPass,turnstileToken:"seller-login"};
  assert.equal((await sellerCall("login",sellerBody,{},canon)).status,404);
  assert.equal((await sellerCall("login",{...sellerBody,turnstileToken:"wrong-host"})).status,400);
  assert.equal((await sellerCall("login",{...sellerBody,email,password:"Different!Pass1"})).status,401);
  const sellerLogin=await sellerCall("login",sellerBody);
  assert.equal(sellerLogin.status,200);
  const sellerCookie=sellerLogin.headers.get("Set-Cookie")!.split(";")[0]!;
  assert.match(sellerCookie,/^velnox_provisional_seller=[0-9a-f]{64}$/);
  assert.equal((await sellerLogin.json()).data.balance.totalSatang,"10111");
  assert.equal((await sellerCall("me",undefined,{Cookie:sellerCookie})).status,200);
  assert.equal((await call("auth","me",undefined,{Cookie:sellerCookie})).status,401);
  assert.equal((await sellerCall("logout",undefined,{Cookie:sellerCookie})).status,200);
  assert.equal((await sellerCall("me",undefined,{Cookie:sellerCookie})).status,401);
  assert.equal((await call("auth","me",undefined,ownerHeaders)).status,200);
  console.log("PASS canonical VelSeller separately-scoped login, hostname-bound challenge, own scoped credit, no buyer-cookie or role exposure");
  console.log("PASS allocated paid test receipts credit merchandise once; unknown, late, cross-tenant and mutable credits denied");
  assert.equal((await client.query("SELECT count(*)::int AS n FROM velnox_provisional_seller.shops")).rows[0].n,1);
  assert.equal((await client.query("SELECT count(*)::int AS n FROM public.users WHERE role<>'customer'")).rows[0].n,0);
  await client.query("UPDATE velnox_provisional.accounts SET expires_at=now()-interval '1 second' WHERE email=$1",[apiEmail]);
  assert.equal((await call("auth","seller",undefined,ownerHeaders)).status,401);
  await service.register({email:apiEmail,name:"Reclaimed Buyer",password:apiPass});
  const successor=await service.login("web",apiEmail,apiPass);
  assert(successor);
  assert.deepEqual((await (await call("auth","seller",undefined,{Cookie:"velnox_provisional="+successor})).json()).data,{shop:null,balanceAvailable:false,balance:null});
  console.log("PASS sandbox-only enrollment, idempotent same-lease ownership, tenant/surface isolation, no live roles, no inherited shop after expiry");
  assert.match((await call("auth","logout",undefined,{Cookie:webCookie})).headers.get("Set-Cookie")!,/Max-Age=0/);
  for(let i=0;i<7;i++) await call("auth","login",{email:apiEmail,password:apiPass,turnstileToken:"wrong_action"});
  assert.equal((await call("mobile-auth","login",{email:apiEmail,password:apiPass,turnstileToken:"mobile_password_login"})).status,429);
  const nativeEmail="bcrypt@example.invalid",nativePassword="Separate!Password2";
  webEnv.ENVIRONMENT="production";
  webEnv.AUTH_PROVISIONAL_KDF_MODE="pgcrypto-bcrypt12";
  webEnv.AUTH_PROVISIONAL_PASSWORD_PEPPER="ab".repeat(32);
  assert.equal((await call("mobile-auth","status")).status,200);
  assert.equal((await call("mobile-auth","register",{email:nativeEmail,name:"Bcrypt Buyer",password:nativePassword,turnstileToken:"mobile_password_register"})).status,202);
  const stored=(await client.query("SELECT password_hash FROM velnox_provisional.accounts WHERE email=$1",[nativeEmail])).rows[0].password_hash;
  assert.match(stored,/^\$velnox-bcrypt12-hmac-v1\$\$2a\$12\$/);
  assert.equal((await call("mobile-auth","login",{email:nativeEmail,password:"Wrong!Password2",turnstileToken:"mobile_password_login"})).status,401);
  assert.equal((await call("mobile-auth","login",{email:"never-claimed@example.invalid",password:nativePassword,turnstileToken:"mobile_password_login"})).status,401);
  assert.equal((await call("mobile-auth","login",{email:nativeEmail,password:nativePassword,turnstileToken:"mobile_password_login"})).status,200);
  assert(kdfArgs.length>=4);
  for(const params of kdfArgs){
    assert.match(String(params[0]),/^[0-9a-f]{64}$/);
    assert(!params.includes(nativePassword));
  }
  webEnv.AUTH_PROVISIONAL_PASSWORD_PEPPER=undefined;
  assert.equal((await call("mobile-auth","status")).status,503);
  const guard=new pg.Client({host:"127.0.0.1",port,user:"velnox_qa",database:"postgres",ssl:false});
  await guard.connect();
  try{
    await guard.query("SELECT pg_advisory_lock(7186061,i) FROM generate_series(1,4) i");
    await assert.rejects(client.query("SELECT velnox_provisional_kdf.bcrypt12($1,NULL)",["aa".repeat(32)]),{code:"55P03"});
  }finally{await guard.end();}
  await client.query("CREATE ROLE provisional_kdf_exec");
  await client.query("SET ROLE provisional_kdf_exec");
  try{
    await assert.rejects(client.query("SELECT velnox_provisional_kdf.bcrypt12($1,NULL)",["aa".repeat(32)]),{code:"42501"});
  }finally{await client.query("RESET ROLE");}
  await client.query("GRANT USAGE ON SCHEMA velnox_provisional_kdf TO provisional_kdf_exec");
  await client.query("GRANT EXECUTE ON FUNCTION velnox_provisional_kdf.bcrypt12(text,text) TO provisional_kdf_exec");
  await client.query("SET ROLE provisional_kdf_exec");
  try{
    const generated=await client.query("SELECT velnox_provisional_kdf.bcrypt12($1,NULL) AS hash",["aa".repeat(32)]);
    assert.match(generated.rows[0].hash,/^\$2a\$12\$/);
    await assert.rejects(client.query("SELECT * FROM velnox_provisional.accounts"),{code:"42501"});
    await assert.rejects(client.query("SELECT velnox_provisional_kdf.bcrypt12($1,$2)",["aa".repeat(32),"$2a$04$"+".".repeat(53)]),{code:"22023"});
  }finally{await client.query("RESET ROLE");}
  console.log("PASS bcrypt12 transport: real pgcrypto, unknown dummy, prehash-only parameters, four-slot capacity and EXECUTE-only KDF role");
  for(const migration of ["0003_commerce_core.sql","0011_buyer_shipping.sql","0016_sandbox_checkout.sql","0025_sandbox_seller_credits.sql","0033_primary_marketplace_accounts.sql","0035_primary_seller_test_balance.sql","0036_primary_buyer_cart_address.sql"])await client.query(readFileSync("database/clean-migrations/"+migration,"utf8"));
  webEnv.AUTH_PRIMARY_MARKETPLACE_ENABLED="1";
  webEnv.AUTH_PROVISIONAL_PASSWORD_PEPPER="ab".repeat(32);
  const primaryEmail="primary-marketplace@example.invalid",primaryPass="PrimaryPass8";
  assert.equal((await call("auth","status")).status,200);
  const register=await call("auth","register",{email:primaryEmail,name:"Primary Buyer",password:primaryPass,turnstileToken:"password_register"});
  assert.equal(register.status,202);
  const primaryRecord=(await client.query("SELECT id,role,email_verified_at,password_hash FROM public.users WHERE email=$1",[primaryEmail])).rows[0];
  assert(primaryRecord);assert.equal(primaryRecord.role,"customer");assert.equal(primaryRecord.email_verified_at,null);assert.equal(primaryRecord.password_hash,null);
  assert.equal((await client.query("SELECT count(*)::int AS n FROM velnox_provisional.accounts WHERE email=$1",[primaryEmail])).rows[0].n,0);
  assert.equal((await call("auth","register",{email:primaryEmail,name:"Takeover Attempt",password:"AttackerPass1",turnstileToken:"password_register"})).status,202);
  const primaryLogin=await call("auth","login",{email:primaryEmail,password:primaryPass,turnstileToken:"password_login"});
  assert.equal(primaryLogin.status,200);
  const primaryCookie=primaryLogin.headers.get("Set-Cookie")!.split(";")[0]!;
  assert.equal((await primaryLogin.json()).data.user.accountId,primaryRecord.id);
  const primaryMobile=await call("mobile-auth","login",{email:primaryEmail,password:primaryPass,turnstileToken:"mobile_password_login"});
  assert.equal(primaryMobile.status,200);
  const nativePrimary=(await primaryMobile.json()).data;
  assert.equal(nativePrimary.user.accountId,primaryRecord.id);
  assert.equal((await call("mobile-auth","me",undefined,{Authorization:"Bearer "+nativePrimary.accessToken})).status,200);
  const primaryHeaders={Cookie:primaryCookie,"X-Velnox-Commerce-Owner":primaryRecord.id};
  assert.equal((await call("auth","seller-enroll",{name:"Primary Shop",acceptSandboxOnly:true},primaryHeaders)).status,400);
  const realShopResponse=await call("auth","seller-enroll",{name:"Primary Shop",acceptPaymentTestOnly:true},primaryHeaders);
  assert.equal(realShopResponse.status,200);
  const realShop=(await realShopResponse.json()).data.shop;
  assert.equal(realShop.verificationStatus,"unverified");
  assert.equal((await client.query("SELECT count(*)::int AS n FROM public.shops s JOIN public.sellers e ON e.id=s.seller_id WHERE s.id=$1 AND e.user_id=$2",[realShop.id,primaryRecord.id])).rows[0].n,1);
  assert.equal((await client.query("SELECT count(*)::int AS n FROM velnox_provisional_seller.shops WHERE name='Primary Shop'")).rows[0].n,0);
  assert.equal((await call("auth","seller-enroll",{name:"Do Not Rename",acceptPaymentTestOnly:true},primaryHeaders)).status,200);
  const primaryShopRead=await call("auth","seller",undefined,primaryHeaders);
  assert.equal((await primaryShopRead.json()).data.shop.name,"Primary Shop");
  // Auth origin isolation continues to hold with the canonical ID.
  assert.equal((await call("mobile-auth","me",undefined,primaryHeaders)).status,403);
  assert.equal((await call("auth","me",undefined,{Authorization:"Bearer "+nativePrimary.accessToken})).status,403);
  const sellerPrimary=await sellerCall("login",{email:primaryEmail,password:primaryPass,turnstileToken:"seller-login"});
  assert.equal(sellerPrimary.status,200);
  const primarySellerData=(await sellerPrimary.json()).data;
  assert.equal(primarySellerData.shop.id,realShop.id);
  assert.deepEqual(primarySellerData.balance,{currency:"THB",testOnly:true,withdrawable:false,totalSatang:"0"});
  const sellerPrimaryCookie=sellerPrimary.headers.get("Set-Cookie")!.split(";")[0]!;
  assert.equal((await sellerCall("me",undefined,{Cookie:sellerPrimaryCookie})).status,200);
  assert.equal((await call("auth","me",undefined,{Cookie:sellerPrimaryCookie})).status,401);
  await client.query("UPDATE public.users SET status='suspended' WHERE id=$1",[primaryRecord.id]);
  assert.equal((await call("auth","me",undefined,primaryHeaders)).status,401);
  assert.equal((await sellerCall("me",undefined,{Cookie:sellerPrimaryCookie})).status,401);
  await client.query("UPDATE public.users SET status='active' WHERE id=$1",[primaryRecord.id]);
  // An existing verified or admin email is never claimed by these functions.
  await client.query("INSERT INTO public.users(email,name,role,email_verified_at) VALUES('existing-admin@example.invalid','Admin','center_admin',now())");
  const fake="$velnox-bcrypt12-hmac-v1$"+(await client.query("SELECT velnox_provisional_kdf.bcrypt12($1,NULL) AS hash",["cd".repeat(32)])).rows[0].hash;
  assert.equal((await client.query("SELECT velnox_marketplace_auth.register_buyer($1,$2,$3) AS id",["existing-admin@example.invalid","Attacker",fake])).rows[0].id,null);
  assert.equal((await client.query("SELECT velnox_marketplace_auth.register_buyer($1,$2,$3) AS id",[nativeEmail,"Cannot claim existing provisional",fake])).rows[0].id,null);
  await client.query("CREATE ROLE primary_marketplace_runtime_test");
  await client.query("GRANT USAGE ON SCHEMA velnox_marketplace_auth TO primary_marketplace_runtime_test");
  await client.query("GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA velnox_marketplace_auth TO primary_marketplace_runtime_test");
  await client.query("SET ROLE primary_marketplace_runtime_test");
  try{
    await assert.rejects(client.query("SELECT * FROM public.users"),{code:"42501"});
    await assert.rejects(client.query("UPDATE public.users SET role='owner'"),{code:"42501"});
    await assert.rejects(client.query("SELECT * FROM velnox_marketplace_auth.credentials"),{code:"42501"});
    assert.equal((await client.query("SELECT * FROM velnox_marketplace_auth.password_lookup($1)",["existing-admin@example.invalid"])).rows.length,0);
  }finally{await client.query("RESET ROLE");}
  const primaryCommerceApp=new Hono();
  primaryCommerceApp.route("/api/primary-buyer",createPrimaryBuyerCartAddressRoutes({database:()=>db}));
  webEnv.PRIMARY_BUYER_CART_ADDRESS_ENABLED="1";
  const commerce=(surface:string,path:string,method:string,body?:unknown,h:Record<string,string>={})=>primaryBuyerGateway({
    request:new Request(canon+"/api/"+surface+"/provisional/commerce/"+path,{method,headers:{...(surface==="auth"?{Origin:canon}:{}),...(body?{"Content-Type":"application/json"}:{}),...h},body:body?JSON.stringify(body):undefined}),
    env:{VELNOX_API:{fetch:request=>primaryCommerceApp.fetch(request,webEnv)}}
  });
  assert.equal((await commerce("auth","addresses","GET")).status,401);
  const addrResponse=await commerce("auth","addresses/create","POST",{label:"Home",recipientName:"Local synthetic",phone:"0800000000",line1:"Local only",province:"Bangkok",postalCode:"10110"},primaryHeaders);
  assert.equal(addrResponse.status,201);
  const addr=(await addrResponse.json()).data.item;
  assert.equal((await client.query("SELECT user_id FROM public.addresses WHERE id=$1",[addr.id])).rows[0].user_id,primaryRecord.id);
  const mobileHeaders={Authorization:"Bearer "+nativePrimary.accessToken,"X-Velnox-Commerce-Owner":primaryRecord.id};
  const nativeAddr=await commerce("mobile-auth","addresses","GET",undefined,mobileHeaders);
  assert.equal((await nativeAddr.json()).data.items[0].id,addr.id);
  assert.equal((await commerce("auth","addresses","GET",undefined,{Cookie:sellerPrimaryCookie})).status,401);
  const itemResponse=await commerce("mobile-auth","cart/add","POST",{productId:product,quantity:2},mobileHeaders);
  assert.equal(itemResponse.status,200);
  const item=(await itemResponse.json()).data;
  assert.equal(item.testOnly,false);
  const cartRead=await commerce("auth","cart","GET",undefined,primaryHeaders);
  assert.equal((await cartRead.json()).data.items[0].quantity,2);
  assert.equal((await client.query("SELECT c.user_id FROM public.cart_items ci JOIN public.carts c ON c.id=ci.cart_id WHERE ci.id=$1",[item.id])).rows[0].user_id,primaryRecord.id);
  assert.equal((await commerce("auth","cart/item/"+item.id,"PUT",{quantity:3},primaryHeaders)).status,200);
  assert.equal((await commerce("mobile-auth","cart/item/"+item.id,"DELETE",undefined,mobileHeaders)).status,200);
  assert.equal((await commerce("auth","addresses/"+addr.id,"DELETE",undefined,primaryHeaders)).status,200);
  assert.equal((await commerce("auth","addresses","GET",undefined,{Cookie:primaryCookie,Origin:"https://evil.invalid"})).status,403);
  const otherToken="7".repeat(64),otherHash=await (await import("../../workers/api/src/core/security/password.ts")).hashToken(otherToken);
  const otherUser=(await client.query("SELECT velnox_marketplace_auth.register_buyer($1,$2,$3) AS id",["other-marketplace@example.invalid","Other",fake])).rows[0].id;
  await client.query("SELECT velnox_marketplace_auth.issue_session($1,$2,$3,'web')",[otherUser,fake,otherHash]);
  const digest=await (await import("../../workers/api/src/core/security/password.ts")).hashToken(primaryCookie.split("=")[1]!);
  assert.equal((await client.query("SELECT velnox_marketplace_auth.buyer_cart($1,$2,'web','marketplace') AS data",[digest,otherUser])).rows[0].data,null);
  console.log("PASS primary cart/addresses: normal records, shared mobile/web ownership, seller token/cross-origin and actor substitution denied");
  console.log("PASS primary marketplace: canonical users and shops, same web/mobile ID, separate seller session, no duplicate claim/privilege escalation");
  console.log("PASS canonical Pages -> Hono -> PostgreSQL auth: flag, same-origin cookie, native-only token, challenge actions, durable shared limits");
  console.log("PASS provisional PBKDF2 + real PostgreSQL: password floor, duplicate isolation, web/mobile sessions, logout, reclaim, no verified identity writes");
}finally{await client.end();}
