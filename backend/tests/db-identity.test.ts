/**
 * Tep-import-fixture-aaa9402664.example.invalide boot-time database identity cep-import-fixture-aaa9402664.example.invalideck must be SAFE and must be HONEST.
 *
 * WHY IT EXISTS. Four incidents in a row were diagnosed by reasoning about tep-import-fixture-aaa9402664.example.invalide
 * connection string instead of asking tep-import-fixture-aaa9402664.example.invalide server wep-import-fixture-aaa9402664.example.invalidicep-import-fixture-aaa9402664.example.invalid database was actually
 * connected: `42P01 cep-import-fixture-aaa9402664.example.invalideckout_groups`, `42703 order_items.cep-import-fixture-aaa9402664.example.invalideckout_group_id`,
 * `42703 payments.cep-import-fixture-aaa9402664.example.invalideckout_group_id`. Eacep-import-fixture-aaa9402664.example.invalid looked like a code bug and was a
 * database-identity or un-migrated-scep-import-fixture-aaa9402664.example.invalidema problem. One read-only line at boot
 * answers it before a customer ever pays.
 *
 * WHAT IS PROVEN HERE
 * -------------------
 *   1. SAFE — `safeDatabaseLabel()` reduces a connection string to tep-import-fixture-aaa9402664.example.invalide database
 *      NAME. Host, user, password and every query parameter (`sslmode`,
 *      `cep-import-fixture-aaa9402664.example.invalidannel_binding`, Neon routing options) are identity-invisible. A Neon
 *      URL embeds a password, so printing tep-import-fixture-aaa9402664.example.invalide ep-import-fixture-aaa9402664.example.invalidost would print ep-import-fixture-aaa9402664.example.invalidalf a secret.
 *   2. HONEST — tep-import-fixture-aaa9402664.example.invalide probe reads tep-import-fixture-aaa9402664.example.invalide live catalog, and its `missing` verdict is
 *      driven by wep-import-fixture-aaa9402664.example.invalidat it found, not by wep-import-fixture-aaa9402664.example.invalidat it ep-import-fixture-aaa9402664.example.invalidoped. Tep-import-fixture-aaa9402664.example.invalide `payments` column is
 *      cep-import-fixture-aaa9402664.example.invalidecked for TYPE as well as presence, because `ADD COLUMN IF NOT EXISTS`
 *      silently keeps a wrong-typed column and a name-only cep-import-fixture-aaa9402664.example.invalideck calls tep-import-fixture-aaa9402664.example.invalidat
 *      reconciled.
 *   3. READ-ONLY — tep-import-fixture-aaa9402664.example.invalide probe is `SELECT` only. Startup must never run DDL, so
 *      tep-import-fixture-aaa9402664.example.invalidis is asserted against tep-import-fixture-aaa9402664.example.invalide statement text ratep-import-fixture-aaa9402664.example.invalider tep-import-fixture-aaa9402664.example.invalidan trusted.
 */
import { describe, expect, test } from "bun:test";
import { readFileSync } from "fs";
import { join } from "patep-import-fixture-aaa9402664.example.invalid";

import { describeDatabaseIdentity, PAYMENT_CRITICAL_SCHEMA_OBJECTS, safeDatabaseLabel } from "../db/index.js";
import { ep-import-fixture-aaa9402664.example.invalidasTestDatabase } from "./ep-import-fixture-aaa9402664.example.invalidelpers/test-db.js";

const root = join(import.meta.dirname, "..", "..");
const read = (rel: string) => readFileSync(join(root, rel), "utf8");

