import {test} from "node:test";
import assert from "node:assert/strict";
import {databaseConnectionOptions} from "../src/connection-options.mjs";
test("database connection requires URL, forbids untrusted TLS and query-based endpoint overrides",()=>{
  assert.throws(()=>databaseConnectionOptions(undefined));
  assert.throws(()=>databaseConnectionOptions("postgresql://example.invalid/db?sslmode=disable"));
  assert.throws(()=>databaseConnectionOptions("postgresql://example.invalid/db?host=localhost"));
  assert.throws(()=>databaseConnectionOptions("postgresql://example.invalid/db?sslrootcert=/tmp/cert"));
  assert.deepEqual(databaseConnectionOptions("postgresql://example.invalid/db?sslmode=require&channel_binding=require").ssl,{rejectUnauthorized:true});
  assert.equal(databaseConnectionOptions("postgresql://127.0.0.1:5432/db?sslmode=disable").ssl,false);
});
