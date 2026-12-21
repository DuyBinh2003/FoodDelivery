# FoodDelivery · Quy tắc làm việc

## Từ yêu cầu đến nghiệm thu

1. Đọc [README](README.md), [bản đồ nghiệp vụ](docs/README.md), quy tắc liên quan và code. Tìm issue mở theo nghiệp vụ trước khi lập kế hoạch. Dùng **một issue đang mở cho mỗi nghiệp vụ có việc**, kể cả khi nhiều agent tham gia. Không tạo file plan theo task, không đưa tiến độ vào README.
2. [Planner](.agents/agents/planner.md) lập hoặc cập nhật checklist chung theo [mẫu issue](.github/ISSUE_TEMPLATE/business-change.md). Người dùng duyệt trong chat hoặc issue trước khi triển khai. Giữ hiệu lực các phần đã duyệt. Khi phạm vi đổi, chỉ xin duyệt phần thay đổi.
3. [Orchestrator](.agents/agents/orchestrator.md) điều phối [Coder](.agents/agents/coder.md), [Tester](.agents/agents/tester.md) và [Reviewer](.agents/agents/reviewer.md) độc lập. Bàn giao cùng số issue, phạm vi được duyệt, các mục còn mở và bằng chứng. Chỉ ghi lên GitHub khi đã được phép. Nếu không thể đồng bộ, giữ checklist trong chat và báo rõ trạng thái.
4. Với mỗi ứng dụng bị tác động, chạy tuần tự `npm run lint` (không cảnh báo hoặc lỗi), `npx tsc --noEmit`, `npm test` (tất cả đạt), `npm run build`. Khi thất bại hoặc reviewer yêu cầu sửa, quay lại Coder, kiểm tra lại và review, tối đa ba vòng. Nếu vẫn lỗi, báo bằng chứng và giữ mục chưa xong.
5. Reviewer chỉ đọc. Sau khi đạt, đồng bộ các tài liệu và liên kết bị ảnh hưởng, kiểm tra lại và chỉ đóng issue khi hoàn tất toàn bộ phạm vi. Với thay đổi chỉ gồm tài liệu, kiểm tra đường dẫn, quy tắc, điều hướng và tham chiếu từ test. Ghi chính xác những kiểm tra đã chạy.

## Tài liệu và truy xuất

- [Nghiệp vụ](docs/README.md) chỉ trình bày chính sách đã duyệt. Xác nhận từ trao đổi, issue hoặc PR. Mã nguồn và nhãn hoàn thành không tự xác lập chính sách. Gom mâu thuẫn theo nghiệp vụ để người dùng quyết định. Theo dõi sai lệch triển khai trong issue.
- Mỗi quy tắc có một nơi diễn giải. Bài nghiệp vụ kết thúc bằng mục **Dành cho dev** dẫn đến tài liệu kỹ thuật, code và test. Header test trỏ tới tài liệu hiện hành. Giữ đường dẫn cũ cho tới khi chuyển đổi và kiểm chứng xong từng nhóm.
- Duy trì kiến thức lâu dài trong `docs/business/`, `docs/engineering/` và `docs/operations/`. Lưu kế hoạch và checklist trên issue, kết quả review trong PR, lịch sử trong Git.

## Quy chuẩn bắt buộc

- Mọi task đọc [chính sách chung](.agents/skills/general-project-policy/SKILL.md) và [đặt tên](.agents/skills/naming-convention-policy/SKILL.md). TypeScript strict, cấm `any`, dùng alias `@/`, cấm dữ liệu giả, fallback ngầm và nuốt lỗi. Ghi log và bảo toàn nguyên nhân bằng `{ cause: error }`.
- Database theo [chính sách schema](.agents/skills/database-schema-policy/SKILL.md), schema theo service, UUID và tiền tố `m_` hoặc `t_`.
- Backend theo [NestJS](.agents/skills/nestjs-patterns/SKILL.md). Controller mỏng, DTO được kiểm tra, nghiệp vụ nằm trong use case.
- Frontend theo [Next.js](.agents/skills/nextjs-patterns/SKILL.md), [UI/UX](.agents/skills/ui-ux-pro-max/SKILL.md) và [thiết kế](.agents/skills/design-taste-frontend/SKILL.md). Phân biệt trang nội dung với màn hình thao tác.
- Đọc [quy chuẩn tài liệu](.agents/skills/documentation-policy/SKILL.md) khi viết, sửa hoặc di chuyển docs. Dùng Mermaid cho sơ đồ luồng.
- Đọc [quy chuẩn kiểm thử](.agents/skills/testing-policy/SKILL.md) khi thay đổi hoặc kiểm thử nghiệp vụ. Mọi use case cần Vitest ba nhánh, có header truy xuất. Đặt tại `backend/apps/<service>/src/modules/<module>/tests/` hoặc `frontend/src/features/<module>/tests/`.
