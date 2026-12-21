# Cổng nhà hàng · Thực đơn, bếp và tiền

[Nghiệp vụ nhà hàng](../../../business/restaurant/README.md) · [Đăng ký và kích hoạt](../../../business/account/partners.md) · [Restaurant Service](../../services/restaurant-service.md) · [Các màn hình](../README.md)

[PartnerDashboard](../../../../frontend/src/features/restaurant/components/partner/partner-dashboard.tsx) tại `/partner/restaurant` đọc quán của người đăng nhập, danh mục và nhãn. Nếu không thấy quán, kiểm tra kết quả [xét duyệt](restaurant-registration-flow.md) và phản hồi `getMyRestaurant` riêng. Client có thể nhận giá trị rỗng khi tải dữ liệu lỗi.

## Quán, thực đơn và bếp

```mermaid
flowchart LR
  D[Cổng nhà hàng] -->|Quán, giờ và món| R[Restaurant]
  D -->|Đơn của quán và trạng thái bếp| O[Order]
  D -->|Yêu cầu rút tiền| P[Payment]
```

[Client đối tác](../../../../frontend/src/features/restaurant/api/partner-api.ts) tập hợp các lời gọi quản lý quán và bếp. Lần theo từng hành động khi thay đổi màn hình.

| Công việc | Thành phần phụ trách | Cần kiểm tra |
| --- | --- | --- |
| Đổi hồ sơ hoặc tạm dừng bán | [Hồ sơ quán](../../../../frontend/src/features/restaurant/components/partner/restaurant-profile-dialog.tsx) và dashboard | Trạng thái quán và [lịch bán](../../../../frontend/src/features/restaurant/components/partner/operating-hours-dialog.tsx) là hai dữ liệu riêng. |
| Tạo hoặc sửa món | [Biểu mẫu món](../../../../frontend/src/features/restaurant/components/partner/menu-item-dialog.tsx) | Đổi giá, nhãn, lựa chọn và tình trạng bán. So sánh thực đơn tại quán với [kết quả tìm kiếm](../../services/search-service.md) khi dữ liệu khác nhau. |
| Bật hết món hoặc xóa | [Sửa món](../../../../backend/apps/restaurant-service/src/modules/restaurants/usecases/update-partner-menu-item.usecase.ts) và [xóa mềm](../../../../backend/apps/restaurant-service/src/modules/restaurants/usecases/delete-partner-menu-item.usecase.ts) | Phân biệt `is_available` với `is_deleted`. |
| Xử lý đơn tại bếp | [KitchenOrdersTab](../../../../frontend/src/features/restaurant/components/partner/kitchen-orders-tab.tsx) | Tải `GET /orders/restaurant/:restaurantId` và làm mới mỗi 15 giây. Bếp gửi `COOKING` hoặc `READY_FOR_PICKUP` qua `PATCH /orders/:id/status`, sau đó tải lại đơn. |
| Quản lý khuyến mãi | [Trang ưu đãi](../../../../frontend/src/features/promotions/components/partner/partner-promotions-view.tsx) | Đối chiếu voucher của quán và chiến dịch đồng tài trợ với [Order Service](../../services/order-service.md). |

## Giá ước tính và báo cáo

Biểu mẫu món dùng 20% để minh họa khoản khấu trừ và gợi ý giá bán theo số tiền mong nhận. Muốn xác định khoản thực nhận phải kiểm tra [dữ liệu thanh toán](../../services/payment-service.md). Dashboard có hai tab `orders` và `menu`. Nút “Rút doanh thu” mở [biểu mẫu rút tiền](../../../../frontend/src/features/payment/components/WithdrawModal.tsx). Trong màn hình này chưa thấy báo cáo doanh thu theo ngày, tuần và tháng.

## Kiểm thử liên quan

[Giờ bán](../../../../frontend/src/features/restaurant/tests/operating-hours.test.ts) · [Tùy chọn món](../../../../backend/apps/restaurant-service/src/modules/restaurants/tests/restaurant-menu-options.spec.ts) · [Mốc xử lý đơn](../../../../backend/apps/order-service/src/modules/orders/tests/order-milestones.spec.ts) · [Yêu cầu rút tiền](../../../../frontend/src/features/payment/tests/withdrawal.test.ts)
