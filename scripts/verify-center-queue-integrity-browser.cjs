// Compiled canonical VelCenter UI; entirely intercepted synthetic network.
// Never contacts a live API, owner identity, provider, or database.
const assert=require("node:assert/strict"),fs=require("node:fs/promises"),path=require("node:path");
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||"playwright");
const origin="https://velcenter.pages.dev",base=path.resolve("apps/velcenter/dist");
const id=n=>"11111111-1111-4111-8111-"+String(n).padStart(12,"0");
const actor={id:id(1),name:"Fixture operator",email:"fixture@example.test",role:"owner",audience:"velcenter",method:"password+totp"};
const caps={serviceConfigured:true,staffLogin:true,identityScope:"primary_marketplace",primaryOverview:true,customerSupport:true,orderSupport:true};
const counters={scope:"primary_marketplace",buyerCount:8,sellerCount:2,verifiedSellerCount:1,pendingSellerCount:1,shopCount:2,activeShopCount:1,productCount:6,draftProductCount:1,pendingProductCount:1,publishedProductCount:4,orderCount:0,paidOrderCount:0,excludedProductCount:3,sandboxOrderCount:2,sandboxPaidOrderCount:1,unclassifiedOrderCount:4,testPurchaseCount:5,testPaidPurchaseCount:3};
const day="2026-12-24T00:00:00Z",later="2026-12-25T00:00:00Z",latest="2026-12-26T00:00:00Z";
const oldest={id:id(11),category:"account",state:"open",description:"Oldest open fixture ticket",response:null,createdAt:day,updatedAt:day};
const recent={id:id(12),category:"delivery",state:"open",description:"Newer open fixture ticket",response:null,createdAt:later,updatedAt:later};
const acknowledged={id:id(13),category:"payment",state:"acknowledged",description:"Already acknowledged fixture",response:"Previous fixture reply",createdAt:day,updatedAt:latest};
const orderOld={id:id(21),orderId:id(31),shopId:id(41),orderNumber:"VX-WAIT-OLDEST",shopName:"Fixture old shop",kind:"cancel",reason:"changed_mind",status:"requested",createdAt:day,updatedAt:day};
const orderRecent={id:id(22),orderId:id(32),shopId:id(42),orderNumber:"VX-WAIT-RECENT",shopName:"Fixture recent shop",kind:"return",reason:"damaged",status:"requested",createdAt:later,updatedAt:latest};
async function staticFile(route,url){let f=path.resolve(base,"."+decodeURIComponent(url.pathname));if(f!==base&&!f.startsWith(base+"/"))return route.abort();if(!(await fs.stat(f).catch(()=>null))?.isFile())f=path.join(base,"index.html");return route.fulfill({path:f});}
(async()=>{const browser=await chromium.launch({executablePath:process.env.CHROMIUM_EXECUTABLE||undefined,args:["--no-sandbox"]});try{
for(const width of [320,390,768,1440]){
 const ctx=await browser.newContext({viewport:{width,height:844},serviceWorkers:"block"});
 let tickets=[{...recent},{...acknowledged},{...oldest}],broken=null,role="owner",allowed={...caps},reads=[],actions=[],unexpected=[];
 await ctx.route("**/*",async route=>{
  const req=route.request(),u=new URL(req.url()),p=u.pathname;
  if(u.origin!==origin)return route.abort();
  const json=(data,status=200)=>route.fulfill({status,json:{success:status===200,data}});
  if(p==="/api/center-qa/status")return json(allowed);
  if(p==="/api/center-qa/me")return json({user:{...actor,role}});
  if(p.startsWith("/api/center-qa/")){
   assert.equal(req.headers()["x-velnox-center-actor"],actor.id);assert.equal(role,"owner");reads.push(p);
   if(p==="/api/center-qa/overview")return json(counters);
   if(p==="/api/center-qa/customer-support")return json({scope:"primary_marketplace",actorId:actor.id,items:tickets.map(({description,response,...summary})=>summary)});
   if(p==="/api/center-qa/customer-support/action"){
    const b=req.postDataJSON(),t=tickets.find(t=>t.id===b.ticketId);assert(t);actions.push(b);
    if(b.action==="detail"){
     return json({scope:"primary_marketplace",actorId:actor.id,ticket:broken==="detail"?{...t,category:"other"}:t});
    }
    if(broken==="unchanged")return json({scope:"primary_marketplace",actorId:actor.id,ticket:t});
    if(broken==="different-reply")return json({scope:"primary_marketplace",actorId:actor.id,ticket:{...t,state:"closed",response:"Different reply",updatedAt:latest}});
    assert(["acknowledge","close"].includes(b.action));t.state=b.action==="close"?"closed":"acknowledged";t.response=b.response;t.updatedAt=latest;
    return json({scope:"primary_marketplace",actorId:actor.id,ticket:t});
   }
   if(p==="/api/center-qa/order-support")return json({scope:"primary_marketplace",actorId:actor.id,hasMore:false,items:[orderRecent,orderOld]});
   unexpected.push(p);return json(null,404);
  }
  if(p.startsWith("/api/"))return json(null,404);
  return staticFile(route,u);
 });
 const page=await ctx.newPage(),noOverflow=async()=>assert(await page.locator("html").evaluate(n=>n.scrollWidth<=n.clientWidth+1),"horizontal overflow "+width);
 const navigation=page.getByRole("navigation",{name:/เมนูจัดการบริษัท|Company management navigation/});
 await page.goto(origin+"/auth?tab=product-review");
 await page.getByText(/ส่วนงานที่เปิดจากลิงก์ยังไม่พร้อม|The requested workspace is not available/).waitFor();
 await page.getByRole("region",{name:/ภาพรวมฐานข้อมูลตลาด|Marketplace overview/}).locator("dd").first().waitFor();
 assert.deepEqual(reads,["/api/center-qa/overview"],"unavailable deep link must not fetch restricted data");
 await navigation.getByRole("button",{name:/ภาพรวม|Overview/,exact:true}).click();
 await page.getByText(/ส่วนงานที่เปิดจากลิงก์ยังไม่พร้อม|The requested workspace is not available/).waitFor({state:"detached"});
 assert.equal(new URL(page.url()).searchParams.get("tab"),"overview");
 await navigation.getByRole("button",{name:/ช่วยเหลือลูกค้า|Customer support/,exact:true}).click();
 const support=page.getByRole("region",{name:/คำร้องฝ่ายช่วยเหลือ|Customer support tickets/});
 const oldestBtn=support.getByRole("button",{name:/เปิดคำร้องรอตอบเก่าสุด|Open oldest awaiting response/});
 const refresh=support.getByRole("button",{name:/รีเฟรชคำร้อง|Refresh tickets/});
 await oldestBtn.waitFor();
 assert.equal(await actions.length,0,"queue must not prefetch private details");
 await support.getByRole("searchbox").fill("payment");
 assert.equal(await support.locator("li button").count(),1);
 await oldestBtn.click();
 await support.getByText(oldest.description,{exact:true}).waitFor();
 assert.deepEqual(actions[0],{action:"detail",ticketId:oldest.id});
 assert.equal(await support.getByRole("searchbox").inputValue(),"");
 assert.equal(await support.locator("li button").count(),2);
 assert.equal(await support.getByText(oldest.id,{exact:true}).count(),1);
 await noOverflow();
 if(process.env.VELNOX_UI_EVIDENCE)await page.screenshot({path:path.join(process.env.VELNOX_UI_EVIDENCE,"center-queue-integrity-"+width+".png"),fullPage:true});
 await support.getByRole("button",{name:/ปิดรายละเอียดคำร้อง|Close ticket details/}).click();
 assert(await support.locator('button[data-ticket-ref="'+oldest.id+'"]').evaluate(n=>document.activeElement===n),"ticket detail close restores row focus");
 // Malformed semantic success must not acknowledge the ticket, show false
 // confirmation, or let an operator repeat the write from stale data.
 await oldestBtn.click();await support.getByText(oldest.description,{exact:true}).waitFor();
 broken="unchanged";
 const reply=support.locator("#operator-support-response");await reply.fill("Fixture attempted reply");
 await support.getByRole("button",{name:/รับทราบและตอบ|Acknowledge and reply/}).click();
 await support.getByText(/ยังยืนยันผลการตอบไม่ได้|Reply outcome could not be verified/).waitFor();
 assert.equal(await support.locator("li button").count(),0);
 assert.equal(await reply.count(),0);assert.equal(await support.getByText(/ยืนยันการรับทราบและส่งคำตอบแล้ว|Acknowledgement and reply confirmed/).count(),0);
 assert.equal(actions.filter(a=>a.action==="acknowledge").length,1);
 broken=null;await refresh.click();await oldestBtn.waitFor();await oldestBtn.click();await reply.waitFor();
 await reply.fill("Fixture confirmed reply");
 await support.getByRole("button",{name:/รับทราบและตอบ|Acknowledge and reply/}).click();
 await support.getByText(/ยืนยันการรับทราบและส่งคำตอบแล้ว|Acknowledgement and reply confirmed/).waitFor();
 assert.equal(await support.getByText("Fixture confirmed reply",{exact:true}).count(),1);
 assert.equal(actions.filter(a=>a.action==="acknowledge").length,2);
 // If first response moved a row out of the pending filter, explicit oldest
 // action advances to the next actual waiting ticket; no background write.
 await support.getByRole("button",{name:/ปิดรายละเอียดคำร้อง|Close ticket details/}).click();
 assert(await oldestBtn.evaluate(n=>document.activeElement===n));
 await oldestBtn.click();await support.getByText(recent.description,{exact:true}).waitFor();
 assert.equal(actions.at(-1).ticketId,recent.id);
 // Changed reply in an otherwise valid closed payload is also uncertain.
 broken="different-reply";await reply.fill("Fixture close reply");
 await support.getByRole("button",{name:/ตอบและปิดคำร้อง|Reply and close/}).click();
 await page.getByRole("alertdialog").getByRole("button",{name:/ยืนยันส่งและปิด|Confirm reply and close/}).click();
 await support.getByText(/ยังยืนยันผลการตอบไม่ได้|Reply outcome could not be verified/).waitFor();
 assert.equal(await support.getByText("Different reply",{exact:true}).count(),0);assert.equal(await support.locator("li button").count(),0);
 assert.equal(actions.filter(a=>a.action==="close").length,1);
 broken=null;await refresh.click();await oldestBtn.waitFor();await oldestBtn.click();await reply.waitFor();
 await reply.fill("Fixture close reply");await support.getByRole("button",{name:/ตอบและปิดคำร้อง|Reply and close/}).click();
 await page.getByRole("alertdialog").getByRole("button",{name:/ยืนยันส่งและปิด|Confirm reply and close/}).click();
 await support.getByText(/ยืนยันการตอบและปิดคำร้องแล้ว|Reply and closure confirmed/).waitFor();
 assert.equal(await reply.count(),0);assert(await oldestBtn.isDisabled());
 assert.equal(actions.filter(a=>a.action==="close").length,2);
 // A detail whose metadata doesn't match the loaded row is withheld and has
 // the same explicit refresh requirement.
 await support.getByRole("button",{name:/ล้างตัวกรอง|Clear filters/}).click();
 broken="detail";await support.locator('button[data-ticket-ref="'+acknowledged.id+'"]').click();
 await support.getByText(/ยังยืนยันรายละเอียดคำร้องไม่ได้|Ticket details could not be verified/).waitFor();
 assert.equal(await support.getByText(acknowledged.description,{exact:true}).count(),0);assert.equal(await support.locator("li button").count(),0);
 await noOverflow();
 await navigation.getByRole("button",{name:/คำขอเกี่ยวกับคำสั่งซื้อ|Order support/,exact:true}).click();
 const orders=page.getByRole("region",{name:/คำขอหลังการขาย|Order support requests/});
 await orders.getByText(orderRecent.orderNumber,{exact:true}).waitFor();
 const before=reads.length,beforeActions=actions.length;
 await orders.getByRole("searchbox").fill("Fixture recent shop");assert.equal(await orders.locator("li button").count(),1);
 await orders.getByRole("button",{name:/ดูคำขอรอร้านเก่าสุด|View oldest awaiting seller/}).click();
 await orders.getByText(orderOld.id,{exact:true}).waitFor();
 assert.equal(await orders.getByRole("searchbox").inputValue(),"");
 assert.equal(reads.length,before);assert.equal(actions.length,beforeActions,"order support is a read-only snapshot");
 await orders.getByRole("button",{name:/ปิดรายละเอียดคำขอ|Close request details/}).click();
 assert(await orders.locator('button[data-request-ref="'+orderOld.id+'"]').evaluate(n=>document.activeElement===n));
 await noOverflow();
 role="center_staff";allowed={...caps,productReview:true,productReviewScope:"primary_marketplace"};
 await page.evaluate(()=>window.dispatchEvent(new Event("focus")));
 await page.getByText(/เซสชันหมดอายุหรือสิทธิ์เปลี่ยนแปลง|Your session ended or access changed/).waitFor();
 assert.equal(await navigation.count(),0);assert.equal(await orders.count(),0);assert.deepEqual(unexpected,[]);
 await noOverflow();await ctx.close();
 console.log("PASS Center queue integrity "+width+": unavailable deep-link, oldest waiting, exact confirmation/non-retry, details match, focus return, read-only aftersales, revoked actor");
}
}finally{await browser.close()}})().catch(e=>{console.error(e);process.exitCode=1});
