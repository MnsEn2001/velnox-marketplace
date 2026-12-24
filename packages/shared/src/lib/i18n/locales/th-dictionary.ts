/** Original th locale overrides. Kept separate for on-demand loading. */
import { th } from "./th";
import type { Dict, CategoryPickerCopy, GateCopy, IdentityDocCopy, ReviewReasonCopy, ReviewCopy } from "./dictionary-types";

/**
 * Seller-identity verification copy (TH / EN / MY).
 *
 * Velnox runs ONE verification system: SELLER / SHOP identity verification.
 * A shop whose verification status is approved shows the single green V on all
 * of its products. The V never asserts product quality, authenticity, or a
 * manufacturer warranty. These overrides replace the legacy product-verification
 * wording and the garbled Thai strings that predate this change.
 */
const thVerificationCopy = {
  sellerVerificationSeparateNote:
    "การยืนยันร้านค้าตรวจสอบตัวตนของร้านค้า — สินค้าทั้งหมดของร้านจะแสดงเครื่องหมาย V เมื่อร้านผ่านการยืนยัน",
  productVerificationSeparateNote:
    "เครื่องหมาย V แสดงว่าร้านค้าผ่านการยืนยันตัวตนตามเกณฑ์ของ Velnox",
  vInfoTitle: "V — ร้านค้าที่ได้รับการยืนยัน",
  vInfoDesc: "เครื่องหมาย V แสดงว่าร้านค้านี้ผ่านกระบวนการยืนยันตัวตนตามเกณฑ์ของ Velnox",
  vInfoCheckSeller: "ร้านค้านี้ผ่านการยืนยันตัวตนโดย Velnox",
  vInfoDisclaimer:
    "V หมายถึงร้านค้าผ่านการยืนยันตัวตนตามเกณฑ์ของ Velnox ไม่ได้เป็นการรับประกันคุณภาพ ความแท้จริง หรือการรับประกันจากผู้ผลิตของสินค้าแต่ละชิ้น",
  vInfoAriaLabel: "ข้อมูลการยืนยันร้านค้า",
} satisfies Partial<Dict["verification"]>;

const thCategoriesCopy = {
} satisfies Partial<Dict["categories"]>;

const thCategoryPicker: CategoryPickerCopy = {
  title: "เลือกหมวดหมู่สินค้า",
  search: "ค้นหาหมวดหมู่...",
  all: "ทั้งหมด",
  back: "ย้อนกลับ",
  cancel: "ยกเลิก",
  select: "เลือก",
  close: "ปิด",
  loading: "กำลังโหลดหมวดหมู่...",
  noResults: "ไม่พบหมวดหมู่ที่ค้นหา",
  noResultsHint: "ลองค้นหาด้วยคำอื่น",
  empty: "ไม่มีหมวดหมู่ย่อย",
  subcategories: "{count} หมวดย่อย",
  selected: "เลือกแล้ว",
};

