# Trang quán và hộp chọn món

[Chọn món](../../../business/ordering/cart.md) · [Khám phá và tìm kiếm](homepage-revamp.md) · [Giỏ hàng](advanced-cart.md) · [Restaurant Service](../../services/restaurant-service.md)

## Tải trang quán

[Trang quán](../../../../frontend/src/app/restaurant/[id]/page.tsx) tải hồ sơ và thực đơn song song qua [client Restaurant](../../../../frontend/src/features/restaurant/api/index.ts). Nếu một lời gọi ném lỗi, trang ghi log rồi gọi `notFound()`. Khi điều tra trang 404, kiểm tra cả hai phản hồi.

[RestaurantClient](../../../../frontend/src/features/restaurant/components/restaurant-client/restaurant-client.tsx) tải trạng thái giờ bán riêng để hiển thị [thông báo đóng cửa](../../../../frontend/src/features/restaurant/components/RestaurantClosedBanner.tsx). Nếu truy vấn này lỗi, component ghi cảnh báo. Thanh tìm kiếm tại quán so chuỗi viết thường theo tên, mô tả và tên danh mục trong danh sách đã tải. Có thể mở món trực tiếp qua `?item=<id>` hoặc `?dish=<id>`.

## Chọn món và tính giá

```mermaid
flowchart TD
  A[Mở món] --> B[Khởi tạo lựa chọn]
  B --> C{Món còn bán và đủ lựa chọn bắt buộc?}
  C -->|Chưa| D[Khóa nút thêm]
  C -->|Có| E[Tính giá và tạo dòng giỏ]
  E --> F{Giỏ còn món của quán khác?}
  F -->|Có| G[Hỏi trước khi thay giỏ]
  F -->|Không| H[Thêm hoặc gộp dòng]
```

[AddToCartDialog](../../../../frontend/src/features/restaurant/components/add-to-cart-dialog/add-to-cart-dialog.tsx) chọn giá trị mặc định hoặc lựa chọn đầu tiên cho nhóm chọn một. Nhóm chọn nhiều dùng các giá trị đánh dấu mặc định. Nhóm bắt buộc chọn nhiều kiểm tra `min_choices` và dùng 1 nếu thiếu. Khi đã đạt `max_choices`, không thêm lựa chọn mới.

Đơn giá là giá món cộng giá từng lựa chọn. Dialog lưu `selected_modifiers`, nội dung lựa chọn và ghi chú vào dòng món. [Giỏ nổi](../../../../frontend/src/features/restaurant/components/floating-bottom-cart/floating-bottom-cart.tsx) mở danh sách hoặc điều hướng đến checkout. Xem [cách tách dòng và kiểm tra giá](advanced-cart.md).

## Đọc số liệu trên đầu trang

[RestaurantHeader](../../../../frontend/src/features/restaurant/components/restaurant-header/restaurant-header.tsx) ước lượng khoảng cách và thời gian từ vị trí khách. Phí hiển thị là 0 khi `is_freeship` bật, còn lại là 15.000đ cộng 5.000đ cho mỗi km vượt 2 km, làm tròn phần vượt lên. Component cũng có giá trị thay thế 4,8 sao và 180 lượt khi thiếu dữ liệu tương ứng. Khi đối chiếu số tiền, kiểm tra [checkout](../../../../frontend/src/app/checkout/page.tsx) và [quy tắc xác nhận đơn](../../../business/ordering/checkout.md).

[Kiểm thử thực đơn](../../../../frontend/src/features/restaurant/tests/restaurant-menu.test.ts) · [Giờ bán](../../../../frontend/src/features/restaurant/tests/operating-hours.test.ts) · [Tùy chọn phía dịch vụ](../../../../backend/apps/restaurant-service/src/modules/restaurants/tests/restaurant-menu-options.spec.ts)
