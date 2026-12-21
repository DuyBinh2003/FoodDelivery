# Trang chủ và danh mục tìm kiếm

[Tìm quán và chọn món](../../../business/ordering/cart.md) · [Chi tiết quán](restaurant-detail-and-product-modal.md) · [Các màn hình](../README.md)

Trang chủ và danh mục có thể trả về danh sách khác nhau cho cùng một quán. Xác định nơi lấy dữ liệu trước khi kiểm tra bộ lọc.

```mermaid
flowchart LR
  A[Trang chủ] -->|Quán và món nổi bật| R[Restaurant]
  A -->|Đã đăng nhập| U[User và Order]
  M[Trang thực đơn] -->|Tìm theo bộ lọc| S[Search]
  S --> E[(Elasticsearch)]
  S -->|Danh mục, nhãn và truy vấn dự phòng| R
  Q[Chi tiết quán] --> R
```

## Trang chủ

[Trang chủ](../../../../frontend/src/app/page.tsx) gọi [Restaurant](../../services/restaurant-service.md) để lấy danh mục, các trang quán theo từng tiêu chí và món nổi bật. Khách đã đăng nhập còn có yêu cầu đọc địa chỉ và lịch sử. Nhiều nhánh trả danh sách rỗng sau khi ghi cảnh báo nếu tải lỗi. Khi một nhóm quán trống, kiểm tra cả phản hồi và bộ lọc trước khi kết luận không có dữ liệu.

| Hiện tượng | Điểm kiểm tra |
| --- | --- |
| Đổi địa chỉ làm thay đổi thứ tự gần nhất | [Vị trí nhận món](../../../../frontend/src/features/home/store/useLocationStore.ts) và [hàm tính khoảng cách, thời gian, lọc quán](../../../../frontend/src/features/home/utils/home-feed.utils.ts) trên tập dữ liệu đã tải. |
| Đổi danh mục hoặc cuộn tải thêm | [Thanh danh mục](../../../../frontend/src/features/home/components/category-strip/category-strip.tsx), `handleSelectCategory` trên trang chủ và [danh sách phân trang](../../../../frontend/src/features/home/components/all-restaurants-infinite.tsx). |
| Quán từng đặt thiếu trong nhóm đặt lại | Trang chủ đối chiếu mã quán trong lịch sử với tập quán đã tải. Khi chọn đặt lại, kiểm tra [cách thay giỏ](advanced-cart.md). |

## Danh mục và gợi ý

[Trang thực đơn](../../../../frontend/src/app/menu/page.tsx) đọc tham số URL, lấy danh mục và nhãn, rồi tải kết quả đầu tiên qua [client tìm kiếm](../../../../frontend/src/features/search/api/search-api.ts). Client đổi các bộ lọc thành truy vấn và [chuẩn hóa kết quả](../../../../frontend/src/features/search/utils/menu-catalog.utils.ts) trước khi chuyển cho [danh sách phân trang](../../../../frontend/src/features/menu/components/menu-catalog-feed/menu-catalog-feed.tsx).

- Gợi ý dùng từ khóa đã bỏ khoảng trắng hai đầu. Hàm `getSearchSuggestions` trả các danh sách rỗng nếu từ khóa ngắn hơn hai ký tự. [Hook truy vấn](../../../../frontend/src/features/search/hooks/use-search.ts) truyền tín hiệu hủy vào lời gọi.
- Kết quả phân trang theo nhóm quán. Kiểm tra `isFallback`, thông báo và số trang từ [Search](../../services/search-service.md) khi kết quả không đầy đủ. [Lịch sử tìm kiếm](../../../../frontend/src/features/search/hooks/use-search-history.ts) lưu những truy vấn trước đó, tách biệt với lịch sử đặt đơn.

[Kiểm thử nhóm quán](../../../../frontend/src/features/home/tests/home-feed.test.ts) · [Danh mục món](../../../../frontend/src/features/search/tests/menu-catalog.test.ts) · [Trạng thái tải](../../../../frontend/src/features/search/tests/search-bar-loading.test.ts) · [Lịch sử tìm kiếm](../../../../frontend/src/features/search/tests/search-history.test.ts)
