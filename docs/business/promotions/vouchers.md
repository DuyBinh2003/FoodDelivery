# Mã giảm giá

[Hành trình đơn hàng](../overview.md) · [Tra theo vai trò](../README.md)

Khi khách chọn một mã, xác định khoản được giảm trước khi đọc tổng tiền.

- **Giảm tiền món** làm thay đổi phần tiền món còn lại dùng để tính [trần điểm thưởng](loyalty.md).
- **Giảm phí giao** tác động lên phí giao. Khi kiểm tra mức giảm, đối chiếu riêng khoản này với tiền món.

Nếu mã A hết lượt, khách được biết lý do và có thể xem gợi ý mã B. Kể cả khi hai mã giảm cùng số tiền, hệ thống chỉ dùng B sau khi khách chọn B và bấm đặt lại. Không tự tăng số điểm để bù phần ưu đãi mất đi.

**Tình huống kiểm tra.** Khách áp mã rồi đổi lựa chọn. Đối chiếu mã còn áp dụng, số điểm và tổng cuối cùng. Nếu tổng thay đổi khi đặt, xem [xác nhận lại số tiền](../ordering/checkout.md).

## Dành cho dev

[Order Service](../../engineering/services/order-service.md) · [Tính ưu đãi](../../../backend/apps/order-service/src/modules/orders/services/voucher-calculator.service.ts) · [Test mã không còn hợp lệ](../../../backend/apps/order-service/src/modules/orders/tests/checkout-quote.spec.ts) · [Test áp mã](../../../backend/apps/order-service/src/modules/orders/tests/create-order-voucher.spec.ts)
