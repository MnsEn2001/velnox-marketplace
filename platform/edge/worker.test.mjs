import assert from "node:assert/strict";
import test from "node:test";
import {makeWorker} from "./worker.mjs";

const req=(path,method="GET")=>new Request("https://edge.example"+path,{method});
test("liveness, readiness without an origin, and closed default routes",async()=>{
  const w=makeWorker(()=>{throw Error("unexpected call");});
  const ok=await w.fetch(req("/health/live"));
  assert.equal(ok.status,200);
  assert.deepEqual(await ok.json(),{ok:true,service:"velnox-api",layer:"edge"});
  assert.equal(ok.headers.get("cache-control"),"no-store");
  for(const env of [{},{NEST_ORIGIN:"http://origin.example"},{NEST_ORIGIN:"https://name:password@origin.example/"},{NEST_ORIGIN:"https://origin.example/here"},{NEST_ORIGIN:"https://origin.example/?q=x"}]){
    const readiness=await w.fetch(req("/health/ready"),env);
    assert.equal(readiness.status,503);
    assert.equal((await readiness.json()).origin,"not_configured");
  }
  assert.equal((await w.fetch(req("/checkout", "POST"))).status,404);
  assert.equal((await w.fetch(req("/health/ready","POST"))).headers.get("allow"),"GET");
});
test("readiness checks only the configured HTTPS endpoint with bounded request and no raw disclosure",async()=>{
  let calls=0;
  const w=makeWorker(async (target,init)=>{
    calls++;
    assert.equal(target.href,"https://nest.example/health/ready");
    assert.equal(init.redirect,"error");
    assert.ok(init.signal);
    assert.equal(init.headers.Authorization,"Bearer test-fixture");
    return new Response("origin details",{status:200});
  });
  const readiness=await w.fetch(req("/health/ready?url=https://untrusted.example"),{NEST_ORIGIN:"https://nest.example",NEST_HEALTH_TOKEN:"test-fixture"});
  assert.equal(calls,1);
  assert.equal(readiness.status,200);
  assert.equal((await readiness.json()).origin,"process_ready");
  const failure=await makeWorker(()=>{throw Error("internal")}).fetch(req("/health/ready"),{NEST_ORIGIN:"https://nest.example"});
  assert.equal(failure.status,503);
  assert.equal((await failure.json()).origin,"unavailable");
});
