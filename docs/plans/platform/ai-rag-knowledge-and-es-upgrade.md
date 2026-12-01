# `[COMPLETED]` Kế Hoạch Nâng Cấp RAG Flow, Knowledge Base & Elasticsearch Retriever

- **Mã Task:** `ai-rag-knowledge-and-es-upgrade`
- **Miền:** `platform` (`ai-python`)
- **Trạng thái:** `[COMPLETED]`

---

## 1. Bối Cảnh & Vấn Đề Cần Giải Quyết

Qua kiểm tra thực tế luồng RAG trên `fd_ai_python`, PostgreSQL (`schema_ai.m_knowledge_chunks`) và Elasticsearch:

1. **Câu hỏi về dự án bị phân loại thành `GENERAL_CHITCHAT`:**
   - [intent_classifier.py](file:///d:/code/FoodDelivery/ai-python/app/graph/nodes/intent_classifier.py) chưa có intent cho câu hỏi về thông tin dự án / hệ thống FoodDelivery.
   - Khi rơi vào `GENERAL_CHITCHAT`, [retriever.py](file:///d:/code/FoodDelivery/ai-python/app/graph/nodes/retriever.py) bỏ qua bước retrieve (`docs_count=0`), khiến model phải trả lời *"chưa được cung cấp / chưa có đủ dữ liệu"*.
2. **Knowledge Base quá mỏng (`4 chunks`):**
   - `ai-python/knowledge-base/` mới chỉ có 4 file FAQ/Policy ngắn, chưa có tài liệu tổng quan dự án, kiến trúc 8 microservices, vai trò các cổng (Customer, Driver, Partner, Admin) và hướng dẫn sử dụng.
3. **Ngưỡng `RAG_SIMILARITY_THRESHOLD=0.75` quá khắt khe:**
   - Khi câu hỏi diễn đạt tự nhiên khác văn phong tài liệu gốc, `PgVectorRetriever` lọc bỏ toàn bộ kết quả có similarity `< 0.75`, khiến `grade_documents_node` không có tài liệu để đánh giá.
4. **Lệch schema trong `ElasticsearchRetriever`:**
   - `ElasticsearchRetriever` hiện chỉ tìm trên `index="restaurants*"` với các field không tồn tại (`description`, `cuisine`, `items.name`) và bỏ qua hoàn toàn index **`menu_items`** (1.600 món ăn).
   - Khi có `user_location`, `bool` query có `filter` + `should` nhưng thiếu `minimum_should_match: 1` khiến `should` mất tác dụng lọc từ khóa.

---

## 2. Phạm Vi Nâng Cấp Chi Tiết

### 2.1. Làm Giàu Knowledge Base (`ai-python/knowledge-base/`)
- Tạo thêm tài liệu trong `ai-python/knowledge-base/faq/` (hoặc `system/`):
  - `project-overview.md`: Giới thiệu tổng quan nền tảng **FoodDelivery**, 4 nhóm người dùng (Customer, Merchant/Partner, Driver, Admin), kiến trúc 8 microservices (User, Admin, Restaurant, Order, Delivery, Search, Payment, AI Chat), công nghệ lõi (NestJS, Next.js, PostgreSQL + pgvector, Redis, Elasticsearch, AWS LocalStack SNS/SQS/S3, FastAPI + LangGraph + Gemini) và các tính năng nổi bật (Sổ cái kép, Voucher đa tầng, Định vị GPS realtime, CRAG AI Chatbox).
- Cập nhật [embedder.py](file:///d:/code/FoodDelivery/ai-python/app/knowledge/embedder.py) hỗ trợ `source_type` chuẩn (`SYSTEM` / `FAQ` / `POLICY`) theo thư mục và chạy re-embed vào `schema_ai.m_knowledge_chunks`.

### 2.2. Nâng Cấp Intent & Retriever Flow (`ai-python/app/graph/`)
- **`ai-python/app/graph/nodes/intent_classifier.py`**:
  - Bổ sung intent **`SYSTEM_INFO`**: Câu hỏi về dự án FoodDelivery, kiến trúc hệ thống, công nghệ sử dụng, tính năng cho khách hàng/tài xế/nhà hàng/admin, hướng dẫn sử dụng.
- **`ai-python/app/graph/nodes/retriever.py`**:
  - Với `intent == "SYSTEM_INFO"`, gọi `pg_retriever.retrieve(question)` để lấy context từ `schema_ai.m_knowledge_chunks`.
  - Đồng thời điều chỉnh mặc định `RAG_SIMILARITY_THRESHOLD` trong `ai-python/.env` và `pgvector_retriever.py` xuống **`0.55`** để tăng recall, nhường bước lọc chất lượng cho `grade_documents_node`.
- **`ai-python/app/prompts/system_prompt.py`**:
  - Bổ sung vai trò giải đáp thông tin về nền tảng/dự án FoodDelivery dựa trên `[CONTEXT]`.

### 2.3. Chuẩn Hóa `ElasticsearchRetriever` (`ai-python/app/retrievers/elasticsearch_retriever.py`)
- Tìm kiếm đồng thời trên cả 2 index thực tế:
  - **`menu_items`**: Tìm theo `name^3`, `description^2`, `category_name^2`, `tags^2`, `restaurant_name`; lọc `is_available: true` và `geo_distance` (nếu có `user_location`); format đầy đủ tên món, giá (`price` / `original_price`), danh mục, tags, tên nhà hàng, địa chỉ, đánh giá.
  - **`restaurants`**: Tìm theo `name^3`, `categories^2`, `tags^2`, `address`; lọc `is_active: true` và `geo_distance` (nếu có `user_location`).
- Đặt `"minimum_should_match": 1` khi có `should` kết hợp `filter` (hoặc fallback `match_all` theo `rating` nếu query mang tính gợi ý chung không khớp từ khóa cụ thể).

---

## 3. Kịch Bản Kiểm Thử 3 Nhánh (Test Scenarios)

### Nhánh 1: Happy Path
- **TC-HP-01:** Hỏi *"Dự án FoodDelivery có những dịch vụ và tính năng gì?"* $\rightarrow$ `classify_intent` trả về `SYSTEM_INFO`, `retrieve` lấy được chunks từ `project-overview.md`, `generate` trả lời đầy đủ, chính xác.
- **TC-HP-02:** Hỏi *"Gợi ý món phở bò ngon gần đây"* $\rightarrow$ `ElasticsearchRetriever` truy vấn được món từ `menu_items` và quán từ `restaurants` đúng schema thực tế.

### Nhánh 2: Edge Cases
- **TC-EC-01:** Câu hỏi xã giao thuần túy (*"Xin chào bạn"*) vẫn vào `GENERAL_CHITCHAT`, không tốn truy vấn pgvector/ES.
- **TC-EC-02:** Câu hỏi gợi ý món ăn khi `user_location` là `None` hoặc không khớp từ khóa chính xác $\rightarrow$ `ElasticsearchRetriever` vẫn trả về gợi ý hợp lệ theo `rating` mà không crash.

### Nhánh 3: Error / Rejection Flow
- **TC-ER-01:** Câu hỏi ngoài phạm vi (*"Viết code giải phương trình bậc 2"*) vào `OUT_OF_SCOPE` và từ chối lịch sự theo quy tắc.
- **TC-ER-02:** Elasticsearch tạm mất kết nối $\rightarrow$ `ElasticsearchRetriever` log cảnh báo và trả về `[]` an toàn, không làm sập pipeline.

---

## 4. Cổng Kiểm Soát & Nghiệm Thu
- Kiểm tra Python compile/syntax (`py_compile` trong container `fd_ai_python`).
- Rebuild `fd_ai_python`, chạy `POST http://localhost:5002/internal/rag/embed` để nạp knowledge base mới vào PostgreSQL (`schema_ai.m_knowledge_chunks`).
- Kiểm tra log `crag_node_completed` trên `fd_ai_python` với câu hỏi về dự án và câu hỏi gợi ý món ăn.
