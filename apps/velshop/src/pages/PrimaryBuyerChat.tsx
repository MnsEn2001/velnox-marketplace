import {ShopHeader} from "@/components/shop/ShopHeader";
import {ShopFooter} from "@/components/shop/ShopFooter";
import {PrimaryChatInbox} from "@velnox/shared/pages/PrimaryChatInbox";
import {useAuth} from "@velnox/shared/hooks/use-auth";
export default function PrimaryBuyerChat(){
 const {user}=useAuth();return <div className="min-h-screen bg-background text-slate-900"><ShopHeader/><PrimaryChatInbox key={user?.id??"unknown"} side="buyer" buyerId={user?.id}/><ShopFooter/></div>;
}