const thGateCopy: GateCopy = {
  next: "ถัดไป",
  back: "ย้อนกลับ",
  submitApplication: "ส่งใบสมัคร",
  reviewHint: "ตรวจสอบข้อมูลให้ถูกต้องก่อนกดส่งคำขอสมัคร",
  stepStore: "ข้อมูลร้าน",
  stepApplicant: "ข้อมูลผู้สมัคร",
  stepIdentity: "ยืนยันตัวตน",
  stepReview: "ตรวจสอบ",
  sellerApplyTitle: "สมัครเป็นพ่อค้า",
  sellerApplyDesc: "กรอกข้อมูลด้านล่างเพื่อสมัครเป็นพ่อค้าบน Velnox",
  sellerCorrectionTitle: "แก้ไขคำขอสมัคร",
  sellerCorrectionDesc: "คำขอสมัครของคุณต้องแก้ไขข้อมูลบางส่วน",
  sellerActionRequired: "ต้องแก้ไขข้อมูล",
  sellerApplicantRequired: "กรุณากรอกชื่อ นามสกุล และเบอร์โทรศัพท์",
  sellerIdentityRequired: "กรุณาอัปโหลดเอกสารยืนยันตัวตนให้ครบทั้ง 3 รูป",
  sellerPendingTitle: "สมัครร้านค้าแล้ว",
  sellerPendingDesc: "ระบบได้รับคำขอของคุณแล้ว รอการตรวจสอบจากทีมงาน Velnox",
  sellerPendingStatus: "สถานะ: รอการตรวจสอบ",
  sellerPendingEta: "ทีมงานจะตรวจสอบคำขอของคุณภายใน 1-3 วันทำการ",
  sellerUnderReviewTitle: "กำลังตรวจสอบคำขอ",
  sellerUnderReviewDesc: "ทีมงาน Velnox กำลังตรวจสอบคำขอเปิดร้านค้าของคุณ",
  sellerUnderReviewStatus: "สถานะ: อยู่ระหว่างการตรวจสอบ",
  sellerUnderReviewHint: "กรุณารอผลการตรวจสอบ คุณจะได้รับการแจ้งเตือนเมื่อมีผลลัพธ์",
  sellerSubmittedTitle: "สมัครร้านค้าสำเร็จ",
  sellerSubmittedDesc: "ระบบได้รับคำขอของคุณแล้ว ทีมงานจะตรวจสอบและอนุมัติภายใน 1-3 วันทำการ",
  sellerSubmittedHint: "คุณจะได้รับการแจ้งเตือนเมื่อบัญชีได้รับการอนุมัติ หรือมีการร้องขอให้แก้ไข",
  sellerBackToHome: "กลับไปหน้าหลัก",
};

const thIdentityDoc: IdentityDocCopy = {
  sectionTitle: "เอกสารยืนยันตัวตน",
  securityNote: "เอกสารของคุณถูกจัดเก็บแบบส่วนตัว เปิดดูได้เฉพาะทีมงานตรวจสอบของ Velnox",
  idFront: "บัตรประชาชนด้านหน้า",
  idFrontHint: "ถ่ายให้เห็นเลขบัตรและรูปชัดเจน",
  idBack: "บัตรประชาชนด้านหลัง",
  idBackHint: "ถ่ายให้เห็นข้อความด้านหลังครบถ้วน",
  selfie: "เซลฟี่คู่กับบัตรประชาชน",
  selfieHint: "ถือบัตรข้างใบหน้า ให้เห็นทั้งใบหน้าและบัตร",
  choose: "แตะเพื่อเลือกรูป",
  formats: "JPG · PNG · WebP (สูงสุด 10 MB)",
  replace: "เปลี่ยนรูป",
  remove: "ลบ",
  uploading: "กำลังอัปโหลด...",
  uploaded: "อัปโหลดแล้ว",
  failed: "อัปโหลดไม่สำเร็จ",
  uploadFailed: "อัปโหลดไม่สำเร็จ กรุณาลองใหม่",
  invalidType: "ไฟล์ต้องเป็นรูปภาพ JPG, PNG หรือ WebP",
  tooLarge: "ไฟล์ใหญ่เกิน 10 MB",
  previewOnly: "ตัวอย่างรูปที่เลือก",
  notUploaded: "ยังไม่ได้อัปโหลด",
};

const thReviewReason: ReviewReasonCopy = {
  id_card_unclear: "รูปบัตรประชาชนไม่ชัดเจน",
  id_card_incomplete: "รูปบัตรประชาชนไม่ครบถ้วน",
  selfie_unclear: "รูปเซลฟี่ไม่ชัดเจน",
  selfie_missing_id: "รูปเซลฟี่มองไม่เห็นบัตรประชาชน",
  document_expired: "เอกสารหมดอายุ",
  applicant_mismatch: "ข้อมูลผู้สมัครไม่ตรงกับเอกสาร",
  store_incomplete: "ข้อมูลร้านค้าไม่ครบถ้วน",
  contact_incomplete: "ข้อมูลติดต่อไม่ครบถ้วน",
  address_incomplete: "ข้อมูลที่อยู่ไม่ครบถ้วน",
  duplicate_account: "พบการสมัครซ้ำซ้อน",
  policy_violation: "ไม่เป็นไปตามเกณฑ์ของ Velnox",
  other: "อื่น ๆ",
};

