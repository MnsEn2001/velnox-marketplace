/* Built VelShop only; intercept all network requests, never contact a provider
 * or production auth. Test post-Google registration UX and owner fences. */
const assert=require("node:assert/strict"),fs=require("node:fs/promises"),path=require("node:path");
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||"playwright");
const buyer="11111111-1111-4111-8111-111111111111",other="22222222-2222-4222-8222-222222222222",origin="https://velshop.pages.dev",prefix="/api/auth/provisional";
const email="long-".repeat(15)+"email@"+"domain-".repeat(17)+"example.invalid";
(async()=>{const browser=await chromium.launch({executablePath:process.env.CHROMIUM_EXECUTABLE||undefined,args:["--no-sandbox"]});try{
 for(const width of [320,390,768,1440]){
  const ctx=await browser.newContext({viewport:{width,height:844},serviceWorkers:"block"});
  let current=buyer,method="google-only",swapOnSocial=false,mutations=0,sessionReads=0,socialReads=0;
  await ctx.route("**/*",async route=>{
   const r=route.request(),u=new URL(r.url()),p=u.pathname;
   if(u.origin!==origin)return route.abort();
   const json=(data,status=200)=>route.fulfill({status,json:status>=400?{success:false,error:{code:"UNAVAILABLE",message:"Fixture"}}:{success:true,data}});
   if(r.method()!=="GET"){mutations++;return json(null,403)}
   if(p===prefix+"/me")return json({user:{accountType:"marketplace",accountId:current,name:"Fixture buyer",email,emailVerified:false,scope:"provisional-browse"}});
   if(p===prefix+"/status")return json({enabled:true,accountType:"marketplace",turnstileRequired:true,passwordChange:true,sessionManagement:true});
   if(p===prefix+"/social/google/status"){
     socialReads++;
     if(swapOnSocial){swapOnSocial=false;current=other;}
     if(method==="unavailable")return json(null,503);
     if(method==="malformed")return json({enabled:true,provider:"google",linked:false,passwordless:true});
     return json({enabled:true,provider:"google",linked:method!=="password",passwordless:method==="google-only"});
   }
   if(p===prefix+"/seller")return json({accountType:"marketplace",shop:null});
   if(p===prefix+"/commerce/profile")return r.headers()["x-velnox-profile-owner"]!==current?json(null,403):json({id:current,name:"Fixture buyer",email,phone:null,avatarUrl:null,coverUrl:null,memberSince:1798000000000,emailVerified:false});
   if(p===prefix+"/session-summary"){sessionReads++;assert.equal(r.headers()["x-velnox-session-owner"],current);return json({owner:current,currentSurface:"web",currentExpiresAt:"2027-01-01T07:00:00Z",webCount:1,mobileCount:1,sellerCount:1,otherCount:2});}
   if(p.startsWith("/api/"))return json(null,404);
   const base=path.resolve(process.env.VELNOX_SHOP_DIST||"apps/velshop/dist");let f=path.resolve(base,"."+decodeURIComponent(p));if(f!==base&&!f.startsWith(base+"/"))return route.abort();
   try{if((await fs.stat(f)).isFile())return route.fulfill({path:f})}catch{}
   return route.fulfill({path:path.join(base,"index.html")});
  });
  const page=await ctx.newPage(),errs=[];page.on("pageerror",e=>errs.push(e.message));
  const overflow=async()=>assert(await page.locator("html").evaluate(e=>e.scrollWidth<=e.clientWidth+1),"horizontal overflow "+width+" "+page.url());
  const loginPanel=()=>page.getByRole("region",{name:/ช่องทางเข้าสู่ระบบ|Sign-in methods/});
  const passwordPanel=()=>page.getByRole("region",{name:/ความปลอดภัยบัญชี|Account security/});
  const sessionPanel=()=>page.getByRole("region",{name:/เซสชันที่ใช้งานอยู่|Active sessions/});
  await page.goto(origin+"/profile");const consent=page.getByRole("button",{name:/Reject non-essential|ปฏิเสธที่ไม่จำเป็น/i});if(await consent.count())await consent.click();
  const profileLink=page.getByRole("link",{name:/^ช่องทางเข้าสู่ระบบ$|^Sign-in methods$/});
  await profileLink.waitFor();assert.equal(await profileLink.getAttribute("href"),"/profile/account#login-methods");
  const shopLink=page.getByRole("link",{name:/ร้านค้าของฉันและบัญชีที่เชื่อมต่อ|My shop and connected accounts/});assert.equal(await shopLink.getAttribute("href"),"/auth");
  await overflow();await profileLink.click();await page.waitForURL("**/profile/account#login-methods");
  await loginPanel().getByText(/บัญชีนี้สมัครด้วย Google เท่านั้น|This account was created with Google/).waitFor();
  assert.equal(await passwordPanel().locator("input[type=password]").count(),0);
  await sessionPanel().getByText(/การออกจากเซสชันอื่นต้องใช้|Signing out other sessions currently requires/).waitFor();assert.equal(await sessionPanel().locator("input[type=password]").count(),0);
  assert.equal(sessionReads,1);await overflow();
  // Existing signed-in enrollment and connection surface is actually reachable.
  await loginPanel().getByRole("link",{name:/จัดการบัญชีที่เชื่อมต่อ|Manage connected accounts/}).click();
  await page.waitForURL("**/auth");await page.getByText(/ร้านค้าของฉัน|My shop/).first().waitFor();
  assert.equal(mutations,0);await overflow();
  // No passwordless inference on a provider outage; a person with an existing
  // password retains password-required server-gated operations.
  await page.goto(origin+"/profile/account");method="unavailable";await page.reload();
  await loginPanel().getByText(/ยังยืนยันช่องทาง Google ไม่ได้|Google sign-in information is unavailable/).waitFor();
  await passwordPanel().locator("input[type=password]").first().waitFor();
  const prior=socialReads;method="linked-password";await loginPanel().getByRole("button",{name:/ตรวจสอบอีกครั้ง|Check again/}).click();
  await loginPanel().getByText(/บัญชี Google เชื่อมต่อแล้ว|Google is connected/).waitFor();assert(socialReads>prior);
  await passwordPanel().locator("input[type=password]").first().waitFor();await sessionPanel().locator("input[type=password]").waitFor();await overflow();
  method="password";await page.reload();
  await loginPanel().getByText(/ยังไม่ได้เชื่อม Google|Google is not connected/).waitFor();await passwordPanel().locator("input[type=password]").first().waitFor();
  method="malformed";await page.reload();await loginPanel().getByText(/ยังยืนยันช่องทาง Google ไม่ได้|Google sign-in information is unavailable/).waitFor();
  // No stale Google-only status rendered if the browser session is changed
  // between the status request and final /me confirmation.
  method="google-only";swapOnSocial=true;await loginPanel().getByRole("button",{name:/ตรวจสอบอีกครั้ง|Check again/}).click();
  await loginPanel().getByRole("alert").waitFor();assert.equal(await passwordPanel().locator("input[type=password]").count(),0);
  assert.equal(await sessionPanel().count(),0);assert.equal(await page.locator("#acct-name").count(),0);assert.equal(await page.getByText(email,{exact:true}).count(),0);assert.equal(mutations,0);await overflow();assert.deepEqual(errs,[]);
  await ctx.close();console.log("PASS "+width+" Google-only security guidance, real onboarding link, ordinary passwords preserved, unavailable/malformed provider, stale cookie denied, no writes/overflow");
 }
}finally{await browser.close()}})().catch(e=>{console.error(e);process.exitCode=1});
