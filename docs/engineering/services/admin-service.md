# Admin Service

[Tra cứu và xét duyệt](../../business/administration/README.md) · [Khiếu nại](../../business/customer-support/README.md) · [Tích hợp màn hình](../flows/admin/admin-portal.md) · [Danh mục dịch vụ](README.md)

Admin Service (cổng `4002`) tổng hợp báo cáo và tra cứu từ User, Restaurant, Order và Payment. Dịch vụ lưu cấu hình cùng phiếu khiếu nại. [User Service](user-service.md) lưu kết quả xét duyệt đối tác. [Gateway](../../../gateway/conf.d/routes.conf) chuyển `/api/admin` và `/api/disputes` tới đây.

## API và quyền

Các đường dẫn dưới đây tính từ gốc service. [AdminController](../../../backend/apps/admin-service/src/modules/admin/admin.controller.ts) dùng `JwtAuthGuard` và `RolesGuard` với vai trò `ADMIN`. [DisputeController](../../../backend/apps/admin-service/src/modules/admin/dispute.controller.ts) kiểm tra JWT trên từng API. Thiếu phiên hợp lệ có thể trả 401, sai quyền trả 403. Các mã trong bảng mô tả từng thao tác với phiên hợp lệ.

| Method | URL | Guard | Đầu vào | Đầu ra và mã HTTP |
| --- | --- | --- | --- | --- |
| GET | `/admin/metrics/dashboard` | JWT + ADMIN | Không | 200 số liệu tổng hợp |
| GET | `/admin/analytics/dashboard` | JWT + ADMIN | range gồm 7d, 30d hoặc all | 200 tổng hợp, chuỗi thời gian, phân bố trạng thái, nguồn thu |
| GET | `/admin/wallet/summary` | JWT + ADMIN | page, limit | 200 số dư và giao dịch nền tảng |
| GET | `/admin/orders`, `/admin/drivers`, `/admin/restaurants` | JWT + ADMIN | page, limit, status, search | 200 danh sách phân trang |
| GET | `/admin/users` | JWT + ADMIN | page, limit, role, search | 200 danh sách tài khoản |
| GET | `/admin/approvals/pending` | JWT + ADMIN | Không | 200 hai nhóm hồ sơ quán và tài xế |
| POST | `/admin/approvals/:id/review` | JWT + ADMIN | id hồ sơ, [status, review_message](../../../backend/apps/admin-service/src/modules/admin/dto/review-approval.dto.ts) | 201 kết quả, 400 khi User Service trả lỗi HTTP |
| POST | `/admin/approvals/restaurant/:id/approve`, `/admin/approvals/restaurant/:id/reject` | JWT + ADMIN | id hồ sơ đăng ký, review_message tùy chọn | 201 kết quả, 400 khi User Service trả lỗi HTTP |
| POST | `/admin/approvals/driver/:id/approve`, `/admin/approvals/driver/:id/reject` | JWT + ADMIN | id hồ sơ đăng ký, review_message tùy chọn | 201 kết quả, 400 khi User Service trả lỗi HTTP |
| GET | `/admin/configs` | JWT + ADMIN | Không | 200 danh sách cấu hình |
| PUT | `/admin/configs` | JWT + ADMIN | key, value | 200 cấu hình đã lưu |
| PUT | `/admin/configs/bulk` | JWT + ADMIN | [configs gồm các cặp key, value](../../../backend/apps/admin-service/src/modules/admin/dto/update-system-config.dto.ts) | 200 các bản ghi đã lưu |
| POST | `/disputes` | JWT | [Đơn, khách, lý do, mô tả và ảnh tùy chọn](../../../backend/apps/admin-service/src/modules/admin/dto/create-dispute.dto.ts) | 201 phiếu, 400 dữ liệu hoặc thời hạn, 404 không đọc được đơn |
| GET | `/disputes/my-disputes` | JWT | page, limit | 200 phiếu của tài khoản |
| GET | `/disputes/:id` | JWT | UUID phiếu | 200 chi tiết cho chủ phiếu hoặc admin, 403 sai quyền, 404 thiếu phiếu |
| GET | `/admin/disputes` | JWT + ADMIN | page, limit, status, orderId, customerId | 200 danh sách phiếu |
| GET | `/admin/disputes/:id/details` | JWT + ADMIN | id phiếu | 200 phiếu, đơn, bằng chứng giao hàng, 404 thiếu phiếu |
| PATCH | `/admin/disputes/:id/resolve` | JWT + ADMIN | [Hình thức xử lý, tiền, bên chịu phí, ghi chú](../../../backend/apps/admin-service/src/modules/admin/dto/resolve-dispute.dto.ts) | 200 kết quả, 400 lỗi hoàn tiền, 404 thiếu phiếu, 409 đã xử lý |
| PATCH | `/admin/disputes/:id/reject` | JWT + ADMIN | notes, assigned_cs_id tùy chọn | 200 phiếu bị từ chối, 404 thiếu phiếu, 409 đã xử lý |

## Nguồn số liệu báo cáo

[AdminService](../../../backend/apps/admin-service/src/modules/admin/admin.service.ts) gọi các nguồn song song. Khi kiểm chứng báo cáo, phân biệt từng chỉ tiêu và phạm vi thời gian.

