/* Actual built original VelShop account UI; fully intercepted synthetic sessions and storage. */
const assert=require("node:assert/strict"),fs=require("node:fs/promises"),path=require("node:path");
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||"playwright");
const id=n=>"39000000-0000-4000-8000-"+String(n).padStart(12,"0"),buyer=id(1),other=id(2),origin="https://velshop.pages.dev",prefix="/api/auth/provisional/commerce";
const png=Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAMAAAACCAIAAAASFvFNAAAAFUlEQVR4nGMMqFjAwMDAwMDAxAADABk8AWwyUid+AAAAAElFTkSuQmCC","base64");
(async()=>{const browser=await chromium.launch({executablePath:process.env.CHROMIUM_EXECUTABLE||undefined,args:["--no-sandbox"]});
try {for(const width of [320,390,768,1440]){
 const ctx=await browser.newContext({viewport:{width,height:844},serviceWorkers:"block"});
 const profile=(owner,name)=>({id:owner,name,email:"fixture@example.invalid",phone:null,avatarUrl:null,coverUrl:null,memberSince:1798000000000,emailVerified:false});
 const users=new Map([[buyer,profile(buyer,"Fixture buyer")],[other,profile(other,"Other buyer")]]);
 const assets=new Map();let current=buyer,swapWrite=false,swaps=0,uploads=0,writes=0;const errors=[];
 await ctx.route("**/*",async route=>{
  const r=route.request(),u=new URL(r.url()),p=u.pathname;
  const json=(data,status=200)=>route.fulfill({status,contentType:"application/json",body:JSON.stringify(status>=400?{success:false,error:{code:"FORBIDDEN",message:"Fixture denied"}}:{success:true,data})});
  if(u.origin!==origin)return route.abort();
  if(p==="/api/auth/provisional/me")return json({user:{accountType:"marketplace",accountId:current,name:users.get(current).name,email:"fixture@example.invalid",emailVerified:false,scope:"provisional-browse"}});
  if(p==="/api/auth/provisional/status")return json({enabled:true,accountType:"marketplace",turnstileRequired:true});
  if(p===prefix+"/profile"||p.startsWith(prefix+"/upload/")){
   assert.equal(r.headers().authorization,undefined);
   if(r.method()!=="GET"&&swapWrite){swapWrite=false;current=other}
   if(r.headers()["x-velnox-profile-owner"]!==current){swaps++;return json(null,403)}
   const data=users.get(current);
   if(r.method()==="PUT"){const update=r.postDataJSON();assert(!("expectedOwner" in update));Object.assign(data,update);writes++}
   if(p.startsWith(prefix+"/upload/")){
    assert.equal(r.method(),"POST");assert.equal(r.headers()["content-type"],"image/webp");const bytes=r.postDataBuffer();assert(bytes.length>12);assert.equal(bytes.subarray(0,4).toString(),"RIFF");assert.equal(bytes.subarray(8,12).toString(),"WEBP");
    const asset=prefix+"/media/"+id(100+uploads++);assets.set(asset,{bytes,owner:current});data[p.endsWith("/avatar")?"avatarUrl":"coverUrl"]=asset;
    return json(data,201);
   }
   return json(data);
  }
  if(p.startsWith(prefix+"/media/")){const asset=assets.get(p);if(!asset||asset.owner!==current)return json(null,404);
    return route.fulfill({status:200,headers:{"Content-Type":"image/webp","Cache-Control":"private, no-store","Content-Length":String(asset.bytes.length)},body:asset.bytes});}
  if(p.startsWith("/api/"))return json(null,404);
  const base=path.resolve("apps/velshop/dist");let f=path.resolve(base,"."+decodeURIComponent(p));if(!f.startsWith(base+"/")&&f!==base)return route.abort();
  try{if((await fs.stat(f)).isFile())return route.fulfill({path:f})}catch{}
  return route.fulfill({path:path.join(base,"index.html")});
 });
 const page=await ctx.newPage();page.on("pageerror",e=>errors.push(e.message));
 await page.goto(origin+"/profile/account");
 const consent=page.getByRole("button",{name:/Reject non-essential|ปฏิเสธที่ไม่จำเป็น/i});if(await consent.count())await consent.click();
 const name=page.locator("#acct-name");await name.waitFor({timeout:15000});await page.waitForFunction(()=>document.querySelector("#acct-name")?.value==="Fixture buyer");
 await name.fill("Updated fixture");
 const save=page.getByRole("button",{name:/บันทึก|Save/i}).last();
 let done=page.waitForResponse(r=>r.url().endsWith(prefix+"/profile")&&r.request().method()==="PUT");await save.click();assert.equal((await done).status(),200);
 await page.waitForFunction(()=>document.querySelector("#acct-name")?.value==="Updated fixture");
 const input=page.locator('input[type=file]');
 for(const [index,kind] of [[0,"cover"],[1,"avatar"]]){
    const fileDone=page.waitForResponse(r=>r.url().endsWith(prefix+"/upload/"+kind));
    await input.nth(index).setInputFiles({name:"fixture.png",mimeType:"image/png",buffer:png});
    assert.equal((await fileDone).status(),201);
    const src=users.get(buyer)[kind+"Url"];
    await page.waitForFunction(src=>Array.from(document.images).some(i=>i.src.endsWith(src)&&i.complete&&i.naturalWidth>0),src,{timeout:10000}).catch(async e=>{console.error({kind,src,images:await page.locator("img").evaluateAll(es=>es.map(i=>({src:i.src,currentSrc:i.currentSrc,srcset:i.srcset,width:i.naturalWidth,complete:i.complete}))),text:(await page.locator("main").innerText()).slice(0,400),errors});throw e;});
 }
 assert.equal(uploads,2);assert.equal(writes,1);
 await name.fill("Should not update other");swapWrite=true;
 done=page.waitForResponse(r=>r.url().endsWith(prefix+"/profile")&&r.request().method()==="PUT");await save.click();assert.equal((await done).status(),403);assert.equal(swaps,1);assert.equal(writes,1);assert.equal(users.get(other).name,"Other buyer");assert.equal(users.get(other).avatarUrl,null);
 current=buyer;swapWrite=true;
 const rejectedUpload=page.waitForResponse(r=>r.url().endsWith(prefix+"/upload/avatar"));
 await input.nth(1).setInputFiles({name:"fixture.png",mimeType:"image/png",buffer:png});
 assert.equal((await rejectedUpload).status(),403);assert.equal(swaps,2);assert.equal(uploads,2);assert.equal(users.get(other).avatarUrl,null);

 assert.equal(errors.length,0,JSON.stringify(errors));assert(await page.locator("html").evaluate(e=>e.scrollWidth<=e.clientWidth+1));
 console.log("PASS original profile browser "+width+": name save, actual WebP avatar+cover bytes/preview, cookie swaps before save+upload blocked");
 await ctx.close();
}}finally{await browser.close()}})().catch(e=>{console.error(e);process.exitCode=1});
