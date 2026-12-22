import {describe,it,expect} from "bun:test";
import type {IDatabaseClient} from "../src/core/database/db-client.js";
import {requireQaDatabase} from "../src/modules/identity/qa-database.js";
const env={ENVIRONMENT:"qa",AUTH_EMAIL_MODE:"resend-test",AUTH_QA_DB_MARKER:"b".repeat(64)};
const db=(ok:boolean)=>({query:async (_:string,args:unknown[])=>{expect(args).toEqual([env.AUTH_QA_DB_MARKER]);return {rows:[{ok}],rowCount:1};}} as unknown as IDatabaseClient);
describe("QA DB marker",()=>{
 it("requires exact branch marker even if email config is set",async()=>{
  await expect(requireQaDatabase(env,db(true))).resolves.toBeUndefined();
  await expect(requireQaDatabase(env,db(false))).rejects.toThrow();
  await expect(requireQaDatabase({...env,ENVIRONMENT:"production"},db(true))).rejects.toThrow();
  await expect(requireQaDatabase({...env,AUTH_QA_DB_MARKER:undefined},db(true))).rejects.toThrow();
 });
});
