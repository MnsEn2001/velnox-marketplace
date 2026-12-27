import { ShopFooter } from "@/components/shop/ShopFooter";
import { ShopHeader } from "@/components/shop/ShopHeader";
import { useLanguage } from "@/lib/i18n";
import { Badge } from "@velnox/shared/components/ui/badge";
import { Button } from "@velnox/shared/components/ui/button";
import { Skeleton } from "@velnox/shared/components/ui/skeleton";
import { api } from "@velnox/shared/lib/api-routes";
import { formatIsoDateTime } from "@velnox/shared/lib/commerce";
import { useAction } from "@velnox/shared/lib/api-routes";
import {
  Bell,
  BellRing,
  CheckCheck,
  CreditCard,
  Package,
  RefreshCw,
  RotateCcw,
  Sparkles,
  Search,
  MessageCircle,
  Truck,
  Trash2,
  type LucideIcon,
} from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import {useAuth} from "@velnox/shared/hooks/use-auth";
import {useNavigate} from "react-router";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@velnox/shared/components/ui/alert-dialog";
import { toast } from "@velnox/shared/lib/flash-toast";

interface NotificationRow {
  id: string;
  type: string;
  title: string;
  message: string | null;
  isRead: boolean;
  createdAt: number;
  link?: string;
}

const TYPE_ICONS: Record<string, LucideIcon> = {
  order: Package,
  payment: CreditCard,
  shipping: Truck,
  return: RotateCcw,
  refund: RotateCcw,
  promotion: Sparkles,
  system: BellRing,
  seller: Package,
  chat: MessageCircle,
};

