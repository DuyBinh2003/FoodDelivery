# Từ thực đơn đến bàn giao món

[Hành trình đơn hàng](../overview.md) · [Tra theo vai trò](../README.md)

Sau khi [quán được kích hoạt](../account/partners.md), chủ quán thiết lập giờ bán, giá, kích cỡ và phần thêm của từng món. Khi hết món, quán đánh dấu hết hàng. Ngoài giờ bán, quán không nhận đơn mới.

**Ví dụ.** Quán bán đến 14 giờ và mở lại lúc 17 giờ. Khách xem món lúc 13 giờ 55 nhưng đặt lúc 14 giờ 05 thì quán không nhận đơn đó.

## Xử lý đơn tại bếp

Khi có đơn, quán kiểm tra yêu cầu của khách, chuẩn bị từng món và báo khi đã sẵn sàng bàn giao.

| Lúc nào | Cần đối chiếu |
| --- | --- |
| Trước khi bán | Thực đơn, lựa chọn thêm, tình trạng món và giờ mở cửa. |
| Khi tiếp nhận | [Món, số lượng và tùy chọn](../ordering/cart.md) của đúng đơn. |
| Khi chuẩn bị xong | [Trạng thái đơn](../ordering/order-lifecycle.md) và người đến [nhận món](../delivery/README.md). |

Khi quán áp dụng ưu đãi, xem [mã giảm giá](../promotions/vouchers.md) để phân biệt giảm vào món với giảm phí giao.

## Đọc báo cáo của quán

Chủ quán chọn ngày, tuần hoặc tháng để kiểm tra doanh thu và số thực nhận sau chiết khấu nền tảng. Khi đối chiếu, dùng cùng kỳ báo cáo và kiểm tra khoản chiết khấu trước khi kết luận thiếu tiền. Để biết khoản nào đã chuyển về ngân hàng, tra [yêu cầu rút tiền](../payment/withdrawals.md).

## Dành cho dev

[Restaurant Service](../../engineering/services/restaurant-service.md) · [Cổng nhà hàng](../../engineering/flows/partner/merchant-partner-portal.md) · [Thực đơn](../../../backend/apps/restaurant-service/src/modules/restaurants/restaurants.controller.ts) · [Test tùy chọn món](../../../backend/apps/restaurant-service/src/modules/restaurants/tests/restaurant-menu-options.spec.ts) · [Test giờ mở cửa](../../../backend/apps/restaurant-service/src/modules/restaurants/tests/operating-hours.spec.ts)
