import {parseDraftFields, uuid} from "./seller-qa-draft-validation";
import { Button } from "@velnox/shared/components/ui/button";
import { Input } from "@velnox/shared/components/ui/input";
import { Loader2, Plus } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent } from "react";

type Shop={id:string;name:string;status:string};
type Category={id:string;name:string;nameTh:string|null;nameEn:string|null;level:number};
async function request(route:string,body?:object) {
  const response=await fetch("/api/seller-qa/"+route,{method:body?"POST":"GET",credentials:"same-origin",
    cache:"no-store",redirect:"error",headers:body?{"Content-Type":"application/json",Accept:"application/json"}:{Accept:"application/json"},
    body:body?JSON.stringify(body):undefined,signal:AbortSignal.timeout(15000)});
  const value=await response.json().catch(()=>null);
  return {status:response.status,ok:response.ok&&value?.success===true,data:value?.data};
}
export default function SellerQaDraftForm({shops,th,onExpired,onSaved}:{shops:Shop[];th:boolean;onExpired:()=>void;onSaved:()=>void}) {
  const t=(a:string,b:string)=>th?a:b;
  const [categories,setCategories]=useState<Category[]|null>(null);
  const [shopId,setShopId]=useState(shops[0]?.id??"");
  const [categoryId,setCategoryId]=useState("");
  const [name,setName]=useState("");
  const [description,setDescription]=useState("");
  const [price,setPrice]=useState("");
  const [quantity,setQuantity]=useState("0");
  const [pending,setPending]=useState(false);
  const [error,setError]=useState("");
  const [saved,setSaved]=useState(false);
  const [categoryFailed,setCategoryFailed]=useState(false);
  const guard=useRef(false);
  const expires=useRef(onExpired);expires.current=onExpired;
  useEffect(()=>{
    let active=true;
    request("categories").then(r=>{
      if(!active)return;
      if(r.status===401){expires.current();return;}
      if(!r.ok||!Array.isArray(r.data)){setCategoryFailed(true);return;}
      const valid=r.data.filter((x:unknown):x is Category=>!!x&&typeof x==="object"&&
         typeof (x as Category).id==="string"&&uuid.test((x as Category).id)&&typeof (x as Category).name==="string");
      setCategories(valid);
    }).catch(()=>{if(active)setCategoryFailed(true)});
    return()=>{active=false};
  },[]);
  async function submit(e:FormEvent) {
    e.preventDefault();if(guard.current)return;
    const draft=parseDraftFields({categoryId,name,description,price,quantity});
    if(!draft||!shops.some(s=>s.id===shopId&&s.status==="active")||!categories?.some(c=>c.id===categoryId)){
      setError(t("โปรดตรวจสอบข้อมูลสินค้า","Check the product details."));return;
    }
    guard.current=true;setPending(true);setError("");setSaved(false);
    try{
      const r=await request("shops/"+shopId+"/drafts",draft);
      if(r.status===401){onExpired();return;}
      if(!r.ok||r.status!==201||r.data?.status!=="draft"||r.data?.shopId!==shopId||typeof r.data?.id!=="string"){
        setError(t("บันทึกไม่สำเร็จ กรุณาตรวจรายการสินค้าก่อนลองใหม่","Save not confirmed. Check your products before retrying."));return;
      }
      setName("");setDescription("");setPrice("");setQuantity("0");setSaved(true);onSaved();
    }catch{setError(t("ยังยืนยันผลการบันทึกไม่ได้ กรุณาตรวจรายการสินค้าก่อนลองใหม่","Save result uncertain. Check your products before retrying."));}
    finally{guard.current=false;setPending(false)}
  }
  if(!shops.length)return null;
  return <form onSubmit={submit} className="grid gap-2 rounded-squircle-sm border p-3 text-sm">
    <h2 className="flex items-center gap-1.5 font-medium"><Plus className="size-4"/>{t("สร้างสินค้าฉบับร่าง","Create draft product")}</h2>
    <p className="text-xs text-slate-500">{t("บันทึกเป็นฉบับร่างเท่านั้น ยังไม่ลงขาย","Saves as a draft only; not published.")}</p>
    {categories===null&&!categoryFailed?<Loader2 className="size-4 animate-spin"/>:null}
    {categoryFailed?<p role="alert" className="text-xs text-red-700">{t("โหลดหมวดหมู่ไม่สำเร็จ","Categories unavailable.")}</p>:null}
    <label className="grid gap-1">{t("ร้านค้า","Shop")}<select className="rounded-squircle-sm border p-2" required value={shopId} onChange={e=>setShopId(e.target.value)} disabled={pending}>{shops.filter(s=>s.status==="active").map(s=><option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
    <label className="grid gap-1">{t("หมวดหมู่","Category")}<select className="rounded-squircle-sm border p-2" required value={categoryId} onChange={e=>setCategoryId(e.target.value)} disabled={pending||!categories?.length}><option value="">{t("เลือกหมวดหมู่","Choose category")}</option>{categories?.map(c=><option key={c.id} value={c.id}>{th?c.nameTh||c.name:c.nameEn||c.name}</option>)}</select></label>
    <label className="grid gap-1">{t("ชื่อสินค้า","Product name")}<Input required maxLength={160} value={name} onChange={e=>setName(e.target.value)} disabled={pending}/></label>
    <label className="grid gap-1">{t("รายละเอียด","Description")}<textarea className="rounded-squircle-sm border p-2" maxLength={4000} rows={3} value={description} onChange={e=>setDescription(e.target.value)} disabled={pending}/></label>
    <label className="grid gap-1">{t("ราคา (บาทเต็ม)","Price (whole THB)")}<Input inputMode="numeric" pattern="[0-9]+" required value={price} onChange={e=>setPrice(e.target.value)} disabled={pending}/></label>
    <label className="grid gap-1">{t("จำนวนสินค้า","Stock quantity")}<Input inputMode="numeric" pattern="[0-9]+" required value={quantity} onChange={e=>setQuantity(e.target.value)} disabled={pending}/></label>
    <Button type="submit" disabled={pending||!categories?.length||!categoryId||!name.trim()||!price}>{pending?<Loader2 className="size-4 animate-spin"/>:null}{t("บันทึกฉบับร่าง","Save draft")}</Button>
    {saved?<p role="status" className="text-xs text-brand">{t("บันทึกฉบับร่างเรียบร้อย","Draft saved.")}</p>:null}
    {error?<p role="alert" className="text-xs text-red-700">{error}</p>:null}
  </form>
}
