# Xác nhận số tiền đặt món

[Hành trình đơn hàng](../overview.md) · [Tra theo vai trò](../README.md)

Sau khi kiểm tra [giỏ hàng](cart.md), khách xem tiền món, [ưu đãi và điểm](../promotions/README.md), phí giao và tổng phải trả. Khách chủ động bấm đặt đơn.

**Phí giao.** Mọi đơn mới dùng mức phí do [quản trị viên](../administration/README.md) đặt trước khi tính ưu đãi giao hàng. Đơn đã tạo giữ nguyên phí. Ví dụ, nếu phí tăng từ 15.000đ lên 18.000đ trong lúc khách xem đơn và các khoản khác giữ nguyên, tổng tăng 3.000đ. Khách phải thấy tổng mới và xác nhận lại.

| Điều xảy ra | Kết quả cần thấy |
| --- | --- |
| Thêm voucher làm giảm số điểm tối đa | Hạ điểm về mức được phép, giải thích cạnh mục điểm và tính lại tổng. Khách vẫn phải bấm đặt. |
| Số tiền khác lúc khách xác nhận | Chưa tạo đơn, chưa trừ điểm hay giữ mã. Báo giá mới để khách xác nhận lại. |
| Khách xác nhận và số tiền vẫn hợp lệ | Chuyển sang [theo dõi đơn](order-lifecycle.md). Xem riêng [trạng thái thanh toán](../payment/README.md). |

**Cách nghiệm thu.** Dùng [ví dụ điểm thưởng](../promotions/loyalty.md). Đổi số tiền sau khi khách bấm đặt. Khách phải thấy tổng mới và có quyền quyết định có tiếp tục hay không.

## Dành cho dev

[Order Service](../../engineering/services/order-service.md) · [Trang xác nhận](../../../frontend/src/app/checkout/page.tsx) · [Tạo đơn](../../../backend/apps/order-service/src/modules/orders/usecases/create-order.usecase.ts) · [Test voucher hiện có](../../../backend/apps/order-service/src/modules/orders/tests/create-order-voucher.spec.ts)
