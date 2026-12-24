import {test,expect} from "bun:test";
import React from "react";
import {renderToStaticMarkup} from "react-dom/server";
import CenterQaOverviewPanel,{canViewCenterQaOverview,CenterQaOverviewSummary,parseCenterQaOverview} from "../CenterQaOverview";
const data={scope:"synthetic_prelaunch",buyerCount:0,sellerCount:2,verifiedSellerCount:1,pendingSellerCount:1,shopCount:2,activeShopCount:1,productCount:10,draftProductCount:3,pendingProductCount:2,publishedProductCount:5,orderCount:0,paidOrderCount:0};
test("UI accepts only bounded and internally consistent aggregate data; strips extra private fields",()=>{
  expect(parseCenterQaOverview({...data,customerEmail:"PRIVATE",token:"PRIVATE"})).toEqual(data);
  expect(parseCenterQaOverview({...data,scope:"all_customers"})).toBeNull();
  expect(parseCenterQaOverview({...data,publishedProductCount:11})).toBeNull();
  expect(parseCenterQaOverview({...data,paidOrderCount:-1})).toBeNull();
  expect(parseCenterQaOverview({...data,orderCount:"0"})).toBeNull();
  expect(parseCenterQaOverview({...data,buyerCount:Number.MAX_SAFE_INTEGER+1})).toBeNull();
});
test("UI displays exact zeroes and scoped label; ordinary staff have no overview control",()=>{
  const summary=renderToStaticMarkup(<CenterQaOverviewSummary overview={parseCenterQaOverview(data)!} thai={false}/>);
  expect(summary).toContain("Test buyers");
  expect(summary).toContain(">0</dd>");
  expect(summary).toContain("Published products");
  for(const role of ["admin","owner","center_admin","center_superadmin"])expect(canViewCenterQaOverview(role)).toBe(true);
  for(const role of ["center_staff","staff","customer","seller"])expect(canViewCenterQaOverview(role)).toBe(false);
  const limited=renderToStaticMarkup(<CenterQaOverviewPanel role="center_staff" sessionId="fixture" thai={false} onExpired={()=>{}}/>);
  expect(limited).toContain("cannot view");
  expect(limited).not.toContain("Refresh overview");
  const admin=renderToStaticMarkup(<CenterQaOverviewPanel role="owner" sessionId="fixture" thai={false} onExpired={()=>{}}/>);
  expect(admin).toContain("not company-wide totals");
  expect(admin).toContain("Loading overview");
});
test("Primary mode must be explicit and never labels Sandbox or simulation as live",()=>{
 const primary={...data,scope:"primary_marketplace",excludedProductCount:2,sandboxOrderCount:3,sandboxPaidOrderCount:2,unclassifiedOrderCount:4,testPurchaseCount:5,testPaidPurchaseCount:1};
 expect(parseCenterQaOverview(primary)).toBeNull();
 expect(parseCenterQaOverview(data,true)).toBeNull();
 expect(parseCenterQaOverview({...primary,testPaidPurchaseCount:6},true)).toBeNull();
 expect(parseCenterQaOverview({...primary,private:"PRIVATE"},true)).toEqual(primary);
 const summary=renderToStaticMarkup(<CenterQaOverviewSummary overview={parseCenterQaOverview(primary,true)!} thai={false}/>);
 expect(summary).toContain("Paid live-classified orders");
 expect(summary).toContain("Paid Sandbox orders");
 expect(summary).toContain("Paid simulated purchases");
 expect(summary).not.toContain("Test buyers");
});