| Chỉ tiêu | Nguồn thực tế |
| --- | --- |
| Số người dùng, tài xế, quán, đơn và tổng giá trị đơn | `getDashboardMetrics` lấy số tổng từ User, Restaurant và Order. Tham số `range` chỉ chuyển vào truy vấn chuỗi thời gian của Order. |
| Số đơn và doanh thu sàn theo ngày | Order cung cấp `/internal/orders/analytics-timeseries`. Admin ước tính `platform_revenue` bằng `Math.round(gmv * 0.15 + completed_orders * 2500)`. |
| Tổng thu, số dư và tỷ trọng hoa hồng | Payment cung cấp `/internal/ledger/platform-summary`. Đối chiếu [sổ cái](payment-service.md) khi cần số tiền đã ghi nhận. |

Khi một nguồn lỗi, chỉ tiêu có thể về 0, danh sách có thể rỗng. `isRealtimeDegraded` chỉ bật ở một số nhánh bắt lỗi của `getDashboardAnalytics`. Phản hồi 200 và cờ false chưa đủ xác nhận mọi nguồn đều phản hồi thành công. Xem [test báo cáo và ví](../../../backend/apps/admin-service/src/modules/admin/tests/admin-analytics-and-wallet.spec.ts).

## Cấu hình và hiệu lực

| Bảng | Khóa, kiểu và ràng buộc | Chức năng |
| --- | --- | --- |
| [public.m_system_config](../../../backend/apps/admin-service/src/modules/admin/entities/system-config.entity.ts) | id UUID, config_key varchar duy nhất, config_value varchar | Lưu tham số dạng chuỗi |
| [schema_admin.t_order_dispute](../../../backend/apps/admin-service/src/modules/admin/entities/order-dispute.entity.ts) | id, order_id, customer_id dạng UUID, evidence_images JSONB, refund_amount numeric(15,2) | Lưu phiếu, bằng chứng và kết quả xử lý |

`getConfigs` đối chiếu danh sách mặc định trong [AdminService](../../../backend/apps/admin-service/src/modules/admin/admin.service.ts) và thử thêm các khóa thiếu khi đọc. `updateBulkConfigs` lưu tuần tự. Nếu một lần lưu bị lỗi, các khóa trước có thể đã thay đổi. Đọc lại từng khóa khi kiểm tra kết quả.

[Báo giá của Order](order-service.md) gọi [GET /internal/checkout/delivery-fee](../../../backend/apps/admin-service/src/modules/admin/checkout.internal.controller.ts). [Truy vấn](../../../backend/apps/admin-service/src/modules/admin/usecases/get-checkout-delivery-fee.usecase.ts) chỉ đọc `BASE_DELIVERY_FEE_VND` và trả `delivery_fee` là số nguyên không âm. Thiếu khóa, dữ liệu sai hoặc lỗi đọc trả 503. Với cơ sở dữ liệu mới, dùng tài khoản admin mở `GET /admin/configs` và kiểm tra giá trị đã lưu trước khi thử. Xem [test đọc phí](../../../backend/apps/admin-service/src/modules/admin/tests/get-checkout-delivery-fee.spec.ts).

Ở luồng tạo đơn, [Checkout](../../../frontend/src/app/checkout/page.tsx) và [tạo đơn](../../../backend/apps/order-service/src/modules/orders/usecases/create-order.usecase.ts) vẫn gán trực tiếp `15000` tại hai nơi. Đối chiếu [quy tắc phí giao](../../business/ordering/checkout.md) riêng với hành vi này. [Test cấu hình](../../../backend/apps/admin-service/src/modules/admin/tests/admin-system-configs.spec.ts) chỉ chứng minh phần lưu và đọc phía Admin. Các khóa như `MIN_ORDER_AMOUNT_VND` và `AUTO_APPROVE_PARTNERS` cũng cần kiểm tra tại nơi sử dụng trước khi kết luận về hiệu lực.

## Khiếu nại và bồi hoàn

1. `createDispute` đọc đơn từ Order. Với đơn `COMPLETED`, code tính mốc 24 giờ theo `updated_at` hoặc `created_at` nếu thiếu thời điểm cập nhật. Khi truy vấn đơn lỗi, API cũng có thể trả 404.
2. `getDisputeDetails` lấy đơn và ảnh song song. Lỗi đọc có thể cho `order = null` hoặc `driverProofs = []`. Lời gọi bằng chứng dùng `/dispatch/proofs/:id`, trong khi [Delivery Controller](../../../backend/apps/delivery-service/src/modules/dispatch/dispatch.controller.ts) khai báo `/delivery/orders/:orderId/proof`. Cần kiểm tra phản hồi gốc trước khi kết luận thiếu ảnh.
3. `resolveDispute` nhận phiếu `OPEN` hoặc `INVESTIGATING`. Khi từ chối, service lưu `REJECTED`. Với hoàn tiền, service gọi Payment trước, sau đó có thể yêu cầu Order hủy đơn còn hoạt động và lưu `RESOLVED`. Kết quả hủy phải kiểm tra riêng vì lời gọi hủy lỗi vẫn có thể dẫn tới phiếu đã xử lý.

[Test xử lý khiếu nại](../../../backend/apps/admin-service/src/modules/admin/tests/dispute-resolution.spec.ts) kiểm tra nhánh xử lý trong service với đầu gọi ngoài được giả lập.
