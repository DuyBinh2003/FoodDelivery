# User Service

[Tài khoản và đối tác](../../business/account/partners.md) · [Địa chỉ](../../business/account/README.md) · [Điểm thưởng](../../business/promotions/loyalty.md) · [Danh mục dịch vụ](README.md)

User Service (cổng `4001`) quản lý tài khoản, phiên, hồ sơ khách và tài xế, địa chỉ, hồ sơ đăng ký đối tác và điểm thưởng. [Restaurant Service](restaurant-service.md) giữ dữ liệu quán. [Admin Service](admin-service.md) chuyển quyết định xét duyệt tới User Service. Các URL dưới đây tính từ gốc service. Qua [gateway](../../../gateway/conf.d/routes.conf), thêm `/api` cho các đường dẫn client.

## Tạo tài khoản và duy trì phiên

[RegisterUseCase](../../../backend/apps/user-service/src/modules/auth/usecases/register.usecase.ts) kiểm tra email và tạo `USER` cùng hồ sơ khách. [Form đăng nhập](../../../frontend/src/features/auth/components/login-form.tsx) dẫn “Đăng ký ngay” tới [lựa chọn đối tác](../../../frontend/src/app/register/page.tsx). Hai nhánh ở đó đều nộp hồ sơ với tài khoản có sẵn. Khi kiểm tra tự đăng ký, đối chiếu riêng API tạo tài khoản và luồng web.

| Method | URL | Guard | Đầu vào | Đầu ra và mã HTTP |
| --- | --- | --- | --- | --- |
| POST | `/auth/register` | Công khai | [email, password 6–72 ký tự, fullName, phone tùy chọn](../../../backend/apps/user-service/src/modules/auth/dto/auth.dto.ts) | 201 thông tin tài khoản, 400 sai dữ liệu, 409 trùng email |
| POST | `/auth/login` | Công khai | email, password | 200 cặp token, 401 sai thông tin |
| POST | `/auth/refresh` | Công khai | refresh_token | 200 cặp token mới, 401 token không hợp lệ hoặc tái sử dụng |
| POST | `/auth/logout` | JWT | refresh_token tùy chọn | 200 thông báo đăng xuất, 401 phiên không hợp lệ |

[Đăng nhập](../../../backend/apps/user-service/src/modules/auth/usecases/login.usecase.ts) cấp access token 15 phút và refresh token 7 ngày, lưu bản băm refresh token trong Redis. [Client](../../../frontend/src/lib/api-client.ts) xử lý làm mới khi nhận 401. [Xoay vòng](../../../backend/apps/user-service/src/modules/auth/usecases/refresh-token.usecase.ts) xóa token cũ trước khi lưu token mới. Nếu token vượt qua bước xác minh nhưng bị phát hiện tái sử dụng, service thu hồi các refresh token của tài khoản. [Đăng xuất](../../../backend/apps/user-service/src/modules/auth/usecases/logout.usecase.ts) đưa access token vào danh sách chặn trong thời hạn còn lại và xử lý thu hồi refresh token nếu được gửi.

## Hồ sơ và quyền

[UserRole](../../../backend/libs/common/src/enums/user-role.enum.ts) khai báo `USER`, `CUSTOMER`, `DRIVER`, `RESTAURANT_OWNER` và `ADMIN`. Khi đọc [UsersController](../../../backend/apps/user-service/src/modules/users/users.controller.ts), kiểm tra đúng nhánh `USER`. Quyền đối tác trong luồng này được suy ra từ hồ sơ tài xế và quán tìm thấy theo chủ sở hữu. Duyệt hồ sơ giữ nguyên vai trò tài khoản.

