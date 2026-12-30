const assert=require("node:assert/strict"),fs=require("node:fs/promises"),path=require("node:path");
const {chromium}=require(process.env.PLAYWRIGHT_MODULE);
(async()=>{const b=await chromium.launch({executablePath:process.env.CHROMIUM_EXECUTABLE,args:["--no-sandbox"]});try{
 const ctx=await b.newContext({viewport:{width:390,height:844},locale:"th-TH",serviceWorkers:"block"});let scripts=0,posts=0;
 await ctx.route("**/*",async route=>{
 const r=route.request(),u=new URL(r.url());
 if(u.origin==="https://challenges.cloudflare.com"){scripts++;if(scripts===1)return route.abort();return route.fulfill({contentType:"application/javascript",body:`window.turnstile={render(el,o){el.textContent="Fixture seller "+o.action;window.testChallenge=o;return "fixture";},remove(){},getResponse(){return null},reset(){}};`});}
 if(u.origin!=="https://velseller.pages.dev")return route.abort();
 if(u.pathname.startsWith("/api/")){if(r.method()!=="GET"){posts++;return route.fulfill({status:400,json:{success:false}});}
 if(u.pathname==="/api/auth/provisional-seller/status")return route.fulfill({json:{success:true,data:{enabled:true,turnstileRequired:true,accountType:"marketplace"}}});
 return route.fulfill({status:401,json:{success:false}});}
 const base=path.resolve("apps/velseller/dist");let f=path.resolve(base,"."+decodeURIComponent(u.pathname));if(f!==base&&!f.startsWith(base+"/"))return route.abort();
 if(!(await fs.stat(f).catch(()=>null))?.isFile())f=path.join(base,"index.html");
 return route.fulfill({body:await fs.readFile(f),contentType:({".html":"text/html",".js":"application/javascript",".css":"text/css"})[path.extname(f)]||"application/octet-stream"});});
 const p=await ctx.newPage();await p.goto("https://velseller.pages.dev/auth?marketplace=1");
 const c=p.getByRole("button",{name:/ปฏิเสธที่ไม่จำเป็น|Reject non-essential/i});if(await c.count())await c.click();
 const retry=p.getByTestId("turnstile-widget").locator("xpath=..").getByRole("button",{name:/ลองอีกครั้ง|ลองใหม่|Retry/});await retry.waitFor({timeout:20000});
 await p.getByRole("textbox",{name:"อีเมล"}).fill("seller-fixture@example.invalid");
 await p.getByLabel("รหัสผ่าน",{exact:true}).fill("Fixture123456");
 const submit=p.getByRole("button",{name:"เข้าสู่ระบบ",exact:true});assert(await submit.isDisabled());
 await retry.click();await p.getByText("Fixture seller password_login").waitFor();assert(await submit.isDisabled());
 await p.evaluate(()=>window.testChallenge.callback("fixture-response"));
 await p.waitForFunction(()=>!Array.from(document.querySelectorAll("button")).find(x=>x.textContent.trim()==="เข้าสู่ระบบ")?.disabled);
 assert.equal(posts,0);assert.equal(scripts,2);console.log("PASS built seller auth retry and exact challenge, no real mutation");
 }finally{await b.close()}})().catch(e=>{console.error(e);process.exitCode=1});
