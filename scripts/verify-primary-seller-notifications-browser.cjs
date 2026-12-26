// Real-built original seller headers, synthetic route fixtures only.
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||"playwright-core");
const assert=require("node:assert/strict"),fs=require("node:fs/promises"),path=require("node:path");
const id=n=>"40000000-0000-4000-8000-"+String(n).padStart(12,"0"),shop=id(1),other=id(2),event=id(3),origin="https://velseller.pages.dev",prefix="/api/auth/provisional-seller";
const support=process.env.VELNOX_SUPPORT_NOTIFICATION_FIXTURE==="1",title=support?"คำขอหลังการขายใหม่":"Fixture shop activity";
(async()=>{const browser=await chromium.launch({executablePath:process.env.CHROMIUM_EXECUTABLE||undefined,args:["--no-sandbox"]});
try{for(const width of [320,390,768,1440]){
 const ctx=await browser.newContext({viewport:{width,height:844},serviceWorkers:"block"});let active=shop,read=false,swap=false,mutations=0,wrongEcho=false,dismissed=false;
 await ctx.route("**/*",async route=>{
  const req=route.request(),url=new URL(req.url()),p=url.pathname;
  const json=(data,status=200)=>route.fulfill({status,json:status>=400?{success:false,error:{code:"FORBIDDEN",message:"Denied"}}:{success:true,data}});
  if(url.origin!==origin)return route.abort();
  if(p===prefix+"/me"){if(swap){swap=false;active=other}return json({accountType:"marketplace",shop:{id:active,name:"Fixture shop",status:"active",verificationStatus:"verified"},balance:null});}
  if(p===prefix+"/products"||p===prefix+"/categories")return json([]);
  if(p===prefix+"/notifications"||p.startsWith(prefix+"/notifications/")){
   assert.equal(req.headers()["x-velnox-seller-notification-shop"],active);
   if(req.method()==="POST"){mutations++;read=true;if(p.endsWith("/dismiss-all"))dismissed=true;return json({owner:active,testOnly:false,updated:true});}
   return json({owner:wrongEcho?other:active,testOnly:false,unreadCount:read?0:1,items:dismissed?[]:[{id:event,type:support?"order":"chat",title,message:support?"ผู้ซื้อส่งคำขอหลังการขาย โปรดตรวจสอบรายละเอียดคำสั่งซื้อ":"Fixture",createdAt:Date.now(),isRead:read,link:support?"order:"+id(4):"messages"}]});
  }
  if(p.startsWith("/api/"))return json(null,404);
  const base=path.resolve(process.env.VELNOX_SELLER_DIST||"apps/velseller/dist");let f=path.resolve(base,"."+decodeURIComponent(p));if(f!==base&&!f.startsWith(base+"/"))return route.abort();
  try{if((await fs.stat(f)).isFile())return route.fulfill({path:f})}catch{}
  return route.fulfill({path:path.join(base,"index.html")});
 });
 const page=await ctx.newPage(),errors=[];page.on("pageerror",e=>errors.push(e.message));await page.goto(origin+"/seller/shop");
 const bell=page.getByRole("button",{name:/การแจ้งเตือนร้านค้า|Shop notifications/});await bell.waitFor();await bell.click();
 await page.getByText(title).waitFor();
 const mark=page.getByRole("button",{name:/อ่านทั้งหมด|Mark all read/});
 await mark.click();await page.waitForFunction(()=>{const buttons=Array.from(document.querySelectorAll("[aria-label]"));return buttons.some(x=>/อ่านทั้งหมด|Mark all read/.test(x.getAttribute("aria-label"))&&x.disabled)&&buttons.some(x=>/ซ่อนการแจ้งเตือน|Dismiss notification/.test(x.getAttribute("aria-label"))&&!x.disabled);});assert.equal(mutations,1);
 // Stale rendered shop cannot send mutation under replacement shop.
 swap=true;const dismiss=page.getByRole("button",{name:/ซ่อนการแจ้งเตือน|Dismiss notification/});await dismiss.click();await page.getByRole("alert").waitFor();
 assert.equal(mutations,1);assert.equal(await page.getByText(title).count(),0);
 active=shop;wrongEcho=true;await page.reload();await bell.waitFor();await bell.click();await page.getByRole("alert").waitFor();
 assert.equal(await page.getByText(title).count(),0);
 wrongEcho=false;await page.reload();await bell.waitFor();await bell.click();await page.getByText(title).waitFor();
 const all=page.getByRole("button",{name:/^ซ่อนทั้งหมด$|^Dismiss all$/});await all.click();
 await page.getByRole("button",{name:/ยกเลิก|Cancel/}).click();assert.equal(mutations,1);
 await all.click();await page.getByRole("button",{name:/ยืนยันซ่อนทั้งหมด|Confirm dismiss all/}).click();
 await page.getByText(/ยังไม่มีการแจ้งเตือน|No notifications/).waitFor();assert.equal(mutations,2);
 await page.keyboard.press("Escape");await page.getByRole("dialog",{name:/การแจ้งเตือนร้านค้า|Shop notifications/}).waitFor({state:"hidden"});assert(await bell.evaluate(el=>document.activeElement===el));
 assert(await page.locator("html").evaluate(el=>el.scrollWidth<=el.clientWidth+1));assert.equal(errors.length,0,JSON.stringify(errors));await ctx.close();
 console.log("PASS compiled seller notification bell "+width+": exact shop, read, stale owner denied, invalid echo hidden");
}}finally{await browser.close();}})().catch(e=>{console.error(e);process.exitCode=1});
