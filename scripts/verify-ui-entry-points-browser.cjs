// Compiled original UI, intercepted requests only. No provider/production writes.
const assert=require("node:assert/strict"),fs=require("node:fs/promises"),path=require("node:path");
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||"playwright-core");
const providerFixture=`window.turnstile={render(el,o){window.__size=o.size;const d=document.createElement('div');d.textContent='Fixture challenge';d.style.width=o.size==='compact'?'150px':'300px';d.style.height=o.size==='compact'?'140px':'65px';el.append(d);return 'fixture';},remove(){},reset(){},getResponse(){return null}};`;
(async()=>{const browser=await chromium.launch({executablePath:process.env.CHROMIUM_EXECUTABLE||undefined,args:["--no-sandbox"]});try{
for(const width of [320,390,768,1440]){
 const ctx=await browser.newContext({viewport:{width,height:844},serviceWorkers:"block"});let writes=0,centerReads=0;
 await ctx.route("**/*",async route=>{
  const req=route.request(),u=new URL(req.url());if(u.origin==="https://challenges.cloudflare.com")return route.fulfill({contentType:"application/javascript",body:providerFixture});
  const site=["velshop","velseller","velcenter"].find(s=>u.origin==="https://"+s+".pages.dev");if(!site)return route.abort();
  if(u.pathname.startsWith("/api/")){
   if(req.method()!=="GET"){writes++;return route.fulfill({status:401});}
   const data=d=>route.fulfill({json:{success:true,data:d}});
   if(u.pathname==="/api/auth/provisional/status")return data({enabled:true,accountType:"marketplace",turnstileRequired:true});
   if(u.pathname==="/api/auth/provisional-seller/status")return data({enabled:true,accountType:"marketplace",turnstileRequired:true});
   if(u.pathname==="/api/center-qa/status"){centerReads++;return data({serviceConfigured:false,staffLogin:false,identityScope:"primary_marketplace"});}
   return route.fulfill({status:401,json:{success:false,error:{code:"UNAUTHORIZED"}}});
  }
  const base=path.resolve("apps",site,"dist");let file=path.resolve(base,"."+decodeURIComponent(u.pathname));if(file!==base&&!file.startsWith(base+"/"))return route.abort();if(!(await fs.stat(file).catch(()=>null))?.isFile())file=path.join(base,"index.html");return route.fulfill({path:file});
 });
 const page=await ctx.newPage();
 const overflow=async()=>assert(await page.locator("html").evaluate(e=>e.scrollWidth<=e.clientWidth+1),"document overflows "+width+" "+page.url());
 await page.goto("https://velshop.pages.dev/settings");
 await page.getByRole("heading",{level:1,name:/ตั้งค่า|Settings/}).waitFor();
 assert.equal(await page.locator('a[href="/auth?returnTo=%2Fnotifications"]').count(),1);
 const reject=page.getByRole("button",{name:/ปฏิเสธที่ไม่จำเป็น|Reject non-essential/});if(await reject.count())await reject.click();
 await page.getByRole("button",{name:/ตั้งค่าคุกกี้|Cookie settings/}).first().click();
 const dialog=page.getByRole("dialog");await dialog.waitFor();await dialog.getByRole("button",{name:/บันทึก|Save/}).click();await overflow();
 assert.equal(await page.evaluate(()=>JSON.parse(localStorage.getItem("velnox_cookie_consent")).analytics),false);
 await page.goto("https://velshop.pages.dev/auth?mode=register&returnTo=%2Fproducts");await page.getByRole("tab",{name:/สมัครสมาชิก|Sign up|Register/}).waitFor();
 assert.equal(await page.getByRole("tab",{name:/สมัครสมาชิก|Sign up|Register/}).getAttribute("aria-selected"),"true");
 await page.getByText("Fixture challenge").waitFor();assert.equal(await page.evaluate(()=>window.__size),width===320?"compact":"flexible");await overflow();
 if(process.env.VELNOX_UI_EVIDENCE)await page.screenshot({path:path.join(process.env.VELNOX_UI_EVIDENCE,"shop-auth-"+width+".png")});
 await page.goto("https://velseller.pages.dev/auth?marketplace=1");
 await page.getByLabel(/เปลี่ยนภาษา|Change language/).waitFor();
 await page.getByText("Fixture challenge").waitFor();await overflow();
 const eye=page.getByRole("button",{name:/แสดงหรือซ่อนรหัสผ่าน|Show or hide password/});const box=await eye.boundingBox();assert(box.width>=43&&box.height>=43);
 await page.getByLabel(/เปลี่ยนภาษา|Change language/).selectOption("en");await page.getByText("Sign in with your Velnox marketplace account").waitFor();
 if(process.env.VELNOX_UI_EVIDENCE)await page.screenshot({path:path.join(process.env.VELNOX_UI_EVIDENCE,"seller-auth-"+width+".png")});
 await page.goto("https://velcenter.pages.dev/auth");await page.getByText(/ระบบเข้าสู่ระบบ VelCenter ยังไม่พร้อม|VelCenter sign-in is temporarily unavailable/).waitFor();
 assert.equal(await page.getByText(/เลือกชมสินค้าได้|browse products/).count(),0);
 const retry=page.getByRole("button",{name:/ลองใหม่|Try again/});await retry.waitFor();const before=centerReads;await retry.click();await page.waitForFunction(()=>Array.from(document.querySelectorAll("button")).some(b=>/ลองใหม่|Try again/.test(b.textContent||"")));assert(centerReads>before);
 await overflow();if(process.env.VELNOX_UI_EVIDENCE)await page.screenshot({path:path.join(process.env.VELNOX_UI_EVIDENCE,"center-auth-"+width+".png")});
 assert.equal(writes,0);await ctx.close();console.log("PASS UI entry points "+width+" settings/privacy, registration mode, compact verification, seller language/touch, Center readiness/retry");
}
}finally{await browser.close()}})().catch(e=>{console.error(e);process.exitCode=1});
