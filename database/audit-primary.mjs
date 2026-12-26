// The primary marketplace is NOT the legacy database/migrations CLI lineage.
// Never silently succeed without a connection. Never write or print a connection URL.
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { resolve } from "node:path";
import { databaseConnectionOptions } from "./src/connection-options.mjs";

const mvpChecks = new Set(["mvp_no_enrolled_owner","mvp_no_verified_primary_seller","mvp_public_test_or_unverified_listing",
  "mvp_no_sellable_product_candidate","mvp_no_active_real_rate_for_candidate_shop","mvp_candidate_shop_missing_real_rate",
  "mvp_candidate_shop_missing_origin","mvp_candidate_product_missing_parcel"]);

export async function auditPrimary(db, mode) {
  if (!["smoke","consistency","mvp"].includes(mode)) throw new Error("Unknown audit mode");
  const run = async name => {
    const sql = readFileSync(new URL(`./audit/${name}.sql`, import.meta.url), "utf8");
    const {rows} = await db.query(sql);
    if (!rows.length || rows.some(row=>typeof row.check_name!=="string" || !/^\d+$/.test(String(row.failures))))
      throw new Error("Invalid audit result");
    if (name==="mvp" && (rows.length!==mvpChecks.size || new Set(rows.map(row=>row.check_name)).size!==mvpChecks.size ||
      rows.some(row=>!mvpChecks.has(row.check_name)))) throw new Error("Incomplete MVP audit result");
    return rows.map(row=>({check_name:row.check_name,failures:String(row.failures)}));
  };
  await db.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
  try {
    await db.query("SET LOCAL search_path=pg_catalog");
    await db.query("SET LOCAL statement_timeout='10s'");
    await db.query("SET LOCAL lock_timeout='2s'");
    const smoke=await run("smoke");
    if (mode==="smoke" || smoke.some(row=>row.failures!=="0")) return smoke;
    const consistency=await run("consistency");
    if (mode==="consistency" || consistency.some(row=>row.failures!=="0")) return [...smoke,...consistency];
    return [...smoke,...consistency,...await run("mvp")];
  } finally {
    await db.query("ROLLBACK");
  }
}
async function main() {
  const mode=process.argv[2];
  if (!["smoke","consistency","mvp"].includes(mode)) throw new Error("Expected smoke, consistency or mvp");
  const options=databaseConnectionOptions(process.env.DATABASE_URL);
  const {default:pg}=await import("pg");
  const db=new pg.Client(options);
  try {
    await db.connect();
    const rows=await auditPrimary(db,mode);
    for(const {check_name,failures} of rows) console.log(`${failures==="0"?"PASS":"FAIL"} ${check_name}: ${failures}`);
    if(rows.some(row=>row.failures!=="0")) process.exitCode=1;
  } finally { await db.end(); }
}
if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href===import.meta.url) {
  main().catch(error=>{
    // Stable allowlisted diagnostics; driver errors can contain hosts or SQL values.
    console.error("Database audit failed; check DATABASE_URL, permissions and schema.",typeof error.code==="string"&&/^[A-Z0-9_]{1,40}$/.test(error.code)?error.code:"");
    process.exitCode=1;
  });
}
