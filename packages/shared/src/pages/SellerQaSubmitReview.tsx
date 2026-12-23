import {Button} from "@velnox/shared/components/ui/button";
import {useRef,useState} from "react";
import {Loader2} from "lucide-react";
const UUID=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
export default function SellerQaSubmitReview({productId,thai,onExpired,onSubmitted}:{productId:string;thai:boolean;onExpired:()=>void;onSubmitted:()=>void}){
 const guard=useRef(false);
 const [busy,setBusy]=useState(false),[done,setDone]=useState(false),[error,setError]=useState(false);
 const text=(th:string,en:string)=>thai?th:en;
 if(!UUID.test(productId))return null;
 async function submit(){
  if(guard.current||done)return;guard.current=true;setBusy(true);setError(false);
  try{
   const r=await fetch("/api/seller-qa/products/"+productId+"/submit-review",{method:"POST",credentials:"same-origin",cache:"no-store",redirect:"error",headers:{"Content-Type":"application/json",Accept:"application/json"},body:"{}",signal:AbortSignal.timeout(15000)});
   if(r.status===401){onExpired();return;}
   const data=await r.json().catch(()=>null);
   if(!r.ok||data?.success!==true||data.data?.id!==productId||data.data?.status!=="pending_review"){setError(true);return;}
   setDone(true);onSubmitted();
  }catch{setError(true)}finally{guard.current=false;setBusy(false)}
 }
 return <span className="block">
  <Button size="sm" type="button" variant="outline" className="mt-1 h-7 text-xs" disabled={busy||done} onClick={submit}>{busy?<Loader2 className="size-3.5 animate-spin"/>:null}{done?text("ส่งตรวจแล้ว","Submitted"):text("ส่งตรวจสินค้า","Submit for review")}</Button>
  {error?<span role="alert" className="block text-xs text-red-700">{text("ยังยืนยันการส่งตรวจไม่ได้ โปรดตรวจสถานะสินค้าก่อนลองใหม่","Submission not confirmed. Check product status before retrying.")}</span>:null}
 </span>
}
