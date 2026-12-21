# Chọn món và kiểm tra giỏ

[Hành trình đơn hàng](../overview.md) · [Tra theo vai trò](../README.md)

Khách mở thực đơn, chọn món, phần thêm và số lượng. Trước khi đi tiếp, kiểm tra từng dòng món cùng lựa chọn của nó.

**Ví dụ kiểm tra.** Khách muốn hai ly cùng loại, một ly thêm trân châu. Khi đọc lại giỏ, khách cần nhận ra ly nào có phần thêm và khoản tiền tương ứng.

- Sai món hoặc số lượng → sửa giỏ trước khi xác nhận.
- Cần thay đổi nơi giao → xem [địa chỉ nhận hàng](../account/README.md).
- Đã kiểm tra xong → [xem ưu đãi và xác nhận đơn](checkout.md).

## Dành cho dev

[Thực đơn](../../engineering/services/restaurant-service.md) · [Chi tiết chọn món](../../engineering/flows/customer/restaurant-detail-and-product-modal.md) · [Hộp chọn món](../../../frontend/src/features/restaurant/components/add-to-cart-dialog/add-to-cart-dialog.tsx) · [Giỏ hàng](../../../frontend/src/features/cart/store/useCartStore.ts) · [Test tùy chọn](../../../backend/apps/restaurant-service/src/modules/restaurants/tests/restaurant-menu-options.spec.ts)
