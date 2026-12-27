/* Actual compiled VelSeller UI, isolated shop-scoped HTTP fixtures. This script
 * does not contact any real API, submit authentication, or create real orders. */
const assert=require("node:assert/strict"),fs=require("node:fs/promises"),path=require("node:path");
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||"playwright-core");
const id=n=>"59000000-0000-4000-8000-"+String(n).padStart(12,"0"),shop=id(1),other=id(2),origin="https://velseller.pages.dev",prefix="/api/auth/provisional-seller";
const item=(n,name)=>({id:id(100+n),productId:id(200+n),productName:name,variantName:"Fixture variant",quantity:1,unitPriceSatang:"10000",subtotalSatang:"10000",imageUrl:null});
const order=(n,status,paymentStatus,name,total,day)=>({id:id(n),shopId:shop,shopName:"Fixture Shop",orderNumber:"TEST-ORDER-"+n,status,paymentStatus,paymentEnvironment:"stripe_sandbox",currency:"THB",totalSatang:String(total),shippingSatang:"3000",discountSatang:"0",createdAt:"2026-12-"+day+"T10:00:00Z",carrierName:"Buyer carrier "+n,serviceName:"Standard",items:[item(n,name)]});
const a=order(10,"pending_payment","unpaid","Awaiting fixture",13000,"24"),b=order(11,"paid","paid","Paid fixture",41000,"25"),c=order(12,"processing","paid","Processing fixture",31000,"26"),d=order(13,"shipped","paid","Shipped fixture",19000,"23"),e=order(14,"delivered","paid","Delivered fixture",13000,"22");
const rows=[a,b,c,d,e];
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_EXECUTABLE||undefined,args:["--no-sandbox"]});
 try{
 for(const width of [320,390,768,1440]){
  const ctx=await browser.newContext({viewport:{width,height:844},serviceWorkers:"block"});
  let owner=shop,wrongRow=false,wrongEcho=false,switchAfterRead=false,supportStatus="requested",writes=0,reads=0;
  const requestId=id(90);
  await ctx.route("**/*",async route=>{
   const req=route.request(),u=new URL(req.url()),p=u.pathname;
   if(u.origin!==origin)return route.abort();
   const json=(data,status=200)=>route.fulfill({status,json:status>=400?{success:false,error:{code:"FORBIDDEN"}}:{success:true,data}});
   if(p===prefix+"/me")return json({accountType:"marketplace",shop:{id:owner,name:"Fixture Shop",status:"active",verificationStatus:"verified"},balance:null});
   if(p===prefix+"/shops/"+shop+"/profile"){assert.equal(req.headers()["x-velnox-seller-product-shop"],owner);assert.equal(req.method(),"GET");return json({id:shop,name:"Fixture Shop",description:"Fixture profile description",slug:"fixture-shop",status:"active",verificationStatus:"verified",revision:"a".repeat(64)});}
   if(p===prefix+"/notifications")return json({owner,testOnly:false,unreadCount:0,items:[]});
   if(p===prefix+"/orders"){
    const requested=req.headers()["x-velnox-order-owner"];assert.equal(requested,owner);reads++;
    const cursor=u.searchParams.get("cursor");
    if(cursor)assert.equal(cursor,c.id);
    const data=cursor?[d,e]:[a,b,c];
    const response={owner:wrongEcho?other:owner,items:wrongRow?[{...data[0],shopId:other}]:data,nextCursor:wrongRow?null:cursor?null:c.id};
    if(switchAfterRead){owner=other;switchAfterRead=false;}
    return json(response);
   }
   if(p.startsWith(prefix+"/orders/")){
    assert.equal(req.headers()["x-velnox-order-owner"],owner);
    const row=rows.find(row=>p.endsWith(row.id));
    return row?json({owner:wrongEcho?other:owner,order:wrongRow?{...row,shopId:other}:row}):json(null,404);
   }
   if(p===prefix+"/order-credits"){
    assert.equal(req.headers()["x-velnox-order-owner"],owner);
    return json({owner:wrongEcho?other:owner,currency:"THB",testOnly:true,withdrawable:false,totalSatang:"41000",items:[{orderId:b.id,shopId:wrongRow?other:shop,shopName:b.shopName,creditedSatang:b.totalSatang,creditedAt:b.createdAt}],nextCursor:null});
   }
   if(p===prefix+"/order-support/"+b.id){
    assert.equal(req.headers()["x-velnox-support-owner"],owner);
    if(req.method()==="POST"){writes++;assert.equal(req.postDataJSON().action,"acknowledge");assert.equal(req.postDataJSON().requestId,requestId);supportStatus="acknowledged";}
    return json({owner,orderId:b.id,testOnly:false,requestOnly:true,paymentEnvironment:"stripe_sandbox",canCancel:false,canReturn:false,items:[{id:requestId,kind:"cancel",reason:"ordered_by_mistake",status:supportStatus,createdAt:b.createdAt,updatedAt:b.createdAt}]});
   }
   if(p.startsWith("/api/"))return json(null,404);
   const base=path.resolve(process.env.VELNOX_SELLER_DIST||"apps/velseller/dist");let f=path.resolve(base,"."+decodeURIComponent(p));
   if(f!==base&&!f.startsWith(base+"/"))return route.abort();
   if(!(await fs.stat(f).catch(()=>null))?.isFile())f=path.join(base,"index.html");
   return route.fulfill({path:f});
  });
  const page=await ctx.newPage(),errors=[];page.on("pageerror",err=>errors.push(err.message));
  const main=()=>page.locator("main");
  const row=name=>main().getByRole("article").filter({hasText:name});
  const overflow=async()=>assert(await page.locator("html").evaluate(el=>el.scrollWidth<=el.clientWidth+1),"overflow at "+width+" "+page.url());
  const expectCount=async(n)=>{await page.waitForFunction(n=>document.querySelectorAll("main article").length===n,n);assert.equal(await main().getByRole("article").count(),n);};
  const refresh=()=>main().getByRole("button",{name:/^รีเฟรช$|^Refresh$/}).first();
  const clear=()=>main().getByRole("button",{name:/ล้างตัวกรอง|Clear filters/}).first();
  const alert=()=>main().getByRole("alert").filter({hasText:/ยังไม่สามารถโหลดข้อมูลได้|Data unavailable/});
  const capture=async name=>{if(process.env.SELLER_JOURNEY_SCREENSHOTS){await fs.mkdir(process.env.SELLER_JOURNEY_SCREENSHOTS,{recursive:true});await page.evaluate(()=>window.scrollTo(0,0));await page.screenshot({path:path.join(process.env.SELLER_JOURNEY_SCREENSHOTS,name+"-"+width+".png"),fullPage:true});}};
  await page.goto(origin+"/seller/orders");
  await row(b.orderNumber).waitFor();await expectCount(3);await overflow();await capture("order-list");
  await main().getByRole("button",{name:/รอดำเนินการ|To process/}).click();await page.waitForURL(/status=ready/);await expectCount(2);
  assert.equal(await row(a.orderNumber).count(),0);
  const search=main().getByRole("searchbox",{name:/ค้นหาคำสั่งซื้อ|Search orders/});
  await search.fill("processing fixture");await expectCount(1);
  await search.fill("not-present");await main().getByText(/ไม่พบคำสั่งซื้อในรายการที่โหลดแล้ว|No matching loaded orders/).waitFor();
  await search.fill("");await main().getByLabel(/เรียงตาม|Sort by/).selectOption("highest");await page.waitForFunction(n=>document.querySelector("main article")?.textContent.includes(n),b.orderNumber);
  await main().getByLabel(/สถานะการชำระเงิน|Payment status/).selectOption("unpaid");await main().getByText(/ไม่พบคำสั่งซื้อในรายการที่โหลดแล้ว|No matching loaded orders/).waitFor();
  await clear().click();await row(b.orderNumber).waitFor();await expectCount(3);
  await main().getByRole("button",{name:/โหลดเพิ่ม|Load more/}).click();await row(e.orderNumber).waitFor();await expectCount(5);
  await main().getByRole("button",{name:/กำลังจัดส่ง|Shipped/}).click();await expectCount(1);await row(d.orderNumber).waitFor();await clear().click();
  await main().getByRole("button",{name:/รอดำเนินการ|To process/}).click();
  await row(b.orderNumber).getByRole("link",{name:/รายละเอียด|Details/}).click();await main().getByRole("heading",{name:/รายละเอียดคำสั่งซื้อ|Order details/}).waitFor();
  await main().getByText(b.carrierName+" · "+b.serviceName,{exact:true}).waitFor();
  const support=main().getByRole("region",{name:/คำขอเกี่ยวกับคำสั่งซื้อ|Order support requests/});
  await support.getByRole("button",{name:/รับทราบคำขอ|Acknowledge request/}).click();
  await support.getByText(/ร้านค้ารับทราบแล้ว|Acknowledged/,{exact:true}).waitFor();
  assert.equal(writes,1);await overflow();await capture("order-detail");
  await main().getByRole("link",{name:/กลับไปคำสั่งซื้อ|Back to orders/}).click();await page.waitForURL(/status=ready/);await row(b.orderNumber).waitFor();assert.equal(await row(a.orderNumber).count(),0);
  await clear().click();
  // A valid envelope with a foreign shop row is still rejected.
  wrongRow=true;await refresh().click();await alert().waitFor();await expectCount(0);
  wrongRow=false;await refresh().click();await row(b.orderNumber).waitFor();
  // Account changes after a response has been returned are also denied.
  switchAfterRead=true;await refresh().click();await alert().waitFor();await expectCount(0);owner=shop;
  await refresh().click();await row(b.orderNumber).waitFor();
  // Pagination account mismatch is blocked before requesting any other-shop data.
  owner=other;const before=reads;await main().getByRole("button",{name:/โหลดเพิ่ม|Load more/}).click();await alert().waitFor();assert.equal(reads,before);await expectCount(0);owner=shop;
  await page.goto(origin+"/seller/income");await main().getByText(/ยอดจำลองสะสม|Total simulated credits/).waitFor();await main().getByText("฿410",{exact:true}).waitFor();await overflow();await capture("finance");
  await main().getByRole("link",{name:new RegExp(b.id)}).click();await main().getByText(b.orderNumber,{exact:true}).waitFor();await overflow();
  wrongRow=true;await page.goto(origin+"/seller/income");await alert().waitFor();assert.equal(await main().getByText(/ยอดจำลองสะสม|Total simulated credits/).count(),0);
  wrongRow=false;wrongEcho=true;await refresh().click();await alert().waitFor();assert.equal(await main().getByText(/ยอดจำลองสะสม|Total simulated credits/).count(),0);
  wrongEcho=false;await page.goto(origin+"/seller/profile");const field=main().getByLabel(/ชื่อร้านค้า|Shop name/);await field.waitFor();assert.equal(await field.inputValue(),"Fixture Shop");
  await field.fill("Unsaved fixture name");await main().getByRole("button",{name:/คืนค่าก่อนแก้ไข|Discard changes/}).click();assert.equal(await field.inputValue(),"Fixture Shop");
  assert.equal(await main().getByRole("link",{name:/การจัดส่ง|Shipping profile/}).getAttribute("href"),"/seller/fulfillment");await overflow();await capture("profile");
  // Resuming an existing profile with a different session must hide that profile.
  owner=other;await page.evaluate(()=>window.dispatchEvent(new Event("focus")));await main().getByRole("alert").waitFor();assert.equal(await field.count(),0);assert.equal(writes,1);
  assert.equal(errors.length,0,JSON.stringify(errors));await overflow();await ctx.close();
  console.log("PASS seller journey "+width+": status deep-link, loaded-only search/filter/sort, pagination, details, cancellation acknowledgement fixture, owner and row mismatch fail closed, credit drilldown, profile discard/link/session denial, no overflow");
 }
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1});
