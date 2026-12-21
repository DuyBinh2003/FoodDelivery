---
name: documentation-policy
description: Quy chuẩn và hướng dẫn bắt buộc cho AI Agents khi viết, cập nhật và tổ chức tài liệu (docs) trong dự án Food Delivery. Bao gồm cây phân cấp docs, quy tắc phân loại thư mục, quy ước đặt tên file, bộ template chuẩn (Service, Architecture, Feature, Frontend), chuẩn format Markdown/Mermaid/API/DB, và pre-flight checklist.
---

# Tài liệu FoodDelivery

Đọc [bản đồ](../../../docs/README.md) và [quy trình](../../agents/orchestrator.md). Duy trì kiến thức dùng lâu dài trong Git. Kế hoạch, việc dang dở và sai lệch triển khai thuộc issue. Không tạo tài liệu cho mỗi lần sửa, không chép tiến độ vào README.

## Chọn nơi cập nhật

| Người đọc cần biết | Nơi đặt |
| --- | --- |
| Ai làm gì, khi nào, kết quả và ngoại lệ | `docs/business/<domain>/` |
| Ý nghĩa thuật ngữ liên nghiệp vụ | `docs/business/glossary.md` |
| Trách nhiệm service, API, sự kiện và dữ liệu sở hữu | `docs/engineering/services/` |
| Kiến trúc liên service và quy ước dữ liệu | `docs/engineering/architecture/` và `docs/engineering/database/` |
| Pattern giao diện và cách kiểm thử | `docs/engineering/frontend/` và `docs/engineering/testing/` |
| Chạy cục bộ, triển khai, chẩn đoán | `docs/operations/` |

Tìm bài hiện có theo nghiệp vụ trước. Một quy tắc có một nơi giải thích, các nơi khác liên kết tới đó. Chỉ tách nhánh khi người đọc cần tra cứu độc lập. Dùng tên file kebab-case, tiếng Việt rõ ràng và liên kết tương đối hoạt động trên GitHub.

## Mẫu bài nghiệp vụ

1. Tiêu đề theo công việc của người đọc. Tóm tắt mục đích, vai trò và điều kiện bắt đầu.
2. Luồng chính theo thứ tự, kết quả mỗi bước và liên kết sang bước kế tiếp. Dùng Mermaid cho sơ đồ, có `autonumber` khi dùng sequence.
3. Quy tắc **đã duyệt**, ví dụ, ngoại lệ và tiêu chí nghiệm thu quan sát được. Chỉ dùng quyết định được xác nhận trong trao đổi, issue hoặc PR. Không suy ra chính sách từ code, kế hoạch cũ hay nhãn hoàn thành. Gom điểm chưa rõ theo nghiệp vụ để xin duyệt. Theo dõi sai lệch triển khai trong issue.
4. Kết thúc bằng **Dành cho dev** với link trực tiếp tới service, code và test liên quan. Tránh DTO, tên bảng và thuật toán trong phần dành cho BA.

## Mẫu kỹ thuật và vận hành

- Service ghi ranh giới, ứng dụng gọi, cổng, sự kiện phát và nhận, hành vi khi lỗi và đường dẫn kiểm chứng. API dùng bảng method, URL, guard, input, output và mã phản hồi. Schema dùng bảng tên, kiểu, khóa và ràng buộc theo [quy chuẩn dữ liệu](../database-schema-policy/SKILL.md). Liên kết ngược đến nghiệp vụ.
- Kiến trúc ghi bối cảnh, sơ đồ Mermaid, luồng dữ liệu, quyết định và đánh đổi. Vận hành ghi điều kiện, lệnh theo đúng thư mục, dấu hiệu thành công và cách xử lý lỗi. Không đưa bí mật vào ví dụ.
- Thay đổi API, schema, event, nghiệp vụ hoặc quy trình chạy phải đi cùng tài liệu liên quan trong cùng thay đổi.

## Kiểm tra trước khi bàn giao

- Cập nhật đúng mục lục và liên kết chéo bị ảnh hưởng. README gốc chỉ có giới thiệu, chạy nhanh và một lối vào tài liệu.
- Từ bản đồ đến bài nghiệp vụ tối đa ba lần điều hướng. Kiểm tra cả chiều ngược lại, link tương đối, tệp nguồn và header test. Không dùng đường dẫn máy cá nhân.
- Với nhóm cũ, tìm mọi tham chiếu, chuyển kiến thức đã duyệt, cập nhật nơi dẫn tới nó và kiểm tra trước khi gỡ. Giữ lịch sử trong Git. Không chuyển cả kho kế hoạch thành các bài nghiệp vụ.
