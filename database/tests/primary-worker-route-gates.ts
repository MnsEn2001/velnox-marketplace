import assert from "node:assert/strict";
import {createApplication} from "../../workers/api/src/app.js";
const app=createApplication(),base="https://velnox-identity.internal",id="11111111-1111-4111-8111-111111111111";
const env={ENVIRONMENT:"production",AUTH_PRIMARY_MARKETPLACE_ENABLED:"1",AUTH_PROVISIONAL_SELLER_WEB:"1",PRIMARY_ORDER_READ_ENABLED:"1",PRIMARY_SELLER_PRODUCTS_ENABLED:"1",PRIMARY_BUYER_CART_ADDRESS_ENABLED:"1",AUTH_PROVISIONAL_DATABASE_URL:"unused-no-db"};
const seller={Origin:"https://velseller.pages.dev","X-Velnox-Primary-Seller-Gateway":"1"};
const buyer={Origin:"https://velshop.pages.dev","X-Velnox-Primary-Buyer-Gateway":"1"};
const bell={Origin:"https://velseller.pages.dev","X-Velnox-Primary-Seller-Notification-Gateway":"1"};
async function check(path:string,headers:Record<string,string>,method="GET",state=env,expected=401){
 const r=await app.request(base+path,{method,headers,...(method==="GET"?{}:{body:"{}"})},state as any);
 assert.equal(r.status,expected,path+" "+JSON.stringify(await r.json()));
}
await check("/api/primary-seller/products/"+id+"/details",seller,"PATCH");
await check("/api/primary-seller/shops/"+id+"/profile",seller,"GET");
await check("/api/primary-seller/shops/"+id+"/profile",seller,"PATCH");
await check("/api/primary-seller/shops/"+id+"/profile",seller,"GET",{...env,PRIMARY_SELLER_PRODUCTS_ENABLED:"0"},503);
await check("/api/primary-seller/products/"+id+"/variants",seller,"PATCH");
await check("/api/primary-seller/products/"+id+"/details",seller,"PATCH",{...env,PRIMARY_SELLER_PRODUCTS_ENABLED:"0"},503);
for(const action of ["","/read","/dismiss","/read-all","/dismiss-all"]){
 const method=action?"POST":"GET";
 await check("/api/primary-buyer/web/notifications"+action,buyer,method);
 await check("/api/primary-buyer/mobile/notifications"+action,{"X-Velnox-Primary-Buyer-Gateway":"1"},method);
 await check("/api/primary-seller/notifications"+action,bell,method);
}
await check("/api/primary-buyer/web/notifications",buyer,"GET",{...env,PRIMARY_BUYER_CART_ADDRESS_ENABLED:"0"},503);
await check("/api/primary-seller/notifications",bell,"GET",{...env,PRIMARY_ORDER_READ_ENABLED:"0"},503);
await check("/api/primary-seller/notifications/unknown",bell,"POST",env,503);
await check("/api/primary-order-support/web/order-support/"+id,{Origin:"https://velshop.pages.dev","X-Velnox-Primary-Support-Gateway":"1"},"GET");
await check("/api/primary-order-support/mobile/order-support/"+id,{"X-Velnox-Primary-Support-Gateway":"1"},"GET");
await check("/api/primary-order-support/seller-web/order-support/"+id,{Origin:"https://velseller.pages.dev","X-Velnox-Primary-Support-Gateway":"1"},"GET");
console.log("PASS full production Worker dispatch: draft metadata and seller/buyer web/mobile notification routes; disabled gates fail closed");
