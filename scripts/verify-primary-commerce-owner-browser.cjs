/* Actual original buyer cart and address pages with synthetic, intercepted cookies/owner. */
const assert=require("node:assert/strict"),fs=require("node:fs/promises"),path=require("node:path");
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||"playwright");
const id=n=>"39000000-0000-4000-8000-"+String(n).padStart(12,"0"),buyer=id(1),other=id(2),item=id(3),prod=id(4),shop=id(5),addr=id(6),origin="https://velshop.pages.dev",prefix="/api/auth/provisional/commerce";
(async()=>{const browser=await chromium.launch({executablePath:process.env.CHROMIUM_EXECUTABLE||undefined,args:["--no-sandbox"]});
try {for(const width of [320,390,768,1440]){
 const ctx=await browser.newContext({viewport:{width,height:844},serviceWorkers:"block"});
 const carts=new Map([[buyer,[{id:item,productId:prod,productName:"Fixture product",quantity:2,priceSnapshot:100,availableStock:10,shopId:shop,shopName:"Fixture shop",eligible:true}]],[other,[]]]);
 const addresses=new Map([[buyer,[{id:addr,label:"Fixture Home",recipientName:"Fixture buyer",phone:"0812345678",line1:"Fixture street",postalCode:"10100",province:"Bangkok",district:"Fixture",subdistrict:"Fixture",country:"TH",latitude:13.75,longitude:100.5,isDefault:true}]],[other,[]]]);
 let current=buyer,swapWrite=false,rejected=0,cartWrites=0,addressWrites=0;const errors=[];
 await ctx.route("**/*",async route=>{
  const r=route.request(),u=new URL(r.url()),p=u.pathname;
  const json=(data,status=200)=>route.fulfill({status,contentType:"application/json",body:JSON.stringify(status>=400?{success:false,error:{code:"FORBIDDEN",message:"Fixture denied"}}:{success:true,data})});
  if(u.origin!==origin)return route.abort();
  if(p==="/api/auth/provisional/me")return json({user:{accountType:"marketplace",accountId:current,name:"Fixture buyer",email:"fixture@example.invalid",emailVerified:false,scope:"provisional-browse"}});
  if(p==="/api/auth/provisional/status")return json({enabled:true,accountType:"marketplace",turnstileRequired:true});
  if(p===prefix+"/cart"||p.startsWith(prefix+"/cart/")||p===prefix+"/addresses"||p.startsWith(prefix+"/addresses/")){
   if(r.method()!=="GET"&&swapWrite){swapWrite=false;current=other}
   if(r.headers()["x-velnox-commerce-owner"]!==current){rejected++;return json(null,403)}
   if(p.includes("/cart")){
    const list=carts.get(current);
    if(r.method()==="PUT"){const requested=r.postDataJSON();assert.deepEqual(Object.keys(requested),["quantity"]);list[0].quantity=requested.quantity;cartWrites++}
    return json({items:list});
   }
   const list=addresses.get(current);
   if(r.method()==="DELETE"){addresses.set(current,list.filter(x=>x.id!==addr));addressWrites++;return json({deleted:true})}
   return json({items:list});
  }
  if(p.startsWith("/api/"))return json(null,404);
  const base=path.resolve("apps/velshop/dist");let f=path.resolve(base,"."+decodeURIComponent(p));if(!f.startsWith(base+"/")&&f!==base)return route.abort();
  try{if((await fs.stat(f)).isFile())return route.fulfill({path:f})}catch{}
  return route.fulfill({path:path.join(base,"index.html")});
 });
 const page=await ctx.newPage();page.on("pageerror",e=>errors.push(e.message));
 await page.goto(origin+"/cart");const consent=page.getByRole("button",{name:/Reject non-essential|ปฏิเสธที่ไม่จำเป็น/i});if(await consent.count())await consent.click();
 const increase=page.getByRole("button",{name:/เพิ่มจำนวน|Increase quantity/}).first();await increase.waitFor({timeout:15000});
 let result=page.waitForResponse(r=>r.url().endsWith(prefix+"/cart/item/"+item)&&r.request().method()==="PUT");await increase.click();assert.equal((await result).status(),200);assert.equal(carts.get(buyer)[0].quantity,3);assert.equal(cartWrites,1);
 await page.waitForFunction(()=>{const b=Array.from(document.querySelectorAll("button")).find(x=>/เพิ่มจำนวน|Increase quantity/.test(x.getAttribute("aria-label")??""));return b&&!b.disabled;});
 swapWrite=true;result=page.waitForResponse(r=>r.url().endsWith(prefix+"/cart/item/"+item)&&r.request().method()==="PUT");await increase.click();assert.equal((await result).status(),403);assert.equal(cartWrites,1);assert.equal(carts.get(other).length,0);
 current=buyer;await page.goto(origin+"/addresses");const del=page.getByRole("button",{name:/ลบ Fixture Home|Delete Fixture Home/});await del.waitFor({timeout:15000});
 swapWrite=true;result=page.waitForResponse(r=>r.url().endsWith(prefix+"/addresses/"+addr)&&r.request().method()==="DELETE");await del.click();assert.equal((await result).status(),403);assert.equal(addressWrites,0);assert.equal(addresses.get(buyer).length,1);assert.equal(addresses.get(other).length,0);
 assert.equal(errors.length,0,JSON.stringify(errors));assert(await page.locator("html").evaluate(e=>e.scrollWidth<=e.clientWidth+1));
 console.log("PASS original commerce browser "+width+": correct cart update, owner swap before cart and address mutation denied");
 await ctx.close();
}}finally{await browser.close()}})().catch(e=>{console.error(e);process.exitCode=1});
