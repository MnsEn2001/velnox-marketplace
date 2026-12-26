// Offline browser test of actual compiled portal. No live account is used.
const assert=require("node:assert/strict"),path=require("node:path"),fs=require("node:fs/promises");
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||"playwright");
const origin="https://velcenter.pages.dev",base=path.resolve("apps/velcenter/dist");
const actor={id:"11111111-1111-4111-8111-000000000001",name:"Fixture owner",email:"fixture@example.test",role:"owner",audience:"velcenter",method:"password+totp"};
const counters={scope:"primary_marketplace",buyerCount:8,sellerCount:2,verifiedSellerCount:1,pendingSellerCount:1,shopCount:2,activeShopCount:1,productCount:6,draftProductCount:1,pendingProductCount:1,publishedProductCount:4,orderCount:0,paidOrderCount:0,excludedProductCount:3,sandboxOrderCount:2,sandboxPaidOrderCount:1,unclassifiedOrderCount:4,testPurchaseCount:5,testPaidPurchaseCount:3};
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_EXECUTABLE||undefined,args:["--no-sandbox"]});
 try{
 const ctx=await browser.newContext({viewport:{width:390,height:844},serviceWorkers:"block"});let response=counters, enabled=true,requests=0,role=actor.role;
 await ctx.route("**/*",async route=>{
  const req=route.request(),url=new URL(req.url());if(url.origin!==origin)return route.abort();
  const json=data=>route.fulfill({status:200,json:{success:true,data}});
  if(url.pathname==="/api/center-qa/status")return json({serviceConfigured:true,staffLogin:true,identityScope:"primary_marketplace",primaryOverview:enabled});
  if(url.pathname==="/api/center-qa/me")return json({user:{...actor,role}});
  if(url.pathname==="/api/center-qa/overview"){requests++;assert.equal(req.headers()["x-velnox-center-actor"],actor.id);return json(response);}
  if(url.pathname.startsWith("/api/"))return route.fulfill({status:404});
  let file=path.resolve(base,"."+decodeURIComponent(url.pathname));if(!file.startsWith(base+"/"))return route.abort();
  if(!(await fs.stat(file).catch(()=>null))?.isFile())file=path.join(base,"index.html");
  const ext=path.extname(file),type=({".html":"text/html",".js":"application/javascript",".css":"text/css",".svg":"image/svg+xml",".json":"application/json"})[ext]||"application/octet-stream";
  return route.fulfill({body:await fs.readFile(file),contentType:type});
 });
 const page=await ctx.newPage();await page.goto(origin+"/auth");
 const panel=page.getByRole("region",{name:/ภาพรวมฐานข้อมูลตลาด|Marketplace overview/});
 await panel.getByText(/ชำระแล้ว \(โหมดจริง\)|Paid live-classified orders/).waitFor();
 const nav=page.getByRole("navigation",{name:/เมนูจัดการบริษัท|Company management navigation/});
 await nav.getByRole("button",{name:/^ภาพรวม$|^Overview$/}).click();
 assert(await page.locator("#center-overview").evaluate(el=>document.activeElement===el));
 assert.equal(await nav.getByRole("button").count(),1);
 assert.equal(await panel.locator("dd").count(),18);
 assert.equal(await panel.locator("dd").nth(11).innerText(),"0");
 assert.equal(await panel.locator("dd").nth(14).innerText(),"1");
 for(const width of [320,390,768,1440]){await page.setViewportSize({width,height:844});assert(await page.locator("html").evaluate(el=>el.scrollWidth<=el.clientWidth+1),"overflow at "+width);}
 response={...counters,scope:"synthetic_prelaunch"};await panel.getByRole("button",{name:/รีเฟรชภาพรวม|Refresh overview/}).click();await panel.getByRole("alert").waitFor();
 assert.equal(await panel.locator("dd").count(),0);
 response={...counters,testPaidPurchaseCount:6};await panel.getByRole("button",{name:/รีเฟรชภาพรวม|Refresh overview/}).click();await panel.getByRole("alert").waitFor();assert.equal(await panel.locator("dd").count(),0);
 response=counters;await panel.getByRole("button",{name:/รีเฟรชภาพรวม|Refresh overview/}).click();await panel.locator("dd").first().waitFor();
 enabled=false;const prior=requests;await page.reload();await page.getByText(actor.email).first().waitFor();assert.equal(await panel.count(),0);assert.equal(await nav.count(),0);assert.equal(requests,prior);
 enabled=true;role="center_staff";await page.reload();await page.getByText(actor.email).first().waitFor();assert.equal(await nav.count(),0);assert.equal(requests,prior);
 console.log("PASS compiled VelCenter: explicit primary capability, correct live/Sandbox/simulation counts, rejects wrong scope and impossible totals, owner header, 320/390/768/1440");
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1});