const thReview: ReviewCopy = {
  title: "ตรวจสอบการยืนยันร้านค้า",
  desc: "ตรวจสอบใบสมัครและหลักฐานยืนยันตัวตนของร้านค้า",
  applicantInfo: "ข้อมูลผู้สมัคร",
  storeInfo: "ข้อมูลร้านค้า",
  addressInfo: "ที่อยู่",
  identityDocs: "เอกสารยืนยันตัวตน",
  checklist: "รายการตรวจสอบ",
  checklistIdentity: "ตัวตน",
  checklistApplication: "ใบสมัคร",
  idCardReadable: "รูปบัตรประชาชนอ่านได้ชัดเจน",
  idCardComplete: "รูปบัตรประชาชนครบถ้วน",
  applicantMatches: "ข้อมูลผู้สมัครตรงกับเอกสาร",
  selfieShowsApplicant: "รูปเซลฟี่เห็นผู้สมัครชัดเจน",
  selfieShowsIdCard: "รูปเซลฟี่เห็นบัตรประชาชนชัดเจน",
  imageQuality: "คุณภาพรูปยอมรับได้",
  applicantComplete: "ข้อมูลผู้สมัครครบถ้วน",
  storeComplete: "ข้อมูลร้านค้าครบถ้วน",
  contactComplete: "ข้อมูลติดต่อครบถ้วน",
  addressComplete: "ข้อมูลที่อยู่ครบถ้วน",
  decision: "ผลการตรวจสอบ",
  approve: "อนุมัติ",
  reject: "ปฏิเสธ",
  suspend: "ระงับ",
  requestCorrection: "ขอให้แก้ไข",
  confirmReject: "ยืนยันปฏิเสธ",
  confirmSuspend: "ยืนยันระงับ",
  confirmCorrection: "ยืนยันขอให้แก้ไข",
  reasonLabel: "เหตุผล (จำเป็น)",
  reasonPlaceholder: "เลือกเหตุผลด้านบน แล้วเพิ่มรายละเอียดเพิ่มเติมได้",
  noteLabel: "หมายเหตุภายใน (ผู้สมัครไม่เห็น)",
  notePlaceholder: "บันทึกสำหรับทีมตรวจสอบเท่านั้น",
  history: "ประวัติการตรวจสอบ",
  historyEmpty: "ยังไม่มีประวัติการตรวจสอบ",
  loadingEvidence: "กำลังโหลดหลักฐานอย่างปลอดภัย...",
  evidenceFailed: "โหลดหลักฐานไม่สำเร็จ",
  evidenceEmpty: "ไม่มีหลักฐานที่แนบ",
  signedExpiry: "ลิงก์หลักฐานมีอายุ 5 นาที — ปิดแล้วเปิดใหม่เพื่อรับลิงก์ใหม่",
  searchPlaceholder: "ค้นหาชื่อร้าน ผู้สมัคร หรืออีเมล",
  filterAll: "ทั้งหมด",
  filterPending: "รอการยืนยัน",
  filterVerified: "ยืนยันแล้ว",
  filterRejected: "ถูกปฏิเสธ",
  filterSuspended: "ถูกระงับ",
  noApplications: "ไม่พบใบสมัคร",
  loading: "กำลังโหลด...",
  loadFailed: "โหลดไม่สำเร็จ",
  retry: "ลองใหม่",
  applicationDetail: "รายละเอียดใบสมัคร",
  close: "ปิด",
  actionSubmitted: "ส่งใบสมัคร",
  actionResubmitted: "ส่งใบสมัครใหม่",
  actionUnderReview: "เข้าสู่การตรวจสอบ",
  actionNeedsCorrection: "ขอให้แก้ไข",
  actionApproved: "อนุมัติ",
  actionRejected: "ปฏิเสธ",
  actionSuspended: "ระงับ",
  pendingBanner: "{count} การยืนยันรอตรวจสอบ",
  noPending: "ไม่มีการยืนยันรอตรวจสอบในขณะนี้",
  submittedAt: "ส่งเมื่อ {date}",
  reviewAction: "ตรวจสอบ",
  resultApproved: "อนุมัติแล้ว ✅",
  resultRejected: "ปฏิเสธแล้ว",
  resultSuspended: "ระงับแล้ว",
  resultCorrection: "ส่งคำขอแก้ไขแล้ว",
  actionFailed: "ไม่สำเร็จ กรุณาลองอีกครั้ง",
  revokeTitle: "ระงับและลบร้านค้า",
  revokeDesc: "คุณกำลังจะระงับและลบร้านค้า {shop} ออกจากระบบ",
  revokeEffect: "การดำเนินการนี้จะ:",
  revokeEffectSeller: "ระงับบัญชีผู้ขาย",
  revokeEffectProducts: "นำสินค้าทั้งหมดออกจากร้าน",
  revokeEffectAudit: "บันทึกประวัติการดำเนินการ",
  revokeReasonLabel: "เหตุผลที่ระงับ *",
  revokeReasonPlaceholder: "กรุณาระบุเหตุผล...",
  revokeCancel: "ยกเลิก",
  revokeConfirm: "ยืนยันระงับ",
  revokeSuccess: "ระงับและลบร้านค้าแล้ว",
  totalCount: "ทั้งหมด {total} รายการ",
  pageOf: "หน้า {page} / {totalPages}",
  previous: "ก่อนหน้า",
  next: "ถัดไป",
};

