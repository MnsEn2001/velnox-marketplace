"use client";

import {useEffect, useMemo, useState} from "react";
import "./shop-catalog.css";

type Product={id:string; title:string; category:string; storeName:string; priceSatang:number; imageUrl?:string};
type CatalogState={kind:"loading"|"error"|"missing"}|{kind:"ready";items:Product[]};

function endpoint(origin:string|null) {
  try {
    const url=new URL(origin||"");
    if(url.protocol!=="https:"||url.username||url.password||url.pathname!=="/"||url.hash||url.search) return null;
    return new URL("/api/v1/catalog/products",url.origin);
  } catch {return null;}
}
function imageSource(input:unknown) {
  if(typeof input!=="string")return undefined;
  try {
    const u=new URL(input);
    return u.protocol==="https:"&&!u.username&&!u.password?u.href:undefined;
  }catch{return undefined;}
}
function parse(value:unknown):Product[] {
  if(!value||typeof value!=="object"||!("success" in value)||value.success!==true||!("data" in value)||!Array.isArray(value.data))throw new Error("Invalid response");
  const seen=new Set<string>();
  return value.data.map(item=>{
    if(!item||typeof item.id!=="string"||!item.id||seen.has(item.id)||
       typeof item.title!=="string"||!item.title.trim()||typeof item.category!=="string"||
       typeof item.storeName!=="string"||!Number.isSafeInteger(item.priceSatang)||item.priceSatang<0)throw new Error("Invalid product");
    seen.add(item.id);
    return {id:item.id,title:item.title,category:item.category,storeName:item.storeName,priceSatang:item.priceSatang,imageUrl:imageSource(item.imageUrl)};
  });
}
const baht=new Intl.NumberFormat("th-TH",{style:"currency",currency:"THB",minimumFractionDigits:0,maximumFractionDigits:2});
const translate:Record<string,string>={fashion:"แฟชั่น",tech:"ไอที",home:"บ้านและไลฟ์สไตล์",beauty:"บิวตี้"};

export default function ShopCatalog({origin}:{origin:string|null}) {
  const url=useMemo(()=>endpoint(origin),[origin]);
  const [attempt,setAttempt]=useState(0),[category,setCategory]=useState(""),[query,setQuery]=useState("");
  const [knownCategories,setKnownCategories]=useState<string[]>([]);
  const [draft,setDraft]=useState(""),[sort,setSort]=useState("default");
  const [state,setState]=useState<CatalogState>({kind:url?"loading":"missing"});
  useEffect(()=>{
    if(!url)return;
    const controller=new AbortController();
    const timer=setTimeout(()=>controller.abort("timeout"),12000);
    const request=new URL(url);
    if(query)request.searchParams.set("q",query);
    fetch(request,{signal:controller.signal,credentials:"omit",redirect:"error",cache:"no-store",referrerPolicy:"no-referrer",headers:{Accept:"application/json"}})
      .then(r=>{if(!r.ok)throw new Error("Catalog unavailable");return r.json();})
      .then(parse)
      .then(items=>{if(!controller.signal.aborted){
        setKnownCategories(known=>[...new Set([...known,...items.map(p=>p.category).filter(Boolean)])]);
        setState({kind:"ready",items});
      }})
      .catch(()=>{if(!controller.signal.aborted||controller.signal.reason==="timeout")setState({kind:"error"});})
      .finally(()=>clearTimeout(timer));
    return ()=>{clearTimeout(timer);controller.abort();};
  },[url,attempt,query]);
  const items=state.kind==="ready"?state.items:[];
  const categories=knownCategories;
  const visible=items.filter(p=>(!category||p.category===category));
  if(sort==="low")visible.sort((a,b)=>a.priceSatang-b.priceSatang);
  if(sort==="high")visible.sort((a,b)=>b.priceSatang-a.priceSatang);
  return <div className="shop-market">
    <a className="skip" href="#main">ข้ามไปยังเนื้อหา</a>
    <header><div className="bar"><img src="/logo.svg" alt="" width="36" height="36"/><strong>VelShop</strong><a href="#catalog">ตลาดสินค้า</a></div></header>
    <main id="main" tabIndex={-1}>
      <div className="shop-intro"><p className="eyebrow">VELNOX MARKETPLACE</p><h1>ตลาดสินค้า VelShop</h1><p>ค้นหาและเลือกดูสินค้าจากร้านค้า</p></div>
      <p className="shop-disclaimer">เปิดดูแค็ตตาล็อกเท่านั้น ยังไม่รับข้อมูลเข้าสู่ระบบ คำสั่งซื้อ หรือการชำระเงิน</p>
      <div id="catalog">
        <form className="shop-search" role="search" onSubmit={e=>{e.preventDefault();if(url&&query!==draft.trim()){setState({kind:"loading"});setQuery(draft.trim());}}}>
          <label htmlFor="market-query">ค้นหาสินค้า</label>
          <div><input id="market-query" type="search" value={draft} maxLength={80} onChange={e=>setDraft(e.target.value)}/><button type="submit">ค้นหา</button></div>
        </form>
        <div className="shop-filters">
          <label>หมวดสินค้า<select value={category} onChange={e=>setCategory(e.target.value)}><option value="">ทุกหมวด</option>{categories.map(key=><option key={key} value={key}>{translate[key]||key}</option>)}</select></label>
          <label>เรียงสินค้า<select value={sort} onChange={e=>setSort(e.target.value)}><option value="default">ลำดับแค็ตตาล็อก</option><option value="low">ราคาต่ำไปสูง</option><option value="high">ราคาสูงไปต่ำ</option></select></label>
          {(query||category||sort!=="default")&&<button type="button" className="shop-reset" onClick={()=>{setDraft("");if(query){setState({kind:"loading"});setQuery("");}setCategory("");setSort("default");}}>ล้างตัวกรอง</button>}
        </div>
        <div role="status" className="shop-message">
          {state.kind==="missing"&&"ยังไม่ได้ตั้งค่าแหล่งข้อมูลแค็ตตาล็อก"}
          {state.kind==="loading"&&"กำลังโหลดแค็ตตาล็อก…"}
          {state.kind==="error"&&"โหลดแค็ตตาล็อกไม่ได้ กรุณาลองใหม่"}
          {state.kind==="ready"&&(visible.length?`แสดง ${visible.length} รายการ`:items.length||query||category?"ไม่พบสินค้าที่ตรงกับคำค้นหรือตัวกรอง":"ยังไม่มีสินค้าในแค็ตตาล็อก")}
        </div>
        {state.kind==="error"&&<button type="button" onClick={()=>{setState({kind:"loading"});setAttempt(n=>n+1);}}>ลองใหม่</button>}
        {visible.length>0&&<ul className="shop-products" aria-label="รายการสินค้า">{visible.map(p=><li key={p.id}>
          {p.imageUrl&&<img src={p.imageUrl} alt="" referrerPolicy="no-referrer" loading="lazy" decoding="async"/>}
          <div><small>{translate[p.category]||p.category}</small><h2>{p.title}</h2><p>{p.storeName}</p><strong>{baht.format(p.priceSatang/100)}</strong></div>
        </li>)}</ul>}
      </div>
    </main>
  </div>;
}
