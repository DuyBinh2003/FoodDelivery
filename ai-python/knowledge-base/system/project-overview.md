# Tổng Quan Dự Án & Kiến Trúc Hệ Thống FoodDelivery

## 1. Giới Thiệu Chung
**FoodDelivery** là nền tảng giao đồ ăn và điều phối logistics trực tuyến quy mô doanh nghiệp (tương tự GrabFood, ShopeeFood), được thiết kế theo kiến trúc **Microservices độc lập** kết hợp **Event-Driven Architecture**.

Hệ thống phục vụ liền mạch **4 nhóm người dùng chính** cùng Trợ lý ảo AI:
1. **Khách hàng (Customer):** Tìm kiếm món ăn/nhà hàng thông minh, giỏ hàng chống lệch giá (Price Lock), đặt đơn chịu tải cao, thanh toán đa kênh, tích điểm thưởng Loyalty, theo dõi tài xế GPS thời gian thực và chat với FoodBot AI.
2. **Đối tác Nhà hàng (Merchant / Partner):** Màn hình bếp KDS tiếp nhận đơn realtime, quản lý thực đơn đa tầng (danh mục, tags, options/modifiers), thiết lập khung giờ mở cửa tự động và đối soát doanh thu.
3. **Đối tác Tài xế (Driver):** Nhận cuốc tự động trong bán kính 5km qua Redis Geospatial, định tuyến đường phố turn-by-turn (OSRM), xác thực bằng chứng giao hàng 2 chặng (POD) bằng ảnh chụp và quản lý ví/rút tiền ngân hàng.
4. **Quản trị viên (Admin):** Giám sát KPI tài chính, xét duyệt hồ sơ đối tác (KYC), xử lý khiếu nại đơn hàng (CS Portal) và cấu hình hệ thống.
5. **Trợ lý AI (FoodBot):** Chatbot hỗ trợ 24/7 sử dụng kiến trúc **CRAG (Corrective RAG)** kết hợp Google Gemini, LangGraph, pgvector và Elasticsearch.

## 2. Kiến Trúc 8 Microservices & Cổng API Gateway
Toàn bộ lưu lượng từ Frontend (Next.js App `:3000`) đi qua **Unified NGINX API Gateway (`:8080`)** tới **8 microservices** biệt lập:
- **User Service (`:4001`, `schema_user`):** Xác thực JWT + Refresh Token Rotation (RTR), hồ sơ người dùng, sổ địa chỉ và điểm thưởng Loyalty.
- **Admin Service (`:4002`, `schema_admin`):** Xét duyệt KYC, xử lý tranh chấp/khiếu nại đơn hàng, cấu hình hệ thống và thống kê tài chính.
- **Restaurant Service (`:4003`, `schema_restaurant`):** Quản lý nhà hàng, thực đơn món ăn, danh mục, tags, tùy chọn món và khung giờ đóng/mở cửa.
- **Order Service (`:4004`, `schema_order`):** Máy trạng thái đơn hàng, Saga điều phối giao dịch phân tán, Transactional Outbox, Price Lock và Voucher đa tầng.
- **Delivery Service (`:4005`, `schema_delivery`):** Thu thập vị trí GPS tài xế, ghép cuốc tự động, giao tiếp WebSocket Socket.IO realtime và chat đơn hàng.
- **Search Service (`:4006`):** Mô hình đọc CQRS trên Elasticsearch (tìm kiếm món ăn & nhà hàng tiếng Việt), tích hợp Circuit Breaker chống sập dây chuyền.
- **Payment Service (`:4007`, `schema_payment`):** Sổ cái kế toán kép (Double-Entry Ledger), ví điện tử nội bộ FoodPay, cổng thanh toán (VNPay/MoMo webhook) và rút tiền đối tác.
- **AI Chat Service (`:5001`, `schema_ai`) + AI Python Core (`:5002`):** NestJS orchestrator quản lý phiên chat, rate-limit, lịch sử hội thoại và gọi sang Python FastAPI + LangGraph CRAG.

## 3. Công Nghệ Lõi (Tech Stack)
- **Backend:** NestJS 12, TypeScript (Strict Mode), TypeORM, Socket.IO + Redis Adapter.
- **Frontend:** Next.js 16 (App Router), React, Tailwind CSS, Zustand, TanStack Query, Leaflet Map.
- **AI Core:** Python 3.11, FastAPI, LangGraph, LangChain, Google Gemini (`gemini-3.5-flash`, `gemini-3.1-flash-lite`, `gemini-embedding-001`), OpenAI GPT-4o (fallback).
- **Cơ sở dữ liệu & Hạ tầng:** PostgreSQL 15 + `pgvector` (Schema-per-Service), Redis 7, Elasticsearch 8, AWS LocalStack (SNS, SQS, S3), NGINX Gateway và Docker Compose.
