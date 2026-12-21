# Velnox Marketplace: เปลี่ยนสแตกโดยรักษาระบบเดิม

ขอบเขต: `MnsEn2001/velnox-marketplace` เท่านั้น โค้ด Vite, Worker เดิม, Express และ Android Kotlin จาก ZIP ยังคงอยู่จนกว่าเส้นทางใช้งานจริงจะย้ายครบและมีแผนถอยกลับ ห้ามใช้ข้อมูลหรือคีย์ของโปรเจกต์อื่น

## เส้นทางในสแตกใหม่

| ชั้น | เป้าหมาย | สิ่งที่ทดสอบได้ในขั้นแรก |
|---|---|---|
| เว็บ | Next.js + TypeScript static export บน Pages: `velshop`, `velseller`, `velcenter` | `platform/web-next`: แยกหน้าและ CI ด้วย `VELNOX_PORTAL=shop/seller/center` ไม่รับรหัสผ่านและไม่แสดงข้อมูลปลอม |
| API | Cloudflare Worker `velnox-api` เป็นขอบหน้า; NestJS ใน Node/Docker เป็น API และกฎธุรกิจ | `platform/edge` ตอบ liveness และตรวจ readiness ของ Nest; `services/nest-origin` ยังเป็น process health ไม่ใช่ความพร้อม Neon |
| ข้อมูล | Neon PostgreSQL เป็นข้อมูลหลัก; migration ทดสอบบน branch ที่แยกและ role จำกัด | ห้าม deploy migration เดิมที่ schema ยังต่างกัน โดยเฉพาะบทบาทผู้ใช้; ต้องตรวจ compatibility และแผนกลับก่อน |
| งานเบื้องหลัง | BullMQ process บน Node เชื่อม Redis สำหรับคิวแบบ noeviction; cache ใช้อีก Redis หนึ่ง | `platform/local/compose.yaml` กำหนด container แบบ localhost; ยังไม่มี consumer/outbox จริง |
| การค้นหา | Meilisearch เก็บเฉพาะข้อมูลสินค้าที่เผยแพร่ได้ มี reindex และ alias cutover | มีบริการทดสอบใน Compose; ยังไม่เชื่อม catalog หรือ publish index |
| ไฟล์ | R2 `velnox-storage` เป็น private สำหรับรูป ต้นฉบับไฟล์ และวิดีโอเท่าที่อนุญาต | Storage binding เท่านั้น ยังไม่เปิด upload สาธารณะ ต้องมี owner scope, quota และตรวจชนิดไฟล์ |
| วิดีโอ | Stream ใช้สำหรับแปลงและเล่นวิดีโอ/ไลฟ์ โดยไม่เปิด bucket เป็นสาธารณะ | ยังไม่เปิดบริการ คิดค่าจัดเก็บ/ส่งวิดีโอ ต้องอนุมัติค่าบริการแยก |
| เรียลไทม์/แจ้งเตือน | WebSocket (พิจารณา Durable Objects แยกห้อง), FCM เฉพาะอุปกรณ์ที่ยินยอม | ต้องเช็กสิทธิ์ห้องและการเพิกถอน, เก็บประวัติใน Neon, มี reconnect/replay และไม่ส่งข้อมูลส่วนตัวใน payload |
| มือถือ | Flutter Android/iOS ใช้ API และ contract ร่วมกัน | รักษา Android เดิมไว้; การบิวด์หรือทดสอบ APK/IPA ไม่ถือว่าอัปเดตทับได้จนตรวจ application ID, เวอร์ชัน และ signing identity |
| CI | GitHub Actions ทดสอบแยกแต่ละเว็บและ edge/origin; Docker ทำซ้ำ origin ได้ | ไม่ deploy อัตโนมัติไป production จนกว่าจะผ่าน gate; preview เลือก branch แยก |

### Runtime และ cutover

