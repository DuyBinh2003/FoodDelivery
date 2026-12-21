# Search Service · Tìm quán và món

[Tìm và chọn món](../../business/ordering/cart.md) · [Trang chủ và thực đơn](../flows/customer/homepage-revamp.md) · [Danh mục dịch vụ](README.md)

Search chạy ở cổng **4006** trong Compose. [Gateway](../../../gateway/conf.d/routes.conf) chuyển `/api/search` tới [controller](../../../backend/apps/search-service/src/modules/search/search.controller.ts). [Restaurant](restaurant-service.md) sở hữu thực đơn, giờ bán và tình trạng quán. Search lưu bản sao để truy vấn, nên cần kiểm tra nguồn khi kết quả tìm kiếm khác với màn hình quán.

## Dữ liệu được đọc ở đâu?

```mermaid
flowchart LR
  UI[Trang thực đơn] --> S[Search]
  S -->|Tìm món theo nhóm quán| E[(Elasticsearch)]
  S -->|Đọc danh mục, nhãn hoặc truy vấn dự phòng| R[Restaurant]
  R -->|Đồng bộ quán và món qua HTTP| I[Bộ lập chỉ mục của Search]
  I --> E
```

- [ElasticsearchRepository](../../../backend/apps/search-service/src/modules/search/repositories/elasticsearch.repository.ts) định nghĩa hai chỉ mục. `restaurants` chứa tên, tọa độ, danh mục, điểm, trạng thái hoạt động và thông tin khuyến mãi của quán. `menu_items` chứa mã quán, tên món, giá, tình trạng bán, nhãn và thông tin quán dùng khi gom nhóm. Tên dùng `vi_analyzer` và trường con `autocomplete`. Các tùy chọn món được lưu nhưng không lập chỉ mục riêng.
- Khi khởi động, `syncFromRestaurantServiceIfEmpty` gọi đồng bộ nếu ít nhất một chỉ mục có số bản ghi bằng 0. [Đồng bộ toàn bộ](../../../backend/apps/search-service/src/modules/search/usecases/sync-restaurant-index.usecase.ts) đọc `/restaurants` rồi đọc món của từng quán. `synced` đếm số quán. Cần kiểm tra cả món theo mã vì một lần tải thực đơn có thể thất bại.
- [RestaurantSubscriber](../../../backend/apps/search-service/src/modules/search/restaurant.subscriber.ts) chưa xử lý sự kiện. Có đường cập nhật từng bản ghi qua HTTP, nhưng riêng sự tồn tại của đường này chưa chứng minh mọi lần đổi giá hoặc tắt món đều được chuyển ngay sang Search.

## Đường dẫn bên trong dịch vụ

Các đường dẫn dưới đây theo sau `/search`. Controller không khai báo guard cho các handler này. Mã thành công theo mặc định NestJS. Đối chiếu riêng [DTO truy vấn](../../../backend/apps/search-service/src/modules/search/dto/search-query.dto.ts) và [DTO cập nhật](../../../backend/apps/search-service/src/modules/search/dto/projection.dto.ts).

| Method | Đường dẫn | Đầu vào | Kết quả | HTTP |
| --- | --- | --- | --- | --- |
| GET | `/suggestions` | Từ khóa và tọa độ nếu có | Từ gợi ý, món, quán | 200, 400 |
| GET | `/menu/paginated` | Bộ lọc, trang và giới hạn 1–30 | `sections`, `pagination`, `isFallback` | 200, 400 |
| GET | `/menu` | Bộ lọc | Nhóm món theo quán | 200, 400 |
| GET | `/restaurants` | Bộ lọc | Quán từ Elasticsearch | 200, 400 |
| GET | `/discover/restaurants` | Query chuyển tiếp | JSON đọc trực tiếp từ Restaurant | 200, 503 nếu thiếu URL |
| GET | `/categories`, `/tags` | Không | Danh mục hoặc nhãn | 200 |
| POST | `/sync` | Không | Số quán đã ghi, có thể kèm `error` | 201 |
| PATCH | `/internal/restaurants/:id/rating` | Mã quán, `rating` | Mã quán và điểm | 200 |
| PATCH | `/internal/search/projection/menu-items/:id` | Mã món và các trường cập nhật | Mã và dữ liệu gửi cập nhật | 200 |
| PATCH | `/internal/search/projection/restaurants/:id` | Mã quán và các trường cập nhật | Mã và dữ liệu gửi cập nhật | 200 |

## Đọc kết quả khi gặp lỗi

[SearchMenuUseCase](../../../backend/apps/search-service/src/modules/search/usecases/search-menu.usecase.ts) phân trang theo quán. Khi truy vấn phân trang Elasticsearch lỗi, [SearchReadRepository](../../../backend/apps/search-service/src/modules/search/repositories/search.read.repository.ts) gọi Restaurant để lấy trang quán và các món tương ứng. Kết quả có thể chứa dữ liệu thật cùng `isFallback: true`.

Khi circuit breaker trả kết quả dự phòng, `/menu/paginated` trả danh sách rỗng kèm cờ và thông báo. Hai đường cũ `/menu` và `/restaurants` có dữ liệu mẫu đặt sẵn trong controller. Trước khi kết luận quán đang bán, kiểm tra `isFallback`, `circuitStatus` và dữ liệu từ Restaurant.

[Kiểm thử tìm kiếm](../../../backend/apps/search-service/src/modules/search/tests/smart-search.spec.ts) · [Phân trang và chỉ mục món](../../../backend/apps/search-service/src/modules/search/tests/menu-pagination-and-dish-projection.spec.ts) · [Cập nhật từng bản ghi](../../../backend/apps/search-service/src/modules/search/tests/cqrs-projection.spec.ts) · [Hiển thị khi dịch vụ suy giảm](../../../frontend/src/features/search/tests/circuit-breaker-degradation.test.ts)
