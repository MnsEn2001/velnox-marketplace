import ShopCatalog from "./shop-catalog";

const portals={
  shop:{name:"VelShop",intro:"พื้นที่สำหรับผู้ซื้อ",groups:[
    ["ตลาดสินค้า","ค้นหาและเลือกซื้อสินค้าในเว็บ VelShop ปัจจุบัน"],
    ["ตะกร้าและคำสั่งซื้อ","ใช้งานตะกร้าและติดตามคำสั่งซื้อผ่านระบบปัจจุบัน"],
  ]},
  seller:{name:"VelSeller",intro:"พื้นที่ทำงานของร้านค้า",groups:[
    ["ร้านของฉัน","ข้อมูลร้านและสถานะการตรวจสอบ"],
    ["คำสั่งซื้อ","รายการคำสั่งซื้อที่ร้านมีสิทธิ์ดู"],
    ["รายได้","สรุปรายได้และการจ่ายเงินของร้าน"],
    ["ข้อความ","ติดต่อผู้ซื้อผ่านระบบร้านค้า"],
  ]},
  center:{name:"VelCenter",intro:"ศูนย์กลางบริษัท",groups:[
    ["คิวสินค้า","งานตรวจสอบสินค้าก่อนเผยแพร่"],
    ["คิวเปิดร้าน","งานตรวจคำขอเปิดร้าน"],
    ["ประวัติการตรวจ","บันทึกการดำเนินงานสำหรับผู้มีสิทธิ์"],
    ["ตั้งค่าระบบ","การตั้งค่าหลังบ้านของบริษัท"],
  ]},
} as const;
type Role=keyof typeof portals;
function currentRole():Role {
  const value=process.env.VELNOX_PORTAL;
  return value==="seller"||value==="center"?value:"shop";
}
export default function Page() {
  const role=currentRole(), portal=portals[role];
  if(role==="shop")return <ShopCatalog origin={process.env.NEXT_PUBLIC_VELNOX_PUBLIC_CATALOG_ORIGIN||null}/>;
  return <>
    <a className="skip" href="#main">ข้ามไปยังเนื้อหา</a>
    <header><div className="bar"><img src="/logo.svg" alt="Velnox" width="36" height="36"/><strong>{portal.name}</strong></div></header>
    <main id="main" className={role==="center"?"center":undefined}>
      <aside><p className="eyebrow">VELNOX WORKSPACE</p><nav aria-label="หัวข้อของพอร์ทัล">
        {portal.groups.map(([label],index)=><a key={label} href={"#section-"+index}>{label}</a>)}
      </nav></aside>
      <article>
        <p className="badge">พรีวิว Next.js</p>
        <h1>{portal.name}</h1><p>{portal.intro}</p>
        <div className="notice">หน้านี้เป็นโครงสำหรับย้ายระบบ ยังไม่เปิดเชื่อม API และไม่รับข้อมูลเข้าสู่ระบบหรือข้อมูลชำระเงิน โปรดใช้งานผ่านเว็บเดิมในระหว่างการย้าย</div>
        <div className="cards">{portal.groups.map(([label,description],index)=><section key={label} id={"section-"+index} tabIndex={-1}><h2>{label}</h2><p>{description}</p><small>ยังไม่เชื่อมระบบในพรีวิว</small></section>)}</div>
      </article>
    </main>
  </>;
}
