const assert=require("node:assert/strict"),path=require("node:path"),fs=require("node:fs/promises");
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||"playwright");
const owner="11111111-1111-4111-8111-111111111111",other="22222222-2222-4222-8222-222222222222",ticket="33333333-3333-4333-8333-333333333333",text="Fixture issue from browser";
const row={id:ticket,category:"account",description:text,state:"open",response:null,createdAt:"2026-12-25T00:00:00Z",updatedAt:"2026-12-25T00:00:00Z"};
const actor={id:owner,name:"Fixture owner",email:"fixture@example.test",role:"owner",audience:"velcenter",method:"password+totp"};
async function staticFile(route,base,p){let f=path.resolve(base,"."+decodeURIComponent(p));if(f!==base&&!f.startsWith(base+"/"))return route.abort();try{if((await fs.stat(f)).isFile())return route.fulfill({path:f})}catch{}return route.fulfill({path:path.join(base,"index.html")});}
async function consent(page){const button=page.getByRole("button",{name:/Reject non-essential|ปฏิเสธที่ไม่จำเป็น/i});if(await button.count())await button.click();}
(async()=>{const browser=await chromium.launch({executablePath:process.env.CHROMIUM_EXECUTABLE||undefined,args:["--no-sandbox"]});try{
 const shopBase=path.resolve(process.env.VELNOX_SHOP_DIST||"apps/velshop/dist"),centerBase=path.resolve(process.env.CENTER_DIST||"apps/velcenter/dist");
 for(const width of [320,390,768,1440]){
  const ctx=await browser.newContext({viewport:{width,height:844},serviceWorkers:"block"});
  let items=[],calls=0,submit=0,client,spoof=false;
  await ctx.route("**/*",async route=>{
   const r=route.request(),u=new URL(r.url()),p=u.pathname;if(u.origin!=="https://velshop.pages.dev")return route.abort();
   const json=(data,status=200)=>route.fulfill({status,json:status===200?{success:true,data}:{success:false,error:{code:"UNAVAILABLE",message:"Fixture"}}});
   if(p==="/api/auth/provisional/me")return json({user:{accountType:"marketplace",accountId:owner,email:"fixture@example.invalid",name:"Fixture",emailVerified:false,scope:"provisional-browse"}});
   if(p==="/api/auth/provisional/status")return json({enabled:true,accountType:"marketplace",turnstileRequired:true});
   if(p==="/api/auth/provisional/customer-support"){
    calls++;assert.equal(r.headers()["x-velnox-support-owner"],owner);
    if(r.method()==="POST"){const b=r.postDataJSON();if(b.action==="submit"){submit++;assert.equal(b.description,text);assert.equal(b.category,"account");client??=b.clientId;assert.equal(client,b.clientId);if(submit===1)return json(null,503);items=[row];}
     else{assert.deepEqual(b,{action:"withdraw",ticketId:ticket});items=[{...row,state:"withdrawn"}];}}
    return json({owner:spoof?other:owner,items});
   }
   if(p.startsWith("/api/"))return json(null,404);return staticFile(route,shopBase,p);
  });
  const page=await ctx.newPage();await page.goto("https://velshop.pages.dev/help");await consent(page);
  const input=page.locator("#support-description");await input.waitFor();await page.getByText(/ยังไม่มีคำร้อง|No tickets yet/).waitFor();
  assert.equal(await page.locator('#contact a[href*="mailto:"]').count(),0);assert.equal(await page.locator('a[href="/chat?support=1"]').count(),0);
  await input.fill(text);const send=page.getByRole("button",{name:/^ส่งคำร้อง$|^Submit ticket$/});await send.click();await page.getByRole("alert").waitFor();await send.click();
  await page.getByText(text,{exact:true}).waitFor();await page.getByRole("button",{name:/ถอนคำร้อง|Withdraw ticket/}).click();await page.getByText(/ถอนคำร้องแล้ว|Withdrawn/).waitFor();
  spoof=true;await page.getByRole("button",{name:/^รีเฟรช$|^Refresh$/}).click();await page.getByRole("alert").waitFor();
  assert.equal(submit,2);assert(await page.locator("html").evaluate(el=>el.scrollWidth<=el.clientWidth+1),"buyer overflow "+width);
  await ctx.close();
  const co=await browser.newContext({viewport:{width,height:844},serviceWorkers:"block"});let current=row,enabled=true,wrong=false,count=0;
  await co.route("**/*",async route=>{
   const r=route.request(),u=new URL(r.url()),p=u.pathname;if(u.origin!=="https://velcenter.pages.dev")return route.abort();
   const json=data=>route.fulfill({status:200,json:{success:true,data}});
   if(p==="/api/center-qa/status")return json({serviceConfigured:true,staffLogin:true,identityScope:"primary_marketplace",customerSupport:enabled});
   if(p==="/api/center-qa/me")return json({user:actor});
   if(p==="/api/center-qa/customer-support"){count++;assert.equal(r.headers()["x-velnox-center-actor"],owner);const {description,response,...summary}=current;return json({scope:"primary_marketplace",actorId:wrong?other:owner,items:[summary]});}
   if(p==="/api/center-qa/customer-support/action"){
    assert.equal(r.headers()["x-velnox-center-actor"],owner);const b=r.postDataJSON();assert.equal(b.ticketId,ticket);
    if(b.action==="acknowledge"){assert.equal(b.response,"Fixture staff answer");current={...row,state:"acknowledged",response:b.response};}
    if(b.action==="close"){assert.equal(b.response,"Fixture closed answer");current={...row,state:"closed",response:b.response};}
    return json({actorId:owner,scope:"primary_marketplace",ticket:current});
   }
   if(p.startsWith("/api/"))return route.fulfill({status:404});return staticFile(route,centerBase,p);
  });
  const staff=await co.newPage();await staff.goto("https://velcenter.pages.dev/auth");
  const panel=staff.getByRole("region",{name:/คำร้องฝ่ายช่วยเหลือ|Customer support tickets/});await panel.getByRole("button",{name:/บัญชี.*ส่งคำร้องแล้ว|Account.*Submitted/}).waitFor();
  assert.equal(await panel.getByText(text,{exact:true}).count(),0);
  await panel.getByRole("button",{name:/บัญชี.*ส่งคำร้องแล้ว|Account.*Submitted/}).click();await panel.getByText(text,{exact:true}).waitFor();
  const reply=panel.locator("#operator-support-response");await reply.fill("Fixture staff answer");await panel.getByRole("button",{name:/รับทราบและตอบ|Acknowledge and reply/}).click();await panel.getByText("Fixture staff answer",{exact:true}).waitFor();
  await reply.fill("Fixture closed answer");await panel.getByRole("button",{name:/ตอบและปิดคำร้อง|Reply and close/}).click();await staff.getByRole("alertdialog").getByRole("button",{name:/ยืนยันส่งและปิด|Confirm reply and close/}).click();await reply.waitFor({state:"detached"});await panel.getByText("Fixture closed answer",{exact:true}).waitFor();assert.equal(await reply.count(),0);
  wrong=true;await panel.getByRole("button",{name:/รีเฟรชคำร้อง|Refresh tickets/}).click();await panel.getByRole("alert").waitFor();assert.equal(await panel.getByText(text,{exact:true}).count(),0);
  assert(await staff.locator("html").evaluate(el=>el.scrollWidth<=el.clientWidth+1),"center overflow "+width);
  enabled=false;const before=count;await staff.reload();await staff.getByText(actor.email).first().waitFor();assert.equal(await panel.count(),0);assert.equal(count,before);
  await co.close();console.log("PASS compiled buyer+Center support "+width+": create retry, withdraw, detail/reply/close, owner projection, capability");
 }
}finally{await browser.close();}})().catch(e=>{console.error(e);process.exitCode=1});
