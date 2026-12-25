import { ShopHeader } from "@/components/shop/ShopHeader";
import { ShopFooter } from "@/components/shop/ShopFooter";
import { useLanguage } from "@/lib/i18n";
import { Link } from "react-router";
import { ArrowLeft, FileText, ShieldCheck } from "lucide-react";

type Kind="terms"|"privacy";
type Notice={draft:string;terms:string;privacy:string;back:string;help:string;termsRows:readonly (readonly [string,string])[];privacyRows:readonly (readonly [string,string])[]};
const notices:Record<"th"|"en"|"my",Notice>={
 th:{
  draft:"ข้อมูลสำหรับการทดสอบก่อนเปิดบริการ ไม่ใช่ข้อกำหนดหรือนโยบายฉบับสมบูรณ์สำหรับการเปิดเชิงพาณิชย์",
  terms:"ข้อกำหนดการใช้งาน (ก่อนเปิดบริการ)",privacy:"ความเป็นส่วนตัว (ก่อนเปิดบริการ)",back:"กลับหน้าตลาด",help:"ศูนย์ช่วยเหลือ",
  termsRows:[
   ["การใช้งาน","ระบบนี้เป็น Velnox ในระยะทดสอบ โปรดใช้บัญชีของตนเอง และไม่ละเมิดสิทธิ์หรือเปิดเผยข้อมูลของผู้อื่น"],
   ["การซื้อขาย","การชำระเงินใช้ Stripe Sandbox เท่านั้น ยังไม่เรียกเก็บเงินจริง ยังไม่เปิดการจัดส่งจริง โปรดอย่าใส่ข้อมูลบัตรจริง"],
   ["การเปิดบริการ","ข้อกำหนดฉบับสมบูรณ์ของบริษัทต้องได้รับการตรวจสอบก่อนเปิดบริการเชิงพาณิชย์"]
  ],
  privacyRows:[
   ["ข้อมูลที่ส่งไปยังระบบ","เมื่อสมัครหรือใช้งาน ข้อมูลบัญชีและการเข้าสู่ระบบ ข้อมูลโปรไฟล์ ที่อยู่ ข้อความ การแจ้งเตือน และข้อมูลเกี่ยวกับรายการซื้อขายที่คุณให้ จะถูกประมวลผลผ่านระบบ Cloudflare และฐานข้อมูล Neon ที่แอปกับเว็บใช้ร่วมกัน"],
   ["รูปภาพและไฟล์","รูปที่อัปโหลดในฟังก์ชันที่เปิดใช้งานอาจจัดเก็บใน Cloudflare R2 ส่วนการตั้งค่าภาษาและธีมบางอย่างอาจเก็บไว้ในอุปกรณ์"],
   ["ประวัติการแนะนำสินค้า","ในหน้าความเป็นส่วนตัวของบัญชี คุณสามารถเลือกเปิด ปิด และล้างประวัติการดูสินค้าที่ใช้สำหรับคำแนะนำได้"],
   ["ขอบเขตการทดสอบ","อีเมลยังไม่ได้ยืนยันโดยอัตโนมัติ การชำระเงินอยู่ในระบบทดสอบ และยังไม่ใช่นโยบายฉบับสมบูรณ์สำหรับเปิดเชิงพาณิชย์"]
  ]
 },
 en:{
  draft:"Information for prelaunch testing, not the final commercial terms or privacy policy.",
  terms:"Terms of use (prelaunch)",privacy:"Privacy (prelaunch)",back:"Back to marketplace",help:"Help center",
  termsRows:[
   ["Using Velnox","Velnox is being tested before launch. Use your own account and do not violate others' rights or disclose their information."],
   ["Purchases and payments","Payments use Stripe Sandbox only. Real charges and physical shipping are not enabled. Do not enter real card details."],
   ["Commercial launch","The company's full terms require review before commercial launch."]
  ],
  privacyRows:[
   ["Data sent to the service","When you register or use the service, the account and sign-in data, profile, addresses, messages, notifications and commerce information you provide are processed through Cloudflare and the Neon database shared by the website and app."],
   ["Images and files","Images uploaded through enabled features may be stored in Cloudflare R2. Some language and appearance preferences may remain on your device."],
   ["Product recommendations","In your account privacy settings, you can enable, disable and clear the product-view history used for recommendations."],
   ["Testing scope","Email is not automatically verified; payments are in test mode. This is not the final commercial privacy policy."]
  ]
 },
 my:{
  draft:"စမ်းသပ်ကာလအတွက် အချက်အလက်ဖြစ်ပြီး စီးပွားဖြစ်ဖွင့်လှစ်မည့် အပြီးသတ်စည်းမျဉ်းနှင့် ကိုယ်ရေးအချက်အလက်မူဝါဒ မဟုတ်ပါ။",
  terms:"အသုံးပြုမှု စည်းမျဉ်း (မဖွင့်မီ)",privacy:"ကိုယ်ရေးအချက်အလက် (မဖွင့်မီ)",back:"ဈေးကွက်သို့ ပြန်ရန်",help:"အကူအညီ",
  termsRows:[
   ["အသုံးပြုမှု","Velnox ကို မဖွင့်မီ စမ်းသပ်နေပါသည်။ ကိုယ်ပိုင်အကောင့်ကိုသာ သုံးပြီး အခြားသူ၏ အခွင့်အရေးနှင့် အချက်အလက်များကို လေးစားပါ။"],
   ["ငွေပေးချေမှု","Stripe Sandbox စမ်းသပ်စနစ်သာ အသုံးပြုပါသည်။ အမှန်တကယ် ငွေပေးချေမှုနှင့် ပစ္စည်းပို့ဆောင်မှု မဖွင့်ရသေးပါ။ တကယ့်ကတ်အချက်အလက် မထည့်ပါနှင့်။"],
   ["ဖွင့်လှစ်ခြင်း","စီးပွားဖြစ် ဖွင့်လှစ်မီ ကုမ္ပဏီ၏ အပြီးသတ် စည်းမျဉ်းကို ပြန်လည်စစ်ဆေးရမည်။"]
  ],
  privacyRows:[
   ["စနစ်သို့ ပို့သော အချက်အလက်","အကောင့်၊ ဝင်ရောက်မှု၊ ပရိုဖိုင်၊ လိပ်စာ၊ စာများ၊ အသိပေးချက်နှင့် သင်ပေးသော ဝယ်ယူရောင်းချမှု အချက်အလက်များကို Cloudflare နှင့် ဝက်ဘ်/အက်ပ် မျှဝေသော Neon ဒေတာဘေ့စ်တွင် စီမံဆောင်ရွက်သည်။"],
   ["ပုံနှင့် ဖိုင်","ဖွင့်ထားသည့် လုပ်ဆောင်ချက်များမှ တင်ထားသောပုံများကို Cloudflare R2 တွင် သိမ်းဆည်းနိုင်သည်။ ဘာသာစကားနှင့် အသွင်အပြင် ဆက်တင်အချို့ကို စက်တွင် သိမ်းထားနိုင်သည်။"],
   ["အကြံပြုချက်","အကောင့်၏ ကိုယ်ရေးအချက်အလက် ဆက်တင်တွင် အကြံပြုရန် သုံးသော ကုန်ပစ္စည်းကြည့်ရှုမှု မှတ်တမ်းကို ဖွင့်၊ ပိတ်၊ ရှင်းလင်းနိုင်သည်။"],
   ["စမ်းသပ်ကာလ","အီးမေးလ်ကို အလိုအလျောက် မအတည်ပြုပါ။ ငွေပေးချေမှုမှာ စမ်းသပ်စနစ်ဖြစ်သည်။ ဤသည် အပြီးသတ်မူဝါဒ မဟုတ်ပါ။"]
  ]
 }
};
export default function PrelaunchPolicy({kind}:{kind:Kind}){
 const {lang}=useLanguage();
 const n=notices[lang]??notices.th;
 const privacy=kind==="privacy",rows=privacy?n.privacyRows:n.termsRows,Icon=privacy?ShieldCheck:FileText;
 return <div className="min-h-screen bg-background">
  <ShopHeader/>
  <main className="mx-auto w-full max-w-3xl px-4 py-8 sm:px-6 sm:py-12">
   <Link to="/" className="inline-flex items-center gap-2 text-sm text-brand"><ArrowLeft className="size-4"/>{n.back}</Link>
   <h1 className="mt-5 flex items-center gap-3 text-2xl font-bold sm:text-3xl"><Icon className="size-6 text-brand"/>{privacy?n.privacy:n.terms}</h1>
   <p className="mt-4 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm leading-6 text-amber-900">{n.draft}</p>
   <div className="mt-5 space-y-4">{rows.map(([heading,body])=><section key={heading} className="rounded-xl border bg-white p-5"><h2 className="font-semibold">{heading}</h2><p className="mt-2 text-sm leading-6 text-slate-600">{body}</p></section>)}</div>
   <nav aria-label="Velnox" className="mt-6 flex flex-wrap gap-4 text-sm text-brand"><Link to={privacy?"/terms":"/privacy"}>{privacy?n.terms:n.privacy}</Link><Link to="/help">{n.help}</Link></nav>
  </main>
  <ShopFooter/>
 </div>;
}
