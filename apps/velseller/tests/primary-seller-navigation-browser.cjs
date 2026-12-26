/* Locally compiled canonical Seller screens; all requests are intercepted fixtures. */
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || "playwright-core");
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const path = require("node:path");
const origin = "https://velseller.pages.dev";
const id = n => "40000000-0000-4000-8000-" + String(n).padStart(12,"0");
const shop=id(1), event=id(2), prefix="/api/auth/provisional-seller";
const routes=["/seller/shop","/seller/orders","/seller/chat","/seller/income","/seller/profile"];
const base=path.resolve(process.env.VELNOX_SELLER_DIST||"apps/velseller/dist");
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_EXECUTABLE||undefined,args:["--no-sandbox"]});
 try{
 for(const width of [320,390,768,1440]){
  const ctx=await browser.newContext({viewport:{width,height:844},serviceWorkers:"block"});
  await ctx.route("**/*",async route=>{
   const r=route.request(),u=new URL(r.url()),p=u.pathname;
   const json=(data,status=200)=>route.fulfill({status,json:status===200?{success:true,data}:{success:false,error:{code:"NOT_FOUND"}}});
   if(u.origin!==origin)return route.abort();
   if(p===prefix+"/me")return json({accountType:"marketplace",shop:{id:shop,name:"Fixture shop",status:"active",verificationStatus:"verified"},balance:null});
   if(p===prefix+"/categories")return json([{id:id(5),name:"Clothes",nameTh:"เสื้อผ้า",slug:"clothes"}]);
   if(p===prefix+"/products")return json([{id:id(6),shopId:shop,name:"Fixture product",description:"Fixture",categoryId:id(5),categorySlug:"clothes",status:"draft",currency:"THB",price:100,originalPrice:null,inventory:{quantity:5,reservedQuantity:0,available:5}}]);
   if(p===prefix+"/notifications")return json({owner:shop,testOnly:false,unreadCount:1,items:[{id:event,type:"chat",title:"Fixture notification",message:"x".repeat(80),createdAt:Date.now(),isRead:false,link:"messages"}]});
   if(p===prefix+"/orders")return json({owner:shop,items:[],nextCursor:null});
   if(p===prefix+"/order-credits")return json({owner:shop,currency:"THB",testOnly:true,withdrawable:false,totalSatang:"0",items:[],nextCursor:null});
   if(p===prefix+"/chat/threads")return json({items:[],nextCursor:null});
   if(p===prefix+"/shops/"+shop+"/profile")return json({id:shop,name:"Fixture shop",description:"Fixture only",slug:"fixture-shop",status:"active",verificationStatus:"verified",revision:"a".repeat(64)});
   if(p.startsWith("/api/"))return json(null,404);
   let f=path.resolve(base,"."+decodeURIComponent(p));
   if(f!==base&&!f.startsWith(base+"/"))return route.abort();
   if(!(await fs.stat(f).catch(()=>null))?.isFile())f=path.join(base,"index.html");
   return route.fulfill({path:f});
  });
  const page=await ctx.newPage();const errors=[];page.on("pageerror",e=>errors.push(e.message));
  await page.goto(origin+routes[0]);
  const nav=page.getByRole("navigation",{name:/เมนูร้านค้า|Seller navigation/});
  for(const target of routes){
   await nav.waitFor();
   assert.equal(await nav.getByRole("link").count(),5);
   await nav.locator('a[href="'+target+'"]').click();
   await page.waitForURL(origin+target);
   await nav.locator('a[href="'+target+'"][aria-current="page"]').waitFor();
   assert.equal(await nav.locator('[aria-current="page"]').count(),1);
   assert(await page.locator("html").evaluate(el=>el.scrollWidth<=el.clientWidth+1),"horizontal page overflow "+target+" "+width);
  }
  const bell=page.getByRole("button",{name:/การแจ้งเตือนร้านค้า|Shop notifications/});
  await bell.waitFor();await bell.click();
  const dialog=page.getByRole("dialog",{name:/การแจ้งเตือนร้านค้า|Shop notifications/});
  await dialog.getByText("Fixture notification").waitFor();
  const rect=await dialog.boundingBox();assert(rect&&rect.x>=0&&rect.x+rect.width<=width+1,"Notification panel outside viewport "+width);
  const bellRect=await bell.boundingBox();assert(bellRect&&bellRect.width>=44&&bellRect.height>=44,"Notification hit target "+width);
  assert.equal(errors.length,0,JSON.stringify(errors));
  if(process.env.VELNOX_SCREENSHOT_DIR)await page.screenshot({path:path.join(process.env.VELNOX_SCREENSHOT_DIR,"seller-notification-"+width+".png")});
  await ctx.close();console.log("PASS consistent canonical seller navigation and contained notifications "+width+"px");
 }
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
