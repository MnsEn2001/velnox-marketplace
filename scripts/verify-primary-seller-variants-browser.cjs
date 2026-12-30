const {chromium}=require(process.env.PLAYWRIGHT_MODULE||"playwright-core");
const assert=require("node:assert/strict"),fs=require("node:fs/promises"),path=require("node:path");
const id=n=>"41000000-0000-4000-8000-"+String(n).padStart(12,"0"),shop=id(1),other=id(2),productId=id(3),categoryId=id(4),origin="https://velseller.pages.dev",prefix="/api/auth/provisional-seller";
(async()=>{const browser=await chromium.launch({executablePath:process.env.CHROMIUM_EXECUTABLE||undefined,args:["--no-sandbox"]});try{for(const width of [320,390,768,1440]){
 const ctx=await browser.newContext({viewport:{width,height:844},serviceWorkers:"block"});let active=shop,conflict=false,writes=0;
 const product={id:productId,shopId:shop,name:"Fixture original",description:"Fixture description",categoryId,categorySlug:"fixture",status:"draft",currency:"THB",price:100,originalPrice:null,inventory:{quantity:8,reservedQuantity:0,available:8},revision:"a".repeat(64),hasVariants:false,variants:[]};
 await ctx.route("**/*",async route=>{
  const req=route.request(),u=new URL(req.url()),p=u.pathname;
  const json=(data,status=200,code="NOT_FOUND")=>route.fulfill({status,json:status>=400?{success:false,error:{code,message:"Denied"}}:{success:true,data}});
  if(u.origin!==origin)return route.abort();
  if(p===prefix+"/me")return json({accountType:"marketplace",shop:{id:active,name:"Fixture shop",status:"active",verificationStatus:"verified"},balance:null});
  if(p===prefix+"/categories")return json([{id:categoryId,name:"Fixture",nameTh:"ทดสอบ",slug:"fixture"}]);
  if(p===prefix+"/products")return json(active===shop?[product]:[]);
  if(p===prefix+"/notifications")return json({owner:active,testOnly:false,unreadCount:0,items:[]});
  if(p.endsWith("/variants")){
   if(req.headers()["x-velnox-seller-product-shop"]!==active)return json(null,404);
   const b=req.postDataJSON();assert.deepEqual(Object.keys(b).sort(),["revision","variants"]);
   if(conflict||b.revision!==product.revision)return json(null,409,"PRODUCT_CHANGED");
   product.variants=b.variants.map((v,i)=>({id:v.id??id(i+10),name:v.name,sku:v.sku,price:v.priceBaht,stock:v.stock}));
   product.hasVariants=true;product.price=Math.min(...product.variants.map(v=>v.price));product.inventory.quantity=product.inventory.available=product.variants.reduce((a,v)=>a+v.stock,0);product.revision="b".repeat(64);writes++;
   return json(product);
  }
  if(p.startsWith("/api/"))return json(null,404);
  const base=path.resolve(process.env.VELNOX_SELLER_DIST||"apps/velseller/dist");const f=path.resolve(base,"."+decodeURIComponent(p));if(f!==base&&!f.startsWith(base+"/"))return route.abort();
  try{if((await fs.stat(f)).isFile())return route.fulfill({path:f})}catch{}
  return route.fulfill({path:path.join(base,"index.html")});
 });
 const page=await ctx.newPage(),errors=[];page.on("pageerror",e=>errors.push(e.message));await page.goto(origin+"/seller/shop");
 const open=page.getByRole("button",{name:/ตัวเลือกสินค้า|Product variants/}).filter({visible:true}).first();await open.waitFor();await open.click();
 const modal=page.getByRole("dialog");const add=modal.getByRole("button",{name:/เพิ่มตัวเลือก|Add variant/});const save=modal.getByRole("button",{name:/บันทึกตัวเลือก|Save variants/});
 assert(await save.isDisabled());await add.click();await modal.getByRole("textbox",{name:/ชื่อ เช่น สีดำ \/ M 1|Name e.g. Black \/ M 1/}).fill("Black / M");
 await modal.getByRole("textbox",{name:"SKU 1"}).fill("BK-M");
 await modal.getByRole("textbox",{name:/จำนวน 1|Stock 1/}).fill("3");
 await add.click();await modal.getByRole("textbox",{name:/ชื่อ เช่น สีดำ \/ M 2|Name e.g. Black \/ M 2/}).fill("White / L");
 await modal.getByRole("textbox",{name:"SKU 2"}).fill("WH-L");await modal.getByRole("textbox",{name:/จำนวน 2|Stock 2/}).fill("9");
 assert(await modal.getByText(/สต็อกรวม: 12|Total stock: 12/).isVisible());
 let r=page.waitForResponse(x=>x.url().endsWith("/variants")&&x.request().method()==="PATCH");await save.click();assert.equal((await r).status(),200);await modal.waitFor({state:"hidden"});assert.equal(writes,1);assert.equal(product.inventory.quantity,12);
 await open.click();assert.equal(await modal.getByRole("button",{name:/เอาตัวเลือกใหม่ออก|Remove new variant/}).count(),0);await modal.getByRole("textbox",{name:/จำนวน 1|Stock 1/}).fill("1");conflict=true;r=page.waitForResponse(x=>x.url().endsWith("/variants"));await save.click();assert.equal((await r).status(),409);assert.equal(writes,1);await page.locator("main").getByRole("alert").filter({hasText:/ข้อมูลสินค้าเปลี่ยนแปลงแล้ว|Product changed/}).waitFor();await modal.waitFor({state:"hidden"});
 assert(await page.locator("html").evaluate(el=>el.scrollWidth<=el.clientWidth+1));assert.equal(errors.length,0,JSON.stringify(errors));await ctx.close();
 console.log("PASS actual-built variants "+width+": add variants, aggregate stock, stale revision and no persisted deletion");
}}finally{await browser.close();}})().catch(e=>{console.error(e);process.exitCode=1});
