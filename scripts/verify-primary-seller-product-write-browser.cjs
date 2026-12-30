/* Compiled VelSeller product/inventory mutation proof & readback. All canonical
 * requests and data are isolated fixture routes, not production. */
const assert=require("node:assert/strict"),fs=require("node:fs/promises"),path=require("node:path");
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||"playwright-core");
const id=n=>"97000000-0000-4000-8000-"+String(n).padStart(12,"0"),shop=id(1),foreign=id(2),productId=id(3),categoryId=id(4),origin="https://velseller.pages.dev",prefix="/api/auth/provisional-seller";
const row=(n,name,quantity)=>({id:id(n),shopId:shop,name,description:"Fixture description",categoryId,categorySlug:"fixture",status:"draft",currency:"THB",price:100,originalPrice:null,inventory:{quantity,reservedQuantity:0,available:quantity},revision:"a".repeat(64),hasVariants:false,variants:[]});
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_EXECUTABLE||undefined,args:["--no-sandbox"]});
 try{for(const width of [320,390,768,1440]){
  const ctx=await browser.newContext({viewport:{width,height:844},serviceWorkers:"block"});
  let owner=shop,behavior="normal",writes=0,attempts=0,listReads=0,blockReadback=false,holdProof=false,proofStarted=false,releaseProof;
  const product=row(3,"Fixture original",5),products=[product,row(6,"Existing same draft",1)];
  await ctx.route("**/*",async route=>{
   const req=route.request(),u=new URL(req.url()),p=u.pathname;
   if(u.origin!==origin)return route.abort();
   const json=(data,status=200,code="MARKETPLACE_UNAVAILABLE")=>route.fulfill({status,json:status>=400?{success:false,error:{code}}:{success:true,data}});
   if(p===prefix+"/me"){
    if(holdProof&&attempts===1&&!proofStarted){proofStarted=true;await new Promise(resolve=>{releaseProof=resolve});holdProof=false;}
    return json({accountType:"marketplace",shop:{id:owner,name:"Fixture shop",status:"active",verificationStatus:"verified"},balance:null});
   }
   if(p===prefix+"/notifications")return json({owner,testOnly:false,items:[],unreadCount:0});
   if(p===prefix+"/categories"){assert.equal(req.headers()["x-velnox-seller-product-shop"],owner);return json([{id:categoryId,name:"Fixture",nameTh:"ทดสอบ",slug:"fixture"}]);}
   if(p===prefix+"/products"){assert.equal(req.headers()["x-velnox-seller-product-shop"],owner);listReads++;return blockReadback?json(null,503):json(owner===shop?products:[]);}
   if(p.endsWith("/stock")){
    attempts++;assert.equal(req.headers()["x-velnox-seller-product-shop"],shop);assert.equal(req.method(),"PATCH");
    if(owner!==shop)return json(null,404,"NOT_FOUND");
    const q=req.postDataJSON().totalQuantity;assert(Number.isSafeInteger(q));
    const commit=()=>{product.inventory.quantity=product.inventory.available=q;writes++;};
    if(behavior==="normal"){commit();return json(product);}
    if(behavior==="malformed_committed"){commit();return json({id:productId});}
    if(behavior==="wrong_values")return json(product);
    if(behavior==="lost_committed"){commit();return route.abort("failed");}
    if(behavior==="wrong_owner")return json({...product,shopId:foreign,name:"FOREIGN PRIVATE PRODUCT",inventory:{quantity:q,reservedQuantity:0,available:q}});
    if(behavior==="wrong_id")return json({...product,id:id(99),name:"WRONG PRODUCT RESULT",inventory:{quantity:q,reservedQuantity:0,available:q}});
    if(behavior==="switch_after"){commit();owner=foreign;return json(product);}
    if(behavior==="uncertain_unavailable"){blockReadback=true;return json(null,503);}
    throw Error("Unexpected fixture behavior "+behavior);
   }
   if(p===prefix+"/shops/"+shop+"/drafts"){
    attempts++;assert.equal(req.method(),"POST");assert.equal(req.headers()["x-velnox-seller-product-shop"],shop);
    const body=req.postDataJSON();assert(["create_unknown","create_normal"].includes(behavior));assert.equal(body.name,behavior==="create_unknown"?"Existing same draft":"New confirmed draft");
    const created=row(behavior==="create_unknown"?7:8,body.name,body.totalQuantity);created.description=body.description;created.price=body.priceBaht;created.originalPrice=body.originalPriceBaht;
    products.unshift(created);writes++;
    return behavior==="create_unknown"?json(null,503):json(created,201);
   }
   if(p===prefix+"/products/"+id(8)+"/media"){assert.equal(req.method(),"GET");assert.equal(req.headers()["x-velnox-media-shop"],shop);return json({items:[]});}
   if(p.startsWith("/api/"))return json(null,404,"NOT_FOUND");
   const base=path.resolve(process.env.VELNOX_SELLER_DIST||"apps/velseller/dist");let f=path.resolve(base,"."+decodeURIComponent(p));
   if(f!==base&&!f.startsWith(base+"/"))return route.abort();
   if(!(await fs.stat(f).catch(()=>null))?.isFile())f=path.join(base,"index.html");
   return route.fulfill({path:f});
  });
  const page=await ctx.newPage(),errors=[];page.on("pageerror",e=>errors.push(e.message));
  const main=page.locator("main"),dialog=page.getByRole("dialog");
  const stock=main.getByRole("button",{name:/^สต็อก$|^Stock$/}).filter({visible:true}).first();
  const save=dialog.getByRole("button",{name:/บันทึกจำนวน|Save stock/});
  const notice=main.getByText(/บันทึกข้อมูลสินค้าแล้ว|Product saved/,{exact:true});
  const warning=main.getByRole("alert",{name:/ยังยืนยันผลการบันทึกไม่ได้|Save outcome not confirmed/});
  const review=warning.getByRole("button",{name:/ตรวจรายการแล้ว ดำเนินการต่อ|Reviewed catalog/});
  const refresh=main.getByRole("button",{name:/รีเฟรชข้อมูล|Refresh data/});
  const add=main.getByRole("button",{name:/เพิ่มสินค้า|Add product/});
  const checkOverflow=async()=>assert(await page.locator("html").evaluate(el=>el.scrollWidth<=el.clientWidth+1),"overflow "+width);
  async function openStock(q){await stock.click();await dialog.getByRole("textbox",{name:/จำนวนสินค้าทั้งหมด|Total stock/}).fill(String(q));}
  async function verifiedRecovery(label){
   await warning.waitFor();await warning.getByText(label).waitFor();assert.equal(await notice.count(),0);assert(await stock.isDisabled());assert(await add.isDisabled());await checkOverflow();
  }
  async function accept(){await review.click();await warning.waitFor({state:"hidden"});assert(!(await stock.isDisabled()));}
  async function clearQuery(){await main.getByRole("button",{name:/ล้างตัวกรอง|Clear filters/}).click();}
  await page.goto(origin+"/seller/inventory");await stock.waitFor();
  // A valid write response alone is not success; wait for the server session proof.
  await openStock(8);holdProof=true;await save.click();
  for(let i=0;i<300&&!proofStarted;i++)await new Promise(r=>setTimeout(r,20));
  assert(proofStarted);assert.equal(writes,1);assert.equal(await notice.count(),0);assert(await save.isDisabled());assert(await dialog.isVisible());
  // During verification, a second click/Enter must not cause another mutation.
  await dialog.getByRole("textbox",{name:/จำนวนสินค้าทั้งหมด|Total stock/}).press("Enter",{timeout:500}).catch(()=>{});
  assert.equal(attempts,1);releaseProof();await notice.waitFor();await dialog.waitFor({state:"hidden"});assert.equal(product.inventory.quantity,8);

  behavior="malformed_committed";await openStock(9);let reads=listReads;await save.click();
  await verifiedRecovery(/ข้อมูลล่าสุดตรงกับรายการที่ขอ|Latest values match/);assert.equal(writes,2);assert.equal(attempts,2);assert(listReads>reads);assert.equal(product.inventory.quantity,9);await warning.getByText(/จำนวนที่ขอ|Requested total/).waitFor();await warning.getByText(/จำนวนล่าสุด|Latest total/).waitFor();
  await accept();await clearQuery();

  behavior="wrong_values";await openStock(10);await save.click();
  await verifiedRecovery(/ข้อมูลล่าสุดยังไม่ตรง|Latest values differ/);assert.equal(writes,2);assert.equal(attempts,3);assert.equal(product.inventory.quantity,9);await accept();await clearQuery();

  behavior="lost_committed";await openStock(11);await save.click();
  await verifiedRecovery(/ข้อมูลล่าสุดตรงกับรายการที่ขอ|Latest values match/);assert.equal(writes,3);assert.equal(attempts,4);assert.equal(product.inventory.quantity,11);await accept();await clearQuery();

  // Successful HTTP envelopes from another account/order are never rendered.
  for(const kind of ["wrong_owner","wrong_id"]){
   behavior=kind;await openStock(12);await save.click();await verifiedRecovery(/ข้อมูลล่าสุดยังไม่ตรง|Latest values differ/);
   assert.equal(await main.getByText(/FOREIGN PRIVATE PRODUCT|WRONG PRODUCT RESULT/).count(),0);assert.equal(writes,3);await accept();await clearQuery();
  }
  assert.equal(attempts,6);

  // Cookie/session changed after a successfully returned write.
  behavior="switch_after";await openStock(13);reads=listReads;await save.click();
  await main.getByRole("alert").filter({hasText:/บัญชีร้านค้าเปลี่ยนหรือยืนยันสิทธิ์ไม่ได้หลังส่งคำขอ|Shop session changed or could not be verified after/}).waitFor();
  assert.equal(writes,4);assert.equal(attempts,7);assert.equal(listReads,reads);
  assert.equal(await notice.count(),0);assert.equal(await dialog.count(),0);assert.equal(await main.getByText("Fixture original",{exact:true}).count(),0);
  owner=shop;await refresh.click();await stock.waitFor();

  // Shop changed BEFORE writing: no POST/PATCH sent at all.
  await openStock(14);owner=foreign;await save.click();
  await main.getByRole("alert").filter({hasText:/ยืนยันบัญชีร้านค้าก่อนส่งคำขอไม่ได้|Could not verify the shop before the request/}).waitFor();
  assert.equal(attempts,7);assert.equal(writes,4);assert.equal(await dialog.count(),0);
  owner=shop;await refresh.click();await stock.waitFor();

  behavior="uncertain_unavailable";await openStock(15);await save.click();
  await warning.getByText(/โหลดข้อมูลล่าสุดไม่ได้|The latest catalog could not be loaded/).waitFor();
  assert.equal(await stock.count(),0);assert.equal(await review.count(),0);assert(await add.isDisabled());assert.equal(attempts,8);
  blockReadback=false;await warning.getByRole("button",{name:/โหลดรายการล่าสุดอีกครั้ง|Read latest catalog again/}).click();
  await verifiedRecovery(/ข้อมูลล่าสุดยังไม่ตรง|Latest values differ/);assert.equal(attempts,8);await accept();await clearQuery();

  // Unknown draft creation must NOT infer success from duplicate name/fields,
  // auto-retry the draft request, or automatically open the product gallery.
  behavior="create_unknown";await add.click();
  await dialog.getByRole("textbox",{name:/ชื่อสินค้า|Product name/}).fill("Existing same draft");
  await dialog.getByLabel(/หมวดหมู่|Category/).selectOption(categoryId);
  await dialog.getByRole("textbox",{name:/รายละเอียด|Description/}).fill("Fixture description");
  await dialog.getByRole("textbox",{name:/ราคา \(บาทเต็ม\)|Price \(whole THB\)/}).fill("100");
  await dialog.getByRole("textbox",{name:/จำนวนสินค้า|Total quantity/}).fill("1");
  await dialog.getByRole("button",{name:/บันทึกฉบับร่าง|Save draft/}).click();
  await warning.getByText(/ระบุไม่ได้ว่าคำขอนี้สร้างฉบับร่างใหม่หรือไม่|cannot confirm whether this request created a new draft/).waitFor();
  assert.equal(writes,5);assert.equal(attempts,9);assert.equal(await dialog.count(),0);assert(await add.isDisabled());
  await warning.getByText(/ชื่อที่ตรงกันในรายการที่โหลด:.*2|Same-name products in loaded catalog:.*2/).waitFor();await warning.getByRole("button",{name:/ดูรายการล่าสุด|View latest catalog/}).click();assert(await main.getByRole("heading",{name:/รายการคลังสินค้า|Inventory records/}).evaluate(el=>document.activeElement===el));
  const visibleNames=main.locator("article, tr").getByText("Existing same draft",{exact:true}).filter({visible:true});assert.equal(await visibleNames.count(),2);
  if(process.env.SELLER_PRODUCT_WRITE_SCREENSHOTS){await fs.mkdir(process.env.SELLER_PRODUCT_WRITE_SCREENSHOTS,{recursive:true});await page.evaluate(()=>window.scrollTo({top:0,left:0,behavior:"instant"}));await page.screenshot({path:path.join(process.env.SELLER_PRODUCT_WRITE_SCREENSHOTS,"unknown-draft-"+width+".png"),fullPage:true});}
  await review.click();await warning.waitFor({state:"hidden"});assert(!(await add.isDisabled()));assert.equal(attempts,9);
  // Keep the valid 201 draft flow working, including the existing gallery.
  behavior="create_normal";await clearQuery();await add.click();
  await dialog.getByRole("textbox",{name:/ชื่อสินค้า|Product name/}).fill("New confirmed draft");
  await dialog.getByLabel(/หมวดหมู่|Category/).selectOption(categoryId);
  await dialog.getByRole("textbox",{name:/ราคา \(บาทเต็ม\)|Price \(whole THB\)/}).fill("100");
  await dialog.getByRole("textbox",{name:/จำนวนสินค้า|Total quantity/}).fill("1");
  await dialog.getByRole("button",{name:/บันทึกฉบับร่าง|Save draft/}).click();
  await dialog.getByRole("heading",{name:/รูปสินค้า|Product images/}).waitFor();
  await dialog.getByText(/ยังไม่มีรูปสินค้า|No product images yet/).waitFor();
  assert.equal(writes,6);assert.equal(attempts,10);
  await dialog.getByRole("button",{name:/^ปิด$|^Close$/}).last().click();
  await dialog.waitFor({state:"hidden"});await notice.waitFor();
  await checkOverflow();assert.equal(errors.length,0,JSON.stringify(errors));await ctx.close();
  console.log("PASS seller product write "+width+": post-response proof, no duplicate submit, malformed/lost/wrong owner/wrong ID/wrong values recovery, pre/post account change, unavailable readback blocked until retry, unknown duplicate draft not inferred or retried, valid 201 opens existing gallery");
 }}
 finally{await browser.close();}
})().catch(err=>{console.error(err);process.exitCode=1});
