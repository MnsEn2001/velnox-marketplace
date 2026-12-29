// Explicitly in-memory PostgreSQL engine. Never opens an external DB or reads DSNs.
// Install @electric-sql/pglite in isolated tooling and provide package root.
import assert from 'node:assert/strict';
import { readdirSync,readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
const root=process.env.VELNOX_REVIEW_PGLITE_ROOT;
assert(root,'Set VELNOX_REVIEW_PGLITE_ROOT to the isolated @electric-sql/pglite package directory');
const {PGlite}=await import(pathToFileURL(resolve(root,'dist/index.js')));
const {pgcrypto}=await import(pathToFileURL(resolve(root,'dist/contrib/pgcrypto.js')));
const id=n=>'78000000-0000-4000-8000-'+String(n).padStart(12,'0');
for(const dir of ['workers/api/migrations','database/clean-migrations']){
 const db=new PGlite({extensions:{pgcrypto}});
 try{
  for(const file of readdirSync(dir).filter(f=>f.endsWith('.sql')).sort()){
   try{await db.exec(readFileSync(resolve(dir,file),'utf8'))}catch(e){throw Error(dir+'/'+file+': '+e.message)}
  }
  const query=(text,values=[])=>db.query(text,values);
  const actor=id(1),other=id(2),seller=id(3),s=id(4),shop=id(5),p=id(6),o=id(7),line=id(8),request=id(9);
  const digest='a'.repeat(64),otherDigest='b'.repeat(64),sellerDigest='c'.repeat(64);
  const hash='$velnox-bcrypt12-hmac-v1$$2a$12$'+'a'.repeat(53);
  for(const [u,email] of [[actor,'buyer@review-fixture.invalid-local'],[other,'other@review-fixture.invalid-local'],[seller,'seller@review-fixture.invalid-local']]){
   await query('INSERT INTO public.users(id,email,name,role) VALUES ($1,$2,$3,$4)',[u,email,'Synthetic only',u===seller?'seller':'customer']);
   await query('INSERT INTO velnox_marketplace_auth.credentials(user_id,password_hash) VALUES($1,$2)',[u,hash]);
  }
  for(const [u,t,surface] of [[actor,digest,'web'],[other,otherDigest,'web'],[seller,sellerDigest,'web'],[actor,'d'.repeat(64),'mobile']])
   await query('INSERT INTO velnox_marketplace_auth.sessions(token_hash,user_id,surface) VALUES($1,$2,$3)',[t,u,surface]);
  await query("INSERT INTO public.sellers(id,user_id,business_name,business_type,verification_status) VALUES($1,$2,'Synthetic seller','individual','verified')",[s,seller]);
  await query("INSERT INTO public.shops(id,seller_id,name,slug) VALUES($1,$2,'Synthetic shop','local-review-shop')",[shop,s]);
  await query("INSERT INTO public.products(id,shop_id,category_id,name,slug,status,price,total_quantity) SELECT $1,$2,id,'Synthetic product','local-review-product','published',10000,5 FROM public.categories ORDER BY id LIMIT 1",[p,shop]);
  async function addOrder(i,buyer,environment,status='delivered',payment='paid',withPayment=true){
   const row=id(i),item=id(i+100);
   await query("INSERT INTO public.orders(id,order_number,user_id,shop_id,status,total_amount,shipping_address,payment_method,payment_status,payment_environment,paid_at,delivered_at) VALUES($1,$2,$3,$4,$5,10000,'{}','stripe',$6,$7,now(),CASE WHEN $5='delivered' THEN now() ELSE NULL END)",[row,'QA-'+i,buyer,shop,status,payment,environment]);
   await query("INSERT INTO public.order_items(id,order_id,product_id,product_name,unit_price,quantity,subtotal) VALUES($1,$2,$3,'Synthetic product',10000,1,10000)",[item,row,p]);
   if(withPayment)await query("INSERT INTO public.payments(order_id,user_id,payment_method,amount,status) VALUES($1,$2,'stripe',10000,'succeeded')",[row,buyer]);
   return {row,item};
  }
  const a=await addOrder(20,actor,'live'),unpaid=await addOrder(21,actor,'live','delivered','unpaid',false),
   noPay=await addOrder(22,actor,'live','delivered','paid',false),unclassified=await addOrder(23,actor,'unclassified'),
   sandbox=await addOrder(24,actor,'stripe_sandbox','paid'),undelivered=await addOrder(25,actor,'live','shipped'),
   self=await addOrder(26,seller,'live'),another=await addOrder(27,other,'live');
  const get=async(t,owner,item,surface='web')=>(await query('SELECT velnox_marketplace_auth.primary_review_eligibility($1,$2,$3,$4) result',[t,surface,owner,item])).rows[0].result;
  const post=async(t,owner,item,req=request,r=5,c=' Great ',surface='web')=>(await query('SELECT velnox_marketplace_auth.primary_review_submit($1,$2,$3,$4,$5,$6,$7) result',[t,surface,owner,item,req,r,c])).rows[0].result;
  assert.equal((await get(digest,actor,a.item)).eligible,true);
  assert.equal((await get(digest,actor,a.item,'mobile')).error,'UNAUTHORIZED');
  assert.equal((await get(digest,other,a.item)).error,'FORBIDDEN');
  assert.equal((await get(digest,actor,another.item)).error,'NOT_FOUND');
  assert.equal((await get('d'.repeat(64),actor,a.item,'mobile')).eligible,true);
  for(const x of [unpaid,noPay,unclassified,sandbox,undelivered]) {
   assert.equal((await get(digest,actor,x.item)).eligible,false);
   assert.equal((await post(digest,actor,x.item)).error,'ORDER_NOT_ELIGIBLE');
  }
  assert.equal((await post(sellerDigest,seller,self.item)).error,'ORDER_NOT_ELIGIBLE');
  assert.equal((await post(digest,actor,a.item,request,0)).error,'VALIDATION_ERROR');
  assert.equal((await post(digest,actor,a.item,request,5,'x'.repeat(1001))).error,'VALIDATION_ERROR');
  const created=await post(digest,actor,a.item);
  assert.equal(created.state,'pending');assert.equal(created.alreadyApplied,false);assert(created.reviewId);
  assert.equal((await get(digest,actor,a.item)).eligible,false);
  assert.equal((await get(digest,actor,a.item)).reviewId,created.reviewId);
  const repeated=await post(digest,actor,a.item,request,5,'Great');
  assert.equal(repeated.reviewId,created.reviewId);assert.equal(repeated.alreadyApplied,true);
  assert.equal((await post(digest,actor,a.item,request,4)).error,'REQUEST_CHANGED');
  assert.equal((await post(digest,actor,a.item,id(10))).error,'REVIEW_EXISTS');
  assert.equal((await post(otherDigest,other,a.item)).error,'NOT_FOUND');
  assert.equal((await query('SELECT count(*)::int n FROM velnox_marketplace_auth.primary_purchase_reviews')).rows[0].n,1);
  const readPublic=async(cursor=null,limit=1)=>(await query('SELECT velnox_marketplace_auth.primary_review_public($1,$2,$3) result',[p,cursor,limit])).rows[0].result;
  assert.deepEqual(await readPublic(),{items:[],total:0,avgRating:null,distribution:{1:0,2:0,3:0,4:0,5:0},hasMore:false,nextCursor:null});
  // Only fixture admin can set state; no moderation route is being activated.
  await query("UPDATE velnox_marketplace_auth.primary_purchase_reviews SET state='visible' WHERE id=$1",[created.reviewId]);
  const second=await post(otherDigest,other,another.item,id(11),3,'Second fixture review');
  await query("UPDATE velnox_marketplace_auth.primary_purchase_reviews SET state='visible' WHERE id=$1",[second.reviewId]);
  const page=await readPublic();assert.equal(page.total,2);assert.equal(page.avgRating,4);assert.deepEqual(page.distribution,{1:0,2:0,3:1,4:0,5:1});assert.equal(page.hasMore,true);
  assert.equal(page.items.length,1);assert.equal(page.items[0].verifiedPurchase,true);
  assert.deepEqual(Object.keys(page.items[0]).sort(),['comment','createdAt','id','rating','verifiedPurchase']);
  const next=await readPublic(page.nextCursor);assert.equal(next.items.length,1);assert.notEqual(next.items[0].id,page.items[0].id);
  assert.equal(next.hasMore,false);assert.equal(next.nextCursor,null);
  assert.equal((await readPublic(id(999))).error,'INVALID_CURSOR');
  await query("UPDATE public.orders SET payment_status='refunded',status='refunded' WHERE id=$1",[a.row]);
  const afterRefund=await readPublic();assert.equal(afterRefund.total,1);assert.equal(afterRefund.avgRating,3);
  await query("UPDATE velnox_marketplace_auth.primary_purchase_reviews SET state='hidden' WHERE id=$1",[second.reviewId]);
  assert.equal((await readPublic()).total,0);
  // No public grants or raw data privileges.
  await db.exec('CREATE ROLE review_unprivileged NOLOGIN');
  await db.exec('SET ROLE review_unprivileged');
  await assert.rejects(query('SELECT * FROM velnox_marketplace_auth.primary_purchase_reviews'),e=>e.code==='42501');
  await assert.rejects(get(digest,actor,a.item),e=>e.code==='42501');
  await assert.rejects(readPublic(),e=>e.code==='42501');
  await db.exec('RESET ROLE');
  await query("DELETE FROM velnox_marketplace_auth.sessions WHERE token_hash=$1",[digest]);
  assert.equal((await post(digest,actor,a.item)).error,'UNAUTHORIZED');
  console.log('PASS',dir,'ownership, web/mobile scope, real payment and delivery, self-review rejection, one per line, retry, private pending state, public redaction, pagination, refund/moderation exclusion, revoke, no public grant');
 }finally{await db.close()}
}
