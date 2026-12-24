const assert=require("node:assert/strict"),fs=require("node:fs/promises"),path=require("node:path");
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||"playwright-core");
const origin="https://velseller.pages.dev",shop="11111111-1111-4111-8111-111111111111",other="22222222-2222-4222-8222-222222222222",prefix="/api/auth/provisional-seller";
(async()=>{const browser=await chromium.launch({executablePath:process.env.CHROMIUM_EXECUTABLE||undefined,args:["--no-sandbox"]});try{
 for(const width of [320,390,768,1440]){
  const ctx=await browser.newContext({viewport:{width,height:844},serviceWorkers:"block"});let active=shop,mutations=0,wrong=false,conflict=false;
  let profile={id:shop,name:"Fixture store",description:"Fixture description",slug:"fixture-store",status:"active",verificationStatus:"unverified",revision:"a".repeat(64)};
  await ctx.route("**/*",async route=>{
   const req=route.request(),u=new URL(req.url()),p=u.pathname;if(u.origin!==origin)return route.abort();
   const json=(data,status=200)=>route.fulfill({status,json:status>=400?{success:false,error:{code:status===409?"SHOP_CHANGED":"FORBIDDEN",message:"Denied"}}:{success:true,data}});
   if(p===prefix+"/me")return json({accountType:"marketplace",shop:{id:active,name:profile.name,status:"active",verificationStatus:"unverified"},balance:null});
   if(p===prefix+"/notifications")return json({owner:active,testOnly:false,unreadCount:0,items:[]});
   if(p.startsWith(prefix+"/shops/")&&p.endsWith("/profile")){
    assert.equal(req.headers()["x-velnox-seller-product-shop"],active);
    if(req.method()==="PATCH"){
     mutations++;if(conflict)return json(null,409);
     const body=req.postDataJSON();assert.equal(body.revision,profile.revision);assert.deepEqual(Object.keys(body).sort(),["name","description","revision"].sort());
     profile={...profile,name:body.name,description:body.description,revision:"b".repeat(64)};
    }
    return json({...profile,id:wrong?other:active});
   }
   if(p.startsWith("/api/"))return json(null,404);
   const base=path.resolve(process.env.VELNOX_SELLER_DIST||"apps/velseller/dist");let f=path.resolve(base,"."+decodeURIComponent(p));if(f!==base&&!f.startsWith(base+"/"))return route.abort();
   try{if((await fs.stat(f)).isFile())return route.fulfill({path:f})}catch{}
   return route.fulfill({path:path.join(base,"index.html")});
  });
  const page=await ctx.newPage(),errors=[];page.on("pageerror",e=>errors.push(e.message));await page.goto(origin+"/seller/profile");
  const input=page.getByLabel(/ชื่อร้านค้า|Shop name/),desc=page.getByLabel(/คำอธิบายร้านค้า|Shop description/),button=page.getByRole("button",{name:/บันทึกข้อมูล|Save changes/});
  await input.waitFor();assert.equal(await input.inputValue(),"Fixture store");assert.equal(await button.isDisabled(),true);
  await input.fill("Updated fixture");await desc.fill("Updated description");await button.click();
  await page.getByText(/บันทึกข้อมูลร้านค้าแล้ว|Shop profile saved/).waitFor();assert.equal(mutations,1);
  assert.equal(await page.getByRole("heading",{name:"Updated fixture"}).count(),1);assert.equal(await page.getByText("/fixture-store").count(),1);
  await input.fill("Conflict");conflict=true;await button.click();await page.getByRole("alert").waitFor();assert.equal(await input.count(),0);assert.equal(mutations,2);
  conflict=false;await page.getByRole("button",{name:/โหลดใหม่|Reload/}).click();await input.waitFor();
  active=other;await input.fill("Wrong account");await button.click();await page.getByRole("alert").waitFor();assert.equal(mutations,2);assert.equal(await input.count(),0);
  active=shop;wrong=true;await page.reload();await page.getByRole("alert").waitFor();assert.equal(await input.count(),0);
  assert(await page.locator("html").evaluate(el=>el.scrollWidth<=el.clientWidth+1));assert.equal(errors.length,0,JSON.stringify(errors));await ctx.close();
  console.log("PASS primary shop profile browser "+width+": actual form, exact saved response, stale revision and owner mismatch, responsive");
 }
}finally{await browser.close()}})().catch(e=>{console.error(e);process.exitCode=1});