/**
 * All locale dictionaries keyed by language code. Adding a language means
 * adding a dictionary here (plus an entry in ../config).
 */
/**
 * Chat inbox / thread copy (2026-11) — Mesages-style inbox, presence and read
 * receipts. Kept as a merge patch because `th.ts` / `my.ts` are past this
 * workspace's edit window; `Dict` is derived from `th`, and `t()` takes a plain
 * key string, so patch-only keys are safe and still parity-checked.
 */
const thChatUi = {
  messagesTitle: "ข้อความ",
  searchPlaceholder: "ค้นหาการสนทนา",
  filterAll: "ทั้งหมด",
  filterUnread: "ยังไม่อ่าน",
  filterSupport: "ซัพพอร์ต",
  online: "ออนไลน์",
  lastActive: "ใช้งานล่าสุด {time}",
  seen: "อ่านแล้ว",
  newMessages: "ข้อความใหม่",
  noResultsTitle: "ไม่พบการสนทนา",
  noResultsDesc: "ลองเปลี่ยนคำค้นหรือตัวกรอง",
  emoji: "อีโมจิ",
};

/** Payment-UX copy (2026-11-02): countdown/expiry + typed payment errors. */
const thPaymentUx = {
  paymentNoLongerAvailable:
    "คำสั่งซื้อนี้อยู่นอกช่วงเวลาชำระเงินแล้ว — กรุณาสร้างคำสั่งซื้อใหม่หรือติดต่อร้านค้า",
  paymentAlreadyInProgress:
    "มีรายการชำระเงินที่เปิดอยู่ ระบบกำลังพาคุณกลับไปยังหน้าชำระเงินเดิม",
  testModeNotice:
    "โหมดทดสอบ — ระบบยังไม่ตัดเงินจริง ใช้บัตรทดสอบ 4242 4242 4242 4242 เพื่อทดลองชำระเงิน",
};

/** VelCenter shell copy (2026-11-02). */
const thCenterUi = {
  nav: { sections: "ส่วนงาน", overview: "ภาพรวม", chat: "แชท", orders: "ออเดอร์", intel: "Intelligence", products: "สินค้า", sellers: "พ่อค้า", categories: "หมวดหมู่" },
  title: "ศูนย์ควบคุม Velnox",
  subtitle: "ภาพรวมทั้งบริษัท ออเดอร์ ระบบอัจฉริยะ และสิทธิ์การเข้าถึงตามยศ",
  realtime: { reconnecting: "กำลังเชื่อมต่อเรียลไทม์ใหม่…" },
  queue: { loadFailed: "โหลดตัวเลขคิวงานไม่สำเร็จ:" },
};

