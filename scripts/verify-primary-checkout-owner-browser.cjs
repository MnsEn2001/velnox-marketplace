// Built VelShop fixture; never contacts Stripe or a live account.
const assert=require("node:assert/strict"),fs=require("node:fs/promises"),path=require("node:path");
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||"playwright");
const origin="https://velshop.pages.dev",base=path.resolve("apps/velshop/dist");
const id=n=>"30000000-0000-4000-8000-"+String(n).padStart(12,"0");
const buyer=id(1),other=id(2),address=id(3),shop=id(4),product=id(5),item=id(6),offer=id(7),quote=id(8),batch=id(9);
const carrier={offerId:offer,carrierName:"Fixture Carrier",serviceName:"Standard",fee:"30.00",minDays:1,maxDays:3,testOnly:false};
function preview(selected){return {method:"buyer_selected_carrier",previewOnly:true,checkoutReady:false,quoteId:null,testOnly:false,currency:"THB",subtotal:"100.00",shippingTotal:selected?"30.00":null,discount:selected?"0.00":null,total:selected?"130.00":null,shops:[{shopId:shop,shopName:"Fixture shop",selectedOfferId:selected?offer:null,options:[carrier]}]};}
const payment={id:batch,amountSatang:13000,currency:"THB",paymentEnvironment:"stripe_sandbox",testOnly:true,status:"open",checkoutUrl:"https://checkout.stripe.com/c/pay/cs_test_fixture"};
(async()=>{const browser=await chromium.launch({executablePath:process.env.CHROMIUM_EXECUTABLE||undefined,args:["--no-sandbox"]});
try{
 const ctx=await browser.newContext({viewport:{width:390,height:844},serviceWorkers:"block"});
 let active=buyer,wrongQuote=true,wrongReceipt=true,startCalls=0,redirects=0,meCalls=0;
 await ctx.route("**/*",async route=>{
  const req=route.request(),u=new URL(req.url());if(u.origin!==origin){if(u.hostname==="checkout.stripe.com")redirects++;return route.abort();}
  const json=(data,status=200)=>route.fulfill({status,json:status===200?{success:true,data}:{success:false,error:{code:"FORBIDDEN"}}});
  if(u.pathname==="/api/auth/provisional/me"){meCalls++;return json({user:{accountType:"marketplace",accountId:active,name:"Fixture buyer",email:"fixture@example.invalid",emailVerified:false,scope:"provisional-browse"}});}
  if(u.pathname==="/api/auth/provisional/status")return json({enabled:true,turnstileRequired:true,accountType:"marketplace"});
  if(u.pathname==="/api/auth/provisional/commerce/cart")return json({items:[{id:item,productId:product,productName:"Fixture product",quantity:1,priceSnapshot:100,availableStock:10,shopId:shop,shopName:"Fixture shop"}]});
  if(u.pathname==="/api/auth/provisional/commerce/addresses")return json({items:[{id:address,label:"Home",recipientName:"Fixture",phone:"000000000",line1:"Fixture street",postalCode:"10100",province:"Bangkok",country:"TH",isDefault:true}]});
  if(u.pathname.includes("/commerce/shipping/"))return json({...preview(req.postDataJSON()?.selections?.length>0),owner:buyer});
  if(u.pathname.startsWith("/api/auth/provisional/commerce/checkout/")){
   const op=u.pathname.split("/").pop(),expected=req.headers()["x-velnox-checkout-owner"];
   assert.equal(expected,active);
   if(op==="status")return json({owner:active,enabled:true,testOnly:true,paymentEnvironment:"stripe_sandbox",currency:"THB",realRatesAvailable:true});
   if(op==="quote")return json({...preview(true),owner:wrongQuote?other:active,previewOnly:false,checkoutReady:true,quoteId:quote,expiresAt:new Date(Date.now()+200000).toISOString(),paymentTestOnly:true,paymentEnvironment:"stripe_sandbox"});
   if(op==="start"){startCalls++;assert.deepEqual(req.postDataJSON(),{quoteId:quote,acceptPaymentTestOnly:true});active=other;return json({...payment,owner:buyer});}
   if(op==="order")return json({...payment,checkoutUrl:null,owner:wrongReceipt?buyer:active});
  }
  if(u.pathname.startsWith("/api/"))return json(null,404);
  let file=path.resolve(base,"."+decodeURIComponent(u.pathname));if(file!==base&&!file.startsWith(base+"/"))return route.abort();if(!(await fs.stat(file).catch(()=>null))?.isFile())file=path.join(base,"index.html");
  const type={".html":"text/html",".js":"application/javascript",".css":"text/css",".svg":"image/svg+xml",".json":"application/json",".webmanifest":"application/manifest+json"}[path.extname(file)]||"application/octet-stream";
  return route.fulfill({body:await fs.readFile(file),contentType:type});
 });
 const page=await ctx.newPage();await page.goto(origin+"/checkout");const consent=page.getByRole("button",{name:/ปฏิเสธที่ไม่จำเป็น|ปฏิเสธคุกกี้ที่ไม่จำเป็น|ปฏิเสธทั้งหมด|ไม่อนุญาตคุกกี้ที่ไม่จำเป็น|Reject non-essential/i});await consent.click({timeout:10000});await page.getByText("Fixture Carrier",{exact:false}).first().waitFor();
 await page.getByRole("radio").last().check();await page.getByText("฿130",{exact:true}).waitFor();
 await page.getByRole("checkbox",{name:"ฉันเข้าใจว่าเป็นการชำระเงินทดสอบ",exact:true}).check();
 const quoteBtn=page.getByRole("button",{name:"ตรวจสอบยอดก่อนสั่งซื้อ",exact:true});await quoteBtn.click();
 await page.getByText("ไม่สามารถยืนยันราคาได้ กรุณาตรวจสอบค่าจัดส่งแล้วลองใหม่",{exact:true}).waitFor();assert.equal(await page.getByRole("button",{name:"ยืนยันและชำระเงินทดสอบ",exact:true}).count(),0);
 wrongQuote=false;await quoteBtn.click();const startBtn=page.getByRole("button",{name:"ยืนยันและชำระเงินทดสอบ",exact:true});await startBtn.waitFor();
 const meBefore=meCalls;await startBtn.click();await page.getByText("บัญชีมีการเปลี่ยนแปลง กรุณาเข้าสู่ระบบเดิมก่อนดำเนินรายการต่อ",{exact:true}).waitFor();
 assert.equal(startCalls,1);assert(meCalls>meBefore);assert.equal(redirects,0);assert.match(page.url(),/\/checkout$/);
 assert.equal(await page.evaluate(k=>sessionStorage.getItem(k),"velnox.primary.checkout.pendingQuote."+buyer),quote);
 for(const w of [320,390,768,1440]){await page.setViewportSize({width:w,height:844});assert(await page.locator("html").evaluate(el=>el.scrollWidth<=el.clientWidth+1));}
 await page.goto(origin+"/checkout/return?batchId="+batch);await page.getByText("ไม่สามารถตรวจสอบคำสั่งซื้อนี้ได้",{exact:true}).waitFor();assert.equal(await page.getByText("ยอดรวม ฿130",{exact:true}).count(),0);
 wrongReceipt=false;await page.getByRole("button",{name:"ตรวจสอบสถานะอีกครั้ง"}).click();await page.getByText("ยอดรวม ฿130",{exact:true}).waitFor();
 console.log("PASS built checkout source: wrong-owner quote and receipt rejected, cookie swap after start prevents hosted redirect and preserves exact retry reference, four viewports, no Stripe access");
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1});
