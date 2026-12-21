# Thông báo đăng ký và kết quả xét duyệt

[Kiến trúc](README.md) · [Chính sách đối tác](../../business/account/partners.md) · [User Service](../services/user-service.md) · [Admin Service](../services/admin-service.md)

User Service lưu hồ sơ. Thông báo hồ sơ mới đi qua hàng đợi. Khi quản trị viên ra quyết định, Admin Service gọi trực tiếp User Service qua HTTP. Hai đường truyền có thể gặp lỗi riêng.

```mermaid
sequenceDiagram
  autonumber
  participant W as Người nộp
  participant U as User Service
  participant Q as SNS và SQS
  participant A as Admin Service
  participant M as Quản trị viên
  W->>U: POST /users/registrations
  U->>U: Lưu hồ sơ PENDING
  opt Phát và nhận tin thành công
    U->>Q: REGISTRATION_CREATED
    Q->>A: Hồ sơ mới
    A-->>M: new_registration
  end
  M->>A: Yêu cầu danh sách chờ
  A->>U: GET /internal/users/pending-approvals
  U-->>A: Hồ sơ đang chờ
  A-->>M: Danh sách xét duyệt
  M->>A: POST /admin/approvals/:id/review
  A->>U: POST /internal/registrations/:id/review
  U->>U: Lưu kết quả và xử lý theo loại hồ sơ
  U-->>W: registration_result qua User Gateway
  U-->>A: Phản hồi HTTP
```

## Tìm nguyên nhân theo dấu hiệu

| Dấu hiệu | Kiểm tra |
| --- | --- |
| Nộp thành công nhưng admin chưa nhận tin | [SubmitRegistration](../../../backend/apps/user-service/src/modules/users/usecases/submit-registration.usecase.ts) lưu trước khi phát SNS. Lỗi phát tin được ghi log và hồ sơ vẫn còn. Đối chiếu danh sách chờ rồi xem [consumer](../../../backend/apps/admin-service/src/modules/admin/consumers/registration.sqs.consumer.ts) và phòng `admin_notifications` của [Admin Gateway](../../../backend/apps/admin-service/src/modules/admin/gateways/admin.gateway.ts). |
| Duyệt xong nhưng người nộp chưa thấy kết quả | Đối chiếu [lời gọi HTTP của Admin](../../../backend/apps/admin-service/src/modules/admin/admin.service.ts), [kết quả lưu ở User](../../../backend/apps/user-service/src/modules/users/users.internal.controller.ts) và phòng `user_<userId>` của [User Gateway](../../../backend/apps/user-service/src/modules/users/gateways/user.gateway.ts). |
| Hồ sơ được duyệt nhưng đối tác chưa hoạt động | Xem [bước tạo quán](../flows/partner/restaurant-registration-flow.md) hoặc [trạng thái tài xế](../flows/driver/driver-registration-flow.md) riêng. Lệnh tạo quán xảy ra sau khi lưu quyết định và có thể lỗi độc lập. |

## Dữ liệu đối chiếu

[Entity hồ sơ](../../../backend/apps/user-service/src/modules/users/entities/registration-request.entity.ts) ánh xạ tới `schema_user.t_registration_request`.

| Trường | Kiểu | Ràng buộc và ý nghĩa |
| --- | --- | --- |
| `id`, `user_id` | UUID | Khóa chính của hồ sơ và liên kết người nộp |
| `type`, `status` | varchar(20) | Loại hồ sơ và trạng thái, mặc định trạng thái là `PENDING` |
| `payload` | jsonb | Dữ liệu nộp theo loại |
| `reviewed_by`, `review_message` | UUID, text | Có thể trống |
| `created_at`, `updated_at`, `is_deleted` | timestamptz, timestamptz, boolean | Thời điểm tạo, sửa và cờ xóa mặc định false |