/**
 * Seller performance (Phase 1) — page-level copy for the seller dashboard.
 * Authored as a patch namespace so the large dictionaries are not edited; the
 * three languages carry the identical key set (guard: bun run i18n:check).
 */
const thSellerPerf = {
  businessTitle: "\u0e20\u0e32\u0e1e\u0e23\u0e27\u0e21\u0e18\u0e38\u0e23\u0e01\u0e34\u0e08",
  unitsLabel: "\u0e0a\u0e34\u0e49\u0e19\u0e17\u0e35\u0e48\u0e02\u0e32\u0e22\u0e44\u0e14\u0e49",
  goalsTitle: "\u0e40\u0e1b\u0e49\u0e32\u0e2b\u0e21\u0e32\u0e22\u0e02\u0e2d\u0e07\u0e04\u0e38\u0e13",
  loadFailed: "\u0e42\u0e2b\u0e25\u0e14\u0e02\u0e49\u0e2d\u0e21\u0e39\u0e25\u0e44\u0e21\u0e48\u0e2a\u0e33\u0e40\u0e23\u0e47\u0e08",
  loadFailedDesc: "\u0e23\u0e30\u0e1a\u0e1a\u0e14\u0e36\u0e07\u0e02\u0e49\u0e2d\u0e21\u0e39\u0e25\u0e08\u0e32\u0e01\u0e40\u0e0b\u0e34\u0e23\u0e4c\u0e1f\u0e40\u0e27\u0e2d\u0e23\u0e4c\u0e44\u0e21\u0e48\u0e2a\u0e33\u0e40\u0e23\u0e47\u0e08 \u0e01\u0e23\u0e38\u0e13\u0e32\u0e25\u0e2d\u0e07\u0e2d\u0e35\u0e01\u0e04\u0e23\u0e31\u0e49\u0e07",
  progressNote: "\u0e04\u0e27\u0e32\u0e21\u0e04\u0e37\u0e1a\u0e2b\u0e19\u0e49\u0e32\u0e40\u0e1b\u0e49\u0e32\u0e2b\u0e21\u0e32\u0e22\u0e04\u0e34\u0e14\u0e08\u0e32\u0e01\u0e22\u0e2d\u0e14\u0e17\u0e35\u0e48\u0e04\u0e38\u0e13\u0e1a\u0e31\u0e19\u0e17\u0e36\u0e01\u0e44\u0e27\u0e49",
};

/** Goal-card labels — merged into `sellerDash.goals` for all three languages. */
const thGoalLabels = {
  atRisk: "\u0e40\u0e01\u0e34\u0e19\u0e01\u0e33\u0e2b\u0e19\u0e14",
  onTrack: "\u0e15\u0e32\u0e21\u0e41\u0e1c\u0e19",
  dueOn: "\u0e01\u0e33\u0e2b\u0e19\u0e14 {date}",
  recordProgress: "\u0e1a\u0e31\u0e19\u0e17\u0e36\u0e01\u0e04\u0e27\u0e32\u0e21\u0e04\u0e37\u0e1a\u0e2b\u0e19\u0e49\u0e32",
  optionsAria: "\u0e15\u0e31\u0e27\u0e40\u0e25\u0e37\u0e2d\u0e01\u0e40\u0e1b\u0e49\u0e32\u0e2b\u0e21\u0e32\u0e22",
  editGoal: "\u0e41\u0e01\u0e49\u0e44\u0e02\u0e40\u0e1b\u0e49\u0e32\u0e2b\u0e21\u0e32\u0e22",
  categoryRevenue: "\u0e22\u0e2d\u0e14\u0e02\u0e32\u0e22",
  categoryOrders: "\u0e2d\u0e2d\u0e40\u0e14\u0e2d\u0e23\u0e4c",
  categoryCustomers: "\u0e25\u0e39\u0e01\u0e04\u0e49\u0e32\u0e43\u0e2b\u0e21\u0e48",
  categoryOther: "\u0e2d\u0e37\u0e48\u0e19 \u0e46",
  periodMonthly: "\u0e23\u0e32\u0e22\u0e40\u0e14\u0e37\u0e2d\u0e19",
  periodQuarterly: "\u0e23\u0e32\u0e22\u0e44\u0e15\u0e23\u0e21\u0e32\u0e2a",
  periodYearly: "\u0e23\u0e32\u0e22\u0e1b\u0e35",
};

