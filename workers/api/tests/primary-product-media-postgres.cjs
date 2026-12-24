const assert=require('node:assert/strict'),{readdirSync,readFileSync}=require('node:fs');
const {Pool}=require(process.env.VELNOX_QA_PG_MODULE);
assert.equal(process.env.VELNOX_QA_DISPOSABLE_CLUSTER,'1');
const opts={host:"127.0.0.1",port:Number(process.env.VELNOX_QA_LOCAL_PG_PORT),database:"postgres"};
const owner=new Pool({...opts,user:'velnox_qa'});
let seller,pub;
(async()=>{try{
 const dir=process.env.MIGRATION_DIR||'database/clean-migrations';
 for(const f of readdirSync(dir).filter(x=>x.endsWith('.sql')).sort())await owner.query(readFileSync(dir+'/'+f,'utf8'));
 await owner.query(`CREATE ROLE media_seller LOGIN NOINHERIT; CREATE ROLE media_public LOGIN NOINHERIT;
 GRANT USAGE ON SCHEMA velnox_marketplace_auth TO media_seller;
 GRANT EXECUTE ON FUNCTION velnox_marketplace_auth.seller_product_media_list(text,uuid),velnox_marketplace_auth.seller_product_media_reserve(text,uuid,uuid,text,int),velnox_marketplace_auth.seller_product_media_finish(text,uuid,uuid,boolean),velnox_marketplace_auth.seller_product_media_read(text,uuid,uuid),velnox_marketplace_auth.seller_product_media_remove(text,uuid,uuid),velnox_marketplace_auth.seller_product_media_primary(text,uuid,uuid) TO media_seller;
 GRANT EXECUTE ON FUNCTION public.primary_product_media_read(uuid) TO media_public;
 GRANT SELECT ON public.velnox_original_storefront_products TO media_public;`);
 seller=new Pool({...opts,user:'media_seller'}); pub=new Pool({...opts,user:'media_public'});
 const hash='$velnox-bcrypt12-hmac-v1$$2a$12$'+'a'.repeat(53),a='a'.repeat(64),b='b'.repeat(64);
 const q=async(db,sql,args=[]) => (await db.query(sql,args)).rows[0]?.value;
 async function fixture(token,i){
 const uid=await q(owner,"select velnox_marketplace_auth.register_buyer($1,'Fixture Seller',$2) value",['fixture'+i+'@example.invalid',hash]);
 await q(owner,"select velnox_marketplace_auth.issue_session($1,$2,$3,'web') value",[uid,hash,token]);
 await q(owner,"select velnox_marketplace_auth.enroll_shop($1,'Fixture Shop') value",[token]);
 const shop=await q(owner,"select sh.id value from shops sh join sellers se on se.id=sh.seller_id where se.user_id=$1",[uid]);
 await owner.query("update shops set status='active' where id=$1",[shop]);
 await owner.query("update sellers set verification_status='verified' where user_id=$1",[uid]);
 await owner.query("delete from velnox_marketplace_auth.sessions where token_hash=$1",[token]);
 assert.equal(await q(owner,"select velnox_marketplace_auth.issue_session($1,$2,$3,'seller-web') value",[uid,hash,token]),true);
 const category=await q(owner,"insert into categories(name,slug,level,is_active) values('Fixture','fixture-'||$1,1,true) returning id value",[i]);
 const product=(await q(owner,"select velnox_marketplace_auth.seller_product_draft($1,$2,$3,'Fixture Product','fixture',10000,null,5) value",[token,shop,category])).id;
 return {uid,shop,product};
 }
 const x=await fixture(a,'a'),y=await fixture(b,'b');
 const uuid=require('node:crypto').randomUUID;
 const rpc=(action,args)=>q(seller,'select velnox_marketplace_auth.seller_product_media_'+action+'('+args.map((_,i)=>'$'+(i+1)).join(',')+') value',args);
 const read=id=>q(pub,'select public.primary_product_media_read($1) value',[id]);
 assert.equal(await rpc('list',['f'.repeat(64),x.product]),null);
 assert.equal((await rpc('list',[b,x.product])).error,'NOT_FOUND');
 const i=uuid(),j=uuid(),k=uuid();
 assert.equal((await rpc('reserve',[a,x.product,i,'image/png',100])).key,'private/v1/'+x.uid+'/'+i+'.png');
 assert.equal(await read(i),null);
 assert.deepEqual(await rpc('finish',[a,x.product,i,true]),{items:[{id:i,contentType:'image/png',sizeBytes:100,isPrimary:true}]});
 assert.equal(await read(i),null);
 assert.equal((await rpc('reserve',[a,x.product,j,'image/jpeg',200])).id,j);
 assert.equal((await rpc('finish',[a,x.product,j,true])).items[1].id,j);
 assert.equal((await rpc('primary',[a,x.product,j])).items[0].id,j);
 assert.equal((await rpc('read',[a,x.product,j])).contentType,'image/jpeg');
 assert.equal((await rpc('reserve',[a,x.product,k,'image/png',300])).id,k);
 assert.equal((await rpc('finish',[a,x.product,k,false])).items.length,2);
 assert.equal((await rpc('remove',[a,x.product,j])).items[0].isPrimary,true);
 assert.equal(await read(j),null);
 assert.equal(await q(owner,'select primary_image_url value from products where id=$1',[x.product]),'https://velshop.pages.dev/api/product-media/'+i);
 // An older private-media row without reservation cannot be attached.
 const legacy=uuid();
 await owner.query("insert into owned_private_media(id,owner_id,purpose,target_id,object_key,content_type,size_bytes) values($1,$2,'product_image',$3,$4,'image/png',100)",[legacy,x.uid,x.product,'private/v1/'+x.uid+'/'+legacy+'.png']);
 assert.equal((await rpc('finish',[a,x.product,legacy,true])).error,'NOT_FOUND');
 // Pending reservations count toward 8; concurrent reservation cannot overrun.
 const pending=await Promise.all(Array.from({length:10},()=>rpc('reserve',[a,x.product,uuid(),'image/png',100])));
 assert.equal(pending.filter(r=>r.id).length,7);
 assert.equal(pending.filter(r=>r.error==='MEDIA_LIMIT').length,3);
 for(const r of pending.filter(r=>r.id)) await rpc('finish',[a,x.product,r.id,false]);
 // Review may race an in-flight storage put; late finish never attaches a pending asset.
 const z=await fixture("c".repeat(64),"c");
 const late=uuid();assert.equal((await rpc('reserve',["c".repeat(64),z.product,late,'image/jpeg',100])).id,late);
 assert.equal((await q(owner,"select velnox_marketplace_auth.seller_product_change($1,$2,'submit',null) value",["c".repeat(64),z.product])).status,'pending_review');
 assert.equal((await rpc('finish',["c".repeat(64),z.product,late,true])).error,'PRODUCT_NOT_EDITABLE');
 assert.equal(await read(late),null);
 assert.equal(await q(owner,"select state value from owned_private_media where id=$1",[late]),'pending');
 // Remaining quota includes failed, detached and legacy objects. Max 25 across all purposes.
 const ownerRemaining=25-Number(await q(owner,'select count(*) value from owned_private_media where owner_id=$1',[x.uid]));
 for(let n=0;n<ownerRemaining;n++){const asset=uuid();assert.equal((await rpc('reserve',[a,x.product,asset,'image/png',100])).id,asset);await rpc('finish',[a,x.product,asset,false]);}
 assert.equal((await rpc('reserve',[a,x.product,uuid(),'image/png',100])).error,'MEDIA_QUOTA');
 for(let n=0;n<10;n++){
 const asset=uuid(); assert.equal((await rpc('reserve',[b,y.product,asset,'image/png',5242880])).id,asset);
 await rpc('finish',[b,y.product,asset,false]);
 }
 assert.equal((await rpc('reserve',[b,y.product,uuid(),'image/png',1])).error,'MEDIA_QUOTA');
 await owner.query("update products set status='published' where id=$1",[x.product]);
 assert.equal((await read(i)).size,100);
 assert.deepEqual(await q(pub,'select image_media_ids value from public.velnox_original_storefront_products where id=$1',[x.product]),[i]);
 assert.equal((await rpc('remove',[a,x.product,i])).error,'PRODUCT_NOT_EDITABLE');
 await owner.query("update shops set status='suspended' where id=$1",[x.shop]);
 assert.equal(await read(i),null);
 await assert.rejects(seller.query('select * from owned_private_media'),{code:'42501'});
 await assert.rejects(pub.query('select * from owned_private_media'),{code:'42501'});
 await assert.rejects(pub.query("select velnox_marketplace_auth.seller_product_media_list('x',null)"),{code:'42501'});
 await assert.rejects(seller.query("select public.primary_product_media_read(null)"),{code:'42501'});
 console.log('PASS '+dir+' real disposable SQL: ownership, provenance, draft-only, public eligibility, primary ordering, least privileges');
 }finally{await seller?.end();await pub?.end();await owner.end()}})().catch(e=>{console.error(e);process.exitCode=1});
