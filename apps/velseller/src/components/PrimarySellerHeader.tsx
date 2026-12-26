import {Link, NavLink, useMatch} from "react-router";
import {MessageCircle,ShoppingBag,Store,UserCircle,Wallet} from "lucide-react";
import {Logo} from "@velnox/shared/components/Logo";
import {useLanguage} from "@velnox/shared/lib/i18n";
import PrimarySellerNotificationBell from "@/pages/PrimarySellerNotificationBell";

const tabs=[
 {to:"/seller/shop",key:"sellerNav.shop",Icon:Store},
 {to:"/seller/orders",key:"sellerNav.orders",Icon:ShoppingBag},
 {to:"/seller/chat",key:"sellerNav.chat",Icon:MessageCircle},
 {to:"/seller/income",key:"sellerNav.income",Icon:Wallet},
 {to:"/seller/profile",key:"sellerNav.profile",Icon:UserCircle},
] as const;

/** The canonical seller pages share one accessible, responsive navigation. */
export default function PrimarySellerHeader(){
 const {lang,t}=useLanguage();
 const onProfile=Boolean(useMatch("/seller/profile"));
 const account=onProfile?(lang==="th"?"เข้าสู่บัญชีและออกจากระบบ":"Account and sign out"):(lang==="th"?"บัญชีร้านค้า":"Shop account");
 return <header className="sticky top-0 z-40 border-b border-white/15 bg-brand text-white">
  <div className="mx-auto flex w-full max-w-6xl flex-wrap items-center justify-between gap-x-3 px-4 sm:px-6 lg:flex-nowrap">
   <Link to="/seller/shop" aria-label="Velnox" className="flex min-h-16 min-w-0 items-center rounded-md focus-visible:outline-2 focus-visible:outline-white"><Logo tone="light"/></Link>
   <nav aria-label={lang==="th"?"เมนูร้านค้า":"Seller navigation"} className="order-3 flex basis-full gap-1 overflow-x-auto pb-2 lg:order-none lg:min-w-0 lg:flex-1 lg:basis-auto lg:justify-center lg:pb-0">
    {tabs.map(({to,key,Icon})=><NavLink key={to} to={to} className={({isActive})=>"flex min-h-11 shrink-0 items-center gap-1.5 rounded-md px-3 py-2 text-sm font-medium focus-visible:outline-2 focus-visible:outline-white "+(isActive?"bg-white/20":"hover:bg-white/10")}>
     <Icon className="size-4 shrink-0" aria-hidden="true"/>{t(key)}
    </NavLink>)}
   </nav>
   <div className="flex shrink-0 items-center gap-1">
    <PrimarySellerNotificationBell/>
    <Link aria-label={account} to={onProfile?"/auth?marketplace=1&account=1":"/seller/profile"} className="flex size-11 shrink-0 items-center justify-center rounded-md hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-white"><UserCircle className="size-6" aria-hidden="true"/></Link>
   </div>
  </div>
 </header>
}