export default function ShopNotifications() {
  const {user}=useAuth();
  return <ShopNotificationsOwner key={user?.id??"guest"} owner={user?.accountType==="marketplace"?user.id:undefined}/>;
}
function ShopNotificationsOwner({owner}:{owner?:string}) {
  const navigate=useNavigate();
  const { t, lang } = useLanguage();
  const th = lang === "th";
  const myNotifications = useAction(api.customer.myNotifications);
  const markRead = useAction(api.customer.markNotificationReadAction);
  const markAll = useAction(api.customer.markAllNotificationsRead);

  const dismiss = useAction(api.customer.dismissPrimaryNotification);
  const dismissAll = useAction(api.customer.dismissAllPrimaryNotifications);
  const [items, setItems] = useState<NotificationRow[] | null>(null);
  const [serverUnread,setServerUnread]=useState<number|null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const [confirmClear,setConfirmClear]=useState(false);
  const [query,setQuery]=useState("");
  const [view,setView]=useState<"all"|"unread"|"read">("all");
  const [category,setCategory]=useState("all");
  const active=useRef(false);
  const flight=useRef(false);
  const load = useCallback(async () => {
    if(!active.current)return false;
    setError(false);
    try {
      const res = await myNotifications(owner?{expectedOwner:owner}:undefined);
      if(!Array.isArray(res.items))throw Error("Notifications unavailable");
      if(!active.current)return false;
      setItems(res.items as NotificationRow[]);
      setServerUnread(Number.isSafeInteger(res.unreadCount)&&res.unreadCount>=0?res.unreadCount:null);
      return true;
    } catch {
      if(active.current){setItems(null);setServerUnread(null);setError(true);}
      return false;
    }
  }, [myNotifications,owner]);

  const run = useCallback(async (work:()=>Promise<void>)=>{
    if(flight.current||!active.current)return;
    flight.current=true;setBusy(true);
    try{await work();}
    finally{flight.current=false;if(active.current)setBusy(false);}
  },[]);
  useEffect(() => {
    active.current=true;
    void run(async()=>{await load();});
    return ()=>{active.current=false;};
  }, [load,run]);

  const unread = serverUnread??items?.filter((n) => !n.isRead).length??0;
  const groups = [
    {value:"all",label:th?"ทุกประเภท":"All types",types:[]},
    {value:"commerce",label:th?"คำสั่งซื้อและการจัดส่ง":"Orders and delivery",types:["order","payment","shipping","return","refund"]},
    {value:"chat",label:th?"ข้อความ":"Messages",types:["chat"]},
    {value:"promotion",label:th?"โปรโมชัน":"Promotions",types:["promotion"]},
    {value:"other",label:th?"ระบบและอื่น ๆ":"System and other",types:[]},
  ];
  const group = groups.find(g=>g.value===category);
  const matchesCategory = (n:NotificationRow) => category==="all"|| (category==="other"
    ? !groups.some(g=>g.types.includes(n.type)) : !!group?.types.includes(n.type));
  const matches = (items??[]).filter(n=>
    (view==="all"||(view==="unread"?!n.isRead:n.isRead))&&matchesCategory(n)&&
    (!query.trim()||[n.title,n.message??""].some(v=>v.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()))));
  const hasFilters = view!=="all"||category!=="all"||!!query.trim();
  const resetFilters = () => {setQuery("");setView("all");setCategory("all");};
  const open = (n:NotificationRow)=>{
    if(!active.current)return;
    if(owner&&n.link==="messages")navigate("/chat");
    else if(owner&&/^order:[a-f0-9-]{36}$/.test(n.link??""))navigate("/orders/"+n.link!.slice(6));
  };
  const change = (action:"read"|"readAll"|"dismiss"|"dismissAll",n?:NotificationRow)=>run(async()=>{
    try{
      const args=owner?{expectedOwner:owner}:{};
      let res: any;
      if(action==="read"&&n){if(n.isRead){open(n);return;}res=await markRead({...args,notificationId:n.id});}
      else if(action==="readAll")res=await markAll(args);
      else if(action==="dismiss"&&owner&&n)res=await dismiss({...args,notificationId:n.id});
      else if(action==="dismissAll"&&owner)res=await dismissAll(args);
      else return;
      if(!active.current)return;
      if(owner&&res?.updated!==true)throw Error("Notification update unavailable");
      if(!await load()||!active.current){if(active.current)toast.error(t("notifications.markAllFailed"));return;}
      if(action==="read"&&n)open(n);
      if(action==="readAll")toast.success(t("notifications.markAllSuccess"));
    }catch{
      if(active.current)toast.error(t("notifications.markAllFailed"));
    }
  });

  return (
    <div className="min-h-screen bg-background text-slate-900">
      <ShopHeader />

      <main className="mx-auto w-full max-w-3xl px-4 py-8 sm:px-6 sm:py-10">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="flex items-center gap-1.5 text-sm font-medium text-slate-400">
              <Bell className="size-4 text-brand" />
              {t("notifications.eyebrow")}
            </p>
            <h1 className="mt-1 text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">{t("notifications.title")}</h1>
            <p className="mt-1.5 text-sm text-slate-500">
              {error?t("common.error"):items===null?t("common.loading"):unread > 0 ? t("notifications.unread", { count: unread }) : t("notifications.allRead")}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" size="sm" disabled={busy} className="min-h-11 min-w-11" aria-label={t("notifications.refresh")} onClick={()=>void run(async()=>{await load();})}><RefreshCw className="size-4"/></Button>
            {unread>0&&<Button variant="outline" size="sm" disabled={busy} className="min-h-11 gap-1.5 border-slate-200 text-slate-600" onClick={()=>void change("readAll")}><CheckCheck className="size-3.5"/>{t("notifications.markAll")}</Button>}
            {owner&&!!items?.length&&<Button variant="outline" size="sm" disabled={busy} className="min-h-11 gap-1.5" onClick={()=>setConfirmClear(true)}><Trash2 className="size-3.5"/>{t("notifications.clearAll")}</Button>}
          </div>
        </div>

        {!!items?.length&&<section aria-label={th?"ตัวกรองการแจ้งเตือน":"Notification filters"} className="mt-6 rounded-xl border border-slate-200 bg-white p-3 sm:p-4">
          <div role="group" aria-label={th?"สถานะการอ่าน":"Read status"} className="flex flex-wrap gap-2">
            {(["all","unread","read"] as const).map(value=><Button key={value} variant={view===value?"default":"outline"} aria-pressed={view===value} className="min-h-11" onClick={()=>setView(value)}>
              {value==="all"?(th?"ทั้งหมด":"All"):value==="unread"?(th?"ยังไม่ได้อ่าน":"Unread"):(th?"อ่านแล้ว":"Read")}
            </Button>)}
          </div>
          <div className="mt-3 grid gap-3 sm:grid-cols-[1fr_12rem]">
            <label className="text-sm font-medium text-slate-700">{th?"ค้นหาการแจ้งเตือน":"Search notifications"}
              <span className="relative mt-1 block"><Search aria-hidden="true" className="pointer-events-none absolute left-3 top-3.5 size-4 text-slate-400"/><input type="search" className="h-11 w-full rounded-md border border-slate-200 bg-background pl-9 pr-3" value={query} onChange={e=>setQuery(e.target.value)} /></span>
            </label>
            <label className="text-sm font-medium text-slate-700">{th?"ประเภท":"Type"}
              <select className="mt-1 h-11 w-full rounded-md border border-slate-200 bg-background px-3" value={category} onChange={e=>setCategory(e.target.value)}>{groups.map(g=><option key={g.value} value={g.value}>{g.label}</option>)}</select>
            </label>
          </div>
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-sm text-slate-500">
            <p role="status">{th?`แสดง ${matches.length} จาก ${items.length} รายการที่โหลด`:`Showing ${matches.length} of ${items.length} loaded notifications`}</p>
            {hasFilters&&<Button variant="ghost" className="min-h-11" onClick={resetFilters}>{th?"ล้างตัวกรอง":"Reset filters"}</Button>}
          </div>
          {hasFilters&&<p className="text-xs text-slate-500">{th?"การอ่านทั้งหมดและล้างทั้งหมดจะมีผลกับทั้งกล่องแจ้งเตือน ไม่ใช่เฉพาะผลค้นหา":"Mark all read and clear all apply to the entire inbox, not just search results."}</p>}
        </section>}
        {error && (items?.length ?? 0) === 0 ? (
          <div className="mt-10 flex flex-col items-center rounded-2xl border border-slate-200 bg-white px-6 py-16 text-center">
            <span className="flex size-14 items-center justify-center rounded-2xl bg-amber-50">
              <Bell className="size-7 text-amber-600" />
            </span>
            <h2 className="mt-5 text-lg font-semibold text-slate-900">{t("common.error")}</h2>
            <p className="mt-1.5 max-w-sm text-sm leading-6 text-slate-500">{t("notifications.emptyDesc")}</p>
            <Button className="mt-6 gap-1.5 bg-slate-900 text-white hover:bg-slate-800" disabled={busy} onClick={() => void run(async()=>{await load();})}>
              <RefreshCw className="size-4" />
              {t("common.retry")}
            </Button>
          </div>
        ) : items === null ? (
          <div className="mt-8 space-y-3">
            <Skeleton className="h-20 rounded-xl" />
            <Skeleton className="h-20 rounded-xl" />
            <Skeleton className="h-20 rounded-xl" />
          </div>
        ) : items.length === 0 ? (
          <div className="mt-10 flex flex-col items-center rounded-2xl border border-dashed border-slate-300 bg-white px-6 py-20 text-center">
            <span className="flex size-14 items-center justify-center rounded-2xl bg-slate-100">
              <Bell className="size-7 text-slate-400" />
            </span>
            <h2 className="mt-5 text-lg font-semibold text-slate-900">{t("notifications.emptyTitle")}</h2>
            <p className="mt-1.5 max-w-sm text-sm leading-6 text-slate-500">{t("notifications.emptyDesc")}</p>
          </div>
        ) : matches.length===0 ? (
          <div className="mt-8 rounded-xl border border-dashed border-slate-300 bg-white p-8 text-center">
            <p className="text-sm text-slate-600">{th?"ไม่พบการแจ้งเตือนที่ตรงกับตัวกรอง":"No notifications match these filters."}</p>
            <Button variant="outline" className="mt-3 min-h-11" onClick={resetFilters}>{th?"แสดงทั้งหมด":"Show all"}</Button>
          </div>
        ) : (
          <div className="mt-5 space-y-2.5">
            {matches.map((n) => {
              const Icon = TYPE_ICONS[n.type] ?? BellRing;
              return (
                <div key={n.id} className="flex items-stretch gap-2">
                <button
                  type="button"
                  onClick={() => void change("read",n)}
                  disabled={busy}
                  className={`flex min-w-0 flex-1 items-start gap-3 rounded-xl border p-4 text-left transition-colors ${
                    n.isRead ? "border-slate-200 bg-white" : "border-brand/30 bg-[#F0FDF9]"
                  } ${!n.isRead ? "hover:border-brand/50" : ""}`}
                >
                  <span
                    className={`flex size-9 shrink-0 items-center justify-center rounded-md ${
                      n.isRead ? "bg-slate-100 text-slate-400" : "bg-brand text-white"
                    }`}
                  >
                    <Icon className="size-4" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="flex flex-wrap items-center justify-between gap-2">
                      <span className="min-w-0 break-words text-sm font-semibold text-slate-900">{n.title}</span>
                      {!n.isRead && <Badge className="shrink-0 rounded-full bg-brand text-white hover:bg-brand">{t("notifications.new")}</Badge>}
                    </span>
                    {n.message && <span className="mt-0.5 block break-words text-sm leading-5 text-slate-600">{n.message}</span>}
                    <span className="mt-1 block text-2xs text-slate-400">{formatIsoDateTime(n.createdAt)}</span>
                  </span>
                </button>
                {owner&&<Button variant="ghost" size="icon" className="min-h-11 min-w-11" disabled={busy} aria-label={t("notifications.dismiss")} onClick={()=>void change("dismiss",n)}><Trash2 className="size-4"/></Button>}
                </div>
              );
            })}
          </div>
        )}
      </main>

      <AlertDialog open={confirmClear} onOpenChange={setConfirmClear}>
        <AlertDialogContent>
          <AlertDialogHeader><AlertDialogTitle>{t("notifications.clearAll")}</AlertDialogTitle><AlertDialogDescription>{t("notifications.clearConfirm")}</AlertDialogDescription></AlertDialogHeader>
          <AlertDialogFooter><AlertDialogCancel>{t("common.cancel")}</AlertDialogCancel><AlertDialogAction disabled={busy} onClick={()=>void change("dismissAll")}>{t("notifications.clearAll")}</AlertDialogAction></AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      <ShopFooter />
    </div>
  );
}
