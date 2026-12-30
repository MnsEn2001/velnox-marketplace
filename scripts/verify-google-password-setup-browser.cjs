// Optional Google-only password setup UI: local compiled assets, fully intercepted
// browser network and synthetic account/password. No production account or Google.
const assert=require("node:assert/strict"),fs=require("node:fs/promises"),path=require("node:path");
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||"playwright-core");
const origin="https://velshop.pages.dev",ownerA="46000000-0000-4000-8000-000000000010",ownerB="46000000-0000-4000-8000-000000000011",newPassword="FixtureOnly2026!";
const script=`window.turnstile={render(el,o){const d=document.createElement('div');d.dataset.challenge=o.action;el.append(d);setTimeout(()=>o.callback('fixture-'+o.action),100);return 'fixture'},remove(){},reset(){},getResponse(){return null}};`;
(async()=>{const browser=await chromium.launch({executablePath:process.env.CHROMIUM_EXECUTABLE||undefined,args:["--no-sandbox"]});try{
 for(const width of [320,390,768,1440]){
  const ctx=await browser.newContext({viewport:{width,height:844},serviceWorkers:"block"});let owner=ownerA,passwordless=true,capable=true,result="password-set",starts=0,forbidden=0;
  await ctx.route("**/*",async route=>{
   const req=route.request(),u=new URL(req.url()),p=u.pathname, isShop=u.origin===origin;
   const data=(d,status=200)=>route.fulfill({status,json:status===200?{success:true,data:d}:{success:false,error:{code:"UNAVAILABLE"}}});
   if(u.origin==="https://challenges.cloudflare.com")return route.fulfill({contentType:"application/javascript",body:script});
   if(u.origin==="https://accounts.google.com"){
    if(result==="password-set")passwordless=false;
    return route.fulfill({contentType:"text/html",body:`<script>location.replace("${origin}/auth?social=${result}")</script>`});
   }
   if(!isShop&&u.origin!=="https://velseller.pages.dev")return route.abort();
   const prefix=isShop?"/api/auth/provisional":"/api/auth/provisional-seller";
   if(p===prefix+"/status")return data({enabled:true,turnstileRequired:true,accountType:"marketplace"});
   if(p===prefix+"/me")return data(isShop?{user:{accountId:owner,email:"fixture@example.invalid",name:"Fixture account",emailVerified:false,scope:"provisional-browse",accountType:"marketplace"}}:{accountType:"marketplace",shop:{id:"fixture-shop",name:"Fixture store",status:"active",verificationStatus:"unverified"}});
   if(p===prefix+"/social/google/status")return data({enabled:true,provider:"google",linked:true,passwordless,canSetPassword:capable&&passwordless,canRegister:isShop});
   if(p===prefix+"/social/google/start"){starts++;assert(isShop);assert.equal(owner,ownerA);assert.deepEqual(req.postDataJSON(),{mode:"set-password",newPassword,turnstileToken:"fixture-social_start"});return data({authorizationUrl:"https://accounts.google.com/o/oauth2/v2/auth?redirect_uri="+encodeURIComponent(origin+prefix+"/social/google/callback")});}
   if(p.startsWith("/api/")){if(req.method()!=="GET")forbidden++;return data(null,401)}
   const root=path.resolve("apps",isShop?"velshop":"velseller","dist");let file=path.resolve(root,"."+decodeURIComponent(p));if(file!==root&&!file.startsWith(root+"/"))return route.abort();if(!(await fs.stat(file).catch(()=>null))?.isFile())file=path.join(root,"index.html");return route.fulfill({path:file});
  });
  const page=await ctx.newPage();page.setDefaultTimeout(20000);
  const setup=()=>page.getByRole("button",{name:/ตั้งรหัสผ่าน Velnox สำหรับแอป|Set a Velnox password for the app/});
  const submit=()=>page.getByRole("button",{name:/ยืนยันกับ Google|Confirm with Google/});
  const fill=async(password=newPassword,confirm=newPassword)=>{await page.getByLabel(/^(รหัสผ่านใหม่|New password)$/).fill(password);await page.getByLabel(/^(ยืนยันรหัสผ่านใหม่|Confirm new password)$/).fill(confirm)};
  // Ordinary / disabled new capability does not present setup or claim success.
  capable=false;await page.goto(origin+"/auth");await page.getByText(/บัญชีนี้สมัครด้วย Google|This account was created with Google/).waitFor();assert.equal(await setup().count(),0);
  // Active same account, first show validation, then fresh challenge + deliberate setup.
  capable=true;await page.reload();await setup().click();await fill(newPassword,"wrong");
  assert(await submit().isDisabled());await fill();await submit().click();await page.waitForURL(origin+"/auth?social=password-set");
  await page.getByText(/ยืนยันการตั้งรหัสผ่านแล้ว|Password setup confirmed/).waitFor();
  assert.equal(starts,1);assert.equal(await setup().count(),0);
  assert.equal(await page.evaluate(p=>Object.values(sessionStorage).some(x=>String(x).includes(p)),newPassword),false);
  assert(!page.url().includes(newPassword));
  // A fabricated URL alone is not a success confirmation.
  await page.goto(origin+"/auth?social=password-set");await page.getByText(/ยังไม่สามารถยืนยันว่าตั้งรหัสผ่านสำเร็จ|Password setup has not been confirmed/).waitFor();
  assert.equal(await page.getByText(/ยืนยันการตั้งรหัสผ่านแล้ว|Password setup confirmed/).count(),0);
  // A wrong subject remains Google-only; never announces success.
  passwordless=true;result="conflict";await page.goto(origin+"/auth");await setup().click();await fill();await submit().click();await page.waitForURL(origin+"/auth?social=conflict");
  await page.getByText(/ไม่สามารถตั้งรหัสผ่านได้ โปรดเลือกบัญชี Google เดิม|Password setup could not be completed/).waitFor();assert(passwordless);assert.equal(starts,2);
  // Account changed between status and start: no POST or new password request.
  passwordless=true;result="password-set";owner=ownerA;await page.goto(origin+"/auth");await setup().click();await fill();owner=ownerB;await submit().click();
  await page.getByText(/ไม่สามารถยืนยันบัญชีปัจจุบัน|Could not confirm the current account/).waitFor();assert.equal(starts,2);
  // Seller surface cannot activate the buyer-only feature even if status lies.
  owner=ownerA;await page.goto("https://velseller.pages.dev/auth?account=1");await page.getByText("Fixture store",{exact:true}).waitFor();assert.equal(await setup().count(),0);
  assert.equal(forbidden,0);assert(await page.locator("html").evaluate(e=>e.scrollWidth<=e.clientWidth+1));
  await ctx.close();console.log("PASS",width,"optional same-account password setup UI, explicit confirmation, callback readback, conflict/changed owner, no real provider");
 }
}finally{await browser.close()}})().catch(e=>{console.error(e);process.exitCode=1});