/**
 * My Shop (velseller `/seller/shop`) — Part 1 redesign copy.
 *
 * Added as patch objects rather than edits to `th.ts` / `en.ts` / `my.ts`:
 * `my.ts` is fragile in this environment and every locale must stay at parity,
 * so all three dictionaries are extended together here and merged below.
 */
const thSellerShopExt = {
  identityEdit: "แก้ไขข้อมูลร้าน",
  identityEditDesc: "ชื่อร้าน คำอธิบาย และเบอร์ติดต่อที่ลูกค้าเห็นบนหน้าร้าน velshop",
  fieldName: "ชื่อร้าน",
  fieldDescription: "คำอธิบายร้าน",
  fieldPhone: "เบอร์ติดต่อร้าน",
  save: "บันทึก",
  saving: "กำลังบันทึก...",
  savedToast: "บันทึกข้อมูลร้านแล้ว",
  saveFailed: "บันทึกไม่สำเร็จ กรุณาลองอีกครั้ง",
  viewShop: "ดูหน้าร้าน",
  slugLabel: "ที่อยู่หน้าร้าน",
  slugHint: "ใช้ได้เฉพาะ a-z 0-9 และ -",
  shopStatusActive: "เปิดขาย",
  shopStatusSuspended: "ถูกระงับ",
  shopStatusClosed: "ปิดร้าน",
  productsLoading: "กำลังโหลดสินค้า",
  productsLoadFailed: "โหลดสินค้าไม่สำเร็จ",
  productsLoadFailedDesc: "เซิร์ฟเวอร์ไม่ได้ส่งข้อมูลสินค้า กรุณาลองอีกครั้ง",
  retry: "ลองอีกครั้ง",
  emptyFilteredTitle: "ไม่มีสินค้าในสถานะนี้",
  emptyFilteredDesc: "เปลี่ยนตัวกรอง หรือเพิ่มสินค้าใหม่",
  onboardTitle: "เปิดร้านค้าของคุณกับ Velnox",
  onboardDesc:
    "เริ่มขายที่หน้าร้าน velshop — ค่าธรรมเนียม 3% ต่อชิ้น พร้อมนโยบายตีกลับครอบคลุมไม่เกิน 10% ของยอดขาย",
  onboardName: "ชื่อร้านค้า",
  onboardNamePh: "เช่น ร้านผักสดบ้านนา",
  onboardSlug: "ที่อยู่หน้าร้าน (ไม่บังคับ)",
  onboardDescLabel: "คำโปรยร้าน (ไม่บังคับ)",
  onboardDescPh: "สินค้าสดจากสวนของเรา ส่งทุกเช้า",
  onboardTax: "เลขผู้เสียภาษี (ไม่บังคับ)",
  onboardTaxHint: "เลข 13 หลัก — ใช้สำหรับเอกสารภาษีภายหลัง",
  onboardCta: "เปิดร้านค้า",
  onboardOpening: "กำลังเปิดร้าน...",
  onboardNameRequired: "กรุณากรอกชื่อร้าน",
  verifyTitle: "ยืนยันตัวตนร้านค้า",
  verifyStepRequirements: "สิ่งที่ต้องเตรียม",
  verifyStepEvidence: "อัปโหลดหลักฐาน",
  verifyReq1: "บัตรประชาชน หรือหนังสือรับรองบริษัทของผู้ขาย",
  verifyReq2: "รูปถ่ายคู่บัตร หรือหลักฐานที่อยู่ของร้าน",
  verifyReq3: "ข้อมูลต้องตรงกับชื่อร้านที่แสดงบนหน้าร้าน",
  verifyNext: "ถัดไป",
  verifyBack: "ย้อนกลับ",
  verifyUploading: "กำลังอัปโหลด...",
  verifyNoEvidence: "อัปโหลดหลักฐานอย่างน้อย 1 ไฟล์",
  verifyDocIdCard: "บัตรประชาชน (หน้า)",
  verifyDocSelfie: "เซลฟี่คู่บัตรประชาชน",
  verifyDocIdCardBack: "บัตรประชาชน (หลัง)",
  mediaLogo: "โลโก้ร้าน",
  mediaCover: "ภาพหน้าปกร้าน",
  mediaLogoHint: "JPG, PNG, WebP, AVIF · ไม่เกิน 5 MB",
  mediaCoverHint: "อัตราส่วน 16:9 · ไม่เกิน 5 MB",
  mediaUpload: "อัปโหลดรูป",
  mediaReplace: "เปลี่ยนรูป",
  mediaRemove: "ลบรูป",
  mediaUploading: "กำลังอัปโหลด...",
  mediaSaved: "อัปโหลดรูปแล้ว",
  mediaUploadFailed: "อัปโหลดไม่สำเร็จ กรุณาลองอีกครั้ง",
  mediaBadType: "รองรับเฉพาะ JPG, PNG, WebP, AVIF",
  mediaTooLarge: "ไฟล์ใหญ่เกิน 5 MB",
  mediaConvertFailed: "เบราว์เซอร์นี้แปลงรูปเป็น WebP ไม่ได้ กรุณาใช้ไฟล์ WebP",
  fieldCategory: "หมวดหมู่ร้าน",
  fieldCategoryPh: "เช่น สินค้าเกษตรแปรรูป",
  fieldCategoryHint: "ข้อความอิสระ ไม่เกิน 100 ตัวอักษร",
  fieldAddress: "ที่อยู่ร้าน",
  fieldAddressLine1: "ที่อยู่ (บรรทัด 1)",
  fieldSubdistrict: "ตำบล/แขวง",
  fieldDistrict: "อำเภอ/เขต",
  fieldCity: "จังหวัด",
  fieldPostalCode: "รหัสไปรษณีย์",
  fieldPostalInvalid: "รหัสไปรษณีย์ต้องเป็นตัวเลข 5 หลัก",
  onboardStepShop: "ข้อมูลร้าน",
  onboardStepIdentity: "ยืนยันตัวตน",
  onboardIdentityNote:
    "Velnox ตรวจสอบตัวตนผู้ขายทุกราย — เตรียมบัตรประชาชน (หน้าและหลัง) และรูปเซลฟี่คู่บัตร",
  onboardFirstName: "ชื่อจริง",
  onboardLastName: "นามสกุล",
  onboardPhone: "เบอร์โทรศัพท์",
  onboardMissingDocs: "ต้องอัปโหลดบัตรประชาชน (หน้าและหลัง) และรูปเซลฟี่คู่บัตรให้ครบ",
  verifyPrivacy: "เอกสารส่งถึงทีม Velnox เท่านั้น ไม่แสดงต่อสาธารณะ",
  verifyPendingHint: "อยู่ระหว่างการตรวจสอบ",
  verifyVerifiedText: "ร้านนี้ผ่านการยืนยันแล้ว",
};

