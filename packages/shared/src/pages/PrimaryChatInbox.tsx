import {useCallback,useEffect,useRef,useState} from "react";
import {Link,useSearchParams} from "react-router";
import {MessageCircle,RefreshCw} from "lucide-react";
import {useLanguage} from "../lib/i18n";
import {formatLocaleTime,formatRelativeTime} from "../lib/commerce";
import {Button} from "../components/ui/button";
import {ChatConversationRow,ChatListState,ChatSearchField,ChatThreadHeader} from "../components/chat/chat-inbox";
import {ChatBubble,ChatDaySeparator} from "../components/chat/chat-conversation";
import {ChatComposer} from "../components/chat/chat-composer";
import {buildTimeline} from "../lib/chat-timeline";
import {cn} from "../lib/utils";
import {chatId,chatIdentity,chatRequest,threads,messages,sent,mergeById,ChatAccessError,ChatApiError,type Side,type ChatThread,type ChatText} from "../lib/primary-chat";

type Failure=()=>void;
const pollMs=15000;
function useVisible(){
 const [visible,setVisible]=useState(!document.hidden);
 useEffect(()=>{const sync=()=>setVisible(!document.hidden);document.addEventListener("visibilitychange",sync);return()=>document.removeEventListener("visibilitychange",sync)},[]);
 return visible;
}
/** Shared original chat primitives. Primary mode has no legacy socket, media,
 * support, unread or read receipts until those contracts are implemented. */
