// Requires a fresh, disposable local server started by verify-schema-lineages.sh.
const assert = require("node:assert/strict");
const { readdirSync, readFileSync } = require("node:fs");
const { randomUUID } = require("node:crypto");
const { join } = require("node:path");
const { Client } = require(process.env.VELNOX_QA_PG_MODULE || "pg");
const port = Number(process.env.VELNOX_QA_LOCAL_PG_PORT);
assert.equal(process.env.VELNOX_QA_DISPOSABLE_CLUSTER, "1");
assert(Number.isInteger(port) && port > 1024 && port < 65536);
const connect = database => new Client({host:"127.0.0.1",port,user:"velnox_qa",database,ssl:false,connectionTimeoutMillis:5000});
const snapshot = async db => {
  const columns = (await db.query(`SELECT table_name,column_name,data_type,is_nullable,column_default
    FROM information_schema.columns WHERE table_schema='public'
    ORDER BY table_name,ordinal_position`)).rows;
  const constraints = (await db.query(`SELECT r.relname,c.conname,pg_get_constraintdef(c.oid) AS definition
    FROM pg_constraint c JOIN pg_class r ON r.oid=c.conrelid JOIN pg_namespace n ON n.oid=r.relnamespace
    WHERE n.nspname='public' ORDER BY r.relname,c.conname`)).rows;
  const indexes = (await db.query("SELECT tablename,indexname,indexdef FROM pg_indexes WHERE schemaname='public' ORDER BY tablename,indexname")).rows;
  return {columns,constraints,indexes};
};
async function apply(db, file) {
  await db.query("BEGIN");
  try { await db.query(readFileSync(file,"utf8")); await db.query("COMMIT"); }
  catch (error) { await db.query("ROLLBACK"); throw new Error(file+" failed ("+error.code+"): "+error.message); }
}
async function main() {
  const root=connect("postgres");
  await root.connect();
  try {
    for(const name of ["velnox_clean_qa","velnox_worker_qa","velnox_legacy_qa"]) await root.query("CREATE DATABASE "+name);
  } finally {await root.end();}
  const results=[];
  for(const [name,dir] of [["velnox_clean_qa","database/clean-migrations"],["velnox_worker_qa","workers/api/migrations"]]){
    const db=connect(name);await db.connect();
    try {
      const files=readdirSync(dir).filter(x=>x.endsWith(".sql")).sort();
      const index=files.indexOf("0006_preserve_legacy_role_labels.sql");
      assert(index>=0);
      for(const file of files.slice(0,index))await apply(db,join(dir,file));
      const addRole=role=>db.query("INSERT INTO users (email,role) VALUES ($1,$2)",[randomUUID()+"@example.invalid",role]);
      const legacy=name==="velnox_worker_qa";
      await addRole("customer");
      if(legacy) await addRole("owner");
      else await assert.rejects(addRole("owner"), {code:"23514"});
      for(const file of files.slice(index))await apply(db,join(dir,file));
      for(const role of ["owner","admin","staff","center_superadmin"])await addRole(role);
      await assert.rejects(addRole("not_a_role"),{code:"23514"});
      const owners=await db.query("SELECT count(*)::int AS n FROM users WHERE role='owner'");
      assert.equal(owners.rows[0].n,legacy?2:1);
      const sellerFixture=async(status)=>{
        const user=(await db.query("INSERT INTO users (email,role) VALUES ($1,'seller') RETURNING id",[randomUUID()+"@example.invalid"])).rows[0];
        const seller=(await db.query("INSERT INTO sellers(user_id,business_name,business_type,verification_status) VALUES ($1,'QA','individual',$2) RETURNING id",[user.id,status])).rows[0];
        return (await db.query("INSERT INTO shops(seller_id,name,slug) VALUES ($1,'QA Store',$2) RETURNING id",[seller.id,randomUUID()])).rows[0].id;
      };
      const shop=await sellerFixture("verified"), unverified=await sellerFixture("pending");
      const addProduct=(shopId,title,status,currency)=>db.query(
        "INSERT INTO products(shop_id,category_id,name,slug,status,currency,price,total_quantity) SELECT $1,id,$2,$3,$4,$5,14900,5 FROM categories WHERE slug='fashion'",
        [shopId,title,randomUUID(),status,currency]);
      await addProduct(shop,"Visible QA","published","THB");
      await addProduct(shop,"Draft QA","draft","THB");
      await addProduct(shop,"Foreign currency QA","published","USD");
      await addProduct(unverified,"Unverified seller QA","published","THB");
      assert.deepEqual((await db.query("SELECT title, price_satang, available FROM public.velnox_marketplace_public_catalog")).rows,
        [{title:"Visible QA",price_satang:"14900",available:true}]);
      const addChild=(slug,parentSlug,active=true)=>db.query(
        "INSERT INTO categories (name,slug,parent_id,level,is_active) SELECT $1,$1,id,level+1,$3 FROM categories WHERE slug=$2",
        [slug,parentSlug,active]);
      await addChild("visible-qa-child","men-fashion");
      await addChild("inactive-qa","fashion",false);
      await addChild("child-of-inactive-qa","inactive-qa");
      const category=(await db.query("SELECT slug,parent_slug,root_slug FROM public.velnox_marketplace_public_categories WHERE slug IN ('visible-qa-child','inactive-qa','child-of-inactive-qa')")).rows;
      assert.deepEqual(category,[{slug:"visible-qa-child",parent_slug:"men-fashion",root_slug:"fashion"}]);
      const matched=(await db.query("SELECT slug FROM public.velnox_marketplace_public_categories WHERE slug=$1 OR parent_slug=$1 OR root_slug=$1",["fashion"])).rows.map(row=>row.slug);
      assert(matched.includes("men-fashion")&&matched.includes("visible-qa-child"));
      assert(!matched.includes("inactive-qa")&&!matched.includes("child-of-inactive-qa"));
      // Exercise the unmodified storefront API against real disposable PostgreSQL.
      await db.query("CREATE ROLE storefront_reader NOLOGIN").catch(e=>{if(e.code!=="42710")throw e;});
      await db.query("GRANT SELECT ON public.velnox_original_storefront_products,public.velnox_original_storefront_variants,public.velnox_marketplace_public_categories TO storefront_reader");
      await db.query("SET ROLE storefront_reader");
      await assert.rejects(db.query("SELECT email FROM users"),{code:"42501"});
      await db.query("RESET ROLE");
      const {readLegacy,parseLegacy}=await import("../../platform/edge/legacy-catalog.mjs");
      const url="postgres://velnox_qa@127.0.0.1:"+port+"/"+name+"?sslmode=disable";
      const list=await readLegacy(url,"list",parseLegacy(new URLSearchParams("q=Visible&minPrice=100&maxPrice=150&category=fashion")));
      assert.equal(list.total,1);assert.equal(list.items[0].price,149);assert.equal(list.items[0].inventory.available,5);
      assert.equal((await readLegacy(url,"detail",{id:list.items[0].id})).name,"Visible QA");
      assert.equal(await readLegacy(url,"detail",{id:randomUUID()}),null);
      assert.equal((await readLegacy(url,"shops"))[0].productCount,1);
      assert((await readLegacy(url,"categories")).some(x=>x.slug==="fashion"));
      results.push(await snapshot(db));
    }finally{await db.end();}
  }
  assert.deepEqual(results[0],results[1]);
  console.log("PASS clean and Worker schemas converge (tables, columns, defaults, constraints and indexes); existing roles retained and unknown roles blocked");
  const legacy=connect("velnox_legacy_qa");await legacy.connect();
  try {
    await apply(legacy,"database/migrations/0001_initial_schema.sql");
    const schema=await snapshot(legacy);
    assert(schema.columns.some(x=>x.table_name==="users"&&x.column_name==="id"&&x.data_type==="uuid"));
    assert(schema.columns.some(x=>x.table_name==="orders"));
    assert.notDeepEqual(schema,results[0]);
    console.log("PASS independent legacy baseline boots; its schema is not the clean/Worker lineage");
  }finally{await legacy.end();}
}
main().catch(error=>{console.error(error.message);process.exitCode=1;});
