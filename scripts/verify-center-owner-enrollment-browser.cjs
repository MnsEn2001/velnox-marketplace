// Offline actual compiled UI; every API response is synthetic. No live token or record.
const assert=require("node:assert/strict"),{createHmac}=require("node:crypto"),path=require("node:path"),fs=require("node:fs/promises");
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||"playwright");
const origin="https://velcenter.pages.dev",base=path.resolve(process.env.VELNOX_CENTER_DIST||"apps/velcenter/dist"),token="a".repeat(64);
function testSeed(base32){
 let acc=0,bits=0;const bytes=[];
 for(const char of base32){acc=(acc<<5)|"ABCDEFGHIJKLMNOPQRSTUVWXYZ234567".indexOf(char);bits+=5;if(bits>=8){bytes.push((acc>>(bits-=8))&255);}}
 return Buffer.from(bytes);
}
function code(seed,step){
 const buffer=Buffer.alloc(8);buffer.writeBigUInt64BE(BigInt(step));
 const mac=createHmac("sha1",seed).update(buffer).digest();
 return String((mac.readUInt32BE(mac[mac.length-1]&15)&0x7fffffff)%1000000).padStart(6,"0");
}
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_EXECUTABLE||undefined,args:["--no-sandbox"]});
 try{
 const ctx=await browser.newContext({viewport:{width:390,height:844},serviceWorkers:"block"});let finish=0,valid=true,body,rejectFirst=true;
 await ctx.route("**/*",async route=>{
  const req=route.request(),url=new URL(req.url());if(url.origin!==origin)return route.abort();
  const json=data=>route.fulfill({status:200,json:{success:true,data}});
  if(url.pathname==="/api/center-qa/owner-invite/info"){assert.deepEqual(req.postDataJSON(),{inviteToken:token});return valid?json({email:"fixture@example.test",name:"Fixture owner"}):route.fulfill({status:401,json:{success:false}});}
  if(url.pathname==="/api/center-qa/owner-invite/finish"){finish++;body=req.postDataJSON();if(rejectFirst){rejectFirst=false;return route.fulfill({status:403,json:{success:false}});}return json({enrolled:true});}
  if(url.pathname.startsWith("/api/"))return route.fulfill({status:404});
  let file=path.resolve(base,"."+decodeURIComponent(url.pathname));if(!file.startsWith(base+"/"))return route.abort();
  if(!(await fs.stat(file).catch(()=>null))?.isFile())file=path.join(base,"index.html");
  const ext=path.extname(file),type=({".html":"text/html",".js":"application/javascript",".css":"text/css",".svg":"image/svg+xml",".json":"application/json"})[ext]||"application/octet-stream";
  return route.fulfill({body:await fs.readFile(file),contentType:type});
 });
 const page=await ctx.newPage();await page.goto(origin+"/auth#owner-invite="+token);
 await page.getByText("Fixture owner · fixture@example.test").waitFor();
 assert(!page.url().includes(token),"invite must leave address bar");
 const setupKey=await page.locator("code").textContent();assert.match(setupKey,/^[A-Z2-7]{52}$/);const uri=await page.getByRole("link",{name:"เปิดแอป Authenticator"}).getAttribute("href");assert.equal(new URL(uri).searchParams.get("secret"),setupKey);assert.equal(new URL(uri).searchParams.get("algorithm"),"SHA1");
 for(const width of [320,390,768,1440]){await page.setViewportSize({width,height:844});assert(await page.locator("html").evaluate(el=>el.scrollWidth<=el.clientWidth+1),"overflow "+width);}
 const pass=page.getByLabel("รหัสผ่านใหม่",{exact:true}),confirm=page.getByLabel("ยืนยันรหัสผ่าน",{exact:true}),otp=page.getByLabel("รหัส Authenticator 6 หลัก");
 const button=page.getByRole("button",{name:"สร้างบัญชีเจ้าของบริษัท",exact:true});
 const seed=testSeed(setupKey),step=Math.floor(Date.now()/30000),codes=[-1,0,1].map(x=>code(seed,step+x));
 const incorrect=["000000","000001","000002","000003"].find(x=>!codes.includes(x));
 await pass.fill("short12");await confirm.fill("short12");await otp.fill(code(seed,step));assert.equal(await button.isEnabled(),false);
 await pass.fill("valid123");await confirm.fill("mismatch");assert.equal(await button.isEnabled(),false);
 await confirm.fill("valid123");await otp.fill(incorrect);await button.click();
 await page.getByRole("alert").filter({hasText:"รหัส 6 หลักไม่ตรง"}).waitFor();
 assert.equal(finish,0);assert.equal(await pass.inputValue(),"valid123");assert.equal(await otp.inputValue(),"");
 await otp.fill(code(seed,Math.floor(Date.now()/30000)));await button.click();
 await page.getByRole("alert").filter({hasText:"ระบบยังไม่สามารถยืนยันบัญชีได้"}).waitFor();
 assert.equal(finish,1);assert.equal(await pass.inputValue(),"valid123");assert.equal(await otp.inputValue(),"");assert(await button.isDisabled());
 await page.getByRole("button",{name:"ตรวจคำเชิญก่อนส่งอีกครั้ง",exact:true}).click();
 await page.getByText(/คำเชิญเดิมยังใช้งานได้/).waitFor();assert.equal(await page.locator("code").textContent(),setupKey);assert.equal(await pass.inputValue(),"valid123");assert.equal(finish,1);
 await otp.fill(code(seed,Math.floor(Date.now()/30000)));await button.click();
 await page.getByText(/สร้างบัญชีเจ้าของบริษัทเรียบร้อยแล้ว/).waitFor();
 assert.equal(finish,2);assert.deepEqual(Object.keys(body).sort(),["algorithm","inviteToken","password","seedHex","totp"]);assert.equal(body.algorithm,"SHA-1");assert.equal(body.inviteToken,token);assert.equal(body.seedHex,seed.toString("hex"));assert.equal(body.password,"valid123");
 assert.equal(await page.locator("code").count(),0);
 const store=await page.evaluate(()=>[localStorage,sessionStorage].flatMap(s=>Array.from({length:s.length},(_,i)=>s.getItem(s.key(i)))));
 assert(!JSON.stringify(store).includes(token)&&!JSON.stringify(store).includes(body.seedHex)&&!JSON.stringify(store).includes(body.password));
 valid=false;const second=await ctx.newPage();await second.goto(origin+"/auth#owner-invite="+token);
 await second.getByRole("alert").waitFor();assert.equal(await second.getByRole("button",{name:"สร้างบัญชีเจ้าของบริษัท",exact:true}).count(),0);
 console.log("PASS compiled owner invitation: secret removed from URL, responsive form, password match, no storage, correct body, invalid invite closed");
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1});
