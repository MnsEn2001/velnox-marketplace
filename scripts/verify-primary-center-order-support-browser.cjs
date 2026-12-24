const assert=require("node:assert/strict"),path=require("node:path"),fs=require("node:fs/promises");
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||"playwright");
const origin="https://velcenter.pages.dev",base=path.resolve(process.env.CENTER_DIST||"apps/velcenter/dist");
const actor={id:"11111111-1111-4111-8111-000000000001",name:"Fixture owner",email:"fixture@example.test",role:"owner",audience:"velcenter",method:"password+totp"};
const item={id:"11111111-1111-4111-8111-000000000002",orderId:"11111111-1111-4111-8111-000000000003",shopId:"11111111-1111-4111-8111-000000000004",orderNumber:"VX-FIXTURE-001",shopName:"Fixture store",kind:"cancel",reason:"other",status:"requested",createdAt:"2026-12-24T00:00:00Z",updatedAt:"2026-12-24T00:00:00Z"};
const queue={scope:"primary_marketplace",actorId:actor.id,hasMore:false,items:[item]};
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_EXECUTABLE||undefined,args:["--no-sandbox"]});
 try{
 const ctx=await browser.newContext({viewport:{width:390,height:844},serviceWorkers:"block"});let payload=queue,enabled=true,requests=0;
 await ctx.route("**/*",async route=>{
  const req=route.request(),url=new URL(req.url());if(url.origin!==origin)return route.abort();
  const json=data=>route.fulfill({status:200,json:{success:true,data}});
  if(url.pathname==="/api/center-qa/status")return json({serviceConfigured:true,staffLogin:true,identityScope:"primary_marketplace",orderSupport:enabled});
  if(url.pathname==="/api/center-qa/me")return json({user:actor});
  if(url.pathname==="/api/center-qa/order-support"){requests++;assert.equal(req.headers()["x-velnox-center-actor"],actor.id);return json(payload);}
  if(url.pathname.startsWith("/api/"))return route.fulfill({status:404});
  let file=path.resolve(base,"."+decodeURIComponent(url.pathname));if(!file.startsWith(base+"/"))return route.abort();
  if(!(await fs.stat(file).catch(()=>null))?.isFile())file=path.join(base,"index.html");
  const ext=path.extname(file),type=({".html":"text/html",".js":"application/javascript",".css":"text/css",".svg":"image/svg+xml",".json":"application/json"})[ext]||"application/octet-stream";
  return route.fulfill({body:await fs.readFile(file),contentType:type});
 });
 const page=await ctx.newPage();await page.goto(origin+"/auth");
 const panel=page.getByRole("region",{name:/คำขอหลังการขาย|Order support requests/});
 await panel.getByText(/VX-FIXTURE-001/).waitFor();assert.equal(await panel.locator("li").count(),1);
 for(const width of [320,390,768,1440]){await page.setViewportSize({width,height:844});assert(await page.locator("html").evaluate(el=>el.scrollWidth<=el.clientWidth+1),"overflow at "+width);}
 payload={...queue,actorId:item.id};await panel.getByRole("button",{name:/รีเฟรชคำขอ|Refresh requests/}).click();await panel.getByRole("alert").waitFor();assert.equal(await panel.locator("li").count(),0);
 payload={...queue,items:[]};await panel.getByRole("button",{name:/รีเฟรชคำขอ|Refresh requests/}).click();await panel.getByText(/ยังไม่มีคำขอ|No requests yet/).waitFor();
 enabled=false;const prior=requests;await page.reload();await page.getByText(actor.email).first().waitFor();assert.equal(await panel.count(),0);assert.equal(requests,prior);
 console.log("PASS built Center support queue: explicit capability, actor-bound response, empty/error states, 320/390/768/1440");
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1});
