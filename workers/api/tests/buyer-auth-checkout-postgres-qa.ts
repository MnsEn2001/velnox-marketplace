// Isolated HTTP auth -> real PostgreSQL -> buyer shipping/checkout service QA.
// Production routes remain unchanged. Every outbound HTTP call is blocked or
// explicitly substituted for deterministic local Turnstile/Stripe fixtures.
import {test,mock,expect} from "bun:test";
import assert from "node:assert/strict";
import {readdirSync,readFileSync} from "node:fs";
import {createRequire} from "node:module";
import type {IDatabaseClient} from "../src/core/database/db-client.js";
import type {Bindings} from "../src/types.js";
import {createHmac} from "node:crypto";
assert.equal(process.env.VELNOX_QA_DISPOSABLE_CLUSTER,"1");
const port=Number(process.env.VELNOX_QA_LOCAL_PG_PORT);
assert(Number.isInteger(port)&&port>1024&&port<65536);
const require=createRequire(import.meta.url),{Pool}=require(process.env.VELNOX_QA_PG_MODULE!);
const pool=new Pool({host:"127.0.0.1",port,user:"velnox_qa",database:"postgres",ssl:false});
const qaPool=new Pool({host:"127.0.0.1",port,user:"velnox_buyer_http_qa",database:"postgres",ssl:false});
function adapter(conn:any,connectionPool:any=pool):IDatabaseClient{return {
 async query<T>(sql:string,params?:unknown[]){const r=await conn.query(sql,params);return {rows:r.rows as T[],rowCount:r.rowCount??r.rows.length};},
 async transaction<T>(cb:(db:IDatabaseClient)=>Promise<T>){const c=await connectionPool.connect();try{await c.query("BEGIN");const v=await cb(adapter(c,connectionPool));await c.query("COMMIT");return v;}catch(e){await c.query("ROLLBACK");throw e;}finally{c.release();}}
};}
const db=adapter(qaPool,qaPool),dbUrl="postgresql://velnox_buyer_http_qa@127.0.0.1:"+port+"/postgres";
const email="buyer-http-fixture@example.invalid",password="Buyer-HTTP-fixture-only-123",marker="f".repeat(64);
const env:Bindings={ENVIRONMENT:"qa",DATABASE_URL:dbUrl,JWT_SECRET:"local-fixture-jwt-"+crypto.randomUUID(),AUTH_RATE_LIMIT_KEY:"local-fixture-rate-"+crypto.randomUUID(),AUTH_PASSWORD_ENABLED:"1",AUTH_PASSWORD_KDF_MODE:"native",AUTH_PASSWORD_KDF_RUNTIME_VERIFIED:"1",AUTH_QA_PASSWORD_SIGNUP:"1",AUTH_QA_DB_MARKER:marker,AUTH_QA_EMAIL:email,TURNSTILE_SECRET_KEY:"local-fixture-turnstile-not-a-real-key"};
const site="https://velshop.pages.dev";
const issued=new Map<string,{action:string;hostname:string}>();
const issue=(action:string,hostname="velshop.pages.dev")=>{const token="local-synthetic-"+crypto.randomUUID();issued.set(token,{action,hostname});return token;};
const originalFetch=globalThis.fetch;
let fixtures=0;
globalThis.fetch=(async(input:RequestInfo|URL,init?:RequestInit)=>{
 if(String(input)!=="https://challenges.cloudflare.com/turnstile/v0/siteverify")throw Error("No outbound access in isolated QA");
 assert.equal(init?.method,"POST");const data=new URLSearchParams(String(init?.body));
 assert.equal(data.get("secret"),env.TURNSTILE_SECRET_KEY);const token=data.get("response")||"",issuedToken=issued.get(token);
 issued.delete(token);fixtures++;
 return Response.json(issuedToken?{success:true,...issuedToken}:{success:false});
}) as typeof fetch;
mock.module("../src/core/database/db-client.js",()=>({
 createNeonClient:(url:string)=>{assert.equal(url,dbUrl);return db;},
 isNeonProductionUrl:()=>false,
}));
test("actual Pages auth gateway/Hono/isolated PostgreSQL; authenticated buyer-owned checkout, fixture Stripe signed events",async()=>{
 const {app}=await import("../src/app.js");
 const {Hono}=await import("hono");
 const {createBuyerQaCheckoutRoutes}=await import("../src/routes/buyer-qa-checkout.js");
 const {StripeSandboxClient}=await import("../src/modules/finance/stripe-sandbox-gateway.js");
 const {buyerQaCheckoutGateway}=await import("../../../packages/shared/cloudflare/buyer-qa-checkout-gateway.mjs");
 // @ts-ignore source MJS gateway does not declare TS types; runtime exercised directly.
 const {identityGateway}=await import("../../../packages/shared/cloudflare/identity-gateway.mjs");
 const cookieJar=new Map<string,string>();
 const call=async(route:string,body?:unknown,extras?:{origin?:string;cookie?:boolean})=>{
   const headers:Record<string,string>={"Origin":extras?.origin??site,"CF-Connecting-IP":"198.51.100.42"};
   if(extras?.cookie!==false)headers.Cookie=[...cookieJar].map(([k,v])=>k+"="+v).join("; ");
   if(body!==undefined)headers["Content-Type"]="application/json";
   const request=new Request(site+"/api/auth/"+route,{method:body===undefined?"GET":"POST",headers,body:body===undefined?undefined:JSON.stringify(body)});
   const response=await identityGateway({request,env:{VELNOX_API:{fetch:(req:Request)=>app.fetch(req,env)}}});
   for(const cookie of response.headers.getSetCookie()){
     assert(cookie.includes("HttpOnly")&&cookie.includes("Secure")&&cookie.includes("SameSite=Lax")&&!cookie.includes("Domain="));
     const pair=cookie.split(";")[0]!,eq=pair.indexOf("="),k=pair.slice(0,eq),v=pair.slice(eq+1);
     if(v)cookieJar.set(k,v);else cookieJar.delete(k);
   }
   const data=await response.json();
   // Browser sees only public user and readiness, never credential/token JSON.
   assert(!JSON.stringify(data).includes("accessToken")&&!JSON.stringify(data).includes("refreshToken"));
   return {status:response.status,data};
 };
 try{
  for(const f of readdirSync("database/clean-migrations").filter(x=>x.endsWith(".sql")).sort())await pool.query(readFileSync("database/clean-migrations/"+f,"utf8"));
  await pool.query("CREATE TABLE public.velnox_qa_environment(marker text PRIMARY KEY)");
  await pool.query("INSERT INTO public.velnox_qa_environment(marker) VALUES($1)",[marker]);
  // Dedicated local operational QA role: no DB owner or blanket grants.
  await pool.query(`CREATE ROLE velnox_buyer_http_qa LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION;
   GRANT USAGE ON SCHEMA public TO velnox_buyer_http_qa;
   GRANT SELECT ON velnox_qa_environment,users,auth_identities,refresh_tokens,auth_rate_windows,auth_signup_challenges TO velnox_buyer_http_qa;
   GRANT INSERT ON users,auth_identities,refresh_tokens,auth_rate_windows,auth_signup_challenges TO velnox_buyer_http_qa;
   GRANT UPDATE ON refresh_tokens,auth_rate_windows,auth_signup_challenges TO velnox_buyer_http_qa;
   GRANT SELECT ON sellers,shops,products,product_variants,inventory_reservations,addresses,carts,cart_items,platform_delivery_offers,buyer_shipping_quotes TO velnox_buyer_http_qa;
   GRANT INSERT ON addresses,carts,cart_items,buyer_shipping_quotes TO velnox_buyer_http_qa;
   GRANT UPDATE(updated_at) ON users,shops,sellers,addresses,carts TO velnox_buyer_http_qa;
   GRANT UPDATE(id) ON platform_delivery_offers TO velnox_buyer_http_qa;
   GRANT UPDATE(quantity,updated_at) ON cart_items TO velnox_buyer_http_qa;
   GRANT DELETE ON cart_items TO velnox_buyer_http_qa;
   GRANT SELECT,INSERT ON sandbox_checkout_batches,sandbox_checkout_batch_orders,sandbox_checkout_events,orders,order_items,payments,inventory_reservations,order_buyer_delivery TO velnox_buyer_http_qa;
   GRANT UPDATE(consumed_at) ON buyer_shipping_quotes TO velnox_buyer_http_qa;
   GRANT UPDATE(reserved_quantity,total_quantity,updated_at) ON products TO velnox_buyer_http_qa;
   GRANT UPDATE(stock) ON product_variants TO velnox_buyer_http_qa;
   GRANT UPDATE(status) ON inventory_reservations TO velnox_buyer_http_qa;
   GRANT UPDATE(status,payment_status,paid_at,cancelled_at,cancellation_reason,updated_at) ON orders TO velnox_buyer_http_qa;
   GRANT UPDATE(status,updated_at) ON payments TO velnox_buyer_http_qa;
   GRANT UPDATE(stripe_session_id,status,stripe_payment_intent_id,updated_at) ON sandbox_checkout_batches TO velnox_buyer_http_qa;`);
  const permissions=await db.query<{owner:string;settlement:boolean;delivery_update:boolean}>(`SELECT current_user owner,has_table_privilege(current_user,'seller_settlements','INSERT') settlement,has_table_privilege(current_user,'order_buyer_delivery','UPDATE') delivery_update`);
  assert.deepEqual(permissions.rows[0],{owner:"velnox_buyer_http_qa",settlement:false,delivery_update:false});
  assert.equal((await call("status")).data.data.qaPasswordSignup,true);
  assert.equal((await call("me")).status,401);
  const other={email:"outsider@example.invalid",password,name:"QA outsider"};
  assert.equal((await call("password-register",{...other,turnstileToken:issue("password_register")})).status,503);
  const credentials={email,name:"QA buyer",password};
  assert.equal((await call("password-register",{...credentials,turnstileToken:issue("password_login")})).status,400);
  assert.equal((await call("password-register",{...credentials,turnstileToken:issue("password_register","wrong.invalid")})).status,400);
  assert.equal((await pool.query("SELECT count(*)::int n FROM users")).rows[0].n,0);
  const registration=await call("password-register",{...credentials,turnstileToken:issue("password_register")});
  assert.equal(registration.status,201);
  const registered=(await pool.query("SELECT id,role,email_verified_at,password_hash FROM users WHERE email=$1",[email])).rows[0];
  assert.equal(registered.role,"customer");assert.equal(registered.email_verified_at,null);assert(registered.password_hash.startsWith("$pbkdf2-sha256$i=600000$"));
  assert.equal((await pool.query("SELECT count(*)::int n FROM auth_signup_challenges")).rows[0].n,0);
  assert.equal((await call("password-register",{...credentials,turnstileToken:issue("password_register")})).status,429);
  // Advance only disposable rate windows; no bypass in the application.
  await pool.query("UPDATE auth_rate_windows SET window_end=NOW()-INTERVAL '1 second'");
  assert.equal((await call("password-register",{...credentials,turnstileToken:issue("password_register")})).status,409);
  assert.equal((await call("password-login",{email,password:"Wrong-fixture-only-password",turnstileToken:issue("password_login")})).status,401);
  const proof=issue("password_login");
  assert.equal((await call("password-login",{email,password,turnstileToken:proof},{origin:"https://wrong.invalid"})).status,403);
  const logged=await call("password-login",{email,password,turnstileToken:proof});assert.equal(logged.status,200);
  assert.deepEqual([...cookieJar.keys()].sort(),["velnox_refresh","velnox_session"]);
  assert.equal((await call("password-login",{email,password,turnstileToken:proof})).status,400);
  const me=(await call("me"));assert.equal(me.status,200);const buyer=me.data.data.user.id;
  assert.equal(buyer,registered.id);assert.equal(me.data.data.user.role,"customer");
  const previousRefresh=cookieJar.get("velnox_refresh");assert.equal((await call("refresh",{})).status,200);
  assert.notEqual(cookieJar.get("velnox_refresh"),previousRefresh);
  assert.equal((await call("me")).status,200);
  console.log("PASS actual buyer Pages gateway & Hono routes: readiness, QA-only signup, wrong captcha action/host, no outbound mail, password 600k, duplicate signup, wrong password, Origin, cookie-only login/me, token replay blocked, refresh rotation.");
  for(const [path,method] of [["/api/customer/cart","GET"],["/api/customer/shipping/quote","POST"],["/api/customer/checkout","POST"]]){
    const req=new Request("https://worker.fixture.invalid"+path,{method,headers:{Origin:site,Cookie:[...cookieJar].map(([k,v])=>k+"="+v).join("; "),"Content-Type":"application/json"},body:method==="POST"?"{}":undefined});
    // Authentication success is not inferred as commerce readiness.
    const res=await app.fetch(req,env);assert.equal(res.status,503);
  }
  console.log("OBSERVED correct fail-closed legacy HTTP commerce routes with valid QA session: cart, quote and checkout all return 503; positive commerce uses separately mounted QA-only HTTP candidate below.");

  // Mount the actual separate HTTP candidate under its precise namespace.
  // All commerce requests carry the same real buyer session from Pages login.
  const qaEnv:Bindings={...env,BUYER_QA_CHECKOUT_ENABLED:"1",STRIPE_MODE:"test",STRIPE_SECRET_KEY:"sk_test_fixtureDONOTUSE",STRIPE_QA_PAYMENT_METHOD_CONFIG:"pmc_fixture",STRIPE_WEBHOOK_SECRET:"whsec_fixtureOnlyNeverUseInProduction",BUYER_QA_STRIPE_READY:"1"};
  const sessionId="cs_test_fixtureHTTPBuyer";
  let providerCalls=0;
  const stripeFactory=(e:Bindings)=>new StripeSandboxClient(e.STRIPE_SECRET_KEY!,e.STRIPE_QA_PAYMENT_METHOD_CONFIG!,async(url,init)=>{
    providerCalls++;assert.equal(url,"https://api.stripe.com/v1/checkout/sessions");
    const params=new URLSearchParams(String(init.body)),batchId=params.get("client_reference_id");
    assert.equal(params.get("line_items[0][price_data][unit_amount]"),"42500");assert(batchId);
    assert(!params.has("customer_email")&&!params.has("shipping_address_collection"));
    return Response.json({object:"checkout.session",livemode:false,id:sessionId,amount_total:42500,currency:"thb",client_reference_id:batchId,metadata:{checkout_batch_id:batchId},mode:"payment",status:"open",payment_status:"unpaid",url:"https://checkout.stripe.com/c/pay/"+sessionId,expires_at:Number(params.get("expires_at"))});
  });
  const commerce=new Hono();commerce.route("/api/buyer-qa",createBuyerQaCheckoutRoutes({includeLegacyCartAddress:true,database:e=>{assert.equal(e.DATABASE_URL,dbUrl);return db;},stripe:stripeFactory}));
  commerce.get("/api/buyer-qa/profile",c=>c.json({sibling:true}));
  const sibling=await commerce.fetch(new Request("https://worker.fixture.invalid/api/buyer-qa/profile"),{...qaEnv,BUYER_QA_CHECKOUT_ENABLED:"0"});
  assert.equal(sibling.status,200);assert.deepEqual(await sibling.json(),{sibling:true});
  const qaCall=async(path:string,body?:unknown,override:Bindings=qaEnv,extras:{cookie?:boolean;origin?:string}={})=>{
   const headers:Record<string,string>={Origin:extras.origin??site,"Content-Type":"application/json"};
   if(extras.cookie!==false)headers.Cookie=[...cookieJar].map(([k,v])=>k+"="+v).join("; ");
   const req=new Request(site+"/api/buyer-qa/"+path,{method:body===undefined?"GET":"POST",headers,body:body===undefined?undefined:JSON.stringify(body)});
   const res=await buyerQaCheckoutGateway({request:req,binding:{fetch:req=>Promise.resolve(commerce.fetch(req,override))}});
   return {status:res.status,data:await res.json() as any};
  };
  assert.equal((await qaCall("status",undefined,{...qaEnv,ENVIRONMENT:"production"})).status,503);
  assert.equal((await qaCall("status",undefined,{...qaEnv,BUYER_QA_CHECKOUT_ENABLED:"0"})).status,503);
  assert.equal((await qaCall("status",undefined,{...qaEnv,AUTH_QA_DB_MARKER:"a".repeat(64)})).status,503);
  assert.equal((await qaCall("status",undefined,qaEnv,{cookie:false})).status,401);
  assert.equal((await qaCall("status",undefined,qaEnv,{origin:"https://other.invalid"})).status,403);
  const rawBearer=await commerce.fetch(new Request("https://worker.fixture.invalid/api/buyer-qa/status",{headers:{Origin:site,Authorization:"Bearer "+cookieJar.get("velnox_session")!}}),qaEnv);
  assert.equal(rawBearer.status,403);
  assert.equal((await qaCall("stripe/webhook",{})).status,404);
  assert.equal((await qaCall("profile")).status,404);
  assert.equal((await qaCall("status",undefined,{...qaEnv,BUYER_QA_STRIPE_READY:"0"})).data.data.checkout,false);
  assert.equal((await qaCall("status")).data.data.checkout,true);
  assert.equal((await qaCall("addresses")).data.data.items.length,0);

  // Catalog product/variant seeded locally only. Address/cart creation goes
  // through actual buyer HTTP methods, not direct SQL.
  const id=()=>crypto.randomUUID(),otherId=id(),foreignAddress=id(),shopA=id(),shopB=id(),p1=id(),p2=id(),va=id(),offA=id(),offB=id();
  const exec=(q:string,params:unknown[]=[])=>pool.query(q,params);
  await exec("INSERT INTO users(id,email,role) VALUES($1,$2,'customer')",[otherId,otherId+"@example.invalid"]);
  await exec("INSERT INTO addresses(id,user_id,recipient_name,phone,line1,city,postal_code) VALUES($1,$2,'Local QA','0800000000','Test only','Bangkok','10110')",[foreignAddress,otherId]);
  for(const shop of [shopA,shopB]){
   const u=id(),seller=id();await exec("INSERT INTO users(id,email,role) VALUES($1,$2,'seller')",[u,u+"@example.invalid"]);
   await exec("INSERT INTO sellers(id,user_id,business_name,business_type,verification_status) VALUES($1,$2,'QA seller','individual','verified')",[seller,u]);
   await exec("INSERT INTO shops(id,seller_id,name,slug) VALUES($1,$2,'QA Shop',$3)",[shop,seller,shop]);
  }
  for(const [product,shop,price] of [[p1,shopA,10035],[p2,shopB,19980]])await exec("INSERT INTO products(id,shop_id,category_id,name,slug,price,status,total_quantity) VALUES($1,$2,'00000000-0000-0000-0000-000000000001','Test product',$3,$4,'published',10)",[product,shop,product,price]);
  await exec("INSERT INTO product_variants(id,product_id,name,price,stock) VALUES($1,$2,'QA option',10035,4)",[va,p1]);
  for(const [offer,shop,fee] of [[offA,shopA,5000],[offB,shopB,7500]])await exec("INSERT INTO platform_delivery_offers(id,shop_id,carrier_code,service_code,carrier_name,service_name,postal_prefix,fee_satang,min_days,max_days,valid_until,active,is_test) VALUES($1,$2,'fixture','standard','Fixture carrier','Test only','10',$3,2,4,now()+INTERVAL '1 day',true,true)",[offer,shop,fee]);
  const addr=await qaCall("addresses/create",{label:"Test Home",name:"Local QA",phone:"0800000000",line1:"Test only",city:"Bangkok",postalCode:"10110"});
  assert.equal(addr.status,201);const address=addr.data.data.id;
  assert.equal((await qaCall("addresses")).data.data.items.length,1);
  assert.equal((await qaCall("addresses/create",{label:"Bad",name:"QA",phone:"0800000000",line1:"Test",city:"Bangkok",postalCode:"10110",userId:otherId})).status,400);
  assert.equal((await qaCall("cart/add",{productId:p1,variantId:va,quantity:5})).status,409);
  assert.equal((await qaCall("cart/add",{productId:p2,variantId:va,quantity:1})).status,409);
  const line1=await qaCall("cart/add",{productId:p1,variantId:va,quantity:1});assert.equal(line1.status,200);
  const line2=await qaCall("cart/add",{productId:p2,quantity:1});assert.equal(line2.status,200);
  const duplicates=await Promise.all([qaCall("cart/add",{productId:p1,quantity:1}),qaCall("cart/add",{productId:p1,quantity:1})]);
  assert.equal(duplicates[0].status,200);assert.equal(duplicates[1].status,200);
  assert.equal(duplicates[0].data.data.id,duplicates[1].data.data.id);
  const [i1,i2,extra]=[line1.data.data.id,line2.data.data.id,duplicates[0].data.data.id];
  assert.equal((await qaCall("cart")).data.data.items.length,3);
  assert.equal((await qaCall("cart/remove",{itemId:id()})).status,404);
  const req={addressId:address,cartItemIds:[i1,i2],selections:[]};
  const partial=await qaCall("shipping/quote",req);assert.equal(partial.status,200);assert.equal(partial.data.data.quoteId,null);
  assert.equal((await qaCall("shipping/quote",{...req,addressId:foreignAddress})).status,404);
  const quote=await qaCall("shipping/quote",{...req,selections:[{shopId:shopA,offerId:offA},{shopId:shopB,offerId:offB}]});
  assert.equal(quote.status,200);assert.equal(quote.data.data.total,"425.00");const quoteId=quote.data.data.quoteId;assert(quoteId);
  assert.equal((await qaCall("checkout",{quoteId},{...qaEnv,BUYER_QA_STRIPE_READY:"0"})).status,503);
  assert.equal(providerCalls,0);assert.equal((await exec("SELECT count(*)::int n FROM orders")).rows[0].n,0);
  const responses=await Promise.all([qaCall("checkout",{quoteId}),qaCall("checkout",{quoteId})]);
  assert.equal(responses[0].status,200);assert.equal(responses[1].status,200);
  const batch=responses[0].data.data.batch;assert.equal(responses[1].data.data.batch.id,batch.id);assert.equal(batch.amountSatang,42500);
  assert.equal((await qaCall("checkout/"+id())).status,404);
  const event={object:"event",id:"evt_fixtureHTTPBuyer",type:"checkout.session.completed",livemode:false,data:{object:{object:"checkout.session",livemode:false,id:sessionId,mode:"payment",metadata:{checkout_batch_id:batch.id},client_reference_id:batch.id,currency:"thb",amount_total:42500,payment_status:"paid",payment_intent:"pi_fixtureHTTPBuyer",status:"complete"}}};
  const raw=JSON.stringify(event),stamp=Math.floor(Date.now()/1000),signature="t="+stamp+",v1="+createHmac("sha256",qaEnv.STRIPE_WEBHOOK_SECRET!).update(stamp+"."+raw).digest("hex");
  const webhook=async(sig:string)=>{
   const res=await commerce.fetch(new Request("https://worker.fixture.invalid/api/buyer-qa/stripe/webhook",{method:"POST",headers:{"Stripe-Signature":sig,"Content-Type":"application/json"},body:raw}),qaEnv);
   return {status:res.status,data:await res.json() as any};
  };
  assert.equal((await webhook(signature.slice(0,-1)+(signature.endsWith("0")?"1":"0"))).status,400);
  const checked=await webhook(signature);assert.equal(checked.status,200);assert.equal(checked.data.data.recorded,true);
  assert.equal((await webhook(signature)).data.data.recorded,false);
  assert.equal((await qaCall("checkout/"+batch.id)).data.data.status,"paid");
  assert.equal((await exec("SELECT count(*)::int n FROM orders WHERE user_id=$1 AND payment_status='paid'",[buyer])).rows[0].n,2);
  assert.equal((await exec("SELECT count(*)::int n FROM seller_settlements")).rows[0].n,0);
  assert.deepEqual((await exec("SELECT id FROM cart_items")).rows,[{id:extra}]);
  console.log("PASS same authenticated buyer through Pages gateway + actual new QA HTTP address/cart/quote/checkout/status/webhook: deny unmarked DB, wrong origin, no session, invalid variant and stock, concurrent cart null-variant never duplicates, 2-store total 425.00, disabled Stripe no reservations/provider call, atomic idempotent batch and paid exactly once, selected-only cart, no external provider or settlement.");
  const staleCookie=cookieJar.get("velnox_session")!;
  assert.equal((await call("logout",{})).status,200);assert.equal(cookieJar.size,0);
  cookieJar.set("velnox_session",staleCookie);assert.equal((await call("me")).status,401);assert.equal((await qaCall("status")).status,401);
  console.log("PASS logout cookie removal and server revocation; fixture outbound Siteverify calls="+fixtures+"; no external network.");
 }finally{await qaPool.end();await pool.end();globalThis.fetch=originalFetch;}
},30000);
