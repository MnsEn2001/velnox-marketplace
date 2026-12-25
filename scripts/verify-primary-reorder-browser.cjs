const assert=require("node:assert/strict"),fs=require("node:fs/promises"),path=require("node:path");
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||"playwright-core");
const id=n=>"31000000-0000-4000-8000-"+String(n).padStart(12,"0"),buyer=id(1),other=id(2),shop=id(3);
const item={id:id(9),productId:id(10),productName:"Fixture order product",variantName:"Original option",quantity:2,unitPriceSatang:10000,subtotalSatang:20000,imageUrl:null};
const order={id:id(11),shopId:shop,shopName:"Fixture shop",orderNumber:"Fixture order one",status:"paid",paymentStatus:"paid",paymentEnvironment:"stripe_sandbox",currency:"THB",createdAt:"2026-12-24T15:00:00Z",carrierName:"Fixture courier",serviceName:"Standard",totalSatang:23000,shippingSatang:3000,discountSatang:0,items:[item]};
(async()=>{const browser=await chromium.launch({executablePath:process.env.CHROMIUM_EXECUTABLE||undefined,args:["--no-sandbox"]});try{
 for(const width of [320,390,768,1440]){
 const ctx=await browser.newContext({viewport:{width,height:844},serviceWorkers:"block"});let writes=0,client,wrong=false,pending=false;
 await ctx.route("**/*",async route=>{
  const r=route.request(),u=new URL(r.url()),seller=u.origin==="https://velseller.pages.dev";
  if(!seller&&u.origin!=="https://velshop.pages.dev")return route.abort();
  const json=(data,status=200,code="FORBIDDEN")=>route.fulfill({status,json:status===200?{success:true,data}:{success:false,error:{code}}});
  if(u.pathname==="/api/auth/provisional/me")return json({user:{accountType:"marketplace",accountId:buyer,name:"Fixture buyer",email:"fixture@example.invalid",emailVerified:false,scope:"provisional-browse"}});
  if(u.pathname==="/api/auth/provisional/status")return json({enabled:true,turnstileRequired:true,accountType:"marketplace"});
  if(u.pathname==="/api/auth/provisional-seller/me")return json({accountType:"marketplace",shop:{id:shop,name:"Fixture shop",verificationStatus:"verified",status:"active"},balance:null});
  const owner=seller?shop:buyer;
  if(u.pathname==="/api/auth/provisional/reorder"){
    assert(!seller);assert.equal(r.headers()["x-velnox-reorder-owner"],buyer);assert.equal(r.method(),"POST");const b=r.postDataJSON();assert.equal(b.orderId,order.id);assert.equal(Object.keys(b).length,2);writes++;client??=b.requestId;assert.equal(b.requestId,client);
    if(writes===1)return json(null,409,"STOCK_UNAVAILABLE");
    return json({owner:wrong?other:buyer,orderId:order.id,requestId:client,cartOnly:true,alreadyApplied:false,addedLines:1,addedUnits:2});
  }
  if(/\/api\/auth\/(provisional\/commerce|provisional-seller)\/order-support\//.test(u.pathname))return json({owner,orderId:order.id,testOnly:false,requestOnly:true,paymentEnvironment:"stripe_sandbox",canCancel:false,canReturn:false,items:[]});
  if(/\/api\/auth\/(provisional\/commerce|provisional-seller)\/orders/.test(u.pathname))return json({owner,order:pending?{...order,status:"pending_payment",paymentStatus:"unpaid"}:order});
  if(u.pathname.endsWith("/notifications"))return json({owner,testOnly:false,unreadCount:0,items:[]});
  if(u.pathname.startsWith("/api/"))return json(null,404);
  const base=path.resolve(seller?process.env.VELNOX_SELLER_DIST:process.env.VELNOX_SHOP_DIST);let f=path.resolve(base,"."+decodeURIComponent(u.pathname));if(f!==base&&!f.startsWith(base+"/"))return route.abort();
  if(!(await fs.stat(f).catch(()=>null))?.isFile())f=path.join(base,"index.html");
  return route.fulfill({path:f});
 });
 const page=await ctx.newPage(),url="https://velshop.pages.dev/orders/"+order.id;
 await page.goto(url);const consent=page.getByRole("button",{name:/ปฏิเสธที่ไม่จำเป็น|Reject non-essential/});if(await consent.count())await consent.click();
 const panel=page.getByRole("region",{name:/ซื้อซ้ำ|Buy again/}),button=panel.getByRole("button",{name:/ซื้ออีกครั้ง|Buy again/});
 await button.waitFor();await button.click();await panel.getByRole("alert").waitFor();wrong=true;await button.click();await panel.getByRole("alert").waitFor();wrong=false;await button.click();await panel.getByRole("status").waitFor();
 assert.equal(writes,3);assert.equal(await panel.getByRole("link",{name:/ดูรถเข็น|View cart/}).getAttribute("href"),"/cart");
 assert(await page.locator("html").evaluate(e=>e.scrollWidth<=e.clientWidth+1));
 pending=true;await page.reload();await page.getByText(order.orderNumber).waitFor();assert.equal(await panel.count(),0);
 pending=false;await page.goto("https://velseller.pages.dev/seller/orders/"+order.id);await page.getByText(order.orderNumber).waitFor();assert.equal(await panel.count(),0);assert.equal(writes,3);
 await ctx.close();console.log("PASS compiled reorder "+width+": no payment, replay, stock error, malformed owner, pending/seller hidden");
 }
}finally{await browser.close()}})().catch(e=>{console.error(e);process.exitCode=1});
