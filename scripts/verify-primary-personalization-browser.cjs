const assert=require("node:assert/strict"),fs=require("node:fs/promises"),path=require("node:path");
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||"playwright-core");
const id=n=>"41000000-0000-4000-8000-"+String(n).padStart(12,"0"),owner=id(1),other=id(2),shop=id(3),productId=id(4),recId=id(5),origin="https://velshop.pages.dev";
(async()=>{const {product:map}=await import("../platform/edge/legacy-catalog.mjs");
const published=map({id:productId,title:"Fixture Viewed Product",shop_id:shop,seller_id:shop,store_name:"Fixture Shop",shop_slug:"fixture",category_slug:"general",description:"Fixture only",price_satang:10000,original_price:null,stock:5,rating:0,review_count:0,created_at:"2026-01-01",updated_at:"2026-01-01"},[]);
const related=map({id:recId,title:"Fixture Related Product",shop_id:shop,seller_id:shop,store_name:"Fixture Shop",shop_slug:"fixture",category_slug:"general",description:"Fixture only",price_satang:15000,original_price:null,stock:5,rating:0,review_count:0,created_at:"2026-01-01",updated_at:"2026-01-01"},[]);
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_EXECUTABLE||undefined,args:["--no-sandbox"]});try{
 for(const width of [320,390,768,1440]){
 const ctx=await browser.newContext({viewport:{width,height:844},locale:"th-TH",serviceWorkers:"block"});let enabled=false,recent=[],picks=[],views=0,guest=false,wrong=false,oldTracking=0;
 await ctx.route("**/*",async route=>{
  const r=route.request(),u=new URL(r.url()),p=u.pathname;
  if(![origin,"https://velnox-api.ma0979354966-js91934.workers.dev"].includes(u.origin))return route.abort();
  const json=(data,status=200)=>route.fulfill({status,headers:{"Access-Control-Allow-Origin":origin,"Access-Control-Allow-Credentials":"true"},json:status===200?{success:true,data}:{success:false,error:{code:"UNAUTHORIZED"}}});
  if(p==="/api/auth/provisional/me")return guest?json(null,401):json({user:{accountType:"marketplace",accountId:owner,name:"Fixture",email:"fixture@example.invalid",emailVerified:false,scope:"provisional-browse"}});
  if(p==="/api/auth/provisional/status")return json({enabled:true,turnstileRequired:true,accountType:"marketplace"});
  if(p==="/api/auth/provisional/commerce/profile")return json({id:owner,name:"Fixture",email:"fixture@example.invalid",phone:null,avatarUrl:null,coverUrl:null,memberSince:1798000000000,emailVerified:false});
  if(p==="/api/auth/provisional/personalization"){
   assert(!guest);assert.equal(r.headers()["x-velnox-personalization-owner"],owner);
   if(r.method()==="POST"){
    const a=r.postDataJSON();if(a.action==="enable")enabled=true;
    else if(a.action==="disable"){enabled=false;recent=[];picks=[];}
    else if(a.action==="clear"){recent=[];picks=[];}
    else if(a.action==="view"){assert(enabled);assert.equal(Object.keys(a).length,2);assert([productId,recId].includes(a.productId));views++;recent=[{productId:a.productId,name:a.productId===productId?published.name:related.name,shopName:"Fixture Shop",viewedAt:"2026-12-25T00:00:00Z"}];picks=[{productId:a.productId===productId?recId:productId,name:a.productId===productId?"Fixture Related Product":"Fixture Viewed Product",shopName:"Fixture Shop"}];}
    else assert.fail("Unexpected action");
   }
   return json({owner:wrong?other:owner,enabled,windowDays:30,recent,recommendations:picks});
  }
  if(p.includes("/events/track")){oldTracking++;return json({});}
  if(p==="/api/products/catalog")return json({items:[published,related],total:2});
  if(p==="/api/products/"+productId)return json(published);if(p==="/api/products/"+recId)return json(related);
  if(p.includes("/reviews"))return json({items:[],total:0,avgRating:0,distribution:{1:0,2:0,3:0,4:0,5:0},myReview:null,hasMore:false});
  if(p.startsWith("/api/categories")||p==="/api/shops")return json([]);
  if(p.startsWith("/api/"))return json(null,401);
  if(u.origin!==origin)return route.abort();
  const base=path.resolve(process.env.VELNOX_SHOP_DIST||"apps/velshop/dist");let f=path.resolve(base,"."+decodeURIComponent(p));if(f!==base&&!f.startsWith(base+"/"))return route.abort();
  try{if((await fs.stat(f)).isFile())return route.fulfill({path:f})}catch{}
  return route.fulfill({path:path.join(base,"index.html")});
 });
 const page=await ctx.newPage();await page.goto(origin+"/products/"+productId);
 const consent=page.getByRole("button",{name:/Reject non-essential|ปฏิเสธที่ไม่จำเป็น/i});if(await consent.count())await consent.click();
 await page.getByText("Fixture Viewed Product",{exact:true}).first().waitFor();await page.waitForTimeout(350);assert.equal(views,0);
 await page.goto(origin+"/profile/account");const panel=page.getByRole("region",{name:/การแนะนำและความเป็นส่วนตัว|Recommendations and privacy/});
 await panel.getByRole("button",{name:/เปิดการแนะนำ|Enable recommendations/}).click();await panel.getByText(/เปิดการแนะนำตามความสนใจ|Personalized recommendations enabled/).waitFor();
 await page.goto(origin+"/products/"+productId);await page.getByText("Fixture Viewed Product",{exact:true}).first().waitFor();
 await page.waitForFunction(()=>true);for(let i=0;i<20&&!views;i++)await page.waitForTimeout(100);assert.equal(views,1);
 await page.goto(origin+"/");const rail=page.getByRole("region",{name:/สินค้าตามความสนใจ|Personalized products/});
 const relatedLink=rail.getByRole("link",{name:/Fixture Related Product/});await relatedLink.waitFor();assert.equal(await relatedLink.getAttribute("href"),"/products/"+recId);
 await page.goto(origin+"/profile/account");await panel.getByRole("button",{name:/ล้างประวัติการดู|Clear view history/}).click();await panel.getByText(/ยังไม่มีประวัติการดู|No recent views/).waitFor();
 await panel.getByRole("button",{name:/ปิดและล้างประวัติ|Disable and clear history/}).click();await panel.getByText(/ปิดการแนะนำตามความสนใจ|Personalized recommendations disabled/).waitFor();
 await page.goto(origin+"/products/"+recId);await page.getByText("Fixture Related Product",{exact:true}).first().waitFor();await page.waitForTimeout(350);assert.equal(views,1);
 assert.equal(oldTracking,0);
 assert(await page.locator("html").evaluate(e=>e.scrollWidth<=e.clientWidth+1));
 await ctx.close();console.log("PASS personalization actual UI "+width+": no tracking default OFF, enable/view/recommend, clear/disable; old anonymous tracking parked");
 }
}finally{await browser.close()}})().catch(e=>{console.error(e);process.exitCode=1});
