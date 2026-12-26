import PrimarySellerHeader from "@/components/PrimarySellerHeader";
import {useParams} from "react-router";
import {PrimaryOrdersRead} from "@velnox/shared/pages/PrimaryOrdersRead";
export default function PrimarySellerOrders({mode}:{mode:"list"|"detail"|"credits"}){
 const {orderId}=useParams();return <div className="primary-seller-page min-h-screen bg-background text-slate-900">
 <PrimarySellerHeader/>
 <PrimaryOrdersRead key={mode+":"+String(orderId??"")} seller mode={mode}/></div>;
}
