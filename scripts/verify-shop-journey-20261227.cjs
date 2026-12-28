// Buyer portal end-to-end UI: compiled app and intercepted APIs only.
// Deliberately never forwards a request to actual Cloudflare or Stripe.
const assert=require("node:assert/strict"),fs=require("node:fs/promises"),path=require("node:path");
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||"playwright-core");
const origin="https://velshop.pages.dev";
const id=n=>"62000000-0000-4000-8000-"+String(n).padStart(12,"0"),owner=id(1),other=id(2),shop=id(3),pid=id(4),otherProduct=id(5),oid=id(6);
const order={id:oid,shopId:shop,shopName:"Fixture shop",orderNumber:"Fixture order",status:"paid",paymentStatus:"paid",paymentEnvironment:"stripe_sandbox",currency:"THB",createdAt:"2026-12-25T12:00:00Z",carrierName:"Fixture carrier",serviceName:"Standard",totalSatang:13000,shippingSatang:3000,discountSatang:0,items:[{id:id(7),productId:pid,productName:"Fixture order line",variantName:"Black",quantity:1,unitPriceSatang:10000,subtotalSatang:10000,imageUrl:null}]};
(async()=>{
 const {product:map}=await import("../platform/edge/legacy-catalog.mjs");
 const raw={shop_id:shop,seller_id:shop,store_name:"Fixture shop",shop_slug:"fixture",category_slug:"general",description:"Fixture description only",price_satang:10000,stock:10,rating:0,review_count:0,created_at:"2026-12-25",updated_at:"2026-12-25"};
 const product=map({...raw,id:pid,title:"[ทดสอบ] Fixture phone case"},[{id:id(8),product_id:pid,name:"Black",price_satang:17900,stock:3}]),recommended=map({...raw,id:otherProduct,title:"Fixture recommended product"});
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_EXECUTABLE||undefined,args:["--no-sandbox"]});try{
 for(const width of [320,390,768,1440]){
 const ctx=await browser.newContext({viewport:{width,height:844},locale:"th-TH",serviceWorkers:"block"});let wrong=false,status="paid",ownerRequests=0,mutation=0,reviewStub=false;const errors=[];
 await ctx.route("**/*",async route=>{
  const r=route.request(),u=new URL(r.url()),p=u.pathname;
  if(![origin,"https://velnox-api.ma0979354966-js91934.workers.dev"].includes(u.origin))return route.abort();
  const resp=(data,code=200)=>route.fulfill({status:code,headers:{"Access-Control-Allow-Origin":origin,"Access-Control-Allow-Credentials":"true"},json:code===200?{success:true,data}:{success:false,error:{code:"UNAVAILABLE"}}});
  if(p==="/api/products/catalog")return resp({items:[product,recommended],total:2});
  if(p==="/api/products/"+pid)return resp(product);
  if(p==="/api/products/"+pid+"/reviews"){if(r.method()!=="GET")mutation++;return reviewStub?resp({reviews:[],total:0}):resp(null,503);}
  if(p.startsWith("/api/categories")||p==="/api/shops"||p==="/api/announcements")return resp([]);
  if(p==="/api/auth/provisional/me")return resp({user:{accountType:"marketplace",accountId:owner,name:"Fixture buyer",email:"fixture@example.invalid",emailVerified:false,scope:"provisional-browse"}});
  if(p==="/api/auth/provisional/status")return resp({enabled:true,turnstileRequired:true,accountType:"marketplace"});
  if(p==="/api/auth/provisional/commerce/orders/"+oid){
   assert.equal(r.headers()["x-velnox-order-owner"],owner);ownerRequests++;
   return resp({owner:wrong?other:owner,order:{...order,status,paymentStatus:status==="cancelled"?"unpaid":"paid"}});
  }
  if(p==="/api/auth/provisional/commerce/order-support/"+oid)return resp({owner,orderId:oid,requestOnly:true,testOnly:false,paymentEnvironment:"stripe_sandbox",canCancel:status==="paid",canReturn:false,items:[]});
  if(p.startsWith("/api/")){if(r.method()!=="GET")mutation++;return resp(null,404);}
  if(u.origin!==origin)return route.abort();
  const base=path.resolve(process.env.VELNOX_SHOP_DIST||"apps/velshop/dist");let f=path.resolve(base,"."+decodeURIComponent(p));if(f!==base&&!f.startsWith(base+"/"))return route.abort();
  if(!(await fs.stat(f).catch(()=>null))?.isFile())f=path.join(base,"index.html");
  return route.fulfill({path:f});
 });
 const page=await ctx.newPage();page.on("pageerror",e=>errors.push(e.message));
 const overflow=async()=>assert(await page.locator("html").evaluate(el=>el.scrollWidth<=el.clientWidth+1),"overflow "+width+" "+page.url());
 const screenshot=async(name)=>{if(process.env.VELNOX_SHOP_JOURNEY_SHOTS){await fs.mkdir(process.env.VELNOX_SHOP_JOURNEY_SHOTS,{recursive:true});await page.screenshot({path:path.join(process.env.VELNOX_SHOP_JOURNEY_SHOTS,name+"-"+width+".png"),fullPage:true});}};
 await page.goto(origin+"/products/"+pid);await page.getByText("Fixture description only",{exact:true}).waitFor();
 const assertNoMerchantSeo=async()=>{
  assert.equal(await page.locator('head meta[name="robots"]').getAttribute("content"),"noindex, nofollow");
  assert.equal(await page.locator('head script[type="application/ld+json"]').count(),0,"prelaunch must not advertise merchant offers");
  assert.equal(await page.locator('head meta[property="og:type"]').getAttribute("content"),"website");
 };
 await assertNoMerchantSeo();
 await page.getByText(/สินค้าทดสอบเท่านั้น|Test item only/).waitFor();await page.getByText(/เลือกขนส่งด้วยตัวเอง|Choose your delivery/).waitFor();
 assert.equal(await page.getByRole("button",{name:/^รายละเอียด$|^Details$/}).getAttribute("aria-pressed"),"true");
 await page.getByRole("button",{name:/เลือกตัวเลือก|Select options|เลือกสินค้า|Choose options/}).first().click();
 const dialog=page.getByRole("dialog");await dialog.getByRole("button",{name:/Black/}).click();await dialog.getByText(/179/).first().waitFor();
 await dialog.getByRole("button",{name:/Close|ปิด/}).click();await dialog.waitFor({state:"hidden"});
 await page.getByRole("button",{name:/^แนะนำ$|^Recommended$/}).click();await page.getByText("Fixture recommended product",{exact:true}).first().waitFor();await overflow();
 await screenshot("product");
 // Both a 503 and an old false-success envelope must be visibly unavailable;
 // no authenticated review writer is shown until verified-purchase persistence exists.
 for(const stub of [false,true]){
  reviewStub=stub;
  if(stub){await page.reload();await page.getByText("Fixture description only",{exact:true}).waitFor();}
  await page.getByRole("button",{name:/^รีวิว|^Reviews/}).first().click();
  await page.getByText(/การเขียนรีวิวยังไม่เปิดให้บริการ|Writing reviews is not available yet/).waitFor();
  await page.getByText(/ไม่สามารถโหลดรีวิวได้|Failed to load reviews/).waitFor();
  assert.equal(await page.getByRole("button",{name:/^ส่งรีวิว$|^Submit review$/}).count(),0);
  assert.equal(await page.locator("textarea").count(),0);assert.equal(mutation,0);await overflow();
 }
 await screenshot("reviews-unavailable");
 // Direct product load and real client-side links must leave no commercial metadata.
 await page.getByRole("link",{name:/ตลาด|^Market$/}).first().click();await page.waitForURL(origin+"/products");
 await page.getByText("[ทดสอบ] Fixture phone case",{exact:true}).first().waitFor();
 await page.waitForFunction(()=>/^(สินค้าทั้งหมด|All products) — VelShop$/.test(document.title));
 await assertNoMerchantSeo();

 await page.goto(origin+"/orders/"+oid);await page.getByText(order.orderNumber,{exact:true}).waitFor();await page.getByRole("region",{name:/คำขอเกี่ยวกับคำสั่งซื้อ|Order support requests/}).getByRole("button",{name:/ขอยกเลิกคำสั่งซื้อ|Request cancellation/}).waitFor();
 assert.equal(await page.locator('[aria-current="step"]').count(),1);
 await page.getByRole("link",{name:/ดูสถานะการจัดส่ง|View delivery status/}).click();await page.waitForURL("**/tracking");await page.getByRole("heading",{name:/ติดตามคำสั่งซื้อ|Track order/}).waitFor();
 await page.getByText(/ยังไม่มีข้อมูลติดตามพัสดุ|No carrier tracking events/).waitFor();assert(await page.getByText(/Fixture carrier/).isVisible());assert.equal(await page.getByRole("region",{name:/คำขอเกี่ยวกับคำสั่งซื้อ|Order support requests/}).count(),0);await overflow();await screenshot("tracking");
 wrong=true;await page.getByRole("button",{name:/รีเฟรช|Refresh/}).click();await page.getByRole("alert").waitFor();assert.equal(await page.getByText(order.orderNumber).count(),0);
 wrong=false;await page.getByRole("button",{name:/รีเฟรช|Refresh/}).click();await page.getByText(order.orderNumber,{exact:true}).waitFor();
 await page.getByRole("link",{name:/ดูสถานะการชำระเงิน|View payment status/}).click();await page.waitForURL("**/pay");await page.getByRole("heading",{name:/สถานะการชำระเงิน|Payment status/}).waitFor();await page.getByText(/ไม่เริ่มชำระเงินซ้ำ|does not retry a payment/).waitFor();await overflow();assert(ownerRequests>=4);
 status="cancelled";await page.goto(origin+"/orders/"+oid);await page.getByText(order.orderNumber,{exact:true}).waitFor();assert.equal(await page.locator('[aria-current="step"]').count(),0);await screenshot("order");
 await page.goto(origin+"/help");await page.getByRole("heading",{name:/งานที่ใช้บ่อย|Popular tasks/}).waitFor();assert.equal(await page.getByRole("navigation",{name:/ข้อมูลนโยบาย|Policies/}).locator("a").count(),3);await overflow();await screenshot("help");
 assert.equal(errors.length,0,JSON.stringify(errors));assert.equal(mutation,0,"unexpected writes");await ctx.close();
 console.log("PASS buyer journey "+width+": default product details, authentic recommendation response, variant price, unavailable reviews (503 and legacy stub), order/tracking/payment state, wrong owner cleared, canceled status, help links; no mutations or overflow");
 }
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1});
