// Local disposable PostgreSQL only. No live account or Turnstile token used.
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { SellerPrelaunchSessionService, type SellerPrelaunchConfig } from "../src/modules/identity/seller-prelaunch-session.js";
import { hashPassword } from "../src/core/security/password.js";
import { signJwt, verifyJwt } from "../src/core/security/jwt.js";
import type { IDatabaseClient } from "../src/core/database/db-client.js";

assert.equal(process.env.VELNOX_QA_DISPOSABLE_CLUSTER, "1");
const port = Number(process.env.VELNOX_QA_LOCAL_PG_PORT);
assert(Number.isInteger(port) && port > 1024 && port < 65536);
const require = createRequire(import.meta.url);
const { Pool } = require(process.env.VELNOX_QA_PG_MODULE!);
const pool = new Pool({ host: "127.0.0.1", port, user: "velnox_qa", database: "postgres", ssl: false });
const db: IDatabaseClient = {
  async query<T>(sql: string, params?: unknown[]) {
    const r = await pool.query(sql, params);
    return { rows: r.rows as T[], rowCount: r.rowCount ?? r.rows.length };
  },
  async transaction<T>() { throw Error("single-statement session storage"); },
};
const origin = "https://velseller.pages.dev", buyerOrigin = "https://velshop.pages.dev";
const email = "seller-fixture@example.invalid", password = "qa-different-long-password";
const input = { email, password, turnstileToken: "local-test-challenge" };
const ip = "192.0.2.100";
const config: SellerPrelaunchConfig = {
  environment: "qa", enabled: "1", allowedEmail: email,
  databaseMarker: "a".repeat(64), jwtSecret: "b".repeat(64), rateLimitKey: "c".repeat(64),
  turnstileSecret: "fixture-only-turnstile-secret",
};
const challenge = async (token: unknown, secretKey: string | undefined, clientIp: string | undefined,
  requestOrigin: string | undefined, action: string) => {
  assert.equal(secretKey, config.turnstileSecret);
  assert.equal(clientIp, ip);
  assert.equal(requestOrigin, origin);
  assert.equal(action, "password_login");
  return token === input.turnstileToken;
};

