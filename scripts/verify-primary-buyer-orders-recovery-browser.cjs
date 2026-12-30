/* Browser fixtures against compiled VelShop: no production requests. */
const assert=require("node:assert/strict"),fs=require("node:fs/promises"),path=require("node:path");
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||"playwright");
const id=n=>"42000000-0000-4000-8000-"+String(n).padStart(12,"0"),buyer=id(1),other=id(2),shop=id(3),origin="https://velshop.pages.dev",prefix="/api/auth/provisional/commerce";
const media="/api/product-media/"+id(20),missing="/api/product-media/"+id(21),external="https://external.example.invalid/order-photo";
const item=(n,name,imageUrl)=>({id:id(n),productId:id(n+40),productName:name,variantName:null,quantity:1,unitPriceSatang:10000,subtotalSatang:10000,imageUrl});
const order=(n,status,items)=>({id:id(n),shopId:shop,shopName:"Fixture shop",orderNumber:"Fixture order "+n,status,paymentStatus:status==="pending_payment"?"unpaid":"paid",paymentEnvironment:"stripe_sandbox",currency:"THB",createdAt:"2026-12-29T12:00:00Z",carrierName:"Fixture carrier",serviceName:"Standard",totalSatang:10000*items.length+3000,shippingSatang:3000,discountSatang:0,items});
const first=order(10,"paid",[item(50,"Saved photo",origin+media),item(51,"Removed photo",origin+missing),item(52,"External image",external)]),second=order(11,"delivered",[item(53,"Later order",null)]);
const png=Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAMAAAACCAIAAAASFvFNAAAAFUlEQVR4nGMMqFjAwMDAwMDAxAADABk8AWwyUid+AAAAAElFTkSuQmCC","base64");
(async()=>{const browser=await chromium.launch({executablePath:process.env.CHROMIUM_EXECUTABLE||undefined,args:["--no-sandbox"]});try{
 for(const width of [320,390,768,1440]){
 const ctx=await browser.newContext({viewport:{width,height:844},serviceWorkers:"block"});
 let current=buyer,pageFailure="none",moreRequests=0,mediaRequests=0,missingRequests=0,externalRequests=0,writes=0;
 await ctx.route("**/*",async route=>{
  const r=route.request(),u=new URL(r.url()),p=u.pathname;
  if(u.origin!==origin){if(r.url()===external)externalRequests++;return route.abort()}
  const json=(data,status=200)=>route.fulfill({status,json:status>=400?{success:false,error:{code:"UNAVAILABLE",message:"Fixture"}}:{success:true,data}});
  if(r.method()!=="GET"){writes++;return json(null,403)}
  if(p==="/api/auth/provisional/me")return json({user:{accountType:"marketplace",accountId:current,name:"Fixture buyer",email:"buyer@example.invalid",emailVerified:false,scope:"provisional-browse"}});
  if(p==="/api/auth/provisional/status")return json({enabled:true,accountType:"marketplace",turnstileRequired:true});
  if(p===media){mediaRequests++;return route.fulfill({contentType:"image/png",body:png})}
  if(p===missing){missingRequests++;return json(null,404)}
  if(p===prefix+"/orders"){
   const expected=r.headers()["x-velnox-order-owner"];
   if(expected!==current)return json(null,403);
   if(u.searchParams.has("cursor")){
    moreRequests++;assert.equal(u.searchParams.get("cursor"),first.id);
    if(pageFailure==="transient")return json(null,503);
    if(pageFailure==="owner-changed"){current=other;return json(null,503)}
    if(pageFailure==="wrong-echo")return json({owner:other,items:[second],nextCursor:null});
    return json({owner:current,items:[second],nextCursor:null});
   }
   if(pageFailure==="initial")return json(null,503);
   return json({owner:current,items:[first],nextCursor:first.id});
  }
  if(p===prefix+"/orders/"+first.id)return r.headers()["x-velnox-order-owner"]===current?json({owner:current,order:first}):json(null,403);
  if(p.startsWith("/api/"))return json(null,404);
  const base=path.resolve(process.env.VELNOX_SHOP_DIST||"apps/velshop/dist");let f=path.resolve(base,"."+decodeURIComponent(p));if(f!==base&&!f.startsWith(base+"/"))return route.abort();
  try{if((await fs.stat(f)).isFile())return route.fulfill({path:f})}catch{}
  return route.fulfill({path:path.join(base,"index.html")});
 });
 const page=await ctx.newPage(),errs=[];page.on("pageerror",e=>errs.push(e.message));
 const saved=()=>page.getByText("Saved photo",{exact:true}),more=()=>page.getByRole("button",{name:/โหลดเพิ่ม|Load more/});
 const refresh=()=>page.getByRole("button",{name:/รีเฟรช|Refresh/});const search=()=>page.getByRole("searchbox",{name:/ค้นหาคำสั่งซื้อ|Search orders/});
 const overflow=async()=>assert(await page.locator("html").evaluate(e=>e.scrollWidth<=e.clientWidth+1),"overflow "+width);
 await page.goto(origin+"/orders?status=processing");
 const consent=page.getByRole("button",{name:/Reject non-essential|ปฏิเสธที่ไม่จำเป็น/i});if(await consent.count())await consent.click();
 await saved().waitFor();
 const article=page.locator("article").first();
 await article.locator('img[src="'+media+'"]').waitFor();await page.waitForFunction(src=>Array.from(document.images).some(i=>i.getAttribute("src")===src&&i.complete&&i.naturalWidth>0),media);
 await page.waitForFunction(src=>!Array.from(document.images).some(i=>i.getAttribute("src")===src),missing);
 assert(missingRequests>0);assert(mediaRequests>0);assert.equal(externalRequests,0);await overflow();
 // Transient failed second page preserves only previously confirmed first page
 // after rechecking /me. No false new order and cursor can retry.
 pageFailure="transient";await more().click();await page.getByRole("alert").filter({hasText:/โหลดคำสั่งซื้อเพิ่มไม่ได้|Could not load more orders/}).waitFor();
 assert.equal(await saved().count(),1);assert.equal(await page.getByText("Later order",{exact:true}).count(),0);
 pageFailure="none";await more().click();await more().waitFor({state:"hidden"});assert(moreRequests===2);
 await search().fill("Saved photo");
 await article.getByRole("link",{name:/รายละเอียด|Details/}).click();await page.waitForURL("**/orders/"+first.id);
 await page.getByText("Saved photo",{exact:true}).waitFor();
 await page.getByRole("link",{name:/ดูสถานะการจัดส่ง|View delivery status/}).click();await page.waitForURL("**/tracking");
 await page.getByRole("link",{name:/กลับไปรายละเอียด|Back to details/}).click();await page.waitForURL("**/orders/"+first.id);
 await page.getByRole("link",{name:/กลับไปคำสั่งซื้อ|Back to orders/}).click();await page.waitForURL("**/orders?status=processing");
 await search().waitFor();assert.equal(await search().inputValue(),"Saved photo");await saved().waitFor();await overflow();
 // Browser history, not only the dedicated back link: search stays in same
 // owner-bound local navigation state, never in a shared query URL.
 await page.getByRole("link",{name:/รายละเอียด|Details/}).first().click();await page.waitForURL("**/orders/"+first.id);await page.goBack();
 await search().waitFor();assert.equal(await search().inputValue(),"Saved photo");await saved().waitFor();
 pageFailure="wrong-echo";await more().click();await page.getByRole("alert").filter({hasText:/ยังไม่สามารถโหลดข้อมูลได้|Data unavailable/}).waitFor();assert.equal(await saved().count(),0);assert.equal(await search().inputValue(),"");
 pageFailure="none";await page.getByRole("button",{name:/^ลองใหม่$|^Try again$/}).click();await saved().waitFor();
 pageFailure="owner-changed";await more().click();await page.getByRole("alert").filter({hasText:/ยังไม่สามารถโหลดข้อมูลได้|Data unavailable/}).waitFor();assert.equal(await saved().count(),0);
 current=buyer;pageFailure="initial";await refresh().click();await page.getByRole("alert").filter({hasText:/ยังไม่สามารถโหลดข้อมูลได้|Data unavailable/}).waitFor();assert.equal(await saved().count(),0);
 pageFailure="none";await page.getByRole("button",{name:/^ลองใหม่$|^Try again$/}).click();await saved().waitFor();
 await search().fill("Saved photo");current=other;await page.reload();await saved().waitFor();
 assert.equal(await search().inputValue(),"","search history belongs to its original account only");
 assert.equal(externalRequests,0);assert.equal(writes,0);assert.deepEqual(errs,[]);await overflow();await ctx.close();
 console.log("PASS "+width+" real first-party order photos, inaccessible/remote fallback, transient page retry, wrong owner purge, filter/search back navigation, no writes/overflow");
 }
}finally{await browser.close()}})().catch(e=>{console.error(e);process.exitCode=1});
