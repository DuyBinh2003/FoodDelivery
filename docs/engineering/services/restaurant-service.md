# Restaurant Service · Quán, thực đơn và giờ bán

[Quản lý quán](../../business/restaurant/README.md) · [Hồ sơ đối tác](../../business/account/partners.md) · [Cổng nhà hàng](../flows/partner/merchant-partner-portal.md) · [Danh mục dịch vụ](README.md)

Dịch vụ chạy ở cổng **4003** trong Compose. Quán và món nằm trong `schema_restaurant`. [Search](search-service.md) giữ bản sao để tìm kiếm. [Order](order-service.md) quản lý đơn và đọc trạng thái quán khi kiểm tra giỏ, báo giá và tạo đơn.

## Kiểm tra quán có thể nhận đơn

| Khi nào | Dữ liệu đọc | Cách xử lý |
| --- | --- | --- |
| [Kiểm tra giỏ](../../../backend/apps/order-service/src/modules/orders/usecases/validate-cart.usecase.ts) | `/internal/restaurants/:id/status` và `/menu` của cùng quán | Kiểm tra `is_active`, mã món và `is_available`. Nếu không đọc được trạng thái, luồng vẫn thử đọc thực đơn. |
| [Báo giá](../../../backend/apps/order-service/src/modules/orders/services/checkout-sources.service.ts) | `/internal/restaurants/:id/operating-status`, sau đó `/internal/restaurants/menu-items?restaurantIds=:id` | Chỉ lấy món đang bán kèm danh mục khi quán mở. [Kiểm tra từng dòng](../../../backend/apps/order-service/src/modules/orders/tests/checkout-menu.spec.ts) theo mã món, nhóm và lựa chọn. Lỗi nguồn dừng báo giá. |
| [Tạo đơn](../../../backend/apps/order-service/src/modules/orders/usecases/create-order.usecase.ts) | `/internal/restaurants/:id/operating-status` | Chặn khi nhận được `isOpen: false`. Lỗi kết nối hay phản hồi HTTP không thành công ở bước đọc trạng thái có thể cho phép luồng tiếp tục. |

[Kiểm tra giờ](../../../backend/apps/restaurant-service/src/modules/restaurants/usecases/check-operating-status.usecase.ts) ưu tiên trạng thái tạm dừng của quán rồi xét lịch theo `Asia/Ho_Chi_Minh` (Chủ nhật bằng 0). Ngày thiếu lịch dùng 08:00 đến trước 22:00. Nếu ngày đó có dòng nghỉ cả ngày thì quán đóng. Mỗi ca tính cả thời điểm mở và loại thời điểm đóng. Giữa hai ca có thể nhận `BREAK_TIME`.

[Cập nhật lịch](../../../backend/apps/restaurant-service/src/modules/restaurants/usecases/update-operating-hours.usecase.ts) kiểm tra giờ mở trước giờ đóng cho ca bán, sau đó thay **toàn bộ lịch của quán** trong một giao dịch. Gửi thiếu ngày có thể đưa ngày đó về giờ mặc định. Xem [test giờ bán](../../../backend/apps/restaurant-service/src/modules/restaurants/tests/operating-hours.spec.ts).

## API cho trang khách và đối tác

Đường dẫn trong [controller](../../../backend/apps/restaurant-service/src/modules/restaurants/restaurants.controller.ts) bắt đầu bằng `/restaurants`. Bảng dùng `P` để viết gọn `/restaurants/partner/my-restaurant`. Các handler đối tác tra quán theo mã người dùng từ JWT. Đối chiếu [DTO](../../../backend/apps/restaurant-service/src/modules/restaurants/dto/) khi thay đổi tham số.

