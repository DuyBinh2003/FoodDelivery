# Từ thực đơn đến bàn giao món

[Hành trình đơn hàng](../overview.md) · [Tra theo vai trò](../README.md)

Nhà hàng quản lý món bán và lựa chọn đi kèm. Khi có đơn, quán kiểm tra yêu cầu của khách, chuẩn bị từng món và báo khi đã sẵn sàng bàn giao.

| Lúc nào | Cần đối chiếu |
| --- | --- |
| Trước khi bán | Thực đơn, lựa chọn thêm, tình trạng món và giờ mở cửa. |
| Khi tiếp nhận | [Món, số lượng và tùy chọn](../ordering/cart.md) của đúng đơn. |
| Khi chuẩn bị xong | [Trạng thái đơn](../ordering/order-lifecycle.md) và người đến [nhận món](../delivery/README.md). |

Khi quán áp dụng ưu đãi, xem [mã giảm giá](../promotions/vouchers.md) để phân biệt giảm vào món với giảm phí giao.

## Dành cho dev

[Restaurant Service](../../engineering/services/restaurant-service.md) · [Cổng nhà hàng](../../engineering/flows/partner/merchant-partner-portal.md) · [Thực đơn](../../../backend/apps/restaurant-service/src/modules/restaurants/restaurants.controller.ts) · [Test giờ mở cửa](../../../backend/apps/restaurant-service/src/modules/restaurants/tests/operating-hours.spec.ts)
