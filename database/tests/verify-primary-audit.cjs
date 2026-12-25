// Execute actual SQL and CLI against both fresh split lineages, plus legacy/empty DBs.
// Only the disposable loopback cluster started by scripts/verify-primary-audit.sh is used.
const assert=require("node:assert/strict");
const {readFileSync,readdirSync}=require("node:fs");
const {join}=require("node:path");
const {randomUUID}=require("node:crypto");
const {spawnSync}=require("node:child_process");
const {Client}=require(process.env.VELNOX_QA_PG_MODULE||"pg");
const port=Number(process.env.VELNOX_QA_LOCAL_PG_PORT);
assert.equal(process.env.VELNOX_QA_DISPOSABLE_CLUSTER,"1");
assert(Number.isInteger(port)&&port>1024&&port<65536);
const url=name=>`postgresql://velnox_qa@127.0.0.1:${port}/${name}?sslmode=disable`;
const connect=database=>new Client({host:"127.0.0.1",port,user:"velnox_qa",database,ssl:false});
const call=(name,args,confirm=false)=>spawnSync(process.execPath,args,{encoding:"utf8",env:{...process.env,DATABASE_URL:url(name),VELNOX_LEGACY_MIGRATION_CONFIRM:confirm?"1":""}});
const legacyCmd=action=>["--experimental-strip-types","database/migrate.ts",action];
async function withDB(name,fn) {const db=connect(name);await db.connect();try{return await fn(db);}finally{await db.end();}}
async function apply(db,file) {await db.query("BEGIN");try{await db.query(readFileSync(file,"utf8"));await db.query("COMMIT");}catch(e){await db.query("ROLLBACK");throw e;}}
async function main(){
 const {auditPrimary}=await import("../audit-primary.mjs");
 const names=["audit_clean","audit_worker","audit_legacy"];
 await withDB("postgres",async db=>{for(const name of names) await db.query("CREATE DATABASE "+name);});
 for(const [name,dir] of [[names[0],"database/clean-migrations"],[names[1],"workers/api/migrations"]]){
  await withDB(name,async db=>{
   for(const file of readdirSync(dir).filter(x=>x.endsWith(".sql")).sort()) await apply(db,join(dir,file));
   const healthy=await auditPrimary(db,"consistency");
   assert.equal(healthy.length,12);assert(healthy.every(x=>x.failures==="0"),JSON.stringify(healthy));
   const user=(await db.query("INSERT INTO users(email,role) VALUES($1,'seller') RETURNING id",[randomUUID()+"@example.invalid"])).rows[0].id;
   const seller=(await db.query("INSERT INTO sellers(user_id,business_name,business_type,verification_status) VALUES($1,'QA audit','individual','verified') RETURNING id",[user])).rows[0].id;
   const shop=(await db.query("INSERT INTO shops(seller_id,name,slug) VALUES($1,'QA audit',$2) RETURNING id",[seller,randomUUID()])).rows[0].id;
   const product=(await db.query("INSERT INTO products(shop_id,category_id,name,slug,status,currency,price,total_quantity) SELECT $1,id,'Audit QA',$2,'published','THB',14900,5 FROM categories WHERE slug='fashion' RETURNING id",[shop,randomUUID()])).rows[0].id;
   await db.query("UPDATE products SET reserved_quantity=1 WHERE id=$1",[product]);
   const inconsistent=await auditPrimary(db,"consistency");
   assert.equal(inconsistent.find(x=>x.check_name==="product_reservation_counter_mismatch").failures,"1");
   const failure=call(name,["database/audit-primary.mjs","consistency"]);
   assert.equal(failure.status,1);assert.match(failure.stdout,/FAIL product_reservation_counter_mismatch: 1/);
   await db.query("UPDATE products SET reserved_quantity=0 WHERE id=$1",[product]);
   await db.query("ALTER TABLE public.orders DISABLE TRIGGER immutable_order_payment_environment");
   const unhealthy=await auditPrimary(db,"smoke");
   assert.equal(unhealthy.find(x=>x.check_name==="sandbox_guards_missing_or_disabled").failures,"1");
   await db.query("ALTER TABLE public.orders ENABLE TRIGGER immutable_order_payment_environment");
   const valid=call(name,["database/audit-primary.mjs","consistency"]);
   assert.equal(valid.status,0,valid.stderr);assert.equal(valid.stdout.match(/^PASS /gm)?.length,12);
   // A healthy empty/fixture-only database is not a sellable MVP.
   const mvpBlocked=await auditPrimary(db,"mvp");
   const checks=rows=>Object.fromEntries(rows.map(x=>[x.check_name,x.failures]));
   assert.equal(checks(mvpBlocked).mvp_no_enrolled_owner,"1");
   assert.equal(checks(mvpBlocked).mvp_public_test_or_unverified_listing,"1");
   assert.equal(checks(mvpBlocked).mvp_no_sellable_product_candidate,"1");
   assert.equal(call(name,["database/audit-primary.mjs","mvp"]).status,1);
   // Entirely disposable fixtures, no actual identities, mail, rates or provider calls.
   const owner=(await db.query("INSERT INTO users(email,role,email_verified_at) VALUES('owner@local-fixture.internal','owner',now()) RETURNING id")).rows[0].id;
   await db.query("INSERT INTO center_primary_operator_grants(user_id,enabled) VALUES($1,true)",[owner]);
   await db.query("INSERT INTO center_primary_staff_credentials(user_id,assigned_role,password_hash,totp_secret_box,enabled) VALUES($1,'owner',$2,$3,true)",[owner,"$2a$12$"+"A".repeat(53),"v1:"+"a".repeat(24)+":"+"a".repeat(96)]);
   const merchant=(await db.query("INSERT INTO users(email,role,email_verified_at) VALUES('seller@local-fixture.internal','seller',now()) RETURNING id")).rows[0].id;
   await db.query("INSERT INTO velnox_marketplace_auth.credentials(user_id,password_hash) VALUES($1,$2)",[merchant,"$velnox-bcrypt12-hmac-v1$$2a$12$"+"A".repeat(53)]);
   const realSeller=(await db.query("INSERT INTO sellers(user_id,business_name,business_type,verification_status) VALUES($1,'Local fixture seller','individual','verified') RETURNING id",[merchant])).rows[0].id;
   const realShop=(await db.query("INSERT INTO shops(seller_id,name,slug) VALUES($1,'Local fixture shop',$2) RETURNING id",[realSeller,randomUUID()])).rows[0].id;
   const realProduct=(await db.query("INSERT INTO products(shop_id,category_id,name,slug,status,currency,price,total_quantity) SELECT $1,id,'Local fixture item',$2,'published','THB',14900,5 FROM categories WHERE slug='fashion' RETURNING id",[realShop,randomUUID()])).rows[0].id;
   const incomplete=checks(await auditPrimary(db,"mvp"));
   assert.equal(incomplete.mvp_no_enrolled_owner,"0");
   assert.equal(incomplete.mvp_no_verified_primary_seller,"0");
   assert.equal(incomplete.mvp_no_sellable_product_candidate,"0");
   assert.equal(incomplete.mvp_candidate_shop_missing_origin,"1");
   assert.equal(incomplete.mvp_candidate_shop_missing_real_rate,"1");
   assert.equal(incomplete.mvp_candidate_product_missing_parcel,"1");
   await db.query("UPDATE products SET status='archived' WHERE id=$1",[product]);
   await db.query("INSERT INTO velnox_marketplace_auth.seller_fulfillment_origins(shop_id,postcode,province,district,subdistrict) VALUES($1,'10110','fixture','fixture','fixture')",[realShop]);
   await db.query("INSERT INTO velnox_marketplace_auth.seller_fulfillment_product_parcels(product_id,weight_grams,length_mm,width_mm,height_mm) VALUES($1,100,100,100,100)",[realProduct]);
   await db.query("INSERT INTO platform_delivery_offers(shop_id,carrier_code,service_code,carrier_name,service_name,postal_prefix,fee_satang,min_days,max_days,valid_until,active,is_test) VALUES($1,'fixture','fixture','Fixture Carrier','Fixture Service','10',3500,1,2,now()+interval '1 hour',true,true)",[realShop]);
   const testOnly=checks(await auditPrimary(db,"mvp"));
   assert.equal(testOnly.mvp_no_active_real_rate_for_candidate_shop,"1","test carriers cannot satisfy launch");
   await db.query("UPDATE platform_delivery_offers SET is_test=false WHERE shop_id=$1",[realShop]);
   const candidateReady=call(name,["database/audit-primary.mjs","mvp"]);
   assert.equal(candidateReady.status,0,candidateReady.stderr);
   assert.equal(candidateReady.stdout.match(/^PASS /gm)?.length,20);
   await db.query("UPDATE platform_delivery_offers SET valid_until=now()-interval '1 second' WHERE shop_id=$1",[realShop]);
   assert.equal(checks(await auditPrimary(db,"mvp")).mvp_no_active_real_rate_for_candidate_shop,"1");
   console.log("PASS",dir,"MVP empty, fixture, owner, seller, origin, packing, test tariff, eligible candidate and expiry gates");
   const blocked=call(name,legacyCmd("up"),true);
   assert.equal(blocked.status,1);assert.match(blocked.stderr,/Primary or untracked database/);
   assert.equal((await db.query("SELECT to_regclass('public._velnox_migrations') IS NULL AS absent")).rows[0].absent,true);
   console.log("PASS",dir,"12 real audit gates; positive, drift, disabled guard; legacy CLI refuses write");
  });
 }
 await withDB(names[2],async db=>{
  const empty=call(names[2],legacyCmd("status"));assert.equal(empty.status,0,empty.stderr);
  assert.equal((await db.query("SELECT to_regclass('public._velnox_migrations') IS NULL AS absent")).rows[0].absent,true);
  const pending=call(names[2],legacyCmd("check"));assert.equal(pending.status,1);assert.match(pending.stdout,/pending=1/);
  const notConfirmed=call(names[2],legacyCmd("up"));assert.equal(notConfirmed.status,1);assert.match(notConfirmed.stderr,/disabled unless explicitly confirmed/);
  const applyLegacy=call(names[2],legacyCmd("up"),true);assert.equal(applyLegacy.status,0,applyLegacy.stderr);
  const check=call(names[2],legacyCmd("check"));assert.equal(check.status,0,check.stderr);assert.match(check.stdout,/pending=0/);
  const fail=call(names[2],["database/audit-primary.mjs","smoke"]);assert.equal(fail.status,1);assert.match(fail.stdout,/FAIL required_relations_missing/);
  console.log("PASS legacy CLI status is read-only, check fails pending, explicit migration works once, primary audit rejects legacy");
 });
}
main().catch(e=>{console.error(e.message);process.exitCode=1;});
