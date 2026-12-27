const assert=require("node:assert/strict"),fs=require("node:fs/promises"),path=require("node:path");
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||"playwright");
const origin="https://velshop.pages.dev",owner="11111111-1111-4111-8111-111111111111",other="22222222-2222-4222-8222-222222222222",id="33333333-3333-4333-8333-333333333333",prefix="/api/auth/provisional/commerce/notifications";
const support=process.env.VELNOX_SUPPORT_NOTIFICATION_FIXTURE==="1",title=support?"ร้านค้ารับทราบคำขอแล้ว":"Fixture activity";
(async()=>{const browser=await chromium.launch({executablePath:process.env.CHROMIUM_EXECUTABLE||undefined,args:["--no-sandbox"]});try{
 for(const width of [320,390,768,1440]){
  const ctx=await browser.newContext({viewport:{width,height:844},serviceWorkers:"block"});let read=false,swapped=false,mutations=0,visible=true,failDismiss=false;
  await ctx.route("**/*",async route=>{
   const req=route.request(),u=new URL(req.url()),p=u.pathname;
   if(u.origin!==origin)return route.abort();
   const json=(data,status=200)=>route.fulfill({status,json:status>=400?{success:false,error:{code:"FORBIDDEN",message:"Denied"}}:{success:true,data}});
   if(p==="/api/auth/provisional/me")return json({user:{accountType:"marketplace",accountId:owner,name:"Fixture buyer",email:"fixture@example.invalid",emailVerified:false,scope:"provisional-browse"}});
   if(p==="/api/auth/provisional/status")return json({enabled:true,accountType:"marketplace",turnstileRequired:true});
   if(p===prefix||p.startsWith(prefix+"/")){
    assert.equal(req.headers()["x-velnox-commerce-owner"],owner);
    if(req.method()==="POST"){if(swapped)return json(null,403);mutations++;
      if(p.endsWith("/read-all")){await new Promise(r=>setTimeout(r,200));read=true}
      else if(p.endsWith("/dismiss")||p.endsWith("/dismiss-all")){if(failDismiss)return json(null,503);visible=false;}
      return json({owner,testOnly:false,updated:true})}
    return json({owner:swapped?other:owner,testOnly:false,unreadCount:read||!visible?0:1,items:visible?[{id,type:support?"order":"chat",title,message:support?"ร้านค้ารับทราบคำขอหลังการขายแล้ว แต่ยังไม่ได้ยกเลิกคำสั่งซื้อหรือคืนเงิน":"Real source fixture",isRead:read,createdAt:Date.now(),link:support?"order:"+other:"messages"}]:[]});
   }
   if(p.startsWith("/api/"))return json(null,404);
   const base=path.resolve(process.env.VELNOX_SHOP_DIST||"apps/velshop/dist");let f=path.resolve(base,"."+decodeURIComponent(p));if(!f.startsWith(base+"/")&&f!==base)return route.abort();
   try{if((await fs.stat(f)).isFile())return route.fulfill({path:f})}catch{}
   return route.fulfill({path:path.join(base,"index.html")});
  });
  const page=await ctx.newPage(),errors=[];page.on("pageerror",e=>errors.push(e.message));
  await page.goto(origin+"/notifications");const consent=page.getByRole("button",{name:/Reject non-essential|ปฏิเสธที่ไม่จำเป็น/i});if(await consent.count())await consent.click();
  await page.getByText(title,{exact:true}).first().waitFor();
  const search=page.getByRole("searchbox",{name:/ค้นหาการแจ้งเตือน|Search notifications/});
  await search.fill("not-found-000");await page.getByText(/ไม่พบการแจ้งเตือนที่ตรง|No notifications match/).waitFor();
  assert.equal(await page.getByText(title,{exact:true}).count(),0);assert.equal(mutations,0);
  await page.getByRole("button",{name:/แสดงทั้งหมด|Show all/}).click();
  const type=page.getByRole("combobox",{name:/^ประเภท$|^Type$/});
  await type.selectOption("promotion");await page.getByText(/ไม่พบการแจ้งเตือนที่ตรง|No notifications match/).waitFor();
  await type.selectOption(support?"commerce":"chat");await page.getByText(title,{exact:true}).waitFor();
  const readFilter=page.getByRole("button",{name:/^อ่านแล้ว$|^Read$/});
  await readFilter.click();await page.getByText(/ไม่พบการแจ้งเตือนที่ตรง|No notifications match/).waitFor();
  await page.getByRole("button",{name:/แสดงทั้งหมด|Show all/}).click();assert.equal(mutations,0);
  const mark=page.getByRole("button",{name:/อ่านทั้งหมด|Mark all/i}).first();
  await mark.click();
  const dismiss=page.getByRole("button",{name:/^ลบการแจ้งเตือน$|^Dismiss notification$/i});
  assert.equal(await dismiss.isDisabled(),true);
  await page.waitForFunction(()=>!Array.from(document.querySelectorAll("button")).some(x=>/อ่านทั้งหมด|Mark all/i.test(x.innerText)));
  assert.equal(mutations,1);assert.equal(read,true);
  await readFilter.click();await page.getByText(title,{exact:true}).waitFor();
  await page.getByRole("button",{name:/^ยังไม่ได้อ่าน$|^Unread$/}).click();await page.getByText(/ไม่พบการแจ้งเตือนที่ตรง|No notifications match/).waitFor();
  await page.getByRole("button",{name:/แสดงทั้งหมด|Show all/}).click();await page.getByText(title,{exact:true}).waitFor();
  failDismiss=true;await dismiss.click();await page.waitForFunction(()=>!Array.from(document.querySelectorAll("button")).find(x=>/ลบการแจ้งเตือน|Dismiss notification/.test(x.getAttribute("aria-label")||""))?.disabled);
  assert.equal(await page.getByText(title,{exact:true}).count(),1);
  failDismiss=false;await dismiss.click();await page.getByText(title,{exact:true}).first().waitFor({state:"hidden"});
  assert.equal(visible,false);
  visible=true;await page.getByRole("button",{name:/รีเฟรชการแจ้งเตือน|Refresh notifications/}).click();await page.getByText(title,{exact:true}).first().waitFor();
  const clear=page.getByRole("button",{name:/ล้างการแจ้งเตือนทั้งหมด|Clear all notifications/});
  await clear.click();const dialog=page.getByRole("alertdialog");await dialog.getByRole("button",{name:/ยกเลิก|Cancel/}).click();assert.equal(visible,true);
  await clear.click();await dialog.getByRole("button",{name:/ล้างการแจ้งเตือนทั้งหมด|Clear all notifications/}).click();
  await page.getByText(title,{exact:true}).first().waitFor({state:"hidden"});assert.equal(visible,false);
  assert(await page.locator("html").evaluate(e=>e.scrollWidth<=e.clientWidth+1));
  visible=true;swapped=true;await page.reload();await page.getByRole("heading",{name:/มีบางอย่างผิดพลาด|Something went wrong|Error/i}).first().waitFor();
  assert.equal(await page.getByText(title,{exact:true}).count(),0);assert.equal(errors.length,0,JSON.stringify(errors));
  await ctx.close();
  console.log("PASS real-built primary notifications browser "+width+": owner header, serialized read/dismiss, failure retained, confirm clear, wrong owner hidden, responsive");
 }
}finally{await browser.close()}})().catch(e=>{console.error(e);process.exitCode=1});
