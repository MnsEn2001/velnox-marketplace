// Browser test with compiled local pages and entirely intercepted network.
const assert=require("node:assert/strict"),fs=require("node:fs/promises"),path=require("node:path");
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||"playwright-core");
const fixture=`(()=>{let serial=0;const widgets=new Map();window.__widgets=widgets;window.__completeSocial=()=>{for(const w of widgets.values())if(w.o.action==='social_start')w.o.callback('fixture-social_start')};window.turnstile={render(el,o){const id=String(++serial),d=document.createElement('div');d.dataset.fixtureChallenge=o.action;d.textContent='Fixture challenge';el.append(d);widgets.set(id,{el,d,o});if(o.action!=='social_start')setTimeout(()=>{if(widgets.has(id))o.callback('fixture-'+o.action)},50);return id},remove(id){const w=widgets.get(id);w?.d.remove();widgets.delete(id)},reset(id){const w=widgets.get(id);if(w)setTimeout(()=>w.o.callback('fixture-'+w.o.action),50)},getResponse(id){const w=widgets.get(id);return w&&w.o.action!=='social_start'?'fixture-'+w.o.action:null}};})();`;
(async()=>{const browser=await chromium.launch({executablePath:process.env.CHROMIUM_EXECUTABLE||undefined,args:["--no-sandbox"]});try{
 for(const width of [320,390,768,1440]){
  const context=await browser.newContext({viewport:{width,height:844},serviceWorkers:"block"});let signed=false,starts=0,mode="signed-in",failStart=false,linePending=false;
  const data=(route,d)=>route.fulfill({json:{success:true,data:d}});
  await context.route("**/*",async route=>{
   const req=route.request(),u=new URL(req.url());
   if(u.origin==="https://challenges.cloudflare.com")return route.fulfill({contentType:"application/javascript",body:fixture});
   if(u.origin==="https://accounts.google.com"){const dest=new URL(u.searchParams.get("redirect_uri"));signed=mode==="signed-in";return route.fulfill({contentType:"text/html",body:"<script>location.replace("+JSON.stringify(dest.origin+"/auth?social="+mode+(dest.hostname==="velseller.pages.dev"?"&account=1":""))+")</script>"})}
   const site=u.hostname==="velshop.pages.dev"?"shop":u.hostname==="velseller.pages.dev"?"seller":null;
   if(!site)return route.abort();
   if(u.pathname.startsWith("/api/")){
    const prefix=site==="shop"?"/api/auth/provisional":"/api/auth/provisional-seller";
    if(u.pathname===prefix+"/status")return data(route,{enabled:true,accountType:"marketplace",turnstileRequired:true});
    if(u.pathname===prefix+"/me"&&signed)return data(route,site==="shop"?{user:{accountId:"fixture-account",email:"fixture@example.invalid",name:"Fixture",emailVerified:false,scope:"provisional-browse",accountType:"marketplace"}}:{accountType:"marketplace",shop:{id:"fixture-shop",name:"Fixture store",verificationStatus:"unverified",status:"active"}});
    if(u.pathname===prefix+"/social/google/status")return data(route,{enabled:true,provider:"google",linked:signed,canRegister:site==="shop",passwordless:signed});
    if(u.pathname===prefix+"/social/line/status"){linePending=true;await new Promise(r=>setTimeout(r,5000));linePending=false;return route.fulfill({status:503,json:{success:false,error:{code:"UNAVAILABLE"}}})}
    if(u.pathname===prefix+"/social/google/start"){starts++;assert.equal(req.method(),"POST");assert.deepEqual(req.postDataJSON(),{mode:"login",turnstileToken:"fixture-social_start"});if(failStart){failStart=false;return route.fulfill({status:503,json:{success:false,error:{code:"UNAVAILABLE"}}})}const callback=u.origin+prefix+"/social/google/callback";return data(route,{authorizationUrl:"https://accounts.google.com/o/oauth2/v2/auth?redirect_uri="+encodeURIComponent(callback)})}
    if(req.method()!=="GET")throw Error("Unexpected mutation "+u.pathname);
    return route.fulfill({status:401,json:{success:false,error:{code:"UNAUTHORIZED"}}});
   }
   const root=path.resolve(process.env["BUILD_"+site.toUpperCase()]||"apps/vel"+site+"/dist");
   let file=path.resolve(root,"."+decodeURIComponent(u.pathname));if(file!==root&&!file.startsWith(root+"/"))return route.abort();
   if(!(await fs.stat(file).catch(()=>null))?.isFile())file=path.join(root,"index.html");
   return route.fulfill({path:file});
  });
  const page=await context.newPage();page.setDefaultTimeout(15000);
  for(const site of ["shop","seller"]){
   signed=false;mode=site==="shop"?"signed-in":"needs-shop";
   const origin="https://vel"+site+".pages.dev";
   await page.goto(origin+"/auth"+(site==="shop"?"?returnTo="+encodeURIComponent("/products?q=fixture&sort=newest"):""));
   const google=page.getByRole("button",{name:/เข้าสู่ระบบด้วย Google|Sign in with Google/});
   await google.waitFor();await page.waitForFunction(()=>[...document.querySelectorAll("button")].some(b=>/เข้าสู่ระบบด้วย Google|Sign in with Google/.test(b.textContent||"")&&!b.disabled));assert(linePending,"Google must become ready before delayed LINE status");await page.waitForFunction(()=>document.querySelectorAll("[data-fixture-challenge]").length===1);
   assert.deepEqual(await page.evaluate(()=>[...window.__widgets.values()].map(w=>[w.o.action,w.o.appearance])),[["password_login","interaction-only"]]);
   await google.click();
   await page.waitForFunction(()=>document.querySelectorAll("[data-fixture-challenge]").length===1&&document.querySelector("[data-fixture-challenge]").dataset.fixtureChallenge==="social_start");
   assert.deepEqual(await page.evaluate(()=>[...window.__widgets.values()].map(w=>[w.o.action,w.o.appearance])),[["social_start","interaction-only"]]);
   assert.equal(await page.locator('[data-testid="turnstile-widget"]').count(),0);
   const cancel=page.getByRole("button",{name:/^ยกเลิก$|^Cancel$/});await cancel.click();
   await page.waitForFunction(()=>document.querySelectorAll("[data-fixture-challenge]").length===1&&document.querySelector("[data-fixture-challenge]").dataset.fixtureChallenge==="password_login");
   await google.click();await page.waitForFunction(()=>document.querySelector("[data-fixture-challenge]")?.dataset.fixtureChallenge==="social_start");
   // Cloudflare fixture callback is completed twice to simulate a repeated event;
   // one click may issue only one start request. No extra guest Continue button.
   assert.equal(await page.getByRole("button",{name:/ดำเนินการต่อ|Continue/}).count(),0);
   await page.evaluate(()=>{window.__completeSocial();window.__completeSocial()});

   if(site==="shop"){await page.waitForURL(origin+"/products?q=fixture&sort=newest");assert(signed)}
   else{await page.getByText(/ยังไม่พบร้านค้าที่ใช้งานได้|No eligible shop found/).waitFor();assert(!signed);}
   assert(await page.locator("html").evaluate(e=>e.scrollWidth<=e.clientWidth+1),"overflow "+site+" "+width);
  }
  signed=false; mode="signed-in";failStart=true;await page.goto("https://velshop.pages.dev/auth");
  const google=page.getByRole("button",{name:/เข้าสู่ระบบด้วย Google|Sign in with Google/});await google.click();
  await page.waitForFunction(()=>document.querySelector("[data-fixture-challenge]")?.dataset.fixtureChallenge==="social_start");
  await page.evaluate(()=>window.__completeSocial());await page.getByText(/เชื่อมต่อไม่สำเร็จ|Connection failed/).waitFor();
  const countAfterFailure=starts;
  await page.evaluate(()=>window.__completeSocial());await page.getByRole("button",{name:/ดำเนินการต่อ|Continue/}).waitFor();
  assert.equal(starts,countAfterFailure,"error must not automatically start again");
  await page.getByRole("button",{name:/^ยกเลิก$|^Cancel$/}).click();
  // A fabricated callback success URL cannot navigate without server-confirmed session.
  signed=false;await page.goto("https://velshop.pages.dev/auth?social=signed-in");
  await page.getByText(/ไม่สามารถยืนยันเซสชันหลังกลับจาก Google|Could not confirm the session/).waitFor();
  assert.equal(new URL(page.url()).pathname,"/auth");assert.equal(starts,3);
  // Diagnostic callback never implies an authenticated session.
  await page.goto("https://velshop.pages.dev/auth?social=failed&reason=G03");
  await page.getByText(/Google.*OAuth.*G03|Google client authentication failed.*G03/).waitFor();
  assert.equal(new URL(page.url()).pathname,"/auth");
  await page.goto("https://velseller.pages.dev/auth?social=failed&account=1&reason=G07");
  await page.getByText(/ระบบสร้างบัญชี Velnox ไม่สำเร็จ.*G07|Could not create the Velnox account.*G07/).waitFor();
  await page.goto("https://velshop.pages.dev/auth?social=failed&reason=untrusted-fixture");
  await page.getByText(/เข้าสู่ระบบไม่สำเร็จ กรุณาลองใหม่|Could not complete sign-in. Try again/).waitFor();
  assert.equal(await page.getByText("untrusted-fixture",{exact:false}).count(),0);
  await context.close();console.log("PASS",width,"single interaction-only widget, cancel, one-click/recovery, Google callback session readback, seller enrollment notice");
 }
}finally{await browser.close()}})().catch(e=>{console.error(e);process.exitCode=1});