export function PrimaryChatInbox({side,buyerId}: {side:Side;buyerId?:string}){
 const {t,lang}=useLanguage(),[key,setKey]=useState(0),[identity,setIdentity]=useState<string|null>(null),[error,setError]=useState(false);
 const visible=useVisible();
 useEffect(()=>{const reset=()=>{setIdentity(null);setKey(k=>k+1)};document.addEventListener("visibilitychange",reset);return()=>document.removeEventListener("visibilitychange",reset)},[]);
 const invalidate=useCallback(()=>{setIdentity(null);setError(true)},[]);
 useEffect(()=>{
  setIdentity(null);setError(false);if(!visible)return;
  const c=new AbortController();
  chatIdentity(side,c.signal).then(id=>{if(c.signal.aborted)return;if(side==="buyer"&&buyerId!==id)throw new ChatAccessError("Account changed");setIdentity(id)}).catch(()=>{if(!c.signal.aborted)setError(true)});
  return()=>c.abort();
 },[side,buyerId,key,visible]);
 if(!visible)return <main className="min-h-64" aria-hidden="true"/>;
 if(!identity)return <main className="mx-auto max-w-6xl px-4 py-8"><ChatListState kind={error?"error":"loading"} title={error?t("chat.loadError"):t("chat.loadingMessages")} description={error?(lang==="th"?"โปรดตรวจสอบการเข้าสู่ระบบอีกครั้ง":"Check your marketplace sign-in."):undefined} actionLabel={t("chat.retry")} onAction={()=>setKey(k=>k+1)}/>{error&&<div className="text-center"><Link className="text-brand text-sm" to={side==="seller"?"/auth?marketplace=1":"/auth?returnTo=/chat"}>{t("chat.loginToChat")}</Link></div>}</main>;
 return <Inbox key={side+":"+identity} side={side} identity={identity} onAccessError={invalidate}/>;
}
function Inbox({side,identity,onAccessError}:{side:Side;identity:string;onAccessError:Failure}){
 const {t,lang}=useLanguage(),[params,setParams]=useSearchParams();
 const candidate=params.get("conv"),active=chatId(candidate)?candidate:null;
 const [rows,setRows]=useState<ChatThread[]>([]),[cursor,setCursor]=useState<string|null>(null),[loaded,setLoaded]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState(false),[search,setSearch]=useState("");
 const controller=useRef<AbortController|null>(null);
 const load=useCallback(async(more=false,at:string|null=null)=>{
  if(controller.current||more&&!at||document.hidden)return;
  const c=new AbortController();controller.current=c;setBusy(true);
  try{
   const page=threads(await chatRequest(side,identity,"threads"+(at?"?cursor="+at:""),c.signal));
   if(!page||at&&page.nextCursor===at)throw Error("Unexpected thread page");
   if(c.signal.aborted)return;
   setRows(old=>more?mergeById(old,page.items).slice(0,300):page.items);
   setCursor(page.nextCursor);
   setLoaded(true);setError(false);
  }catch(e){if(!c.signal.aborted){setRows([]);setCursor(null);setLoaded(false);setError(true);if(e instanceof ChatAccessError)onAccessError()}}
  finally{if(controller.current===c){controller.current=null;if(!c.signal.aborted)setBusy(false)}}
 },[side,identity,onAccessError]);
 useEffect(()=>{void load();const timer=window.setInterval(()=>void load(),pollMs);return()=>{window.clearInterval(timer);controller.current?.abort();controller.current=null}},[load]);
 const choose=(id:string|null)=>{const p=new URLSearchParams(params);if(id)p.set("conv",id);else p.delete("conv");p.delete("support");setParams(p)};
 const filtered=rows.filter(r=>r.counterpartyName.toLowerCase().includes(search.toLowerCase())||r.shopName.toLowerCase().includes(search.toLowerCase()));
 return <main className="mx-auto w-full max-w-6xl px-3 py-4 sm:px-6 sm:py-6">
  <div className="overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-soft">
   <div className="flex h-[calc(100dvh-190px)] min-h-[420px] flex-col md:h-[calc(100dvh-230px)] md:grid md:grid-cols-[minmax(0,340px)_1fr]">
    <section className={cn("min-h-0 flex-col border-slate-100 md:flex md:border-r",active?"hidden md:flex":"flex")} aria-label={t("chat.messagesTitle")}>
     <header className="flex items-center gap-2 px-4 pb-2 pt-4"><MessageCircle className="size-5 text-slate-900"/><h1 className="text-xl font-bold tracking-tight">{t("chat.messagesTitle")}</h1><Button className="ml-auto" variant="ghost" size="icon" aria-label={t("chat.retry")} disabled={busy} onClick={()=>void load()}><RefreshCw className="size-4"/></Button></header>
     <div className="px-4 pb-3"><ChatSearchField value={search} onChange={setSearch} placeholder={t("chat.searchPlaceholder")} label={t("chat.searchPlaceholder")}/></div>
     {params.get("support")==="1"&&<p role="status" className="px-4 pb-2 text-xs text-slate-500">{lang==="th"?"ช่องทางช่วยเหลือยังไม่พร้อม":"Support chat is not available yet."}</p>}
     <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain border-t border-slate-100">
      {error?<ChatListState kind="error" title={t("chat.loadError")} actionLabel={t("chat.retry")} onAction={()=>void load()}/>:!loaded?<ChatListState kind="loading" title={t("chat.loadingMessages")}/>:filtered.length===0?<ChatListState kind="empty" title={search?t("chat.noResultsTitle"):t("chat.emptyTitle")} description={t("chat.emptyDesc")}/>:filtered.map(r=><ChatConversationRow key={r.id} name={r.counterpartyName} preview={side==="seller"?r.shopName:""} timeLabel={formatRelativeTime(r.lastMessageAt,lang,t)} active={active===r.id} onClick={()=>choose(r.id)}/>)}
      {cursor&&rows.length<300&&<div className="p-3 text-center"><Button variant="outline" disabled={busy} onClick={()=>void load(true,cursor)}>{t("chat.loadOlder")}</Button></div>}
     </div>
    </section>
    <section className={cn("relative min-h-0 min-w-0 flex-1 flex-col",active?"flex":"hidden md:flex")} aria-label={t("chat.conversations")}>
     {active?<Thread key={active} side={side} identity={identity} id={active} onBack={()=>choose(null)} onAccessError={onAccessError}/>:<div className="flex items-center justify-center h-full text-slate-500"><ChatListState kind="empty" title={t("chat.conversations")} description={t("chat.emptyDesc")}/></div>}
    </section>
   </div>
  </div>
 </main>;
}
function Thread({side,identity,id,onBack,onAccessError}:{side:Side;identity:string;id:string;onBack:Failure;onAccessError:Failure}){
 const {t,lang}=useLanguage(),[thread,setThread]=useState<ChatThread|null>(null),[rows,setRows]=useState<ChatText[]>([]),[cursor,setCursor]=useState<string|null>(null),[busy,setBusy]=useState(false),[loaded,setLoaded]=useState(false),[error,setError]=useState(false),[draft,setDraft]=useState(""),[sending,setSending]=useState(false),[sendError,setSendError]=useState<string|null>(null);
 const controller=useRef<AbortController|null>(null),sendController=useRef<AbortController|null>(null),retry=useRef<{body:string;clientId:string}|null>(null),older=useRef(false),scroll=useRef<HTMLDivElement>(null),anchor=useRef<number|null>(null),bottom=useRef(true);
 const load=useCallback(async(more=false,at:string|null=null)=>{
  if(controller.current||sendController.current||more&&!at||document.hidden)return;
  const c=new AbortController();controller.current=c;setBusy(true);
  try{
   const page=messages(await chatRequest(side,identity,"threads/"+id+"/messages"+(at?"?cursor="+at:""),c.signal),id,side);
   if(!page||at&&page.nextCursor===at)throw Error("Unexpected messages");
   if(c.signal.aborted)return;
   if(more)anchor.current=scroll.current?.scrollHeight??null;
   setThread(page.thread);setRows(old=>more?mergeById(old,page.items).slice(0,500):older.current?mergeById(page.items,old).slice(0,500):page.items);
   if(more){older.current=true;setCursor(page.nextCursor)}else if(!older.current)setCursor(page.nextCursor);
   setLoaded(true);setError(false);
  }catch(e){if(!c.signal.aborted){setThread(null);setRows([]);setCursor(null);older.current=false;setLoaded(false);setError(true);if(e instanceof ChatAccessError)onAccessError()}}
  finally{if(controller.current===c){controller.current=null;if(!c.signal.aborted)setBusy(false)}}
 },[side,identity,id,onAccessError]);
 useEffect(()=>{void load();const timer=window.setInterval(()=>void load(),pollMs);return()=>{window.clearInterval(timer);controller.current?.abort();controller.current=null;sendController.current?.abort();sendController.current=null}},[load]);
 useEffect(()=>{const el=scroll.current;if(!el)return;if(anchor.current!==null){el.scrollTop+=el.scrollHeight-anchor.current;anchor.current=null}else if(bottom.current)el.scrollTop=el.scrollHeight},[rows]);
 async function send(){
  const body=draft.trim();if(!body||body.length>4000||!loaded||error||sendController.current||document.hidden)return;
  if(controller.current){controller.current.abort();controller.current=null;setBusy(false)}
  const c=new AbortController();sendController.current=c;setSending(true);setSendError(null);
  const pending=retry.current?.body===body?retry.current:{body,clientId:crypto.randomUUID()};retry.current=pending;
  try{
   const m=sent(await chatRequest(side,identity,"threads/"+id+"/messages",c.signal,pending),id,side,pending.clientId,body);
   if(!m)throw Error("Invalid send result");
   if(c.signal.aborted)return;bottom.current=true;setRows(old=>mergeById([m],old).slice(0,500));retry.current=null;setDraft("");
  }catch(e){if(!c.signal.aborted){setSendError(e instanceof ChatApiError&&e.status===429?(lang==="th"?"ส่งข้อความถี่เกินไป กรุณารอสักครู่":"Too many messages. Try again later."):t("chat.sendError"));if(e instanceof ChatAccessError)onAccessError();else if(e instanceof ChatApiError&&e.status===404){setThread(null);setRows([]);setLoaded(false);setError(true)}}}
  finally{if(sendController.current===c){sendController.current=null;if(!c.signal.aborted)setSending(false)}}
 }
 const timeline=buildTimeline([...rows].sort((a,b)=>a.createdAt-b.createdAt||a.id.localeCompare(b.id)).map(m=>({...m,conversationId:id})),{locale:lang==="th"?"th-TH":"en-US"});
 return <>
  <ChatThreadHeader name={thread?.counterpartyName??t("chat.conversations")} onBack={onBack} backLabel={t("chat.back")} actions={<Button variant="ghost" size="icon" disabled={busy||sending} aria-label={t("chat.retry")} onClick={()=>void load()}><RefreshCw className="size-4"/></Button>}/>
  <div ref={scroll} className="min-h-0 flex-1 overflow-y-auto overscroll-contain bg-slate-50 px-3 py-4 sm:px-4" onScroll={()=>{const el=scroll.current;if(el)bottom.current=el.scrollHeight-el.scrollTop-el.clientHeight<80}}>
   {error?<ChatListState kind="error" title={t("chat.loadError")} actionLabel={t("chat.retry")} onAction={()=>void load()}/>:!loaded?<ChatListState kind="loading" title={t("chat.loadingMessages")}/>:<>
    {cursor&&rows.length<500&&<div className="mb-3 text-center"><Button variant="outline" disabled={busy||sending} onClick={()=>void load(true,cursor)}>{t("chat.loadOlder")}</Button></div>}
    {timeline.length===0?<ChatListState kind="empty" title={t("chat.emptyTitle")}/>:timeline.map(r=>r.kind==="date"?<ChatDaySeparator key={r.key} label={r.label}/>:<div key={r.message.id} className="mt-2"><ChatBubble message={r.message} mine={r.message.own} lastOfGroup={true} labels={{formatTime:ms=>formatLocaleTime(ms,lang),imageAlt:t("chat.imageAlt"),viewImage:t("chat.viewImage"),systemMessage:t("chat.systemMessage"),deliveredLabel:t("chat.sent")}}/></div>)}
   </>}
  </div>
  <ChatComposer textOnly value={draft} onChange={v=>{setDraft(v);setSendError(null)}} onSend={()=>void send()} sending={sending} disabled={!loaded||error||sending} placeholder={t("chat.inputPlaceholder")} sendLabel={t("chat.sendAria")} attachLabel={t("chat.attachImage")} inputLabel={t("chat.typeMessageAria")} retryLabel={t("chat.retry")} error={sendError} onRetry={()=>void send()}/>
 </>;
}
