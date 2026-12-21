# Xem đơn cũ, đặt lại và đánh giá

[Hành trình đơn hàng](../overview.md) · [Tra theo vai trò](../README.md)

Khách mở lịch sử, chọn đơn của mình rồi xem món, phần thêm và [trạng thái](order-lifecycle.md). Giá và lựa chọn cho lần mua tiếp theo phụ thuộc vào thực đơn hiện tại.

## Đặt lại

1. Đối chiếu món, số lượng, giá và phần chọn thêm với [thực đơn hiện tại](cart.md). Nếu chưa kiểm tra được, giữ giỏ và dừng trước bước xác nhận đơn.
2. Nếu món hoặc phần thêm ngừng bán, khách chọn lại hoặc bỏ phần đó. Hiển thị giá mới để khách kiểm tra.
3. Nếu giỏ đã có món, hỏi khách trước khi thay giỏ, kể cả khi cùng quán. Khách từ chối thì giữ nguyên giỏ đang có.
4. Khi các lựa chọn hợp lệ và khách đã đồng ý thay giỏ nếu cần, chuyển tới [xác nhận số tiền](checkout.md). Khách vẫn chủ động bấm đặt.

**Ví dụ.** Giỏ đang có bánh mì. Khách đặt lại trà sữa giá cũ 30.000đ, nay giá 35.000đ và hết trân châu. Khách phải thấy giá mới và sửa lựa chọn. Nếu khách dừng tại đây, bánh mì vẫn còn trong giỏ.

## Đánh giá sau khi nhận món

Chỉ người đặt mới có thể gửi **một lần cho mỗi đơn đã hoàn tất**. Khách chấm từ 1 đến 5 sao cho ít nhất một trong ba đối tượng gồm món ăn, quán và tài xế. Bình luận và ảnh là tùy chọn.

| Tình huống | Kết quả |
| --- | --- |
| Chủ đơn hoàn tất chỉ chấm quán 4 sao | Chấp nhận kể cả khi không có bình luận hoặc ảnh. |
| Chỉ gửi ảnh, chưa chọn sao | Yêu cầu chấm ít nhất một đối tượng. |
| Đơn đang giao, đã hủy, của người khác hoặc đã đánh giá | Không nhận đánh giá mới. |

Nếu cần xử lý sai món hoặc chưa nhận hàng, xem [khiếu nại](../customer-support/README.md).

## Dành cho dev

[Order Service](../../engineering/services/order-service.md) · [Lịch sử và đặt lại](../../../frontend/src/features/orders/components/OrderHistoryList.tsx) · [Kiểm tra giỏ](../../../backend/apps/order-service/src/modules/orders/usecases/validate-cart.usecase.ts) · [Gửi đánh giá](../../../backend/apps/order-service/src/modules/orders/usecases/create-order-review.usecase.ts) · [Test đánh giá](../../../backend/apps/order-service/src/modules/orders/tests/order-review-system.spec.ts)
