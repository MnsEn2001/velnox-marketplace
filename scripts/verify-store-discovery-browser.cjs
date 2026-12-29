// Isolated compiled UI regression, no live sign-in, payment or mutations.
const assert=require("node:assert/strict"),fs=require("node:fs/promises"),path=require("node:path");
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||"playwright-core");
const origin="https://velshop.pages.dev",id=n=>"43000000-0000-4000-8000-"+String(n).padStart(12,"0");
(async()=>{
 const {product:map}=await import("../platform/edge/legacy-catalog.mjs");
 const raw={shop_id:id(1),seller_id:id(2),store_name:"Fixture Store",shop_slug:"fixture",category_slug:"general",description:"Fixture only",created_at:"2026-12-25",updated_at:"2026-12-25"};
 const rows=[map({...raw,id:id(3),title:"Fixture Alpha",price_satang:59000,stock:2}),map({...raw,id:id(4),title:"Fixture Beta",price_satang:15050,stock:0}),map({...raw,id:id(5),title:"Fixture Gamma",price_satang:30000,stock:7})];
 const shop={id:id(1),sellerId:id(2),name:"Fixture Store",productCount:rows.length,cover:null,logo:null,description:"Fixture storefront",status:"active"};
 const cats=[{id:"general",slug:"general",name:"General",display_name:"General",productCount:2,children:[{id:"audio",slug:"audio",name:"Audio",display_name:"Audio",productCount:1,children:[]}]},{id:"home",slug:"home",name:"Home",display_name:"Home",productCount:1,children:[]}];
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_EXECUTABLE||undefined,args:["--no-sandbox"]});
 try{for(const width of [320,390,768,1440]){
 const ctx=await browser.newContext({viewport:{width,height:844},locale:"th-TH",serviceWorkers:"block"});let failShop=false,failCategories=false,writes=[];const errors=[];
 await ctx.route("**/*",async route=>{
  const r=route.request(),u=new URL(r.url()),p=u.pathname;
  if(![origin,"https://velnox-api.ma0979354966-js91934.workers.dev"].includes(u.origin))return route.abort();
  const json=(data,status=200)=>route.fulfill({status,headers:{"Access-Control-Allow-Origin":origin,"Access-Control-Allow-Credentials":"true"},json:status===200?{success:true,data}:{success:false,error:{code:"UNAVAILABLE"}}});
  if(p==="/api/shops/"+id(1))return failShop?json(null,503):json({shop,products:rows});
  if(p==="/api/products/catalog")return json({items:rows,total:rows.length});
  if(p.startsWith("/api/categories"))return failCategories?json(null,503):json(cats);
  if(p==="/api/shops"||p==="/api/announcements")return json([]);
  if(p==="/api/auth/refresh")return json(null,401); // guest session probe, denied; no mutation
  if(p.startsWith("/api/")){if(r.method()!=="GET")writes.push(r.method()+" "+p);return json(null,401);}
  if(u.origin!==origin)return route.abort();
  const base=path.resolve(process.env.VELNOX_SHOP_DIST||"apps/velshop/dist");let file=path.resolve(base,"."+decodeURIComponent(p));if(file!==base&&!file.startsWith(base+"/"))return route.abort();
  if(!(await fs.stat(file).catch(()=>null))?.isFile())file=path.join(base,"index.html");return route.fulfill({path:file});
 });
 const page=await ctx.newPage();page.on("pageerror",e=>errors.push(e.message));
 const overflow=async()=>assert(await page.locator("html").evaluate(e=>e.scrollWidth<=e.clientWidth+1),"overflow "+width);
 const shot=async(name)=>{if(process.env.VELNOX_DISCOVERY_SHOTS){await fs.mkdir(process.env.VELNOX_DISCOVERY_SHOTS,{recursive:true});await page.screenshot({path:path.join(process.env.VELNOX_DISCOVERY_SHOTS,name+"-"+width+".png"),fullPage:true});}};
 const cookie=page.getByRole("button",{name:/ปฏิเสธที่ไม่จำเป็น|Reject non-essential/});
 failShop=true;await page.goto(origin+"/shops/"+id(1));await page.getByRole("button",{name:/ลองใหม่|ลองอีกครั้ง|Retry/}).waitFor();if(await cookie.isVisible())await cookie.click();failShop=false;await page.getByRole("button",{name:/ลองใหม่|ลองอีกครั้ง|Retry/}).click();
 await page.getByRole("heading",{name:"Fixture Store"}).waitFor();await overflow();await shot("store");
 const shopSearch=page.getByRole("searchbox",{name:/ค้นหาสินค้าในร้าน|Search shop products/});
 const sort=page.getByRole("combobox",{name:/เรียงสินค้าในร้าน|Sort shop products/});
 const stock=page.getByRole("checkbox",{name:/มีสินค้าพร้อมส่งเท่านั้น|In stock only/});
 await shopSearch.fill("  alpha ");assert.equal(await page.getByRole("link",{name:"Fixture Beta",exact:true}).count(),0);
 await page.getByRole("button",{name:/ล้างทั้งหมด|Clear all/}).click();
 await stock.check();assert.equal(await page.getByRole("link",{name:"Fixture Beta",exact:true}).count(),0);
 await sort.selectOption("price_asc");
 const names=await page.locator('main a').filter({hasText:/^Fixture (Alpha|Gamma)$/}).allTextContents();assert.deepEqual(names,["Fixture Gamma","Fixture Alpha"]);
 assert.equal(await page.locator("main a[href*='/products/'] button").count(),0,"interactive nested link");
 await page.getByRole("button",{name:/ล้างทั้งหมด|Clear all/}).click();await page.getByRole("link",{name:"Fixture Beta",exact:true}).waitFor();
 failCategories=true;await page.goto(origin+"/categories");await page.getByRole("alert").waitFor();failCategories=false;await page.getByRole("button",{name:/ลองใหม่|ลองอีกครั้ง|Retry/}).click();
 await page.getByRole("heading",{name:"General"}).waitFor();
 const catSearch=page.getByRole("searchbox",{name:/ค้นหาหมวดหมู่|Search categories/});
 await catSearch.fill("Audio");assert.equal(await page.getByRole("heading",{name:"Home",exact:true}).count(),0);await page.getByRole("link",{name:/Audio/}).waitFor();await overflow();await shot("categories");
 await page.getByRole("link",{name:/Audio/}).click();await page.waitForURL("**/products?category=audio");await page.getByRole("link",{name:"Fixture Alpha",exact:true}).waitFor();await overflow();await shot("market");
 await page.goto(origin+"/products?sort=rating&rating=4");await page.getByRole("link",{name:"Fixture Alpha",exact:true}).waitFor();assert.equal(new URL(page.url()).searchParams.has("rating"),false);assert.equal(new URL(page.url()).searchParams.has("sort"),false);
 await page.goto(origin+"/settings");await page.getByRole("heading",{name:/บัญชีและความปลอดภัย|Account & security/}).waitFor();await overflow();await shot("settings");
 await page.goto(origin+"/help");await page.getByRole("heading",{name:/ศูนย์ช่วยเหลือ|Help Center/}).waitFor();await page.waitForFunction(()=>/ศูนย์ช่วยเหลือ|Help Center/.test(document.title));await overflow();await shot("help");
 assert.deepEqual(writes,[]);assert.deepEqual(errors,[]);await ctx.close();
 console.log("PASS storefront discovery "+width+": retry, search, stock, price sorting, navigation, categories, settings, help, no mutation or overflow");
 }}finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1});
