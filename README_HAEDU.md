# HAEdu – bản nhân bản source CTEdu

Nguồn: CTEdu(2).zip. Đây là bản source ứng viên, chưa build hoặc nghiệm thu production. Không deploy vào CTEdu.

## Cài đặt
Node.js 22, Firebase CLI. Từ thư mục gốc chạy `npm ci`, `npm run typecheck`, `npm run build`. Nếu npm ci báo lockfile không đồng bộ, kiểm tra trên bản gốc trước khi cập nhật lockfile. Không nâng cấp dependencies tùy tiện. Cấu hình Web Firebase HAEdu đã có trong client/.env.local; bổ sung VITE_FIREBASE_VAPID_KEY từ Firebase Cloud Messaging HAEdu.

## Firebase
Bật Authentication (Email/password), Firestore, Blaze nếu cần Functions. Tạo các secret riêng cho HAEdu: MEDIA_CONFIG, GOTENBERG_URL, GEMINI_API_KEY, FACE_AI_URL. Không dùng bucket hoặc tài khoản lưu trữ của CTEdu. Kiểm tra schema MEDIA_CONFIG trong functions/src/media.ts và children.ts. Face AI cần dịch vụ riêng và IAM; đặt HAEDU_FACE_AI_EXPECTED_URL trong functions/.env.haedu-754c5 trùng URL secret. Passkey mặc định dùng haedu-754c5.web.app; đổi HAEDU_RP_ID sang hostname chính thức trước deploy. Không dùng passkey của CTEdu.

Sau khi kiểm thử, deploy với project chỉ định rõ:
```
firebase deploy --only firestore:rules,firestore:indexes --project haedu-754c5
firebase deploy --only functions --project haedu-754c5
firebase deploy --only hosting --project haedu-754c5
```
Không chạy các lệnh này trước khi hoàn tất cấu hình và nghiệm thu.

## Super Admin
Tạo tài khoản Email/password trong Authentication của HAEdu, lấy UID. Dùng Application Default Credentials có quyền trên HAEdu. Sau khi build functions:
```
GCLOUD_PROJECT=haedu-754c5 CONFIRM_BOOTSTRAP=haedu-754c5 node functions/scripts/bootstrap.cjs UID
```
PowerShell: `$env:GCLOUD_PROJECT='haedu-754c5'; $env:CONFIRM_BOOTSTRAP='haedu-754c5'; node functions/scripts/bootstrap.cjs UID`
Script giữ cơ chế roles.manage của CTEdu và chỉ khởi tạo một lần. Không sao chép tài khoản hoặc dữ liệu production.

## Kiểm tra còn thiếu
- npm ci offline thất bại vì thiếu firebase-admin trong cache; chưa chạy build, typecheck, unit tests hoặc kiểm thử trình duyệt.
- Logo HA tạm, màu sắc chuyển đổi tự động từ CSS CTEdu; cần duyệt giao diện PC/mobile theo mẫu Hạ An. Word/PDF cần xem lại hình ảnh và chữ ký trong template. Phiếu học phí đã loại QR và tài khoản ngân hàng CTEdu; chưa có tài khoản thanh toán Hạ An.
- Chưa có VAPID, domain chính thức, secret và dịch vụ Face AI riêng. Chưa deploy hoặc ghi dữ liệu Firebase.
- Nghiệm thu từng module: đăng nhập, phân quyền, quản trị, trẻ, kho mục tiêu, kế hoạch, báo cáo, đánh giá, điểm danh, dạy thay, chấm công, học phí, thông báo, PWA, media, Word/PDF, bảo trì, parent portal. Kiểm tra cả Admin, Super Admin, giáo viên và phụ huynh.
- Tên workspace npm, một số tên CSS, feature flag nội bộ vẫn giữ nguyên để tránh thay đổi contract. Không dùng chung origin hosting với CTEdu.
