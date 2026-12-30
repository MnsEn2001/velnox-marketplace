// Browser test with compiled local pages and entirely intercepted network.
const assert=require("node:assert/strict"),fs=require("node:fs/promises"),path=require("node:path");
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||"playwright-core");
const fixture=`(()=>{let serial=0;const widgets=new Map();window.__widgets=widgets;window.turnstile={render(el,o){const id=String(++serial),d=document.createElement('div');d.dataset.fixtureChallenge=o.action;d.textContent='Fixture challenge';el.append(d);widgets.set(id,{el,d,o});setTimeout(()=>{if(widgets.has(id))o.callback('fixture-'+o.action)},50);return id},remove(id){const w=widgets.get(id);w?.d.remove();widgets.delete(id)},reset(id){const w=widgets.get(id);if(w)setTimeout(()=>w.o.callback('fixture-'+w.o.action),50)},getResponse(id){return widgets.has(id)?'fixture-'+widgets.get(id).o.action:null}};})();`;
(async()=>{const browser=await chromium.launch({executablePath:process.env.CHROMIUM_EXECUTABLE||undefined,args:["--no-sandbox"]});try{
 for(const width of [320,390,768,1440]){
  const context=await browser.newContext({viewport:{width,height:844},serviceWorkers:"block"});let signed=false,starts=0,mode="signed-in";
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
    if(u.pathname===prefix+"/social/google/start"){starts++;assert.equal(req.method(),"POST");assert.deepEqual(req.postDataJSON(),{mode:"login",turnstileToken:"fixture-social_start"});const callback=u.origin+prefix+"/social/google/callback";return data(route,{authorizationUrl:"https://accounts.google.com/o/oauth2/v2/auth?redirect_uri="+encodeURIComponent(callback)})}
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
   await page.goto(origin+"/auth");
   const google=page.getByRole("button",{name:/เข้าสู่ระบบด้วย Google|Sign in with Google/});
   await google.waitFor();await page.waitForFunction(()=>document.querySelectorAll("[data-fixture-challenge]").length===1);
   assert.deepEqual(await page.evaluate(()=>[...window.__widgets.values()].map(w=>[w.o.action,w.o.appearance])),[["password_login","interaction-only"]]);
   await google.click();
   await page.waitForFunction(()=>document.querySelectorAll("[data-fixture-challenge]").length===1&&document.querySelector("[data-fixture-challenge]").dataset.fixtureChallenge==="social_start");
   assert.deepEqual(await page.evaluate(()=>[...window.__widgets.values()].map(w=>[w.o.action,w.o.appearance])),[["social_start","interaction-only"]]);
   assert.equal(await page.locator('[data-testid="turnstile-widget"]').count(),0);
   const cancel=page.getByRole("button",{name:/^ยกเลิก$|^Cancel$/});await cancel.click();
   await page.waitForFunction(()=>document.querySelectorAll("[data-fixture-challenge]").length===1&&document.querySelector("[data-fixture-challenge]").dataset.fixtureChallenge==="password_login");
   await google.click();const next=page.getByRole("button",{name:/ดำเนินการต่อ|Continue/});await next.click();
   if(site==="shop"){await page.waitForURL(origin+"/");assert(signed)}
   else{await page.getByText(/ยังไม่พบร้านค้าที่ใช้งานได้|No eligible shop found/).waitFor();assert(!signed);}
   assert(await page.locator("html").evaluate(e=>e.scrollWidth<=e.clientWidth+1),"overflow "+site+" "+width);
  }
  // A fabricated callback success URL cannot navigate without server-confirmed session.
  signed=false;await page.goto("https://velshop.pages.dev/auth?social=signed-in");
  await page.getByText(/ไม่สามารถยืนยันเซสชันหลังกลับจาก Google|Could not confirm the session/).waitFor();
  assert.equal(new URL(page.url()).pathname,"/auth");assert.equal(starts,2);
  await context.close();console.log("PASS",width,"single interaction-only widget, cancel, Google callback session readback, seller enrollment notice");
 }
}finally{await browser.close()}})().catch(e=>{console.error(e);process.exitCode=1});
