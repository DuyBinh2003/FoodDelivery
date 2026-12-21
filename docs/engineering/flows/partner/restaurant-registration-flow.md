# Từ đơn mở quán đến bản ghi nhà hàng

[Quy tắc tài khoản và đối tác](../../../business/account/partners.md) · [User Service](../../services/user-service.md) · [Cổng quản trị](../admin/admin-portal.md) · [Quản lý quán](merchant-partner-portal.md)

Từ [trang đăng ký](../../../../frontend/src/app/register/restaurant/page.tsx), [biểu mẫu](../../../../frontend/src/features/restaurant/components/register-restaurant/register-restaurant.tsx) kiểm tra tên quán, địa chỉ và số điện thoại. [Client](../../../../frontend/src/features/restaurant/api/index.ts) gửi `type = RESTAURANT` và `payload` của tài khoản đăng nhập. Sau khi nộp, form yêu cầu đọc lại hồ sơ người dùng.

```mermaid
sequenceDiagram
  autonumber
  participant Web as Trình duyệt
  participant U as User Service
  participant A as Admin Service
  participant R as Restaurant Service
  Web->>U: POST /users/registrations
  U-->>Web: Hồ sơ PENDING hoặc lỗi trùng 409
  opt Quản trị viên duyệt hồ sơ đang chờ
    A->>U: POST /internal/registrations/:id/review
    U->>U: Lưu APPROVED
    U->>R: POST /internal/restaurants/from-registration
    alt Tạo được quán
      R-->>U: Bản ghi quán gắn với chủ
    else Không nhận được phản hồi thành công
      U->>U: Ghi lỗi, giữ kết quả xét duyệt
    end
    U-->>Web: registration_result
    U-->>A: Kết quả xét duyệt
    Web->>U: GET /users/profile
    U->>R: GET /internal/restaurants/by-owner/:ownerId
  end
```

## Đọc hai kết quả độc lập

- [Quyết định xét duyệt](../../../../backend/apps/user-service/src/modules/users/users.internal.controller.ts) ghi trạng thái và lời nhắn trên hồ sơ. Nhánh từ chối bỏ qua bước tạo quán. Khi duyệt, User Service gửi `owner_id` lấy từ `userId` của hồ sơ, tên quán và địa chỉ. Số điện thoại cùng mô tả trên form không đi theo lời gọi tạo quán này.
- [Restaurant Service](../../../../backend/apps/restaurant-service/src/modules/restaurants/restaurants.internal.controller.ts) tạo bản ghi với `verification_status = APPROVED` và `is_active = true`. Truy vấn theo chủ lọc quán chưa xóa, không lọc theo tình trạng đang mở cửa.
- [User Socket Provider](../../../../frontend/src/components/providers/user-socket-provider.tsx) nhận kết quả rồi đọc lại [profile](../../../../backend/apps/user-service/src/modules/users/users.controller.ts). `restaurantRegistrationStatus` ưu tiên hồ sơ đăng ký gần nhất. `hasRestaurant` phản ánh lần tra cứu quán có trả về bản ghi với id hay không.

Khi `restaurantRegistrationStatus = APPROVED` nhưng `hasRestaurant = false`, đối chiếu id hồ sơ, id chủ và phản hồi tra quán trước khi kết luận thiếu dữ liệu. Lỗi đọc cũng có thể tạo ra tổ hợp này. Lệnh tạo quán và thao tác lưu quyết định chạy riêng. Chưa thấy bước tự thử lại hay kiểm tra quán theo chủ trong chính hàm `createFromRegistration`. Không dùng việc gửi lại quyết định làm cách kiểm tra.

[Test phiên đăng nhập](../../../../backend/apps/user-service/src/modules/auth/tests/auth-refresh-token-rotation.spec.ts) và [test giờ bán](../../../../backend/apps/restaurant-service/src/modules/restaurants/tests/operating-hours.spec.ts) kiểm tra hai phần liên quan. Chúng chưa kiểm tra trường hợp duyệt thành công nhưng tạo quán thất bại.
