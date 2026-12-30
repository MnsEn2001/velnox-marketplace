import { useMemo, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "../components/ui/button";

type Sort = "priority" | "updated" | "oldest";
type Row = { id: string; createdAt: string; updatedAt: string };

/** Sort and page only within the server-validated, bounded actor-scoped snapshot.
 * This never fetches additional customer records or claims a database-wide total. */
export function useCenterQueueWindow<T extends Row>(filtered: T[], isPending: (row: T) => boolean) {
  const [sort, setSort] = useState<Sort>("updated");
  const [pageSize, setPageSize] = useState(25);
  const [page, setPage] = useState(1);
  const sorted = useMemo(() => [...filtered].sort((a,b) => {
    if (sort === "priority") {
      const priority = Number(isPending(b)) - Number(isPending(a));
      if (priority) return priority;
    }
    const diff = sort === "updated"
      ? Date.parse(b.updatedAt) - Date.parse(a.updatedAt)
      : Date.parse(a.createdAt) - Date.parse(b.createdAt);
    return diff || a.id.localeCompare(b.id);
  }),[filtered,isPending,sort]);
  const pageCount = Math.max(1, Math.ceil(sorted.length / pageSize));
  const current = Math.min(page,pageCount);
  const start = sorted.length ? (current-1)*pageSize+1 : 0;
  const end = Math.min(sorted.length,current*pageSize);
  return {
    sort, pageSize, setSort:(value:Sort)=>{setSort(value);setPage(1);},
    setPageSize:(value:number)=>{setPageSize(value);setPage(1);},
    reset:()=>setPage(1), page:current, pageCount, start,end,
    previous:()=>setPage(current-1),next:()=>setPage(current+1),
    visible:sorted.slice(start ? start-1 : 0,end),
  };
}

type Controls = ReturnType<typeof useCenterQueueWindow<Row>>;

export function CenterQueueControls({window,thai,disabled=false,onChange}:{
  window: Controls; thai:boolean; disabled?:boolean; onChange:()=>void;
}) {
  const t=(a:string,b:string)=>thai?a:b;
  return <div className="grid min-w-0 grid-cols-[auto_minmax(0,1fr)] items-end gap-2 rounded-squircle border bg-background p-2.5 sm:flex sm:flex-wrap">
    <label className="col-span-2 min-w-0 grid gap-1 text-xs font-medium sm:flex-1">{t("เรียงรายการ","Sort queue")}
      <select className="min-h-11 w-full min-w-0 rounded-squircle border bg-white px-2 text-sm font-normal" value={window.sort} disabled={disabled} onChange={e=>{onChange();window.setSort(e.target.value as Sort);}}>
        <option value="updated">{t("อัปเดตล่าสุดก่อน","Recently updated")}</option>
        <option value="priority">{t("รอดำเนินการ / เก่าสุดก่อน","Pending first, oldest first")}</option>
        <option value="oldest">{t("สร้างเก่าสุดก่อน","Oldest created first")}</option>
      </select>
    </label>
    <label className="min-w-0 grid gap-1 text-xs font-medium">{t("รายการต่อหน้า","Rows per page")}
      <select className="min-h-11 rounded-squircle border bg-white px-2 text-sm font-normal" value={window.pageSize} disabled={disabled} onChange={e=>{onChange();window.setPageSize(Number(e.target.value));}}>
        {[10,25,50].map(n=><option key={n} value={n}>{n}</option>)}
      </select>
    </label>
    <nav aria-label={t("หน้ารายการที่โหลด","Loaded queue pages")} className="flex w-full min-w-0 flex-wrap items-center justify-between gap-1.5 sm:w-auto sm:ml-auto">
      <Button variant="outline" type="button" className="min-h-11 min-w-11 rounded-squircle px-2" disabled={disabled||window.page<=1} onClick={()=>{onChange();window.previous();}} aria-label={t("หน้าก่อนหน้า","Previous page")}><ChevronLeft className="size-4" aria-hidden/></Button>
      <span className="font-medium tabular-nums text-xs" aria-live="polite">{t("หน้า","Page")} {window.page}/{window.pageCount}</span>
      <Button variant="outline" type="button" className="min-h-11 min-w-11 rounded-squircle px-2" disabled={disabled||window.page>=window.pageCount} onClick={()=>{onChange();window.next();}} aria-label={t("หน้าถัดไป","Next page")}><ChevronRight className="size-4" aria-hidden/></Button>
    </nav>
  </div>;
}
