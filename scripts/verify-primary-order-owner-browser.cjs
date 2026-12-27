// Actual compiled buyer/seller UI; isolated fixture, no live data.
const assert=require("node:assert/strict"),fs=require("node:fs/promises"),path=require("node:path");
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||"playwright");
const id=n=>"31000000-0000-4000-8000-"+String(n).padStart(12,"0"),buyer=id(1),other=id(2),shop=id(3),shop2=id(4);
const item={id:id(9),productId:id(10),productName:"Fixture order product",variantName:null,quantity:1,unitPriceSatang:10000,subtotalSatang:10000,imageUrl:null};
const order={id:id(11),shopId:shop,shopName:"Fixture shop",orderNumber:"Fixture order one",status:"paid",paymentStatus:"paid",paymentEnvironment:"stripe_sandbox",currency:"THB",createdAt:"2026-12-24T15:00:00Z",carrierName:"Fixture courier",serviceName:"Standard",totalSatang:13000,shippingSatang:3000,discountSatang:0,items:[item]};
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_EXECUTABLE||undefined,args:["--no-sandbox"]});
 try{
 const ctx=await browser.newContext({viewport:{width:390,height:844},serviceWorkers:"block"});let currentBuyer=buyer,currentShop=shop,buyerRequests=0,sellerRequests=0,mismatch=0,swap=false,wrongEcho=false;
 await ctx.route("**/*",async route=>{
  const r=route.request(),u=new URL(r.url()),seller=u.origin==="https://velseller.pages.dev";
  if(!seller&&u.origin!=="https://velshop.pages.dev")return route.abort();
  const json=(data,status=200)=>route.fulfill({status,json:status===200?{success:true,data}:{success:false,error:{code:"FORBIDDEN"}}});
  if(u.pathname==="/api/auth/provisional/me")return json({user:{accountType:"marketplace",accountId:currentBuyer,name:"Fixture buyer",email:"fixture@example.invalid",emailVerified:false,scope:"provisional-browse"}});
  if(u.pathname==="/api/auth/provisional/status")return json({enabled:true,turnstileRequired:true,accountType:"marketplace"});
  if(u.pathname==="/api/auth/provisional-seller/me")return json({accountType:"marketplace",shop:{id:currentShop,name:"Fixture shop",verificationStatus:"verified",status:"active"},balance:null});
  if(/\/api\/auth\/(provisional\/commerce|provisional-seller)\/(orders|order-credits)/.test(u.pathname)){
   if(seller)sellerRequests++;else buyerRequests++;
   if(swap){swap=false;if(seller)currentShop=shop2;else currentBuyer=other;}
   const expected=seller?currentShop:currentBuyer;
   if(r.headers()["x-velnox-order-owner"]!==expected){mismatch++;return json(null,403);}
   const owner=wrongEcho?other:expected;if(u.pathname.endsWith("order-credits"))return json({owner,currency:"THB",testOnly:true,withdrawable:false,totalSatang:"13000",items:[{orderId:order.id,shopId:shop,shopName:"Fixture shop",creditedSatang:13000,creditedAt:order.createdAt}],nextCursor:null});
   if(u.pathname.endsWith(order.id))return json({owner,order});
   return json({owner,items:[order],nextCursor:order.id});
  }
  if(u.pathname.startsWith("/api/"))return json(null,404);
  const base=path.resolve("apps",seller?"velseller":"velshop","dist");let f=path.resolve(base,"."+decodeURIComponent(u.pathname));if(f!==base&&!f.startsWith(base+"/"))return route.abort();
  if(!(await fs.stat(f).catch(()=>null))?.isFile())f=path.join(base,"index.html");
  const type=({".html":"text/html",".js":"application/javascript",".css":"text/css",".svg":"image/svg+xml",".json":"application/json"})[path.extname(f)]||"application/octet-stream";
  return route.fulfill({body:await fs.readFile(f),contentType:type});
 });
 const page=await ctx.newPage();
 const refresh=()=>page.getByRole("button",{name:/รีเฟรช|Refresh/});
 const product=()=>page.getByText(item.productName,{exact:true});
 await page.goto("https://velshop.pages.dev/orders");await product().waitFor({timeout:15000});assert(buyerRequests>0);
 const reject=page.getByRole("button",{name:/ปฏิเสธที่ไม่จำเป็น|Reject non-essential/});if(await reject.count())await reject.click();
 for(const width of [320,390,768,1440]){await page.setViewportSize({width,height:844});assert(await page.locator("html").evaluate(el=>el.scrollWidth<=el.clientWidth+1),"buyer overflow "+width);}
 swap=true;await page.getByRole("button",{name:/โหลดเพิ่ม|Load more/}).click();await page.getByRole("alert").filter({hasText:/ยังไม่สามารถโหลดข้อมูลได้|Data unavailable/}).waitFor();assert.equal(await product().count(),0);assert(mismatch>0);
 currentBuyer=buyer;wrongEcho=true;await refresh().click();await page.getByRole("alert").filter({hasText:/ยังไม่สามารถโหลดข้อมูลได้|Data unavailable/}).waitFor();assert.equal(await product().count(),0);
 wrongEcho=false;await refresh().click();await product().waitFor();
 await page.goto("https://velshop.pages.dev/orders/"+order.id);await product().waitFor();
 await page.goto("https://velseller.pages.dev/seller/orders");await product().waitFor();assert(sellerRequests>0);
 for(const width of [320,390,768,1440]){await page.setViewportSize({width,height:844});assert(await page.locator("html").evaluate(el=>el.scrollWidth<=el.clientWidth+1),"seller overflow "+width);}
 currentShop=shop2;const prior=sellerRequests;await page.getByRole("button",{name:/โหลดเพิ่ม|Load more/}).click();await page.getByRole("alert").filter({hasText:/ยังไม่สามารถโหลดข้อมูลได้|Data unavailable/}).waitFor();assert.equal(await product().count(),0);assert.equal(sellerRequests,prior);
 currentShop=shop;swap=true;await refresh().click();await page.getByRole("alert").filter({hasText:/ยังไม่สามารถโหลดข้อมูลได้|Data unavailable/}).waitFor();assert.equal(await product().count(),0);assert(mismatch>=2);
 currentShop=shop;await page.goto("https://velseller.pages.dev/seller/income");await page.getByText(/ยอดจำลองสะสม|Total simulated credits/).waitFor();
 wrongEcho=true;await refresh().click();await page.getByRole("alert").filter({hasText:/ยังไม่สามารถโหลดข้อมูลได้|Data unavailable/}).waitFor();assert.equal(await page.getByText(/ยอดจำลองสะสม|Total simulated credits/).count(),0);
 console.log("PASS built order history, detail and simulated credits: cross-account cookie swap and invalid owner response clear private UI; seller and buyer 320/390/768/1440");
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1});
