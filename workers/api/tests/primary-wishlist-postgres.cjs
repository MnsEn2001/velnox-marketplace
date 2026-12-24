const assert=require('node:assert/strict'),{readdirSync,readFileSync}=require('node:fs'),{randomUUID,createHash}=require('node:crypto');
const {Pool}=require(process.env.VELNOX_QA_PG_MODULE);
const {createPrimaryWishlistRoutes}=require(process.env.VELNOX_QA_WISHLIST_BUNDLE);
assert.equal(process.env.VELNOX_QA_DISPOSABLE_CLUSTER,'1');
const opts={host:'127.0.0.1',port:Number(process.env.VELNOX_QA_LOCAL_PG_PORT),database:'postgres'};
const owner=new Pool({...opts,user:'velnox_qa'});let scoped,reader;
const hash='$velnox-bcrypt12-hmac-v1$$2a$12$'+'a'.repeat(53),digest=raw=>createHash('sha256').update(raw).digest('hex');
(async()=>{try{
 const dir=process.env.MIGRATION_DIR||'database/clean-migrations';
 assert(['database/clean-migrations','workers/api/migrations'].includes(dir));
 for(const f of readdirSync(dir).filter(x=>x.endsWith('.sql')).sort())await owner.query(readFileSync(dir+'/'+f,'utf8'));
 await owner.query(`CREATE ROLE velnox_primary_buyer_wishlist_runtime LOGIN NOINHERIT;
 GRANT USAGE ON SCHEMA velnox_marketplace_auth TO velnox_primary_buyer_wishlist_runtime;
 GRANT EXECUTE ON FUNCTION velnox_marketplace_auth.primary_wishlist_list(text,text,uuid,uuid),velnox_marketplace_auth.primary_wishlist_status(text,text,uuid,uuid),velnox_marketplace_auth.primary_wishlist_set(text,text,uuid,uuid,boolean) TO velnox_primary_buyer_wishlist_runtime;`);
 scoped=new Pool({...opts,user:'velnox_primary_buyer_wishlist_runtime'});
 await owner.query("CREATE ROLE velnox_primary_buyer_wishlist_reader LOGIN NOINHERIT; GRANT USAGE ON SCHEMA velnox_marketplace_auth TO velnox_primary_buyer_wishlist_reader; GRANT EXECUTE ON FUNCTION velnox_marketplace_auth.primary_wishlist_list(text,text,uuid,uuid),velnox_marketplace_auth.primary_wishlist_status(text,text,uuid,uuid) TO velnox_primary_buyer_wishlist_reader");
 reader=new Pool({...opts,user:'velnox_primary_buyer_wishlist_reader'});
 const q=async(db,sql,args=[]) => (await db.query(sql,args)).rows[0]?.value;
 async function person(label,raw){
  const id=await q(owner,"SELECT velnox_marketplace_auth.register_buyer($1,$2,$3) value",['wishlist-'+label+'@velnox-local.example-fixture.net','Local '+label,hash]);
  assert(await q(owner,"SELECT velnox_marketplace_auth.issue_session($1,$2,$3,'web') value",[id,hash,digest(raw)]));return id;
 }
 const a='a'.repeat(64),b='b'.repeat(64),seller='c'.repeat(64),mobile='d'.repeat(64),otherSeller='e'.repeat(64);
 const aId=await person('a',a),bId=await person('b',b),sellerId=await person('seller',seller);
 assert(await q(owner,"SELECT velnox_marketplace_auth.issue_session($1,$2,$3,'mobile') value",[aId,hash,digest(mobile)]));
 await q(owner,"SELECT velnox_marketplace_auth.enroll_shop($1,'Fixture verified shop') value",[digest(seller)]);
 const shop=await q(owner,"SELECT sh.id value FROM shops sh JOIN sellers se ON se.id=sh.seller_id WHERE se.user_id=$1",[sellerId]);
 await owner.query("UPDATE sellers SET verification_status='verified' WHERE user_id=$1",[sellerId]);
 await owner.query("UPDATE shops SET status='active' WHERE id=$1",[shop]);
 const category=await q(owner,"INSERT INTO categories(name,slug,level,is_active) VALUES('Fixture','wishlist-fixture',1,true) RETURNING id value");
 async function product(status='published'){return q(owner,"INSERT INTO products(shop_id,category_id,name,slug,price,total_quantity,status) VALUES($1,$2,'Fixture public item',$3,12300,4,$4) RETURNING id value",[shop,category,randomUUID(),status]);}
 const first=await product(),draft=await product('draft'),second=await product();
 const imageId=randomUUID(),foreignId=randomUUID();
 for(const [asset,assetOwner] of [[imageId,sellerId],[foreignId,bId]]){
  await owner.query("INSERT INTO public.owned_private_media(id,owner_id,purpose,target_id,object_key,content_type,size_bytes,state) VALUES($1,$2,'product_image',$3,$4,'image/png',100,'ready')",[asset,assetOwner,first,`private/v1/${assetOwner}/${asset}.png`]);
  await owner.query("INSERT INTO velnox_marketplace_auth.seller_product_media_reservations(product_id,asset_id) VALUES($1,$2)",[first,asset]);
  await owner.query("INSERT INTO velnox_marketplace_auth.seller_product_media_attachments(product_id,asset_id,is_primary) VALUES($1,$2,$3)",[first,asset,asset===imageId]);
 }
 assert(await q(owner,"SELECT velnox_marketplace_auth.issue_session($1,$2,$3,'seller-web') value",[sellerId,hash,digest(otherSeller)]));
 const db=pool=>({query:async(sql,args=[])=>{const r=await pool.query(sql,args);return {rows:r.rows,rowCount:r.rowCount}},transaction:async()=>{throw Error('unexpected transaction')}});
 const env={ENVIRONMENT:'test',AUTH_PRIMARY_MARKETPLACE_ENABLED:'1',PRIMARY_WISHLIST_ENABLED:'1',PRIMARY_WISHLIST_DATABASE_URL:'fixture-wishlist'};
 const app=createPrimaryWishlistRoutes({database:e=>db(e.PRIMARY_WISHLIST_ENABLED==="1"?scoped:reader)});
 const rootWeb=(await import('../../../functions/api/auth/[[route]].js')).onRequest,rootMobile=(await import('../../../functions/api/mobile-auth/[[route]].js')).onRequest;
 const service={fetch:async req=>{const u=new URL(req.url);assert.equal(u.origin,'https://velnox-identity.internal');assert(u.pathname.startsWith('/api/primary-wishlist/'));u.pathname=u.pathname.slice('/api/primary-wishlist'.length);return app.request(new Request(u,req),undefined,env)}};
 const call=(surface,path,raw,method='GET',body,override={},extra={})=>{
  const origin='https://velshop.pages.dev',prefix=surface==='mobile'?'/api/mobile-auth/provisional/commerce/wishlist/':'/api/auth/provisional/commerce/wishlist/';
  const h=surface==='mobile'?{Authorization:'Bearer '+raw}:{Cookie:'velnox_provisional='+raw,...(method==='POST'?{Origin:origin}:{})};
  const expected=raw===a||raw===mobile?aId:raw===b?bId:sellerId;
  const headers={...h,'X-Velnox-Wishlist-Owner':expected,...(body!==undefined?{'Content-Type':'application/json'}:{}),...extra};if(extra['X-Velnox-Wishlist-Owner']===null)delete headers['X-Velnox-Wishlist-Owner'];
  const req=new Request(origin+prefix+path,{method,headers,...(body!==undefined?{body:JSON.stringify(body)}:{})});
  return (surface==='mobile'?rootMobile:rootWeb)({request:req,env:{PRIMARY_WISHLIST_ENABLED:'1',VELNOX_API:service,...override}});
 };
 const data=async(r,status=200)=>{assert.equal(r.status,status,await r.clone().text());const x=await r.json();return x.data??x.error;};
 const set=(surface,raw,id,saved)=>call(surface,'items/state',raw,'POST',{productId:id,saved});
 assert.equal((await data(await call('web','items',a))).items.length,0);
 for(const [surface,raw,expected] of [['web',b,aId],['mobile',mobile,bId]]){
  const header={'X-Velnox-Wishlist-Owner':expected};
  for(const [path,method,body] of [['items','GET',undefined],['items/'+first,'GET',undefined],['items/state','POST',{productId:first,saved:true}]]){
   assert.equal((await data(await call(surface,path,raw,method,body,{},header),403)).code,'FORBIDDEN');
   assert.equal((await data(await call(surface,path,raw,method,body,{}, {'X-Velnox-Wishlist-Owner':null}),400)).code,'VALIDATION_ERROR');
  }
 }
 assert.equal(await q(owner,"SELECT count(*)::int value FROM velnox_marketplace_auth.primary_wishlist"),0);
 assert.equal(await q(owner,"SELECT count(*)::int value FROM velnox_marketplace_auth.primary_wishlist_rate_guard"),0);
 assert.equal((await data(await set('web',a,draft,true),404)).code,'NOT_FOUND');
 assert.equal((await data(await set('web',a,randomUUID(),true),404)).code,'NOT_FOUND');
 const race=await Promise.all(Array.from({length:5},()=>set('web',a,first,true)));
 for(const r of race)assert.equal((await data(r)).saved,true);
 assert.equal(await q(owner,"SELECT count(*)::int value FROM velnox_marketplace_auth.primary_wishlist WHERE buyer_id=$1",[aId]),1);
 assert.equal(await q(owner,"SELECT mutations value FROM velnox_marketplace_auth.primary_wishlist_rate_guard WHERE buyer_id=$1",[aId]),1);
 assert.equal((await data(await call('web','items/'+first,b))).saved,false);
 const p=(await data(await call('mobile','items',mobile))).items[0];assert.equal(p.productId,first);assert.equal(p.product.priceSatang,'12300');assert.equal(p.product.name,'Fixture public item');assert.equal(p.product.inStock,true);assert.equal(p.product.imageMediaId,imageId);assert(!('objectKey' in p.product));assert(!JSON.stringify(p).includes('private/v1/'));
 assert.equal((await data(await set('mobile',mobile,first,false))).saved,false);
 assert.equal((await data(await set('web',a,first,false))).saved,false);
 assert.equal((await data(await set('web',b,first,true))).saved,true);
 assert.equal((await data(await call('web','items/'+first,a))).saved,false);
 assert.equal((await data(await call('web','items?cursor='+first,a),404)).code,'NOT_FOUND');
 await data(await set('web',a,second,true));await owner.query("UPDATE products SET status='delisted',name='Private delisted name' WHERE id=$1",[second]);
 const tomb=(await data(await call('web','items',a))).items[0];assert.equal(tomb.productId,second);assert.equal(tomb.product,null);
 assert.equal((await data(await set('web',a,second,false))).saved,false);
 assert.equal((await data(await call('web','items',a,'GET',undefined,{PRIMARY_WISHLIST_ENABLED:'0'}),503)).code,'MARKETPLACE_NOT_READY');
 assert.equal((await data(await call('mobile','items',mobile,'GET',undefined,{}, {Cookie:'velnox_provisional='+a}),403)).code,'FORBIDDEN');
 assert.equal((await data(await call('mobile','items',otherSeller),401)).code,'UNAUTHORIZED');
 assert.equal((await data(await call('web','items/state',a,'POST',{productId:first,saved:true},{},{Origin:'https://other.example'}),403)).code,'FORBIDDEN');
 assert.equal((await data(await call('web','items',a,'GET',undefined,{}, {Cookie:'velnox_provisional='+a+'; velnox_provisional='+b}),401)).code,'UNAUTHORIZED');
 assert.equal((await data(await call('web','items?cursor='+first+'&cursor='+first,a),400)).code,'VALIDATION_ERROR');
 assert.equal((await data(await call('web','items/state',a,'POST',{productId:first,saved:'true'}),400)).code,'VALIDATION_ERROR');
 // Populate bounded paging via fixture owner only; real route reads authoritative rows.
 const ids=[];for(let i=0;i<32;i++)ids.push(await product());
 for(const id of ids)await owner.query("INSERT INTO velnox_marketplace_auth.primary_wishlist(buyer_id,product_id) VALUES($1,$2)",[aId,id]);
 const page=await data(await call('web','items',a));assert.equal(page.items.length,30);assert.equal(page.nextCursor,page.items[29].productId);
 const rest=await data(await call('mobile','items?cursor='+page.nextCursor,mobile));assert.equal(rest.items.length,2);assert.equal(rest.nextCursor,null);assert.equal(new Set([...page.items,...rest.items].map(x=>x.productId)).size,32);
 await owner.query("UPDATE velnox_marketplace_auth.primary_wishlist_rate_guard SET window_start=clock_timestamp(),mutations=60 WHERE buyer_id=$1",[aId]);
 assert.equal((await data(await set('web',a,ids[0],true))).saved,true);
 assert.equal((await data(await set('web',a,ids[0],false),429)).code,'RATE_LIMITED');
 await owner.query("UPDATE velnox_marketplace_auth.primary_wishlist_rate_guard SET window_start=clock_timestamp()-interval '2 minutes' WHERE buyer_id=$1",[aId]);
 assert.equal((await data(await set('web',a,ids[0],false))).saved,false);
 // Fill quota through disposable fixture setup (not through 269 API writes).
 const extra=(await owner.query("INSERT INTO products(shop_id,category_id,name,slug,price,total_quantity,status) SELECT $1,$2,'Fixture quota item',gen_random_uuid()::text,100,1,'published' FROM generate_series(1,269) RETURNING id",[shop,category])).rows;
 await owner.query("INSERT INTO velnox_marketplace_auth.primary_wishlist(buyer_id,product_id) SELECT $1,unnest($2::uuid[])",[aId,extra.map(x=>x.id)]);
 assert.equal(await q(owner,"SELECT count(*)::int value FROM velnox_marketplace_auth.primary_wishlist WHERE buyer_id=$1",[aId]),300);
 assert.equal((await data(await set('web',a,first,true),409)).code,'WISHLIST_LIMIT');
 assert.equal((await data(await set('mobile',mobile,ids[1],true))).saved,true);
 await assert.rejects(scoped.query('SELECT * FROM velnox_marketplace_auth.primary_wishlist'),{code:'42501'});
 await assert.rejects(scoped.query("SELECT velnox_marketplace_auth.primary_wishlist_product($1)",[first]),{code:'42501'});
 const directSeller=await q(scoped,"SELECT velnox_marketplace_auth.primary_wishlist_list($1,'seller-web',$2,null) value",[digest(otherSeller),sellerId]);assert.equal(directSeller.error,'FORBIDDEN');
 await owner.query("GRANT EXECUTE ON FUNCTION velnox_marketplace_auth.primary_wishlist_product(uuid) TO velnox_primary_buyer_wishlist_runtime");
 assert.equal((await data(await call('web','items',b),503)).code,'MARKETPLACE_NOT_READY');
 await owner.query("REVOKE EXECUTE ON FUNCTION velnox_marketplace_auth.primary_wishlist_product(uuid) FROM velnox_primary_buyer_wishlist_runtime");
 env.PRIMARY_WISHLIST_ENABLED='0';
 assert.equal((await data(await call('web','items',b),503)).code,'MARKETPLACE_NOT_READY');
 env.PRIMARY_WISHLIST_READ_ONLY_ENABLED='1';env.PRIMARY_WISHLIST_READ_ONLY_DATABASE_URL='fixture-reader';
 const ro={PRIMARY_WISHLIST_ENABLED:'0',PRIMARY_WISHLIST_READ_ONLY_ENABLED:'1'};
 const viewed=await data(await call('web','items',b,'GET',undefined,ro));assert.equal(viewed.writable,false);assert.equal(viewed.items.length,1);
 assert.equal((await data(await call('mobile','items',mobile,'GET',undefined,ro))).writable,false);
 assert.equal((await data(await call('web','items/state',b,'POST',{productId:first,saved:false},ro),503)).code,'MARKETPLACE_NOT_READY');
 assert.equal((await data(await call('web','items',b,'GET',undefined,ro,{'X-Velnox-Wishlist-Owner':aId}),403)).code,'FORBIDDEN');
 await assert.rejects(reader.query("SELECT velnox_marketplace_auth.primary_wishlist_set($1,'web',$2,$3,false)",[digest(b),bId,first]),{code:'42501'});
 await owner.query("GRANT EXECUTE ON FUNCTION velnox_marketplace_auth.primary_wishlist_set(text,text,uuid,uuid,boolean) TO velnox_primary_buyer_wishlist_reader");
 assert.equal((await data(await call('web','items',b,'GET',undefined,ro),503)).code,'MARKETPLACE_NOT_READY');
 await owner.query("REVOKE EXECUTE ON FUNCTION velnox_marketplace_auth.primary_wishlist_set(text,text,uuid,uuid,boolean) FROM velnox_primary_buyer_wishlist_reader");
 env.PRIMARY_WISHLIST_ENABLED='1';
 const direct=await app.request('https://velnox-identity.internal/web/items',{headers:{Cookie:'velnox_provisional='+a,Origin:'https://velshop.pages.dev'}},env);assert.equal(direct.status,403);
 const wrongDb=createPrimaryWishlistRoutes({database:()=>db(owner)});
 const wrong=await wrongDb.request('https://velnox-identity.internal/web/items',{headers:{'X-Velnox-Primary-Wishlist-Gateway':'1','X-Velnox-Wishlist-Owner':aId,Cookie:'velnox_provisional='+a,Origin:'https://velshop.pages.dev'}},env);assert.equal(wrong.status,503);
 await owner.query("DELETE FROM velnox_marketplace_auth.sessions WHERE token_hash=$1",[digest(a)]);
 assert.equal((await data(await call('web','items',a),401)).code,'UNAUTHORIZED');
 assert.equal((await data(await call('mobile','items',mobile))).items.length,30);
 console.log('PASS '+dir+': real root Pages + Hono + Postgres; desired-state concurrency/replay, atomic asserted-owner mismatch/no-header and web-mobile isolation, private delisted tombstone, keyset pagination, rate/role gates and revoke');
}finally{await scoped?.end();await reader?.end();await owner.end()}})().catch(e=>{console.error(e);process.exitCode=1});
