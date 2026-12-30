const {chromium}=require(process.env.PLAYWRIGHT_MODULE||"playwright-core");
const assert=require("node:assert/strict"),fs=require("node:fs/promises"),path=require("node:path");
const id=n=>"41000000-0000-4000-8000-"+String(n).padStart(12,"0"),shop=id(1),other=id(2),productId=id(3),categoryId=id(4),origin="https://velseller.pages.dev",prefix="/api/auth/provisional-seller";
(async()=>{const browser=await chromium.launch({executablePath:process.env.CHROMIUM_EXECUTABLE||undefined,args:["--no-sandbox"]});try{for(const width of [320,390,768,1440]){
 const ctx=await browser.newContext({viewport:{width,height:844},serviceWorkers:"block"});let active=shop,conflict=false,swap=false,writes=0;
 const product={id:productId,shopId:shop,name:"Fixture original",description:"Fixture description",categoryId,categorySlug:"fixture",status:"draft",currency:"THB",price:100,originalPrice:null,inventory:{quantity:8,reservedQuantity:0,available:8},revision:"a".repeat(64),hasVariants:false};
 await ctx.route("**/*",async route=>{
  const req=route.request(),u=new URL(req.url()),p=u.pathname;
  const json=(data,status=200,code="NOT_FOUND")=>route.fulfill({status,json:status>=400?{success:false,error:{code,message:"Denied"}}:{success:true,data}});
  if(u.origin!==origin)return route.abort();
  if(p===prefix+"/me")return json({accountType:"marketplace",shop:{id:active,name:"Fixture shop",status:"active",verificationStatus:"verified"},balance:null});
  if(p===prefix+"/categories")return json([{id:categoryId,name:"Fixture",nameTh:"ทดสอบ",slug:"fixture"}]);
  if(p===prefix+"/products")return json(active===shop?[product]:[]);
  if(p===prefix+"/notifications")return json({owner:active,testOnly:false,unreadCount:0,items:[]});
  if(p.endsWith("/details")){
   if(swap){swap=false;active=other;}
   if(req.headers()["x-velnox-seller-product-shop"]!==active)return json(null,404);
   const b=req.postDataJSON();assert.deepEqual(Object.keys(b).sort(),["categoryId","description","name","originalPriceBaht","priceBaht","revision"]);
   if(conflict||b.revision!==product.revision)return json(null,409,"PRODUCT_CHANGED");
   product.name=b.name;product.description=b.description;product.price=b.priceBaht;product.originalPrice=b.originalPriceBaht;product.revision="b".repeat(64);writes++;
   return json(product);
  }
  if(p.startsWith("/api/"))return json(null,404);
  const base=path.resolve(process.env.VELNOX_SELLER_DIST||"apps/velseller/dist");const f=path.resolve(base,"."+decodeURIComponent(p));if(f!==base&&!f.startsWith(base+"/"))return route.abort();
  try{if((await fs.stat(f)).isFile())return route.fulfill({path:f})}catch{}
  return route.fulfill({path:path.join(base,"index.html")});
 });
 const page=await ctx.newPage(),errors=[];page.on("pageerror",e=>errors.push(e.message));await page.goto(origin+"/seller/shop");
 const edit=page.getByRole("button",{name:/แก้ไขข้อมูลสินค้า|Edit product details/}).filter({visible:true}).first();await edit.waitFor();await edit.click();
 const modal=page.getByRole("dialog");await modal.getByRole("textbox",{name:/ชื่อสินค้า|Product name/}).fill("Edited fixture");
 assert.equal(await modal.getByText(/^จำนวนสินค้า$|^Total quantity$/).count(),0);
 let response=page.waitForResponse(r=>r.url().endsWith("/details")&&r.request().method()==="PATCH");await modal.getByRole("button",{name:/บันทึกฉบับร่าง|Save draft/}).click();assert.equal((await response).status(),200);await modal.waitFor({state:"hidden"});assert.equal(writes,1);assert.equal(product.inventory.quantity,8);assert.equal(product.name,"Edited fixture");
 await edit.click();await modal.getByRole("textbox",{name:/ชื่อสินค้า|Product name/}).fill("Stale fixture");conflict=true;response=page.waitForResponse(r=>r.url().endsWith("/details")&&r.request().method()==="PATCH");await modal.getByRole("button",{name:/บันทึกฉบับร่าง|Save draft/}).click();assert.equal((await response).status(),409);assert.equal(writes,1);assert.equal(product.name,"Edited fixture");
 await page.locator("main").getByRole("alert").filter({hasText:/ข้อมูลสินค้าเปลี่ยนแปลงแล้ว|Product changed/}).waitFor();await modal.waitFor({state:"hidden"});assert(await page.locator("html").evaluate(el=>el.scrollWidth<=el.clientWidth+1));
 conflict=false;await page.getByRole("button",{name:/รีเฟรชข้อมูล|Refresh data/}).click();await edit.waitFor();await edit.click();await modal.getByRole("textbox",{name:/ชื่อสินค้า|Product name/}).fill("Different fixture");
 swap=true;response=page.waitForResponse(r=>r.url().endsWith("/details")&&r.request().method()==="PATCH");await modal.getByRole("button",{name:/บันทึกฉบับร่าง|Save draft/}).click();assert.equal((await response).status(),404);await page.locator("main").getByRole("alert").filter({hasText:/บัญชีร้านค้าเปลี่ยนหรือยืนยันสิทธิ์ไม่ได้หลังส่งคำขอ|Shop session changed or could not be verified after/}).waitFor();await modal.waitFor({state:"hidden"});assert.equal(writes,1);assert.equal(errors.length,0,JSON.stringify(errors));await ctx.close();
 console.log("PASS actual-built draft edit "+width+": metadata only, unchanged stock, stale revision and wrong shop blocked");
}}finally{await browser.close();}})().catch(e=>{console.error(e);process.exitCode=1});
