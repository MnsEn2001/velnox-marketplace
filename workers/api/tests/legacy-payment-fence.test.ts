import { expect, test } from "bun:test";
import { createApplication } from "../src/app.js";
import { paymentRoutes } from "../src/routes/payments.js";

const requestCases = [
  ["GET","/configured"],["GET","/stripe/configured"],["GET","/methods"],
  ["GET","/payment-status/cs_test_fixture"],["GET","/stripe/payment-status/cs_test_fixture"],
  ["POST","/checkout"],["POST","/stripe/checkout"],["POST","/promptpay/intent"],
  ["POST","/webhook"],["GET","/promptpay/fixture"],["GET","/qr/methods"],
];
const fixtureEnv={ENVIRONMENT:"production",STRIPE_MODE:"live",PRIMARY_CHECKOUT_ENABLED:"1",PRIMARY_CHECKOUT_RECONCILE_ENABLED:"1"};
const args=(method:string)=>({method,headers:{"Content-Type":"application/json"},...(method==="POST"?{body:"{}"}:{})});

test("legacy finance fixtures fail closed if mounted directly regardless of production flags",async()=>{
  for(const env of [fixtureEnv,{...fixtureEnv,ENVIRONMENT:""}, {...fixtureEnv,ENVIRONMENT:"staging"}]){
    for(const [method,path] of requestCases){
      const r=await paymentRoutes.request("https://payment.invalid"+path,args(method),env as any);
      expect(r.status).toBe(503);
      expect(await r.json()).toEqual({success:false,error:{code:"LEGACY_PAYMENTS_DISABLED",message:"Legacy payment fixtures are not available."}});
      expect(r.headers.get("Cache-Control")).toBe("no-store");
    }
  }
});

test("production application never exposes any mounted legacy finance fixture aliases",async()=>{
  const app=createApplication();
  for(const base of ["/api/v1/payments","/api/v1/stripe","/api/payments","/api/stripe","/stripe"]){
    for(const [method,path] of requestCases){
      const r=await app.request("https://velnox-identity.internal"+base+path,args(method),fixtureEnv as any);
      expect(r.status).toBe(503);
      expect((await r.json() as any).success).toBe(false);
    }
  }
});
