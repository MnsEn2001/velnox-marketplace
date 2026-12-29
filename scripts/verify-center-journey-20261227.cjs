// Compiled canonical UI, fully intercepted network. No real owner credentials, PII or writes.
const assert=require('node:assert/strict'),path=require('node:path'),fs=require('node:fs/promises');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const origin='https://velcenter.pages.dev',base=path.resolve('apps/velcenter/dist');
const id=n=>'22222222-2222-4222-8222-'+String(n).padStart(12,'0');
const actor={id:id(1),name:'Fixture operator',email:'operator@example.test',role:'owner',audience:'velcenter',method:'password+totp'};
const caps={serviceConfigured:true,staffLogin:true,identityScope:'primary_marketplace',primaryOverview:true,customerSupport:true,orderSupport:true};
const counters={scope:'primary_marketplace',buyerCount:8,sellerCount:2,verifiedSellerCount:1,pendingSellerCount:1,shopCount:2,activeShopCount:1,productCount:6,draftProductCount:1,pendingProductCount:1,publishedProductCount:4,orderCount:0,paidOrderCount:0,excludedProductCount:3,sandboxOrderCount:2,sandboxPaidOrderCount:1,unclassifiedOrderCount:4,testPurchaseCount:5,testPaidPurchaseCount:3};
const day='2026-12-24T00:00:00Z',day2='2026-12-25T00:00:00Z';
const fixtureTickets=[{id:id(11),category:'account',state:'open',description:'Fixture support issue A',response:null,createdAt:day,updatedAt:day},{id:id(12),category:'payment',state:'acknowledged',description:'Fixture support issue B',response:'Fixture acknowledgement',createdAt:day,updatedAt:day2},{id:id(13),category:'delivery',state:'closed',description:'Fixture support issue C',response:'Fixture resolved',createdAt:day,updatedAt:day2},{id:id(14),category:'other',state:'withdrawn',description:'Fixture support issue D',response:null,createdAt:day,updatedAt:day2}];
const orders=[{id:id(21),orderId:id(31),shopId:id(41),orderNumber:'VX-ALPHA-01',shopName:'North Fixture Shop',kind:'cancel',reason:'changed_mind',status:'requested',createdAt:day,updatedAt:day2},{id:id(22),orderId:id(32),shopId:id(42),orderNumber:'VX-BETA-02',shopName:'South Fixture Shop',kind:'return',reason:'damaged',status:'acknowledged',createdAt:day,updatedAt:day2},{id:id(23),orderId:id(33),shopId:id(43),orderNumber:'VX-GAMMA-03',shopName:'Test Store',kind:'return',reason:'other',status:'withdrawn',createdAt:day,updatedAt:day2}];
(async()=>{const browser=await chromium.launch({executablePath:process.env.CHROMIUM_EXECUTABLE||undefined,args:['--no-sandbox']});try{
 for(const width of [320,390,768,1440]){
 const ctx=await browser.newContext({viewport:{width,height:900},serviceWorkers:'block'});
 let role='owner',permit={...caps},tickets=fixtureTickets.map(t=>({...t})),failNextOrder=false,orderActor=actor.id,orderRows=orders.map(row=>({...row})),failNextClose=false;
 const reads=[],actions=[],unexpected=[];
 await ctx.route('**/*',async route=>{
  const req=route.request(),url=new URL(req.url()),p=url.pathname;
  if(url.origin!==origin)return route.abort();
  const json=(data,status=200)=>route.fulfill({status,json:status===200?{success:true,data}:{success:false,error:{code:'UNAUTHORIZED'}}});
  if(p==='/api/center-qa/status')return json(permit);
  if(p==='/api/center-qa/me')return json({user:{...actor,role}});
  if(p.startsWith('/api/center-qa/')){
   assert.equal(req.headers()['x-velnox-center-actor'],actor.id);
   if(role!=='owner')return json(null,403);
   reads.push(p);
   if(p==='/api/center-qa/overview')return json(counters);
   if(p==='/api/center-qa/customer-support')return json({scope:'primary_marketplace',actorId:actor.id,items:tickets.map(({description,response,...summary})=>summary)});
   if(p==='/api/center-qa/customer-support/action'){
    const b=req.postDataJSON();actions.push(b);const t=tickets.find(t=>t.id===b.ticketId);assert(t);
    if(b.action==='close'&&failNextClose){failNextClose=false;return json(null,503);}
    if(b.action==='acknowledge'||b.action==='close'){t.state=b.action==='close'?'closed':'acknowledged';t.response=b.response;t.updatedAt=day2;}
    else assert.equal(b.action,'detail');return json({scope:'primary_marketplace',actorId:actor.id,ticket:t});
   }
   if(p==='/api/center-qa/order-support'){if(failNextOrder){failNextOrder=false;return json(null,503);}return json({scope:'primary_marketplace',actorId:orderActor,hasMore:false,items:orderRows});}
   unexpected.push(p);return json(null,404);
  }
  if(p.startsWith('/api/'))return json(null,404);
  let f=path.resolve(base,'.'+decodeURIComponent(url.pathname));if(f!==base&&!f.startsWith(base+'/'))return route.abort();
  if(!(await fs.stat(f).catch(()=>null))?.isFile())f=path.join(base,'index.html');return route.fulfill({path:f});
 });
 const page=await ctx.newPage();const overflow=async()=>assert(await page.locator('html').evaluate(e=>e.scrollWidth<=e.clientWidth+1),'overflow '+width);
 await page.goto(origin+'/auth');
 const overview=page.getByRole('region',{name:/ภาพรวมฐานข้อมูลตลาด|Marketplace overview/});await overview.locator('dd').first().waitFor();
 assert.deepEqual(reads,['/api/center-qa/overview']);
 const launch=page.getByRole('button',{name:/ค้นหาเมนูจัดการ|Search management pages/});await launch.click();
 const dialog=page.getByRole('dialog');const query=dialog.getByRole('textbox',{name:/พิมพ์ชื่อเมนู|Type a page name/});await query.waitFor();
 assert.equal(await dialog.locator('ul button').count(),3);
 await query.fill('Carrier tariffs');await dialog.getByRole('status').waitFor();assert.equal(await dialog.locator('ul button').count(),0);
 assert.deepEqual(reads,['/api/center-qa/overview'],'page finder must not query records');
 await query.fill('Customer support');await query.press('Enter');
 const support=page.getByRole('region',{name:/คำร้องฝ่ายช่วยเหลือ|Customer support tickets/});await support.getByRole('button',{name:/บัญชี.*ส่งคำร้องแล้ว|Account.*Submitted/}).waitFor();
 assert.equal(new URL(page.url()).searchParams.get('tab'),'customer-support');
 assert.equal(actions.length,0,'summary list must not prefetch details');
 const search=support.getByRole('searchbox');await search.fill('Payment');assert.equal(await support.locator('li button').count(),1);await search.fill('');
 await support.getByRole('button',{name:/รอรับเรื่อง|Awaiting response/}).click();assert.equal(await support.locator('li button').count(),1);
 await support.getByRole('combobox',{name:/ประเภทคำร้อง|Ticket category/}).selectOption('payment');await support.getByText(/ไม่พบคำร้อง|No matching tickets/).waitFor();
 await support.getByRole('button',{name:/ล้างตัวกรอง|Clear filters/}).click();assert.equal(await support.locator('li button').count(),4);
 await support.getByRole('button',{name:/บัญชี.*ส่งคำร้องแล้ว|Account.*Submitted/}).click();await support.getByText('Fixture support issue A',{exact:true}).waitFor();
 assert.deepEqual(actions[0],{action:'detail',ticketId:id(11)});
 await support.locator('#operator-support-response').fill('Fixture acknowledgment');await support.getByRole('button',{name:/รับทราบและตอบ|Acknowledge and reply/}).click();await support.getByText('Fixture acknowledgment',{exact:true}).waitFor();await support.getByRole('button',{name:/รับทราบและตอบ|Acknowledge and reply/}).waitFor({state:'detached'});
 assert.deepEqual(actions[1],{action:'acknowledge',ticketId:id(11),response:'Fixture acknowledgment'});
 await support.locator('#operator-support-response').fill('Fixture close');await support.getByRole('button',{name:/ตอบและปิดคำร้อง|Reply and close/}).click();const closeDialog=page.getByRole('alertdialog');await closeDialog.getByText('Fixture close',{exact:true}).waitFor();
 await closeDialog.getByRole('button',{name:/กลับไปแก้ไข|Keep editing/}).click();assert.equal(actions.length,2,'cancel closure never mutates');assert.equal(await support.locator('#operator-support-response').inputValue(),'Fixture close');
 await support.getByRole('button',{name:/ตอบและปิดคำร้อง|Reply and close/}).click();await closeDialog.getByRole('button',{name:/ยืนยันส่งและปิด|Confirm reply and close/}).click();await support.locator('#operator-support-response').waitFor({state:'detached'});await support.getByText('Fixture close',{exact:true}).waitFor();
 assert.deepEqual(actions[2],{action:'close',ticketId:id(11),response:'Fixture close'});
 if(process.env.VELNOX_UI_EVIDENCE)await page.screenshot({path:path.join(process.env.VELNOX_UI_EVIDENCE,'center-support-'+width+'.png'),fullPage:true});await overflow();
 for(let n=0;n<28;n++)tickets.push({id:id(100+n),category:'shopping',state:n%2===0?'open':'closed',description:'Fixture additional support row '+n,response:n%2===0?null:'Fixture done',createdAt:day,updatedAt:day2});
 await support.getByRole('button',{name:/รีเฟรชคำร้อง|Refresh tickets/}).click();await support.getByRole('combobox',{name:/รายการต่อหน้า|Rows per page/}).waitFor();
 await support.getByRole('combobox',{name:/รายการต่อหน้า|Rows per page/}).selectOption('10');assert.equal(await support.locator('li button').count(),10);
 await support.getByRole('combobox',{name:/เรียงรายการ|Sort queue/}).selectOption('priority');assert.match(await support.locator('li button').first().innerText(),/ส่งคำร้องแล้ว|Submitted/);
 const supportReads=reads.length;await support.getByRole('button',{name:/หน้าถัดไป|Next page/}).click();assert.equal(await support.locator('li button').count(),10);assert.equal(reads.length,supportReads,'paging loaded tickets must not fetch private data');assert.equal(actions.length,3,'paging is read only');
 await support.getByRole('searchbox').fill('Payment');assert.equal(await support.locator('li button').count(),1);assert(await support.getByRole('button',{name:/หน้าก่อนหน้า|Previous page/}).isDisabled());
 await overflow();
 await page.keyboard.press('Control+k');await dialog.waitFor();await query.fill('Order support');await dialog.locator('ul button').first().click();
 const orderRegion=page.getByRole('region',{name:/คำขอหลังการขาย|Order support requests/});await orderRegion.getByText('VX-ALPHA-01',{exact:true}).waitFor();assert.equal(new URL(page.url()).searchParams.get('tab'),'order-support');
 await orderRegion.getByRole('combobox',{name:/ประเภทคำขอ|Request type/}).selectOption('return');assert.equal(await orderRegion.locator('li button').count(),2);
 await orderRegion.getByRole('searchbox').fill('South Fixture');assert.equal(await orderRegion.locator('li button').count(),1);
 await orderRegion.getByRole('button',{name:/VX-BETA-02/}).click();await orderRegion.getByRole('heading',{name:/รายละเอียดคำขอ|Request details/}).waitFor();
 assert.equal(await orderRegion.locator('dd').count(),7);assert.equal(actions.length,3,'order support strictly read-only');
 if(process.env.VELNOX_UI_EVIDENCE)await page.screenshot({path:path.join(process.env.VELNOX_UI_EVIDENCE,'center-order-support-'+width+'.png'),fullPage:true});await overflow();
 await orderRegion.getByRole('button',{name:/ปิดรายละเอียดคำขอ|Close request details/}).click();assert.equal(await orderRegion.locator('dd').count(),0);
 failNextOrder=true;await orderRegion.getByRole('button',{name:/รีเฟรชคำขอ|Refresh requests/}).click();await orderRegion.getByRole('alert').waitFor();
 orderActor=id(99);await orderRegion.getByRole('button',{name:/รีเฟรชคำขอ|Refresh requests/}).click();await orderRegion.getByRole('alert').waitFor();assert.equal(await orderRegion.locator('li button').count(),0);
 orderActor=actor.id;await orderRegion.getByRole('button',{name:/รีเฟรชคำขอ|Refresh requests/}).click();await orderRegion.getByText('VX-BETA-02',{exact:true}).waitFor();
 for(let n=0;n<28;n++)orderRows.push({id:id(200+n),orderId:id(300+n),shopId:id(400+n),orderNumber:'VX-EXTRA-'+n,shopName:'Fixture retail',kind:'cancel',reason:'other',status:n%2===0?'requested':'withdrawn',createdAt:day,updatedAt:day2});
 await orderRegion.getByRole('button',{name:/รีเฟรชคำขอ|Refresh requests/}).click();await orderRegion.getByRole('combobox',{name:/รายการต่อหน้า|Rows per page/}).waitFor();
 await orderRegion.getByRole('button',{name:/ล้างตัวกรอง|Clear filters/}).click();await orderRegion.getByRole('combobox',{name:/รายการต่อหน้า|Rows per page/}).selectOption('10');assert.equal(await orderRegion.locator('li button').count(),10);
 await orderRegion.getByRole('combobox',{name:/เรียงรายการ|Sort queue/}).selectOption('priority');assert.equal(await orderRegion.locator('li button').first().getByText(/รอร้านรับทราบ|Awaiting seller/).count(),1);
 const orderReads=reads.length;await orderRegion.getByRole('button',{name:/หน้าถัดไป|Next page/}).click();assert.equal(reads.length,orderReads);assert.equal(await orderRegion.locator('li button').count(),10);assert.equal(actions.length,3);
 await orderRegion.getByRole('searchbox').fill('VX-ALPHA');assert.equal(await orderRegion.locator('li button').count(),1);assert(await orderRegion.getByRole('button',{name:/หน้าก่อนหน้า|Previous page/}).isDisabled());
 await overflow();
 await launch.click();await query.waitFor();await query.fill('Customer support');await query.press('Enter');
 await support.getByRole('button',{name:/การซื้อสินค้า.*ส่งคำร้องแล้ว|Shopping.*Submitted/}).first().click();await support.locator('#operator-support-response').fill('Fixture closure with ambiguous result');
 failNextClose=true;await support.getByRole('button',{name:/ตอบและปิดคำร้อง|Reply and close/}).click();await page.getByRole('alertdialog').getByRole('button',{name:/ยืนยันส่งและปิด|Confirm reply and close/}).click();
 await support.getByRole('alert').getByText(/ยังยืนยันผลการตอบไม่ได้|Reply outcome could not be verified/).waitFor();assert.equal(await support.locator('li button').count(),0,'uncertain write must clear stale queue');assert.equal(await support.locator('#operator-support-response').count(),0);assert.equal(actions.filter(a=>a.action==='close').length,2,'write is never automatically retried');
 await support.getByRole('button',{name:/รีเฟรชคำร้อง|Refresh tickets/}).click();await support.getByRole('button',{name:/การซื้อสินค้า.*ส่งคำร้องแล้ว|Shopping.*Submitted/}).first().waitFor();
 await launch.click();await query.waitFor();await page.keyboard.press('Escape');await dialog.waitFor({state:'hidden'});assert(await launch.evaluate(n=>document.activeElement===n));
 role='center_staff';await page.evaluate(()=>window.dispatchEvent(new Event('focus')));await page.getByRole('button',{name:/^เข้าสู่ระบบ$|^Sign in$/}).waitFor();assert.equal(await launch.count(),0);assert.equal(await orderRegion.count(),0);assert.equal(await support.count(),0);
 assert.deepEqual(unexpected,[]);await overflow();await ctx.close();
 console.log('PASS Center '+width+': scoped page finder, compound filters, guarded ticket closure and cancellation, local priority sorting/pagination, read-only after-sales detail, retry, wrong actor fail-closed, revoked role clears data, no overflow');
 }
 }finally{await browser.close();}})().catch(e=>{console.error(e);process.exitCode=1;});
