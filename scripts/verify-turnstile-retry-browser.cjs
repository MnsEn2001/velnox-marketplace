/* Real built UI, synthetic intercepted HTTPS only. No real CAPTCHA response or network. */
const assert=require("node:assert/strict"),fs=require("node:fs/promises"),path=require("node:path");
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||"playwright-core");
const mock=`window.__widgets=[];window.turnstile={
render(el,o){const target=typeof el==='string'?document.querySelector(el):el;const i=window.__widgets.length;window.__widgets.push({target,o,response:null});target.textContent="Fixture challenge "+o.action;return "fixture-"+i;},
remove(id){const w=window.__widgets[Number(id.split("-")[1])];if(w){w.target.textContent="";w.response=null;}},
getResponse(id){return window.__widgets[Number(id.split("-")[1])]?.response;},
reset(id){const w=window.__widgets[Number(id.split("-")[1])];if(w)w.response=null;}
};`;
(async()=>{const browser=await chromium.launch({executablePath:process.env.CHROMIUM_EXECUTABLE||undefined,args:["--no-sandbox"]});try{
 const ctx=await browser.newContext({viewport:{width:390,height:844},locale:"th-TH",serviceWorkers:"block"});
 let requests=0,mutations=0;
 await ctx.route("**/*",async route=>{
  const r=route.request(),u=new URL(r.url());
  if(u.origin==="https://challenges.cloudflare.com"){
   requests++; if(requests===1)return route.abort();
   return route.fulfill({status:200,contentType:"application/javascript",body:mock});
  }
  if(u.origin!=="https://velshop.pages.dev")return route.abort();
  if(u.pathname.startsWith("/api/")){
   if(r.method()!=="GET"){mutations++;return route.fulfill({status:400,json:{success:false}});}
   if(u.pathname==="/api/auth/provisional/status")return route.fulfill({json:{success:true,data:{enabled:true,turnstileRequired:true,accountType:"marketplace"}}});
   return route.fulfill({status:401,json:{success:false,error:{code:"UNAUTHORIZED"}}});
  }
  const base=path.resolve("apps/velshop/dist");let f=path.resolve(base,"."+decodeURIComponent(u.pathname));if(f!==base&&!f.startsWith(base+"/"))return route.abort();
  if(!(await fs.stat(f).catch(()=>null))?.isFile())f=path.join(base,"index.html");
  const contentType=({".html":"text/html",".js":"application/javascript",".css":"text/css",".svg":"image/svg+xml"})[path.extname(f)]||"application/octet-stream";
  return route.fulfill({body:await fs.readFile(f),contentType});
 });
 const page=await ctx.newPage();await page.goto("https://velshop.pages.dev/auth");
 const consent=page.getByRole("button",{name:/ปฏิเสธที่ไม่จำเป็น|Reject non-essential/i});if(await consent.count())await consent.click();
 const widget=page.getByTestId("turnstile-widget");
 const retry=widget.locator("xpath=..").getByRole("button",{name:/ลองอีกครั้ง|ลองใหม่|Retry/});
 const login=page.getByRole("button",{name:"เข้าสู่ระบบ",exact:true});
 await retry.waitFor({timeout:20000}); assert(await login.isDisabled()); assert.equal(requests,1);
 await retry.click();await widget.getByText("Fixture challenge password_login").waitFor();
 assert.equal(requests,2);assert(await login.isDisabled());
 await page.getByRole("tab",{name:"สมัครสมาชิก"}).click();
 await widget.getByText("Fixture challenge password_register").waitFor();
 const register=page.getByRole("button",{name:"สมัครสมาชิก",exact:true});
 await page.evaluate(()=>window.__widgets[0].o.callback("fixture-stale-login"));
 assert(await register.isDisabled());
 // Failure invalidates pending response even if the provider stores stale value.
 await page.evaluate(()=>{const w=window.__widgets.at(-1);w.response="fixture-expired";w.o["error-callback"]();});
 await retry.waitFor();assert(await register.isDisabled());
 const old=await page.evaluate(()=>window.__widgets.length-1);
 await retry.click();await widget.getByText("Fixture challenge password_register").waitFor();
 await page.evaluate(i=>window.__widgets[i].o.callback("fixture-stale-register"),old);
 assert(await register.isDisabled());
 await page.evaluate(()=>{const w=window.__widgets.at(-1);w.response="fixture-current";w.o.callback("fixture-current");});
 await page.waitForFunction(()=>!Array.from(document.querySelectorAll("button")).find(b=>b.textContent.trim()==="สมัครสมาชิก")?.disabled);
 await page.getByText(/ยืนยันสำเร็จ|Verified/).waitFor();
 for(const width of [320,390,768,1440]){await page.setViewportSize({width,height:844});assert(await page.locator("html").evaluate(el=>el.scrollWidth<=el.clientWidth+1));}
 assert.equal(mutations,0);
 console.log("PASS built auth: failed script reload, visible retry, action/generation fence, expired fallback denied, current fixture response only, four widths, no real provider/network or auth writes");
 }finally{await browser.close();}})().catch(e=>{console.error(e);process.exitCode=1;});
