/* Built Seller Center UI on canonical origin, isolated synthetic shop-scoped API fixtures.
 * No requests are sent to the live marketplace. */
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||"playwright-core");
const assert=require("node:assert/strict"),fs=require("node:fs/promises"),path=require("node:path");
const id=n=>"49000000-0000-4000-8000-"+String(n).padStart(12,"0"),shop=id(1),other=id(2),category=id(3),productId=id(4),orderId=id(5),origin="https://velseller.pages.dev",prefix="/api/auth/provisional-seller";
const fixtureProduct=(name,n,status,quantity,reserved=0)=>({id:id(n),shopId:shop,name,description:"Real API fixture description",categoryId:category,categorySlug:"fixture",status,currency:"THB",price:100,originalPrice:null,inventory:{quantity,reservedQuantity:reserved,available:quantity-reserved}});
const products=[fixtureProduct("Low stock fixture",4,"draft",5,2),fixtureProduct("Published fixture",6,"published",16,1),fixtureProduct("Review fixture",7,"pending_review",10)];
const order={id:orderId,orderNumber:"FIXTURE-ORDER-001",shopId:shop,shopName:"Fixture Shop",status:"paid",paymentStatus:"paid",paymentEnvironment:"stripe_sandbox",currency:"THB",totalSatang:"15000",shippingSatang:"3000",discountSatang:"0",createdAt:"2026-12-27T00:00:00Z",carrierName:"Fixture buyer carrier",serviceName:"Fixture service",items:[{id:id(8),productId,productName:"Low stock fixture",variantName:null,quantity:1,unitPriceSatang:"12000",subtotalSatang:"12000",imageUrl:null}]};
(async()=>{const browser=await chromium.launch({executablePath:process.env.CHROMIUM_EXECUTABLE||undefined,args:["--no-sandbox"]});try{
 for(const width of [320,390,768,1440]){
  const ctx=await browser.newContext({viewport:{width,height:844},serviceWorkers:"block"});
  let wrongOwner=false,wrongProducts=false,paging=false,swappedSession=false,returnedOrigin={postcode:"10100",province:"Bangkok",district:"Pathum Wan",subdistrict:"Lumphini",updatedAt:"2026-12-27T00:00:00Z"},writes=0;
  await ctx.route("**/*",async route=>{
   const req=route.request(),url=new URL(req.url()),p=url.pathname;
   if(url.origin!==origin)return route.abort();
   const json=(data,status=200)=>route.fulfill({status,json:status>=400?{success:false,error:{code:"UNAVAILABLE"}}:{success:true,data}});
   if(p===prefix+"/me")return json({accountType:"marketplace",shop:{id:swappedSession?other:shop,name:"Fixture Shop",status:"active",verificationStatus:"verified"},balance:null});
   if(p===prefix+"/products"){assert.equal(req.headers()["x-velnox-seller-product-shop"],shop);return json(wrongProducts?[{...products[0],shopId:other}]:paging?[...products,...Array.from({length:23},(_,i)=>fixtureProduct(i===22?"=SUM(1,2)":"Batch fixture "+String(i+1).padStart(2,"0"),40+i,"draft",1))]:products);}
   if(p===prefix+"/categories")return json([{id:category,name:"Fixture Category",nameTh:"หมวดหมู่ทดสอบ",slug:"fixture"}]);
   if(p===prefix+"/order-credits"){assert.equal(req.headers()["x-velnox-order-owner"],shop);return json({owner:wrongOwner?other:shop,currency:"THB",testOnly:true,withdrawable:false,totalSatang:"15000",items:[],nextCursor:null});}
   if(p===prefix+"/orders"){assert.equal(req.headers()["x-velnox-order-owner"],shop);return json({owner:wrongOwner?other:shop,items:[order],nextCursor:null});}
   if(p===prefix+"/orders/"+orderId){assert.equal(req.headers()["x-velnox-order-owner"],shop);return json({owner:shop,order});}
   if(p===prefix+"/notifications")return json({owner:shop,testOnly:false,items:[],unreadCount:0});
   if(p===prefix+"/fulfillment/shops/"+shop+"/origin"){
    if(req.method()==="PUT"){writes++;returnedOrigin={...req.postDataJSON(),updatedAt:"2026-12-27T00:00:00Z"};}
    return json({shopId:shop,origin:returnedOrigin,writable:true});
   }
   if(p.startsWith("/api/"))return json(null,404);
   const base=path.resolve(process.env.VELNOX_SELLER_DIST||"apps/velseller/dist");let f=path.resolve(base,"."+decodeURIComponent(p));
   if(f!==base&&!f.startsWith(base+"/"))return route.abort();
   try{if((await fs.stat(f)).isFile())return route.fulfill({path:f});}catch{}
   return route.fulfill({path:path.join(base,"index.html")});
  });
  const page=await ctx.newPage(),errors=[];page.on("pageerror",e=>errors.push(e.message));
  const overflow=async()=>assert(await page.locator("html").evaluate(el=>el.scrollWidth<=el.clientWidth+1),"overflow at "+width+" "+page.url());
  await page.goto(origin+"/seller/overview");
  await page.getByRole("heading",{name:/ภาพรวมร้านค้า|Seller overview/}).waitFor();
  await page.getByText("FIXTURE-ORDER-001").waitFor();
  await page.getByText(/฿150/).first().waitFor();
  await overflow();
  if(process.env.SELLER_WORKSPACE_SCREENSHOTS){await fs.mkdir(process.env.SELLER_WORKSPACE_SCREENSHOTS,{recursive:true});await page.screenshot({path:path.join(process.env.SELLER_WORKSPACE_SCREENSHOTS,"overview-"+width+".png"),fullPage:true});}
  const nav=page.getByRole("navigation",{name:/เมนูร้านค้า|Seller navigation/});
  assert.equal(await nav.getByRole("link").count(),8);
  if(width<1024){
   const all=page.getByRole("button",{name:/แสดงเมนูทั้งหมด|Show all menu links/});await all.waitFor();await all.click();
   assert.equal(await page.getByRole("button",{name:/ย่อเมนูทั้งหมด|Collapse all menu links/}).getAttribute("aria-expanded"),"true");
   assert(await nav.evaluate(el=>el.scrollWidth<=el.clientWidth+1));await overflow();
   if(process.env.SELLER_WORKSPACE_SCREENSHOTS)await page.screenshot({path:path.join(process.env.SELLER_WORKSPACE_SCREENSHOTS,"menu-"+width+".png")});
   await page.getByRole("button",{name:/ย่อเมนูทั้งหมด|Collapse all menu links/}).click();
  }
  await nav.getByRole("link",{name:/ภาพรวม|Overview/}).waitFor();
  assert.equal(await nav.getByRole("link",{name:/ภาพรวม|Overview/}).getAttribute("aria-current"),"page");
  // Dashboard deep links apply real filters to the same shop-scoped data.
  await page.getByRole("link",{name:/สต็อกต่ำ \/ หมด|Low \/ out of stock/}).click();
  await page.getByRole("heading",{name:/^คลังสินค้า$|^Inventory$/}).waitFor();
  await page.getByText("Low stock fixture",{exact:true}).and(page.locator(":visible")).waitFor();
  assert.equal(await page.getByText("Published fixture",{exact:true}).count(),0);
  await page.getByRole("button",{name:/ดูรายละเอียด|View details/}).click();
  await page.getByRole("dialog").getByText("Real API fixture description").waitFor();
  await page.getByRole("button",{name:/ปิดรายละเอียด|Close details/}).click();
  await page.getByRole("button",{name:/ล้างตัวกรอง|Clear filters/}).click();
  await page.getByText("Published fixture",{exact:true}).and(page.locator(":visible")).waitFor();
  if(process.env.SELLER_WORKSPACE_SCREENSHOTS)await page.screenshot({path:path.join(process.env.SELLER_WORKSPACE_SCREENSHOTS,"inventory-"+width+".png"),fullPage:true});
  await page.getByLabel(/สถานะสต็อก|Stock availability/).selectOption("reserved");
  assert.equal(await page.getByText("Review fixture",{exact:true}).count(),0);
  await overflow();
  // Inventory CSV uses all filtered rows, not merely those on the current page.
  paging=true;await page.goto(origin+"/seller/inventory");
  await page.getByText("Batch fixture 01",{exact:true}).and(page.locator(":visible")).waitFor();
  const pages=page.getByRole("navigation",{name:/หน้ารายการสินค้า|Product list pages/});
  await pages.getByRole("button",{name:/ถัดไป|Next/}).click();
  await page.getByText("=SUM(1,2)",{exact:true}).and(page.locator(":visible")).waitFor();
  const downloadPromise=page.waitForEvent("download");await page.getByRole("button",{name:/ส่งออก CSV ที่กรองแล้ว|Export filtered CSV/}).click();
  const download=await downloadPromise;assert(download.suggestedFilename().startsWith("velnox-inventory-"));const csv=await fs.readFile(await download.path(),"utf8");
  assert(csv.includes("Batch fixture 01"));assert(csv.includes("\"'=SUM(1,2)\""));assert.equal(csv.trim().split("\r\n").length,27);
  await page.getByLabel(/ค้นหา|Search/).filter({visible:true}).first().fill("Batch fixture 01");
  await page.getByText("Batch fixture 01",{exact:true}).and(page.locator(":visible")).waitFor();assert.equal(await pages.count(),0);
  assert.equal(await page.getByText("=SUM(1,2)",{exact:true}).count(),0);await overflow();paging=false;
  await nav.getByRole("link",{name:/^การจัดส่ง$|^Fulfillment$/}).click();
  await page.getByRole("heading",{name:/^การจัดส่ง$|^Fulfillment$/}).waitFor();
  await page.getByText("10100",{exact:true}).waitFor();
  await page.getByRole("button",{name:/ดูและแก้ไขต้นทาง|View and edit origin/}).click();
  const dialog=page.getByRole("dialog"),postcode=dialog.getByLabel(/รหัสไปรษณีย์ต้นทาง|Origin postcode/),save=dialog.getByRole("button",{name:/บันทึกข้อมูล|Save profile/});
  await postcode.waitFor();await postcode.fill("00000");assert(await save.isDisabled());
  await postcode.fill("10200");await save.click();await dialog.getByText(/บันทึกข้อมูลแล้ว|Profile saved/).waitFor();
  assert.equal(writes,1);await dialog.getByRole("button",{name:/Close|ปิด/}).click();
  await page.getByText("10200",{exact:true}).waitFor();await overflow();
  if(process.env.SELLER_WORKSPACE_SCREENSHOTS)await page.screenshot({path:path.join(process.env.SELLER_WORKSPACE_SCREENSHOTS,"fulfillment-"+width+".png"),fullPage:true});
  await nav.getByRole("link",{name:/ภาพรวม|Overview/}).click();await page.getByText("FIXTURE-ORDER-001").waitFor();
  await page.getByText("FIXTURE-ORDER-001").click();
  await page.getByRole("heading",{name:/รายละเอียดคำสั่งซื้อ|Order details/}).waitFor();
  await page.getByText(/Fixture buyer carrier/).waitFor();await overflow();
  // Wrong-owner responses cannot be interpreted or shown as this seller's data.
  wrongOwner=true;wrongProducts=true;await page.goto(origin+"/seller/overview");
  await page.getByText("Fixture Shop",{exact:true}).waitFor();await page.getByText(/โหลดคำสั่งซื้อไม่ได้|Order data unavailable/).waitFor();
  assert.equal(await page.getByText("FIXTURE-ORDER-001").count(),0);assert.equal(await page.getByText(/฿150/).count(),0);
  assert(await page.getByText(/ไม่พร้อม|Unavailable/).count()>=4);
  assert.equal(errors.length,0,JSON.stringify(errors));await overflow();
  wrongOwner=false;wrongProducts=false;await page.goto(origin+"/seller/inventory");
  await page.getByText("Low stock fixture",{exact:true}).and(page.locator(":visible")).waitFor();
  // A changed session must not download or leave the old inventory visible.
  let unexpectedDownload=false;page.on("download",()=>{unexpectedDownload=true;});swappedSession=true;
  await page.getByRole("button",{name:/ส่งออก CSV ที่กรองแล้ว|Export filtered CSV/}).click();
  await page.waitForURL(/\/auth\?/);assert.equal(await page.getByText("Low stock fixture",{exact:true}).count(),0);assert.equal(unexpectedDownload,false);
  await ctx.close();
  console.log("PASS seller workspace "+width+": 8 nav links, API overview, deep filters, product details, 26 rows paged + safe CSV + changed-session export denied, origin fixture write + readback, order detail, wrong-owner responses denied, no overflow");
 }
 }finally{await browser.close();}})().catch(e=>{console.error(e);process.exitCode=1});
