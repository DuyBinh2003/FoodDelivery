# Tài xế nhận và giao món

[Hành trình đơn hàng](../overview.md) · [Tra theo vai trò](../README.md)

Sau khi [đăng ký làm tài xế](../account/partners.md) và được duyệt, tài xế nhận chuyến, đến quán lấy món rồi giao tới địa chỉ trên đơn. Khách và quán có thể theo dõi cùng [các mốc của đơn](../ordering/order-lifecycle.md).

1. **Nhận chuyến.** Khi tài xế nhận lời, khách biết đã có người phụ trách. Quán có thể còn đang chuẩn bị.
2. **Đến quán.** Đối chiếu đơn và [tình trạng chuẩn bị](../restaurant/README.md) trước khi xác nhận đã lấy món. Đây là mốc khách thấy “Đang giao”.
3. **Đến người nhận.** Xem [địa chỉ giao](../account/README.md) của đơn. Với đơn tiền mặt, làm theo [quy trình thu hộ](../payment/README.md). Nếu xảy ra tranh chấp, đối chiếu thời điểm và bằng chứng của từng lần bàn giao trong [quy trình hỗ trợ](../customer-support/README.md).

Sau khi hoàn tất, đối chiếu [thu nhập từng chuyến và số tiền có thể rút](../payment/withdrawals.md).

## Dành cho dev

[Delivery Service](../../engineering/services/driver-service.md) · [Điều phối](../../engineering/flows/driver/order-routing-dispatch.md) · [Theo dõi giao hàng](../../../backend/apps/delivery-service/src/modules/tracking/tracking.controller.ts) · [Test điều phối](../../../backend/apps/delivery-service/src/modules/dispatch/tests/order-dispatch.spec.ts)
