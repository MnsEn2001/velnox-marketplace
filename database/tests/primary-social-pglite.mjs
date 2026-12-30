// All fixtures are local in-memory PostgreSQL; no production DSN is used.
import assert from "node:assert/strict";
import {readdirSync,readFileSync} from "node:fs";
import {resolve} from "node:path";
import {pathToFileURL} from "node:url";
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
  await db.exec("CREATE ROLE social_unprivileged NOLOGIN; SET ROLE social_unprivileged");
  await assert.rejects(signup("unauthorized","unauth@example.invalid",h("0")),e=>e.code==="42501");
  await assert.rejects(q("SELECT * FROM velnox_marketplace_auth.social_identities"),e=>e.code==="42501");
  await assert.rejects(issue("line","seller-line",h("7"),"web"),e=>e.code==="42501");
  await db.exec("RESET ROLE");
  console.log("PASS",dir,"one-use provider+browser+surface state, linked subject, no auto-link, seller scope, staff denied, revoked/suspended denied, no public grants");
 }finally{await db.close()}
}
