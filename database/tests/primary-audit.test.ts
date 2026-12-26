import { test } from "node:test";
import assert from "node:assert/strict";
import {spawnSync} from "node:child_process";
import {auditPrimary} from "../audit-primary.mjs";
test("primary consistency uses a bounded read-only transaction and rolls back",async()=>{
  const statements:string[]=[];
  const db={async query(sql:string){
    statements.push(sql);
    return {rows:sql.includes("check_name")?[{check_name:"fixture",failures:"0"}]:[]};
  }};
  const result=await auditPrimary(db,"consistency");
  assert.equal(result.length,2);
  assert.deepEqual(statements.slice(0,4),["BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY","SET LOCAL search_path=pg_catalog","SET LOCAL statement_timeout='10s'","SET LOCAL lock_timeout='2s'"]);
  assert.equal(statements.at(-1),"ROLLBACK");
});
test("missing primary schema does not run consistency against the wrong lineage",async()=>{
  const statements:string[]=[];
  const db={async query(sql:string){statements.push(sql);return {rows:sql.includes("check_name")?[{check_name:"missing",failures:"1"}]:[]};}};
  const result=await auditPrimary(db,"consistency");
  assert.equal(result[0].failures,"1");
  assert(!statements.some(s=>s.includes("reserved_by_product")));
  assert.equal(statements.at(-1),"ROLLBACK");
});
test("read-only audit rejects malformed results and rolls back",async()=>{
  const statements:string[]=[];
  const db={async query(sql:string){statements.push(sql);return {rows:[]};}};
  await assert.rejects(()=>auditPrimary(db,"smoke"),/Invalid audit result/);
  assert.equal(statements.at(-1),"ROLLBACK");
});
test("audit and legacy database operation exit nonzero without connection",()=>{
  const env={...process.env,DATABASE_URL:"",VELNOX_LEGACY_MIGRATION_CONFIRM:""};
  for(const args of [["database/audit-primary.mjs","smoke"],["--experimental-strip-types","database/migrate.ts","status"],["--experimental-strip-types","database/migrate.ts","up"]]){
   const result=spawnSync(process.execPath,args,{encoding:"utf8",env});
   assert.equal(result.status,1,result.stdout+result.stderr);
  }
});

test("MVP gate runs after schema and consistency in one bounded read-only transaction",async()=>{
  const statements:string[]=[];
  const names=["mvp_no_enrolled_owner","mvp_no_verified_primary_seller","mvp_public_test_or_unverified_listing","mvp_no_sellable_product_candidate","mvp_no_active_real_rate_for_candidate_shop","mvp_candidate_shop_missing_real_rate","mvp_candidate_shop_missing_origin","mvp_candidate_product_missing_parcel"];
  const db={async query(sql:string){statements.push(sql);return {rows:sql.includes("mvp_no_enrolled_owner")?names.map(check_name=>({check_name,failures:"0"})):sql.includes("check_name")?[{check_name:sql.includes("reserved_by_product")?"consistency":"smoke",failures:"0"}]:[]};}};
  assert.deepEqual((await auditPrimary(db,"mvp")).map(x=>x.check_name),["smoke","consistency",...names]);
  assert.equal(statements.at(-1),"ROLLBACK");
});
test("MVP gate refuses to evaluate business readiness on stock or ledger drift",async()=>{
  const statements:string[]=[];
  const db={async query(sql:string){statements.push(sql);return {rows:sql.includes("check_name")?[{check_name:"fixture",failures:sql.includes("reserved_by_product")?"1":"0"}]:[]};}};
  assert.equal((await auditPrimary(db,"mvp")).length,2);
  assert(!statements.some(s=>s.includes("mvp_no_enrolled_owner")));
  assert.equal(statements.at(-1),"ROLLBACK");
});
test("MVP gate fails closed when a result row disappears",async()=>{
  const statements:string[]=[];
  const db={async query(sql:string){statements.push(sql);return {rows:sql.includes("check_name")?[{check_name:"fixture",failures:"0"}]:[]};}};
  await assert.rejects(()=>auditPrimary(db,"mvp"),/Incomplete MVP audit result/);
  assert.equal(statements.at(-1),"ROLLBACK");
});
