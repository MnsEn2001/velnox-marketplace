/* Offline browser UI fixture; gateway/PG contract is validated separately. */
const assert=require("node:assert/strict"),path=require("node:path"),fs=require("node:fs/promises");
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||"playwright");
const base=path.resolve("apps/velshop/dist"),origin="https://velshop.pages.dev";
const u="30000000-0000-4000-8000-000000000001",ad="30000000-0000-4000-8000-000000000002",
 shop="30000000-0000-4000-8000-000000000003",product="30000000-0000-4000-8000-000000000004",item="30000000-0000-4000-8000-000000000005",
 offer="30000000-0000-4000-8000-000000000006";
async function main(){
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_EXECUTABLE||undefined,args:["--no-sandbox"]});
 const context=await browser.newContext({viewport:{width:390,height:844},serviceWorkers:"block"});
 let requests=[],unexpected=[],wrongOwner=false,noOffers=false,buyNow=false,reviewEnabled=false,testPaymentReady=false,testIssues=[],testStarts=[],testReceipts=[],failIssue=true;
 const batch="30000000-0000-4000-8000-000000000009",batchData={id:batch,amountSatang:23600,expiresAt:"2030-01-01T00:00:00Z",status:"reserved",testOnly:true,shippingEnvironment:"simulation",paymentEnvironment:"stripe_sandbox",currency:"THB",fulfillable:false};
 try{
  await context.route("**/*",async route=>{
   const req=route.request(),url=new URL(req.url());
   if(url.origin!==origin)return route.abort();
   const json=(data,status=200)=>route.fulfill({status,json:{success:status===200,data:url.pathname.includes("/commerce/shipping/")?{...data,owner:wrongOwner?"30000000-0000-4000-8000-000000000099":u}:data}});
   if(url.pathname==="/api/auth/provisional/me")return json({user:{accountType:"marketplace",accountId:u,name:"Fixture",email:"fixture@example.invalid",emailVerified:false,scope:"provisional-browse"}});
   if(url.pathname==="/api/auth/provisional/commerce/cart"||url.pathname==="/api/auth/provisional/commerce/addresses")assert.equal(req.headers()["x-velnox-commerce-owner"],u);
   if(url.pathname==="/api/auth/provisional/commerce/cart")return json({items:[{id:item,productId:product,productName:"Fixture product",quantity:2,priceSnapshot:100.35,availableStock:10,shopId:shop,shopName:"Fixture shop"}]});
   if(url.pathname==="/api/auth/provisional/commerce/addresses")return json({items:[{id:ad,label:"Home",recipientName:"Fixture",phone:"000000000",line1:"Fixture street",postalCode:"10100",province:"Bangkok",country:"TH",isDefault:true}]});
   if(url.pathname==="/api/auth/provisional/commerce/shipping/quote"||url.pathname==="/api/auth/provisional/commerce/shipping/review"||url.pathname==="/api/auth/provisional/commerce/shipping/test-review"){
    assert.equal(req.headers()["x-velnox-commerce-owner"],u);
    const review=url.pathname.endsWith("/review");
    if(review&&!reviewEnabled)return route.fulfill({status:503,json:{success:false,error:{code:"UNAVAILABLE"}}});
    const input=req.postDataJSON();requests.push(input);
    assert.equal(input.addressId,ad);if(buyNow){assert.deepEqual(input.buyNow,{productId:product,variantId:null,quantity:2});assert.equal(input.cartItemIds,undefined);}else assert.deepEqual(input.cartItemIds,[item]);
    if(url.pathname.endsWith("/test-review")){
     const testOffer="40000000-0000-4000-8000-000000000001",selected=input.selections?.some(s=>s.shopId===shop&&s.offerId===testOffer);
     return json({method:"buyer_selected_carrier",previewOnly:true,checkoutReady:false,quoteId:null,testOnly:true,shippingEnvironment:"simulation",currency:"THB",subtotal:"201.70",shippingTotal:selected?"35.00":null,discount:selected?"0.70":null,total:selected?"236.00":null,shops:[{shopId:shop,shopName:"Fixture shop",deliveryAvailable:true,selectedOfferId:selected?testOffer:null,options:[{offerId:testOffer,carrierName:"ขนส่งจำลอง (ทดสอบ)",serviceName:"มาตรฐาน (ทดสอบ)",fee:"35.00",minDays:3,maxDays:5,testOnly:true}]}]});
    }
    if(noOffers){
     if(review)return json({method:"buyer_selected_carrier",previewOnly:true,checkoutReady:false,quoteId:null,testOnly:false,currency:"THB",subtotal:"201.70",shippingTotal:null,discount:null,total:null,shops:[{shopId:shop,shopName:"Fixture shop",deliveryAvailable:false,selectedOfferId:null,options:[]}]});
     return route.fulfill({status:422,json:{success:false,error:{code:"NO_DELIVERY_OFFERS"}}});
    }
    const selected=input.selections?.some(s=>s.shopId===shop&&s.offerId===offer);
    return json({method:"buyer_selected_carrier",previewOnly:true,checkoutReady:false,quoteId:null,testOnly:false,currency:"THB",
     subtotal:"200.70",shippingTotal:selected?"30.00":null,discount:selected?"0.70":null,total:selected?"230.00":null,
     shops:[{shopId:shop,shopName:"Fixture shop",selectedOfferId:selected?offer:null,options:[{offerId:offer,carrierName:"Fixture Carrier",serviceName:"Standard",fee:"30.00",minDays:1,maxDays:3,testOnly:false}]}]});
   }
   if(url.pathname.startsWith("/api/auth/provisional/commerce/test-purchase/")){
    const op=url.pathname.split("/").pop();assert.equal(req.headers()["x-velnox-test-purchase-owner"],u);
    if(op==="status")return json({...batchData,enabled:testPaymentReady});
    assert.equal(testPaymentReady,true);
    const input=req.postDataJSON();
    if(op==="issue"){
     testIssues.push(input);assert.equal(input.confirmSimulation,true);assert.equal(input.confirmedAmountSatang,23600);
     assert.equal(input.addressId,ad);assert.deepEqual(input.buyNow,{productId:product,variantId:null,quantity:2});
     assert.deepEqual(input.selections,[{shopId:shop,offerId:"40000000-0000-4000-8000-000000000001"}]);
     if(failIssue){failIssue=false;return route.abort();}
     if(testIssues.length===3)return json({...batchData,status:"paid"});
     if(testIssues.length===4){assert.equal(input.requestId,batch);return json({...batchData,status:"paid",id:"30000000-0000-4000-8000-000000000012"});}
     return json(batchData);
    }
    if(op==="start"){testStarts.push(input);assert.deepEqual(input,{batchId:batch,confirmSimulation:true});return json({...batchData,status:"processing",checkoutUrl:null});}
    if(op==="receipt"){testReceipts.push(input);assert.deepEqual(input,{batchId:batch});return json({...batchData,status:"paid"});}
    throw Error("Unexpected test operation");
   }
   if(url.pathname.startsWith("/api/")){
    if(req.method()!=="GET"&&/\b(order|orders|checkout|payment|payments|stripe|cart)\b/.test(url.pathname))unexpected.push(url.pathname);
    return json(null,404);
   }
   let file=path.resolve(base,"."+decodeURIComponent(url.pathname));
   if(!file.startsWith(base+"/"))return route.abort();
   if(!(await fs.stat(file).catch(()=>null))?.isFile())file=path.join(base,"index.html");
   const ext=path.extname(file),type=({".html":"text/html",".js":"application/javascript",".css":"text/css",".svg":"image/svg+xml",".json":"application/json"})[ext]||"application/octet-stream";
   return route.fulfill({body:await fs.readFile(file),contentType:type});
  });
  const page=await context.newPage();await page.goto(origin+"/checkout");
  await page.getByText("Fixture Carrier",{exact:false}).first().waitFor({timeout:15000});
  await page.getByRole("radio").last().check();
  await page.getByText("฿230",{exact:true}).waitFor({timeout:10000});
  assert.equal(await page.getByRole("button",{name:"ระบบชำระเงินยังไม่พร้อม",exact:true}).isDisabled(),true);
  for(const width of [320,390,768,1440]){
   await page.setViewportSize({width,height:844});
   assert(await page.locator("html").evaluate(el=>el.scrollWidth<=el.clientWidth+1),"overflow at "+width);
  }
  assert(requests.length>=2);
  wrongOwner=true;await page.reload();await page.getByText("ยังไม่สามารถตรวจสอบค่าจัดส่งได้ กรุณาลองอีกครั้ง",{exact:true}).waitFor();
  assert.equal(await page.getByText("฿230",{exact:true}).count(),0);assert.equal(await page.getByRole("button",{name:"ระบบชำระเงินยังไม่พร้อม",exact:true}).isDisabled(),true);wrongOwner=false;
  noOffers=true;buyNow=true;
  await page.evaluate(({product})=>history.replaceState({usr:{buyNow:true,buyNowProductId:product,buyNowVariantId:null,buyNowQty:2,buyNowItem:{id:"buy-now-fixture",productId:product,variantId:null,name:"Original buy now item",unit:"piece",price:100.35,qty:2,stock:10,shopName:"Fixture shop"}},key:"buy-now-fixture",idx:0},"","/checkout"),{product});
  await page.reload();
  await page.getByText("ยังไม่มีค่าจัดส่งจริงที่รองรับที่อยู่นี้",{exact:true}).waitFor({timeout:15000});
  await page.getByText("Original buy now item",{exact:true}).waitFor();
  assert.equal(await page.getByText("฿200.70",{exact:true}).count(),1);
  assert.equal(await page.getByRole("button",{name:"ระบบชำระเงินยังไม่พร้อม",exact:true}).isDisabled(),true);
  assert.equal(await page.getByText("฿230",{exact:true}).count(),0);
  for(const width of [320,390,768,1440]){await page.setViewportSize({width,height:844});assert(await page.locator("html").evaluate(el=>el.scrollWidth<=el.clientWidth+1),"buy now overflow at "+width)}

  reviewEnabled=true;await page.reload();
  await page.getByText("฿201.70",{exact:true}).waitFor({timeout:15000});
  await page.getByText("ยังไม่มีค่าจัดส่งจริงที่รองรับที่อยู่นี้",{exact:true}).waitFor();
  assert.equal(await page.getByText("฿200.70",{exact:true}).count(),0);
  assert.equal(await page.getByRole("button",{name:"ระบบชำระเงินยังไม่พร้อม",exact:true}).isDisabled(),true);
  const toggle=page.getByRole("checkbox",{name:"ใช้ค่าขนส่งจำลองเพื่อทดสอบเท่านั้น (ไม่ส่งสินค้าจริง)"});
  await toggle.check();
  await page.getByText("ขนส่งจำลอง (ทดสอบ)",{exact:false}).first().waitFor();
  await page.getByRole("radio").last().check();
  await page.getByText("฿236",{exact:true}).waitFor();
  assert.equal(await page.getByRole("button",{name:"ระบบชำระเงินยังไม่พร้อม",exact:true}).isDisabled(),true);
  for(const width of [320,390,768,1440]){await page.setViewportSize({width,height:844});assert(await page.locator("html").evaluate(el=>el.scrollWidth<=el.clientWidth+1),"test mode overflow "+width)}
  await toggle.uncheck();await page.getByText("ยังไม่มีค่าจัดส่งจริงที่รองรับที่อยู่นี้",{exact:true}).waitFor();
  assert.equal(await page.getByText("฿236",{exact:true}).count(),0);
  testPaymentReady=true;await page.reload();
  await page.getByText("ยังไม่มีค่าจัดส่งจริงที่รองรับที่อยู่นี้",{exact:true}).waitFor();
  await toggle.check();await page.getByText("ขนส่งจำลอง (ทดสอบ)",{exact:false}).first().waitFor();
  await page.getByRole("radio").last().check();await page.getByText("฿236",{exact:true}).waitFor();
  const testPay=page.getByRole("button",{name:"ชำระเงินทดสอบ (ไม่จัดส่งจริง)",exact:true});
  await testPay.waitFor();assert(await testPay.isDisabled());
  for(const width of [320,390,768,1440]){await page.setViewportSize({width,height:844});assert(await page.locator("html").evaluate(el=>el.scrollWidth<=el.clientWidth+1),"test payment overflow "+width)}
  await page.getByRole("checkbox",{name:"ฉันยืนยันยอดชำระเงินทดสอบและเข้าใจว่าจะไม่จัดส่งสินค้าจริง"}).check();
  await testPay.click();await page.getByText("ยังเปิดการชำระเงินทดสอบไม่ได้",{exact:false}).waitFor();
  assert.equal(testIssues.length,1);assert.equal(testStarts.length,0);
  // Reload after ambiguous issue. Selection/consent must be explicit again, but request ID stable.
  await page.reload();await toggle.check();await page.getByText("ขนส่งจำลอง (ทดสอบ)",{exact:false}).first().waitFor();
  await page.getByRole("radio").last().check();await page.getByText("฿236",{exact:true}).waitFor();
  await testPay.waitFor();assert(await testPay.isDisabled());
  await page.getByRole("checkbox",{name:"ฉันยืนยันยอดชำระเงินทดสอบและเข้าใจว่าจะไม่จัดส่งสินค้าจริง"}).check();
  await testPay.click();await page.waitForURL("**/checkout/return?testBatchId="+batch);
  await page.getByText("ชำระเงินทดสอบสำเร็จ",{exact:true}).waitFor();await page.getByText("ยอดทดสอบ ฿236",{exact:true}).waitFor();
  assert.equal(testIssues.length,2);assert.equal(testIssues[0].requestId,testIssues[1].requestId);assert.equal(testStarts.length,1);assert.equal(testReceipts.length,1);
  assert.equal(await page.getByRole("link",{name:"ไปที่คำสั่งซื้อ"}).count(),0);
  await page.goto(origin+"/checkout/return?testBatchId="+batch+"&batchId="+batch);
  await page.getByText("ไม่สามารถตรวจสอบรายการทดสอบนี้ได้",{exact:true}).waitFor();
  assert.equal(testReceipts.length,1);
  await page.goto(origin+"/checkout");
  await page.evaluate(({product})=>history.replaceState({usr:{buyNow:true,buyNowProductId:product,buyNowVariantId:null,buyNowQty:2,buyNowItem:{id:"buy-now-fixture",productId:product,variantId:null,name:"Original buy now item",unit:"piece",price:100.35,qty:2,stock:10,shopName:"Fixture shop"}},key:"buy-now-fixture",idx:0},"","/checkout"),{product});
  await page.reload();await toggle.check();await page.getByText("ขนส่งจำลอง (ทดสอบ)",{exact:false}).first().waitFor();
  await page.getByRole("radio").last().check();await page.getByText("฿236",{exact:true}).waitFor();
  await page.getByRole("checkbox",{name:"ฉันยืนยันยอดชำระเงินทดสอบและเข้าใจว่าจะไม่จัดส่งสินค้าจริง"}).check();
  await testPay.click();const repeat=page.getByRole("button",{name:"เริ่มรายการทดสอบใหม่"});await repeat.waitFor();
  assert.equal(testIssues[2].requestId,testIssues[1].requestId);
  await repeat.click();await testPay.waitFor();assert(await testPay.isDisabled());assert.equal(testReceipts.length,2);
  await page.getByRole("checkbox",{name:"ฉันยืนยันยอดชำระเงินทดสอบและเข้าใจว่าจะไม่จัดส่งสินค้าจริง"}).check();
  await testPay.click();await repeat.waitFor();assert.equal(testIssues[3].requestId,batch);assert.equal(testStarts.length,1);
  assert.deepEqual(unexpected,[]);
  console.log("PASS built VelShop checkout UI in Chromium, synthetic canonical API fixture: selected carrier, exact server total, payment disabled, four widths, original buy-now display retained when no genuine rate, actual server priced review when no genuine rates, no false payable total, explicit test payment consent, same request ID after ambiguous issue and reload, isolated receipt, mixed return rejection, no other commerce mutations");
 }finally{await browser.close();}
}
main().catch(error=>{console.error(error.message);process.exitCode=1});
