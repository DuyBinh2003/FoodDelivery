# Phân biệt hủy đơn và hoàn tiền

[Hành trình đơn hàng](../overview.md) · [Tra theo vai trò](../README.md)

Khi khách muốn dừng một đơn, trước hết xác định [đơn đang ở bước nào](order-lifecycle.md). Tiếp theo, kiểm tra [khoản tiền đã thu](../payment/README.md).

| Tình huống | Điều cần làm rõ |
| --- | --- |
| Khách chưa bấm đặt | Khách muốn sửa giỏ hay bỏ lựa chọn? |
| Đã có mã đơn | Đơn còn chờ quán, đã được tiếp nhận hay đang giao? |
| Đã thu tiền | Nếu hủy được chấp nhận, khoản hoàn đã được ghi nhận chưa? |
| Đã giao nhưng có vấn đề | Chuyển tới [đối chiếu khiếu nại](../customer-support/README.md). |

Khi trả lời khách, phân biệt kết quả xử lý đơn với kết quả xử lý tiền. Trạng thái hủy riêng lẻ chưa chứng minh khách đã nhận lại tiền.

## Dành cho dev

[Order Service](../../engineering/services/order-service.md) · [Payment Service](../../engineering/services/payment-service.md) · [Xử lý hủy](../../../backend/apps/order-service/src/modules/orders/usecases/update-order-status.usecase.ts) · [Test trạng thái](../../../backend/apps/order-service/src/modules/orders/tests/order-milestones.spec.ts)