| Method | URL | Guard | Đầu vào | Đầu ra và mã HTTP |
| --- | --- | --- | --- | --- |
| GET | `/users/profile` | JWT | Danh tính trong token | 200 hồ sơ theo vai trò, 401 thiếu phiên |
| POST | `/users/avatar` | JWT | multipart `file` | 201 avatar_url, 400 thiếu file |
| PUT | `/users/profile/customer` | JWT + USER | full_name, phone | 200 hồ sơ khách |
| PUT | `/users/profile/driver` | JWT + USER | [trạng thái, tọa độ](../../../backend/apps/user-service/src/modules/users/dto/profile.dto.ts) | 200 hồ sơ tài xế, 404 chưa có hồ sơ |
| PATCH | `/users/profile/driver/status` | JWT + USER | status | 200 hồ sơ tài xế, 404 chưa có hồ sơ |
| POST | `/users/registrations` | JWT + USER | [type và payload](../../../backend/apps/user-service/src/modules/users/dto/create-registration.dto.ts) | 201 hồ sơ, 400 dữ liệu lỗi, 409 trùng |
| GET, POST | `/users/addresses` | JWT + USER | POST dùng [địa chỉ và tọa độ](../../../backend/apps/user-service/src/modules/users/dto/address.dto.ts) | 200 danh sách, 201 bản ghi mới |
| PUT, DELETE | `/users/addresses/:id` | JWT + USER | id và dữ liệu cập nhật khi PUT | 200 địa chỉ hoặc kết quả xóa, 404 không tìm thấy |
| PATCH | `/users/addresses/:id/default` | JWT + USER | id | 200 kết quả đặt mặc định, 404 không tìm thấy |
| GET | `/loyalty/my-points` | JWT | Danh tính trong token | 200 số dư, hạng và lịch sử điểm |

### Nộp và duyệt hồ sơ

1. [SubmitRegistrationUseCase](../../../backend/apps/user-service/src/modules/users/usecases/submit-registration.usecase.ts) kiểm tra [hồ sơ cùng loại](../../../backend/apps/user-service/src/modules/users/repositories/registration.write.repository.ts) còn `PENDING` hoặc `APPROVED`. Một hồ sơ `REJECTED` riêng lẻ không chặn nộp lại. Nhánh tài xế còn kiểm tra hồ sơ tài xế đã duyệt.
2. Sau khi lưu, service phát `REGISTRATION_CREATED` qua SNS. Lỗi phát được ghi log, bản ghi vẫn tồn tại. [Cổng quản trị](../flows/admin/admin-portal.md) có thể truy vấn lại danh sách chờ duyệt.
3. [UsersInternalController](../../../backend/apps/user-service/src/modules/users/users.internal.controller.ts) lưu quyết định trước bước cập nhật [tài xế](../flows/driver/driver-registration-flow.md) hoặc tạo [quán](../flows/partner/restaurant-registration-flow.md). [UserGateway](../../../backend/apps/user-service/src/modules/users/gateways/user.gateway.ts) gửi `registration_result` tới phòng `user_<userId>`. Khi đối chiếu trạng thái, đọc thêm `hasDriver`, `hasRestaurant` và hồ sơ thực tế trong `GET /users/profile`.

## Hợp đồng nội bộ

Các controller [người dùng](../../../backend/apps/user-service/src/modules/users/users.internal.controller.ts) và [điểm](../../../backend/apps/user-service/src/modules/loyalty/loyalty.internal.controller.ts) dưới đây phục vụ giao tiếp giữa service, không khai báo guard JWT tại controller.

| Method | URL | Đầu vào | Đầu ra và mã HTTP |
| --- | --- | --- | --- |
| GET | `/internal/users/metrics` | Không | 200 tổng người dùng và tài xế |
| GET | `/internal/users/admin-list`, `/internal/drivers/admin-list` | Trang, tìm kiếm, vai trò hoặc trạng thái | 200 danh sách phân trang |
| GET | `/internal/users/pending-approvals` | Không | 200 hai nhóm restaurants và drivers |
| POST | `/internal/registrations/:id/review` | id hồ sơ đăng ký, status, review_message tùy chọn | 201 hồ sơ sau xét duyệt, 404 thiếu hồ sơ |
| POST | `/internal/drivers/:id/approve`, `/internal/drivers/:id/reject` | id hồ sơ tài xế | 201 hồ sơ hoặc rỗng |
| GET | `/internal/drivers/:userId/status` | UUID tài khoản | 200 trạng thái tài xế và is_active |
| GET | `/internal/users/:id/addresses` | UUID tài khoản | 200 danh sách địa chỉ |
| GET | `/internal/users/:id/default-address` | UUID tài khoản | 200 địa chỉ mặc định hoặc địa chỉ đầu tiên, 404 nếu trống |
| POST | `/internal/loyalty/burn`, `/internal/loyalty/earn`, `/internal/loyalty/refund` | [Dữ liệu theo loại giao dịch](../../../backend/apps/user-service/src/modules/loyalty/dtos/) | 201 kết quả trừ, cộng hoặc hoàn điểm |
| GET | `/internal/loyalty/checkout/:userId` | UUID khách | 200 số dư và hạng cho [báo giá](order-service.md). [Truy vấn](../../../backend/apps/user-service/src/modules/loyalty/usecases/get-checkout-loyalty.usecase.ts) trả 0 và BRONZE nếu chưa có ví, không tạo ví. [Test](../../../backend/apps/user-service/src/modules/loyalty/tests/get-checkout-loyalty.spec.ts) |
| GET | `/internal/loyalty/wallet/:userId` | userId | 200 ví, tiến độ hạng và giao dịch |

