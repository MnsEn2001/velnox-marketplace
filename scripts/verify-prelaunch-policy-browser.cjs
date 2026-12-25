// Actual compiled web UI; isolated fixture. No real auth requests or legal external domain.
const assert=require("node:assert/strict"),fs=require("node:fs/promises"),path=require("node:path");
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||"playwright-core");
const origin="https://velshop.pages.dev",base=path.resolve(process.env.VELNOX_SHOP_DIST||"apps/velshop/dist");
(async()=>{const browser=await chromium.launch({executablePath:process.env.CHROMIUM_EXECUTABLE||undefined,args:["--no-sandbox"]});try{
 for(const [width,lang] of [[320,"th"],[390,"th"],[768,"th"],[1440,"th"],[390,"en"],[390,"my"]]){
  const ctx=await browser.newContext({viewport:{width,height:844},serviceWorkers:"block"});let writes=0,legacy=0;
  await ctx.addInitScript(l=>localStorage.setItem("velnox.shop.language",l),lang);
  await ctx.route("**/*",async route=>{
   const req=route.request(),u=new URL(req.url());
   if(u.origin!==origin){if(u.hostname==="velnox.live")legacy++;return route.abort();}
   if(u.pathname.startsWith("/api/")){
    if(req.method()!=="GET")writes++;
    if(u.pathname==="/api/auth/provisional/status")return route.fulfill({json:{success:true,data:{enabled:true,accountType:"marketplace",turnstileRequired:true}}});
    return route.fulfill({status:401,json:{success:false,error:{code:"UNAUTHORIZED"}}});
   }
   let file=path.resolve(base,"."+decodeURIComponent(u.pathname));if(file!==base&&!file.startsWith(base+"/"))return route.abort();
   if(!(await fs.stat(file).catch(()=>null))?.isFile())file=path.join(base,"index.html");
   return route.fulfill({path:file});
  });
  const page=await ctx.newPage();
  await page.goto(origin+"/auth");
  const terms=page.locator('a[href="'+origin+'/terms"]'),privacy=page.locator('a[href="'+origin+'/privacy"]');
  await terms.waitFor();await privacy.waitFor();
  assert.equal(await terms.count(),1);assert.equal(await privacy.count(),1);
  assert.equal(await page.locator('a[href^="https://velnox.live/"]').count(),0);
  for(const p of ["terms","privacy"]){
   await page.goto(origin+"/"+p);
   await page.getByRole("heading",{level:1}).waitFor();
   const content=await page.locator("main").innerText();
   assert(content.includes(p==="privacy"?"Neon":"Stripe Sandbox"));
   assert(await page.locator("html").evaluate(e=>e.scrollWidth<=e.clientWidth+1));
   assert(!content.includes("@velnox.live"));
   assert.equal(await page.locator('a[href="/help"]').count(),1);
   assert.equal(new URL(page.url()).origin,origin);
  }
  assert.equal(writes,0);assert.equal(legacy,0);
  console.log("PASS first-party prelaunch disclosure",width,lang,"auth links, public routes, no legacy external requests or writes");
  await ctx.close();
 }
}finally{await browser.close()}})().catch(e=>{console.error(e);process.exitCode=1});
