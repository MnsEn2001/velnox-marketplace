import type {IDatabaseClient} from "../../core/database/db-client.js";
import {hashToken} from "../../core/security/password.js";
import {SandboxCheckoutError} from "./stripe-sandbox-gateway.js";

const UUID=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const OPAQUE=/^[0-9a-f]{64}$/;

type ProviderCheck={
 verified:true;livemode:false;chargesEnabled:true;
 accountId:string;paymentMethodConfiguration:string;
};
type Readiness={
 enabled:boolean;stripeMode:unknown;restrictedKey:unknown;webhookSecret:unknown;
 expectedAccountId:unknown;paymentMethodConfiguration:unknown;
 /** Server-owned callback only; must actually verify the configured Stripe Sandbox. */
 verifyProvider:()=>Promise<ProviderCheck|null>;
};
type LeaseRow={lease_id:string;product_id:string;shop_id:string;price_satang:string};

const unavailable=()=>new SandboxCheckoutError(503,"PROVISIONAL_SANDBOX_UNAVAILABLE","Sandbox checkout is not available.");

export class ProvisionalSandboxBoundary {
 constructor(private readonly db:IDatabaseClient,private readonly readiness:Readiness) {}
 private assertConfig(token:unknown,surface:unknown){
   const r=this.readiness;
   if(r.enabled!==true||r.stripeMode!=="test"||typeof r.restrictedKey!=="string"||!/^rk_test_[A-Za-z0-9]+$/.test(r.restrictedKey)||
     typeof r.webhookSecret!=="string"||!/^whsec_[A-Za-z0-9]{16,}$/.test(r.webhookSecret)||
     typeof r.expectedAccountId!=="string"||!/^acct_[A-Za-z0-9]+$/.test(r.expectedAccountId)||
     typeof r.paymentMethodConfiguration!=="string"||!/^pmc_[A-Za-z0-9]+$/.test(r.paymentMethodConfiguration))throw unavailable();
   if(typeof token!=="string"||!OPAQUE.test(token)||(surface!=="web"&&surface!=="mobile")){
     throw new SandboxCheckoutError(401,"PROVISIONAL_SESSION_REQUIRED","A current provisional session is required.");
   }
 }
 private async verifyProvider(){
   const r=this.readiness;
   const provider=await r.verifyProvider().catch(()=>null);
   if(!provider||provider.verified!==true||provider.livemode!==false||provider.chargesEnabled!==true||
      provider.accountId!==r.expectedAccountId||provider.paymentMethodConfiguration!==r.paymentMethodConfiguration)throw unavailable();
 }
 async liveLease(token:string,surface:"web"|"mobile",sandbox:boolean) {
   this.assertConfig(token,surface);
   if(sandbox!==true)throw new SandboxCheckoutError(400,"INVALID_INPUT","Explicit Sandbox opt-in is required.");
   const {rows:[row]}=await this.db.query<{lease_id:string}>(
     "SELECT lease_id FROM velnox_sandbox.current_checkout_lease($1,$2)",[await hashToken(token),surface]);
   if(!row)throw new SandboxCheckoutError(401,"PROVISIONAL_SESSION_REQUIRED","A current provisional session is required.");
   await this.verifyProvider();
   return row.lease_id;
 }
 /** Internal candidate, not a route or a reservation. Future order creation
  * must repeat this check inside the stock-lock transaction before mutation. */
 async eligibility(token:unknown,surface:unknown,input:unknown) {
   this.assertConfig(token,surface);
   if(input===null||typeof input!=="object"||Array.isArray(input)||Object.keys(input).length!==3||
     !["sandbox","productId","quantity"].every(k=>Object.hasOwn(input,k))){
     throw new SandboxCheckoutError(400,"INVALID_INPUT","Explicit Sandbox opt-in and product quantity are required.");
   }
   const {sandbox,productId,quantity}=input as Record<string,unknown>;
   if(sandbox!==true||typeof productId!=="string"||!UUID.test(productId)||
     typeof quantity!=="number"||!Number.isInteger(quantity)||quantity<1||quantity>99){
     throw new SandboxCheckoutError(400,"INVALID_INPUT","Explicit Sandbox opt-in and product quantity are required.");
   }
   const {rows:[candidate]}=await this.db.query<LeaseRow>(
     "SELECT * FROM velnox_sandbox.eligible_checkout($1,$2,$3,$4)",[await hashToken(token as string),surface,productId,quantity]);
   if(!candidate)throw new SandboxCheckoutError(404,"SANDBOX_PRODUCT_UNAVAILABLE","Product unavailable to this Sandbox session.");
   await this.verifyProvider();
   const unitPriceSatang=Number(candidate.price_satang);
   if(!Number.isSafeInteger(unitPriceSatang)||unitPriceSatang<1||unitPriceSatang>99999999)throw unavailable();
   return Object.freeze({testOnly:true as const,leaseId:candidate.lease_id,shopId:candidate.shop_id,productId:candidate.product_id,quantity,unitPriceSatang});
 }
}