// ─── Thaimart-style UI components (topBanner, categoryStrip, liveSection) ────
// The keys live in the `thaimartUi` top-level namespace of th.ts/en.ts/my.ts.
// No patch needed here — full parity via the locale files.

// ─── Server-authoritative shipping (quote- and order-pricing copy) ─────────
// Added here, not in the locale files, so a single patch lights up th/en/my at
// once and the huge `my.ts` is not edited by hand.
const thShippingUx = {
  shippingFree: "ฟรีค่าจัดส่ง",
  shippingFreeThreshold: "ฟรีค่าจัดส่ง (ครบยอดที่กำหนด)",
  shippingCalculating: "กำลังคำนวณค่าจัดส่ง…",
  shippingRetry: "ลองใหม่",
  shippingPickAddress: "เลือกที่อยู่ก่อน",
  chooseCarrier: "เลือกขนส่งของคุณ",
  buyerPaysShipping: "ผู้ซื้อเป็นผู้เลือกและจ่ายค่าจัดส่งเองตามยอดที่แสดง แยกตามแต่ละร้าน",
  deliveryDays: "ประมาณ {min}–{max} วัน",
  shippingTestOnly: "ตัวเลือกสำหรับทดสอบเท่านั้น ยังไม่รับเงินจริง",
  shippingPickCarrier: "เลือกขนส่งให้ครบทุกพัสดุ",
  buyerCarrier: "ขนส่งที่ผู้ซื้อเลือก (แก้ไขไม่ได้)",
  buyerCarrierMissing: "ยังไม่มีข้อมูลขนส่งที่ผู้ซื้อยืนยัน หรือยังไม่สามารถจัดส่งจริงได้",
  shippingPerShop: "(แยกตาม {count} ร้าน)",
  shippingUnavailable: "คำนวณค่าจัดส่งไม่สำเร็จ กรุณาลองใหม่อีกครั้ง",
  shippingQuoteRequired: "กรุณารอระบบคำนวณค่าจัดส่งก่อนชำระเงิน",
  shippingQuoteRefresh: "ค่าจัดส่งหรือราคาสินค้าเปลี่ยนแล้ว กรุณาตรวจยอดใหม่ก่อนชำระเงิน",
  shippingDestinationUnsupported: "ยังไม่รองรับการจัดส่งไปยังที่อยู่นี้",
  discount: "ส่วนลด",
};

