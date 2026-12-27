/* Actual production-flag client in a synthetic, fully intercepted HTTPS browser.
   No network or real user data, no cloud writes. */
const assert=require("node:assert/strict"),fs=require("node:fs/promises"),path=require("node:path");
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||"playwright");
const id=n=>"39000000-0000-4000-8000-"+String(n).padStart(12,"0");
const buyer=id(1),other=id(2),shop=id(3),productId=id(4),delisted=id(5),media=id(6);
const row=(n)=>({productId:n,savedAt:"2026-12-24T07:30:00Z",product:n===delisted?null:{id:n,shopId:shop,name:n===productId?"Fixture wishlist product":"Other product "+n.slice(-3),shopName:"Fixture shop",currency:"THB",priceSatang:n===productId?"12345":String((200-Number(n.slice(-3)))*100),inStock:n!==id(100),imageMediaId:media}});
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_EXECUTABLE||undefined,args:["--no-sandbox"]});
 try{
 const {product:mapProduct}=await import("../platform/edge/legacy-catalog.mjs");
 const catalogProduct=mapProduct({id:productId,title:"Fixture wishlist product",shop_id:shop,seller_id:shop,store_name:"Fixture shop",shop_slug:"fixture",category_slug:"general",description:"Fixture only",price_satang:12345,original_price:null,stock:5,rating:0,review_count:0,created_at:"2026-01-01",updated_at:"2026-01-01"},[],true);
 const catalogShop={id:shop,sellerId:shop,name:"Fixture shop",slug:"fixture",description:"Fixture shop profile",logo:null,cover:null,imageUrl:null,announcement:null,status:"active",currency:"THB",createdAt:Date.now(),productCount:1,orderCount:0,rating:null,reviewCount:0};
 const ctx=await browser.newContext({viewport:{width:390,height:844},serviceWorkers:"block"});
 const sets=new Map([[buyer,new Set([delisted,...Array.from({length:32},(_,i)=>id(100+i))])],[other,new Set()]]);
 let active=buyer,unavailable=true,ambiguous=false,swapAfterRead=false,swapBeforeWrite=false,rejectedMismatch=0,requests=[],legacy=[],pageReads=0;
 let readOnly=false;
 const origin="https://velshop.pages.dev",prefix="/api/auth/provisional/commerce/wishlist/items",publicOrigin="https://velnox-api.ma0979354966-js91934.workers.dev";
 await ctx.route("**/*",async route=>{
  const req=route.request(),url=new URL(req.url());
  const json=(data,status=200)=>route.fulfill({status,headers:{"Access-Control-Allow-Origin":origin,"Access-Control-Allow-Credentials":"true","Content-Type":"application/json"},body:JSON.stringify(status>=400?{success:false,error:{code:status===503?"MARKETPLACE_NOT_READY":"UNAUTHORIZED"}}:{success:true,data})});
  if([origin,publicOrigin].includes(url.origin)){
   if(url.pathname==="/api/shops/"+shop)return json({shop:catalogShop,products:[catalogProduct]});
   if(url.pathname==="/api/products/"+productId)return json(catalogProduct);
   if(url.pathname==="/api/shops")return json([catalogShop]);
   if(url.pathname==="/api/products/catalog")return json({items:[catalogProduct],total:1});
   if(url.pathname==="/api/products/"+productId+"/reviews"||url.pathname==="/api/categories")return json([]);
  }
  if(url.origin===origin&&url.pathname==="/api/auth/provisional/me")return json({user:{accountType:"marketplace",accountId:active,name:"Fixture buyer",email:"buyer@example.invalid",emailVerified:false,scope:"provisional-browse"}});
  if(url.origin===origin&&url.pathname==="/api/auth/provisional/status")return json({enabled:true,turnstileRequired:true,accountType:"marketplace"});
  if(url.origin===origin&&url.pathname.startsWith(prefix)){
   assert.equal(req.headers().authorization,undefined);
   if(unavailable)return json(null,503);
   if(req.method()==="POST"&&swapBeforeWrite){swapBeforeWrite=false;active=other;}
   if(req.headers()["x-velnox-wishlist-owner"]!==active){rejectedMismatch++;return json(null,403);}
   const set=sets.get(active);assert(set);
   if(req.method()==="POST"){const data=req.postDataJSON();requests.push(data);assert.deepEqual(Object.keys(data).sort(),["productId","saved"]);assert.equal(typeof data.saved,"boolean");if(data.saved)set.add(data.productId);else set.delete(data.productId);if(ambiguous){ambiguous=false;return json(null,503)}return json(data)}
   pageReads++;
   const list=[...set],cursor=url.searchParams.get("cursor"),items=list.slice(cursor?list.indexOf(cursor)+1:0,cursor?list.indexOf(cursor)+31:30);
   const nextCursor=items.length===30&&list.indexOf(items[29])<list.length-1?items[29]:null;
   if(swapAfterRead){swapAfterRead=false;active=other;}
   return json({items:items.map(row),nextCursor,writable:!readOnly});
  }
  if(url.pathname.includes("wishlist")&&url.pathname.startsWith("/api/"))legacy.push(req.url());
  if(url.origin!==origin)return route.abort();
  if(url.pathname.startsWith("/api/"))return json(null,404);
  const base=path.resolve("apps/velshop/dist");
  let file=path.resolve(base,"."+decodeURIComponent(url.pathname));if(file!==base&&!file.startsWith(base+"/"))return route.abort();
  if(!(await fs.stat(file).catch(()=>null))?.isFile())file=path.join(base,"index.html");
  const type=({".html":"text/html",".js":"application/javascript",".css":"text/css",".svg":"image/svg+xml",".json":"application/json"})[path.extname(file)]||"application/octet-stream";
  return route.fulfill({body:await fs.readFile(file),contentType:type});
 });
 const page=await ctx.newPage();await page.goto(origin+"/wishlist");
 const consent=page.getByRole("button",{name:/ปฏิเสธที่ไม่จำเป็น|Reject non-essential/i});await consent.waitFor({timeout:10000});await consent.click();
 const main=page.locator("main"),retry=main.getByRole("button",{name:/ลองอีกครั้ง|Retry|ลองใหม่/});
 await retry.waitFor({timeout:15000});assert.equal(await main.getByText("Other product 100").count(),0);
 unavailable=false;await retry.click();
 await main.getByText("Other product 131",{exact:true}).waitFor();
 assert(pageReads>=2);
 const search=main.getByRole("searchbox",{name:/ค้นหาสินค้าหรือร้านค้า|Search products or shops/});
 await search.fill("Other product 131");assert.equal(await main.getByText("Other product 131",{exact:true}).count(),1);assert.equal(await main.getByText("Other product 100",{exact:true}).count(),0);
 await search.fill("not-found-000");await main.getByText(/ไม่พบสินค้าที่ตรง|No saved items match/).waitFor();
 await main.getByRole("button",{name:/แสดงทั้งหมด|Show all/}).click();
 const stockFilter=main.getByRole("combobox",{name:/สถานะสินค้า|Availability/});await stockFilter.selectOption("outOfStock");assert.equal(await main.getByText("Other product 100",{exact:true}).count(),1);assert.equal(await main.getByText("Other product 131",{exact:true}).count(),0);await stockFilter.selectOption("unavailable");assert.equal(await main.getByText("Other product 131",{exact:true}).count(),0);
 assert.equal(requests.length,0);
 const unavailableItem=main.getByText(/สินค้าไม่พร้อมใช้งาน|Product unavailable/);await unavailableItem.waitFor();
 const tile=unavailableItem.locator("..");assert.equal(await tile.locator("a").count(),0);await tile.getByRole("button").click();
 await unavailableItem.waitFor({state:"detached"});assert.equal(sets.get(buyer).has(delisted),false);
 await main.getByRole("button",{name:/แสดงทั้งหมด|Show all/}).click();await main.getByText("Other product 131",{exact:true}).waitFor();
 const sort=main.getByRole("combobox",{name:/เรียงลำดับ|Sort by/});await sort.selectOption("priceAsc");assert.equal(await main.getByText(/^Other product \d+$/).first().innerText(),"Other product 131");await sort.selectOption("priceDesc");assert.equal(await main.getByText(/^Other product \d+$/).first().innerText(),"Other product 100");
 assert.deepEqual(requests[0],{productId:delisted,saved:false});
 for(const width of [320,390,768,1440]){await page.setViewportSize({width,height:844});assert(await page.locator("html").evaluate(el=>el.scrollWidth<=el.clientWidth+1),"overflow "+width)}
 await page.setViewportSize({width:390,height:844});
 await page.goto(origin+"/products/"+productId);
 const heart=page.getByRole("button",{name:/เพิ่มในรายการโปรด|Add to wishlist/}).first();
 await heart.waitFor({timeout:15000});await heart.and(page.locator('[aria-pressed="false"]')).waitFor();
 await heart.click();await heart.and(page.locator('[aria-pressed="true"]')).waitFor();assert(sets.get(buyer).has(productId));
 await page.goto(origin+"/shops/"+shop);const cardHeart=page.getByRole("button",{name:/เพิ่มในรายการโปรด|Add to wishlist/}).first();
 await cardHeart.waitFor({timeout:15000});await cardHeart.and(page.locator('[aria-pressed="true"]')).waitFor();
 ambiguous=true;await cardHeart.click();await cardHeart.and(page.locator('[aria-pressed="true"]')).waitFor({state:"hidden"});assert(!sets.get(buyer).has(productId));
 // On ambiguous response, reload confirmed state before another toggle.
 const count=requests.length;await cardHeart.click();await cardHeart.and(page.locator('[aria-pressed="false"]')).waitFor();assert.equal(requests.length,count);
 await cardHeart.click();await cardHeart.and(page.locator('[aria-pressed="true"]')).waitFor();assert(sets.get(buyer).has(productId));
 // The same confirmed state appears on the original home and catalog cards.
 for(const route of ["/","/products"]){
  await page.goto(origin+route);
  const favorite=page.getByRole("button",{name:/เพิ่มในรายการโปรด|Add to wishlist/}).first();
  await favorite.waitFor({timeout:15000});
  await favorite.and(page.locator('[aria-pressed="true"]')).waitFor();
  const removal=page.waitForResponse(r=>r.url().endsWith("/wishlist/items/state")&&r.request().method()==="POST");
  await favorite.click();await removal;assert(!sets.get(buyer).has(productId));
  await favorite.and(page.locator('[aria-pressed="false"]:not([disabled])')).waitFor();
  const addition=page.waitForResponse(r=>r.url().endsWith("/wishlist/items/state")&&r.request().method()==="POST");
  await favorite.click();await addition;assert(sets.get(buyer).has(productId));
  await favorite.and(page.locator('[aria-pressed="true"]:not([disabled])')).waitFor();
 }
 await page.goto(origin+"/wishlist");await main.getByText("Fixture wishlist product",{exact:true}).waitFor();
 assert.equal(await main.getByText("฿123.45",{exact:true}).count()>=1,true);
 // Swap shared cookie after /me and before actual state write: no other owner's mutation.
 await page.goto(origin+"/products/"+productId);await heart.waitFor();await heart.and(page.locator('[aria-pressed="true"]')).waitFor();
 const beforeMismatch=requests.length;swapBeforeWrite=true;await heart.click();await heart.and(page.locator('[aria-pressed="true"]')).waitFor({state:"hidden"});
 assert.equal(rejectedMismatch,1);assert.equal(requests.length,beforeMismatch);assert(sets.get(buyer).has(productId));assert.equal(sets.get(other).size,0);
 active=buyer;
 swapAfterRead=true;await page.goto(origin+"/wishlist");await retry.waitFor({timeout:15000});assert.equal(await main.getByText("Fixture wishlist product",{exact:true}).count(),0);
 await page.goto(origin+"/wishlist");await main.getByText(/ยังไม่มีสินค้าในรายการโปรด|Your wishlist is empty|ยังไม่มีรายการโปรด/i).waitFor({timeout:15000});
 assert.equal(await main.getByText("Fixture wishlist product",{exact:true}).count(),0);assert.deepEqual(legacy,[]);
 active=buyer;readOnly=true;const beforeReadOnly=requests.length;
 await page.goto(origin+"/wishlist");await main.getByText("Fixture wishlist product",{exact:true}).waitFor();
 await main.getByText(/ดูรายการที่บันทึกไว้ได้|Saved items are available to view/).waitFor();
 assert(await main.getByRole("button",{name:/ลบ.*Fixture wishlist product|Remove.*Fixture wishlist product/}).first().isDisabled());
 await page.goto(origin+"/products/"+productId);await heart.waitFor();
 await heart.and(page.locator('[aria-pressed="true"]')).waitFor();
 assert(await heart.isDisabled());assert.equal(requests.length,beforeReadOnly);

 console.log("PASS actual built wishlist page, cursor 33 rows, null product removal only, exact price, home/catalog/detail/shop hearts, ambiguous mutation re-read, atomic expected-owner swap-before-write, account switch hides old rows, responsive 4 widths, no legacy requests");
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
