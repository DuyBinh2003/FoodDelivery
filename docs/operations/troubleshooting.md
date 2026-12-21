# Xử lý sự cố cục bộ

[Thiết lập ban đầu](local-development.md) · [Cổng dịch vụ](../engineering/services/README.md) · [Triển khai](deployment.md)

Chạy lệnh tại gốc repo. Chọn dòng đầu tiên khớp triệu chứng và kiểm tra lại sau mỗi thay đổi.

| Triệu chứng | Kiểm tra | Bước tiếp theo |
| --- | --- | --- |
| Compose báo thiếu biến hoặc file | `docker compose config --quiet` | Kiểm tra ba file cấu hình trong hướng dẫn thiết lập. Không ghi đè file đang dùng. |
| Không mở được giao diện | `docker compose ps` | Mở cổng 8080 và kiểm tra `docker compose logs --tail 60 api-gateway frontend`. |
| Giao diện mở nhưng API trả 502 | [Đường dẫn qua gateway](../../gateway/conf.d/routes.conf) | Xác định service đích rồi kiểm tra log, ví dụ `docker compose logs --tail 60 order-service`. |
| Migration không kết nối được | `docker compose logs --tail 40 db` | Xác nhận database đã sẵn sàng, đúng cổng và đúng địa chỉ dành cho host. |
| Hàng đợi hay lưu ảnh không hoạt động | `docker compose logs --tail 60 localstack` | Đối chiếu [khởi tạo tài nguyên](../../scripts/localstack-init.sh) với cấu hình dev. |
| Trợ lý không phản hồi | `docker compose logs --tail 60 ai-service ai-python` | Kiểm tra cả hai dịch vụ và [cấu hình AI](../../ai-python/README.md). |

Khi cần hỗ trợ, ghi thao tác tái hiện, thời điểm, dịch vụ và mã truy vết nếu có. Che thông tin cá nhân và khóa truy cập trước khi chia sẻ log.
