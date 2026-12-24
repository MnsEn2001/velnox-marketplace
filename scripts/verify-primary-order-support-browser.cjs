const assert=require("node:assert/strict"),fs=require("node:fs/promises"),path=require("node:path");
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||"playwright-core");
const id=n=>"31000000-0000-4000-8000-"+String(n).padStart(12,"0"),buyer=id(1),other=id(2),shop=id(3),requestId=id(4);
const item={id:id(9),productId:id(10),productName:"Fixture order product",variantName:null,quantity:1,unitPriceSatang:10000,subtotalSatang:10000,imageUrl:null};
const order={id:id(11),shopId:shop,shopName:"Fixture shop",orderNumber:"Fixture order one",status:"paid",paymentStatus:"paid",paymentEnvironment:"stripe_sandbox",currency:"THB",createdAt:"2026-12-24T15:00:00Z",carrierName:"Fixture courier",serviceName:"Standard",totalSatang:13000,shippingSatang:3000,discountSatang:0,items:[item]};
(async()=>{const browser=await chromium.launch({executablePath:process.env.CHROMIUM_EXECUTABLE||undefined,args:["--no-sandbox"]});try{
 for(const width of [320,390,768,1440]){
 const ctx=await browser.newContext({viewport:{width,height:844},serviceWorkers:"block"});let cases=[],writes=0,wrongEcho=false;
 await ctx.route("**/*",async route=>{
  const r=route.request(),u=new URL(r.url()),seller=u.origin==="https://velseller.pages.dev";
  if(!seller&&u.origin!=="https://velshop.pages.dev")return route.abort();
  const json=(data,status=200)=>route.fulfill({status,json:status===200?{success:true,data}:{success:false,error:{code:"FORBIDDEN"}}});
  if(u.pathname==="/api/auth/provisional/me")return json({user:{accountType:"marketplace",accountId:buyer,name:"Fixture buyer",email:"fixture@example.invalid",emailVerified:false,scope:"provisional-browse"}});
  if(u.pathname==="/api/auth/provisional/status")return json({enabled:true,turnstileRequired:true,accountType:"marketplace"});
  if(u.pathname==="/api/auth/provisional-seller/me")return json({accountType:"marketplace",shop:{id:shop,name:"Fixture shop",verificationStatus:"verified",status:"active"},balance:null});
  const owner=seller?shop:buyer;
  if(/\/api\/auth\/(provisional\/commerce|provisional-seller)\/order-support\//.test(u.pathname)){
   assert.equal(r.headers()["x-velnox-support-owner"],owner);
   if(r.method()==="POST"){
    const body=r.postDataJSON();writes++;
    if(body.action==="request"){assert(!seller);assert.deepEqual(body,{action:"request",kind:"cancel",reason:"ordered_by_mistake"});cases=[{id:requestId,kind:"cancel",reason:body.reason,status:"requested",createdAt:order.createdAt,updatedAt:order.createdAt}];}
    else if(body.action==="acknowledge"){assert(seller);assert.equal(body.requestId,requestId);cases[0].status="acknowledged";}
    else if(body.action==="withdraw"){assert(!seller);assert.equal(body.requestId,requestId);cases[0].status="withdrawn";}
    else assert.fail("unexpected");
   }
   return json({owner:wrongEcho?other:owner,orderId:order.id,testOnly:false,requestOnly:true,paymentEnvironment:"stripe_sandbox",canCancel:!seller&&!cases.length,canReturn:false,items:cases});
  }
  if(/\/api\/auth\/(provisional\/commerce|provisional-seller)\/orders/.test(u.pathname)){
   assert.equal(r.headers()["x-velnox-order-owner"],owner);return json({owner,order});
  }
  if(u.pathname.endsWith("/notifications"))return json({owner,testOnly:false,unreadCount:0,items:[]});
  if(u.pathname.startsWith("/api/"))return json(null,404);
  const base=path.resolve(seller?process.env.VELNOX_SELLER_DIST:process.env.VELNOX_SHOP_DIST);let f=path.resolve(base,"."+decodeURIComponent(u.pathname));if(f!==base&&!f.startsWith(base+"/"))return route.abort();
  if(!(await fs.stat(f).catch(()=>null))?.isFile())f=path.join(base,"index.html");
  const type=({".html":"text/html",".js":"application/javascript",".css":"text/css",".svg":"image/svg+xml",".json":"application/json"})[path.extname(f)]||"application/octet-stream";
  return route.fulfill({body:await fs.readFile(f),contentType:type});
 });
 const page=await ctx.newPage(),errors=[];page.on("pageerror",e=>errors.push(e.message));
 const buyerURL="https://velshop.pages.dev/orders/"+order.id,sellerURL="https://velseller.pages.dev/seller/orders/"+order.id;
 await page.goto(buyerURL);const consent=page.getByRole("button",{name:/ปฏิเสธที่ไม่จำเป็น|Reject non-essential/});if(await consent.count())await consent.click();const section=page.getByRole("region",{name:/คำขอเกี่ยวกับคำสั่งซื้อ|Order support requests/});await section.waitFor();await section.getByRole("button",{name:/ขอยกเลิกคำสั่งซื้อ|Request cancellation/}).click();
 await section.getByRole("combobox").selectOption("ordered_by_mistake");await section.getByRole("button",{name:/ส่งคำขอ|Submit request/}).click();
 await section.getByText(/รอรับทราบ|Requested/,{exact:true}).waitFor();assert.equal(cases[0].status,"requested");assert.equal(writes,1);
 assert(await page.locator("html").evaluate(e=>e.scrollWidth<=e.clientWidth+1));await page.goto(sellerURL);
 await section.getByRole("button",{name:/รับทราบคำขอ|Acknowledge request/}).click();await section.getByText(/ร้านค้ารับทราบแล้ว|Acknowledged/,{exact:true}).waitFor();
 assert.equal(cases[0].status,"acknowledged");assert.equal(writes,2);assert(await page.locator("html").evaluate(e=>e.scrollWidth<=e.clientWidth+1));
 await page.goto(buyerURL);await section.getByRole("button",{name:/ถอนคำขอ|Withdraw request/}).click();await section.getByText(/ถอนคำขอแล้ว|Withdrawn/,{exact:true}).waitFor();assert.equal(writes,3);
 wrongEcho=true;await section.getByRole("button",{name:/รีเฟรช|Refresh/}).click();await section.getByRole("alert").waitFor();assert.equal(await section.getByText(/ถอนคำขอแล้ว|Withdrawn/,{exact:true}).count(),0);assert.equal(errors.length,0,JSON.stringify(errors));
 await ctx.close();console.log("PASS compiled order support "+width+": buyer request, seller acknowledge, withdraw, owner mismatch clears data");
 }
}finally{await browser.close()}})().catch(e=>{console.error(e);process.exitCode=1});
