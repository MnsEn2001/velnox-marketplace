import { Badge } from "@velnox/shared/components/ui/badge";
import { useLanguage, type Language } from "@/lib/i18n";

type Copy = readonly [th:string,en:string,my:string];
const localized=(copy:Copy,lang:Language)=>lang==="th"?copy[0]:lang==="my"?copy[2]:copy[1];
const unknown:Copy=["ไม่ทราบสถานะ","Unknown status","အခြေအနေ မသိရသေးပါ"];
const orderLabels:Record<string,Copy>={
  pending_payment:["รอชำระเงิน","Awaiting payment","ငွေပေးချေရန် စောင့်နေ"],
  paid:["ชำระแล้ว","Paid","ပေးချေပြီး"],
  processing:["กำลังดำเนินการ","Processing","ဆောင်ရွက်နေ"],
  shipped:["จัดส่งแล้ว (บันทึก)","Shipped (recorded)","ပို့ပြီး (မှတ်တမ်း)"],
  delivered:["ได้รับแล้ว (บันทึก)","Delivered (recorded)","လက်ခံရရှိပြီး (မှတ်တမ်း)"],
  cancelled:["ยกเลิกแล้ว","Cancelled","ပယ်ဖျက်ပြီး"],
  refunded:["คืนเงินแล้ว (บันทึก)","Refunded (recorded)","ငွေပြန်အမ်းပြီး (မှတ်တမ်း)"],
};
const paymentLabels:Record<string,Copy>={
  unpaid:["ยังไม่ชำระ","Unpaid","မပေးချေရသေး"],
  paid:["สำเร็จ","Paid","အောင်မြင်ပြီး"],
  failed:["ไม่สำเร็จ","Failed","မအောင်မြင်"],
  refunded:["บันทึกคืนเงินแล้ว","Refund recorded","ငွေပြန်အမ်းမှု မှတ်တမ်းတင်ပြီး"],
};
export function buyerOrderStatusLabel(status:string,lang:Language){return localized(orderLabels[status]??unknown,lang)}
export function buyerPaymentStatusLabel(status:string,lang:Language){return localized(paymentLabels[status]??unknown,lang)}

/** Order lifecycle and payment state are distinct server-owned fields.
 * Never substitute one for the other, even if both are currently paid. */
export function BuyerOrderStatus({status,paymentStatus}:{status:string;paymentStatus:string}){
 const {lang}=useLanguage();
 return <div role="group" aria-label={localized(["สถานะคำสั่งซื้อและการชำระเงินทดสอบ","Order and test payment statuses","အော်ဒါနှင့် စမ်းသပ်ငွေပေးချေမှု အခြေအနေများ"],lang)} className="flex min-w-0 max-w-full flex-wrap gap-1.5">
   <Badge variant="outline" className={"min-w-0 max-w-full whitespace-normal break-words "+(status==="pending_payment"?"border-amber-200 bg-amber-50 text-amber-900":"bg-white text-slate-700")} data-testid="buyer-order-status"><span className="min-w-0 break-words">{localized(["คำสั่งซื้อ","Order","အော်ဒါ"],lang)}: {buyerOrderStatusLabel(status,lang)}</span></Badge>
   <Badge variant="outline" className={"min-w-0 max-w-full whitespace-normal break-words "+(paymentStatus==="paid"?"border-emerald-200 bg-accent text-brand-strong":"bg-secondary text-slate-700")} data-testid="buyer-payment-status"><span className="min-w-0 break-words">{localized(["การชำระเงินทดสอบ","Test payment","စမ်းသပ်ငွေပေးချေမှု"],lang)}: {buyerPaymentStatusLabel(paymentStatus,lang)}</span></Badge>
 </div>;
}