- Worker ใช้ runtime ของ Cloudflare; ขั้นนี้ไม่รัน Nest.js แบบ Node server ภายใน Worker. ทางเลือก: ใช้ Node/Docker origin ที่ได้รับอนุมัติหลัง Worker หรือ Cloudflare Containers ซึ่งต้องใช้ Workers Paid; ไม่เปิดค่าใช้จ่ายในขั้นนี้
- Pages รองรับ static export; การใช้ SSR แบบ dynamic ในอนาคตต้องยืนยันแพลตฟอร์มอีกครั้ง. หน้า preview ไม่ใช่หน้าร้านที่เปิดรับคำสั่งซื้อจริง.
- ทดสอบผู้ซื้อ → ส่งสินค้า → หลังบ้านอนุมัติ → ลูกค้าเลือกขนส่งและเห็นยอดจริง ก่อนเปิด routes ส่วนบัญชี/นโยบาย MFA/ชำระเงิน. ไม่สลับจากระบบเดิมเพียงเพราะหน้าแรก build ผ่าน.
- ก่อนต่อ Neon ให้หมุนรหัสที่เคยเผยผ่านแชท; ใช้ secret แยก dev/staging/prod และ role สำหรับ migration, read/write, read-only แยกกัน. ห้ามใช้รหัส owner จาก client, logs หรือ Git.
- สื่อและ vendor ไม่ถือว่าเชื่อมแล้วจากการมีบัญชี: เช็ก R2 upload/read/delete ด้วยไฟล์สังเคราะห์ที่อนุมัติ; วิดีโอและไลฟ์แยกออกจากส่วนรูป.

### การลงนามและติดตั้งทับ

- Android: ใช้ applicationId เดิม, signer เดิม และ versionCode สูงขึ้น; หากต้องใช้ Google Play App Signing ให้แยก Play signing key จาก upload key. ก่อนสร้างคีย์ใหม่ ให้ยืนยัน fingerprint ของ APK เดิมและตำแหน่ง key เดิม.
- iOS: ใช้ Bundle ID เดิม, Apple Developer Team เดิม, provisioning/certificate ที่อนุญาต และ build number สูงขึ้น. การ build simulator ไม่ใช่ IPA ลงเครื่อง; TestFlight ต้องใช้ macOS/Xcode และ App Store Connect.
- เก็บ keystore/certificates/API keys ใน secret manager ที่เจ้าของควบคุมและสำรองแบบเข้ารหัสนอก Git; จำกัดสิทธิ์และแยก preview/release. ไม่เก็บ key ใน Git, ZIP, สิ่งแนบแชท หรือ CI artifacts. ขั้นนี้ยังไม่ได้รับหรือบันทึก key สำหรับ release.

### ทดสอบในเครื่อง

- Edge: `node --test platform/edge/worker.test.mjs`.
- Nest: ใน `services/nest-origin` รัน `npm ci && npm test` และ `npm start`. Docker Compose เปิดเฉพาะ loopback ต้องกำหนด `VELNOX_DEV_MEILI_KEY` สำหรับเครื่องทดสอบก่อนรัน `docker compose -f platform/local/compose.yaml up --build`.
- Next: ใน `platform/web-next` รัน `npm ci` และ `VELNOX_PORTAL=shop npm run build` (เปลี่ยนเป็น seller หรือ center, เก็บ output แยกเพราะใช้ `out/` เหมือนกัน).
- Worker: `/health/live` แปลว่า edge เปิด; `/health/ready` ตอบ 503 จนต่อ HTTPS origin. ห้ามตีความ 200 จาก origin process ว่าธุรกรรมพร้อม.

เอกสารอ้างอิง: [Next static export บน Pages](https://developers.cloudflare.com/pages/framework-guides/nextjs/deploy-a-static-nextjs-site/), [Cloudflare Containers pricing](https://developers.cloudflare.com/containers/platform/pricing/), [Stream pricing](https://developers.cloudflare.com/stream/pricing/), [BullMQ Redis](https://docs.bullmq.io/guide/connections).
