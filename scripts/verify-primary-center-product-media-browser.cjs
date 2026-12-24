// Offline real built VelCenter UI with fixture HTTPS responses; never touches live accounts.
const assert=require("node:assert/strict"),path=require("node:path"),fs=require("node:fs/promises");
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||"playwright");
const origin="https://velcenter.pages.dev",base=path.resolve("apps/velcenter/dist");
const id=n=>"11111111-1111-4111-8111-"+String(n).padStart(12,"0");
const actor={id:id(1),email:"operator@example.test",name:"Fixture reviewer",role:"owner",audience:"velcenter",method:"password+totp"};
const product={id:id(2),name:"Fixture reviewed product",shopName:"Fixture shop",price:10000,currency:"THB",status:"pending_review",publishEligible:true,blockedReason:null};
const empty={...product,id:id(3),name:"Fixture no photos"};
const png=Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aL9sAAAAASUVORK5CYII=","base64");
const items=[id(4),id(5)].map((x,i)=>({id:x,contentType:"image/png",sizeBytes:png.length,isPrimary:i===0}));
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_EXECUTABLE||undefined,args:["--no-sandbox"]});
 try{
 const context=await browser.newContext({viewport:{width:390,height:844},serviceWorkers:"block"});
 const decisions=[];let products=[product,empty],readFailure=true,imagesRead=0,swapBeforeDecision=false,mismatch=0;
 await context.route("**/*",async route=>{
  const req=route.request(),url=new URL(req.url());if(url.origin!==origin)return route.abort();
  const json=(data,status=200)=>route.fulfill({status,json:{success:status===200,data}});
  if(url.pathname==="/api/center-qa/status")return json({serviceConfigured:true,staffLogin:true,identityScope:"primary_marketplace",productReview:true,productReviewScope:"primary_marketplace",productMediaReview:true});
  if(url.pathname==="/api/center-qa/me")return json({user:actor});
  if(url.pathname.startsWith("/api/center-qa/product-review")){assert.equal(req.headers()["x-velnox-center-actor"],actor.id);if(swapBeforeDecision&&url.pathname.endsWith("/decision")){swapBeforeDecision=false;mismatch++;assert.notEqual(req.headers()["x-velnox-center-actor"],id(99));return json(null,403)}}
  if(url.pathname==="/api/center-qa/product-review")return json({scope:"primary_marketplace",products});
  if(url.pathname==="/api/center-qa/product-review/media/list"){
   const {productId}=req.postDataJSON();return json({productId,items:productId===product.id?items:[]});
  }
  if(url.pathname==="/api/center-qa/product-review/media/read"){
   imagesRead++;if(readFailure)return json(null,503);
   assert.equal(req.postDataJSON().productId,product.id);
   assert(items.some(i=>i.id===req.postDataJSON().assetId));
   return route.fulfill({status:200,body:png,headers:{"Content-Type":"image/png","Content-Length":String(png.length)}});
  }
  if(url.pathname==="/api/center-qa/product-review/decision"){
   const body=req.postDataJSON();decisions.push(body);products=products.filter(p=>p.id!==body.productId);
   return json({productId:body.productId,status:body.status,auditId:id(6)});
  }
  if(url.pathname.startsWith("/api/"))return json(null,404);
  let file=path.resolve(base,"."+decodeURIComponent(url.pathname));
  if(!file.startsWith(base+"/"))return route.abort();
  if(!(await fs.stat(file).catch(()=>null))?.isFile())file=path.join(base,"index.html");
  const ext=path.extname(file),type=({".html":"text/html",".js":"application/javascript",".css":"text/css",".svg":"image/svg+xml",".json":"application/json"})[ext]||"application/octet-stream";
  return route.fulfill({body:await fs.readFile(file),contentType:type});
 });
 const page=await context.newPage();await page.goto(origin+"/auth");
 const panel=page.getByRole("region",{name:/ตรวจสินค้าตลาดจริง|Review marketplace products/});
 await panel.waitFor({timeout:15000});
 const choose=async name=>panel.getByRole("listitem").filter({hasText:name}).getByRole("button",{name:/^(อนุมัติ|Approve)$/}).click();
 await choose(product.name);
 const confirm=panel.getByRole("button",{name:/ยืนยันผล|Confirm decision/});
 await panel.getByRole("alert").filter({hasText:/อ่านรูปสินค้าไม่สำเร็จ|Photos unavailable/}).waitFor();
 assert(await confirm.isDisabled());assert.equal(decisions.length,0);
 readFailure=false;
 await panel.getByRole("button",{name:/ลองอีกครั้ง|Retry/}).click();
 const checkbox=panel.getByRole("checkbox");
 await checkbox.waitFor();await page.waitForFunction(()=>[...document.querySelectorAll("img[alt]")].filter(x=>/รูปสินค้า [12]|Product photo [12]/.test(x.alt)&&x.complete&&x.naturalWidth>0).length===2);
 assert(await confirm.isDisabled());
 await checkbox.check();assert(await confirm.isEnabled());
 for(const width of [320,390,768,1440]){await page.setViewportSize({width,height:844});assert(await page.locator("html").evaluate(el=>el.scrollWidth<=el.clientWidth+1),"overflow at "+width);}
 swapBeforeDecision=true;
 const denied=page.waitForResponse(r=>r.url().endsWith("/product-review/decision"));
 await confirm.click();assert.equal((await denied).status(),403);assert.equal(mismatch,1);assert.equal(decisions.length,0);
 await panel.getByRole("alert").filter({hasText:/ยังยืนยันผลไม่ได้|Decision not confirmed/}).waitFor();
 await choose(product.name);await checkbox.waitFor();await checkbox.check();
 await confirm.click();
 await panel.getByRole("listitem").filter({hasText:product.name}).waitFor({state:"detached"});
 assert.deepEqual(decisions[0],{productId:product.id,status:"published",reviewedAssets:items.map(x=>x.id)});
 assert(imagesRead>=3);
 await choose(empty.name);
 await panel.getByText(/สินค้านี้ไม่มีรูปที่แนบไว้|No attached product photos/).waitFor();
 assert(await confirm.isDisabled());
 await checkbox.check();await confirm.click();
 await panel.getByText(/ไม่มีสินค้าจริงรอตรวจ|No pending marketplace products/).waitFor();
 assert.deepEqual(decisions[1],{productId:empty.id,status:"published",reviewedAssets:[]});
 console.log("PASS built VelCenter: failed photo fetch blocks confirmation; all decoded images and explicit review required; exact ordered IDs and empty gallery acknowledgement; cross-account decision rejected, responsive 320/390/768/1440");
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1});
