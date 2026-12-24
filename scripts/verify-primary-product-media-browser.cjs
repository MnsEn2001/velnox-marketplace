const {chromium}=require(process.env.VELNOX_PLAYWRIGHT_MODULE||'playwright-core');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const root=path.resolve(__dirname,'..'),dist=path.join(root,'apps/velseller/dist');
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAMAAAACCAIAAAASFvFNAAAAFUlEQVR4nGMMqFjAwMDAwMDAxAADABk8AWwyUid+AAAAAElFTkSuQmCC','base64');
const shop='11111111-1111-4111-8111-111111111111',id='22222222-2222-4222-8222-222222222222',cat='33333333-3333-4333-8333-333333333333',ids=['44444444-4444-4444-8444-444444444444','55555555-5555-4555-8555-555555555555'];
const product={id,shopId:shop,name:'Fixture Product',description:'Fixture only',categoryId:cat,categorySlug:'fixture',status:'draft',currency:'THB',price:100,originalPrice:null,inventory:{quantity:5,reservedQuantity:0,available:5}};
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.VELNOX_CHROMIUM||'/usr/bin/chromium',headless:true,args:['--no-sandbox','--disable-dev-shm-usage']});
 try{
 for(const width of [320,390,768,1440]){
  const context=await browser.newContext({viewport:{width,height:820},locale:'th-TH'});
  let rows=[],writes=0,uploads=0,closed=false;
  const errors=[];
  await context.route('**/*',async route=>{
   const r=route.request(),u=new URL(r.url()),p=u.pathname;
   if(u.origin!=='https://velseller.pages.dev')return route.abort();
   const respond=(data,status=200)=>route.fulfill({status,contentType:'application/json',body:JSON.stringify({success:true,data})});
   if(p.startsWith('/api/')){
    if(p.endsWith('/me'))return respond({accountType:'marketplace',shop:{id:shop,name:'Fixture Shop',status:'active',verificationStatus:'verified'},balance:null});
    if(p.endsWith('/products'))return respond([{...product,status:closed?'published':'draft'}]);
    if(p.endsWith('/categories'))return respond([{id:cat,name:'Fixture',nameTh:'ทดสอบ',slug:'fixture'}]);
    if(p.endsWith('/media')){
     assert.equal(r.headers()['x-velnox-media-shop'],shop);
     if(r.method()==='POST'){assert.equal(r.headers()['content-type'],'image/png');assert.deepEqual(r.postDataBuffer(),png);const asset=ids[uploads++];writes++;rows.push({id:asset,contentType:'image/png',sizeBytes:png.length,isPrimary:rows.length===0});}
     return respond({items:rows},r.method()==='POST'?201:200);
    }
    if(p.includes('/media/')){
     assert.equal(r.headers()['x-velnox-media-shop'],shop);
     const asset=p.split('/media/')[1].split('/')[0];
     if(p.endsWith('/primary')){writes++;rows=rows.map(x=>({...x,isPrimary:x.id===asset})).sort((a,b)=>Number(b.isPrimary)-Number(a.isPrimary));return respond({items:rows});}
     if(r.method()==='DELETE'){writes++;rows=rows.filter(x=>x.id!==asset).map((x,i)=>({...x,isPrimary:i===0}));return respond({items:rows});}
     return route.fulfill({status:200,headers:{'Content-Type':'image/png','Content-Length':String(png.length),'Cache-Control':'no-store'},body:png});
    }
    return route.fulfill({status:503,contentType:'application/json',body:JSON.stringify({success:false,error:{code:'UNAVAILABLE'}})});
   }
   const file=path.join(dist,p.startsWith('/assets/')?p:'index.html');
   if(p.startsWith('/assets/')&&fs.existsSync(file))return route.fulfill({path:file});
   if(p==='/seller/shop'||p==='/')return route.fulfill({path:path.join(dist,'index.html')});
   return route.fulfill({status:404,body:''});
  });
  const page=await context.newPage();
  page.on('pageerror',e=>errors.push(e.message));
  await page.goto('https://velseller.pages.dev/seller/shop');
  const gallery=page.getByRole('button',{name:/รูปสินค้า|^Images$/}).first();
  await gallery.waitFor();await gallery.click();
  const dialog=page.getByRole('dialog');
  await dialog.getByText(/ยังไม่มีรูปสินค้า|No product images yet/).waitFor();
  const upload=dialog.getByRole('button',{name:/อัปโหลดรูป|Upload image/});
  for(let i=0;i<2;i++){
   await dialog.locator('input[type=file]').setInputFiles({name:'fixture.png',mimeType:'image/png',buffer:png});
   await upload.click();
   await dialog.getByText(new RegExp('(รูปทั้งหมด|Total images): '+(i+1))).waitFor();
   await page.waitForFunction(n=>document.querySelectorAll('img[src^="blob:"]').length===n,i+1);
  }
  await dialog.getByRole('button',{name:/ตั้งรูปหลัก|Set primary/}).click();
  await page.waitForFunction(()=>document.querySelectorAll('img[src^="blob:"]').length===2);
  await dialog.getByRole('button',{name:/นำออก|^Remove$/}).first().click();
  await dialog.getByRole('button',{name:/^ยืนยัน$|^Confirm$/}).click();
  await dialog.getByText(/(รูปทั้งหมด|Total images): 1/).waitFor();
  assert.equal(writes,4);assert.equal(rows.length,1);assert.equal(rows[0].isPrimary,true);
  await dialog.getByRole('button',{name:/^ปิด$|^Close$/}).last().click();
  closed=true;await gallery.click();await dialog.getByText(/(รูปทั้งหมด|Total images): 1/).waitFor();
  assert.equal(await dialog.locator('input[type=file]').count(),0);
  assert(await dialog.getByRole('button',{name:/นำออก|^Remove$/}).isDisabled());
  assert.equal(errors.length,0,JSON.stringify(errors));
  const noOverflow=await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth);
  assert(noOverflow);
  console.log('PASS actual built seller page fixture viewport '+width+': select gallery, upload 2 PNGs, preview, primary, detach, published read-only');
  await context.close();
 }
 const buyer=await browser.newContext({viewport:{width:390,height:820},locale:'th-TH'});
 const {product:mapProduct}=await import('../platform/edge/legacy-catalog.mjs');
 const published=mapProduct({id,title:'Fixture Published Product',shop_id:shop,seller_id:shop,store_name:'Fixture Shop',shop_slug:'fixture',category_slug:'general',description:'Fixture only',price_satang:10000,original_price:null,stock:5,rating:0,review_count:0,created_at:'2026-01-01',updated_at:'2026-01-01',image_media_ids:[ids[0]]},[],true);
 const buyerDist=path.join(root,'apps/velshop/dist');
 await buyer.route('**/*',async route=>{
   const r=route.request(),u=new URL(r.url()),p=u.pathname;
   if(!['https://velshop.pages.dev','https://velnox-api.ma0979354966-js91934.workers.dev'].includes(u.origin))return route.abort();
   if(p==='/api/product-media/'+ids[0])return route.fulfill({status:200,headers:{'Content-Type':'image/png','Content-Length':String(png.length),'Cache-Control':'no-store'},body:png});
   if(p.startsWith('/api/')){
      let data;
      if(p==='/api/products/catalog')data={items:[published],total:1};
      else if(p==='/api/products/'+id)data=published;
      else if(p.startsWith('/api/categories')||p==='/api/shops')data=[];
      else return route.fulfill({status:401,contentType:'application/json',body:JSON.stringify({success:false,error:{code:'UNAUTHORIZED'}})});
      return route.fulfill({status:200,headers:{'Content-Type':'application/json','Access-Control-Allow-Origin':'https://velshop.pages.dev','Access-Control-Allow-Credentials':'true'},body:JSON.stringify({success:true,data})});
   }
   if(u.origin!=='https://velshop.pages.dev')return route.abort();
   const f=path.join(buyerDist,p.startsWith('/assets/')?p:'index.html');
   if(p.startsWith('/assets/')&&fs.existsSync(f))return route.fulfill({path:f});
   if(p==='/products'||p==='/products/'+id)return route.fulfill({path:path.join(buyerDist,'index.html')});
   return route.fulfill({status:404,body:''});
 });
 const page=await buyer.newPage();
 await page.goto('https://velshop.pages.dev/products');
 const image=page.locator('img[src="https://velshop.pages.dev/api/product-media/'+ids[0]+'"]').first();
 await image.waitFor();await page.waitForFunction(src=>Array.from(document.images).some(i=>i.src===src&&i.complete&&i.naturalWidth>0),'https://velshop.pages.dev/api/product-media/'+ids[0]);
 assert(await page.getByText('Fixture Published Product',{exact:true}).first().isVisible());
 await image.click();await page.waitForURL('**/products/'+id);
 await page.waitForFunction(src=>Array.from(document.images).some(i=>i.src===src&&i.complete&&i.naturalWidth>0),'https://velshop.pages.dev/api/product-media/'+ids[0]);
 console.log('PASS built buyer page fixture: approved catalog image pixels visible on product grid and product detail');
 await buyer.close();
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1});
