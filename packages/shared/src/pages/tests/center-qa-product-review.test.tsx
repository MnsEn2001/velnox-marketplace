import {test,expect} from "bun:test";
import React from "react";
import {renderToStaticMarkup} from "react-dom/server";
import CenterQaProductReview,{parseQaReviewQueue,decisionPayload} from "../CenterQaProductReview";
const id="11111111-2222-4333-8444-555555555555";
const p={id,name:"Fixture",shopName:"QA shop",price:12900,currency:"THB",status:"pending_review"};
test("scoped review payload and queue validation",()=>{
 expect(parseQaReviewQueue({scope:"synthetic_prelaunch",products:[{...p,secret:"PRIVATE"}]})).toEqual([p]);
 expect(parseQaReviewQueue({scope:"all",products:[p]})).toBeNull();
 expect(parseQaReviewQueue({scope:"synthetic_prelaunch",products:[p,p]})).toBeNull();
 expect(parseQaReviewQueue({scope:"synthetic_prelaunch",products:[{...p,status:"published"}]})).toBeNull();
 expect(parseQaReviewQueue({scope:"synthetic_prelaunch",products:[{...p,price:"12900"}]})).toBeNull();
 expect(decisionPayload(id,"published","")).toEqual({productId:id,status:"published"});
 expect(decisionPayload(id,"delisted"," ")).toBeNull();
 expect(decisionPayload(id,"delisted"," test reason ")).toEqual({productId:id,status:"delisted",reason:"test reason"});
});
test("review UI never renders for non-reviewers and labels actual DB transition for owner",()=>{
 expect(renderToStaticMarkup(<CenterQaProductReview role="center_staff" sessionId="fixture" thai={false} onExpired={()=>{}}/>)).toEqual("");
 expect(renderToStaticMarkup(<CenterQaProductReview role="seller" sessionId="fixture" thai={false} onExpired={()=>{}}/>)).toEqual("");
 const h=renderToStaticMarkup(<CenterQaProductReview role="owner" sessionId="fixture" thai={false} onExpired={()=>{}}/>);
 expect(h).toContain("test shops only");
 expect(h).toContain("actual database");
 expect(h).toContain("Loading queue");
});

test("legacy Center role-limited tabs have both navigation and content guards",async()=>{
 const read=await import("node:fs/promises");
 const file=await read.readFile(new URL("../../../../../apps/velcenter/src/pages/Center.tsx",import.meta.url),"utf8");
 for(const tab of ["chat","orders","products","sellers"]){
   expect(file).toMatch(new RegExp('\\{canSee\\("'+tab+'"\\) && \\(\\s*<TabsTrigger value="'+tab+'"'));
   expect(file).toMatch(new RegExp('\\{canSee\\("'+tab+'"\\) && \\(\\s*<TabsContent value="'+tab+'"'));
 }
 expect(file).toContain('{canSee("audit") && <AuditLogTab />}');
 expect(file).toContain('{canSee("incidents") && <PaymentIncidentTab />}');
});

test("primary moderation scope is explicit and exposes verification block only",()=>{
 const pending={...p,publishEligible:false,blockedReason:"SELLER_NOT_VERIFIED"};
 const primary={scope:"primary_marketplace",products:[pending]};
 expect(parseQaReviewQueue(primary)).toBeNull();
 expect(parseQaReviewQueue(primary,"primary_marketplace")).toEqual([pending]);
 expect(parseQaReviewQueue({...primary,products:[{...pending,publishEligible:true}]},"primary_marketplace")).toBeNull();
 const html=renderToStaticMarkup(<CenterQaProductReview primary role="center_admin" sessionId="fixture" thai={false} onExpired={()=>{}}/>);
 expect(html).toContain("Unverified sellers cannot publish");
});

test("private gallery contract strips keys and rejects duplicate, oversized, or wrong product images",async()=>{
 const {parseCenterMediaList}=await import("../CenterProductMediaReview");
 const asset={id:"11111111-2222-4333-8444-555555555556",contentType:"image/png",sizeBytes:100,isPrimary:true};
 expect(parseCenterMediaList({productId:id,items:[{...asset,key:"private/secret"}]},id)).toEqual([asset]);
 expect(parseCenterMediaList({productId:id,items:[]},id)).toEqual([]);
 expect(parseCenterMediaList({productId:"different",items:[asset]},id)).toBeNull();
 expect(parseCenterMediaList({productId:id,items:[asset,asset]},id)).toBeNull();
 expect(parseCenterMediaList({productId:id,items:[{...asset,contentType:"image/svg+xml"}]},id)).toBeNull();
 expect(parseCenterMediaList({productId:id,items:[{...asset,sizeBytes:5242881}]},id)).toBeNull();
 expect(parseCenterMediaList({productId:id,items:[{...asset,isPrimary:false}]},id)).toBeNull();
});
