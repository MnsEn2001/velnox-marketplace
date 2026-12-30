const assert=require("node:assert/strict"),fs=require("node:fs/promises"),path=require("node:path");
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||"playwright-core");
// Compiled original UI only; all requests intercepted, no production auth or mutation.
const origin="https://velshop.pages.dev",id=n=>"42000000-0000-4000-8000-"+String(n).padStart(12,"0"),shop=id(1);
(async()=>{const {product:map,parseLegacy}=await import("../platform/edge/legacy-catalog.mjs");
const make=(n,title,stock,date,reviews)=>map({id:id(n),title,shop_id:shop,seller_id:shop,store_name:"Fixture Shop",shop_slug:"fixture",category_slug:"general",description:"Fixture only",price_satang:10000,original_price:null,stock,rating:0,review_count:reviews,created_at:date,updated_at:date});
const rows=[make(2,"Fixture Unavailable",0,"2026-12-24",0),make(3,"[ทดสอบ] Fixture Available",5,"2026-12-23",0),make(4,"Fixture Older",2,"2026-12-22",0)];
const cats=[{id:"general",slug:"general",name:"General",display_name:"General",parentId:null,level:1,productCount:3,children:[]}];
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_EXECUTABLE||undefined,args:["--no-sandbox"]});
try{for(const width of [320,390,768,1440]){
 const ctx=await browser.newContext({viewport:{width,height:844},locale:"th-TH",serviceWorkers:"block"});let stockRequested=false;
 await ctx.route("**/*",async route=>{
  const u=new URL(route.request().url());if(![origin,"https://velnox-api.ma0979354966-js91934.workers.dev"].includes(u.origin))return route.abort();
  const p=u.pathname,json=(data,status=200)=>route.fulfill({status,headers:{"Access-Control-Allow-Origin":origin,"Access-Control-Allow-Credentials":"true"},json:status===200?{success:true,data}:{success:false,error:{code:"UNAUTHORIZED"}}});
  if(p==="/api/products/catalog"){const q=parseLegacy(u.searchParams);if(q.inStock)stockRequested=true;const list=q.inStock?rows.filter(x=>x.inventory.available>0):rows;return json({items:list,total:list.length});}
  if(p.startsWith("/api/categories"))return json(cats);if(p==="/api/shops"||p==="/api/announcements")return json([]);
  if(p==="/api/auth/provisional/status")return json({enabled:true,marketplace:true,turnstileRequired:true});
  if(p.startsWith("/api/"))return json(null,401);
  if(u.origin!==origin)return route.abort();const base=path.resolve(process.env.VELNOX_SHOP_DIST||"apps/velshop/dist");const f=path.resolve(base,"."+decodeURIComponent(p));if(f!==base&&!f.startsWith(base+"/"))return route.abort();
  try{if((await fs.stat(f)).isFile())return route.fulfill({path:f})}catch{}return route.fulfill({path:path.join(base,"index.html")});
 });
 const page=await ctx.newPage();await page.goto(origin+"/");
 const h=page.getByRole("heading",{name:/^(สินค้าใหม่|New arrivals)$/});await h.waitFor();
 const rail=h.locator("xpath=ancestor::section[1]");
 await rail.getByRole("link",{name:/Fixture Available/}).first().waitFor();
 assert.equal(await rail.getByRole("link",{name:/Fixture Unavailable/}).count(),0);
 await page.getByTestId("catalog-fixture-notice").waitFor();assert(await page.getByTestId("test-listing-label").count()>0);
 assert.equal(await page.getByText(/อิงจากยอดขายจริง|Ranked by real sales/).count(),0);
 assert.equal(await page.getByRole("tablist",{name:"categoryStrip.ariaLabel"}).count(),0);
 const view=rail.getByRole("link",{name:/ดูทั้งหมด|View all/});
 assert.equal(await view.getAttribute("href"),"/products?sort=newest&inStock=1");
 const fetched=page.waitForResponse(r=>{const u=new URL(r.url());return u.pathname==="/api/products/catalog"&&["1","true"].includes(u.searchParams.get("inStock"))});
 await view.click();await page.waitForURL("**/products?sort=newest&inStock=1");await fetched;await page.getByRole("heading",{name:/สินค้าทั้งหมด|All products/}).first().waitFor();
 await page.getByRole("link",{name:/Fixture Available/}).first().waitFor();
 assert(stockRequested);await page.getByTestId("catalog-fixture-notice").waitFor();assert.equal(await page.getByTestId("test-listing-label").count(),1);
 assert.equal(await page.getByRole("link",{name:/Fixture Unavailable/}).count(),0);
 assert.equal(await page.getByText("products.allCategories",{exact:true}).count(),0);
 assert(await page.locator("html").evaluate(e=>e.scrollWidth<=e.clientWidth+1));
 await ctx.close();console.log("PASS catalog truth original UI "+width+" no fake sales, real-stock new arrivals, translated filter and server-filter link");
}}finally{await browser.close()}})().catch(e=>{console.error(e);process.exitCode=1});
