// Built portal fixture only: no actual account, API, or telemetry traffic.
const assert=require("node:assert/strict"),fs=require("node:fs/promises"),path=require("node:path");
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||"playwright");
const langKey="velnox.shop.language",anonymousKey="velnox_anon_id";
const labels={th:"เปลี่ยนภาษา",en:"Change language",my:"ဘာသာစကား ပြောင်းရန်"};
const names={th:"ภาษาไทย",en:"English",my:"မြန်မာ"};
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_EXECUTABLE||undefined,args:["--no-sandbox"]});
 try{
 const setup=async(site,stored,options={})=>{
  const origin="https://"+site+".pages.dev",base=path.resolve("apps",site,"dist");
  const ctx=await browser.newContext({viewport:{width:390,height:844},serviceWorkers:"block"});
  if(stored)await ctx.addInitScript(({key,stored})=>localStorage.setItem(key,stored),{key:langKey,stored});
  let requests=[];await ctx.route("**/*",async route=>{
   const url=new URL(route.request().url());
   if(url.pathname.startsWith("/api/"))return route.fulfill({status:503,headers:{"Access-Control-Allow-Origin":origin,"Access-Control-Allow-Credentials":"true"},json:{success:false,error:{code:"UNAVAILABLE"}}});
   if(url.origin!==origin)return route.abort();
   const en=/en-dictionary-.*\.js$/.test(url.pathname),my=/my-dictionary-.*\.js$/.test(url.pathname);
   if(en||my){requests.push(en?"en":"my");if(en&&options.failEn)return route.abort();if(en&&options.slowEn)await new Promise(r=>setTimeout(r,800));}
   let file=path.resolve(base,"."+decodeURIComponent(url.pathname));if(file!==base&&!file.startsWith(base+"/"))return route.abort();
   if(!(await fs.stat(file).catch(()=>null))?.isFile())file=path.join(base,"index.html");
   const type={".html":"text/html",".js":"application/javascript",".css":"text/css",".svg":"image/svg+xml",".json":"application/json",".webmanifest":"application/manifest+json"}[path.extname(file)]||"application/octet-stream";
   return route.fulfill({body:await fs.readFile(file),contentType:type});
  });
  const page=await ctx.newPage();await page.goto(origin+"/auth");
  return {page,ctx,requests,origin};
 };
 const assertLang=async(page,l)=>{await page.waitForFunction(l=>document.documentElement.lang===l,l);await page.getByLabel(labels[l],{exact:true}).first().waitFor();};
 const pick=async(page,from,to)=>{
  const select=page.locator("select").filter({has:page.locator('option[value="'+to+'"]')});
  if(await select.count()){await select.first().selectOption(to);return;}
  await page.getByRole("button",{name:labels[from],exact:true}).click();
  await page.getByRole("option",{name:names[to],exact:true}).click();
 };
 const a=await setup("velshop",null,{slowEn:true});await assertLang(a.page,"th");assert.deepEqual(a.requests,[]);
 await a.page.setViewportSize({width:320,height:844});assert(await a.page.locator("html").evaluate(e=>e.scrollWidth<=e.clientWidth+1));
 await pick(a.page,"th","en");await pick(a.page,"th","my");await assertLang(a.page,"my");await a.page.waitForTimeout(1000);
 assert.equal(await a.page.evaluate(()=>document.documentElement.lang),"my");assert.equal(await a.page.evaluate(k=>localStorage.getItem(k),langKey),"my");assert.deepEqual(new Set(a.requests),new Set(["en","my"]));
 await pick(a.page,"my","en");await assertLang(a.page,"en");assert.equal(a.requests.filter(x=>x==="en").length,1);
 await pick(a.page,"en","th");await assertLang(a.page,"th");assert.equal(await a.page.evaluate(k=>localStorage.getItem(k),langKey),"th");
 await a.page.goto(a.origin+"/");await a.page.waitForTimeout(800);assert.equal(await a.page.evaluate(k=>localStorage.getItem(k),anonymousKey),null);
 await a.ctx.close();
 const failed=await setup("velshop",null,{failEn:true});await assertLang(failed.page,"th");await pick(failed.page,"th","en");await failed.page.getByRole("alert").filter({hasText:"โหลดภาษาไม่สำเร็จ"}).waitFor();assert.equal(await failed.page.evaluate(()=>document.documentElement.lang),"th");assert.equal(await failed.page.evaluate(k=>localStorage.getItem(k),langKey),null);await failed.ctx.close();
 for(const site of ["velshop","velseller","velcenter"]){for(const lang of ["en","my"]){const c=await setup(site,lang);await assertLang(c.page,lang);assert.deepEqual(c.requests,[lang]);assert.equal(await c.page.evaluate(k=>localStorage.getItem(k),langKey),lang);for(const w of [320,390,768,1440]){await c.page.setViewportSize({width:w,height:844});assert(await c.page.locator("html").evaluate(e=>e.scrollWidth<=e.clientWidth+1),site+" "+lang+" "+w);}await c.ctx.close();}}
 console.log("PASS all three built portals: lazy exact locales, rapid switch latest-wins, cached switch, failed chunk keeps prior locale, stored language, no dormant tracking ID, four viewport widths");
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1});
