// Canonical compiled entry UI, intercepted synthetic requests only.
// No production accounts, actual invite, provider credentials or database.
const assert=require("node:assert/strict"),{createHmac}=require("node:crypto"),path=require("node:path"),fs=require("node:fs/promises");
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||"playwright");
const origin="https://velcenter.pages.dev",base=path.resolve(process.env.VELNOX_CENTER_DIST||"apps/velcenter/dist"),token="a".repeat(64);
const id=n=>"22222222-2222-4222-8222-"+String(n).padStart(12,"0");
const actor={id:id(1),name:"Fixture owner",email:"fixture@example.test",role:"owner",audience:"velcenter",method:"password+totp"};
const alternate={...actor,id:id(2),name:"Other fixture staff",email:"other@example.test",role:"admin"};
const caps={serviceConfigured:true,staffLogin:true,identityScope:"primary_marketplace",primaryOverview:true,customerSupport:true,orderSupport:true};
const counters={scope:"primary_marketplace",buyerCount:8,sellerCount:2,verifiedSellerCount:1,pendingSellerCount:1,shopCount:2,activeShopCount:1,productCount:6,draftProductCount:1,pendingProductCount:1,publishedProductCount:4,orderCount:0,paidOrderCount:0,excludedProductCount:3,sandboxOrderCount:2,sandboxPaidOrderCount:1,unclassifiedOrderCount:4,testPurchaseCount:5,testPaidPurchaseCount:3};
function decodeSeed(base32){let acc=0,bits=0;const bytes=[];for(const char of base32){acc=(acc<<5)|"ABCDEFGHIJKLMNOPQRSTUVWXYZ234567".indexOf(char);bits+=5;if(bits>=8)bytes.push((acc>>(bits-=8))&255);}return Buffer.from(bytes);}
function code(seed,step){const buffer=Buffer.alloc(8);buffer.writeBigUInt64BE(BigInt(step));const mac=createHmac("sha1",seed).update(buffer).digest();return String((mac.readUInt32BE(mac[mac.length-1]&15)&0x7fffffff)%1000000).padStart(6,"0");}
async function staticFile(route,u){let f=path.resolve(base,"."+decodeURIComponent(u.pathname));if(f!==base&&!f.startsWith(base+"/"))return route.abort();if(!(await fs.stat(f).catch(()=>null))?.isFile())f=path.join(base,"index.html");return route.fulfill({path:f});}
async function paste(input,value){await input.evaluate((n,v)=>{const data=new DataTransfer();data.setData("text/plain",v);n.dispatchEvent(new ClipboardEvent("paste",{clipboardData:data,bubbles:true,cancelable:true}));},value);}
(async()=>{const browser=await chromium.launch({executablePath:process.env.CHROMIUM_EXECUTABLE||undefined,args:["--no-sandbox"]});try{
for(const width of [320,390,768,1440]){
 const ctx=await browser.newContext({viewport:{width,height:844},serviceWorkers:"block"});
 let infos=0,finishes=0,loginPosts=0,overviewReads=0,infoMode="temporary",finishMode="unknown",loginMode="denied",session=null,finishBodies=[],unexpected=[];
 await ctx.route("**/*",async route=>{
  const req=route.request(),u=new URL(req.url()),p=u.pathname;
  if(u.origin!==origin)return route.abort();
  const json=(data,status=200)=>route.fulfill({status,json:status===200?{success:true,data}:{success:false,error:{code:"FIXTURE"}}});
  if(p==="/api/center-qa/owner-invite/info"){
   infos++;assert.equal(req.method(),"POST");assert.deepEqual(req.postDataJSON(),{inviteToken:token});
   if(infoMode==="temporary")return json(null,503);
   if(infoMode==="consumed")return json(null,403);
   return json({email:actor.email,name:actor.name});
  }
  if(p==="/api/center-qa/owner-invite/finish"){
   finishes++;const b=req.postDataJSON();finishBodies.push(b);assert.deepEqual(Object.keys(b).sort(),["algorithm","inviteToken","password","seedHex","totp"]);
   assert.equal(b.algorithm,"SHA-1");assert.equal(b.inviteToken,token);assert.equal(b.password,"fixture-pass");
   if(finishMode==="unknown")return json(null,503);
   return json({enrolled:true});
  }
  if(p==="/api/center-qa/status")return json(caps);
  if(p==="/api/center-qa/me")return session?json({user:session}):json(null,401);
  if(p==="/api/center-qa/login"){
   loginPosts++;assert.deepEqual(req.postDataJSON(),{email:actor.email,password:"fixture-pass",totp:"123456"});
   if(loginMode==="denied")return json(null,403);
   if(loginMode==="missing"){session=null;return json(null,503);}
   if(loginMode==="unknown"){session=actor;return json(null,503);}
   if(loginMode==="wrong"){session=alternate;return json({user:actor});}
   if(loginMode==="role"){session={...actor,role:"admin"};return json({user:actor});}
   session=actor;return json({user:actor});
  }
  if(p==="/api/center-qa/logout"){session=null;return json({});}
  if(p==="/api/center-qa/overview"){overviewReads++;assert.equal(req.headers()["x-velnox-center-actor"],actor.id);return json(counters);}
  if(p.startsWith("/api/center-qa/")){unexpected.push(p);return json(null,404);}
  if(p.startsWith("/api/"))return json(null,404);
  return staticFile(route,u);
 });
 const page=await ctx.newPage(),overflow=async()=>assert(await page.locator("html").evaluate(n=>n.scrollWidth<=n.clientWidth+1),"horizontal overflow "+width);
 await page.goto(origin+"/auth#owner-invite=invalid");
 await page.getByRole("alert").filter({hasText:/คำเชิญไม่ถูกต้อง|invitation is invalid/}).waitFor();
 assert.equal(new URL(page.url()).hash,"");assert.equal(infos,0);assert.equal(finishes,0);
 await page.goto(origin+"/auth#owner-invite="+token);
 await page.getByRole("alert").filter({hasText:/ยังตรวจคำเชิญไม่สำเร็จ|Could not check the invitation/}).waitFor();
 assert.equal(new URL(page.url()).hash,"");assert.equal(infos,1);assert.equal(await page.locator("code").count(),0);
 infoMode="valid";
 await page.getByRole("button",{name:/^ตรวจคำเชิญอีกครั้ง$|^Retry invitation check$/}).click();
 await page.getByText(actor.name+" · "+actor.email).waitFor();assert.equal(infos,2);
 const key=await page.locator("code").textContent(),seed=decodeSeed(key);
 assert.match(key,/^[A-Z2-7]{52}$/);
 const otpUri=new URL(await page.getByRole("link",{name:/เปิดแอป Authenticator|Open authenticator app/}).getAttribute("href"));
 assert.equal(otpUri.searchParams.get("secret"),key);assert.equal(otpUri.searchParams.get("algorithm"),"SHA1");assert.equal(otpUri.searchParams.get("digits"),"6");assert.equal(otpUri.searchParams.get("period"),"30");
 const pass=page.getByLabel(/^(รหัสผ่านใหม่|New password)$/),confirm=page.getByLabel(/^(ยืนยันรหัสผ่าน|Confirm password)$/),otp=page.getByLabel(/^(รหัส Authenticator 6 หลัก|Six-digit authenticator code)$/);
 const submit=page.getByRole("button",{name:/^สร้างบัญชีเจ้าของบริษัท$|^Set up owner account$/});
 await pass.fill("1234567");await confirm.fill("1234567");await paste(otp,"123 456");assert.equal(await otp.inputValue(),"123456");assert(await submit.isDisabled());
 await paste(otp,"1234567");assert.equal(await otp.inputValue(),"");assert(await submit.isDisabled());
 await pass.fill("fixture-pass");await confirm.fill("wrong-pass");
 await page.getByText(/รหัสผ่านทั้งสองช่องไม่ตรงกัน|The two passwords do not match/).waitFor();assert(await submit.isDisabled());
 await confirm.fill("fixture-pass");
 const reveal=page.getByRole("button",{name:/แสดงหรือซ่อนรหัสผ่านใหม่|Show or hide new password/});await reveal.click();assert.equal(await pass.getAttribute("type"),"text");await reveal.click();
 let fresh=code(seed,Math.floor(Date.now()/30000));await paste(otp,fresh.slice(0,3)+"-"+fresh.slice(3));assert(await submit.isEnabled());
 await overflow();
 if(process.env.VELNOX_UI_EVIDENCE)await page.screenshot({path:path.join(process.env.VELNOX_UI_EVIDENCE,"center-owner-entry-"+width+".png"),fullPage:true,mask:[page.locator("code"),otp]});
 await submit.click();await page.getByRole("alert").filter({hasText:/ผลการตั้งค่ายังไม่ยืนยัน|The setup result is unknown/}).waitFor();
 assert.equal(finishes,1);assert(await submit.isDisabled());assert.equal(await pass.inputValue(),"fixture-pass");assert.equal(await otp.inputValue(),"");assert.equal(await pass.getAttribute("type"),"password");
 assert.equal(finishBodies[0].seedHex,seed.toString("hex"));assert.equal(await page.locator("code").textContent(),key);
 if(width===320)infoMode="consumed";
 await page.getByRole("button",{name:/ตรวจคำเชิญก่อนส่งอีกครั้ง|Check invitation before retrying/}).click();
 if(width===320){
  await page.getByRole("alert").filter({hasText:/คำเชิญไม่ถูกต้อง|invitation is invalid/}).waitFor();
  assert.equal(finishes,1);assert.equal(await page.locator("code").count(),0);assert.equal(await submit.count(),0);
 }else{
  await page.getByText(/คำเชิญเดิมยังใช้งานได้|The same invitation is still usable/).waitFor();assert.equal(infos,3);
  assert.equal(await page.locator("code").textContent(),key);assert.equal(await pass.inputValue(),"fixture-pass");assert.equal(finishes,1);
  finishMode="success";await otp.fill(code(seed,Math.floor(Date.now()/30000)));await submit.click();
  await page.getByText(/สร้างบัญชีเจ้าของบริษัทเรียบร้อยแล้ว|Owner account set up/).waitFor();
  assert.equal(finishes,2);assert.equal(finishBodies[1].seedHex,finishBodies[0].seedHex);assert.equal(await page.locator("code").count(),0);
 }
 const store=await page.evaluate(()=>[localStorage,sessionStorage].flatMap(s=>Array.from({length:s.length},(_,i)=>s.getItem(s.key(i)))));
 assert(!JSON.stringify(store).includes(token)&&!JSON.stringify(store).includes(key)&&!JSON.stringify(store).includes(seed.toString("hex"))&&!JSON.stringify(store).includes("fixture-pass"));
 await page.goto(origin+"/auth");
 const email=page.getByLabel(/^(อีเมล|Email)$/),password=page.getByLabel(/^(รหัสผ่าน|Password)$/),staffOtp=page.getByLabel(/รหัสแอปยืนยันตัวตน 6 หลัก|Six-digit authenticator code/);
 const signIn=page.getByRole("button",{name:/^เข้าสู่ระบบ$|^Sign in$/}),check=page.getByRole("button",{name:/ตรวจสถานะการเข้าสู่ระบบ|Check sign-in status/}),navigation=page.getByRole("navigation",{name:/เมนูจัดการบริษัท|Company management navigation/});
 const fill=async()=>{await email.fill(actor.email);await password.fill("fixture-pass");await paste(staffOtp,"123 456");assert.equal(await staffOtp.inputValue(),"123456");await signIn.click();};
 await email.waitFor();
 assert.equal(await navigation.count(),0);assert.equal(infos,3);
 await page.getByText(/มีปัญหากับรหัส Authenticator|Authenticator code not working/).click();await page.getByText(/เปิดวันที่และเวลาอัตโนมัติบนโทรศัพท์|Enable automatic date and time, then wait/).waitFor();await overflow();
 if(process.env.VELNOX_UI_EVIDENCE)await page.screenshot({path:path.join(process.env.VELNOX_UI_EVIDENCE,"center-staff-entry-"+width+".png"),fullPage:true});
 await email.fill(actor.email);await password.fill("fixture-pass");await paste(staffOtp,"1234567");assert.equal(await staffOtp.inputValue(),"");assert(await signIn.isDisabled());assert.equal(loginPosts,0);
 await fill();await page.getByText(/ไม่สามารถยืนยันบัญชีได้ ตรวจอีเมล|Could not verify sign-in/).waitFor();
 assert.equal(loginPosts,1);assert.equal(await password.inputValue(),"");assert.equal(await staffOtp.inputValue(),"");assert.equal(await check.count(),0);assert.equal(overviewReads,0);
 // HTTP success with another account/session must not open any workspace.
 loginMode="wrong";await fill();await check.waitFor();assert.equal(loginPosts,2);assert(await signIn.isDisabled());
 assert.equal(await navigation.count(),0);await check.click();await page.getByText(/เซสชันไม่ตรงกับบัญชี|The current session does not match/).waitFor();
 assert.equal(await navigation.count(),0);assert.equal(overviewReads,0);assert.equal(loginPosts,2);
 // Matching email but a different actor role is likewise not accepted.
 loginMode="role";await fill();await check.waitFor();await check.click();await page.getByText(/เซสชันไม่ตรงกับบัญชี|The current session does not match/).waitFor();
 assert.equal(overviewReads,0);assert.equal(loginPosts,3);
 // Ambiguous login with no current session requires a fresh submission.
 loginMode="missing";await fill();await check.waitFor();await check.click();
 await page.getByText(/กรอกรหัสผ่านและรหัส Authenticator ใหม่|Enter your password and a fresh authenticator code/).waitFor();
 assert.equal(loginPosts,4);assert.equal(await password.inputValue(),"");assert.equal(await staffOtp.inputValue(),"");assert(await signIn.isDisabled());
 // A committed cookie can be recovered by explicit read-only /me, with no
 // replay of the consumed authenticator code and no unconfirmed actor data.
 loginMode="unknown";await fill();await check.waitFor();assert.equal(loginPosts,5);assert.equal(overviewReads,0);
 await check.click();await navigation.waitFor();await page.getByRole("region",{name:/ภาพรวมฐานข้อมูลตลาด|Marketplace overview/}).locator("dd").first().waitFor();
 assert.equal(loginPosts,5);assert.equal(overviewReads,1);
 await overflow();assert.deepEqual(unexpected,[]);
 await page.getByRole("button",{name:/ออกจากระบบ|Sign out/}).click();await signIn.waitFor();await page.getByText(/ออกจากระบบแล้ว|Signed out/).waitFor();
 await ctx.close();console.log("PASS Center entry "+width+": invalid invite/hash, retry same key, one-use unknown recovery, password/paste, MFA actor binding, read-only login recovery, no overflow");
}
 // Exercise the actual 15-second info deadline with Playwright's clock rather
 // than waiting on the fixture. A stalled request never makes a setup key.
 const timeoutCtx=await browser.newContext({viewport:{width:320,height:844},serviceWorkers:"block"});
 let settle;const gate=new Promise(resolve=>{settle=resolve;});let infoCalls=0;
 await timeoutCtx.route("**/*",async route=>{
  const u=new URL(route.request().url());if(u.origin!==origin)return route.abort();
  if(u.pathname==="/api/center-qa/owner-invite/info"){infoCalls++;await gate;return route.abort().catch(()=>{});}
  if(u.pathname.startsWith("/api/"))return route.fulfill({status:404});
  return staticFile(route,u);
 });
 const slow=await timeoutCtx.newPage();await slow.clock.install();
 await Promise.all([slow.waitForRequest(r=>r.url().includes("/api/center-qa/owner-invite/info")),slow.goto(origin+"/auth#owner-invite="+token,{waitUntil:"domcontentloaded"})]);
 await slow.clock.fastForward(16000);await slow.getByRole("button",{name:/^ตรวจคำเชิญอีกครั้ง$|^Retry invitation check$/}).waitFor();
 assert.equal(infoCalls,1);assert.equal(await slow.locator("code").count(),0);assert.equal(new URL(slow.url()).hash,"");
 settle();await timeoutCtx.close();console.log("PASS Center stalled invitation: 15s bounded check, no key or mutation");
}finally{await browser.close()}})().catch(e=>{console.error(e);process.exitCode=1});
