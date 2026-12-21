# Quy định chung cho dự án FoodDelivery (Project Rules)

Tài liệu này định nghĩa các quy tắc bắt buộc áp dụng cho **mọi** task trong dự án.
Các quy tắc này bổ sung và không thay thế `AGENTS.md` ở root.

---

## QUY TRÌNH LÀM VIỆC CỐT LÕI

Áp dụng [AGENTS.md](../../AGENTS.md) và [Orchestrator](../agents/orchestrator.md). Mỗi nghiệp vụ có việc dùng chung một issue mở, duyệt trong chat hoặc issue. Giữ checklist dang dở qua nhiều phiên. Không tạo file kế hoạch trong repo.

---

## QUY CHUẨN CODE TYPESCRIPT

- **Cấm tuyệt đối** dùng `any`. Dùng `unknown` và narrow thay thế.
- **Cấm nuốt exception** âm thầm. Mọi lỗi phải được log và re-throw với `{ cause: error }`.
- **Cấm fallback biến môi trường ngầm**. Nếu thiếu env var, phải throw lỗi cấu hình ngay khi khởi động.
- Import phải dùng **đường dẫn tuyệt đối** (`@/`) — không dùng `../../`.

---

## QUY CHUẨN KIỂM THỬ

- Unit Test Vitest bắt buộc có **Traceability Header** trỏ về tài liệu hiện hành.
- Phủ đủ **3 nhánh**: Happy Path, Edge Cases, Error/Rejection Flow.
- CI Gate phải **100% xanh** trước khi nghiệm thu:
  - `npm run lint` → 0 errors/warnings
  - `npx tsc --noEmit` → 0 errors
  - `npm test` → 100% pass
  - `npm run build` → thành công

---

## QUY CHUẨN FRONTEND & UI/UX (Next.js & Taste Skill)

- Tuân thủ kiến trúc **Next.js App Router** và thiết kế dạng **Feature-Based**.
- **Chống giao diện khuôn mẫu sáo rỗng (Anti-Slop)**: Tuyệt đối tránh UI chung chung kiểu template AI (headline 3 dòng căn giữa vô hồn, icon trong ô màu gradient nhạt nhòa, viền mỏng vô nghĩa). Phải có Art Direction dựa trên đặc thù sản phẩm.
- Phân biệt rõ hai loại màn hình:
  - **Page** (Landing page, trang thực đơn, marketing): Áp dụng bố cục giàu bản sắc, typography nổi bật, palette hài hòa, loại bỏ ornament thừa thãi.
  - **App Screen** (Admin portal, Driver dashboard, Merchant portal): Tuân thủ quy chuẩn màn hình thao tác công việc (bảng dữ liệu thực, panel tinh gọn, quiet borders, không dùng gradient lòe loẹt hay số liệu giả).

---

## REFERENCES

- Quy trình chi tiết: [orchestrator.md](../agents/orchestrator.md)
- General Policy: [skills/general-project-policy/SKILL.md](../skills/general-project-policy/SKILL.md)
- Naming Convention: [skills/naming-convention-policy/SKILL.md](../skills/naming-convention-policy/SKILL.md)
- Testing Policy: [skills/testing-policy/SKILL.md](../skills/testing-policy/SKILL.md)
- Next.js Patterns: [skills/nextjs-patterns/SKILL.md](../skills/nextjs-patterns/SKILL.md)
- UI/UX Pro Max: [skills/ui-ux-pro-max/SKILL.md](../skills/ui-ux-pro-max/SKILL.md)
- Design Taste Frontend (Anti-Slop): [skills/design-taste-frontend/SKILL.md](../skills/design-taste-frontend/SKILL.md)

