const assert=require("node:assert/strict"),fs=require("node:fs/promises"),path=require("node:path");
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||"playwright");
const buyer="11111111-1111-4111-8111-111111111111",other="22222222-2222-4222-8222-222222222222",origin="https://velshop.pages.dev",prefix="/api/auth/provisional";
(async()=>{const browser=await chromium.launch({executablePath:process.env.CHROMIUM_EXECUTABLE||undefined,args:["--no-sandbox"]});try {
 for(const width of [320,390,768,1440]){
 const ctx=await browser.newContext({viewport:{width,height:844},serviceWorkers:"block"});
 let current=buyer,enabled=true,wrongPassword=true,changes=0;
 await ctx.route("**/*",async route=>{
   const r=route.request(),u=new URL(r.url()),p=u.pathname;
   const json=(data,status=200,code="FORBIDDEN")=>route.fulfill({status,json:status>=400?{success:false,error:{code,message:"Denied"}}:{success:true,data}});
   if(u.origin!==origin)return route.abort();
   if(p===prefix+"/me")return current?json({user:{accountType:"marketplace",accountId:current,name:"Fixture buyer",email:"fixture@example.invalid",emailVerified:false,scope:"provisional-browse"}}):json(null,401);
   if(p===prefix+"/status")return json({enabled:true,accountType:"marketplace",turnstileRequired:true,passwordChange:enabled});
   if(p===prefix+"/commerce/profile")return json({id:current,name:"Fixture buyer",email:"fixture@example.invalid",phone:null,avatarUrl:null,coverUrl:null,memberSince:1798000000000,emailVerified:false});
   if(p===prefix+"/change-password"){
     assert.equal(r.method(),"POST");assert.equal(r.headers()["x-velnox-password-owner"],buyer);assert.equal(current,buyer);
     assert.deepEqual(r.postDataJSON(),{currentPassword:"OldTest123",newPassword:"NewTest123"});
     changes++;
     if(wrongPassword)return json(null,400,"INVALID_CURRENT_PASSWORD");
     current=null;return json({owner:buyer,changed:true,reauthenticate:true});
   }
   if(p.startsWith("/api/"))return json(null,404);
   const base=path.resolve(process.env.VELNOX_SHOP_DIST||"apps/velshop/dist");let f=path.resolve(base,"."+decodeURIComponent(p));if(f!==base&&!f.startsWith(base+"/"))return route.abort();
   try{if((await fs.stat(f)).isFile())return route.fulfill({path:f})}catch{}
   return route.fulfill({path:path.join(base,"index.html")});
 });
 const page=await ctx.newPage();await page.goto(origin+"/profile/account");const consent=page.getByRole("button",{name:/Reject non-essential|ปฏิเสธที่ไม่จำเป็น/i});if(await consent.count())await consent.click();
 const panel=page.getByRole("region",{name:/ความปลอดภัยบัญชี|Account security/});
 const old=panel.getByLabel(/รหัสผ่านปัจจุบัน|Current password/),next=panel.getByLabel(/^รหัสผ่านใหม่$|^New password$/),confirm=panel.getByLabel(/ยืนยันรหัสผ่านใหม่|Confirm new password/),save=panel.getByRole("button",{name:/บันทึกรหัสผ่านใหม่|Save new password/});
 await old.waitFor();assert(await save.isDisabled());
 const fill=async()=>{await old.fill("OldTest123");await next.fill("NewTest123");await confirm.fill("NewTest123");};
 await fill();await save.click();await panel.getByRole("alert").waitFor();assert.equal(changes,1);assert.equal(await old.inputValue(),"");
 await fill();wrongPassword=false;await save.click();await page.waitForURL("**/auth?marketplace=1");assert.equal(changes,2);
 current=buyer;enabled=false;await page.goto(origin+"/profile/account");await page.getByText("fixture@example.invalid").first().waitFor();assert.equal(await old.count(),0);
 enabled=true;await page.reload();await old.waitFor();await fill();current=other;await save.click();await panel.getByRole("alert").waitFor();assert.equal(changes,2);assert.equal(await old.count(),0);
 assert(await page.locator("html").evaluate(el=>el.scrollWidth<=el.clientWidth+1));await ctx.close();console.log("PASS primary password form "+width+": capability, invalid old, clear/re-login, wrong owner denied");
 }}finally{await browser.close()}})().catch(e=>{console.error(e);process.exitCode=1});
