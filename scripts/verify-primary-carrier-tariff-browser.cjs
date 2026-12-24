// Offline browser regression test: fixture HTTP responses + built original Center UI.
// The real MFA gateway and PostgreSQL are verified separately; no live carrier.
const assert=require("node:assert/strict"),path=require("node:path"),fs=require("node:fs/promises");
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||"playwright");
const origin="https://velcenter.pages.dev",base=path.resolve("apps/velcenter/dist");
const shop={id:"11111111-1111-4111-8111-111111111111",name:"Fixture shop"};
const actor={id:"11111111-1111-4111-8111-111111111112",email:"operator@velnox-fixture-domain.org",name:"Fixture operator",role:"owner",audience:"velcenter",method:"password+totp"};
const offer="11111111-1111-4111-8111-111111111113",audit="11111111-1111-4111-8111-111111111114";
(async()=>{const browser=await chromium.launch({executablePath:process.env.CHROMIUM_EXECUTABLE||undefined,args:["--no-sandbox"]});try{
 const context=await browser.newContext({viewport:{width:390,height:844},serviceWorkers:"block"});
 const created=[],disabled=[],unexpected=[];let rates=[];
 await context.route("**/*",async route=>{
  const req=route.request(),url=new URL(req.url());if(url.origin!==origin)return route.abort();
  const json=(data,status=200)=>route.fulfill({status,json:{success:status===200,data}});
  if(url.pathname==="/api/center-qa/status")return json({serviceConfigured:true,staffLogin:true,identityScope:"primary_marketplace",carrierTariffs:true});
  if(url.pathname==="/api/center-qa/me")return json({user:actor});
  if(url.pathname.startsWith("/api/center-qa/carrier-tariffs/"))assert.equal(req.headers()["x-velnox-center-actor"],actor.id);
  if(url.pathname==="/api/center-qa/carrier-tariffs/list")return json({scope:"primary_marketplace",shops:[shop],rates});
  if(url.pathname==="/api/center-qa/carrier-tariffs/create"){
   const v=req.postDataJSON();created.push(v);rates=[{id:offer,shopId:v.shopId,shopName:shop.name,carrierCode:v.carrierCode,serviceCode:v.serviceCode,carrierName:v.carrierName,serviceName:v.serviceName,postalPrefix:v.postalPrefix,feeBaht:v.feeBaht,minDays:v.minDays,maxDays:v.maxDays,validUntil:v.validUntil,active:true}];
   return json({offerId:offer,auditId:audit});
  }
  if(url.pathname==="/api/center-qa/carrier-tariffs/disable"){
   disabled.push(req.postDataJSON());rates=rates.map(r=>({...r,active:false}));return json({offerId:offer,auditId:audit});
  }
  if(url.pathname.startsWith("/api/")){if(url.pathname.startsWith("/api/center-qa/"))unexpected.push(url.pathname);return json(null,404);}
  let file=path.resolve(base,"."+decodeURIComponent(url.pathname));if(!file.startsWith(base+"/"))return route.abort();if(!(await fs.stat(file).catch(()=>null))?.isFile())file=path.join(base,"index.html");
  const ext=path.extname(file),type=({".html":"text/html",".js":"application/javascript",".css":"text/css",".svg":"image/svg+xml",".json":"application/json"})[ext]||"application/octet-stream";
  return route.fulfill({body:await fs.readFile(file),contentType:type});
 });
 const page=await context.newPage();await page.goto(origin+"/auth");const panel=page.getByRole("region",{name:/อัตราขนส่งตลาดจริง|Marketplace carrier tariffs/});await panel.waitFor({timeout:15000});
 await panel.getByLabel(/เลือกร้าน|Choose shop/).selectOption(shop.id);
 const field=(re,v)=>panel.getByLabel(re).fill(v);
 await field(/รหัสขนส่ง|Carrier code/,"carrier");await field(/รหัสบริการ|Service code/,"std");await field(/ชื่อขนส่ง|Carrier name/,"Fixture Carrier");await field(/ชื่อบริการ|Service name/,"Standard");
 await field(/พื้นที่รหัสไปรษณีย์นำหน้า|Postal prefix/,"10");await field(/ค่าขนส่ง|Fee \(whole THB\)/,"45");await field(/จำนวนวันต่ำสุด|Minimum days/,"1");await field(/จำนวนวันสูงสุด|Maximum days/,"3");
 const local=new Date(Date.now()+86400000);local.setMinutes(local.getMinutes()-local.getTimezoneOffset());
 await field(/ใช้ได้ถึง|Valid until/,local.toISOString().slice(0,16));await field(/รหัสเอกสาร|Verified tariff reference/,"Fixture document");
 const submit=panel.getByRole("button",{name:/เปิดอัตราจริง|Activate documented tariff/});assert.equal(await submit.isDisabled(),true);
 await panel.getByRole("checkbox").check();assert.equal(await submit.isEnabled(),true);await submit.click();await panel.getByText("Fixture shop · Fixture Carrier Standard",{exact:true}).waitFor({timeout:10000});
 assert.equal(created.length,1);assert.equal(created[0].feeBaht,45);assert.equal(created[0].sourceConfirmed,true);
 await panel.getByRole("button",{name:/^(ปิดอัตรา|Disable tariff)$/,exact:true}).click();await panel.getByLabel(/เหตุผล|Reason/).fill("Fixture expired");await panel.getByRole("button",{name:/ยืนยันปิด|Confirm disable/}).click();await panel.getByText(/ · (ปิด|Disabled)$/).waitFor({timeout:10000});
 assert.equal(disabled.length,1);assert.equal(disabled[0].offerId,offer);assert.deepEqual(unexpected,[]);
 for(const width of [320,390,768,1440]){await page.setViewportSize({width,height:844});assert(await page.locator("html").evaluate(el=>el.scrollWidth<=el.clientWidth+1),"overflow at "+width);}
 console.log("PASS built Center primary carrier form in offline Chromium fixture: confirmation required, create+disable and refreshed list, no synthetic overview, four viewport widths");
}finally{await browser.close()}})().catch(e=>{console.error(e);process.exitCode=1});
