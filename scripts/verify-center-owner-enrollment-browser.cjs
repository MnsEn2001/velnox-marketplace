// Offline actual compiled UI; every API response is synthetic. No live token or record.
const assert=require("node:assert/strict"),path=require("node:path"),fs=require("node:fs/promises");
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||"playwright");
const origin="https://velcenter.pages.dev",base=path.resolve(process.env.VELNOX_CENTER_DIST||"apps/velcenter/dist"),token="a".repeat(64);
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_EXECUTABLE||undefined,args:["--no-sandbox"]});
 try{
 const ctx=await browser.newContext({viewport:{width:390,height:844},serviceWorkers:"block"});let finish=0,valid=true,body;
 await ctx.route("**/*",async route=>{
  const req=route.request(),url=new URL(req.url());if(url.origin!==origin)return route.abort();
  const json=data=>route.fulfill({status:200,json:{success:true,data}});
  if(url.pathname==="/api/center-qa/owner-invite/info"){assert.deepEqual(req.postDataJSON(),{inviteToken:token});return valid?json({email:"fixture@example.test",name:"Fixture owner"}):route.fulfill({status:401,json:{success:false}});}
  if(url.pathname==="/api/center-qa/owner-invite/finish"){finish++;body=req.postDataJSON();return json({enrolled:true});}
  if(url.pathname.startsWith("/api/"))return route.fulfill({status:404});
  let file=path.resolve(base,"."+decodeURIComponent(url.pathname));if(!file.startsWith(base+"/"))return route.abort();
  if(!(await fs.stat(file).catch(()=>null))?.isFile())file=path.join(base,"index.html");
  const ext=path.extname(file),type=({".html":"text/html",".js":"application/javascript",".css":"text/css",".svg":"image/svg+xml",".json":"application/json"})[ext]||"application/octet-stream";
  return route.fulfill({body:await fs.readFile(file),contentType:type});
 });
 const page=await ctx.newPage();await page.goto(origin+"/auth#owner-invite="+token);
 await page.getByText("Fixture owner · fixture@example.test").waitFor();
 assert(!page.url().includes(token),"invite must leave address bar");
 const setupKey=await page.locator("code").textContent();assert.match(setupKey,/^[A-Z2-7]{52}$/);
 for(const width of [320,390,768,1440]){await page.setViewportSize({width,height:844});assert(await page.locator("html").evaluate(el=>el.scrollWidth<=el.clientWidth+1),"overflow "+width);}
 await page.getByLabel("รหัสผ่านใหม่",{exact:true}).fill("fixture-passphrase-1234");
 await page.getByLabel("ยืนยันรหัสผ่าน",{exact:true}).fill("mismatch-phrase");
 await page.getByLabel("รหัส Authenticator 6 หลัก").fill("123456");
 const button=page.getByRole("button",{name:"สร้างบัญชีเจ้าของบริษัท",exact:true});assert.equal(await button.isEnabled(),false);
 await page.getByLabel("ยืนยันรหัสผ่าน",{exact:true}).fill("fixture-passphrase-1234");await button.click();
 await page.getByText(/สร้างบัญชีเจ้าของบริษัทเรียบร้อยแล้ว/).waitFor();
 assert.equal(finish,1);assert.deepEqual(Object.keys(body).sort(),["inviteToken","password","seedHex","totp"]);assert.equal(body.inviteToken,token);assert.match(body.seedHex,/^[a-f0-9]{64}$/);
 assert.equal(await page.locator("code").count(),0);
 const store=await page.evaluate(()=>[localStorage,sessionStorage].flatMap(s=>Array.from({length:s.length},(_,i)=>s.getItem(s.key(i)))));
 assert(!JSON.stringify(store).includes(token)&&!JSON.stringify(store).includes(body.seedHex)&&!JSON.stringify(store).includes(body.password));
 valid=false;const second=await ctx.newPage();await second.goto(origin+"/auth#owner-invite="+token);
 await second.getByRole("alert").waitFor();assert.equal(await second.getByRole("button",{name:"สร้างบัญชีเจ้าของบริษัท",exact:true}).count(),0);
 console.log("PASS compiled owner invitation: secret removed from URL, responsive form, password match, no storage, correct body, invalid invite closed");
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1});
