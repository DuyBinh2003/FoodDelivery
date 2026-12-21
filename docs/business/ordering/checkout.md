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
| Khách xác nhận và mọi lựa chọn cùng số tiền vẫn hợp lệ | Chuyển sang [theo dõi đơn](order-lifecycle.md). Xem riêng [trạng thái thanh toán](../payment/README.md). |

**Mất kết nối sau khi bấm đặt.** Hiện “Đang kiểm tra đơn” và tự kiểm tra lần đặt vừa rồi trong tối đa 30 giây. Nếu tìm thấy đơn, mở đúng đơn đó và tiếp tục thanh toán khi cần. Nếu chưa rõ kết quả, hiện mã tra cứu, “Kiểm tra lại” và “Xem đơn của tôi”. Tải lại trang vẫn tra cùng lần đặt. Chỉ cho đặt mới khi đã rõ kết quả.

**Cách nghiệm thu.** Dùng [ví dụ điểm thưởng](../promotions/loyalty.md). Đổi số tiền sau khi khách bấm đặt. Khách phải thấy tổng mới và có quyền quyết định có tiếp tục hay không.

## Dành cho dev

[Order Service](../../engineering/services/order-service.md) · [Báo giá](../../../backend/apps/order-service/src/modules/orders/usecases/checkout-quote.usecase.ts) · [Test báo giá](../../../backend/apps/order-service/src/modules/orders/tests/checkout-quote.spec.ts) · [Trang xác nhận](../../../frontend/src/app/checkout/page.tsx) · [Tạo đơn](../../../backend/apps/order-service/src/modules/orders/usecases/create-order.usecase.ts) · [Test voucher hiện có](../../../backend/apps/order-service/src/modules/orders/tests/create-order-voucher.spec.ts)
