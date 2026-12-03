# Báo cáo kiểm thử - commit 6cc7288

Phạm vi: `public/js/core.js`, `public/js/pages/patient-detail.js`, `public/js/pages/patients.js`, `public/css/style.css`.
Ngày: 2026-12-04. Không có docs/spec.md; tiêu chí lấy từ yêu cầu của Boss (AC-1..AC-6).

## Kết luận tổng: PASS

- Test tự động `tests/payment.test.js`: 24/24 PASS (chạy: `node tests/payment.test.js`).
- Chạy server.js trên bản sao với dữ liệu giả (cổng 3925, config Firebase rỗng): sửa phiếu không mất trường nào.
- Không tìm thấy lỗi. Không có thay đổi nào có thể gây mất, xóa hay ghi đè sai dữ liệu hiện có.

An toàn khi test: không kết nối Firebase, không chạy lệnh `firebase`, không sửa `public/firebase-config.js` trong dự án (chỉ ghi đè bản sao trong scratchpad). Test unit nạp code vào `vm` với document/fetch giả (fetch ném lỗi nếu bị gọi). Server bản sao đã tắt (cổng 3925 không còn nghe). `git status` của dự án chỉ có thêm `tests/` và `docs/`.

## Bảng tiêu chí

| AC | Trạng thái | Bằng chứng |
|---|---|---|
| AC-1 Ô tiền | PASS | Test AC-1a..1i: gõ liên tục 1234567 thành `1.234.567`; chèn chữ số vào giữa thì con trỏ nằm ngay sau chữ số vừa gõ (kể cả khi dấu chấm mới chèn thêm trước con trỏ); Backspace ngay sau dấu chấm và Delete ngay trước dấu chấm xóa chữ số kế bên (`1.234.567` thành `234.567` và `134.567`); Backspace/Delete thường và xóa vùng chọn không bị can thiệp; bỏ số 0 đầu (`000123` thành `123`, `0` giữ `0`); chữ cái bị loại; giới hạn 15 chữ số; `readForm` đọc `29.000.000` ra 29000000, rỗng ra 0. |
| AC-2 patientFinance | PASS | Test AC-2a: debt = treated + charged - paid. charged chỉ cộng `charge` của phiếu `thu`; `charge` trên phiếu `chi` bị bỏ qua; phiếu `chi` giảm paid; khách khác không bị tính. Có thêm `totalCost` và `charged`; `planTotal`, `treated`, `paid`, `debt`, `remainingPlan` giữ nguyên ý nghĩa. core.js:97-104. |
| AC-3 Tương thích dữ liệu cũ | PASS | Test AC-3a/b/c: phiếu không có `charge` cho `charged=0`, `debt = treated - paid` đúng công thức cũ. `charge` là null, chuỗi rỗng, chuỗi rác, hoặc `amount` thiếu đều không NaN/undefined (`Number(t.charge) \|\| 0`). Khách không có dữ liệu cho toàn số 0. |
| AC-4 Form thanh toán | PASS | Test AC-4a..4h. Ví dụ nợ cũ 0 + chi phí 29.000.000, khách trả 15.000.000 cho "Còn nợ sau lần này" = 14.000.000. Sửa phiếu thu cũ (không có charge), phiếu thu có charge và phiếu chi: "Nợ cũ" loại trừ đúng ảnh hưởng của chính phiếu. Loại `chi`: ô chi phí ẩn (`show`), phần tóm tắt tính chi phí = 0, submit lưu `charge = 0`. Số âm bị chặn (không gọi save). Cả amount và charge bằng 0 bị chặn; chỉ một trong hai > 0 thì cho lưu. |
| AC-5a Save/merge | PASS | Xem phần rủi ro bên dưới. |
| AC-5b Commit không xóa/migrate | PASS | Xem phần rủi ro bên dưới. |
| AC-5c Deploy hosting | PASS | firebase.json: `hosting.public = "public"`; Firestore chỉ được khai báo cho rules và indexes, mà `--only hosting` không đụng tới. |
| AC-6 Nơi khác dùng patientFinance | PASS | dashboard.js:5 (`totalDebt`), patients.js:53/84-85 (danh sách và xuất Excel), reports.js:102/107 chỉ dùng `.debt` và spread trường mới, không lỗi. Test mô phỏng totalDebt và reports cho kết quả đúng, không NaN. `printReceipt` với phiếu cũ và mới không sinh "NaN"/"undefined"; phiếu chỉ in dòng "Chi phí phát sinh" khi charge > 0. |

