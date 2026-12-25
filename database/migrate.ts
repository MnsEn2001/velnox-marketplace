#!/usr/bin/env node
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { Migrator } from "./src/migrator.ts";
import { databaseConnectionOptions } from "./src/connection-options.mjs";

const MIGRATIONS_DIR = join(dirname(fileURLToPath(import.meta.url)), "migrations");

async function main() {
  const command = process.argv[2] ?? "status";
  if (!["status","up","check","check-files"].includes(command)) throw new Error("Unknown migration command");
  if (command === "check-files") {
    const files = await Migrator.readMigrationFiles(MIGRATIONS_DIR);
    if (!files.length) throw new Error("No legacy migration files");
    console.log("Legacy migration files (not the primary marketplace):");
    for (const f of files) console.log(`${f.name} ${f.checksum}`);
    return;
  }
  if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL required");
  if (command === "up" && process.env.VELNOX_LEGACY_MIGRATION_CONFIRM !== "1")
    throw new Error("Legacy migration is disabled unless explicitly confirmed");
  const imported = await import("pg");
  const pg = imported.default ?? imported;
  const db = new pg.Client(databaseConnectionOptions(process.env.DATABASE_URL));
  let tx=false,locked=false;
  try {
    await db.connect();
    // The split primary lineage has a different historical baseline. Never apply
    // the legacy CLI to it or any untracked nonempty application database.
    if (command==="up") {
      await db.query("SELECT pg_advisory_lock(87721431)");
      locked=true;
    } else {
      await db.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
      tx=true;
    }
    await db.query("SET search_path TO public");
    const {rows:[state]} = await db.query(`SELECT
      to_regnamespace('velnox_marketplace_auth') IS NOT NULL OR
      to_regclass('public.velnox_original_storefront_products') IS NOT NULL OR
      to_regclass('public.velnox_marketplace_public_catalog') IS NOT NULL AS split,
      to_regclass('public._velnox_migrations') IS NOT NULL AS ledger,
      EXISTS(SELECT 1 FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace
        WHERE n.nspname='public' AND c.relkind IN ('r','p','v','m','f') AND c.relname<>'_velnox_migrations') AS nonempty`);
    if (state.split || (state.nonempty && !state.ledger))
      throw new Error("Primary or untracked database: legacy migration refused; use the documented primary lineage");
    const plan = await Migrator.planMigrations(MIGRATIONS_DIR, db);
    // An empty ledger on a populated database also cannot prove ownership.
    if (state.nonempty && plan.applied.length===0) throw new Error("Untracked schema: legacy migration refused");
    if (command==="up") {
      const result=await Migrator.applyMigrations(MIGRATIONS_DIR, db);
      console.log(`Legacy migrations applied: ${result.appliedCount}`);
    } else {
      console.log(`Legacy migration ledger: applied=${plan.applied.length}, pending=${plan.pending.length}`);
      for(const f of plan.pending) console.log(`Pending: ${f.name}`);
      if(command==="check" && plan.pending.length) process.exitCode=1;
    }
  } finally {
    if(tx) await db.query("ROLLBACK").catch(()=>{});
    if(locked) await db.query("SELECT pg_advisory_unlock(87721431)").catch(()=>{});
    await db.end();
  }
}
main().catch(error=>{
  const message = typeof error.message==="string" && /^(Unknown migration command|No legacy migration files|DATABASE_URL required|Legacy migration is disabled|Primary or untracked database|Untracked schema|Unexpected migration ledger entry)/.test(error.message) ? error.message : "Database migration failed; check the connection, permissions and migration ledger";
  console.error(message);
  process.exitCode=1;
});
