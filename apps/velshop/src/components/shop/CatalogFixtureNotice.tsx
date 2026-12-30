import { AlertTriangle } from "lucide-react";
import { useLanguage } from "@/lib/i18n";

/** The catalog currently identifies explicit test data by the existing
 * [ทดสอบ]/[test] prefix (same rule as product detail). This is UI disclosure,
 * never a payment/authorization decision. */
export const isExplicitTestListing=(name:string|undefined|null)=>typeof name==="string"&&/^\s*(\[ทดสอบ\]|\[test\])/i.test(name);
export function CatalogFixtureNotice({items,shopName}:{items:readonly {name:string}[];shopName?:string}){
 const {lang}=useLanguage();
 const testShop=isExplicitTestListing(shopName), count=items.filter(x=>isExplicitTestListing(x.name)).length;
 if(!testShop&&!count)return null;
 return <p role="note" data-testid="catalog-fixture-notice" className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm leading-relaxed text-amber-900">
  <AlertTriangle aria-hidden className="mt-0.5 size-4 shrink-0"/>
  <span>{lang==="th"?(testShop?"ร้านค้าทดสอบ: ใช้ตรวจสอบระบบเท่านั้น ไม่มีการชำระเงินจริงหรือจัดส่งจริง":"รายการที่ขึ้นต้น [ทดสอบ] เป็นข้อมูลสำหรับตรวจสอบระบบ ไม่ตัดเงินจริงหรือจัดส่งจริง"):lang==="my"?(testShop?"စမ်းသပ်ဆိုင်သာဖြစ်သည်။ ငွေကောက်ခံခြင်းနှင့် ပို့ဆောင်ခြင်း မရှိပါ။":"[ทดสอบ]/[Test] အမှတ်အသားပါ စာရင်းများသည် စနစ်စမ်းသပ်ရန်သာ ဖြစ်သည်။ ငွေကောက်ခံခြင်းနှင့် ပို့ဆောင်ခြင်း မရှိပါ။"):(testShop?"Test storefront: for system testing only, with no real payment or dispatch.":"Listings marked [Test] are for system testing. No real charge or physical dispatch.")}</span>
 </p>;
}