try {
  for (const dir of ["database/clean-migrations", "workers/api/migrations"]) {
    await pool.query("DROP SCHEMA public CASCADE; CREATE SCHEMA public;");
    for (const file of readdirSync(dir).filter(x => x.endsWith(".sql")).sort()) {
      await pool.query(readFileSync(dir + "/" + file, "utf8"));
    }
    const svc = new SellerPrelaunchSessionService(db, config, challenge);
    await assert.rejects(svc.login(origin, ip, input), { status: 503 }, "missing primary marker denies");
    await pool.query("CREATE TABLE velnox_qa_environment(marker text PRIMARY KEY)");
    await pool.query("INSERT INTO velnox_qa_environment(marker) VALUES($1)", [config.databaseMarker]);
    await assert.rejects(svc.login(buyerOrigin, ip, input), { status: 503 }, "wrong portal");
    await assert.rejects(new SellerPrelaunchSessionService(db, { ...config, enabled: "0" }, challenge).login(origin, ip, input), { status: 503 });
    await assert.rejects(new SellerPrelaunchSessionService(db, { ...config, environment: "production" }, challenge).login(origin, ip, input), { status: 503 });
    await assert.rejects(new SellerPrelaunchSessionService(db, { ...config, allowedEmail: "unverified-real@example.com" }, challenge).login(origin, ip, input), { status: 503 });
    await assert.rejects(svc.login(origin, ip, { ...input, role: "owner" }), { status: 400 });

    const userId = crypto.randomUUID(), sellerId = crypto.randomUUID(), shopId = crypto.randomUUID();
    // No email proof invented; server provisioning grants this one synthetic seller
    // role and approved test shop directly, never via the public signup route.
    await pool.query("INSERT INTO users(id,email,role,status,password_hash) VALUES($1,$2,'seller','active',$3)", [userId,email,await hashPassword(password)]);
    await pool.query("INSERT INTO sellers(id,user_id,business_name,business_type,verification_status) VALUES($1,$2,'QA','individual','verified')", [sellerId,userId]);
    await pool.query("INSERT INTO shops(id,seller_id,name,slug,status) VALUES($1,$2,'QA',$3,'active')", [shopId,sellerId,shopId]);
    await assert.rejects(svc.login(origin, ip, { ...input, turnstileToken: "bad" }), { status: 403 });
    await assert.rejects(svc.login(origin, ip, { ...input, password: "different-long-password" }), { status: 401 });
    await assert.rejects(svc.login(origin, ip, { ...input, email: "not-allowed@example.invalid" }), { status: 401 });
    const session = await svc.login(origin, ip, input);
    assert.equal(session.seller.id,userId);
    assert.equal(session.seller.role,"seller");
    assert.equal(session.expiresIn,900);
    assert.equal("refreshToken" in session,false);
    const claims = await verifyJwt(session.accessToken, config.jwtSecret!);
    assert.equal(claims.iss,"velnox-seller-prelaunch");
    assert.equal(claims.aud,"velseller.pages.dev");
    const row = (await pool.query("SELECT token_hash,revoked FROM refresh_tokens WHERE id=$1",[claims.sid])).rows[0];
    assert(/^seller-prelaunch:[a-f0-9]{64}$/.test(row.token_hash));
    assert.equal(row.revoked,false);
    assert.equal((await pool.query("SELECT email_verified_at FROM users WHERE id=$1",[userId])).rows[0].email_verified_at,null);
    assert.equal((await svc.authorize(origin,session.accessToken)).sub,userId);
    await assert.rejects(svc.authorize(buyerOrigin,session.accessToken), { status: 503 });
    const badAud=await signJwt({...claims,aud:"velnox-marketplace"},config.jwtSecret!);
    await assert.rejects(svc.authorize(origin,badAud),{status:401});
    const buyerSig=await signJwt({...claims}, "d".repeat(64));
    await assert.rejects(svc.authorize(origin,buyerSig),{status:401});
    const ordinarySession=crypto.randomUUID();
    await pool.query("INSERT INTO refresh_tokens(id,user_id,token_hash,expires_at) VALUES($1,$2,$3,NOW()+INTERVAL '10 minutes')",[ordinarySession,userId,"e".repeat(64)]);
    const ordinaryJWT=await signJwt({...claims,sid:ordinarySession},config.jwtSecret!);
    await assert.rejects(svc.authorize(origin,ordinaryJWT),{status:401});

    for (const change of [
      ["UPDATE users SET role='customer' WHERE id=$1",userId,"UPDATE users SET role='seller' WHERE id=$1"],
      ["UPDATE users SET status='suspended' WHERE id=$1",userId,"UPDATE users SET status='active' WHERE id=$1"],
      ["UPDATE sellers SET verification_status='pending' WHERE id=$1",sellerId,"UPDATE sellers SET verification_status='verified' WHERE id=$1"],
      ["UPDATE shops SET status='suspended' WHERE id=$1",shopId,"UPDATE shops SET status='active' WHERE id=$1"],
    ]) {
      await pool.query(change[0],[change[1]]);
      await assert.rejects(svc.authorize(origin,session.accessToken),{status:401});
      await pool.query(change[2],[change[1]]);
    }
    await svc.logout(origin,session.accessToken);
    await assert.rejects(svc.authorize(origin,session.accessToken),{status:401});
    assert.equal((await pool.query("SELECT revoked FROM refresh_tokens WHERE id=$1",[ordinarySession])).rows[0].revoked,false);
    const next=await svc.login(origin,ip,input);
    const nextClaims=await verifyJwt(next.accessToken,config.jwtSecret!);
    await pool.query("UPDATE refresh_tokens SET expires_at=NOW()-INTERVAL '1 second' WHERE id=$1",[nextClaims.sid]);
    await assert.rejects(svc.authorize(origin,next.accessToken),{status:401});
    // Four prior attempts on the exact allowlisted email (bad CAPTCHA,
    // bad password, first login, second login). Four more are permitted;
    // the ninth is rejected by persistent PostgreSQL counters before CAPTCHA.
    for(let i=0;i<4;i++) await assert.rejects(
      svc.login(origin,ip,{...input,turnstileToken:"bad"}),{status:403});
    await assert.rejects(svc.login(origin,ip,input),{status:429});
    await pool.query("DELETE FROM velnox_qa_environment");
    await assert.rejects(svc.authorize(origin,next.accessToken),{status:503});
    console.log("PASS "+dir+": marker and exact seller origin; allowlist/password/challenge fixture; no email proof/refresh; separate signer/audience and namespaced session; role/status/shop drift, revocation and expiry; buyer session unchanged");
  }
} finally { await pool.end(); }
