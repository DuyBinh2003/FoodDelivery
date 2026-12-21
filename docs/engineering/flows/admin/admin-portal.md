# Cổng quản trị và luồng xét duyệt

[Vận hành](../../../business/administration/README.md) · [API, chỉ tiêu và cấu hình Admin](../../services/admin-service.md) · [Danh mục màn hình](../README.md)

[RoleRouteGuard](../../../../frontend/src/components/guards/role-route-guard.tsx) chuyển khách chưa đăng nhập ở `/admin` tới `/login`, người dùng sai vai trò về trang chủ và quản trị viên đang ở trang khách về `/admin/dashboard` trừ trang đăng nhập. [AdminController](../../../../backend/apps/admin-service/src/modules/admin/admin.controller.ts) kiểm tra JWT và vai trò độc lập với điều hướng web.

## Tìm nguồn dữ liệu theo màn hình

| Màn hình | Điểm kiểm tra |
| --- | --- |
| `/admin/dashboard`, `/admin/wallet` | [Admin API](../../../../frontend/src/features/admin/api/admin-api.ts) lấy báo cáo theo kỳ và giao dịch ví. Phân biệt doanh thu ước tính với số đã ghi sổ theo [nguồn số liệu](../../services/admin-service.md). |
| `/admin/users`, `/admin/restaurants`, `/admin/orders` | Danh sách người dùng và tài xế cùng thuộc trang người dùng. Đối chiếu tham số phân trang và bộ lọc với truy vấn tương ứng ở User, Restaurant và Order. |
| `/admin/approvals` | Trang xét duyệt gọi trực tiếp `/admin/approvals/pending` và `/admin/approvals/:id/review`. Dùng id hồ sơ đăng ký cho cả hai loại đối tác. |
| `/admin/settings` | Màn hình gửi `PUT /admin/configs/bulk`. Hàm cập nhật một khóa ở client dùng `/admin/configs/:key`, còn controller nhận `PUT /admin/configs` với key trong body. |
| `/admin/disputes` | Tra chi tiết, xử lý hoặc từ chối [khiếu nại](../../../business/customer-support/README.md). |
| `/admin/promotions` | [Giao diện chiến dịch](../../../../frontend/src/features/promotions/components/admin/admin-promotions-view.tsx) liên quan tới [voucher của Order Service](../../services/order-service.md). |
| `/admin/payouts` | Client quản trị gọi `/admin/payouts` cùng các nhánh approve và reject. AdminController chưa khai báo nhóm này. [WalletController](../../../../backend/apps/payment-service/src/modules/ledger/wallet.controller.ts) khai báo `/wallets/withdrawals` và các nhánh xử lý tương ứng. Xem [rút tiền](../../../business/payment/withdrawals.md). |

## Từ thông báo đến kết quả xét duyệt

```mermaid
sequenceDiagram
  autonumber
  participant U as User Service
  participant Q as SNS và SQS
  participant A as Admin Service
  participant W as Trang xét duyệt
  participant P as Người nộp
  U->>Q: REGISTRATION_CREATED sau khi lưu hồ sơ
  Q-->>A: Thông điệp đăng ký
  A-->>W: new_registration
  W->>A: GET /admin/approvals/pending
  A->>U: GET /internal/users/pending-approvals
  U-->>A: Hồ sơ quán và tài xế
  A-->>W: Danh sách chờ duyệt
  W->>A: POST /admin/approvals/:id/review
  A->>U: POST /internal/registrations/:id/review
  U-->>P: registration_result
  U-->>A: Hồ sơ đã xét duyệt
  A-->>W: Kết quả để tải lại danh sách
```

[Consumer](../../../../backend/apps/admin-service/src/modules/admin/consumers/registration.sqs.consumer.ts) đọc thông điệp từ hàng đợi và gửi sự kiện tới phòng `admin_notifications` của [AdminGateway](../../../../backend/apps/admin-service/src/modules/admin/gateways/admin.gateway.ts). [Admin Socket Provider](../../../../frontend/src/components/providers/admin-socket-provider.tsx) làm mới truy vấn `['admin', 'approvals']`. Nếu không có thông báo, kiểm tra danh sách chờ duyệt trực tiếp. Khi User Service lỗi, Admin có thể trả về hai nhóm rỗng.

[User Socket Provider](../../../../frontend/src/components/providers/user-socket-provider.tsx) đọc lại hồ sơ sau sự kiện kết quả. Đối chiếu riêng [tạo quán theo chủ sở hữu](../partner/restaurant-registration-flow.md) và [xác minh tài xế](../driver/driver-registration-flow.md). [Test báo cáo](../../../../backend/apps/admin-service/src/modules/admin/tests/admin-analytics-and-wallet.spec.ts) và [test cấu hình](../../../../backend/apps/admin-service/src/modules/admin/tests/admin-system-configs.spec.ts) chưa kiểm chứng việc nhận thông báo xuyên service hoặc kết nối màn hình chi trả.
