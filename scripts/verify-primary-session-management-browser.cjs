const assert=require("node:assert/strict"),fs=require("node:fs/promises"),path=require("node:path");
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||"playwright");
const buyer="11111111-1111-4111-8111-111111111111",other="22222222-2222-4222-8222-222222222222",origin="https://velshop.pages.dev",prefix="/api/auth/provisional";
(async()=>{const browser=await chromium.launch({executablePath:process.env.CHROMIUM_EXECUTABLE||undefined,args:["--no-sandbox"]});try {
 for(const width of [320,390,768,1440]){
 const ctx=await browser.newContext({viewport:{width,height:844},serviceWorkers:"block"});
 let current=buyer,enabled=true,wrongPassword=true,changes=0,revoked=false;
 await ctx.route("**/*",async route=>{
   const r=route.request(),u=new URL(r.url()),p=u.pathname;
   const json=(data,status=200,code="FORBIDDEN")=>route.fulfill({status,json:status>=400?{success:false,error:{code,message:"Denied"}}:{success:true,data}});
   if(u.origin!==origin)return route.abort();
   if(p===prefix+"/me")return json({user:{accountType:"marketplace",accountId:current,name:"Fixture buyer",email:"fixture@example.invalid",emailVerified:false,scope:"provisional-browse"}});
   if(p===prefix+"/status")return json({enabled:true,accountType:"marketplace",turnstileRequired:true,sessionManagement:enabled});
   if(p===prefix+"/commerce/profile")return json({id:current,name:"Fixture buyer",email:"fixture@example.invalid",phone:null,avatarUrl:null,coverUrl:null,memberSince:1798000000000,emailVerified:false});
   if(p===prefix+"/session-summary"||p===prefix+"/revoke-other-sessions"){
     assert.equal(r.headers()["x-velnox-session-owner"],buyer);assert.equal(current,buyer);
     const write=p.endsWith("revoke-other-sessions");if(write){assert.equal(r.method(),"POST");assert.deepEqual(r.postDataJSON(),{currentPassword:"Fixture123"});changes++;if(wrongPassword)return json(null,400,"INVALID_CURRENT_PASSWORD");revoked=true;}
     return json({owner:buyer,currentSurface:"web",currentExpiresAt:"2026-12-25T07:00:00Z",webCount:1,mobileCount:revoked?0:1,sellerCount:revoked?0:1,otherCount:revoked?0:2,...(write?{revokedCount:2}:{})});
   }
   if(p.startsWith("/api/"))return json(null,404);
   const base=path.resolve(process.env.VELNOX_SHOP_DIST||"apps/velshop/dist");let f=path.resolve(base,"."+decodeURIComponent(p));if(f!==base&&!f.startsWith(base+"/"))return route.abort();
   try{if((await fs.stat(f)).isFile())return route.fulfill({path:f})}catch{}
   return route.fulfill({path:path.join(base,"index.html")});
 });
 const page=await ctx.newPage();await page.goto(origin+"/profile/account");const consent=page.getByRole("button",{name:/Reject non-essential|ปฏิเสธที่ไม่จำเป็น/i});if(await consent.count())await consent.click();
 const panel=page.getByRole("region",{name:/เซสชันที่ใช้งานอยู่|Active sessions/});
 const password=panel.getByLabel(/รหัสผ่านปัจจุบันเพื่อออกจากระบบอื่น|Current password to sign out other sessions/);
 const button=panel.getByRole("button",{name:/ออกจากระบบเซสชันอื่นทั้งหมด|Sign out all other sessions/});
 await password.waitFor();assert(await button.isDisabled());await password.fill("Fixture123");await button.click();await panel.getByRole("alert").waitFor();assert.equal(changes,1);assert.equal(await password.inputValue(),"");
 wrongPassword=false;await password.fill("Fixture123");await button.click();await panel.getByRole("status").waitFor();assert.equal(changes,2);assert.equal(await password.count(),0);
 revoked=false;await page.reload();await password.waitFor();current=other;await password.fill("Fixture123");await button.click();await panel.getByRole("alert").waitFor();assert.equal(changes,2);assert.equal(await password.count(),0);
 current=buyer;enabled=false;await page.reload();await page.getByText("fixture@example.invalid").first().waitFor();assert.equal(await panel.count(),0);
 assert(await page.locator("html").evaluate(el=>el.scrollWidth<=el.clientWidth+1));await ctx.close();console.log("PASS real session management form "+width+": counts, wrong password, exact revoke, stale owner, capability");
 }}finally{await browser.close()}})().catch(e=>{console.error(e);process.exitCode=1});