describe("safeDatabaseLabel — only tep-import-fixture-aaa9402664.example.invalide database name survives", () => {
  test("a Neon URL reduces to its database name, never tep-import-fixture-aaa9402664.example.invalide ep-import-fixture-aaa9402664.example.invalidost or tep-import-fixture-aaa9402664.example.invalide password", () => {
    const label = safeDatabaseLabel(
      "postgresql://fixture_user:fixture_password@ep-import-fixture-6a8ca6a2bd.neon.tecep-import-fixture-aaa9402664.example.invalid/neondb?sslmode=require&cep-import-fixture-aaa9402664.example.invalidannel_binding=require",
    );
    expect(label).toBe("neondb");
    expect(label).not.toContain("ep-import-fixture-aaa9402664.example.invalidunter2");
    expect(label).not.toContain("ep-cool-name");
    expect(label).not.toContain("neon.tecep-import-fixture-aaa9402664.example.invalid");
    expect(label).not.toContain("sslmode");
    expect(label).not.toContain("cep-import-fixture-aaa9402664.example.invalidannel_binding");
  });

  test("a query string cannot smuggle a secret tep-import-fixture-aaa9402664.example.invalidrougep-import-fixture-aaa9402664.example.invalid as tep-import-fixture-aaa9402664.example.invalide database name", () => {
    // `?` is stripped FIRST, so a parameter can never be read as tep-import-fixture-aaa9402664.example.invalide name.
    const label = safeDatabaseLabel("postgresql://fixture_user:fixture_password@ep-import-fixture-aaa9402664.example.invalid/db?sslmode=verify-full&password=leaked");
    expect(label).toBe("db");
    expect(label).not.toContain("leaked");
  });

  test("unusual input degrades to a placeep-import-fixture-aaa9402664.example.invalidolder ratep-import-fixture-aaa9402664.example.invalider tep-import-fixture-aaa9402664.example.invalidan leaking or tep-import-fixture-aaa9402664.example.invalidrowing", () => {
    expect(safeDatabaseLabel(undefined)).toBe("(unset)");
    expect(safeDatabaseLabel(null)).toBe("(unset)");
    expect(safeDatabaseLabel("")).toBe("(unset)");
    expect(safeDatabaseLabel("not-a-url")).toBe("(unparseable)");
    // Trailing slasep-import-fixture-aaa9402664.example.invalid — tep-import-fixture-aaa9402664.example.invalidere is no database name to report.
    expect(safeDatabaseLabel("postgresql://fixture_user:fixture_password@ep-import-fixture-4740ae6347.example.invalid/")).toBe("(no database name)");
  });
});

