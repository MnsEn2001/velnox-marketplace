// Tests built VelShop via synthetic, intercepted reads. No live account, no writes.
const assert=require("node:assert/strict"),fs=require("node:fs/promises"),path=require("node:path");
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||"playwright-core");
const origin="https://velshop.pages.dev",id=n=>"42000000-0000-4000-8000-"+String(n).padStart(12,"0"),buyer=id(1),other=id(2),shop=id(3),prefix="/api/auth/provisional/commerce";
(async()=>{
 const {product:map,parseLegacy}=await import("../platform/edge/legacy-catalog.mjs");
 const rows=Array.from({length:30},(_,n)=>map({id:id(100+n),title:"Fixture product "+(n+1),shop_id:shop,seller_id:shop,store_name:"Fixture Shop",shop_slug:"fixture",category_slug:"general",description:"Fixture only",price_satang:(n+1)*2000,stock:5,rating:0,review_count:0,created_at:"2026-12-24",updated_at:"2026-12-24"}));
 const makeOrder=(n,status,productName)=>({id:id(n),shopId:shop,shopName:"Fixture shop",orderNumber:"Fixture order "+n,status,paymentStatus:status==="pending_payment"?"unpaid":"paid",paymentEnvironment:"stripe_sandbox",currency:"THB",createdAt:"2026-12-24T15:00:00Z",carrierName:"Fixture courier",serviceName:"Standard",totalSatang:13000,shippingSatang:3000,discountSatang:0,items:[{id:id(n+50),productId:id(110),productName,variantName:null,quantity:1,unitPriceSatang:10000,subtotalSatang:10000,imageUrl:null}]});
 const pending=makeOrder(10,"pending_payment","Awaiting fixture product"),paid=makeOrder(11,"paid","Packed fixture product"),shipped=makeOrder(12,"shipped","Shipping fixture product"),delivered=makeOrder(13,"delivered","Delivered fixture product");
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_EXECUTABLE||undefined,args:["--no-sandbox"]});
 try{for(const width of [320,390,768,1440]){
  const ctx=await browser.newContext({viewport:{width,height:844},locale:"th-TH",serviceWorkers:"block"});
  let writes=0,wrongOwner=false,catalogRequests=[],orderRequests=0;
  await ctx.route("**/*",async route=>{
   const r=route.request(),u=new URL(r.url()),p=u.pathname;
   if(![origin,"https://velnox-api.ma0979354966-js91934.workers.dev"].includes(u.origin))return route.abort();
   const json=(data,status=200)=>route.fulfill({status,headers:{"Access-Control-Allow-Origin":origin,"Access-Control-Allow-Credentials":"true"},json:status===200?{success:true,data}:{success:false,error:{code:"FORBIDDEN"}}});
   if(p.startsWith("/api/")&&r.method()!=="GET"){writes++;return json(null,403);}
   if(p==="/api/auth/provisional/me")return json({user:{accountType:"marketplace",accountId:buyer,name:"Fixture buyer",email:"fixture@example.invalid",emailVerified:false,scope:"provisional-browse"}});
   if(p==="/api/auth/provisional/status")return json({enabled:true,accountType:"marketplace",turnstileRequired:true});
   if(p===prefix+"/profile")return json({id:buyer,name:"Fixture buyer",email:"fixture@example.invalid",phone:null,avatarUrl:null,coverUrl:null,memberSince:1798000000000,emailVerified:false});
   if(p===prefix+"/orders"){
    orderRequests++;assert.equal(r.headers()["x-velnox-order-owner"],buyer);
    const more=u.searchParams.has("cursor");
    return json({owner:wrongOwner?other:buyer,items:more?[delivered]:[pending,paid,shipped],nextCursor:more?null:shipped.id});
   }
   if(p===prefix+"/orders/"+shipped.id)return json({owner:buyer,order:shipped});
   if(p==="/api/products/catalog"){
    catalogRequests.push(u.searchParams);
    const q=parseLegacy(u.searchParams);
    const min=Number(u.searchParams.get("minPrice")||0),max=Number(u.searchParams.get("maxPrice")||1e9);
    const list=rows.filter(x=>x.price>=min&&x.price<=max);
    return json({items:list.slice(q.offset||0,(q.offset||0)+(q.limit||24)),total:list.length});
   }
   if(p.startsWith("/api/categories"))return json([{id:"general",slug:"general",name:"General",display_name:"General",parentId:null,level:1,productCount:30,children:[]}]);
   if(p==="/api/shops"||p==="/api/announcements")return json([]);
   if(p.startsWith("/api/"))return json(null,404);
   if(u.origin!==origin)return route.abort();
   const base=path.resolve("apps/velshop/dist");let f=path.resolve(base,"."+decodeURIComponent(p));if(f!==base&&!f.startsWith(base+"/"))return route.abort();
   if(!(await fs.stat(f).catch(()=>null))?.isFile())f=path.join(base,"index.html");return route.fulfill({path:f});
  });
  const page=await ctx.newPage();
  const overflow=async()=>assert(await page.locator("html").evaluate(e=>e.scrollWidth<=e.clientWidth+1),"overflow "+width+" "+page.url());
  await page.goto(origin+"/profile");await page.getByRole("heading",{name:/บัญชีของฉัน|My account/}).waitFor();
  await page.locator('a[href="/orders?status=shipped"]').waitFor();
  const reject=page.getByRole("button",{name:/ปฏิเสธที่ไม่จำเป็น|Reject non-essential/});if(await reject.count())await reject.click();
  await page.locator('a[href="/orders?status=shipped"]').click();
  await page.getByText(shipped.items[0].productName,{exact:true}).waitFor();
  assert.equal(await page.getByText(pending.items[0].productName,{exact:true}).count(),0);
  assert.equal(await page.getByText(paid.items[0].productName,{exact:true}).count(),0);
  await page.getByRole("button",{name:/โหลดเพิ่ม|Load more/}).click();
  await page.getByRole("button",{name:/ได้รับแล้ว|สำเร็จ|เสร็จสิ้น|Completed/}).filter({has:page.locator("svg")}).click();
  await page.getByText(delivered.items[0].productName,{exact:true}).waitFor();
  assert.equal(await page.getByText(shipped.items[0].productName,{exact:true}).count(),0);
  await page.getByRole("searchbox",{name:/ค้นหาคำสั่งซื้อ|Search orders/}).fill("not a match");
  await page.getByRole("heading",{name:/ไม่พบคำสั่งซื้อ|No matching/}).waitFor();
  await page.getByRole("searchbox",{name:/ค้นหาคำสั่งซื้อ|Search orders/}).fill("");
  await page.getByText(delivered.items[0].productName,{exact:true}).waitFor();
  await overflow();
  if(process.env.VELNOX_UI_EVIDENCE)await page.screenshot({path:path.join(process.env.VELNOX_UI_EVIDENCE,"shop-orders-"+width+".png")});
  wrongOwner=true;await page.getByRole("button",{name:/รีเฟรช|Refresh/}).click();await page.getByRole("alert").filter({hasText:/ยังไม่สามารถโหลดข้อมูลได้|Data unavailable/}).waitFor();
  assert.equal(await page.getByText(delivered.items[0].productName,{exact:true}).count(),0);
  wrongOwner=false;
  if(width<1024){
   await page.getByRole("button",{name:/เมนูทั้งหมด|All menus/}).click();
   const menu=page.getByRole("dialog");await menu.waitFor();
   assert(await menu.locator('a[href="/chat"]').isVisible());
   const box=await menu.locator('a[href="/chat"]').boundingBox();assert(box.height>=44);
   await menu.locator('a[href="/products"]').click();await page.waitForURL(origin+"/products");
  } else {await page.locator('header nav a[href="/products"]').click();await page.waitForURL(origin+"/products");}
  await page.getByRole("link",{name:/Fixture product 1/}).first().waitFor();
  await page.getByRole("button",{name:/หน้าถัดไป|Next page/}).click();
  await page.getByRole("link",{name:/Fixture product 25/}).first().waitFor();assert(catalogRequests.some(q=>q.get("offset")==="24"));
  if(width<1024){await page.getByRole("button",{name:/ตัวกรอง|Filters/}).click();}
  const filter=page.getByRole("button",{name:/฿200.*฿500|200.*500/});
  await filter.filter({visible:true}).first().click();
  await page.waitForURL(u=>u.searchParams.get("min")==="200"&&u.searchParams.get("max")==="500");
  assert(catalogRequests.some(q=>q.get("minPrice")==="200"&&q.get("maxPrice")==="500")||await page.waitForRequest(r=>{const u=new URL(r.url());return u.searchParams.get("minPrice")==="200"&&u.searchParams.get("maxPrice")==="500";}));
  if(width<1024){await page.getByRole("button",{name:/ใช้ตัวกรอง|แสดงผล|Apply/}).click();}
  await overflow();
  await page.goto(origin+"/");await page.locator('nav a[href="/products?sale=1"]').waitFor();await page.locator('nav a[href="/products?sale=1"]').click();await page.waitForURL(u=>u.searchParams.get("sale")==="1");
  await overflow();assert.equal(writes,0);assert(orderRequests>=3);
  console.log("PASS shop workspace "+width+" profile status deep link, real paginated order filters/search, owner mismatch clears data, navigation, catalog pagination/price range/sale, responsive");
  await ctx.close();
 }}finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
