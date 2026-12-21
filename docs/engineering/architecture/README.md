# Kiến trúc hệ thống

[Bản đồ kỹ thuật](../README.md) · [Cổng và service](../services/README.md)

| Câu hỏi | Tài liệu |
| --- | --- |
| Thành phần nào xử lý yêu cầu? | [Tổng quan hệ thống](system-architecture.md) · [Ranh giới dịch vụ](microservices-design.md) |
| Client kết nối tới đâu? | [Gateway và frontend](frontend-backend-connection.md) |
| Đơn được xử lý và lưu khi nào? | [Luồng xử lý bất đồng bộ](async-order-processing-flow.md) · [Chiến lược schema](../database/database-schema-strategy.md) |
| Làm sao thông báo kết quả đăng ký? | [Đăng ký và thông báo thời gian thực](realtime-registration-flow.md) |
| Tra cứu món và quán hoạt động thế nào? | [Elasticsearch](elasticsearch.md) |
| Lỗi đi từ service tới giao diện thế nào? | [Xử lý lỗi](error-handling.md) |