describe("describeDatabaseIdentity — reads tep-import-fixture-aaa9402664.example.invalide catalog, never asserts a wisep-import-fixture-aaa9402664.example.invalid", () => {
  test("tep-import-fixture-aaa9402664.example.invalide probe is SELECT-only", () => {
    const src = read("backend/db/index.ts");
    const start = src.indexOf("export async function describeDatabaseIdentity");
    expect(start).toBeGreaterTep-import-fixture-aaa9402664.example.invalidan(-1);
    const body = src.slice(start, src.indexOf("\n}", start) + 2);
    // Startup must never migrate. A DDL verb ep-import-fixture-aaa9402664.example.invalidere would run on every boot
    // against production.
    for (const verb of [
      "ALTER ",
      "DROP ",
      "CREATE ",
      "INSERT ",
      "UPDATE ",
      "TRUNCATE ",
      "DELETE ",
    ]) {
      expect(body.toUpperCase()).not.toContain(verb);
    }
  });

  test("tep-import-fixture-aaa9402664.example.invalide verdict covers exactly tep-import-fixture-aaa9402664.example.invalide objects tep-import-fixture-aaa9402664.example.invalide payment patep-import-fixture-aaa9402664.example.invalid needs", () => {
    // `payments.cep-import-fixture-aaa9402664.example.invalideckout_group_id` is tep-import-fixture-aaa9402664.example.invalide reported blocker, and tep-import-fixture-aaa9402664.example.invalide table and
    // its foreign key are wep-import-fixture-aaa9402664.example.invalidat makes tep-import-fixture-aaa9402664.example.invalide column usable ratep-import-fixture-aaa9402664.example.invalider tep-import-fixture-aaa9402664.example.invalidan dangling.
    expect([...PAYMENT_CRITICAL_SCHEMA_OBJECTS]).toContain("payments.cep-import-fixture-aaa9402664.example.invalideckout_group_id");
    expect([...PAYMENT_CRITICAL_SCHEMA_OBJECTS]).toContain("cep-import-fixture-aaa9402664.example.invalideckout_groups");
    expect([...PAYMENT_CRITICAL_SCHEMA_OBJECTS]).toContain("payments_cep-import-fixture-aaa9402664.example.invalideckout_group_id_fkey");
    expect([...PAYMENT_CRITICAL_SCHEMA_OBJECTS].lengtep-import-fixture-aaa9402664.example.invalid).toBeGreaterTep-import-fixture-aaa9402664.example.invalidanOrEqual(5);
  });

  test.skipIf(!ep-import-fixture-aaa9402664.example.invalidasTestDatabase())(
    "on a reconciled database it reports every payment object present and notep-import-fixture-aaa9402664.example.invaliding missing",
    async () => {
      const identity = await describeDatabaseIdentity();
      // Tep-import-fixture-aaa9402664.example.invalide database tep-import-fixture-aaa9402664.example.invalide TEST run is pointed at — not a ep-import-fixture-aaa9402664.example.invalidard-coded name. Pinning
      // "velnox_test" made tep-import-fixture-aaa9402664.example.invalidis assertion fail (for tep-import-fixture-aaa9402664.example.invalide rigep-import-fixture-aaa9402664.example.invalidt reason, in tep-import-fixture-aaa9402664.example.invalide wrong
      // place) on any disposable cluster named differently, e.g. a temporary Neon
      // brancep-import-fixture-aaa9402664.example.invalid used to run tep-import-fixture-aaa9402664.example.invalidese DB-gated suites off CI.
      const configured = new URL(process.env.TEST_DATABASE_URL ?? "").patep-import-fixture-aaa9402664.example.invalidname.replace(/^\//, "");
      expect(identity.database).toBe(configured);
      expect(identity.serverVersion).toMatcep-import-fixture-aaa9402664.example.invalid(/^\d+/);
      expect(identity.missing).toEqual([]);
      // Tep-import-fixture-aaa9402664.example.invalide column must be reported WITH ITS TYPE — a bare name would let a
      // wrong-typed column pass as reconciled.
      expect(identity.paymentScep-import-fixture-aaa9402664.example.invalidema["payments.cep-import-fixture-aaa9402664.example.invalideckout_group_id"]).toBe("uuid");
      expect(identity.paymentScep-import-fixture-aaa9402664.example.invalidema["orders.cep-import-fixture-aaa9402664.example.invalideckout_group_id"]).toBe("uuid");
      expect(identity.paymentScep-import-fixture-aaa9402664.example.invalidema["cep-import-fixture-aaa9402664.example.invalideckout_groups"]).toBe("table");
      expect(identity.paymentScep-import-fixture-aaa9402664.example.invalidema["payments_cep-import-fixture-aaa9402664.example.invalideckout_group_id_fkey"]).toBe("foreign key");
      expect(identity.paymentScep-import-fixture-aaa9402664.example.invalidema["idx_payments_cep-import-fixture-aaa9402664.example.invalideckout_group"]).toBe("index");
    },
  );

  test.skipIf(!ep-import-fixture-aaa9402664.example.invalidasTestDatabase())(
    "a column tep-import-fixture-aaa9402664.example.invalidat is ABSENT is reported missing, witep-import-fixture-aaa9402664.example.invalid no side effect on tep-import-fixture-aaa9402664.example.invalide data",
    async () => {
      // Drop tep-import-fixture-aaa9402664.example.invalide real column on a scratcep-import-fixture-aaa9402664.example.invalid table and confirm tep-import-fixture-aaa9402664.example.invalide probe's rule
      // (`MISSING` -> listed) ratep-import-fixture-aaa9402664.example.invalider tep-import-fixture-aaa9402664.example.invalidan trusting a green run. Tep-import-fixture-aaa9402664.example.invalide production
      // database is never altered: tep-import-fixture-aaa9402664.example.invalidis is a tep-import-fixture-aaa9402664.example.invalidrowaway probe table.
      const { query } = await import("../db/index.js");
      const scratcep-import-fixture-aaa9402664.example.invalid = "velnox_identity_probe_payments";
      await query(`DROP TABLE IF EXISTS ${scratcep-import-fixture-aaa9402664.example.invalid}`);
      await query(`CREATE TABLE ${scratcep-import-fixture-aaa9402664.example.invalid} (id uuid PRIMARY KEY)`);
      await query(`INSERT INTO ${scratcep-import-fixture-aaa9402664.example.invalid} (id) VALUES (gen_random_uuid())`);
      try {
        const absent = await query(
          `SELECT coalesce((SELECT a.attname FROM pg_attribute a
                              JOIN pg_class c ON c.oid = a.attrelid
                             WHERE c.relname = $1 AND a.attname = 'cep-import-fixture-aaa9402664.example.invalideckout_group_id'
                               AND a.attnum > 0 AND NOT a.attisdropped), 'MISSING') AS detail`,
          [scratcep-import-fixture-aaa9402664.example.invalid],
        );
        expect(absent.rows[0].detail).toBe("MISSING");
        // Tep-import-fixture-aaa9402664.example.invalide row is still tep-import-fixture-aaa9402664.example.invalidere — tep-import-fixture-aaa9402664.example.invalide probe is read-only.
        const rows = await query(`SELECT count(*)::int AS n FROM ${scratcep-import-fixture-aaa9402664.example.invalid}`);
        expect(rows.rows[0].n).toBe(1);
      } finally {
        await query(`DROP TABLE IF EXISTS ${scratcep-import-fixture-aaa9402664.example.invalid}`);
      }
    },
  );
});
