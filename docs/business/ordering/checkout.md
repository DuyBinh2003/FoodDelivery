# Xác nhận số tiền đặt món

[Hành trình đơn hàng](../overview.md) · [Tra theo vai trò](../README.md)

Sau khi kiểm tra [giỏ hàng](cart.md), khách xem tiền món, [ưu đãi và điểm](../promotions/README.md), phí giao và tổng phải trả. Báo giá chỉ phản ánh thời điểm xem. Hệ thống chưa giữ mã hay trừ điểm. Khi khách bấm đặt, hệ thống kiểm tra lại từng lựa chọn và số tiền.

**Phí giao.** Mọi đơn mới dùng mức phí do [quản trị viên](../administration/README.md) đặt trước khi tính ưu đãi giao hàng. Đơn đã tạo giữ nguyên phí. Ví dụ, nếu phí tăng từ 15.000đ lên 18.000đ trong lúc khách xem đơn và các khoản khác giữ nguyên, tổng tăng 3.000đ. Khách phải thấy tổng mới và xác nhận lại.

| Điều xảy ra | Kết quả cần thấy |
| --- | --- |
| Thêm voucher làm giảm số điểm tối đa | Hạ điểm về mức được phép, giải thích cạnh mục điểm và tính lại tổng. Khách vẫn phải bấm đặt. |
| Topping của một trong hai ly đã hết | Đánh dấu đúng ly để khách sửa ngay tại bước xác nhận. Giữ những món khác, địa chỉ và ghi chú. Tính lại ưu đãi sau khi sửa. |
| [Mã đã chọn](../promotions/vouchers.md) không còn dùng được | Dừng đặt ngay cả khi có mã khác giảm cùng số tiền. |
| Chưa kiểm tra được giá, phí giao hoặc ưu đãi | Giữ giỏ và lựa chọn, chỉ rõ khoản chưa xác minh, tạm khóa đặt đơn và cho thử lại. Khách có thể tự bỏ ưu đãi gặp lỗi để xem lại giá. |
| Giá tăng, giảm hoặc lựa chọn thay đổi khi đặt | Chưa tạo đơn, chưa trừ điểm hay giữ mã. Chỉ rõ thay đổi và chờ khách bấm đặt lại. |
| Khách xác nhận và mọi lựa chọn cùng số tiền vẫn hợp lệ | Áp dụng [quy tắc chuyển đơn cho quán theo phương thức thanh toán](../payment/README.md), sau đó [theo dõi đơn](order-lifecycle.md). |

**Mất kết nối sau khi bấm đặt.** Hiện “Đang kiểm tra đơn” và tự kiểm tra lần đặt vừa rồi trong tối đa 30 giây. Nếu tìm thấy đơn, mở đúng đơn đó và tiếp tục thanh toán khi cần. Nếu chưa rõ kết quả, hiện mã tra cứu, “Kiểm tra lại” và “Xem đơn của tôi”. Tải lại trang vẫn tra cùng lần đặt. Chỉ cho đặt mới khi đã rõ kết quả.

### Khi khách bấm lại hoặc đổi thiết bị

Một lần đặt chỉ có một kết quả. Khi đơn đang được tạo, chờ thanh toán hoặc chưa rõ kết quả, khách dùng cùng tài khoản trên thiết bị khác sẽ thấy lại lần đặt đó nếu các thông tin sau trùng nhau.

- Cùng quán, người nhận, số điện thoại và địa chỉ.
- Cùng món, tùy chọn, số lượng và ghi chú từng món cũng như ghi chú chung. Thứ tự các dòng không quan trọng.

Đổi mã, số điểm hoặc phương thức thanh toán vẫn dẫn về lần đặt cũ. Muốn đổi phương thức hoặc ưu đãi, khách cần chờ xác nhận chưa thu tiền, hủy đơn cũ rồi xem lại giá với giỏ đã giữ. Giỏ khác vẫn đặt được.

**Cách nghiệm thu.** Dùng [ví dụ điểm thưởng](../promotions/loyalty.md). Tăng phí giao 3.000đ đồng thời giảm tiền món 3.000đ, giữ nguyên các khoản khác. Dù tổng không đổi, khách vẫn cần xác nhận lại hai khoản đã thay đổi. Sau khi xác nhận, mở lại cùng giỏ trên thiết bị khác và kiểm tra chỉ có một đơn.

## Dành cho dev

[Giữ ưu đãi và chuyển quán](../../../backend/apps/order-service/src/modules/orders/usecases/checkout-session.usecase.ts) · [Test khôi phục phiên](../../../backend/apps/order-service/src/modules/orders/tests/checkout-session.e2e-spec.ts)

[Xác nhận và tra cứu](../../../backend/apps/order-service/src/modules/orders/usecases/confirm-checkout.usecase.ts) · [Test xác nhận](../../../backend/apps/order-service/src/modules/orders/tests/confirm-checkout.spec.ts) · [Test nhiều thiết bị](../../../backend/apps/order-service/src/modules/orders/tests/checkout-attempt.e2e-spec.ts)

[Order Service](../../engineering/services/order-service.md) · [Báo giá](../../../backend/apps/order-service/src/modules/orders/usecases/checkout-quote.usecase.ts) · [Test báo giá](../../../backend/apps/order-service/src/modules/orders/tests/checkout-quote.spec.ts) · [Trang xác nhận](../../../frontend/src/app/checkout/page.tsx) · [Tạo đơn](../../../backend/apps/order-service/src/modules/orders/usecases/create-order.usecase.ts) · [Test voucher hiện có](../../../backend/apps/order-service/src/modules/orders/tests/create-order-voucher.spec.ts)
