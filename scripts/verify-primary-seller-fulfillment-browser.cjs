/* Actual original VelSeller built UI, isolated synthetic HTTPS responses. */
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||"playwright-core");
const assert=require("node:assert/strict"),fs=require("node:fs/promises"),path=require("node:path");
const id=n=>"39000000-0000-4000-8000-"+String(n).padStart(12,"0");
const shop=id(1),other=id(2),productId=id(3),variant=id(4),cat=id(5);
const product={id:productId,shopId:shop,name:"Fixture product",description:"Fixture",categoryId:cat,categorySlug:"fixture",status:"draft",currency:"THB",price:100,originalPrice:null,inventory:{quantity:5,reservedQuantity:0,available:5}};
const date="2026-12-24T09:15:00Z",origin="https://velseller.pages.dev",prefix="/api/auth/provisional-seller/fulfillment/shops/";
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_EXECUTABLE||undefined,args:["--no-sandbox"]});
 try{
 const ctx=await browser.newContext({viewport:{width:390,height:844},locale:"th-TH",serviceWorkers:"block"});
 let readOnly=false,active=shop,shippingOrigin=null,baseParcel=null,variantParcel=null,unavailable=true,ambiguous=false,swapBeforeWrite=false,rejected=0,writes=0;
 await ctx.route("**/*",async route=>{
  const req=route.request(),u=new URL(req.url()),p=u.pathname;
  if(u.origin!==origin)return route.abort();
  const json=(data,status=200)=>route.fulfill({status,json:status>=400?{success:false,error:{code:status===403?"FORBIDDEN":"MARKETPLACE_NOT_READY"}}:{success:true,data}});
  if(p.startsWith("/api/")){
   if(p.endsWith("/me"))return json({accountType:"marketplace",shop:{id:active,name:"Fixture shop",status:"active",verificationStatus:"verified"},balance:null});
   if(p.endsWith("/products"))return json([product]);
   if(p.endsWith("/categories"))return json([{id:cat,name:"Fixture",nameTh:"ทดสอบ",slug:"fixture"}]);
   if(p.startsWith(prefix)){
    if(unavailable)return json(null,503);
    assert.equal(req.headers().authorization,undefined);
    if(req.method()==="PUT"&&swapBeforeWrite){active=other;swapBeforeWrite=false;}
    if(!p.startsWith(prefix+active+"/")){rejected++;return json(null,403)}
    if(p.endsWith("/origin")){
     if(req.method()==="PUT"){const b=req.postDataJSON();assert.deepEqual(Object.keys(b).sort(),["district","postcode","province","subdistrict"]);shippingOrigin={...b,updatedAt:date};writes++;if(ambiguous){ambiguous=false;return json(null,503)}}
     return json({shopId:shop,origin:shippingOrigin,writable:!readOnly});
    }
    if(p.endsWith("/products/"+productId+"/parcel")){
     if(req.method()==="PUT"){const b=req.postDataJSON();assert.deepEqual(Object.keys(b).sort(),["heightMm","lengthMm","variantId","weightGrams","widthMm"]);const values={weightGrams:b.weightGrams,lengthMm:b.lengthMm,widthMm:b.widthMm,heightMm:b.heightMm,updatedAt:date};if(b.variantId===variant)variantParcel=values;else{assert.equal(b.variantId,null);baseParcel=values;}writes++;}
     return json({shopId:shop,productId,parcel:baseParcel,writable:!readOnly,variants:[{id:variant,name:"Blue",parcel:variantParcel}]});
    }
   }
   return json(null,503);
  }
  const base=path.resolve("apps/velseller/dist");let file=path.resolve(base,"."+decodeURIComponent(p));
  if(file!==base&&!file.startsWith(base+"/"))return route.abort();
  if(!(await fs.stat(file).catch(()=>null))?.isFile())file=path.join(base,"index.html");
  const type=({".html":"text/html",".js":"application/javascript",".css":"text/css",".svg":"image/svg+xml",".json":"application/json"})[path.extname(file)]||"application/octet-stream";
  return route.fulfill({body:await fs.readFile(file),contentType:type});
 });
 const page=await ctx.newPage();await page.goto(origin+"/seller/shop");
 const button=page.getByRole("button",{name:/ต้นทางจัดส่ง|Dispatch origin/});await button.waitFor({timeout:15000});await button.click();
 const dialog=page.getByRole("dialog");const retry=dialog.getByRole("button",{name:/ลองใหม่|Retry/});await retry.waitFor();
 unavailable=false;await retry.click();
 for(const [label,value] of [[/รหัสไปรษณีย์ต้นทาง|Origin postcode/,"10100"],[/จังหวัด|Province/,"Bangkok"],[/อำเภอ\/เขต|District/,"Pathum Wan"],[/ตำบล\/แขวง|Subdistrict/,"Lumphini"]])await dialog.getByLabel(label).fill(value);
 const save=dialog.getByRole("button",{name:/บันทึกข้อมูล|Save profile/});
 await dialog.getByLabel(/รหัสไปรษณีย์ต้นทาง|Origin postcode/).fill("00000");assert(await save.isDisabled());
 await dialog.getByLabel(/รหัสไปรษณีย์ต้นทาง|Origin postcode/).fill("10100");
 ambiguous=true;await save.click();await retry.waitFor();assert.equal(writes,1);
 await retry.click();await dialog.getByLabel(/รหัสไปรษณีย์ต้นทาง|Origin postcode/).waitFor();assert.equal(await dialog.getByLabel(/รหัสไปรษณีย์ต้นทาง|Origin postcode/).inputValue(),"10100");
 assert.equal(writes,1);
 for(const width of [320,390,768,1440]){await page.setViewportSize({width,height:844});assert(await page.locator("html").evaluate(el=>el.scrollWidth<=el.clientWidth+1),"overflow "+width)}
 await dialog.getByRole("button",{name:/Close|ปิด/}).click();await page.setViewportSize({width:390,height:844});
 await page.getByRole("button",{name:/ข้อมูลพัสดุ|Parcel profile/}).first().click();
 const weight=dialog.getByLabel(/น้ำหนักรวมบรรจุภัณฑ์|Packed weight/);
 await weight.waitFor();await weight.fill("0");assert(await save.isDisabled());await weight.fill("250");
 await dialog.getByLabel(/ความยาวกล่อง|Packed length/).fill("120");await dialog.getByLabel(/ความกว้างกล่อง|Packed width/).fill("80");await dialog.getByLabel(/ความสูงกล่อง|Packed height/).fill("40");
 await save.click();await dialog.getByText(/บันทึกข้อมูลแล้ว|Profile saved/).waitFor();
 assert.equal(baseParcel.weightGrams,250);assert.equal(variantParcel,null);
 await dialog.locator("select").selectOption(variant);
 assert.equal(await weight.inputValue(),"");
 await weight.fill("400");await dialog.getByLabel(/ความยาวกล่อง|Packed length/).fill("130");await dialog.getByLabel(/ความกว้างกล่อง|Packed width/).fill("90");await dialog.getByLabel(/ความสูงกล่อง|Packed height/).fill("50");await save.click();await dialog.getByText(/บันทึกข้อมูลแล้ว|Profile saved/).waitFor();
 assert.equal(baseParcel.weightGrams,250);assert.equal(variantParcel.weightGrams,400);
 await weight.fill("450");active=other;
 await page.evaluate(()=>window.dispatchEvent(new Event('focus')));
 await retry.waitFor();assert.equal(await weight.count(),0);assert.equal(writes,3);
 active=shop;await retry.click();await weight.waitFor();assert.equal(await weight.inputValue(),"400");
 swapBeforeWrite=true;await weight.fill("500");await save.click();await retry.waitFor();assert.equal(variantParcel.weightGrams,400);assert.equal(rejected,1);assert.equal(writes,3);
 active=shop;readOnly=true;await retry.click();await weight.waitFor();
 await dialog.getByText(/ดูข้อมูลได้ แต่ยังไม่เปิดแก้ไข|Read-only/).waitFor();
 assert(await save.isDisabled());assert.equal(await weight.getAttribute("readonly"),"");assert.equal(writes,3);

 console.log("PASS original seller shipping profile dialog: error/retry, explicit no-default fields, persisted origin, independent base/variant package, invalid inputs disabled, passive account switch clears private form, atomic account switch denied, 4 widths; no shipment or rate writes");
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
