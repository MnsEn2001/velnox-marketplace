import { useState } from "react";
import { Package } from "lucide-react";

/** Orders persist the original product media URL. Render only the canonical
 * first-party media endpoint; arbitrary remote URLs can leak order browsing
 * to external parties. Removed or inaccessible media remains a placeholder. */
function mediaPath(value:string|null) {
  if(!value)return null;
  const match=/^(?:https:\/\/velshop\.pages\.dev)?(\/api\/product-media\/[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12})$/i.exec(value);
  return match?.[1]??null;
}
export function OrderItemThumbnail({url,size="size-12"}:{url:string|null;size?:string}) {
  const src=mediaPath(url);
  const [failed,setFailed]=useState<string|null>(null);
  return <span className={`flex ${size} shrink-0 items-center justify-center overflow-hidden rounded-squircle bg-secondary text-muted-foreground`}>
    {src&&failed!==src?<img src={src} loading="lazy" alt="" referrerPolicy="no-referrer" className="size-full object-cover" onError={()=>setFailed(src)}/>:<Package className="size-5" aria-hidden/>}
  </span>;
}
