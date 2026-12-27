import {BuyerOrderList} from "@/components/shop/BuyerOrderList";
import {ShopHeader} from "@/components/shop/ShopHeader";
import {ShopFooter} from "@/components/shop/ShopFooter";
import {useParams,Link} from "react-router";
import {useAuth} from "@velnox/shared/hooks/use-auth";
import {useLanguage} from "@velnox/shared/lib/i18n";
import {BuyerOrderDetail,type BuyerDetailMode} from "@/components/shop/BuyerOrderDetail";
export default function PrimaryBuyerOrders({detail=false,mode="detail"}:{detail?:boolean;mode?:BuyerDetailMode}){const {orderId}=useParams();const {user,isLoading}=useAuth();const {lang}=useLanguage();return <div className="min-h-screen bg-background text-slate-900"><ShopHeader/>{isLoading?<main aria-busy="true" className="mx-auto max-w-6xl p-6">{lang==="th"?"กำลังอ่านบัญชี":"Loading account"}</main>:user?.accountType==="marketplace"?(detail?<BuyerOrderDetail key={user.id+":"+orderId+":"+mode} owner={user.id} id={orderId} mode={mode}/>:<BuyerOrderList key={user.id} owner={user.id}/>):<main className="mx-auto max-w-6xl p-6"><Link to="/auth">{lang==="th"?"เข้าสู่ระบบเพื่อดูคำสั่งซื้อ":"Sign in to view orders"}</Link></main>}<ShopFooter/></div>;}
