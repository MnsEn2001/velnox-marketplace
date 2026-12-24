// Explicit local disposable cluster only.
import assert from "node:assert/strict";
import { readdirSync,readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { ProductReviewService } from "../src/modules/moderation/product-review.js";
import type { IDatabaseClient } from "../src/core/database/db-client.js";
assert.equal(process.env.VELNOX_QA_DISPOSABLE_CLUSTER,"1");
const port=Number(process.env.VELNOX_QA_LOCAL_PG_PORT);
assert(Number.isInteger(port)&&port>1024&&port<65536);
const require=createRequire(import.meta.url);
const {Pool}=require(process.env.VELNOX_QA_PG_MODULE!);
const pool=new Pool({host:"127.0.0.1",port,user:"velnox_qa",database:"postgres",ssl:false});
function adapter(conn:any):IDatabaseClient{
 return {
  async query<T>(text:string,params?:unknown[]){const r=await conn.query(text,params);return {rows:r.rows as T[],rowCount:r.rowCount??r.rows.length};},
  async transaction<T>(cb:(db:IDatabaseClient)=>Promise<T>){const c=await pool.connect();try{await c.query("BEGIN");const value=await cb(adapter(c));await c.query("COMMIT");return value;}catch(e){await c.query("ROLLBACK");throw e;}finally{c.release();}},
 };
}
try {
 for(const dir of ["database/clean-migrations","workers/api/migrations"]){
  await pool.query("DROP SCHEMA public CASCADE; CREATE SCHEMA public;");
  for(const file of readdirSync(dir).filter(x=>x.endsWith(".sql")).sort())await pool.query(readFileSync(dir+"/"+file,"utf8"));
  const createUser=async(role:string)=>(await pool.query("INSERT INTO users(email,name,role,email_verified_at) VALUES($1,$2,$3,NOW()) RETURNING id",[crypto.randomUUID()+"@example.invalid",role,role])).rows[0].id as string;
  const [seller,admin,owner,customer,staff]=await Promise.all(["seller","center_admin","owner","customer","center_staff"].map(createUser));
  const actor={sub:admin,role:"center_admin"}, ownerActor={sub:owner,role:"owner"};
  const sellerId=(await pool.query("INSERT INTO sellers(user_id,business_name,business_type,verification_status) VALUES($1,'Local QA','individual','verified') RETURNING id",[seller])).rows[0].id;
  const shopId=(await pool.query("INSERT INTO shops(seller_id,name,slug) VALUES($1,'Local QA','qa-shop') RETURNING id",[sellerId])).rows[0].id;
  const category="00000000-0000-0000-0000-000000000001";
  const product=async(status:string)=>(await pool.query("INSERT INTO products(shop_id,category_id,name,slug,price,status) VALUES($1,$2,'Local QA',$3,120000,$4) RETURNING id",[shopId,category,crypto.randomUUID(),status])).rows[0].id;
  const svc=new ProductReviewService(adapter(pool)), p=await product("pending_review");
  const approve={status:"approved"};
  await assert.rejects(svc.decide({sub:customer,role:"customer"},p,approve),{status:403});
  await assert.rejects(svc.decide({sub:seller,role:"seller"},p,approve),{status:403});
  await assert.rejects(svc.decide({sub:staff,role:"center_staff"},p,approve),{status:403});
  await assert.rejects(svc.decide({sub:customer,role:"owner"},p,approve),{status:403});
  await assert.rejects(svc.decide(actor,p,{status:"draft"}),{status:400});
  await assert.rejects(svc.decide(actor,p,{status:"rejected"}),{status:400});
  await assert.rejects(svc.decide(actor,crypto.randomUUID(),approve),{status:404});
  await assert.rejects(svc.decide(actor,await product("archived"),approve),{status:409});
  await assert.rejects(svc.decide(actor,p,{status:"approved",productId:crypto.randomUUID()}),{status:400});
  await pool.query("UPDATE users SET status='suspended' WHERE id=$1",[admin]);
  await assert.rejects(svc.decide(actor,p,approve),{status:403});
  await pool.query("UPDATE users SET status='active',email_verified_at=NULL WHERE id=$1",[admin]);
  await assert.rejects(svc.decide(actor,p,approve),{status:403});
  await pool.query("UPDATE users SET email_verified_at=NOW() WHERE id=$1",[admin]);
  await pool.query("UPDATE sellers SET verification_status='pending' WHERE id=$1",[sellerId]);
  await assert.rejects(svc.decide(actor,p,approve),{status:409});
  await pool.query("UPDATE sellers SET verification_status='verified' WHERE id=$1",[sellerId]);
  await pool.query("UPDATE shops SET status='suspended' WHERE id=$1",[shopId]);
  await assert.rejects(svc.decide(actor,p,approve),{status:409});
  await pool.query("UPDATE shops SET status='active' WHERE id=$1",[shopId]);
  const race=await Promise.allSettled([svc.decide(actor,p,approve),svc.decide(ownerActor,p,approve)]);
  assert.equal(race.filter(x=>x.status==="fulfilled").length,1);
  assert.equal((await pool.query("SELECT status FROM products WHERE id=$1",[p])).rows[0].status,"published");
  const audits=(await pool.query("SELECT * FROM product_moderation_events WHERE product_id=$1",[p])).rows;
  assert.equal(audits.length,1);assert(["owner","center_admin"].includes(audits[0].actor_user_id===owner?"owner":audits[0].actor_user_id===admin?"center_admin":"unexpected"));
  const reject=await product("pending_review");
  const rejected=await svc.decide(ownerActor,reject,{status:"rejected",rejectionReason:"QA rejection"});
  assert.equal(rejected.status,"delisted");
  assert.equal((await pool.query("SELECT reason FROM product_moderation_events WHERE id=$1",[rejected.auditId])).rows[0].reason,"QA rejection");
  const rollback=await product("pending_review");
  await pool.query("ALTER TABLE product_moderation_events ADD CONSTRAINT qa_force_failure CHECK (false) NOT VALID");
  await assert.rejects(svc.decide(actor,rollback,approve));
  assert.equal((await pool.query("SELECT status FROM products WHERE id=$1",[rollback])).rows[0].status,"pending_review");
  console.log("PASS "+dir+" roles, stale/suspended/unverified actor, invalid and missing product, shop eligibility, concurrent approval exactly once, reason audit, atomic rollback");
 }
}finally{await pool.end();}
