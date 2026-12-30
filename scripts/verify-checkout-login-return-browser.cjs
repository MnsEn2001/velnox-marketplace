const assert=require("node:assert/strict"),fs=require("node:fs/promises"),path=require("node:path");
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||"playwright-core");
// Compiled canonical UI; all requests intercepted, no real provider or charge.
const origin="https://velshop.pages.dev",id=n=>"46000000-0000-4000-8000-"+String(n).padStart(12,"0"),batch=id(1),ownerA=id(2),ownerB=id(3);
const widget=`window.turnstile={render(el,o){const d=document.createElement('div');d.dataset.challenge=o.action;el.append(d);setTimeout(()=>o.callback('fixture-'+o.action),100);return 'fixture'},remove(){},reset(){},getResponse(){return null}};`;
(async()=>{const browser=await chromium.launch({executablePath:process.env.CHROMIUM_EXECUTABLE||undefined,args:["--no-sandbox"]});try{
 for(const width of [320,390,768,1440]){
  const ctx=await browser.newContext({viewport:{width,height:844},serviceWorkers:"block"});let signed=false,owner=ownerA,flip=false,receipts=0,starts=0,forbidden=0;
  await ctx.route("**/*",async route=>{
   const req=route.request(),u=new URL(req.url()),p=u.pathname;
   const json=(d,status=200)=>route.fulfill({status,json:status===200?{success:true,data:d}:{success:false,error:{code:"UNAUTHORIZED"}}});
   if(u.origin==="https://challenges.cloudflare.com")return route.fulfill({contentType:"application/javascript",body:widget});
   if(u.origin==="https://accounts.google.com"){
    signed=true;return route.fulfill({contentType:"text/html",body:`<script>location.replace("${origin}/auth?social=signed-in")</script>`});
   }
   if(u.origin!==origin)return route.abort();
   if(p==="/api/auth/provisional/status")return json({enabled:true,accountType:"marketplace",turnstileRequired:true});
   if(p==="/api/auth/provisional/me")return signed?json({user:{accountId:owner,email:"fixture@example.invalid",name:"Fixture",emailVerified:false,scope:"provisional-browse",accountType:"marketplace"}}):json(null,401);
   if(p==="/api/auth/provisional/social/google/status")return json({enabled:true,provider:"google",linked:signed,passwordless:signed,canRegister:true});
   if(p==="/api/auth/provisional/social/google/start"){
    starts++;assert.deepEqual(req.postDataJSON(),{mode:"login",turnstileToken:"fixture-social_start"});return json({authorizationUrl:"https://accounts.google.com/o/oauth2/v2/auth?redirect_uri="+encodeURIComponent(origin+"/api/auth/provisional/social/google/callback")});
   }
   if(p==="/api/auth/provisional/commerce/checkout/order"||p==="/api/auth/provisional/commerce/test-purchase/receipt"){
    receipts++;assert.deepEqual(req.postDataJSON(),{batchId:batch});if(!signed||owner!==ownerA)return json(null,403);
    const response={id:batch,status:"paid",amountSatang:112300,currency:"THB",testOnly:true,paymentEnvironment:"stripe_sandbox",checkoutUrl:null,shippingEnvironment:"simulation",fulfillable:false,expiresAt:new Date(Date.now()+600000).toISOString()};
    if(flip)owner=ownerB;
    return json(response);
   }
   if(p.includes("/checkout/start")||p.includes("/test-purchase/start")||p.includes("/checkout/quote")||p.includes("/test-purchase/issue")){forbidden++;return json(null,403)}
   if(p.startsWith("/api/"))return json(null,401);
   const root=path.resolve("apps/velshop/dist");let file=path.resolve(root,"."+decodeURIComponent(p));if(file!==root&&!file.startsWith(root+"/"))return route.abort();
   if(!(await fs.stat(file).catch(()=>null))?.isFile())file=path.join(root,"index.html");return route.fulfill({path:file});
  });
  const page=await ctx.newPage();page.setDefaultTimeout(15000);
  const google=()=>page.getByRole("button",{name:/เข้าสู่ระบบด้วย Google|Sign in with Google/});
  // Preserve opaque, read-only receipt reference, discard provider session query.
  await page.goto(origin+"/checkout/return?batchId="+batch+"&session_id=cs_test_no_store");
  await google().click();await page.waitForURL(origin+"/checkout/return?batchId="+batch);
  await page.getByText("ยอดรวม ฿1123",{exact:true}).waitFor();
  assert.equal(receipts,1);
  // Returning to a previously viewed receipt must revalidate owner, even if
  // the app's in-memory user has not yet observed another tab's account switch.
  owner=ownerB;await page.waitForTimeout(600);await page.evaluate(()=>window.dispatchEvent(new Event("focus")));
  await page.getByText("ไม่สามารถตรวจสอบคำสั่งซื้อนี้ได้",{exact:true}).waitFor();
  assert.equal(await page.getByText("ยอดรวม ฿1123",{exact:true}).count(),0);
  // A lost selection must return to cart rather than opening all cart lines.
  signed=false;owner=ownerA;await page.goto(origin+"/checkout");
  await google().click();await page.waitForURL(origin+"/cart");assert.equal(forbidden,0);
  // Mid-response account switch cannot display previous account's receipt.
  owner=ownerA;signed=true;flip=true;await page.goto(origin+"/checkout/return?testBatchId="+batch);
  await page.getByText("ไม่สามารถตรวจสอบรายการทดสอบนี้ได้",{exact:true}).waitFor();
  assert.equal(await page.getByText("ยอดทดสอบ ฿1123",{exact:true}).count(),0);
  flip=false;owner=ownerA;const before=receipts;await page.goto(origin+"/checkout/return?testBatchId="+batch+"&batchId="+batch);
  await page.getByText("ไม่สามารถตรวจสอบรายการทดสอบนี้ได้",{exact:true}).waitFor();assert.equal(receipts,before);
  assert.equal(forbidden,0);assert.equal(starts,2);assert(await page.locator("html").evaluate(e=>e.scrollWidth<=e.clientWidth+1));
  await ctx.close();console.log("PASS",width,"receipt readback scope, login return, cart reselection, no charge");
 }
}finally{await browser.close()}})().catch(e=>{console.error(e);process.exitCode=1});
