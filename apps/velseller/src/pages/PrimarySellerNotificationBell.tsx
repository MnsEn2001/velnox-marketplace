import {useEffect,useRef,useState} from "react";
import {useNavigate} from "react-router";
import {Bell,CheckCheck,MessageCircle,Package,ShoppingBag,Trash2,RefreshCw} from "lucide-react";
import {Button} from "@velnox/shared/components/ui/button";
import {useLanguage} from "@velnox/shared/lib/i18n";
import {formatRelativeTime} from "@velnox/shared/lib/commerce";
import {primarySellerRequest,primarySession} from "@/lib/primary-seller-products";
import {sellerNotifications,type SellerNotification} from "@/lib/primary-seller-notifications";
export default function PrimarySellerNotificationBell(){
 const {lang,t}=useLanguage(),navigate=useNavigate(),txt=(th:string,en:string)=>lang==="th"?th:en;
 const [shop,setShop]=useState<string|null>(null),[items,setItems]=useState<SellerNotification[]|null>(null),[unread,setUnread]=useState(0);
 const [open,setOpen]=useState(false),[confirmClear,setConfirmClear]=useState(false),[error,setError]=useState(false),[busy,setBusy]=useState(false),[refreshing,setRefreshing]=useState(false);
 const current=useRef<string|null>(null),active=useRef(true),running=useRef(false),controller=useRef<AbortController|null>(null),panel=useRef<HTMLDivElement>(null),trigger=useRef<HTMLButtonElement>(null);
 function close(){setOpen(false);setConfirmClear(false);trigger.current?.focus();}
 async function check(signal?:AbortSignal){
  const me=await primarySellerRequest("me","GET",undefined,signal);
  return me.ok?primarySession(me.payload)?.shop.id??null:null;
 }
 async function load(){
  if(running.current)return;running.current=true;setRefreshing(true);const c=new AbortController();controller.current=c;
  try{
   const next=await check(c.signal);if(!active.current||c.signal.aborted)return;
   if(next!==current.current){current.current=next;setShop(next);setItems(null);setUnread(0);setOpen(false);setConfirmClear(false);}
   if(!next)return;
   const data=await sellerNotifications(next,"list",undefined,c.signal);
   if(!active.current||c.signal.aborted||current.current!==next)return;
   if(!data)throw Error();
   if(await check(c.signal)!==next)throw Error("Shop changed");
   if(!active.current||c.signal.aborted||current.current!==next)return;setItems(data.items);setUnread(data.unreadCount);setError(false);
  }catch{if(active.current&&!c.signal.aborted){setItems(null);setUnread(0);setError(true);}}
  finally{running.current=false;if(controller.current===c)controller.current=null;if(active.current)setRefreshing(false);}
 }
 useEffect(()=>{active.current=true;void load();const refresh=()=>{if(document.visibilityState==="visible")void load()};
  const interval=setInterval(refresh,30000);document.addEventListener("visibilitychange",refresh);
  return()=>{active.current=false;controller.current?.abort();clearInterval(interval);document.removeEventListener("visibilitychange",refresh)};
 },[]);
 useEffect(()=>{if(open)void load()},[open]);
 useEffect(()=>{if(open&&!confirmClear)panel.current?.focus()},[open,confirmClear]);
 useEffect(()=>{if(!open)return;const escape=(e:KeyboardEvent)=>{if(e.key==="Escape"){e.preventDefault();close();}};document.addEventListener("keydown",escape);return()=>document.removeEventListener("keydown",escape)},[open]);
 async function change(action:"read"|"dismiss"|"read-all"|"dismiss-all",item?:SellerNotification){
  const expected=shop;if(!expected||running.current||busy)return;running.current=true;setBusy(true);
  const c=new AbortController();controller.current=c;
  let ok=false;
  try{
   if(await check(c.signal)!==expected||!active.current||c.signal.aborted||current.current!==expected)throw Error("Shop changed");
   await sellerNotifications(expected,action,item?.id,c.signal);
   if(await check(c.signal)!==expected)throw Error("Shop changed");
   if(!active.current||c.signal.aborted||current.current!==expected)return;
   ok=true;
   if(action==="dismiss-all")setConfirmClear(false);
   if(action==="read"&&item){close();navigate(item.link==="messages"?"/seller/chat":item.link==="products"?"/seller/shop":"/seller/orders/"+item.link.slice(6));}
  }catch{if(active.current&&!c.signal.aborted){setItems(null);setUnread(0);setError(true);}}
  finally{running.current=false;if(controller.current===c)controller.current=null;if(active.current)setBusy(false);}
  if(ok&&active.current)void load();
 }
 if(!shop)return null;
 return <div className="relative shrink-0 text-white">
  <button ref={trigger} type="button" className="relative flex size-11 items-center justify-center rounded-md hover:bg-white/15" aria-label={txt("การแจ้งเตือนร้านค้า","Shop notifications")} aria-expanded={open} aria-haspopup="dialog" onClick={()=>open?close():setOpen(true)}>
   <Bell className="size-5"/>{unread>0&&<span className="absolute right-0 top-0 rounded-full bg-white px-1.5 text-xs font-bold text-brand">{unread>99?"99+":unread}</span>}</button>
  {open&&<div ref={panel} role="dialog" aria-label={txt("การแจ้งเตือนร้านค้า","Shop notifications")} tabIndex={-1} className="fixed inset-x-4 top-16 z-50 w-auto sm:absolute sm:inset-x-auto sm:right-0 sm:top-12 sm:w-[340px] overflow-hidden rounded-xl border bg-white text-slate-900 shadow-xl">
   <div className="flex items-center justify-between gap-2 border-b p-3"><span className="text-sm font-semibold">{txt("การแจ้งเตือน","Notifications")}</span><div className="flex gap-1"><Button variant="ghost" size="icon" aria-label={txt("อ่านทั้งหมด","Mark all read")} disabled={busy||refreshing||!unread} onClick={()=>change("read-all")}><CheckCheck className="size-4"/></Button><Button variant="ghost" size="icon" aria-label={txt("รีเฟรช","Refresh")} disabled={busy||refreshing} onClick={load}><RefreshCw className="size-4"/></Button></div></div>
   {error?<p role="alert" className="p-4 text-xs">{txt("โหลดข้อมูลไม่ได้ กรุณาลองใหม่","Unable to load, please retry")}</p>:items===null?<p className="p-4 text-xs">{txt("กำลังโหลด","Loading")}</p>:items.length===0?<p className="p-4 text-sm">{txt("ยังไม่มีการแจ้งเตือน","No notifications")}</p>:<div className="max-h-[60vh] divide-y overflow-y-auto">
    {items.map((item)=>{const Icon=item.type==="chat"?MessageCircle:item.type==="product"?Package:ShoppingBag;return <div key={item.id} className={"flex items-center gap-1 px-2 "+(item.isRead?"bg-white":"bg-emerald-50")}><button type="button" disabled={busy||refreshing} onClick={()=>change("read",item)} className="flex min-w-0 flex-1 items-start gap-2 p-2 text-left"><Icon className="mt-1 size-4 shrink-0 text-brand"/><span className="min-w-0"><span className="block break-words text-sm font-semibold">{item.title}</span><span className="block break-words text-xs text-slate-600">{item.message}</span><span className="block text-xs text-slate-400">{formatRelativeTime(item.createdAt,lang,t)}</span></span></button><Button variant="ghost" size="icon" aria-label={txt("ซ่อนการแจ้งเตือน","Dismiss notification")} disabled={busy||refreshing} onClick={()=>change("dismiss",item)}><Trash2 className="size-4"/></Button></div>})}
   </div>}
   <div className="border-t p-2 text-center">
    {confirmClear?<div className="rounded-md bg-slate-50 p-2 text-sm"><p>{txt("ซ่อนการแจ้งเตือนทั้งหมดของร้านนี้ใช่ไหม?","Dismiss all notifications for this shop?")}</p><div className="mt-2 flex flex-wrap justify-center gap-2"><Button type="button" variant="outline" disabled={busy||refreshing} onClick={()=>setConfirmClear(false)}>{txt("ยกเลิก","Cancel")}</Button><Button type="button" variant="destructive" disabled={busy||refreshing||error||!items?.length} onClick={()=>change("dismiss-all")}>{txt("ยืนยันซ่อนทั้งหมด","Confirm dismiss all")}</Button></div></div>:<div className="flex flex-wrap justify-center gap-2"><Button type="button" variant="ghost" className="min-h-11" disabled={busy||refreshing||error||!items?.length} onClick={()=>setConfirmClear(true)}>{txt("ซ่อนทั้งหมด","Dismiss all")}</Button><Button variant="ghost" className="min-h-11" onClick={close}>{txt("ปิด","Close")}</Button></div>}
   </div>
  </div>}
 </div>;
}
