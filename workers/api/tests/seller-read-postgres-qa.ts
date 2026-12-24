import assert from "node:assert/strict";
import { readdirSync,readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { SellerReadService } from "../src/modules/sellers/seller-read.js";
import { signJwt } from "../src/core/security/jwt.js";
import { createApplication } from "../src/app.js";
import type { IDatabaseClient } from "../src/core/database/db-client.js";

assert.equal(process.env.VELNOX_QA_DISPOSABLE_CLUSTER,"1");
const port=Number(process.env.VELNOX_QA_LOCAL_PG_PORT);
assert(Number.isInteger(port)&&port>1024&&port<65536);
const require=createRequire(import.meta.url);
const {Pool}=require(process.env.VELNOX_QA_PG_MODULE!);
const pool=new Pool({host:"127.0.0.1",port,user:"velnox_qa",database:"postgres",ssl:false});
const query=async(sql:string,params:unknown[]=[])=>pool.query(sql,params);
const adapter:IDatabaseClient={
  async query<T>(sql:string,params?:unknown[]){const r=await query(sql,params);return {rows:r.rows as T[],rowCount:r.rowCount??r.rows.length};},
  async transaction<T>(_cb:(db:IDatabaseClient)=>Promise<T>){throw new Error("Read-only QA adapter");},
};
const newId=()=>crypto.randomUUID();
async function user(role:string){
  const id=newId();
  await query("INSERT INTO users(id,email,role,status,email_verified_at) VALUES($1,$2,$3,'active',now())",[id,id+"@example.invalid",role]);
  return id;
}
async function seller(role:string,verification:string,shopStatus:string) {
  const owner=await user(role),seller=newId(),shop=newId(),product=newId();
  await query("INSERT INTO sellers(id,user_id,business_name,business_type,verification_status) VALUES($1,$2,'QA seller','individual',$3)",[seller,owner,verification]);
  await query("INSERT INTO shops(id,seller_id,name,slug,status) VALUES($1,$2,'QA Store',$3,$4)",[shop,seller,shop,shopStatus]);
  await query("INSERT INTO products(id,shop_id,category_id,name,slug,price,original_price,status,total_quantity,reserved_quantity) VALUES($1,$2,'00000000-0000-0000-0000-000000000001','Local test product',$3,19950,25000,'draft',12,3)",[product,shop,product]);
  return {owner,seller,shop,product};
}
try {
  for (const file of readdirSync("database/clean-migrations").filter(f=>f.endsWith(".sql")).sort()) {
    await query(readFileSync("database/clean-migrations/"+file,"utf8"));
  }
  const service=new SellerReadService(adapter);
  const a=await seller("seller","verified","active"),b=await seller("seller","verified","active");
  const pending=await seller("customer","pending","inactive");
  const suspended=await seller("seller","verified","suspended");
  const verifiedWrongRole=await seller("customer","verified","active");
  const rejected=await seller("customer","rejected","inactive");
  const buyer=await user("customer");
  const approved=await service.status(a.owner);
  assert.equal(approved.sellerAccess,true);
  assert.equal(approved.data.status,"approved");
  assert.equal(approved.data.seller?.ownerUserId,a.owner);
  assert.equal(approved.data.shop?.id,a.shop);
  assert.equal((await service.status(buyer)).data.status,"none");
  for (const denied of [pending,suspended,verifiedWrongRole,rejected]){
    assert.equal((await service.status(denied.owner)).sellerAccess,false);
    await assert.rejects(service.profile(denied.owner),{status:403});
    await assert.rejects(service.products(denied.owner),{status:403});
  }
  assert.equal((await service.status(pending.owner)).data.status,"pending");
  assert.equal((await service.status(suspended.owner)).data.status,"suspended");
  assert.equal((await service.status(rejected.owner)).data.status,"rejected");
  await assert.rejects(service.profile(buyer),{status:403});
  const rows=await service.products(a.owner);
  assert.equal(rows.length,1);assert.equal(rows[0]?.id,a.product);
  assert.equal(rows[0]?.name,"Local test product");
  assert.equal(rows[0]?.price,199.5);assert.equal(rows[0]?.compareAtPrice,250);
  assert.equal(rows[0]?.inventory.available,9);assert.equal(rows[0]?.status,"draft");
  assert.equal((await service.products(b.owner))[0]?.id,b.product);
  await query("UPDATE users SET status='suspended' WHERE id=$1",[a.owner]);
  assert.equal((await service.status(a.owner)).sellerAccess,false);
  await assert.rejects(service.products(a.owner),{status:403});
  // Prove the Hono real-DB allowlist rejects unsafe legacy handlers before any SQL,
  // including methods that previously read another shop's order or edited its products.
  const app=createApplication();
  const token=await signJwt({sub:b.owner,email:b.owner+"@example.invalid",role:"seller",type:"access",jti:newId()},"velnox-default-development-jwt-secret-at-least-32-chars",3600);
  const realDbEnv={ENVIRONMENT:"test",DATABASE_URL:"postgres://not-contacted@127.0.0.1:1/not-contacted"};
  for (const prefix of ["/api/seller","/api/v1/seller"]) {
    for (const [method,suffix] of [
      ["GET","/orders/"+newId()],["PATCH","/products/"+a.product+"/status"],["PATCH","/products/"+a.product+"/stock"],
      ["POST","/verification"],["POST","/evidence/confirm"],["POST","/apply"],["POST","/products/create-full"],["GET","/income"]
    ]) {
      const res=await app.request(prefix+suffix,{method,headers:{Authorization:"Bearer "+token}},realDbEnv);
      assert.equal(res.status,503,method+" "+suffix);
    }
    const unauthenticated=await app.request(prefix+"/status",{},realDbEnv);
    assert.equal(unauthenticated.status,401);
  }
  console.log("Seller QA passed on isolated PostgreSQL: status mapping, active verified owner, pending/rejected/suspended/wrong-role denial, real products THB/stock, cross-owner separation, unsafe Hono routes closed.");
} finally { await pool.end(); }
