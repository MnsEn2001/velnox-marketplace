import {test} from "node:test";
import assert from "node:assert/strict";
import {createHmac,pbkdf2Sync,randomBytes} from "node:crypto";
import {createKdfHandler} from "./index.mjs";
const secret="a".repeat(64),password="Fixture-only unicode ไทย🧪 secret";
const now=1735689600000;
const handler=createKdfHandler(secret,()=>now);
function signed(input,opts={}){
 const ts=String(opts.stamp??now),nonce=randomBytes(16).toString("hex");
 const body=typeof input==="string"?input:JSON.stringify(input);
 const sig=createHmac("sha256",Buffer.from(opts.secret??secret,"hex")).update(ts+"\n"+nonce+"\n"+body).digest("hex");
 return new Request("https://fixture.invalid/",{method:"POST",body,headers:{"content-type":"application/json","x-velnox-kdf-ts":ts,"x-velnox-kdf-nonce":nonce,"x-velnox-kdf-sig":sig}});
}
test("Node24 exact 600,000 PBKDF2 known-answer/compatibility, salt variation and rejection",async()=>{
 const first=await handler.fetch(signed({operation:"hash",password})),second=await handler.fetch(signed({operation:"hash",password}));
 assert.equal(first.status,200);assert.equal(first.headers.get("cache-control"),"no-store");
 const a=(await first.json()).hash,b=(await second.json()).hash;
 assert.notEqual(a,b);
 const [,algorithm,count,salt,hash]=a.split("$");assert.equal(algorithm,"pbkdf2-sha256");assert.equal(count,"i=600000");
 assert.equal(hash,pbkdf2Sync(password,Buffer.from(salt,"hex"),600000,32,"sha256").toString("hex"));
 const oldSalt=Buffer.alloc(16,7),oldHash=pbkdf2Sync(password,oldSalt,600000,32,"sha256");
 const old="$pbkdf2-sha256$i=600000$"+oldSalt.toString("hex")+"$"+oldHash.toString("hex");
 for(const [pw,storedHash,match] of [[password,old,true],[password,a,true],["Incorrect password fixture",a,false],[password,a.replace("600000","9999999"),false]]){
   const result=await handler.fetch(signed({operation:"verify",password:pw,storedHash}));
   assert.deepEqual(await result.json(),{ok:true,match});
 }
});
test("missing/forged/stale/replayed HMAC and non-allowlisted input fail",async()=>{
 const input={operation:"hash",password};
 assert.equal((await createKdfHandler(undefined).fetch(signed(input))).status,503);
 assert.equal((await handler.fetch(new Request("https://fixture.invalid/",{method:"POST",body:JSON.stringify(input)}))).status,403);
 assert.equal((await handler.fetch(signed(input,{secret:"b".repeat(64)}))).status,403);
 assert.equal((await handler.fetch(signed(input,{stamp:now-26000}))).status,403);
 const req=signed(input);assert.equal((await handler.fetch(req.clone())).status,200);assert.equal((await handler.fetch(req)).status,403);
 assert.equal((await handler.fetch(signed({...input,iterations:10}))).status,400);
 assert.equal((await handler.fetch(signed({...input,password:"short"}))).status,400);
 assert.equal((await handler.fetch(signed("x".repeat(5000)))).status,400);
});

test("buyer-minimum policy: exact eight chars hashes and verifies; seven rejects",async()=>{
 const candidate="Test1234";
 const r=await handler.fetch(signed({operation:"hash",password:candidate}));assert.equal(r.status,200);
 const {hash}=await r.json();
 assert.deepEqual(await (await handler.fetch(signed({operation:"verify",password:candidate,storedHash:hash}))).json(),{ok:true,match:true});
 assert.equal((await handler.fetch(signed({operation:"hash",password:"Test123"}))).status,400);
});
