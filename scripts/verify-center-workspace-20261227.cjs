// Actual compiled VelCenter UI, intercepting every network request. No live credentials,
// cookies, OTPs, mutations or production customer information.
const assert=require("node:assert/strict");
const path=require("node:path"), fs=require("node:fs/promises");
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||"playwright");
const origin="https://velcenter.pages.dev", base=path.resolve("apps/velcenter/dist");
const id=n=>"11111111-1111-4111-8111-"+String(n).padStart(12,"0");
const actor={id:id(1),name:"Fixture operator",email:"fixture@example.test",role:"owner",audience:"velcenter",method:"password+totp"};
const counters={scope:"primary_marketplace",buyerCount:8,sellerCount:2,verifiedSellerCount:1,pendingSellerCount:1,shopCount:2,activeShopCount:1,productCount:6,draftProductCount:1,pendingProductCount:1,publishedProductCount:4,orderCount:0,paidOrderCount:0,excludedProductCount:3,sandboxOrderCount:2,sandboxPaidOrderCount:1,unclassifiedOrderCount:4,testPurchaseCount:5,testPaidPurchaseCount:3};
const ticket={id:id(2),category:"account",description:"Scoped fixture issue",state:"open",response:null,createdAt:"2026-12-24T00:00:00Z",updatedAt:"2026-12-24T00:00:00Z"};
const {description,response,...ticketSummary}=ticket;
const order={id:id(3),orderId:id(4),shopId:id(5),orderNumber:"VX-FIXTURE-001",shopName:"Fixture store",kind:"cancel",reason:"other",status:"requested",createdAt:ticket.createdAt,updatedAt:ticket.updatedAt};
const product={id:id(6),name:"Scoped fixture product",shopName:"Fixture store",price:10000,currency:"THB",status:"pending_review",publishEligible:false,blockedReason:"SELLER_NOT_VERIFIED"};
const caps={serviceConfigured:true,staffLogin:true,identityScope:"primary_marketplace",primaryOverview:true,customerSupport:true,orderSupport:true,carrierTariffs:true,productReview:true,productReviewScope:"primary_marketplace",productMediaReview:true};
async function file(route,url){
 let f=path.resolve(base,"."+decodeURIComponent(url.pathname));
 if(f!==base&&!f.startsWith(base+"/"))return route.abort();
 if(!(await fs.stat(f).catch(()=>null))?.isFile())f=path.join(base,"index.html");
 return route.fulfill({path:f});
}
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_EXECUTABLE||undefined,args:["--no-sandbox"]});
 try{
 for(const width of [320,390,768,1440]){
  const ctx=await browser.newContext({viewport:{width,height:900},serviceWorkers:"block"});
  let authenticated=true,role="owner",capabilities={...caps},currentMethod="password+totp",expired=false,storedTicket=ticket;
  const reads=[],writes=[],failures=[];
  await ctx.route("**/*",async route=>{
   const req=route.request(),url=new URL(req.url()),p=url.pathname;
   if(url.origin!==origin)return route.abort();
   const json=(data,status=200)=>route.fulfill({status,json:status===200?{success:true,data}:{success:false,error:{code:"UNAUTHORIZED"}}});
   if(p==="/api/center-qa/status")return json(capabilities);
   if(p==="/api/center-qa/me")return authenticated?json({user:{...actor,role,method:currentMethod}}):json(null,401);
   if(p==="/api/center-qa/login"){
    writes.push(["login",req.postDataJSON()]);
    assert.deepEqual(req.postDataJSON(),{email:actor.email,password:"fixture-pass",totp:"123456"});authenticated=true;return json({user:actor});
   }
   if(p==="/api/center-qa/logout"){
    writes.push(["logout",req.postDataJSON()]);
    assert.deepEqual(req.postDataJSON(),{});authenticated=false;return json({});
   }
   if(p.startsWith("/api/center-qa/")){
    if(!authenticated||expired)return json(null,expired&&width===390?403:401);
    assert.equal(req.headers()["x-velnox-center-actor"],actor.id);
    reads.push(p);
    if(p==="/api/center-qa/overview")return json(counters);
    if(p==="/api/center-qa/customer-support"){const {description,response,...summary}=storedTicket;return json({scope:"primary_marketplace",actorId:actor.id,items:[summary]});}
    if(p==="/api/center-qa/customer-support/action"){
     const b=req.postDataJSON();assert.equal(b.ticketId,ticket.id);writes.push([b.action,b]);
     if(b.action==="close")storedTicket={...ticket,state:"closed",response:b.response};
     return json({scope:"primary_marketplace",actorId:actor.id,ticket:storedTicket});
    }
    if(p==="/api/center-qa/order-support")return json({scope:"primary_marketplace",actorId:actor.id,hasMore:false,items:[order]});
    if(p==="/api/center-qa/carrier-tariffs/list")return json({scope:"primary_marketplace",shops:[],rates:[]});
    if(p==="/api/center-qa/product-review")return json({scope:"primary_marketplace",products:[product]});
    failures.push(p);return json(null,404);
   }
   if(p.startsWith("/api/"))return json(null,404);
   return file(route,url);
  });
  const page=await ctx.newPage();
  const nav=page.getByRole("navigation",{name:/เมนูจัดการบริษัท|Company management navigation/});
  const checkOverflow=async label=>assert(await page.locator("html").evaluate(e=>e.scrollWidth<=e.clientWidth+1),label+" overflows at "+width);
  const select=async (name,key)=>{
   const button=nav.getByRole("button",{name,exact:true});await button.click();
   await page.waitForFunction(k=>document.activeElement?.id==="center-"+k,key);
   assert.equal(await button.getAttribute("aria-current"),"page");
   assert.equal(new URL(page.url()).searchParams.get("tab"),key);
   await checkOverflow(key);
  };
  await page.goto(origin+"/auth");
  const overview=page.getByRole("region",{name:/ภาพรวมฐานข้อมูลตลาด|Marketplace overview/});
  await overview.locator("dd").first().waitFor();
  assert.equal(await overview.locator("dd").count(),18);
  assert.equal(await nav.getByRole("button").count(),5);
  assert.deepEqual(reads,["/api/center-qa/overview"],"other workspaces must not prefetch sensitive lists");
  const priorities=overview.getByRole("region",{name:/สัญญาณงานที่ต้องตรวจ|Operational priorities/});
  const priorityCards=priorities.getByRole("article");
  assert.equal(await priorityCards.count(),3);
  const countByLabel=async label=>priorityCards.filter({has:page.getByRole("heading",{name:label,exact:true})}).locator("p").first().innerText();
  assert.equal(await countByLabel(/ผู้ขายรอตรวจ|Pending sellers/),"1");
  assert.equal(await countByLabel(/สินค้ารอตรวจ|Pending products/),"1");
  assert.equal(await countByLabel(/คำสั่งซื้อยังไม่จำแนก|Unclassified orders/),"4");
  assert.equal(await priorities.getByRole("button").count(),1,"only authorized product review has an action");
  assert.equal(await overview.locator("time").count(),1,"show actual last successful fetch time");
  await checkOverflow("overview");
  if(process.env.VELNOX_UI_EVIDENCE)await page.screenshot({path:path.join(process.env.VELNOX_UI_EVIDENCE,"center-workspace-"+width+".png"),fullPage:true});
  await select(/ช่วยเหลือลูกค้า|Customer support/,"customer-support");
  const support=page.getByRole("region",{name:/คำร้องฝ่ายช่วยเหลือ|Customer support tickets/});
  await support.getByRole("button",{name:/บัญชี.*ส่งคำร้องแล้ว|Account.*Submitted/}).click();
  await support.getByText(ticket.description,{exact:true}).waitFor();
  await support.locator("#operator-support-response").fill("Fixture close response");
  await support.getByRole("button",{name:/ตอบและปิดคำร้อง|Reply and close/}).click();await page.getByRole("alertdialog").getByRole("button",{name:/ยืนยันส่งและปิด|Confirm reply and close/}).click();
  await support.getByText("Fixture close response",{exact:true}).waitFor();
  await checkOverflow("ticket detail");
  await select(/คำขอเกี่ยวกับคำสั่งซื้อ|Order support/,"order-support");
  await page.getByText(order.orderNumber,{exact:false}).waitFor();
  await select(/อัตราขนส่ง|Carrier tariffs/,"carrier-tariffs");
  await page.getByText(/ยังไม่มีอัตราจริงในรายการ|No real carrier tariffs/).waitFor();
  assert(await page.getByRole("button",{name:/เปิดอัตราจริง|Activate documented tariff/}).isDisabled());
  await checkOverflow("tariff form");
  await select(/ภาพรวม|Overview/,"overview");
  await priorities.getByRole("button",{name:/เปิดคิวตรวจสอบสินค้า|Open product review queue/}).click();
  await page.waitForFunction(()=>document.activeElement?.id==="center-product-review");
  assert.equal(new URL(page.url()).searchParams.get("tab"),"product-review");
  await page.getByText(product.name,{exact:true}).waitFor();
  assert(await page.getByRole("button",{name:/^(อนุมัติ|Approve)$/}).isDisabled(),"unverified seller cannot publish");
  assert.deepEqual(failures,[]);
  assert.equal(writes.filter(([action])=>action==="close").length,1);
  // Deep link is restored on browser refresh and browser back chooses the last section.
  await page.reload();await page.getByText(product.name,{exact:true}).waitFor();
  assert.equal(await nav.getByRole("button",{name:/ตรวจสอบสินค้า|Product review/}).getAttribute("aria-current"),"page");
  await select(/ภาพรวม|Overview/,"overview");
  const before=reads.length;expired=true;
  await overview.getByRole("button",{name:/รีเฟรชภาพรวม|Refresh overview/}).click();
  await page.getByRole("button",{name:/^เข้าสู่ระบบ$|^Sign in$/}).waitFor();
  assert.equal(await nav.count(),0);expired=false;authenticated=false;
  // No weak password, no incomplete OTP, and confirm session after login.
  const email=page.getByLabel(/^(อีเมล|Email)$/),password=page.getByLabel(/^(รหัสผ่าน|Password)$/),otp=page.getByLabel(/รหัสแอปยืนยันตัวตน 6 หลัก|Six-digit authenticator code/);
  await email.fill(actor.email);await password.fill("1234567");await otp.fill("123456");
  const signIn=page.getByRole("button",{name:/^เข้าสู่ระบบ$|^Sign in$/});assert(await signIn.isDisabled());
  await password.fill("fixture-pass");assert(await signIn.isEnabled());await signIn.click();await overview.locator("dd").first().waitFor();
  assert(reads.length>before);
  await page.getByRole("button",{name:/ออกจากระบบ|Sign out/}).click();await signIn.waitFor();assert.equal(await nav.count(),0);
  // Staff account has no privileged menu; no requests to restricted data.
  authenticated=true;role="center_staff";
  const count=reads.length;await page.reload();await page.getByText(actor.email,{exact:true}).waitFor();
  assert.equal(await nav.count(),0);assert.equal(reads.length,count);
  // Even if a response returns an owner role, no workspace without password+totp proof.
  role="owner";currentMethod="password";await page.reload();await signIn.waitFor();
  assert.equal(await nav.count(),0);assert.equal(reads.length,count);
  // Counts stay visible but permissions cannot be bypassed by a dashboard shortcut.
  currentMethod="password+totp";capabilities={...caps,productReview:false};
  await page.goto(origin+"/auth?tab=overview");
  await priorities.waitFor();
  assert.equal(await priorities.getByRole("button").count(),0);
  assert.equal(await nav.getByRole("button",{name:/ตรวจสอบสินค้า|Product review/}).count(),0);
  capabilities={...caps};
  // A verified deep link resolves to the permitted order-support module only.
  currentMethod="password+totp";
  await page.goto(origin+"/auth?returnTo="+encodeURIComponent("/?tab=orders"));
  await page.getByText(order.orderNumber,{exact:false}).waitFor();
  assert.equal(await nav.getByRole("button",{name:/คำขอเกี่ยวกับคำสั่งซื้อ|Order support/}).getAttribute("aria-current"),"page");
  // Revalidation on focus removes old privileged content if server role changes.
  role="center_staff";
  await page.evaluate(()=>window.dispatchEvent(new Event("focus")));
  await signIn.waitFor();
  assert.equal(await nav.count(),0);
  assert.equal(await page.getByText(order.orderNumber,{exact:false}).count(),0);
  await ctx.close();
  console.log("PASS VelCenter "+width+": role+MFA, capability navigation, lazy data, scoped ticket detail/close, order and tariff views, product gate, deep-link, expiry, focus revalidation, sign-in/out, no overflow");
 }
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