// Seller-facing delivery configuration (Velseller → My Shop).
const thSellerShippingUx = {
  shippingTitle: "การจัดส่งของร้าน",
  shippingFee: "ค่าจัดส่งต่อพัสดุ (บาท)",
  shippingFeeHint: "เว้นว่าง = ใช้ค่าเริ่มต้นของแพลตฟอร์ม · ใส่ 0 = ส่งฟรี",
  freeShippingThreshold: "ส่งฟรีเมื่อซื้อครบ (บาท)",
  freeShippingThresholdHint: "เว้นว่าง = ไม่มีเงื่อนไขส่งฟรี",
  shippingSaved: "บันทึกการตั้งค่าจัดส่งแล้ว",
  shippingInvalid: "กรุณากรอกตัวเลข 0 ขึ้นไป (ทศนิยมไม่เกิน 2 ตำแหน่ง)",
  shippingPlatformDefault: "ใช้ค่าเริ่มต้นของแพลตฟอร์ม",
};

// ─── Wholesale pack display (cart) ─────────────────────────────────────────
// A cart line priced at a wholesale tier says WHY it is cheaper: how many packs,
// how many units per pack, and the pack price the server charged.
const thCartWholesaleUx = {
  wholesaleBadge: "{packs} แพ็ค × {size} ชิ้น · ฿{price}/แพ็ค",
};

export const dictionary: Dict = {
    ...th,
    sellerPerf: thSellerPerf,
    sellerDash: {
      ...th.sellerDash,
      shop: { ...th.sellerDash.shop, ...thSellerShopExt, ...thSellerShippingUx },
      goals: { ...th.sellerDash.goals, ...thGoalLabels },
    },
    center: thCenterUi,
    checkout: { ...th.checkout, ...thPaymentUx, ...thShippingUx },
    cart: { ...th.cart, ...thCartWholesaleUx },
    chat: { ...th.chat, ...thChatUi },
    verification: { ...th.verification, ...thVerificationCopy },
    categories: { ...th.categories, ...thCategoriesCopy },
    categoryPicker: thCategoryPicker,
    gate: { ...th.gate, ...thGateCopy },
    identityDoc: thIdentityDoc,
    reviewReason: thReviewReason,
    review: thReview,
  } as Dict;
