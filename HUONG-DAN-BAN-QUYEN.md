# Phân phối bản quyền — bản nhiều phòng khám (multi-tenant)

Một bản triển khai Firebase duy nhất phục vụ **nhiều phòng khám**. Mỗi phòng khám có dữ liệu tách biệt hoàn toàn, được khoá bằng `firestore.rules`, không chỉ ẩn trên giao diện.

| Địa chỉ | Dành cho |
|---|---|
| `https://<du-an>.web.app/` | Phòng khám: đăng nhập, hoặc **Kích hoạt bản quyền** lần đầu |
| `https://<du-an>.web.app/admin.html` | **Nhà cung cấp** (bạn): cấp mã, gia hạn, khoá/mở, cấp lại mã |

## Cấu trúc dữ liệu

```
admins/{uid}                 nhà cung cấp (tạo tay trong Console)
licenses/{key}               mã bản quyền NK-XXXX-XXXX-XXXX-XXXX
tenants/{tid}                phòng khám: gói, hạn dùng (expiresAt), maxUsers, userCount, status
members/{uid}                tài khoản thuộc phòng khám nào + quyền admin/staff
tenants/{tid}/patients/...   toàn bộ dữ liệu nghiệp vụ của phòng khám (giống bản cũ)
```

## Quy trình bán bản quyền

1. Vào `/admin.html` → **Cấp bản quyền mới** → nhập tên phòng khám, chọn gói + thời hạn → nhận mã.
2. Bấm **Sao chép tin nhắn** và gửi cho khách qua Zalo/email.
3. Khách mở `/` → **Kích hoạt bản quyền** → nhập mã, họ tên, email, mật khẩu → trở thành quản trị viên phòng khám, danh mục mẫu (thủ thuật, thuốc…) được tạo tự động.
4. Khách tự thêm tài khoản nhân viên trong **Cài đặt › Tài khoản người dùng**, tối đa `maxUsers` của gói (tính cả chủ).

| Tình huống | Kết quả |
|---|---|
| Còn ≤ 15 ngày | Thanh vàng nhắc gia hạn |
| Hết hạn | Chỉ xem dữ liệu, mọi thao tác thêm/sửa/xoá bị chặn (cả ở máy chủ) |
| Tạm khoá | Không đăng nhập được |
| Gia hạn | Bấm **Gia hạn** trong `/admin.html`, có hiệu lực ngay, khách không phải làm gì |
| Khách mất tài khoản chủ / đổi chủ | **Chi tiết › Cấp lại mã**: dữ liệu và nhân viên giữ nguyên |

Sửa tên gói / số tài khoản: khối `PLANS` trong `public/admin/admin.js`.
Đổi tên phần mềm ở màn hình đăng nhập: `window.APP_BRAND` trong `public/firebase-config.js`.

## Thiết lập lần đầu (dự án nha-khoa-tien-manh)

1. Mở `/admin.html` → **Tạo tài khoản quản trị** với **nktienmanh@gmail.com** + mật khẩu → mở Gmail, bấm link xác minh → quay lại bấm **Tôi đã xác minh**. Gmail này luôn có quyền phát hành bản quyền khi email đã xác minh (ghi cứng trong `firestore.rules` và `public/admin/fb.js`). Không cần vào Firebase Console.
2. Nếu dự án có dữ liệu bản cũ, bấm **Chuyển dữ liệu ngay** để biến nó thành phòng khám đầu tiên.

**Các Gmail khác:** chỉ dùng được phần mềm khi được cấp mã bản quyền. Muốn cho thêm Gmail khác quyền *phát hành* mã: đăng nhập Gmail đó ở `/admin.html` để lấy UID, rồi trong Firestore Console tạo document `admins/<UID>`.

## Chạy hoàn toàn miễn phí (gói Spark)

Phần mềm chỉ dùng Hosting + Authentication + Firestore. **Không dùng** Cloud Functions hay Storage (hai dịch vụ bắt buộc gói trả phí); ảnh được nén và lưu ngay trong Firestore.
Ở gói Spark, khi chạm hạn mức Google **tạm ngừng** chứ không tính tiền, sang ngày hôm sau hạn mức được làm mới. Hạn mức dùng chung cho **tất cả** phòng khám:

| Hạn mức miễn phí | Ý nghĩa thực tế |
|---|---|
| 50.000 lượt đọc / ngày | Mỗi lần mở app trên máy mới, app đọc toàn bộ dữ liệu phòng khám. App đã bật bộ nhớ đệm offline, nên mở lại trên cùng máy tốn ít lượt hơn |
| 20.000 lượt ghi / ngày | Thoải mái cho vài chục phòng khám |
| 1 GiB dữ liệu | Ảnh chiếm nhiều nhất (≈ 100–300 KB/ảnh sau nén) → khoảng vài nghìn ảnh cho toàn hệ thống |
| Hosting 10 GB, 360 MB/ngày | Đủ dùng |

Theo dõi mức dùng: Firebase Console › **Usage and billing**. **Không** nâng lên gói Blaze nếu muốn chắc chắn không phát sinh chi phí.

## Lưu ý khi phân phối

- Giữ repo GitHub ở chế độ **Private**: khách dùng phần mềm qua địa chỉ web của bạn, không cần mã nguồn.
- Chế độ máy chủ nội bộ (`server.js`) **không** có kiểm tra bản quyền. Chỉ dùng cho nội bộ, đừng phát hành.
- Firebase Authentication không xoá được tài khoản từ trình duyệt. Tài khoản nhân viên bị xoá trong phần mềm sẽ mất quyền truy cập, nhưng email vẫn còn trong mục Authentication.

## Dùng thử 7 ngày & mã kích hoạt tự do

- **Dùng thử:** ở màn hình đăng nhập khách bấm **Đăng ký dùng thử miễn phí 7 ngày**, tự nhập tên phòng khám, họ tên, email, mật khẩu. Được gói **Cơ bản** (tối đa 5 tài khoản). Mỗi email chỉ dùng thử **1 lần** (lưu ở `trials/{email}`; muốn cho dùng thử lại thì xoá tài liệu đó).
- **Hết hạn:** phần mềm chỉ cho xem, dữ liệu giữ nguyên. Thanh thông báo có nút **Nhập mã kích hoạt** và **Nhận mã**.
- **Trang nhận mã:** https://nha-khoa-tien-manh.web.app/nhan-ma.html — sửa số Zalo / điện thoại / Facebook / chuyển khoản / bảng giá trong `public/firebase-config.js` (`APP_CONTACT`, `APP_PRICING`) rồi deploy lại.
- **Cấp mã:** trang quản trị → **+ Cấp bản quyền mới** → chọn gói, thời hạn, số lượng mã. Mã không gắn sẵn phòng khám:
  - Khách mới: bấm **Tôi có mã kích hoạt**, tự đặt tên phòng khám.
  - Khách đang dùng thử / hết hạn: đăng nhập → **Nhập mã kích hoạt**; thời hạn được cộng dồn từ ngày hết hạn hiện tại.
- **Đổi tên phòng khám:** chủ phòng khám vào **Cài đặt → Tên phòng khám**; tên mới hiện cả trên trang quản trị.