### Giữ và chốt điểm của phiên checkout

[Order](order-service.md) gửi [POST /internal/checkout/points](../../../backend/apps/user-service/src/modules/loyalty/checkout-points.internal.controller.ts) với header `x-checkout-token`, `order_id`, `customer_id`, `points` và `action`. [Use case](../../../backend/apps/user-service/src/modules/loyalty/usecases/checkout-points.usecase.ts) trả HTTP 200 với trạng thái đã lưu. Sai xác thực trả 401. Dùng lại mã đơn với khách hoặc số điểm khác trả 409.

- `HOLD` giảm số dư khả dụng một lần. Thiếu điểm ghi `INSUFFICIENT` để gửi lặp không làm thay đổi kết quả.
- `COMMIT` ghi lịch sử đổi điểm với khóa `burn_order_<order_id>`. Số dư đã trừ khi giữ.
- `RELEASE` trả lại điểm đang giữ đúng một lần. Nếu lệnh đến trước `HOLD`, trạng thái `RELEASED` chặn lệnh giữ đến trễ. Hoàn điểm sau khi chốt là nghiệp vụ riêng.

[Kho ghi](../../../backend/apps/user-service/src/modules/loyalty/repositories/checkout-points.write.repository.ts) khóa theo đơn, lưu `schema_user.t_checkout_points` theo [migration User](../../../backend/migrations/user-service/1788925716803_user-service-tables.js). Kiểm tra [HTTP và nghiệp vụ](../../../backend/apps/user-service/src/modules/loyalty/tests/checkout-points.spec.ts) cùng [tranh chấp trên PostgreSQL](../../../backend/apps/user-service/src/modules/loyalty/tests/checkout-points.e2e-spec.ts).

[Các luồng ghi điểm](../../../backend/apps/user-service/src/modules/loyalty/repositories/loyalty.repository.ts) khóa cùng dòng ví trước khi cộng, trừ hoặc hoàn điểm. Ghi số dư và giao dịch trong cùng lần commit để thao tác xen kẽ không ghi đè khoản đang giữ.

## Nơi lưu dữ liệu và phạm vi kiểm thử

| Bảng trong schema_user | Kiểu và ràng buộc chính | Bằng chứng |
| --- | --- | --- |
| `m_user`, `m_customer_profile` | Khóa chính UUID, email duy nhất, liên kết qua user_id | [Entity](../../../backend/apps/user-service/src/modules/users/entities/) · [Test avatar](../../../backend/apps/user-service/src/modules/users/tests/user-avatar-upload.spec.ts) |
| `t_registration_request` | id UUID, user_id UUID, type và status dạng chuỗi, payload JSONB | [Hồ sơ](../../../backend/apps/user-service/src/modules/users/entities/registration-request.entity.ts) |
| `m_driver_profile` | id UUID, user_id UUID duy nhất | [Entity](../../../backend/apps/user-service/src/modules/users/entities/driver-profile.entity.ts) · [Test điều kiện nhận chuyến](../../../backend/apps/order-service/src/modules/orders/tests/driver-active-dispatch.spec.ts) |
| `m_user_address` | id và user_id UUID | [Test sổ địa chỉ](../../../backend/apps/user-service/src/modules/users/tests/user-address.spec.ts) |
| `m_loyalty_wallet`, `t_loyalty_transaction` | Khóa chính UUID, user_id duy nhất trên ví | [Entity](../../../backend/apps/user-service/src/modules/loyalty/entities/) · [Test điểm](../../../backend/apps/user-service/src/modules/loyalty/tests/loyalty-engine.spec.ts) |

[Test phiên](../../../backend/apps/user-service/src/modules/auth/tests/auth-refresh-token-rotation.spec.ts) kiểm tra đăng nhập, làm mới và đăng xuất. Các test trên chưa chứng minh luồng tạo tài khoản, nộp hồ sơ và kích hoạt đối tác xuyên service.
