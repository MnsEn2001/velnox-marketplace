import PrimarySellerNotificationBell from "./PrimarySellerNotificationBell";
import {Link,useParams} from "react-router";
import {Logo} from "@velnox/shared/components/Logo";
import {PrimaryOrdersRead} from "@velnox/shared/pages/PrimaryOrdersRead";
import {useLanguage} from "@velnox/shared/lib/i18n";
import {Store,ShoppingBag,Wallet,UserCircle,MessageCircle} from "lucide-react";
export default function PrimarySellerOrders({mode}:{mode:"list"|"detail"|"credits"}){
 const {t,lang}=useLanguage(),{orderId}=useParams();return <div className="min-h-screen bg-background text-slate-900">
 <header className="sticky top-0 z-40 border-b border-white/15 bg-brand text-white"><div className="mx-auto max-w-6xl px-4 sm:px-6"><div className="flex h-16 items-center justify-between"><Link to="/seller/shop"><Logo tone="light"/></Link><div className="flex shrink-0 items-center gap-1"><PrimarySellerNotificationBell/><Link aria-label={lang==="th"?"บัญชีร้านค้า":"Shop account"} to="/auth?marketplace=1&account=1"><UserCircle className="size-6"/></Link></div></div><nav className="flex gap-2 pb-2 overflow-auto">{[{to:"/seller/shop",label:t("sellerNav.shop"),Icon:Store},{to:"/seller/orders",label:t("sellerNav.orders"),Icon:ShoppingBag},{to:"/seller/chat",label:t("sellerNav.chat"),Icon:MessageCircle},{to:"/seller/income",label:t("sellerNav.income"),Icon:Wallet}].map(({to,label,Icon})=><Link key={to} className="flex shrink-0 items-center gap-1.5 rounded-md px-3 py-2 text-sm font-medium hover:bg-white/20" to={to}><Icon className="size-4"/>{label}</Link>)}</nav></div></header>
 <PrimaryOrdersRead key={mode+":"+String(orderId??"")} seller mode={mode}/></div>;
}
