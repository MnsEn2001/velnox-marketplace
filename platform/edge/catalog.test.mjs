import assert from "node:assert/strict";
import test from "node:test";
import {makeWorker} from "./worker.mjs";

const url="https://edge.example/api/v1/catalog/products";
const origin="https://velshop.pages.dev";
const env={CATALOG_DATABASE_URL:"fixture-only"};
const request=(query="",headers={Origin:origin},method="GET")=>new Request(url+query,{method,headers});
const read=()=>{throw Error("Not expected");};

test("empty is genuine, not a fallback; reads only valid fields and no privileged metadata", async()=>{
  const connection=makeWorker(undefined,async (dsn,params)=>{
    assert.equal(dsn,"fixture-only");
    assert.deepEqual(params,{q:"ชา",category:"home-living",limit:8});
    return [{id:"item",title:"ชา",category:"ของใช้",categorySlug:"home-living",priceSatang:"14900",storeName:"ร้านทดสอบ",available:true,private:"must not leak"}];
  });
  const r=await connection.fetch(request("?q="+encodeURIComponent("ชา")+"&category=home-living&limit=8"),env);
  assert.equal(r.status,200);
  assert.equal(r.headers.get("access-control-allow-origin"),origin);
  assert.equal(r.headers.has("access-control-allow-credentials"),false);
  assert.deepEqual(await r.json(),{success:true,data:[{id:"item",title:"ชา",category:"ของใช้",categorySlug:"home-living",priceSatang:14900,storeName:"ร้านทดสอบ",available:true}]});
  const empty=await makeWorker(undefined,async()=>[]).fetch(request(),env);
  assert.deepEqual(await empty.json(),{success:true,data:[]});
});

test("only allows public read route; unavailable is not empty", async()=>{
  const w=makeWorker(undefined,read);
  assert.equal((await w.fetch(request("",{Origin:"https://unrelated.pages.dev"}),env)).status,403);
  assert.equal((await w.fetch(request("",{Origin:origin},"POST"),env)).status,405);
  assert.equal((await w.fetch(request("?limit=99"),env)).status,400);
  assert.equal((await w.fetch(request("?q=a&q=b"),env)).status,400);
  assert.equal((await w.fetch(request())).status,503);
  const fail=await w.fetch(request(),env);
  assert.equal(fail.status,503);
  assert.deepEqual(await fail.json(),{success:false,error:{code:"CATALOG_UNAVAILABLE"}});
});

test("reads only active public taxonomy through the standalone GET endpoint",async()=>{
  const target="https://edge.example/api/v1/catalog/categories";
  const rows=[{slug:"fashion",name:"แฟชั่น",parentSlug:null,productCount:0,internal:"hidden"},{slug:"men-fashion",name:"แฟชั่นผู้ชาย",parentSlug:"fashion",productCount:2}];
  const calls=[];
  const worker=makeWorker(undefined,read,async(...args)=>{calls.push(args);return rows;});
  const r=await worker.fetch(new Request(target,{headers:{Origin:origin}}),env);
  assert.equal(r.status,200);
  assert.deepEqual(await r.json(),{success:true,data:rows.map(({slug,name,parentSlug,productCount})=>({slug,name,parentSlug,productCount}))});
  assert.deepEqual(calls,[["fixture-only",false]]);
  assert.equal((await worker.fetch(new Request(target,{method:"POST",headers:{Origin:origin}}),env)).status,405);
  assert.equal((await worker.fetch(new Request(target,{headers:{Origin:"https://other.pages.dev"}}),env)).status,403);
  assert.equal((await worker.fetch(new Request(target),{})).status,503);
});
