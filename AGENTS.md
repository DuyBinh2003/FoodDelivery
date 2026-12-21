# FoodDelivery · Quy tắc làm việc

## Điều phối trong Codex

Phiên chính là Orchestrator. [Cấu hình dự án](.codex/config.toml) đặt mặc định cho phiên chính. Gọi đúng vai trò trong `.codex/agents/` để dùng model và mức suy luận của từng vai trò. Đọc [quy chuẩn chung](.agents/skills/general-project-policy/SKILL.md) và [đặt tên](.agents/skills/naming-convention-policy/SKILL.md) trước khi làm việc.

Orchestrator giữ một checklist chung. Khi bàn giao, nêu yêu cầu đã duyệt, số issue nếu có, tệp liên quan, phạm vi được sửa, việc chưa xong và cách kiểm chứng. Không giao cùng một phần chỉnh sửa cho nhiều agent. Reviewer độc lập với Coder và Tester.

## Từ yêu cầu đến nghiệm thu

1. Đọc [README](README.md), [bản đồ nghiệp vụ](docs/README.md), quy tắc liên quan và code. Tìm issue mở theo nghiệp vụ trước khi lập kế hoạch. Dùng **một issue đang mở cho mỗi nghiệp vụ có việc**, kể cả khi nhiều agent tham gia. Không tạo file plan theo task, không đưa tiến độ vào README.
2. [Planner](.codex/agents/planner.toml) lập hoặc cập nhật checklist chung theo [mẫu issue](.github/ISSUE_TEMPLATE/business-change.md). Người dùng duyệt trong chat hoặc issue trước khi triển khai. Giữ hiệu lực các phần đã duyệt. Khi phạm vi đổi, chỉ xin duyệt phần thay đổi.
3. Orchestrator điều phối [Coder](.codex/agents/coder.toml), [Tester](.codex/agents/tester.toml) và [Reviewer](.codex/agents/reviewer.toml) độc lập. Chỉ ghi lên GitHub khi đã được phép. Nếu không thể đồng bộ, giữ checklist trong chat và báo rõ trạng thái.
4. Với mỗi ứng dụng bị tác động, chạy tuần tự `npm run lint` (không cảnh báo hoặc lỗi), `npm run typecheck`, `npm test` (tất cả đạt), `npm run build`. Khi thất bại hoặc reviewer yêu cầu sửa, quay lại Coder, kiểm tra lại và review, tối đa ba vòng. Nếu vẫn lỗi, báo bằng chứng và giữ mục chưa xong.
5. Reviewer chỉ đọc. Sau khi đạt, đồng bộ các tài liệu và liên kết bị ảnh hưởng, kiểm tra lại và chỉ đóng issue khi hoàn tất toàn bộ phạm vi. Với thay đổi chỉ gồm tài liệu, kiểm tra đường dẫn, quy tắc, điều hướng và tham chiếu từ test. Ghi chính xác những kiểm tra đã chạy.

## Tiếp tục công việc qua nhiều phiên

- Trước khi lập kế hoạch, tra cả tên gọi khác của nghiệp vụ, PR và thảo luận liên quan. Nếu nhiều issue đang mở trùng nhau, đề xuất một issue chính và giữ các mục chưa hoàn tất. Không tự đóng issue trùng. Lỗi truy cập hay kết quả thiếu trang chưa đủ để kết luận không có issue.
- Trước khi ghi, đọc lại bản mới nhất. Hợp nhất theo từng mục, giữ thay đổi của người khác. Khi thay thế một mục, ghi lý do và mục kế nhiệm. Nếu xung đột, dừng riêng phần đó và báo lại.
- Theo dõi phản hồi kiểm thử và review trên cùng checklist. Đọc lại các mục còn mở trước khi đóng. PR chỉ hoàn tất một phần dùng `Refs #…`. Chỉ đồng bộ nội dung đã được phép chia sẻ.

## Tài liệu và truy xuất

- [Nghiệp vụ](docs/README.md) chỉ trình bày chính sách đã duyệt. Xác nhận từ trao đổi, issue hoặc PR. Mã nguồn và nhãn hoàn thành không tự xác lập chính sách. Gom mâu thuẫn theo nghiệp vụ để người dùng quyết định. Theo dõi sai lệch triển khai trong issue.
- Mỗi quy tắc có một nơi diễn giải. Bài nghiệp vụ kết thúc bằng mục **Dành cho dev** dẫn đến tài liệu kỹ thuật, code và test. Header test trỏ tới tài liệu hiện hành. Giữ đường dẫn cũ cho tới khi chuyển đổi và kiểm chứng xong từng nhóm.
- Duy trì kiến thức lâu dài trong `docs/business/`, `docs/engineering/` và `docs/operations/`. Lưu kế hoạch và checklist trên issue, kết quả review trong PR, lịch sử trong Git.

## Quy chuẩn bắt buộc

- TypeScript strict, cấm `any`, dùng alias `@/`, cấm dữ liệu giả, fallback ngầm và nuốt lỗi. Ghi log và bảo toàn nguyên nhân bằng `{ cause: error }`.
- Database theo [chính sách schema](.agents/skills/database-schema-policy/SKILL.md), schema theo service, UUID và tiền tố `m_` hoặc `t_`.
- Backend theo [NestJS](.agents/skills/nestjs-patterns/SKILL.md). Controller mỏng, DTO được kiểm tra, nghiệp vụ nằm trong use case.
- Frontend theo [Next.js](.agents/skills/nextjs-patterns/SKILL.md), [UI/UX](.agents/skills/ui-ux-pro-max/SKILL.md) và [thiết kế](.agents/skills/design-taste-frontend/SKILL.md). Phân biệt trang nội dung với màn hình thao tác.
- Đọc [quy chuẩn tài liệu](.agents/skills/documentation-policy/SKILL.md) khi viết, sửa hoặc di chuyển docs. Dùng Mermaid cho sơ đồ luồng.
- Đọc [quy chuẩn kiểm thử](.agents/skills/testing-policy/SKILL.md) khi thay đổi hoặc kiểm thử nghiệp vụ. Test mới dùng Vitest ba nhánh, có header truy xuất. Frontend giữ Node Test cho file `.test.ts` cũ đến khi chuyển từng nghiệp vụ sang `.spec.ts`. Đặt tại `backend/apps/<service>/src/modules/<module>/tests/` hoặc `frontend/src/features/<module>/tests/`.
