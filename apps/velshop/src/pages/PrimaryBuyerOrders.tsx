import {ShopHeader} from "@/components/shop/ShopHeader";
import {ShopFooter} from "@/components/shop/ShopFooter";
import {useParams} from "react-router";
import {PrimaryOrdersRead} from "@velnox/shared/pages/PrimaryOrdersRead";
export default function PrimaryBuyerOrders({detail=false}:{detail?:boolean}){const {orderId}=useParams();return <div className="min-h-screen bg-background text-slate-900"><ShopHeader/><PrimaryOrdersRead key={detail?orderId:"list"} mode={detail?"detail":"list"}/><ShopFooter/></div>;}