| Method | URL | Guard | Đầu vào → Kết quả | HTTP chính |
| --- | --- | --- | --- | --- |
| GET | `/restaurants` | Công khai | Không → quán chưa xóa kèm thông tin khuyến mãi, có thể gồm quán tạm ngưng | 200 |
| GET | `/restaurants/paginated`, `/restaurants/featured-dishes` | Công khai | Phân trang, lọc → quán hoạt động hoặc món nổi bật | 200 |
| GET | `/restaurants/categories`, `/restaurants/tags` | Công khai | Không → danh mục hoặc nhãn | 200 |
| GET | `/restaurants/:id`, `/restaurants/:id/menu-items` | Công khai | Mã quán → hồ sơ hoặc món | 200 |
| GET | `/restaurants/:id/operating-hours`, `/restaurants/:id/operating-status` | Công khai | Mã quán → lịch hoặc trạng thái hiện tại | 200, 404 |
| PUT | `/restaurants/:id/operating-hours` | JWT | Mã quán và `hours` → ghi lại lịch | 200, 400, 404 |
| GET | `P`, `P/menu-items` | JWT | Tài khoản → quán kèm món hoặc riêng các món | 200, 404 |
| PATCH | `P/status`, `P/profile` | JWT | `is_active` hoặc dữ liệu hồ sơ → quán đã cập nhật | 200, 404 |
| GET, PUT | `P/operating-hours` | JWT | Đọc lịch hoặc gửi `hours` → lịch hoặc xác nhận | 200, 400, 404 |
| POST | `P/menu-items` | JWT | Giá, tùy chọn, nhãn và thông tin món → món mới | 201, 404 |
| PATCH, DELETE | `P/menu-items/:itemId` | JWT | Mã món và thay đổi → món đã sửa hoặc xác nhận xóa mềm | 200, 404 |
| POST | `P/tags`, `/restaurants/tags` | JWT | Tên nhãn → nhãn | 201 |
| POST | `/restaurants/upload` | JWT | Tệp và thư mục `dishes` hoặc `banners` → URL | 201, 400 |

Nhóm quản lý trực tiếp dùng JWT và `RolesGuard`. `ADMIN` và `RESTAURANT_OWNER` có thể gọi các handler tạo, sửa quán và thêm, sửa, xóa món theo mã quán. Riêng `DELETE /restaurants/:id` giới hạn ở `ADMIN`. Với thao tác của chủ quán trên web, đối chiếu [client đối tác](../../../frontend/src/features/restaurant/api/partner-api.ts).

## Tra cứu nội bộ và dữ liệu

[Controller nội bộ](../../../backend/apps/restaurant-service/src/modules/restaurants/restaurants.internal.controller.ts) cung cấp dữ liệu báo cáo và danh sách cho Admin, tra quán theo chủ và tạo quán từ hồ sơ cho User, nhận cập nhật điểm từ Order. Search truy vấn danh mục, nhãn, ngưỡng miễn phí giao và món theo danh sách mã quán. [Repository đọc](../../../backend/apps/restaurant-service/src/modules/restaurants/repositories/restaurant.read.repository.ts) cho biết điều kiện lọc cụ thể.

| Bảng | Trường và kiểu chính | Khóa và ràng buộc |
| --- | --- | --- |
| [m_restaurant](../../../backend/apps/restaurant-service/src/modules/restaurants/entities/restaurant.entity.ts) | `owner_id uuid`, `is_active boolean`, `verification_status varchar`, `rating numeric(3,2)` | PK `id uuid`, entity đặt `owner_id` duy nhất |
| [m_menu_item](../../../backend/apps/restaurant-service/src/modules/restaurants/entities/menu-item.entity.ts) | `price`, `original_price` kiểu `numeric(15,2)`, `options jsonb`, `is_available boolean` | PK `id uuid`, thuộc `restaurant_id`, có thể thiếu `category_id` và giá gốc |
| [m_restaurant_operating_hour](../../../backend/apps/restaurant-service/src/modules/restaurants/entities/restaurant-operating-hour.entity.ts) | `day_of_week int`, `open_time` và `close_time` kiểu `time`, `is_closed_all_day boolean` | PK `id uuid`, chỉ mục trên cặp quán và ngày, có thể có nhiều ca |

`m_restaurant_category` nối quán với `m_category`. `m_menu_item_tag` nối món với `m_tag`. Xem [test danh sách khám phá](../../../backend/apps/restaurant-service/src/modules/restaurants/tests/restaurant-discovery-feed.spec.ts), [tùy chọn](../../../backend/apps/restaurant-service/src/modules/restaurants/tests/restaurant-menu-options.spec.ts), [nhãn](../../../backend/apps/restaurant-service/src/modules/restaurants/tests/restaurant-tags-and-options.spec.ts) và [tải ảnh](../../../backend/apps/restaurant-service/src/modules/restaurants/tests/restaurant-media-upload.spec.ts).
