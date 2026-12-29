// Compiled seller UI with strictly intercepted canonical-origin test fixtures.
// Verify review readiness, inventory preview and real server confirmation.
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||"playwright-core");
const assert=require("node:assert/strict"),fs=require("node:fs/promises"),path=require("node:path");
const origin="https://velseller.pages.dev",prefix="/api/auth/provisional-seller",id=n=>"59000000-0000-4000-8000-"+String(n).padStart(12,"0");
const shop=id(1),category=id(2),otherCategory=id(3),readyId=id(4),blockedId=id(5),variantId=id(6);
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_EXECUTABLE||undefined,args:["--no-sandbox"]});
 try{for(const width of [320,390,768,1440]){
 const ctx=await browser.newContext({viewport:{width,height:844},serviceWorkers:"block",locale:"th-TH"});
 const make=(pid,name,cat=category)=>({id:pid,shopId:shop,name,description:"Fixture description",categoryId:cat,categorySlug:"fixture",status:"draft",currency:"THB",price:100,originalPrice:null,hasVariants:false,inventory:{quantity:8,reservedQuantity:0,available:8}});
 const ready={...make(readyId,"Ready for review"),hasVariants:true,variants:[{id:variantId,name:"Midnight blue",sku:"BLUE-42",price:100,stock:8}]};
 const blocked={...make(blockedId,"Needs attention",otherCategory),inventory:{quantity:8,reservedQuantity:2,available:6}};
 let writes=0;
 await ctx.route("**/*",async route=>{
  const req=route.request(),u=new URL(req.url()),p=u.pathname;
  if(u.origin!==origin)return route.abort();
  const json=(data,status=200)=>route.fulfill({status,json:status<400?{success:true,data}:{success:false,error:{code:"UNAVAILABLE"}}});
  if(p===prefix+"/me")return json({accountType:"marketplace",shop:{id:shop,name:"Fixture shop",status:"active",verificationStatus:"verified"},balance:null});
  if(p===prefix+"/categories")return json([{id:category,name:"Fixture category",nameTh:"หมวดหมู่ทดสอบ",slug:"fixture"}]);
  if(p===prefix+"/products"){assert.equal(req.headers()["x-velnox-seller-product-shop"],shop);return json([ready,blocked]);}
  if(p===prefix+"/notifications")return json({owner:shop,testOnly:false,unreadCount:0,items:[]});
  if(p===prefix+"/products/"+readyId+"/submit-review"){assert.equal(req.method(),"POST");assert.equal(req.headers()["x-velnox-seller-product-shop"],shop);assert.equal(req.postData(),null);writes++;ready.status="pending_review";return json(ready);}
  if(p.startsWith("/api/"))return json(null,404);
  const base=path.resolve(process.env.VELNOX_SELLER_DIST||"apps/velseller/dist");let f=path.resolve(base,"."+decodeURIComponent(p));if(f!==base&&!f.startsWith(base+"/"))return route.abort();
  try{if((await fs.stat(f)).isFile())return route.fulfill({path:f})}catch{}
  return route.fulfill({path:path.join(base,"index.html")});
 });
 const page=await ctx.newPage(),errors=[];page.on("pageerror",e=>errors.push(e.message));
 const visible=(text)=>page.getByText(text,{exact:true}).and(page.locator(":visible"));
 const overflow=async()=>assert(await page.locator("html").evaluate(e=>e.scrollWidth<=e.clientWidth+1),`overflow ${width}`);
 await page.goto(origin+"/seller/shop");
 const queue=page.getByRole("region",{name:/เตรียมสินค้าก่อนส่งตรวจ|Draft review queue/});await queue.waitFor();
 await queue.getByRole("button",{name:/ฉบับร่างที่ต้องแก้ไข|Drafts needing attention/}).click();
 await visible("Needs attention").waitFor();assert.equal(await visible("Ready for review").count(),0);
 await page.getByRole("button",{name:/^ส่งตรวจสอบ$|^Submit review$/}).filter({visible:true}).click();
 const dialog=page.getByRole("dialog");await dialog.getByText("4/6",{exact:true}).waitFor();
 assert(await dialog.getByRole("button",{name:/ยืนยันส่งตรวจสอบ|Confirm submission/}).isDisabled());
 await dialog.getByText(/แก้ไขรายการที่ระบุ|Fix the flagged items/).waitFor();assert.equal(writes,0);await overflow();
 await dialog.getByRole("button",{name:/กลับไปจัดการสินค้า|Back to products/}).click();
 await page.getByRole("button",{name:/^สต็อก$|^Stock$/}).filter({visible:true}).click();
 await dialog.getByText(/จำนวนที่คาดว่าจะขายได้หลังบันทึก|Estimated available after save/).waitFor();
 const stock=dialog.getByRole("textbox",{name:/จำนวนสินค้าทั้งหมด|Total stock/});
 const save=dialog.getByRole("button",{name:/บันทึกจำนวน|Save stock/});assert(await save.isDisabled());
 await stock.fill("1");assert(await save.isDisabled());await dialog.getByText(/จำนวนต้องเป็นเลขจำนวนเต็ม|Enter a whole number/).waitFor();
 await stock.fill("9");await dialog.getByText("7",{exact:true}).waitFor();assert(await save.isEnabled());await overflow();
 await dialog.getByRole("button",{name:/ยกเลิก|Cancel/}).click();assert.equal(writes,0);
 await page.getByRole("button",{name:/ล้างตัวกรอง|Clear filters/}).click();
 const search=page.getByRole("textbox",{name:/ค้นหา|Search/}).filter({visible:true}).first();
 for(const filter of ["Midnight blue","BLUE-42","Fixture category BLUE-42",readyId]){
   await search.fill(filter);await visible("Ready for review").waitFor();assert.equal(await visible("Needs attention").count(),0);
 }
 await queue.getByRole("button",{name:/ผ่านเช็คเบื้องต้น|Precheck passed/}).click();
 await visible("Ready for review").waitFor();assert.equal(await visible("Needs attention").count(),0);
 await page.getByRole("button",{name:/^ส่งตรวจสอบ$|^Submit review$/}).filter({visible:true}).click();
 await dialog.getByText("6/6",{exact:true}).waitFor();await overflow();assert(await dialog.evaluate(e=>e.scrollWidth<=e.clientWidth+1),"review dialog overflow");
 if(process.env.SELLER_REVIEW_SHOTS){await fs.mkdir(process.env.SELLER_REVIEW_SHOTS,{recursive:true});await page.screenshot({animations:"disabled",path:path.join(process.env.SELLER_REVIEW_SHOTS,"review-"+width+".png")});}
 await dialog.getByRole("button",{name:/ยืนยันส่งตรวจสอบ|Confirm submission/}).click();await dialog.waitFor({state:"hidden"});assert.equal(writes,1);assert.equal(ready.status,"pending_review");
 assert.equal(await visible("Ready for review").count(),0);await page.getByRole("button",{name:/ล้างตัวกรอง|Clear filters/}).click();await visible("Ready for review").waitFor();
 await page.getByText(/ส่งตรวจสอบแล้ว ยังไม่ได้เผยแพร่|Submitted for review; not published/).waitFor();
 await overflow();assert.equal(errors.length,0,JSON.stringify(errors));await ctx.close();
 console.log("PASS seller review "+width+": readiness filtered; blocked submission; inventory preview without write; variant/SKU/category/ID search; exact owner pending-review submit; no overflow");
 }}finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1});
