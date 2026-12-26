import {Link, NavLink, useMatch} from "react-router";
import {useState} from "react";
import {Boxes, ChevronRight, LayoutDashboard, Menu, MessageCircle, Package, ShoppingBag, Store, Truck, UserCircle, Wallet, X} from "lucide-react";
import {Logo} from "@velnox/shared/components/Logo";
import {useLanguage} from "@velnox/shared/lib/i18n";
import PrimarySellerNotificationBell from "@/pages/PrimarySellerNotificationBell";

const groups=[
 {th:"พื้นที่ทำงาน",en:"Workspace",items:[
  {to:"/seller/overview",th:"ภาพรวม",en:"Overview",Icon:LayoutDashboard},
  {to:"/seller/shop",th:"สินค้า",en:"Products",Icon:Package},
  {to:"/seller/inventory",th:"คลังสินค้า",en:"Inventory",Icon:Boxes},
  {to:"/seller/orders",th:"คำสั่งซื้อ",en:"Orders",Icon:ShoppingBag},
  {to:"/seller/fulfillment",th:"การจัดส่ง",en:"Fulfillment",Icon:Truck},
 ]},
 {th:"การจัดการร้านค้า",en:"Shop management",items:[
  {to:"/seller/chat",th:"ข้อความ",en:"Messages",Icon:MessageCircle},
  {to:"/seller/income",th:"การเงิน",en:"Finance",Icon:Wallet},
  {to:"/seller/profile",th:"ตั้งค่าร้านค้า",en:"Shop settings",Icon:Store},
 ]}
] as const;
const tabs=groups.flatMap(g=>[...g.items]);

/** Desktop operations rail with compact navigable mobile tabs. Auth stays in the page APIs. */
export default function PrimarySellerHeader(){
 const {lang}=useLanguage(),th=lang==="th";
 const [expanded,setExpanded]=useState(false);
 const onProfile=Boolean(useMatch("/seller/profile"));
 const account=onProfile?(th?"เข้าสู่บัญชีและออกจากระบบ":"Account and sign out"):(th?"บัญชีร้านค้า":"Shop account");
 return <>
 <header className="sticky top-0 z-40 border-b border-white/15 bg-brand text-white">
  <div className="flex w-full flex-wrap items-center justify-between gap-x-3 px-4 sm:px-6 lg:flex-nowrap">
   <Link to="/seller/overview" aria-label="Velnox" className="flex min-h-16 min-w-0 items-center gap-3 rounded-squircle focus-visible:outline-2 focus-visible:outline-white"><Logo tone="light"/><span className="hidden border-l border-white/30 pl-3 text-sm font-semibold sm:inline">Seller Center</span></Link>
   <nav id="seller-mobile-navigation" aria-label={th?"เมนูร้านค้า":"Seller navigation"} className={"order-3 basis-full gap-1 pb-2 lg:hidden "+(expanded?"grid grid-cols-2":"flex overflow-x-auto")}>
    {tabs.map(({to,th:labelTh,en,Icon})=><NavLink key={to} to={to} ref={node=>{if(!expanded&&node&&node.getAttribute("aria-current")==="page"&&node.parentElement?.scrollWidth!==node.parentElement?.clientWidth)node.parentElement?.scrollTo({left:Math.max(0,node.offsetLeft-node.parentElement.offsetLeft-12),behavior:"instant"});}} onClick={()=>setExpanded(false)} className={({isActive})=>"flex min-h-11 items-center gap-1.5 rounded-squircle px-3 py-2 text-sm font-medium focus-visible:outline-2 focus-visible:outline-white "+(expanded?"min-w-0 ":"shrink-0 ")+(isActive?"bg-white/25":"hover:bg-white/10")}>
     <Icon className="size-4 shrink-0" aria-hidden="true"/>{th?labelTh:en}
    </NavLink>)}
   </nav>
   <div className="flex shrink-0 items-center gap-1">
    <button className="flex min-h-11 items-center justify-center gap-1 rounded-squircle px-2 text-xs font-medium hover:bg-white/15 focus-visible:outline-2 focus-visible:outline-white lg:hidden" type="button" aria-label={expanded?(th?"ย่อเมนูทั้งหมด":"Collapse all menu links"):(th?"แสดงเมนูทั้งหมด":"Show all menu links")} aria-controls="seller-mobile-navigation" aria-expanded={expanded} onClick={()=>setExpanded(x=>!x)}>{expanded?<X className="size-4"/>:<Menu className="size-4"/>}{th?"เมนู":"Menu"}</button>
    <PrimarySellerNotificationBell/>
    <Link aria-label={account} to={onProfile?"/auth?marketplace=1&account=1":"/seller/profile"} className="flex size-11 shrink-0 items-center justify-center rounded-squircle hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-white"><UserCircle className="size-6" aria-hidden="true"/></Link>
   </div>
  </div>
 </header>
 <aside className="fixed bottom-0 left-0 top-16 z-30 hidden w-56 flex-col border-r bg-white text-slate-700 lg:flex">
  <nav aria-label={th?"เมนูร้านค้า":"Seller navigation"} className="flex-1 space-y-6 overflow-y-auto p-3">
   {groups.map(group=><section key={group.en}><p className="px-3 pb-2 pt-2 text-xs font-semibold tracking-wide text-slate-500">{th?group.th:group.en}</p>
   <div className="space-y-1">{group.items.map(({to,th:labelTh,en,Icon})=><NavLink key={to} to={to} className={({isActive})=>"flex min-h-11 items-center gap-3 rounded-squircle px-3 py-2 text-sm font-medium focus-visible:outline-2 focus-visible:outline-brand "+(isActive?"bg-emerald-50 text-brand-deep ring-1 ring-inset ring-emerald-100":"hover:bg-slate-50")}>
    <Icon className="size-4 shrink-0" aria-hidden="true"/><span className="flex-1">{th?labelTh:en}</span><ChevronRight className="size-3.5 opacity-60" aria-hidden="true"/>
   </NavLink>)}</div></section>)}
  </nav>
  <div className="border-t px-5 py-4 text-xs text-slate-500"><p className="font-semibold text-slate-700">Velnox Seller Center</p><p>{th?"ชำระเงินใน Sandbox เท่านั้น":"Sandbox payments only"}</p></div>
 </aside>
 </>
}
