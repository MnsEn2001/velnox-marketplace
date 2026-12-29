const {chromium}=require(process.env.PLAYWRIGHT_MODULE||"playwright-core");
const assert=require("node:assert/strict"),fs=require("node:fs/promises"),path=require("node:path");
const id=n=>"41000000-0000-4000-8000-"+String(n).padStart(12,"0"),shop=id(1),pid=id(3),origin="https://velshop.pages.dev";
(async()=>{const {product:mapProduct}=await import("../platform/edge/legacy-catalog.mjs");
const published=mapProduct({id:pid,title:"Fixture Published Product",shop_id:shop,seller_id:shop,store_name:"Fixture Shop",shop_slug:"fixture",category_slug:"general",description:"Fixture only",price_satang:10000,original_price:null,stock:5,rating:0,review_count:0,created_at:"2026-01-01",updated_at:"2026-01-01"},[{id:id(5),product_id:pid,name:"Black / M",price_satang:10000,stock:3},{id:id(6),product_id:pid,name:"White / L",price_satang:17900,stock:2},{id:id(7),product_id:pid,name:"Red / S",price_satang:12000,stock:0}]);
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_EXECUTABLE||undefined,args:["--no-sandbox"]});try{for(const width of [320,390,768,1440]){
 let failProduct=true;
 const ctx=await browser.newContext({viewport:{width,height:844},locale:"th-TH",serviceWorkers:"block"});
 await ctx.route("**/*",async route=>{
  const r=route.request(),u=new URL(r.url()),p=u.pathname;
  if(![origin,"https://velnox-api.ma0979354966-js91934.workers.dev"].includes(u.origin))return route.abort();
  if(p.startsWith("/api/")){
   let data;if(p==="/api/products/catalog")data={items:[published],total:1};else if(p==="/api/products/"+pid){if(failProduct){return route.fulfill({status:503,json:{success:false,error:{code:"TEMPORARY"}}});}data=published;}else if(p.startsWith("/api/categories")||p==="/api/shops")data=[];else return route.fulfill({status:401,json:{success:false,error:{code:"UNAUTHORIZED"}}});
   return route.fulfill({status:200,headers:{"Access-Control-Allow-Origin":origin,"Access-Control-Allow-Credentials":"true"},json:{success:true,data}});
  }
  if(u.origin!==origin)return route.abort();
  const base=path.resolve(process.env.VELNOX_SHOP_DIST||"apps/velshop/dist");const f=path.resolve(base,"."+decodeURIComponent(p));if(f!==base&&!f.startsWith(base+"/"))return route.abort();
  try{if((await fs.stat(f)).isFile())return route.fulfill({path:f})}catch{}
  return route.fulfill({path:path.join(base,"index.html")});
 });
 const page=await ctx.newPage(),errors=[];page.on("pageerror",e=>errors.push(e.message));await page.goto(origin+"/products/"+pid);
 await page.getByRole("heading",{name:/โหลดสินค้าไม่สำเร็จ|Could not load product/}).waitFor();failProduct=false;await page.getByRole("button",{name:/ลองอีกครั้ง|Retry/}).click();
 const selector=page.getByRole("button",{name:/เลือกตัวเลือก|Select options|เลือกสินค้า|Choose options/}).first();
 await selector.waitFor({timeout:15000});await selector.click();
 const modal=page.getByRole("dialog");await modal.getByText("White / L",{exact:true}).first().waitFor();
 const red=modal.getByRole("button",{name:/Red \/ S/});assert(await red.isDisabled());
 const buy=modal.getByRole("button",{name:/ซื้อเลย|Buy now/});assert(await buy.isDisabled(),"must choose a valid variant first");
 await modal.getByRole("button",{name:/White \/ L/}).click();
 await modal.getByText(/179/).first().waitFor();
 assert(await buy.isEnabled());assert.equal(await modal.getByRole("button",{name:/White \/ L/}).getAttribute("aria-pressed"),"true");
 const inc=modal.getByRole("button",{name:/เพิ่มจำนวน|Increase quantity/}),dec=modal.getByRole("button",{name:/ลดจำนวน|Decrease quantity/});
 await inc.click();await modal.getByText("฿358",{exact:true}).waitFor();assert(await inc.isDisabled(),"stock cap");await dec.click();
 await modal.getByRole("button",{name:/White \/ L/}).click();assert(await buy.isDisabled(),"clearing selection removes buy eligibility");
 await modal.getByRole("button",{name:/Black \/ M/}).click();await modal.getByText("฿100",{exact:true}).first().waitFor();assert(await buy.isEnabled());
 const bounds=await modal.boundingBox();assert(bounds&&bounds.y>=-1&&bounds.y+bounds.height<=845,"dialog must fit viewport "+JSON.stringify(bounds));
 if(process.env.VELNOX_VARIANT_SHOTS){await fs.mkdir(process.env.VELNOX_VARIANT_SHOTS,{recursive:true});await page.screenshot({path:path.join(process.env.VELNOX_VARIANT_SHOTS,"variant-"+width+".png")});}

 assert.equal(errors.length,0,JSON.stringify(errors));assert(await page.locator("html").evaluate(el=>el.scrollWidth<=el.clientWidth+1));await ctx.close();
 console.log("PASS actual-built buyer variant selector "+width+": retry, exact price and subtotal, no invalid selection, stock cap, viewport fit");
}}finally{await browser.close();}})().catch(e=>{console.error(e);process.exitCode=1});
