# Dịch vụ và API

[Kiến trúc](../architecture/README.md) · [Luồng tích hợp](../flows/README.md) · [Bản đồ tài liệu](../../README.md)

Trình duyệt qua NGINX ở cổng **8080**. Cổng frontend trực tiếp là **3000**. Đối chiếu [Docker Compose](../../../docker-compose.yml) và [định tuyến](../../../gateway/conf.d/routes.conf) khi thay đổi cấu hình.

| Dịch vụ | Cổng Compose | Nghiệp vụ | Điểm vào code |
| --- | ---: | --- | --- |
| [user-service](./user-service.md) | 4001 | [Tài khoản, đối tác](../../business/account/partners.md) · [Hồ sơ, địa chỉ](../../business/account/README.md) · [Điểm](../../business/promotions/loyalty.md) | [Module](../../../backend/apps/user-service/src/app.module.ts) |
| [admin-service](./admin-service.md) | 4002 | [Quản trị](../../business/administration/README.md) · [Khiếu nại](../../business/customer-support/README.md) | [Module](../../../backend/apps/admin-service/src/app.module.ts) |
| [restaurant-service](./restaurant-service.md) | 4003 | [Nhà hàng và thực đơn](../../business/restaurant/README.md) | [Module](../../../backend/apps/restaurant-service/src/app.module.ts) |
| [order-service](./order-service.md) | 4004 | [Đơn](../../business/ordering/README.md) · [Lịch sử](../../business/ordering/history.md) · [Ưu đãi](../../business/promotions/README.md) | [Module](../../../backend/apps/order-service/src/app.module.ts) |
| [delivery-service](./driver-service.md) | 4005 | [Điều phối và theo dõi](../../business/delivery/README.md) | [Module](../../../backend/apps/delivery-service/src/app.module.ts) |
| [search-service](./search-service.md) | 4006 | [Tìm quán, tìm món](../../business/ordering/cart.md) | [Module](../../../backend/apps/search-service/src/app.module.ts) |
| [payment-service](./payment-service.md) | 4007 | [Thanh toán và sổ cái](../../business/payment/README.md) · [Rút tiền](../../business/payment/withdrawals.md) | [Module](../../../backend/apps/payment-service/src/app.module.ts) |
| [ai-service](./ai-service.md) | 5001 | [Trợ lý](../../business/ai-assistant/README.md) | [Module](../../../backend/apps/ai-service/src/app.module.ts) |
| [ai-python](../../../ai-python/README.md) | 5002 | [Trợ lý](../../business/ai-assistant/README.md) | [FastAPI](../../../ai-python/main.py) |
