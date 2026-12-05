# Báo cáo kiểm thử - nhánh `sua-thanh-toan-tab-nhan` (nền origin/multi-tenant)

Ngày: 2026-12-05. Người kiểm: Tester. Không sửa code nghiệp vụ, không commit/push, không kết nối Firebase thật, không chạy `firebase`, không sửa public/firebase-config.js của dự án.

## Kết luận: PASS (không phát hiện lỗi chặn deploy; có 2 ghi chú nhỏ)

## Bảng tiêu chí

| AC | Nội dung | Kết quả | Bằng chứng |
|----|----------|---------|-----------|
| AC-1 | `node tests/payment.test.js` | PASS | 24 passed, 0 failed. Test nạp core.js/patient-detail.js thật của nhánh này vào vm với đối tượng giả; không thấy chỗ nào thiếu do khác biệt multi-tenant (core.js đã có `show`, `hint`, `data-field`, `onRender` trong App.formModal/fieldHtml). Lưu ý: test không chạy firebase-adapter.js nên không kiểm lớp Firestore (xem AC-3). |
| AC-2 | Diff chỉ đụng file cho phép | PASS | `git diff --name-only origin/multi-tenant..HEAD`: docs/test-report.md, public/css/style.css, public/js/core.js, public/js/pages/patient-detail.js, public/js/pages/patients.js, tests/payment.test.js. Không đụng firebase-adapter.js, firestore.rules, firebase.json, admin.html, nhan-ma.html, public/admin/*, main.js. Đã đọc từng hunk: chỉ thêm/đổi bindMoney, patientFinance, paymentForm, printReceipt, tabPay, TABS, badge; không có hunk nào xóa/ghi đè đoạn license, readonly, tenant (grep `readonly|licen` trong 3 file JS bị sửa không có kết quả, tức các file này vốn không chứa logic bản quyền; việc chặn khi hết hạn nằm ở firebase-adapter.js và firestore.rules, không bị đụng). |
| AC-3 | Rules cho phép ghi `charge`; PUT là merge | PASS | firestore.rules: `match /{col}/{id}` dưới tenants/{tid} cho `allow write: if isMember(tid) && licenseActive(tid)` với mọi col trừ users/branches/meta/logs; không có ràng buộc tên trường nào với transactions, nên `charge` được ghi. firebase-adapter.js:473 PUT dùng `ref.doc(id).set(clean(patch), { merge: true })` nên giữ trường cũ; POST (dòng 445) `set(data)` tạo mới giữ nguyên `charge`. `clean` = JSON.parse(JSON.stringify) chỉ bỏ undefined. |
| AC-4 | Mọi nơi dùng patientFinance không vỡ | PASS | grep toàn bộ: dashboard.js:5 (dùng `.debt`), patients.js:53,84,85 (`.debt`, `.totalCost`, `.paid`), reports.js:102 (`.debt`), reports.js:107-115 (spread `...fin`, dùng `.treated/.paid/.debt`), patient-detail.js:25,429,481,492. Mọi trường cũ (planTotal, treated, paid, debt, remainingPlan) vẫn còn; thêm charged, totalCost. finance.js không gọi patientFinance. |
| AC-5 | Dữ liệu cũ không có `charge` tính như trước | PASS | `Number(t.charge) \|\| 0` cho undefined/null/rác = 0, nên debt = treated - paid như cũ. Test AC-3a/3b trong tests/payment.test.js pass; thêm phiếu không charge qua API nội bộ vẫn lưu bình thường. |
| AC-6 | Chạy bản copy chế độ nội bộ, API, đọc db.json | PASS | Bản copy ở scratchpad\nktm-qa2, firebase-config.js trong bản copy = `window.FIREBASE_CONFIG = {};`, cổng 3935, đã tắt (không còn tiến trình LISTEN). Đăng nhập admin, POST patients (201), POST appointments (201), POST transactions có charge=29.000.000 amount=15.000.000 (201), PUT transactions đổi amount=20.000.000 và content. db.json: phiếu sau PUT còn đủ type, date, charge=29000000, method, patientId, person, group, code, createdAt, createdBy, thêm updatedAt/updatedBy. Phiếu không charge cũng tạo được. |

## Đánh giá rủi ro khi deploy lên website

Mức rủi ro: THẤP, với điều kiện deploy từ chính nhánh này (nền multi-tenant) và chỉ deploy hosting.

- Phạm vi thay đổi chỉ là giao diện/tính toán phía client (core.js, patient-detail.js, patients.js, style.css). Không đụng adapter Firestore, rules, license, firebase.json, nên không lặp lại sự cố lần trước (bản cũ ghi đè bản multi-tenant).
- Không có thay đổi schema bắt buộc: `charge` là trường tùy chọn, rules không chặn, dữ liệu cũ tính như trước.
- Điều kiện cần giữ: (1) deploy từ nhánh này, không từ main; (2) chỉ `firebase deploy --only hosting`, không deploy firestore rules từ nhánh khác; (3) trước deploy xác nhận public/firebase-config.js là cấu hình thật (bản trong repo giữ nguyên, không bị sửa) và public/ không chứa file của bản cũ; (4) nên thử một phiếu thu có charge trên website sau deploy (tài khoản còn hạn) vì Rules/adapter chưa được chạy với Firestore thật trong phiên kiểm này (rules chỉ đọc bằng mắt, không chạy emulator).
- Giới hạn kiểm: GUI/trình duyệt chưa chạy (con trỏ ô tiền, giao diện form, màu badge chỉ được kiểm qua test giả lập vm và đọc code).

## Lỗi / ghi chú (không chặn)

1. Ghi chú nhỏ, hiển thị: public/js/pages/reports.js:111 tab Công nợ vẫn có cột "Đã điều trị" (x.treated) trong khi còn nợ giờ = treated + charged - paid, nên với khách có charge các cột không cộng khớp (ví dụ treated 0, paid 15tr, nợ 14tr). Đề xuất đổi sang `x.totalCost` ("Tổng chi phí"). Cũng áp dụng cho dòng xuất CSV cong-no.csv (reports.js:115) nếu có cột treated.
2. Ghi chú nhỏ: trang Thu/Chi chung (public/js/pages/finance.js:11,21) sửa phiếu của khách không có ô `charge`; vẫn an toàn vì PUT merge giữ nguyên `charge`, nhưng người dùng không thấy/sửa được charge ở đó (chỉ sửa ở hồ sơ khách).
