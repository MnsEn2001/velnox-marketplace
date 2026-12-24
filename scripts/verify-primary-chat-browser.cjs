/* Built production clients, isolated synthetic HTTPS fixture; no live user data. */
const assert=require("node:assert/strict"),fs=require("node:fs/promises"),path=require("node:path");
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||"playwright");
const id=n=>"31000000-0000-4000-8000-"+String(n).padStart(12,"0");
const buyer=id(1),other=id(2),shop=id(3),threadId=id(4),secondId=id(5),productId=id(6);
const thread={id:threadId,shopId:shop,shopName:"Fixture shop",counterpartyName:"Fixture shop",lastMessageAt:"2026-12-24T07:30:00Z"};
const second={...thread,id:secondId,counterpartyName:"Second shop",shopName:"Second shop"};
const original={id:id(9),threadId,clientId:null,senderRole:"seller",own:false,body:"Fixture seller reply",createdAt:"2026-12-24T07:29:00Z"};
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_EXECUTABLE||undefined,args:["--no-sandbox"]});
 try{
 const {product:mapProduct}=await import("../platform/edge/legacy-catalog.mjs");
 const catalogProduct=mapProduct({id:productId,title:"Fixture chat product",shop_id:shop,seller_id:shop,store_name:"Fixture shop",shop_slug:"fixture",category_slug:"general",description:"Fixture only",price_satang:10000,original_price:null,stock:5,rating:0,review_count:0,created_at:"2026-01-01",updated_at:"2026-01-01"},[],true);
 const catalogShop={id:shop,sellerId:shop,name:"Fixture shop",slug:"fixture",description:"Fixture shop profile",logo:null,cover:null,imageUrl:null,announcement:null,status:"active",currency:"THB",createdAt:Date.now(),productCount:1,orderCount:0,rating:null,reviewCount:0};
 const ctx=await browser.newContext({viewport:{width:390,height:844},serviceWorkers:"block"});
 let activeBuyer=buyer,activeSeller=shop,unavailable=true,sendAmbiguous=true,swapAfterRead=false,swapBeforeWrite=false,rejectedMismatch=0,requests=[],foreign=[],stored=new Map(),readCount=0;
 await ctx.route("**/*",async route=>{
  const req=route.request(),url=new URL(req.url()),seller=url.origin==="https://velseller.pages.dev";
  if([ "https://velshop.pages.dev","https://velnox-api.ma0979354966-js91934.workers.dev"].includes(url.origin)&&([ "/api/shops/"+shop,"/api/products/"+productId].includes(url.pathname))){
   const data=url.pathname.startsWith("/api/shops")?{shop:catalogShop,products:[catalogProduct]}:catalogProduct;return route.fulfill({status:200,headers:{"Access-Control-Allow-Origin":"https://velshop.pages.dev","Access-Control-Allow-Credentials":"true","Content-Type":"application/json"},body:JSON.stringify({success:true,data})});
  }
  if(url.origin==="https://velnox-api.ma0979354966-js91934.workers.dev"&&[ "/api/products/"+productId+"/reviews","/api/products/catalog","/api/categories"].includes(url.pathname))return route.fulfill({status:200,headers:{"Access-Control-Allow-Origin":"https://velshop.pages.dev","Access-Control-Allow-Credentials":"true","Content-Type":"application/json"},body:JSON.stringify({success:true,data:url.pathname.endsWith("/catalog")?{items:[catalogProduct],total:1}:[]})});
  if(!seller&&url.origin!=="https://velshop.pages.dev"){if(/chat|socket/i.test(url.pathname))foreign.push(url.pathname);return route.abort()}
  const json=(data,status=200)=>route.fulfill({status,json:status>=400?{success:false,error:{code:status===503?"MARKETPLACE_NOT_READY":"UNAUTHORIZED"}}:{success:true,data}});
  if(url.pathname==="/api/auth/provisional/me")return json({user:{accountType:"marketplace",accountId:activeBuyer,name:"Fixture buyer",email:"buyer@example.invalid",emailVerified:false,scope:"provisional-browse"}});
  if(url.pathname==="/api/auth/provisional/status")return json({enabled:true,turnstileRequired:true,accountType:"marketplace"});
  if(url.pathname==="/api/auth/provisional-seller/me")return json({accountType:"marketplace",shop:{id:activeSeller,name:"Fixture shop",verificationStatus:"verified",status:"active"},balance:null});
  const prefix=seller?"/api/auth/provisional-seller/chat/":"/api/auth/provisional/commerce/chat/";
  if(url.pathname.startsWith(prefix)){
   assert.equal(req.headers().authorization,undefined);
   if(req.method()==="POST"&&swapBeforeWrite){swapBeforeWrite=false;activeBuyer=other;}
   const expected=seller?activeSeller:activeBuyer;
   if(req.headers()["x-velnox-chat-owner"]!==expected){rejectedMismatch++;return json(null,403);}

   const suffix=url.pathname.slice(prefix.length);requests.push([seller,suffix,req.method(),req.postDataJSON()]);
   if(unavailable)return json(null,503);
   const item=seller?{...thread,counterpartyName:"Fixture buyer"}:thread;
   if(suffix==="threads")return json({items:[item,second],nextCursor:null});
   if(suffix==="threads/start"){assert.deepEqual(req.postDataJSON(),{shopId:shop});return json({thread:item},201)}
   if(suffix===`threads/${threadId}/messages`){
    if(req.method()==="POST"){
     const input=req.postDataJSON();assert.match(input.clientId,/^[a-f0-9-]{36}$/);let row=stored.get(input.clientId);
     if(!row){row={id:id(70+stored.size),threadId,clientId:input.clientId,senderRole:seller?"seller":"buyer",own:true,body:input.body,createdAt:"2026-12-24T07:31:00Z"};stored.set(input.clientId,row)}
     if(sendAmbiguous){sendAmbiguous=false;return json(null,503)}
     return json({message:row},201);
    }
    readCount++;
    const history=Array.from({length:49},(_,i)=>({id:id(100+i),threadId,clientId:null,senderRole:"seller",own:false,body:"History "+i,createdAt:new Date(Date.UTC(2026,11,24,7,28-i)).toISOString()}));
    const received=seller?{...original,body:"Fixture buyer message",senderRole:"buyer"}:original;
    const all=[...stored.values()].map(m=>({...m,own:m.senderRole===(seller?"seller":"buyer"),clientId:m.senderRole===(seller?"seller":"buyer")?m.clientId:null}));
    const older=url.searchParams.has("cursor");const items=older?[{...received,id:id(300),body:"Old history",createdAt:"2026-12-22T01:00:00Z"}]:[...all,received,...history.map(m=>seller?{...m,senderRole:"buyer"}:m)].slice(0,50);
    if(swapAfterRead){swapAfterRead=false;if(seller)activeSeller=id(99);else activeBuyer=other;}
    return json({thread:item,items,nextCursor:older?null:items[items.length-1].id});
   }
   if(suffix===`threads/${secondId}/messages`)return json({thread:second,items:[],nextCursor:null});
   return json(null,404);
  }
  if(url.pathname.startsWith("/api/")){if(/chat|conversation|messages|socket/i.test(url.pathname))foreign.push(url.pathname);return json(null,404)}
  const base=path.resolve(seller?"apps/velseller/dist":"apps/velshop/dist");
  let file=path.resolve(base,"."+decodeURIComponent(url.pathname));if(!file.startsWith(base+"/"))return route.abort();
  if(!(await fs.stat(file).catch(()=>null))?.isFile())file=path.join(base,"index.html");
  const type=({".html":"text/html",".js":"application/javascript",".css":"text/css",".svg":"image/svg+xml",".json":"application/json"})[path.extname(file)]||"application/octet-stream";
  return route.fulfill({body:await fs.readFile(file),contentType:type});
 });
 const page=await ctx.newPage();
 await page.goto("https://velshop.pages.dev/chat");
 const decline=page.getByRole("button",{name:/ปฏิเสธที่ไม่จำเป็น|Reject non-essential/i});await decline.waitFor({timeout:10000});await decline.click();
 const inbox=page.locator("main section").first();
 await inbox.getByRole("button",{name:/ลองอีกครั้ง|Retry|ลองใหม่/}).last().waitFor({timeout:20000});
 assert.equal(await inbox.getByText("Fixture shop").count(),0);
 unavailable=false;
 await inbox.getByRole("button",{name:/ลองอีกครั้ง|Retry|ลองใหม่/}).last().click();
 await inbox.getByText("Fixture shop",{exact:true}).waitFor();
 await inbox.getByText("Fixture shop",{exact:true}).click();
 await page.getByText("Fixture seller reply",{exact:true}).waitFor();
 const textarea=page.locator("textarea");
 const sendButton=page.locator("button").filter({has:page.locator("svg.lucide-send")});
 assert(await textarea.isEnabled());
 assert.equal(await page.locator('input[type="file"]').count(),0);
 for(const width of [320,390,768,1440]){await page.setViewportSize({width,height:844});assert(await page.locator("html").evaluate(el=>el.scrollWidth<=el.clientWidth+1),"overflow "+width)}
 await page.getByRole("button",{name:/โหลด.*ก่อน|ข้อความเก่า|Load older/}).last().click();
 await page.getByText("Old history",{exact:true}).waitFor();
 await textarea.fill("Fixture message");
 await sendButton.click();
 const retry=page.getByRole("alert").getByRole("button");
 await retry.waitFor();
 await retry.click();
 await page.getByText("Fixture message",{exact:true}).waitFor();
 assert.equal(stored.size,1);assert.equal(await page.getByText("Fixture message",{exact:true}).count(),1);
 const writes=requests.filter(r=>r[2]==="POST");assert.equal(writes.length,2);assert.equal(writes[0][3].clientId,writes[1][3].clientId);
 // Switching conversation must discard text from the prior thread.
 await page.getByText("Second shop",{exact:true}).click();
 await textarea.waitFor();await page.waitForFunction(()=>!document.body.innerText.includes("Fixture seller reply"));assert.equal(await textarea.inputValue(),"");
 // Change account after a response. The recheck must hide rather than show it.
 swapAfterRead=true;await page.getByText("Fixture shop",{exact:true}).click();
 await page.waitForFunction(()=>!document.body.innerText.includes("Fixture seller reply")&&document.body.innerText.match(/เข้าสู่ระบบ|sign-in/i));
 assert.equal(await page.getByText("Fixture seller reply",{exact:true}).count(),0);
 activeBuyer=buyer;
 await page.goto("https://velshop.pages.dev/shops/"+shop);
 await page.getByRole("button",{name:/แชทกับร้าน|พูดคุยกับร้าน|Chat with shop|Chat with store/i}).waitFor({timeout:15000});
 await page.getByRole("button",{name:/แชทกับร้าน|พูดคุยกับร้าน|Chat with shop|Chat with store/i}).click();
 await page.waitForURL("**/chat?conv="+threadId);
 await page.getByText("Fixture seller reply",{exact:true}).waitFor();
 await page.goto("https://velshop.pages.dev/products/"+productId);
 try{await page.getByRole("button",{name:/แชทกับร้าน|พูดคุยกับร้าน|Chat with shop|Chat with store/i}).waitFor({timeout:15000})}catch(e){console.error((await page.locator("body").innerText()).slice(0,1500));throw e;}
 await page.getByRole("button",{name:/แชทกับร้าน|พูดคุยกับร้าน|Chat with shop|Chat with store/i}).click();
 await page.waitForURL("**/chat?conv="+threadId);
 assert.equal(requests.filter(r=>r[1]==="threads/start").length,2);
 // The user clicked start with a valid account; change the cookie after /me.
 await page.goto("https://velshop.pages.dev/shops/"+shop);
 await page.getByRole("button",{name:/แชทกับร้าน|พูดคุยกับร้าน|Chat with shop|Chat with store/i}).waitFor({timeout:15000});
 swapBeforeWrite=true;
 await page.getByRole("button",{name:/แชทกับร้าน|พูดคุยกับร้าน|Chat with shop|Chat with store/i}).click();
 await page.waitForFunction(()=>!document.querySelector('button[aria-busy="true"]'));
 await page.waitForTimeout(1000);
 assert.equal(rejectedMismatch,1);assert.equal(requests.filter(r=>r[1]==="threads/start").length,2);
 activeBuyer=buyer;

 const sp=await ctx.newPage();await sp.goto("https://velseller.pages.dev/seller/chat");
 await sp.getByText("Fixture buyer",{exact:true}).waitFor();
 await sp.getByText("Fixture buyer",{exact:true}).click();
 await sp.getByText("Fixture buyer message",{exact:true}).waitFor();
 const message=sp.getByText("Fixture message",{exact:true});await message.waitFor();
 for(const width of [320,390,768,1440]){await sp.setViewportSize({width,height:844});assert(await sp.locator("html").evaluate(el=>el.scrollWidth<=el.clientWidth+1),"seller overflow "+width)}
 assert.deepEqual(foreign,[]);
 console.log("PASS actual built buyer/seller chat: unavailable retry, text-only, cursor history, ambiguous-send exact client ID, conversation/account isolation, storefront/product start, responsive 4 widths, no legacy chat request; reads="+readCount);
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
