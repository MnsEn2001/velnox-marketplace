/* Actual original Seller UI, synthetic HTTPS fixtures only. */
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||"playwright-core");
const assert=require("node:assert/strict"),fs=require("node:fs/promises"),path=require("node:path");
const id=n=>"39000000-0000-4000-8000-"+String(n).padStart(12,"0");
const shop=id(1),other=id(2),productId=id(3),cat=id(4),origin="https://velseller.pages.dev",prefix="/api/auth/provisional-seller";
(async()=>{const browser=await chromium.launch({executablePath:process.env.CHROMIUM_EXECUTABLE||undefined,args:["--no-sandbox"]});
try{for(const width of [320,390,768,1440]){
 const ctx=await browser.newContext({viewport:{width,height:844},serviceWorkers:"block"});
 let active=shop,swapBeforeWrite=false,rejected=0,writes=0;
 const product={id:productId,shopId:shop,name:"Fixture product",description:"Fixture",categoryId:cat,categorySlug:"fixture",status:"draft",currency:"THB",price:100,originalPrice:null,inventory:{quantity:5,reservedQuantity:0,available:5}};
 const errors=[];
 await ctx.route("**/*",async route=>{
  const r=route.request(),u=new URL(r.url()),p=u.pathname;
  const json=(data,status=200)=>route.fulfill({status,contentType:"application/json",body:JSON.stringify(status>=400?{success:false,error:{code:"NOT_FOUND",message:"Fixture denied"}}:{success:true,data})});
  if(u.origin!==origin)return route.abort();
  if(p===prefix+"/me")return json({accountType:"marketplace",shop:{id:active,name:"Fixture shop",status:"active",verificationStatus:"verified"},balance:null});
  if(p.startsWith(prefix+"/products")||p===prefix+"/categories"){
   if(r.method()!=="GET"&&swapBeforeWrite){swapBeforeWrite=false;active=other}
   if(r.headers()["x-velnox-seller-product-shop"]!==active){rejected++;return json(null,404)}
   if(p===prefix+"/categories")return json([{id:cat,name:"Fixture",nameTh:"ทดสอบ",slug:"fixture"}]);
   if(p===prefix+"/products")return json(active===shop?[product]:[]);
   if(p.endsWith("/stock")){assert.equal(active,shop);const q=r.postDataJSON().totalQuantity;product.inventory.quantity=q;product.inventory.available=q;writes++;return json(product)}
   if(p.endsWith("/submit-review")){assert.equal(active,shop);product.status="pending_review";writes++;return json(product)}
   return json(null,404);
  }
  if(p.startsWith("/api/"))return json(null,404);
  const base=path.resolve("apps/velseller/dist");let f=path.resolve(base,"."+decodeURIComponent(p));
  if(f!==base&&!f.startsWith(base+"/"))return route.abort();
  try{if((await fs.stat(f)).isFile())return route.fulfill({path:f})}catch{}
  return route.fulfill({path:path.join(base,"index.html")});
 });
 const page=await ctx.newPage();page.on("pageerror",e=>errors.push(e.message));await page.goto(origin+"/seller/shop");
 const stock=page.getByRole("button",{name:/^สต็อก$|^Stock$/}).filter({visible:true}).first();await stock.waitFor({timeout:15000});
 await stock.click();const dialog=page.getByRole("dialog");const qty=dialog.getByRole("textbox",{name:/จำนวนสินค้าทั้งหมด|Total stock/});await qty.fill("8");
 let result=page.waitForResponse(r=>r.url().endsWith("/stock")&&r.request().method()==="PATCH");await dialog.getByRole("button",{name:/บันทึกจำนวน|Save stock/}).click();assert.equal((await result).status(),200);await dialog.waitFor({state:"hidden"});assert.equal(product.inventory.quantity,8);
 const review=page.getByRole("button",{name:/^ส่งตรวจสอบ$|^Submit review$/}).filter({visible:true}).first();await review.click();
 swapBeforeWrite=true;result=page.waitForResponse(r=>r.url().endsWith("/submit-review"));await dialog.getByRole("button",{name:/ยืนยันส่งตรวจสอบ|Confirm submission/}).click();assert.equal((await result).status(),404);
 assert.equal(rejected,1);assert.equal(writes,1);assert.equal(product.status,"draft");
 // A rejected write under a changed shop discards the stale dialog/catalog. The
 // seller must deliberately reload the original scope before another operation.
 await page.locator("main").getByRole("alert").filter({hasText:/บัญชีร้านค้าเปลี่ยนหรือยืนยันสิทธิ์ไม่ได้หลังส่งคำขอ|Shop session changed or could not be verified after/}).waitFor();
 await dialog.waitFor({state:"hidden"});assert.equal(await page.getByText("Fixture product",{exact:true}).count(),0);
 active=shop;await page.getByRole("button",{name:/รีเฟรชข้อมูล|Refresh data/}).click();await review.waitFor();await review.click();
 result=page.waitForResponse(r=>r.url().endsWith("/submit-review"));await dialog.getByRole("button",{name:/ยืนยันส่งตรวจสอบ|Confirm submission/}).click();assert.equal((await result).status(),200);await dialog.waitFor({state:"hidden"});assert.equal(product.status,"pending_review");assert.equal(writes,2);
 assert.equal(errors.length,0,JSON.stringify(errors));assert(await page.locator("html").evaluate(e=>e.scrollWidth<=e.clientWidth+1));
 console.log("PASS seller product owner browser "+width+": normal stock, wrong-shop review blocked and stale modal discarded, deliberate reload then expected pending review");
 await ctx.close();
}}finally{await browser.close()}})().catch(e=>{console.error(e);process.exitCode=1});
