# เปิดแค็ตตาล็อกจริงบน VelShop

- Repository เดียว: MnsEn2001/velnox-marketplace.
- เป้าหมายโดเมนจริง https://velshop.pages.dev/ ; ตั้ง Pages ให้ export Next.js ด้วย VELNOX_PORTAL=shop และ NEXT_PUBLIC_VELNOX_PUBLIC_CATALOG_ORIGIN ที่ Worker ของโปรเจกต์นี้เท่านั้น.
- Worker ให้ GET /api/v1/catalog/products เป็น public read-only และยอมให้หน้า VelShop จริงอ่านผ่าน CORS เท่านั้น. ไม่ใช้ mock module หรือปล่อย routes auth, checkout, seller, admin. ราคาอ่านเป็นสตางค์จาก view; ไม่มีสินค้าตัวอย่างที่สร้างขึ้นใน production.
- Hyperdrive binding ชื่อ CATALOG_DB (หรือ secret สำหรับ local HTTP adapter ชื่อ CATALOG_DATABASE_URL) ต้องเป็น user role ใหม่ที่มี SELECT เฉพาะ public.velnox_marketplace_public_catalog; ห้ามใช้ owner URL หรือเอา secret ลง source. การแสดงรูปยังไม่เปิดจนกว่าจะมีที่มาสื่อ R2 ที่ได้รับอนุญาต.
- View เป็น migration 0007 ใน split lineage โดยเก็บประวัติ migration เดิม; ซ่อน draft, ร้านหยุด, ร้านยังไม่ยืนยัน, user ระงับ และหมวดไม่ active. ทำ schema verification บน PostgreSQL ชั่วคราวก่อนและห้ามปะปนกับ legacy consolidated schema.
- หน้าที่ใช้งานจริง ณ ขั้นนี้คือดูและค้นหาสินค้า; จอไม่มีสินค้าเป็นผลจากฐานจริงที่ยังไม่มีสินค้าที่เผยแพร่. การเปิดบัญชีและซื้อขายจริงต้องผ่าน integration และ gate แยก. ไม่ยก preview ขึ้นโดเมนจริงของ VelSeller หรือ VelCenter.

## Storefront source
Cloudflare builds the original GitHub Vite storefront from the repository root,
with output at apps/velshop/dist. The public-only flag keeps the existing
ShopHome, ShopProducts, ShopCategories, ShopHeader, and catalogue components,
and routes their reads through the deployed Worker. Categories come from
migration 0008 and parent filters include active descendants. The original
Seller and Center sources remain untouched: their credentialed/API flows
are not exposed on public canonicals until the private origin and auth pass.
