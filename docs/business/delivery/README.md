# Tài xế nhận và giao món

[Hành trình đơn hàng](../overview.md) · [Tra theo vai trò](../README.md)

Tài xế nhận chuyến, đến quán lấy món rồi giao tới địa chỉ trên đơn. Khách và quán có thể theo dõi cùng [các mốc của đơn](../ordering/order-lifecycle.md).

1. **Nhận chuyến.** Phân biệt lời mời nhận chuyến với chuyến đã được giao cho tài xế.
2. **Đến quán.** Đối chiếu đơn và [tình trạng chuẩn bị](../restaurant/README.md) trước khi lấy món.
3. **Đến người nhận.** Xem [địa chỉ giao](../account/README.md) của đơn. Nếu xảy ra tranh chấp, đối chiếu thời điểm và bằng chứng của từng lần bàn giao trong [quy trình hỗ trợ](../customer-support/README.md).

## Dành cho dev

[Delivery Service](../../engineering/services/driver-service.md) · [Điều phối](../../engineering/flows/driver/order-routing-dispatch.md) · [Theo dõi giao hàng](../../../backend/apps/delivery-service/src/modules/tracking/tracking.controller.ts) · [Test điều phối](../../../backend/apps/delivery-service/src/modules/dispatch/tests/order-dispatch.spec.ts)
