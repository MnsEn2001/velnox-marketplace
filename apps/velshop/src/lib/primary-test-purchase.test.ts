import {describe,it} from "node:test";
import assert from "node:assert/strict";
import {confirmedTestAmount,testPurchaseAvailable,testPurchaseBatch} from "./primary-test-purchase";
const id="30000000-0000-4000-8000-000000000009";
const data={id,amountSatang:23600,currency:"THB",expiresAt:"2030-01-01T00:00:00Z",status:"open",testOnly:true,shippingEnvironment:"simulation",paymentEnvironment:"stripe_sandbox",fulfillable:false};
const envelope=(extra:Record<string,unknown>={})=>({success:true,data:{...data,...extra}});
describe("simulated checkout trust boundary",()=>{
 it("fails closed on ambiguous or live status",()=>{
  assert(testPurchaseAvailable(envelope({enabled:true})));
  for(const patch of [{enabled:false},{enabled:true,fulfillable:true},{enabled:true,shippingEnvironment:"real"},{enabled:true,paymentEnvironment:"live"},{enabled:true,testOnly:false}])assert(!testPurchaseAvailable(envelope(patch)));
 });
 it("rejects changed amount, wrong batch, and untrusted redirect",()=>{
  assert(testPurchaseBatch(envelope({checkoutUrl:"https://checkout.stripe.com/c/pay/cs_test_example"}),id,23600));
  assert.equal(testPurchaseBatch(envelope(),id,23700),null);
  assert.equal(testPurchaseBatch(envelope(),"30000000-0000-4000-8000-000000000010",23600),null);
  for(const patch of [{checkoutUrl:"https://checkout.stripe.com.evil.example/"},{checkoutUrl:"https://evil@checkout.stripe.com/"},{checkoutUrl:"http://checkout.stripe.com/"},{status:"paid",checkoutUrl:"https://checkout.stripe.com/"},{fulfillable:true},{paymentEnvironment:"live"},{amountSatang:23650}])assert.equal(testPurchaseBatch(envelope(patch)),null);
 });
 it("uses whole-baht server amounts within provider bounds",()=>{
  assert.equal(confirmedTestAmount("236.00"),23600);assert.equal(confirmedTestAmount("999999.00"),99999900);
  for(const v of ["0.00","236.01","1000000.00","1e2",236,null])assert.equal(confirmedTestAmount(v),null);
 });
});
