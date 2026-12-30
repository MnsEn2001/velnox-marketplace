// All fixtures are local in-memory PostgreSQL; no production DSN is used.
import assert from "node:assert/strict";
import {readdirSync,readFileSync} from "node:fs";
import {resolve} from "node:path";
import {pathToFileURL} from "node:url";
import {createHmac} from "node:crypto";
const root=process.env.VELNOX_SOCIAL_PGLITE_ROOT;
assert(root);
const {PGlite}=await import(pathToFileURL(resolve(root,"dist/index.js")));
const {pgcrypto}=await import(pathToFileURL(resolve(root,"dist/contrib/pgcrypto.js")));
const id=n=>"79000000-0000-4000-8000-"+String(n).padStart(12,"0");
const h=c=>c.repeat(64);
for(const dir of ["workers/api/migrations","database/clean-migrations"]){
 const db=new PGlite({extensions:{pgcrypto}});
 try{
  for(const file of readdirSync(dir).filter(f=>f.endsWith(".sql")).sort()){
   if(file.startsWith("0081_")){
    // Simulate pre-existing scoped runtime grant: OR REPLACE must preserve it.
    await db.exec("CREATE ROLE google_setup_runtime NOLOGIN; GRANT USAGE ON SCHEMA velnox_marketplace_auth TO google_setup_runtime; GRANT EXECUTE ON FUNCTION velnox_marketplace_auth.social_consume(text,text,text,text) TO google_setup_runtime");
   }
   try{await db.exec(readFileSync(resolve(dir,file),"utf8"))}catch(e){throw Error(dir+"/"+file+": "+e.message)}
  }
  const q=(sql,params=[])=>db.query(sql,params);
  const hash="$velnox-bcrypt12-hmac-v1$$2a$12$"+"a".repeat(53),a=id(1),b=id(2),seller=id(3),staff=id(4);
  for(const [u,role] of [[a,"customer"],[b,"customer"],[seller,"seller"],[staff,"center_admin"]]){
   await q("INSERT INTO public.users(id,email,name,role) VALUES($1,$2,'Fixture',$3)",[u,u+"@example.invalid",role]);
   await q("INSERT INTO velnox_marketplace_auth.credentials(user_id,password_hash) VALUES($1,$2)",[u,hash]);
  }
  for(const [u,digest,surface] of [[a,h("a"),"web"],[b,h("b"),"web"],[seller,h("c"),"web"],[staff,h("d"),"web"]])
   await q("INSERT INTO velnox_marketplace_auth.sessions(token_hash,user_id,surface) VALUES($1,$2,$3)",[digest,u,surface]);
  const call=async(fn,args)=>(await q(`SELECT velnox_marketplace_auth.${fn}(${args.map((_,i)=>"$"+(i+1)).join(",")}) AS ok`,args)).rows[0].ok;
  const start=(s,browser,provider,surface,digest)=>call("social_start",[s,browser,provider,surface,digest,h("e"),h("f")]);
  const consume=async(s,browser,provider,surface)=>(await q("SELECT * FROM velnox_marketplace_auth.social_consume($1,$2,$3,$4)",[s,browser,provider,surface])).rows;
  const link=(d,s,p,sub)=>call("social_link",[d,s,p,sub]);
  const issue=(p,sub,t,s)=>call("social_issue",[p,sub,t,s]);
  assert.equal(await start(h("1"),h("2"),"google","web",h("a")),true);
  assert.deepEqual(await consume(h("1"),h("3"),"google","web"),[]);
  assert.deepEqual(await consume(h("1"),h("2"),"line","web"),[]);
  assert.deepEqual(await consume(h("1"),h("2"),"google","seller-web"),[]);
  assert.deepEqual(await consume(h("1"),h("2"),"google","web"),[{verifier:h("e"),nonce:h("f"),link_digest:h("a")}]);
  assert.deepEqual(await consume(h("1"),h("2"),"google","web"),[]);
  assert.equal(await issue("google","not-linked",h("4"),"web"),false);
  assert.equal(await link(h("a"),"web","google","a-sub"),true);
  assert.equal(await link(h("a"),"web","line","a-line"),true);
  assert.equal(await link(h("b"),"web","google","a-sub"),false);
  assert.equal(await link(h("a"),"web","google","different"),false);
  assert.equal(await link(h("d"),"web","google","staff"),false);
  assert.equal(await link(h("a"),"seller-web","line","cross"),false);
  assert.equal(await issue("google","a-sub",h("4"),"seller-web"),false);
  assert.equal(await issue("google","a-sub",h("4"),"web"),true);
  assert.equal(await issue("line","a-line",h("5"),"web"),true);
  assert.equal((await q("SELECT user_id FROM velnox_marketplace_auth.principal($1,'web')",[h("4")])).rows[0].user_id,a);
  assert.equal((await q("SELECT user_id FROM velnox_marketplace_auth.principal($1,'web')",[h("5")])).rows[0].user_id,a);
  assert.equal(await call("social_linked",[h("a"),"web","google"]),true);
  assert.equal(await call("social_linked",[h("b"),"web","google"]),false);
  await q("INSERT INTO public.sellers(id,user_id,business_name,business_type) VALUES($1,$2,'Fixture seller','individual')",[id(5),seller]);
  await q("INSERT INTO public.shops(id,seller_id,name,slug) VALUES($1,$2,'Fixture shop','social-fixture')",[id(6),id(5)]);
  assert.equal(await link(h("c"),"web","line","seller-line"),true);
  assert.equal(await issue("line","seller-line",h("6"),"seller-web"),true);
  assert.equal((await q("SELECT user_id FROM velnox_marketplace_auth.principal($1,'seller-web')",[h("6")])).rows[0].user_id,seller);
  assert.equal(await call("social_unlink",[h("a"),"web","line","wrong"]),false);
  assert.equal(await call("social_unlink",[h("a"),"web","line",hash]),true);
  assert.equal(await call("social_linked",[h("a"),"web","line"]),false);
  assert.equal(await issue("line","a-line",h("7"),"web"),false);
  assert.equal((await q("SELECT user_id FROM velnox_marketplace_auth.principal($1,'web')",[h("4")])).rows.length,0);
  assert.equal((await q("SELECT user_id FROM velnox_marketplace_auth.principal($1,'web')",[h("a")])).rows[0].user_id,a);
  await q("UPDATE public.users SET status='suspended' WHERE id=$1",[a]);
  assert.equal(await issue("google","a-sub",h("7"),"web"),false);
  await q("DELETE FROM velnox_marketplace_auth.sessions WHERE token_hash=$1",[h("b")]);
  assert.equal(await link(h("b"),"web","line","revoked"),false);
  const signup=(sub,email,t)=>call("social_google_signup",[sub,email,"Google fixture",hash,t]);
  const oldEmail=b+"@example.invalid",newEmail="google-new@example.invalid";
  assert.equal(await signup("new-google",oldEmail,h("8")),"not-linked");
  assert.equal(await signup("staff-google",staff+"@example.invalid",h("8")),"not-linked");
  assert.equal(await signup("new-google",newEmail,h("8")),"signed-in");
  const one=(await q("SELECT * FROM velnox_marketplace_auth.principal($1,'web')",[h("8")])).rows[0];
  assert.equal(one.email,newEmail);assert.equal(one.email_verified,false);
  assert.equal(await call("social_google_only",[h("8"),"web"]),true);
  assert.equal(await call("social_google_only",[h("8"),"seller-web"]),false);
  assert.equal(await signup("new-google","updated@example.invalid",h("9")),"signed-in");
  assert.equal((await q("SELECT user_id FROM velnox_marketplace_auth.principal($1,'web')",[h("9")])).rows[0].user_id,one.user_id);
  assert.equal(await signup("different-google",newEmail,h("0")),"not-linked");
  assert.equal(await issue("google","new-google",h("0"),"seller-web"),false);
  assert.equal((await q("SELECT count(*)::int AS n FROM public.users WHERE email=$1",[newEmail])).rows[0].n,1);
  await q("UPDATE public.users SET status='suspended' WHERE id=$1",[one.user_id]);
  assert.equal(await signup("new-google","another@example.invalid",h("0")),"failed");
  assert.equal((await q("SELECT count(*)::int AS n FROM public.users WHERE email='another@example.invalid'")).rows[0].n,0);
  // Google-only password enrollment: disposable DB/KDF fixture, no actual account.
  const setupSession=h("1"),otherSession=h("2"),mobileSession=h("3");
  const setupEmail="password-setup@example.invalid",setupSubject="google-password-setup";
  const prehash=createHmac("sha256",Buffer.from("e".repeat(64),"hex"))
   .update("velnox/provisional/password/v1\0Fixture8Password").digest("hex");
  const newHash="$velnox-bcrypt12-hmac-v1$"+(await q("SELECT velnox_provisional_kdf.bcrypt12($1,NULL) AS value",[prehash])).rows[0].value;
  assert.notEqual(newHash,hash);
  assert.equal(await signup(setupSubject,setupEmail,setupSession),"signed-in");
  const actor=(await q("SELECT user_id FROM velnox_marketplace_auth.principal($1,'web')",[setupSession])).rows[0].user_id;
  assert.equal(await issue("google",setupSubject,otherSession,"web"),true);
  const passwordStart=(s,browser,digest,desired=newHash)=>call("social_google_password_start",[s,browser,digest,h("e"),h("f"),desired]);
  const consumeV2=async(s,browser,provider,surface)=>(await q("SELECT * FROM velnox_marketplace_auth.social_consume_v2($1,$2,$3,$4)",[s,browser,provider,surface])).rows;
  const finishPassword=(digest,subject,desired=newHash)=>call("social_google_set_password",[digest,subject,desired]);
  const oldState=h("4"),newState=h("5"),browser=h("6");
  assert.equal(await passwordStart(oldState,browser,h("d")),false,"staff denied");
  assert.equal(await passwordStart(oldState,browser,h("c")),false,"ordinary seller denied");
  assert.equal(await passwordStart(oldState,browser,h("8")),false,"suspended actor denied");
  assert.equal(await passwordStart(oldState,browser,setupSession,"invalid"),false,"non-KDF hash denied");
  assert.equal(await passwordStart(oldState,browser,setupSession),true);
  assert.equal(await passwordStart(newState,browser,setupSession),true,"new attempt supersedes previous pending state");
  assert.deepEqual(await consumeV2(oldState,browser,"google","web"),[]);
  assert.deepEqual(await consumeV2(newState,h("7"),"google","web"),[]);
  assert.deepEqual(await consumeV2(newState,browser,"line","web"),[]);
  assert.deepEqual(await consumeV2(newState,browser,"google","seller-web"),[]);
  assert.deepEqual(await consume(newState,browser,"google","web"),[],"legacy worker must never interpret pending setup as linking");
  const setupProof=(await consumeV2(newState,browser,"google","web"))[0];
  assert.deepEqual(setupProof,{verifier:h("e"),nonce:h("f"),link_digest:setupSession,password_setup_hash:newHash});
  assert.deepEqual(await consumeV2(newState,browser,"google","web"),[],"state one-use");
  assert.equal(await finishPassword(setupProof.link_digest,"a-sub",setupProof.password_setup_hash),false,"different Google subject, even if linked elsewhere");
  assert.equal(await finishPassword(h("d"),setupSubject),false,"staff denied");
  assert.equal(await finishPassword(h("c"),setupSubject),false,"ordinary account denied");
  assert.equal(await finishPassword(setupSession,setupSubject,"invalid"),false);
  assert.equal((await q("SELECT password_hash FROM velnox_marketplace_auth.password_lookup($1)",[setupEmail])).rows[0].password_hash,hash);
  const expiredState=h("7");
  assert.equal(await passwordStart(expiredState,browser,setupSession),true);
  await q("UPDATE velnox_marketplace_auth.social_states SET expires_at=now()-interval '1 second' WHERE state_hash=$1",[expiredState]);
  assert.deepEqual(await consumeV2(expiredState,browser,"google","web"),[],"expired state");
  const revokedState=h("8");
  assert.equal(await passwordStart(revokedState,browser,otherSession),true);
  const revokedProof=(await consumeV2(revokedState,browser,"google","web"))[0];
  await call("revoke_session",[otherSession,"web"]);
  assert.equal(await finishPassword(revokedProof.link_digest,setupSubject,revokedProof.password_setup_hash),false,"revoked during redirect");
  const wrongSurface="98".repeat(32);
  await q("INSERT INTO velnox_marketplace_auth.sessions(token_hash,user_id,surface) VALUES($1,$2,'mobile')",[wrongSurface,actor]);
  assert.equal(await passwordStart(h("0"),browser,wrongSurface),false);
  assert.equal(await finishPassword(wrongSurface,setupSubject),false);
  // Test actual KDF match and credential CAS, with another live session/pending state.
  assert.equal(await issue("google",setupSubject,otherSession,"web"),true);
  assert.equal(await passwordStart(h("0"),browser,otherSession),true);
  assert.equal(await passwordStart(newState,browser,setupSession),true);
  const proof=(await consumeV2(newState,browser,"google","web"))[0];
  assert.equal(await finishPassword(proof.link_digest,setupSubject,proof.password_setup_hash),true);
  assert.equal(await call("social_google_only",[setupSession,"web"]),false);
  assert.equal(await call("social_linked",[setupSession,"web","google"]),true);
  assert.equal((await q("SELECT user_id FROM velnox_marketplace_auth.principal($1,'web')",[setupSession])).rows[0].user_id,actor);
  assert.equal((await q("SELECT * FROM velnox_marketplace_auth.sessions WHERE user_id=$1",[actor])).rows.length,1);
  assert.equal((await q("SELECT * FROM velnox_marketplace_auth.social_states WHERE link_digest=$1",[otherSession])).rows.length,0);
  const lookup=(await q("SELECT * FROM velnox_marketplace_auth.password_lookup($1)",[setupEmail])).rows[0];
  assert.equal(lookup.user_id,actor);assert.equal(lookup.password_hash,newHash);
  assert.equal((await q("SELECT velnox_provisional_kdf.bcrypt12($1,$2) AS value",[prehash,newHash.slice("$velnox-bcrypt12-hmac-v1$".length)])).rows[0].value,"match");
  assert.equal(await call("issue_session",[actor,hash,mobileSession,"mobile"]),false,"old random hash no longer accepted");
  assert.equal(await call("issue_session",[actor,newHash,mobileSession,"mobile"]),true,"existing native session path accepts enrolled password");
  assert.equal(await finishPassword(setupSession,setupSubject,newHash),false,"already enrolled is not passwordless");
  assert.equal(await passwordStart(h("0"),browser,setupSession),false,"ordinary users use normal password change");
  assert.equal(await issue("google",setupSubject,h("0"),"web"),true,"Google still linked and usable");
  // An ordinary OAuth state still traverses v2.
  assert.equal(await start(newState,browser,"google","web",null),true);
  assert.deepEqual(await consumeV2(newState,browser,"google","web"),[{verifier:h("e"),nonce:h("f"),link_digest:null,password_setup_hash:null}]);
  // New functions are opt-in: old runtime grant preserved, no new implicit grant.
  assert.equal((await q("SELECT has_function_privilege('google_setup_runtime','velnox_marketplace_auth.social_consume(text,text,text,text)','EXECUTE') AS allowed")).rows[0].allowed,true);
  assert.equal((await q("SELECT has_function_privilege('google_setup_runtime','velnox_marketplace_auth.social_google_password_start(text,text,text,text,text,text)','EXECUTE') AS allowed")).rows[0].allowed,false);
  assert.equal((await q("SELECT has_function_privilege('google_setup_runtime','velnox_marketplace_auth.social_consume_v2(text,text,text,text)','EXECUTE') AS allowed")).rows[0].allowed,false);
  assert.equal((await q("SELECT has_function_privilege('google_setup_runtime','velnox_marketplace_auth.social_google_set_password(text,text,text)','EXECUTE') AS allowed")).rows[0].allowed,false);
  const scopedSession="ab".repeat(32),scopedSubject="google-setup-runtime-fixture",scopedState="cd".repeat(32);
  assert.equal(await signup(scopedSubject,"scoped-google@example.invalid",scopedSession),"signed-in");
  await db.exec("GRANT EXECUTE ON FUNCTION velnox_marketplace_auth.social_google_password_start(text,text,text,text,text,text), velnox_marketplace_auth.social_consume_v2(text,text,text,text), velnox_marketplace_auth.social_google_set_password(text,text,text) TO google_setup_runtime; SET ROLE google_setup_runtime");
  await assert.rejects(q("SELECT * FROM velnox_marketplace_auth.social_states"),e=>e.code==="42501");
  await assert.rejects(q("UPDATE velnox_marketplace_auth.credentials SET password_hash=$1",[newHash]),e=>e.code==="42501");
  assert.equal(await passwordStart(scopedState,browser,scopedSession),true);
  const scopedProof=(await consumeV2(scopedState,browser,"google","web"))[0];
  assert.equal(await finishPassword(scopedProof.link_digest,scopedSubject,scopedProof.password_setup_hash),true);
  await db.exec("RESET ROLE");
  assert.equal((await q("SELECT password_hash FROM velnox_marketplace_auth.credentials WHERE user_id=$1",[staff])).rows[0].password_hash,hash);
  assert.equal((await q("SELECT * FROM velnox_marketplace_auth.principal($1,'seller-web')",[h("6")])).rows[0].user_id,seller);
  // Verify PUBLIC cannot access the new RPCs even if it has schema usage.
  await db.exec("CREATE ROLE google_setup_unprivileged NOLOGIN; GRANT USAGE ON SCHEMA velnox_marketplace_auth TO google_setup_unprivileged; SET ROLE google_setup_unprivileged");
  await assert.rejects(passwordStart(newState,browser,setupSession),e=>e.code==="42501");
  await assert.rejects(consumeV2(newState,browser,"google","web"),e=>e.code==="42501");
  await assert.rejects(finishPassword(setupSession,setupSubject),e=>e.code==="42501");
  await assert.rejects(q("SELECT password_setup_hash FROM velnox_marketplace_auth.social_states"),e=>e.code==="42501");
  await db.exec("RESET ROLE");
  await db.exec("CREATE ROLE social_unprivileged NOLOGIN; SET ROLE social_unprivileged");
  await assert.rejects(signup("unauthorized","unauth@example.invalid",h("0")),e=>e.code==="42501");
  await assert.rejects(q("SELECT * FROM velnox_marketplace_auth.social_identities"),e=>e.code==="42501");
  await assert.rejects(issue("line","seller-line",h("7"),"web"),e=>e.code==="42501");
  await db.exec("RESET ROLE");
  console.log("PASS",dir,"one-use provider+browser+surface state, linked subject, no auto-link, seller scope, staff denied, revoked/suspended denied, Google password setup and native KDF, no public grants");
 }finally{await db.close()}
}
