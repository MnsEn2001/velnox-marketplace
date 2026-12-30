/* Compiled buyer list, detail and status-only routes. All data synthetic and
 * intercepted, including intentionally divergent order/payment fields. */
const assert=require("node:assert/strict"),fs=require("node:fs/promises"),path=require("node:path");
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||"playwright");
const id=n=>"42000000-0000-4000-8000-"+String(n).padStart(12,"0"),buyer=id(1),shop=id(3),origin="https://velshop.pages.dev",prefix="/api/auth/provisional/commerce";
const make=(n,status,paymentStatus)=>({id:id(n),shopId:shop,shopName:"Fixture shop",orderNumber:"Fixture order "+n,status,paymentStatus,paymentEnvironment:"stripe_sandbox",currency:"THB",createdAt:"2026-12-29T12:00:00Z",carrierName:"Fixture carrier",serviceName:"Standard",totalSatang:13000,shippingSatang:3000,discountSatang:0,items:[{id:id(n+100),productId:id(n+200),productName:"Fixture item "+n,variantName:null,quantity:1,unitPriceSatang:10000,subtotalSatang:10000,imageUrl:null}]});
const orders=[make(10,"paid","paid"),make(11,"processing","unpaid"),make(12,"shipped","paid"),make(13,"cancelled","refunded"),make(14,"delivered","failed")];
const expected={
 th:[["คำสั่งซื้อ: ชำระแล้ว","การชำระเงินทดสอบ: สำเร็จ"],["คำสั่งซื้อ: กำลังดำเนินการ","การชำระเงินทดสอบ: ยังไม่ชำระ"],["คำสั่งซื้อ: จัดส่งแล้ว (บันทึก)","การชำระเงินทดสอบ: สำเร็จ"],["คำสั่งซื้อ: ยกเลิกแล้ว","การชำระเงินทดสอบ: บันทึกคืนเงินแล้ว"],["คำสั่งซื้อ: ได้รับแล้ว (บันทึก)","การชำระเงินทดสอบ: ไม่สำเร็จ"]],
 en:[["Order: Paid","Test payment: Paid"],["Order: Processing","Test payment: Unpaid"],["Order: Shipped (recorded)","Test payment: Paid"],["Order: Cancelled","Test payment: Refund recorded"],["Order: Delivered (recorded)","Test payment: Failed"]],
 my:[["အော်ဒါ: ပေးချေပြီး","စမ်းသပ်ငွေပေးချေမှု: အောင်မြင်ပြီး"],["အော်ဒါ: ဆောင်ရွက်နေ","စမ်းသပ်ငွေပေးချေမှု: မပေးချေရသေး"],["အော်ဒါ: ပို့ပြီး (မှတ်တမ်း)","စမ်းသပ်ငွေပေးချေမှု: အောင်မြင်ပြီး"],["အော်ဒါ: ပယ်ဖျက်ပြီး","စမ်းသပ်ငွေပေးချေမှု: ငွေပြန်အမ်းမှု မှတ်တမ်းတင်ပြီး"],["အော်ဒါ: လက်ခံရရှိပြီး (မှတ်တမ်း)","စမ်းသပ်ငွေပေးချေမှု: မအောင်မြင်"]]
};
(async()=>{const browser=await chromium.launch({executablePath:process.env.CHROMIUM_EXECUTABLE||undefined,args:["--no-sandbox"]});try{
 for(const [width,lang] of [[320,"th"],[390,"th"],[768,"th"],[1440,"th"],[320,"en"],[320,"my"]]){
 const ctx=await browser.newContext({viewport:{width,height:844},serviceWorkers:"block"});
 await ctx.addInitScript(lang=>localStorage.setItem("velnox.shop.language",lang),lang);
 let writes=0,reads=0;
 await ctx.route("**/*",async route=>{
  const r=route.request(),u=new URL(r.url()),p=u.pathname;
  if(u.origin!==origin)return route.abort();
  const json=(data,status=200)=>route.fulfill({status,json:status>=400?{success:false,error:{code:"UNAVAILABLE",message:"Fixture"}}:{success:true,data}});
  if(r.method()!=="GET"){writes++;return json(null,403)}
  if(p==="/api/auth/provisional/me")return json({user:{accountType:"marketplace",accountId:buyer,name:"Fixture buyer",email:"buyer@example.invalid",emailVerified:false,scope:"provisional-browse"}});
  if(p==="/api/auth/provisional/status")return json({enabled:true,accountType:"marketplace",turnstileRequired:true});
  if(p===prefix+"/orders"){reads++;assert.equal(r.headers()["x-velnox-order-owner"],buyer);return json({owner:buyer,items:orders,nextCursor:null});}
  if(p.startsWith(prefix+"/orders/")){reads++;assert.equal(r.headers()["x-velnox-order-owner"],buyer);const order=orders.find(o=>o.id===p.split("/").at(-1));return order?json({owner:buyer,order}):json(null,404);}
  if(p.startsWith("/api/"))return json(null,404);
  const base=path.resolve(process.env.VELNOX_SHOP_DIST||"apps/velshop/dist");let f=path.resolve(base,"."+decodeURIComponent(p));if(f!==base&&!f.startsWith(base+"/"))return route.abort();
  try{if((await fs.stat(f)).isFile())return route.fulfill({path:f})}catch{}
  return route.fulfill({path:path.join(base,"index.html")});
 });
 const page=await ctx.newPage(),errs=[];page.on("pageerror",e=>errs.push(e.message));
 const overflow=async()=>assert(await page.locator("html").evaluate(e=>e.scrollWidth<=e.clientWidth+1),"overflow "+width+" "+lang);
 await page.goto(origin+"/orders");
 const consent=page.locator("button").filter({hasText:/Reject non-essential|ปฏิเสธที่ไม่จำเป็น|မလိုအပ်/}).first();
 if(await consent.count())await consent.click();
 const orderBadges=page.getByTestId("buyer-order-status"),paymentBadges=page.getByTestId("buyer-payment-status");
 await orderBadges.first().waitFor();assert.deepEqual(await orderBadges.allTextContents(),expected[lang].map(x=>x[0]));assert.deepEqual(await paymentBadges.allTextContents(),expected[lang].map(x=>x[1]));
 await overflow();
 // Main detail can have an unpaid payment while saved order state is processing.
 await page.locator("article").nth(1).locator('a[href="/orders/'+orders[1].id+'"]').click();
 await page.waitForURL("**/orders/"+orders[1].id);await orderBadges.first().waitFor();
 assert.equal(await orderBadges.textContent(),expected[lang][1][0]);assert.equal(await paymentBadges.textContent(),expected[lang][1][1]);
 assert.equal(await page.locator('[aria-current="step"]').count(),1);
 const tracking=page.locator('a[href="/orders/'+orders[1].id+'/tracking"]');
 assert.match(await tracking.textContent(),lang==="th"?/ที่บันทึกไว้/:lang==="en"?/record/:/သိမ်းထားသော/);
 await tracking.click();await page.waitForURL("**/tracking");await orderBadges.waitFor();assert.equal(await paymentBadges.textContent(),expected[lang][1][1]);await overflow();
 const pay=page.locator('a[href="/orders/'+orders[1].id+'/pay"]');
 assert.match(await pay.textContent(),lang==="th"?/ทดสอบ/:lang==="en"?/Sandbox/:/စမ်းသပ်/);
 await pay.click();await page.waitForURL("**/pay");await paymentBadges.waitFor();assert.equal(await paymentBadges.textContent(),expected[lang][1][1]);
 assert.equal(await page.locator('a[href="/orders/'+orders[1].id+'/pay"]').count(),0);
 // Saved shipped lifecycle remains explicitly a record, never a real carrier event.
 await page.goto(origin+"/orders/"+orders[2].id+"/tracking");await orderBadges.waitFor();assert.equal(await orderBadges.textContent(),expected[lang][2][0]);await overflow();
 assert.equal(writes,0);assert(reads>=4);assert.deepEqual(errs,[]);
 if(process.env.VELNOX_ORDER_STATUS_EVIDENCE){await fs.mkdir(process.env.VELNOX_ORDER_STATUS_EVIDENCE,{recursive:true});await page.screenshot({path:path.join(process.env.VELNOX_ORDER_STATUS_EVIDENCE,width+"-"+lang+".png"),fullPage:true});}
 await ctx.close();console.log("PASS "+width+" "+lang+" separate order/payment state, read-only tracking/payment, recorded shipment/refund, no external requests, writes or overflow");
 }
}finally{await browser.close()}})().catch(e=>{console.error(e);process.exitCode=1});
