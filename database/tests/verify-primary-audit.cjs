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
