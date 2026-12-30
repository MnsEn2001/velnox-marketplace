const assert=require("node:assert/strict"),fs=require("node:fs/promises"),path=require("node:path");
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||"playwright-core");
const id=n=>"46000000-0000-4000-8000-"+String(n).padStart(12,"0"),ownerA=id(10),ownerB=id(11);
const script=`window.turnstile={render(el,o){const d=document.createElement('div');d.dataset.challenge=o.action;el.append(d);setTimeout(()=>o.callback('fixture-'+o.action),80);return 'fixture'},remove(){},reset(){},getResponse(){return null}};`;
(async()=>{const browser=await chromium.launch({executablePath:process.env.CHROMIUM_EXECUTABLE||undefined,args:["--no-sandbox"]});try{
 for(const width of [320,390,768,1440]){
  const ctx=await browser.newContext({viewport:{width,height:844},serviceWorkers:"block"});let owner=ownerA,linked=false,flipOnStatus=false,starts=0;
  await ctx.route("**/*",async route=>{
   const req=route.request(),u=new URL(req.url()),p=u.pathname,shop=u.hostname==="velshop.pages.dev",seller=u.hostname==="velseller.pages.dev";
   const data=(d,status=200)=>route.fulfill({status,json:status===200?{success:true,data:d}:{success:false,error:{code:"UNAVAILABLE"}}});
   if(u.origin==="https://challenges.cloudflare.com")return route.fulfill({contentType:"application/javascript",body:script});
   if(u.origin==="https://accounts.google.com"){const cb=new URL(u.searchParams.get("redirect_uri"));linked=true;return route.fulfill({contentType:"text/html",body:"<script>location.replace("+JSON.stringify(cb.origin+"/auth?social=linked"+(cb.hostname==="velseller.pages.dev"?"&account=1":""))+")</script>"})}
   if(!shop&&!seller)return route.abort();
   const prefix=shop?"/api/auth/provisional":"/api/auth/provisional-seller";
   if(p===prefix+"/status")return data({enabled:true,turnstileRequired:true,accountType:"marketplace"});
   if(p===prefix+"/me")return data(shop?{user:{accountId:owner,email:"fixture@example.invalid",name:"Fixture account",emailVerified:false,scope:"provisional-browse",accountType:"marketplace"}}:{accountType:"marketplace",shop:{id:owner,name:"Fixture shop",status:"active",verificationStatus:"unverified"}});
   if(p===prefix+"/social/google/status"){if(flipOnStatus)owner=ownerB;return data({enabled:true,provider:"google",linked,passwordless:false,canRegister:shop})}
   if(p===prefix+"/social/google/start"){starts++;assert.equal(owner,ownerA);assert.deepEqual(req.postDataJSON(),{mode:"link",password:"FixtureOnly2026!",turnstileToken:"fixture-social_start"});return data({authorizationUrl:"https://accounts.google.com/o/oauth2/v2/auth?redirect_uri="+encodeURIComponent(u.origin+prefix+"/social/google/callback")})}
   if(p.startsWith("/api/"))return data(null,401);
   const root=path.resolve("apps",shop?"velshop":"velseller","dist");let file=path.resolve(root,"."+decodeURIComponent(p));if(file!==root&&!file.startsWith(root+"/"))return route.abort();if(!(await fs.stat(file).catch(()=>null))?.isFile())file=path.join(root,"index.html");return route.fulfill({path:file});
  });
  const page=await ctx.newPage();page.setDefaultTimeout(15000);
  const connect=()=>page.getByRole("button",{name:/^เชื่อม Google$|^Connect Google$/});
  const submit=()=>page.getByRole("button",{name:/ดำเนินการต่อ|Continue/});
  for(const site of ["shop","seller"]){
   owner=ownerA;linked=false;flipOnStatus=true;
   const base="https://vel"+site+".pages.dev";
   await page.goto(base+"/auth"+(site==="seller"?"?account=1":""));
   await page.getByText(/Google ยังไม่พร้อม ใช้อีเมลได้|Google unavailable. Use email instead/).waitFor();
   assert.equal(await connect().count(),0);
   owner=ownerA;flipOnStatus=false;await page.reload();await connect().click();
   await page.getByLabel(/รหัสผ่าน Velnox|Velnox password/).fill("FixtureOnly2026!");
   owner=ownerB;await submit().click();
   await page.getByText(/ไม่สามารถยืนยันบัญชีปัจจุบัน|Could not confirm the current account/).waitFor();
   assert.equal(starts,site==="shop"?0:1);
   owner=ownerA;linked=false;await page.reload();await connect().click();
   await page.getByLabel(/รหัสผ่าน Velnox|Velnox password/).fill("FixtureOnly2026!");await submit().click();
   await page.waitForURL(base+"/auth?social=linked"+(site==="seller"?"&account=1":""));
   await page.getByText(/มีบัญชีที่เชื่อมต่อแล้ว|Connected account confirmed/).waitFor();
   assert(await page.locator("html").evaluate(e=>e.scrollWidth<=e.clientWidth+1));
  }
  assert.equal(starts,2);await ctx.close();console.log("PASS",width,"buyer/seller status and link same owner, stale account denied before POST");
 }
}finally{await browser.close()}})().catch(e=>{console.error(e);process.exitCode=1});
