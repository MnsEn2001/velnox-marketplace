// Actual built buyer UI with fully intercepted cart/account/checkout APIs.
// No production account, cart, database, payment or shipping mutation.
const assert=require("node:assert/strict"), fs=require("node:fs/promises"), path=require("node:path");
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||"playwright-core");
const origin="https://velshop.pages.dev",prefix="/api/auth/provisional/commerce";
const id=n=>"83910000-0000-4000-8000-"+String(n).padStart(12,"0"), owner=id(1), shopA=id(2),shopB=id(3);
const line=(n,name,quantity,availableStock,shopId,eligible=true)=>({id:id(10+n),productId:id(20+n),variantId:null,productName:name,quantity,priceSnapshot:50,availableStock,shopId,shopName:shopId?"Fixture merchant "+shopId.slice(-1):null,eligible});
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_EXECUTABLE||undefined,args:["--no-sandbox"]});
 try{for(const width of [320,390,768,1440]){
  const ctx=await browser.newContext({viewport:{width,height:844},locale:"th-TH",serviceWorkers:"block"});
  let items=[line(1,"Available A",2,10,shopA),line(2,"Available B",1,5,shopB),line(3,"Out of stock C",1,0,shopA),line(4,"Reduce stock D",3,1,shopB),line(5,"Unavailable E",1,0,null,false)];
  // Backend masks identity/price of an unpublished product; fixture deliberately follows that shape.
  items[4].priceSnapshot=0;items[4].shopName=null;
  let release,mode="delay",writes=0,reviewed=[],errors=[];
  await ctx.route("**/*",async route=>{
   const req=route.request(),u=new URL(req.url()),p=u.pathname;
   if(u.origin!==origin)return route.abort();
   const ok=(data,status=200)=>route.fulfill({status,json:status===200?{success:true,data}:{success:false,error:{code:"FORBIDDEN"}}});
   if(p==="/api/auth/provisional/me")return ok({user:{accountType:"marketplace",accountId:owner,name:"Fixture user",email:"fixture@example.invalid",scope:"provisional-browse",emailVerified:false}});
   if(p==="/api/auth/provisional/status")return ok({enabled:true,accountType:"marketplace",turnstileRequired:true});
   if(p===prefix+"/cart")return ok({items,testOnly:false});
   if(p.startsWith(prefix+"/cart/item/")){
    assert.equal(req.headers()["x-velnox-commerce-owner"],owner);writes++;
    if(mode==="delay"){await new Promise(resolve=>release=resolve);items[0].quantity=req.postDataJSON().quantity;return ok({items,testOnly:false});}
    if(mode==="malformed")return ok({items:[],testOnly:false});
    throw new Error("Unexpected cart write");
   }
   if(p===prefix+"/addresses")return ok({items:[{id:id(90),label:"Fixture",recipientName:"Fixture",phone:"0000000000",line1:"Fixture",province:"Bangkok",postalCode:"10100",country:"TH",isDefault:true}]});
   if(p.includes("/shipping/")&&req.method()==="POST"){reviewed.push(req.postDataJSON());return ok(null,409);}
   if(p.startsWith("/api/"))return ok(null,404);
   const base=path.resolve("apps/velshop/dist");let f=path.resolve(base,"."+decodeURIComponent(p));
   if(f!==base&&!f.startsWith(base+"/"))return route.abort();
   if(!(await fs.stat(f).catch(()=>null))?.isFile())f=path.join(base,"index.html");
   return route.fulfill({path:f});
  });
  const page=await ctx.newPage();page.on("pageerror",e=>errors.push(e.message));
  await page.goto(origin+"/cart");await page.getByRole("checkbox",{name:"Available A",exact:true}).waitFor({timeout:15000});
  const reject=page.getByRole("button",{name:/ปฏิเสธที่ไม่จำเป็น|Reject non-essential/});if(await reject.count())await reject.click();
  for(const name of ["Out of stock C","Reduce stock D","Unavailable E"])assert(await page.getByRole("checkbox",{name,exact:true}).isDisabled(),name);
  const select=page.getByRole("checkbox",{name:/^เลือกทั้งหมด$|^Select all$/i});
  await select.click();
  for(const name of ["Available A","Available B"])assert.equal(await page.getByRole("checkbox",{name,exact:true}).getAttribute("aria-checked"),"true");
  const checkout=page.getByRole("button",{name:/ชำระเงิน|Checkout/i}).filter({visible:true}).last();
  assert(await checkout.isEnabled());
  const inc=page.getByRole("button",{name:/เพิ่มจำนวน|Increase quantity/}).first();
  const req=page.waitForRequest(r=>r.method()==="PUT"&&r.url().includes("/cart/item/"));
  await inc.click();await req;
  assert(await checkout.isDisabled(),"checkout locked during mutation");
  assert(await inc.isDisabled(),"stepper locked during mutation");
  while(!release)await new Promise(r=>setTimeout(r,10));release();
  await checkout.waitFor();await page.waitForFunction(()=>Array.from(document.querySelectorAll("button")).some(b=>/ชำระเงิน|Checkout/i.test(b.textContent??"")&&!b.disabled));
  assert.equal(items[0].quantity,3);
  mode="malformed";await page.getByRole("button",{name:/เพิ่มจำนวน|Increase quantity/}).first().click();
  await page.getByText(/ยังยืนยันข้อมูลตะกร้าไม่ได้|The cart could not be confirmed/).waitFor();
  assert(await checkout.isDisabled(),"malformed 200 cannot authorize checkout");
  await page.getByRole("button",{name:/ลองอีกครั้ง|Retry/}).first().click();
  await page.getByRole("checkbox",{name:"Available A",exact:true}).waitFor();
  await page.waitForFunction(()=>Array.from(document.querySelectorAll("button")).some(b=>/ชำระเงิน|Checkout/i.test(b.textContent??"")&&!b.disabled));
  assert(await page.locator("html").evaluate(e=>e.scrollWidth<=e.clientWidth+1),"cart overflow "+width);
  if(process.env.VELNOX_CART_SHOTS)await page.screenshot({path:path.join(process.env.VELNOX_CART_SHOTS,"cart-"+width+".png")});
  await checkout.click();await page.waitForURL(origin+"/checkout");
  await page.waitForFunction(()=>document.body.textContent.includes("Fixture"));
  for(let tries=0;tries<100&&!reviewed.length;tries++)await page.waitForTimeout(100);
  assert(reviewed.length>0,"delivery review request missing");
  assert(reviewed.every(x=>Array.isArray(x.cartItemIds)&&x.cartItemIds.sort().join(",")===[id(11),id(12)].join(",")),"only intended eligible lines across both shops");
  assert.equal(writes,2);assert.deepEqual(errors,[]);
  // A bookmarked/full-cart checkout with unavailable items cannot request shipping.
  const previousReviews=reviewed.length;
  const direct=await ctx.newPage();await direct.goto(origin+"/checkout");
  await direct.getByRole("link",{name:/กลับไปตรวจสอบสินค้าในตะกร้า|Review cart/}).waitFor();
  await direct.getByRole("radio").first().waitFor();
  await direct.waitForTimeout(600);
  assert.equal(reviewed.length,previousReviews,"direct full cart must fail closed");
  await direct.close();
  console.log("PASS cart readiness "+width+": unavailable excluded, two shops one explicit checkout, mutation and ambiguous confirmation locked, no unintended writes");
  await ctx.close();
 }}finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1});