## Đánh giá rủi ro mất dữ liệu

Kết luận: **rủi ro mất, xóa hoặc ghi đè sai dữ liệu hiện có là rất thấp, gần như không có**, vì các lý do sau.

1. **Save là merge, không ghi đè cả document.**
   - Firestore: `firebase-adapter.js:283` dùng `ref.doc(id).set(clean(patch), { merge: true })`, tức chỉ cập nhật các trường gửi lên. Bản ghi cache trong bộ nhớ cũng là `{ ...existing, ...patch }` (dòng 285-286).
   - server.js (chế độ file): PUT làm `list[idx] = { ...list[idx], ...body, ... }`, cũng là merge.
   - Kiểm chứng thực tế trên bản sao server.js: tạo phiếu kiểu cũ (không có `charge`, kèm trường lạ `legacyField`, `note`), rồi PUT đúng payload mà `paymentForm` gửi khi sửa. Đọc lại `data/db.json`: không mất trường nào ("keys lost: none"); `legacyField`, `note`, `code`, `createdAt` còn nguyên; `charge` và `amount` được cập nhật. PUT một phần cũng giữ `legacyField`. Số phiếu và số khách không đổi, các phiếu khác không bị đụng.
2. **Form sửa gửi đủ trường.** `paymentForm` lấy dữ liệu ban đầu `{ charge: 0, type: 'thu', ...x }` (giữ mọi trường cũ), và lưu `{ ...v, patientId, categoryId: x.categoryId || cat?.id, person, group }` (patient-detail.js:466-473). Test AC-5a xác nhận id đúng, `categoryId` cũ được giữ, và các trường của `x` có trong data.
3. **Commit 6cc7288 chỉ đổi 4 file giao diện.** Không động `firestore.rules`, `firebase.json`, `server.js`, `firebase-adapter.js`. Không thêm lệnh xóa (`App.remove`, `splice`, `delete`), không có migrate, không đổi tên collection hay trường. Các dòng thêm vào được grep và không có gì liên quan (lần khớp duy nhất là `e.key !== 'Delete'` của phím).
4. **Điểm duy nhất ghi thêm dữ liệu:** trường mới `charge` trên phiếu thu khi người dùng chủ động lưu; phiếu cũ không bị sửa cho tới khi mở và lưu lại. Khi sửa một phiếu từ `thu` sang `chi`, `charge` bị đặt về 0 (đúng thiết kế AC-4).
5. **Deploy:** `firebase deploy --only hosting` chỉ tải thư mục `public/` (firebase.json); dữ liệu Firestore không bị thay.
6. **Lưu ý (không phải lỗi):** công thức nợ thay đổi theo thiết kế. Số "Đã điều trị" giờ gọi là "Tổng chi phí" = điều trị + chi phí phát sinh. Với dữ liệu cũ (không có `charge`) con số hiển thị không đổi (AC-3). Các khoản nợ chỉ đổi khi người dùng nhập `charge` mới. Chưa thử trình duyệt thật; hành vi con trỏ được kiểm bằng input giả lập (selectionStart/setSelectionRange), nên nên thử nhanh bằng tay trên trình duyệt trước khi deploy.

## Danh sách lỗi

Không có lỗi.

Ghi chú nhỏ (UX, không ảnh hưởng dữ liệu): với phiếu mới, `amount` mặc định bằng nợ hiện tại và không tự cập nhật khi người dùng nhập `charge`; người dùng phải tự nhập số khách trả (phần "Còn nợ sau lần này" vẫn tính đúng theo giá trị đang nhập).

## File liên quan

- tests/payment.test.js (test mới)
- public/js/core.js (bindMoney 179-196, readForm, patientFinance 95-104, save/update 26-51)
- public/js/pages/patient-detail.js (paymentForm 428-475, printReceipt)
- public/js/firebase-adapter.js (PUT merge 283), server.js (PUT merge)
- firebase.json
