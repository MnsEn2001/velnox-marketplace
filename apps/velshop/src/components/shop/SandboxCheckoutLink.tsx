import {useEffect,useState} from "react";
import {Link} from "react-router";
import {ShieldCheck} from "lucide-react";
import {canonicalBuyer,sandboxFetch,sandboxReady,uuid} from "@/lib/provisional-sandbox";
export function SandboxCheckoutLink({productId}:{productId:string}){
 const [ready,setReady]=useState(false);
 useEffect(()=>{if(!canonicalBuyer())return;const c=new AbortController();sandboxFetch("status",undefined,c.signal).then(r=>{if(!c.signal.aborted)setReady(r.ok&&sandboxReady(r.data))}).catch(()=>{});return()=>c.abort();},[]);
 if(!ready||!uuid(productId))return null;
 return <Link to={"/sandbox-checkout?productId="+encodeURIComponent(productId)} className="mt-2 flex items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900"><ShieldCheck className="size-4 shrink-0"/><span>ทดลองซื้อด้วย Stripe Sandbox (ระบบตรวจสอบสิทธิ์สินค้าทดสอบก่อนทำรายการ)</span></Link>;
}
