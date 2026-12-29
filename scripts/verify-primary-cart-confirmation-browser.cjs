const {chromium}=require(process.env.PLAYWRIGHT_MODULE||"playwright-core");
const assert=require("node:assert/strict"),fs=require("node:fs/promises"),path=require("node:path");
const id=n=>"41000000-0000-4000-8000-"+String(n).padStart(12,"0"),shop=id(1),buyer=id(2),pid=id(3),variant=id(4),line=id(5),other=id(6),origin="https://velshop.pages.dev",prefix="/api/auth/provisional/commerce";
(async()=>{const {product:mapProduct}=await import("../platform/edge/legacy-catalog.mjs");
const published=mapProduct({id:pid,title:"Fixture Published Product",shop_id:shop,seller_id:shop,store_name:"Fixture Shop",shop_slug:"fixture",category_slug:"general",description:"Fixture only",price_satang:10000,original_price:null,stock:5,rating:0,review_count:0,created_at:"2026-01-01",updated_at:"2026-01-01"},[{id:variant,product_id:pid,name:"Black / M",price_satang:10000,stock:5}]);
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_EXECUTABLE||undefined,args:["--no-sandbox"]});try{for(const width of [320,390,768,1440]){
 const ctx=await browser.newContext({viewport:{width,height:844},locale:"th-TH",serviceWorkers:"block"});
 let mode="stock",items=[],posts=0,owner=buyer,releaseResponse;
 await ctx.route("**/*",async route=>{
  const r=route.request(),u=new URL(r.url()),p=u.pathname;
  if(![origin,"https://velnox-api.ma0979354966-js91934.workers.dev"].includes(u.origin))return route.abort();
  const json=(data,status=200,code="UNAVAILABLE")=>route.fulfill({status,headers:{"Access-Control-Allow-Origin":origin,"Access-Control-Allow-Credentials":"true"},json:status>=400?{success:false,error:{code}}:{success:true,data}});
  if(p==="/api/auth/provisional/me")return json({user:{accountType:"marketplace",accountId:owner,name:"Fixture buyer",email:"fixture@example.invalid",emailVerified:false,scope:"provisional-browse"}});
  if(p==="/api/auth/provisional/status")return json({enabled:true,accountType:"marketplace",turnstileRequired:true});
  if(p===prefix+"/cart")return json({items,testOnly:false});
  if(p===prefix+"/cart/add"){
   posts++;assert.equal(r.headers()["x-velnox-commerce-owner"],buyer);assert.deepEqual(r.postDataJSON(),{productId:pid,variantId:variant,quantity:1});
   if(mode==="stock")return json(null,409,"STOCK_UNAVAILABLE");
   if(mode==="malformed")return json({items:[],testOnly:false});
   if(mode==="swap"){owner=other;return json(null,403,"FORBIDDEN")}
   await new Promise(resolve=>{releaseResponse=resolve});
   items=[{id:line,productId:pid,variantId:variant,productName:"Fixture product",variantName:"Black / M",quantity:1,priceSnapshot:100,availableStock:5,shopId:shop,shopName:"Fixture shop",eligible:true}];
   return json({items,id:line,quantity:1,testOnly:false});
  }
  if(p.startsWith("/api/")){
   if(p==="/api/products/catalog")return json({items:[published],total:1});
   if(p==="/api/products/"+pid)return json(published);
   if(p.startsWith("/api/categories")||p==="/api/shops")return json([]);
   return json(null,404);
  }
  if(u.origin!==origin)return route.abort();
  const base=path.resolve(process.env.VELNOX_SHOP_DIST||"apps/velshop/dist");const f=path.resolve(base,"."+decodeURIComponent(p));if(f!==base&&!f.startsWith(base+"/"))return route.abort();
  try{if((await fs.stat(f)).isFile())return route.fulfill({path:f})}catch{}
  return route.fulfill({path:path.join(base,"index.html")});
 });
 const page=await ctx.newPage(),errors=[];page.on("pageerror",e=>errors.push(e.message));await page.goto(origin+"/products/"+pid);
 const selector=page.getByRole("button",{name:/เลือกตัวเลือก|Select options|เลือกสินค้า|Choose options/}).first();await selector.waitFor({timeout:15000});await selector.click();
 const modal=page.getByRole("dialog");await modal.getByRole("button",{name:/Black \/ M/}).click();
 const add=()=>modal.getByRole("button",{name:/เพิ่มลงตะกร้า|ใส่ตะกร้า|Add to cart/}).last();
 let res=page.waitForResponse(r=>r.url().endsWith("/cart/add"));await add().click();assert.equal((await res).status(),409);
 await page.getByText(/จำนวนสินค้าคงเหลือเปลี่ยนไป|Available stock changed/).waitFor();assert(await modal.isVisible());assert.equal(items.length,0);
 mode="malformed";res=page.waitForResponse(r=>r.url().endsWith("/cart/add"));await add().click();assert.equal((await res).status(),200);
 await page.getByText(/ยังยืนยันการเพิ่มลงตะกร้าไม่ได้|could not confirm the add/).waitFor();assert(await modal.isVisible());assert.equal(items.length,0);
 mode="ok";let req=page.waitForRequest(r=>r.url().endsWith("/cart/add"));await add().click();await req;
 assert(await modal.isVisible());assert(await add().isDisabled(),"pending add must block duplicate taps");assert.equal(posts,3);assert.equal(items.length,0);assert.equal(await page.getByText(/เพิ่มลงตะกร้าสำเร็จ|Added to cart successfully/).count(),0);
 while(!releaseResponse)await new Promise(r=>setTimeout(r,10));releaseResponse();await modal.waitFor({state:"hidden"});
 await page.getByText(/เพิ่มลงตะกร้าสำเร็จ|Added to cart successfully/).waitFor();assert.equal(items.length,1);assert.equal(posts,3);
 assert.equal(errors.length,0,JSON.stringify(errors));assert(await page.locator("html").evaluate(el=>el.scrollWidth<=el.clientWidth+1));await ctx.close();
 console.log("PASS actual-built cart confirmation "+width+": stock reject, malformed 200, delayed success exact variant and no false toast");
}}finally{await browser.close();}})().catch(e=>{console.error(e);process.exitCode=1});
