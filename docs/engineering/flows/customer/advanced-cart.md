# Giỏ hàng · Lưu dòng món và kiểm tra trước khi đặt

[Chính sách chọn món](../../../business/ordering/cart.md) · [Đặt lại](../../../business/ordering/history.md) · [Xác nhận số tiền](../../../business/ordering/checkout.md) · [Order Service](../../services/order-service.md)

## Khi thêm món

[Hộp chọn món](restaurant-detail-and-product-modal.md) tạo mã dòng từ mã món, chuỗi lựa chọn được sắp xếp và ghi chú đã bỏ khoảng trắng hai đầu. [useCartStore](../../../../frontend/src/features/cart/store/useCartStore.ts) cộng số lượng khi mã dòng trùng. `item_id` là mã món gốc. Giá dòng bằng đơn giá gồm phần thêm nhân số lượng.

Khi giỏ còn món của quán khác, `addItem` trả về `false`. [Hộp thoại](../../../../frontend/src/features/restaurant/components/add-to-cart-dialog/add-to-cart-dialog.tsx) giữ món đang chọn để hỏi người dùng trước khi xóa giỏ và thêm món mới. Lời gọi `setItems` thay cả danh sách, không đi qua nhánh xác nhận của `addItem`.

## Những nơi thay hoặc xóa giỏ

Zustand lưu giỏ vào `localStorage` với khóa `food_delivery_cart_storage`. Khi tái hiện tình huống mất giỏ, kiểm tra màn hình vừa mở và cách khách đặt lại.

| Điểm vào | Hành vi của mã hiện tại |
| --- | --- |
| [Trang thực đơn](../../../../frontend/src/app/menu/page.tsx) | [CartClearer](../../../../frontend/src/features/cart/components/CartClearer.tsx) gọi `clearCart` khi component gắn vào trang. |
| [Trang chủ](../../../../frontend/src/app/page.tsx) | `handleOrderAgain` chọn đơn đầu tiên tìm thấy của quán. Khi có món, hàm xóa giỏ, thêm từng dòng với giá từ đơn cũ rồi mở checkout. |
| [Lịch sử](../../../../frontend/src/features/orders/components/OrderHistoryList.tsx) | Hỏi khi khác quán rồi thay danh sách bằng `setCartItems`. Cả nhánh kiểm tra thành công và nhánh báo lỗi đều chuyển đến checkout. |

## Giới hạn của bước kiểm tra

[Checkout](../../../../frontend/src/app/checkout/page.tsx) dùng `hasValidatedRef` để gọi [useCartValidation](../../../../frontend/src/features/cart/hooks/useCartValidation.ts) một lần khi có món. Hook gửi mã quán, mã món, số lượng và `options` qua [client giỏ](../../../../frontend/src/features/cart/api/cart-api.ts).

[ValidateCartUseCase](../../../../backend/apps/order-service/src/modules/orders/usecases/validate-cart.usecase.ts) đối chiếu [trạng thái quán và thực đơn](../../services/restaurant-service.md), báo món thiếu hoặc hết và tính tổng theo giá cơ bản hiện tại. Hàm chưa đối chiếu từng topping. Hook đọc kết quả hợp lệ và lý do lỗi, chưa ghi giá trả về vào giỏ. Khi kiểm tra giá thật sự gửi đi, xem thêm [luồng tạo đơn](../../../../backend/apps/order-service/src/modules/orders/usecases/create-order.usecase.ts).

[Kiểm thử cấu trúc tùy chọn](../../../../backend/apps/restaurant-service/src/modules/restaurants/tests/restaurant-menu-options.spec.ts) và [kiểm thử giá đơn](../../../../backend/apps/order-service/src/modules/orders/tests/order-pricing-breakdown.spec.ts) kiểm tra từng phần. Cần phân biệt phạm vi đó với thao tác thay giỏ từ trình duyệt.
