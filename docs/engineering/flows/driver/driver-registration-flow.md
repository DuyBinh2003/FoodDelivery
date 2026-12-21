# Từ đăng ký tài xế đến trạng thái nhận chuyến

[Tài khoản và đối tác](../../../business/account/partners.md) · [User Service](../../services/user-service.md) · [Xét duyệt](../admin/admin-portal.md) · [Cổng tài xế](driver-portal.md)

[Biểu mẫu tài xế](../../../../frontend/src/features/driver/components/register-driver/register-driver.tsx) kiểm tra họ tên, điện thoại và biển số. [Client](../../../../frontend/src/features/driver/api/index.ts) gửi `type = DRIVER` cùng `payload` tới `POST /users/registrations`. [Use case](../../../../backend/apps/user-service/src/modules/users/usecases/submit-registration.usecase.ts) trả 409 khi trùng hồ sơ đang chờ, đã duyệt hoặc đã có tài xế được xác minh.

```mermaid
flowchart TD
  A[Hồ sơ đăng ký PENDING] --> B{Xét duyệt}
  B -->|Từ chối| C[Lưu REJECTED và cập nhật tài xế nếu đã có]
  B -->|Duyệt| D[Lưu APPROVED trên hồ sơ đăng ký]
  D --> E{Đã có hồ sơ tài xế?}
  E -->|Chưa| F[Tạo tài xế OFFLINE]
  E -->|Có| G[Cập nhật xác minh và thông tin xe]
  F --> H[Kiểm tra trạng thái theo userId]
  G --> H
  H --> I{APPROVED và ONLINE?}
  I -->|Có| J[is_active = true]
  I -->|Không| K[is_active = false]
```

## Đọc đúng trạng thái

| Dữ liệu | Cách xác định | Khi chẩn đoán |
| --- | --- | --- |
| `driverRegistrationStatus` | [Hồ sơ người dùng](../../../../backend/apps/user-service/src/modules/users/users.controller.ts) ưu tiên kết quả đăng ký mới nhất | [Xét duyệt](../../../../backend/apps/user-service/src/modules/users/users.internal.controller.ts) lưu quyết định trước khi lưu hồ sơ tài xế. |
| `hasDriver` | Tìm thấy [hồ sơ tài xế](../../../../backend/apps/user-service/src/modules/users/entities/driver-profile.entity.ts) với `verification_status = APPROVED` | Khóa duy nhất là `user_id`. Khi cập nhật tài xế sẵn có, nhánh duyệt giữ trạng thái trực tuyến hiện tại. |
| `is_active` | `GET /internal/drivers/:userId/status` kiểm tra cả trạng thái xác minh và trạng thái trực tuyến | Truyền UUID tài khoản. Nếu chưa có hồ sơ, phản hồi chứa `is_driver = false` và `is_active = false`. |

Tài xế chuyển trạng thái qua `PATCH /users/profile/driver/status`. [UpdateDriverProfileUseCase](../../../../backend/apps/user-service/src/modules/users/usecases/update-driver-profile.usecase.ts) trả 404 nếu thiếu hồ sơ. Khi xác minh đã duyệt mà ứng dụng vẫn chưa hiện chuyến, kiểm tra thêm [luồng điều phối](order-routing-dispatch.md).

[Test điều kiện nhận chuyến](../../../../backend/apps/order-service/src/modules/orders/tests/driver-active-dispatch.spec.ts) kiểm tra phía Order Service. Test này chưa xác minh việc nộp, xét duyệt và tạo hồ sơ tại User Service.
