/* Real-built VelSeller on its canonical origin with isolated synthetic responses.
 * All network requests are intercepted. No production account or order writes. */
const assert=require("node:assert/strict"),fs=require("node:fs/promises"),path=require("node:path");
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||"playwright-core");
const id=n=>"87000000-0000-4000-8000-"+String(n).padStart(12,"0"),shop=id(1),other=id(2),origin="https://velseller.pages.dev",prefix="/api/auth/provisional-seller";
const order=n=>({id:id(n),orderNumber:"FIXTURE-SUPPORT-"+n,shopId:shop,shopName:"Fixture shop",status:"paid",paymentStatus:"paid",paymentEnvironment:"stripe_sandbox",currency:"THB",totalSatang:"13000",shippingSatang:"3000",discountSatang:"0",createdAt:"2026-12-20T09:00:00Z",carrierName:"Fixture buyer carrier",serviceName:"Standard",items:[{id:id(100+n),productId:id(200+n),productName:"Fixture product "+n,variantName:null,quantity:1,unitPriceSatang:"10000",subtotalSatang:"10000",imageUrl:null}]});
const rows=Array.from({length:10},(_,n)=>order(n+10));
const makeCase=(n,kind,status)=>({id:id(n+2000),kind,reason:kind==="return"?"damaged":"ordered_by_mistake",status,createdAt:"2026-12-21T09:00:00Z",updatedAt:"2026-12-22T09:00:00Z"});
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_EXECUTABLE||undefined,args:["--no-sandbox"]});
 try{for(const width of [320,390,768,1440]){
  const context=await browser.newContext({viewport:{width,height:844},serviceWorkers:"block"});
  let owner=shop,wrongEcho=false,wrongOrder=false,switchAfter=false,supportReads=0,activeReads=0,maxReads=0,writes=0,unavailable=true,caseAcknowledged=false;
  const counts=new Map();
  await context.route("**/*",async route=>{
   const req=route.request(),u=new URL(req.url()),p=u.pathname;
   if(u.origin!==origin)return route.abort();
   const json=(data,status=200)=>route.fulfill({status,json:status>=400?{success:false,error:{code:"UNAVAILABLE"}}:{success:true,data}});
   if(p===prefix+"/me"){
    if(switchAfter&&supportReads>=switchAfter){owner=other;switchAfter=false;}
    return json({accountType:"marketplace",shop:{id:owner,name:"Fixture shop",status:"active",verificationStatus:"verified"},balance:null});
   }
   if(p===prefix+"/products")return json([]);
   if(p===prefix+"/notifications")return json({owner,testOnly:false,items:[],unreadCount:0});
   if(p===prefix+"/order-credits")return json({owner,currency:"THB",testOnly:true,withdrawable:false,totalSatang:"0",items:[],nextCursor:null});
   if(p===prefix+"/orders"){
    assert.equal(req.headers()["x-velnox-order-owner"],owner);
    const cursor=u.searchParams.get("cursor");
    if(cursor)assert.equal(cursor,rows[7].id);
    return json({owner,items:cursor?rows.slice(8):rows.slice(0,8),nextCursor:cursor?null:rows[7].id});
   }
   if(p.startsWith(prefix+"/orders/")){
    assert.equal(req.headers()["x-velnox-order-owner"],owner);
    const selected=rows.find(o=>p.endsWith(o.id));return selected?json({owner,order:selected}):json(null,404);
   }
   if(p.startsWith(prefix+"/order-support/")){
    assert.equal(req.headers()["x-velnox-support-owner"],shop);
    const n=rows.findIndex(o=>p.endsWith(o.id));assert(n>=0);
    if(req.method()==="POST"){
     writes++;assert.equal(req.postDataJSON().action,"acknowledge");assert.equal(req.postDataJSON().requestId,makeCase(10,"cancel","requested").id);caseAcknowledged=true;
    }else{
     assert.equal(req.method(),"GET");supportReads++;counts.set(n,(counts.get(n)||0)+1);
     activeReads++;maxReads=Math.max(maxReads,activeReads);
     await new Promise(resolve=>setTimeout(resolve,45));
     activeReads--;
     if(n===5&&unavailable)return json(null,503);
    }
    const items=n===0?[makeCase(10,"cancel",caseAcknowledged?"acknowledged":"requested")]:n===1?[makeCase(11,"return","requested")]:
      n===2?[makeCase(12,"cancel","acknowledged")]:n===3?[makeCase(13,"return","withdrawn")]:n===5?[makeCase(15,"cancel","requested")]:[];
    return json({owner:wrongEcho?other:shop,orderId:wrongOrder?rows[9].id:rows[n].id,requestOnly:true,testOnly:false,paymentEnvironment:"stripe_sandbox",canCancel:false,canReturn:false,items});
   }
   if(p.startsWith("/api/"))return json(null,404);
   const base=path.resolve(process.env.VELNOX_SELLER_DIST||"apps/velseller/dist");let f=path.resolve(base,"."+decodeURIComponent(p));
   if(f!==base&&!f.startsWith(base+"/"))return route.abort();
   if(!(await fs.stat(f).catch(()=>null))?.isFile())f=path.join(base,"index.html");
   return route.fulfill({path:f});
  });
  const page=await context.newPage(),errors=[];page.on("pageerror",err=>errors.push(err.message));
  const main=page.locator("main");
  const queue=main.getByRole("region",{name:/งานบริการหลังการขาย|After-sales work queue/});
  const cases=queue.getByTestId("seller-support-case");
  const next=queue.getByRole("button",{name:/ตรวจคำขอ \d+ คำสั่งซื้อถัดไป|Check next \d+ orders/});
  async function rowsCount(n){await page.waitForFunction(n=>document.querySelectorAll("[data-testid='seller-support-case']").length===n,n);assert.equal(await cases.count(),n);}
  async function metric(name,n){const node=queue.getByText(new RegExp("^(?:"+name.source+")$"));await node.waitFor();await page.waitForFunction(({name,n})=>Array.from(document.querySelectorAll('section p')).some(x=>x.textContent===name&&x.parentElement.textContent.endsWith(String(n))),{name:await node.textContent(),n});}
  const overflow=async()=>assert(await page.locator("html").evaluate(el=>el.scrollWidth<=el.clientWidth+1),"overflow at "+width+" "+page.url());
  await page.goto(origin+"/seller/overview");
  await main.getByRole("link",{name:/บริการหลังการขาย|After-sales requests/}).click();
  await queue.waitFor();assert.equal(new URL(page.url()).searchParams.get("view"),"after-sales");
  assert.equal(supportReads,0);assert.equal(await cases.count(),0);
  await metric(/คำสั่งซื้อที่โหลด|Loaded orders/,8);await metric(/ตรวจสำเร็จ|Checked orders/,0);await metric(/ยังไม่ตรวจ|Unchecked orders/,8);
  await next.click();await metric(/ตรวจสำเร็จ|Checked orders/,5);await metric(/ตรวจไม่ได้|Check unavailable/,1);
  await rowsCount(2);assert.equal(supportReads,6);assert(maxReads<=2);
  await queue.getByText(/ตรวจสถานะบางรายการไม่ได้|could not be checked/).waitFor();
  await queue.getByRole("button",{name:/^ยกเลิก\s*1|^Cancellation\s*1/}).click();await rowsCount(1);
  await cases.getByText(rows[0].orderNumber,{exact:true}).waitFor();
  await queue.getByRole("button",{name:/^คืนสินค้า\s*1|^Return\s*1/}).click();await rowsCount(1);
  await cases.getByText(rows[1].orderNumber,{exact:true}).waitFor();
  await queue.getByRole("button",{name:/คำขอทั้งหมดที่ตรวจแล้ว|All checked requests/}).click();await rowsCount(4);
  unavailable=false;
  await queue.getByRole("button",{name:/ลองตรวจรายการที่ไม่สำเร็จ|Retry unavailable checks/}).click();await metric(/ตรวจสำเร็จ|Checked orders/,6);await rowsCount(5);assert.equal(supportReads,7);assert.equal(counts.get(5),2);
  await next.click();await metric(/ตรวจสำเร็จ|Checked orders/,8);assert.equal(supportReads,9);await rowsCount(5);
  await main.getByRole("button",{name:/โหลดเพิ่ม|Load more/}).click();await metric(/คำสั่งซื้อที่โหลด|Loaded orders/,10);await metric(/ตรวจสำเร็จ|Checked orders/,8);
  await next.click();await metric(/ตรวจสำเร็จ|Checked orders/,10);assert.equal(supportReads,11);assert.equal(writes,0);await overflow();
  if(process.env.SELLER_AFTER_SALES_SCREENSHOTS){await fs.mkdir(process.env.SELLER_AFTER_SALES_SCREENSHOTS,{recursive:true});await page.evaluate(()=>window.scrollTo({top:0,left:0,behavior:"instant"}));await page.waitForFunction(()=>window.scrollY===0);await page.screenshot({path:path.join(process.env.SELLER_AFTER_SALES_SCREENSHOTS,"queue-"+width+".png"),fullPage:true});}
  await cases.filter({hasText:rows[0].orderNumber}).getByRole("link",{name:/เปิดคำขอ|Open request/}).click();
  await main.getByRole("heading",{name:/รายละเอียดคำสั่งซื้อ|Order details/}).waitFor();assert.equal(new URL(page.url()).hash,"#seller-order-support");
  await main.getByText("Fixture buyer carrier · Standard",{exact:true}).waitFor();
  const detail=main.getByRole("region",{name:/คำขอเกี่ยวกับคำสั่งซื้อ|Order support requests/});
  await detail.getByRole("button",{name:/รับทราบคำขอ|Acknowledge request/}).click();await detail.getByText(/ร้านค้ารับทราบแล้ว|Acknowledged/,{exact:true}).waitFor();assert.equal(writes,1);await overflow();
  await main.getByRole("link",{name:/กลับไปคำสั่งซื้อ|Back to orders/}).click();await queue.waitFor();assert.equal(new URL(page.url()).searchParams.get("view"),"after-sales");assert.equal(await cases.count(),0);
  await next.click();await metric(/ตรวจสำเร็จ|Checked orders/,6);await rowsCount(2);
  // On recheck, a foreign owner response invalidates the scoped order snapshot.
  wrongEcho=true;await queue.getByRole("button",{name:/ตรวจใหม่|Check again/}).click();await main.getByRole("alert").waitFor();assert.equal(await cases.count(),0);assert.equal(await queue.count(),0);
  wrongEcho=false;await main.getByRole("button",{name:/ลองใหม่|Retry/}).click();await queue.waitFor();
  // Likewise, a valid owner echo with a wrong order ID cannot populate a queue.
  wrongOrder=true;await next.click();await main.getByRole("alert").waitFor();assert.equal(await cases.count(),0);
  wrongOrder=false;await main.getByRole("button",{name:/ลองใหม่|Retry/}).click();await queue.waitFor();
  // The final session proof must match even if every individual response is valid.
  switchAfter=supportReads+6;await next.click();await main.getByRole("alert").waitFor();assert.equal(await cases.count(),0);assert.equal(await queue.count(),0);assert.equal(writes,1);
  assert.equal(errors.length,0,JSON.stringify(errors));await overflow();await context.close();
  console.log("PASS seller after-sales "+width+": bounded two-concurrent GETs, no hidden reads, pending/type filters, failed retry, pagination, detail ack only, wrong owner/order/session fail closed, no overflow");
 }}
 finally{await browser.close();}
})().catch(err=>{console.error(err);process.exitCode=1});
