import PrimarySellerHeader from "@/components/PrimarySellerHeader";
import {PrimaryChatInbox} from "@velnox/shared/pages/PrimaryChatInbox";
export default function PrimarySellerChat(){
 return <div className="min-h-screen bg-background text-slate-900">
 <PrimarySellerHeader/><PrimaryChatInbox side="seller"/></div>;
}
