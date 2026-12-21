# Dùng điểm sau khi áp mã giảm món

[Hành trình đơn hàng](../overview.md) · [Tra theo vai trò](../README.md)

Trần giảm bằng điểm được tính trên **50% tiền món còn lại sau voucher món**. Khi trần giảm, hệ thống tự hạ số điểm, giải thích ngay tại mục điểm và cập nhật tổng. Khách vẫn quyết định có đặt đơn hay không.

Mỗi điểm đổi được 10đ. Số điểm dùng không vượt quá số khách chọn, số dư khả dụng hoặc trần của đơn. Nếu mức được dùng thấp hơn **100 điểm**, áp dụng 0 điểm và giải thích ngay tại mục điểm. Ví dụ, tiền món sau giảm còn 1.800đ thì trần là 90 điểm. Khách vẫn dùng được voucher món.

**Ví dụ khi khách có đủ điểm**

| Khoản | Giá trị |
| --- | ---: |
| Tiền món | 100.000đ |
| Voucher giảm món | −20.000đ |
| Tiền món còn lại | 80.000đ |
| Mức giảm tối đa bằng điểm | 40.000đ |
| Điểm được dùng trong ví dụ | 4.000 điểm |

Khách đã chọn 5.000 điểm trước khi áp mã. Sau khi áp mã, khách thấy số điểm hạ xuống 4.000 và lý do điều chỉnh. Nếu phí giao là 15.000đ và không có mã giảm phí giao, tổng phải trả là **55.000đ**. Mã giảm phí giao không thay đổi trần điểm. Xem [bước xác nhận](../ordering/checkout.md).

## Dành cho dev

[Order Service](../../engineering/services/order-service.md) · [User Service](../../engineering/services/user-service.md) · [Tính điểm khi báo giá](../../../backend/apps/order-service/src/modules/orders/services/voucher-calculator.service.ts) · [Test trần và mức tối thiểu](../../../backend/apps/order-service/src/modules/orders/tests/checkout-quote.spec.ts) · [Giới hạn khi tạo đơn](../../../backend/apps/order-service/src/modules/orders/usecases/create-order.usecase.ts) · [Hiển thị điểm](../../../frontend/src/features/loyalty/components/LoyaltyCheckoutSection.tsx) · [Test đổi điểm hiện có](../../../backend/apps/order-service/src/modules/orders/tests/order-loyalty.spec.ts)
