# Tìm quán, chọn món và kiểm tra giỏ

[Hành trình đơn hàng](../overview.md) · [Tra theo vai trò](../README.md)

## Từ tìm kiếm đến thực đơn

Khách tìm theo tên quán hoặc món, thu hẹp kết quả theo loại món, đánh giá, khoảng cách hoặc ưu đãi giao hàng. Nếu chưa biết tên món, có thể hỏi [trợ lý tìm món](../ai-assistant/README.md). Khi tìm thấy món phù hợp, kiểm tra đúng quán, [giờ bán](../restaurant/README.md) và tình trạng còn bán trước khi chọn.

**Ví dụ.** Tìm “cơm tấm” có thể ra nhiều quán. Khách mở đúng quán muốn mua rồi chọn phần ăn tại đó. Nếu món đã hết, khách chọn món khác hoặc đổi quán.

## Kiểm tra từng dòng trong giỏ

Khách mở thực đơn, chọn món, phần thêm, số lượng và ghi chú riêng. Khi khách thêm món của quán khác, cảnh báo để khách kiểm tra lại giỏ. Trước khi đi tiếp, kiểm tra từng dòng món cùng lựa chọn của nó.

**Ví dụ kiểm tra.** Khách muốn hai ly cùng loại, một ly thêm trân châu. Khi đọc lại giỏ, khách cần nhận ra ly nào có phần thêm và khoản tiền tương ứng.

- Muốn mua lại món cũ → xem [đặt lại từ lịch sử](history.md).
- Sai món hoặc số lượng → sửa giỏ trước khi xác nhận.
- Cần thay đổi nơi giao → xem [địa chỉ nhận hàng](../account/README.md).
- Đã kiểm tra xong → [xem ưu đãi và xác nhận đơn](checkout.md).

## Dành cho dev

[Search Service](../../engineering/services/search-service.md) · [Tìm kiếm](../../../backend/apps/search-service/src/modules/search/search.controller.ts) · [Test tìm kiếm](../../../backend/apps/search-service/src/modules/search/tests/smart-search.spec.ts) · [Thực đơn](../../engineering/services/restaurant-service.md) · [Chi tiết chọn món](../../engineering/flows/customer/restaurant-detail-and-product-modal.md) · [Hộp chọn món](../../../frontend/src/features/restaurant/components/add-to-cart-dialog/add-to-cart-dialog.tsx) · [Giỏ hàng](../../../frontend/src/features/cart/store/useCartStore.ts) · [Test tùy chọn](../../../backend/apps/restaurant-service/src/modules/restaurants/tests/restaurant-menu-options.spec.ts)
