# Kiểm chứng thay đổi

[Bản đồ kỹ thuật](../README.md) · [Quy chuẩn kiểm thử](../../../.agents/skills/testing-policy/SKILL.md)

Từ thư mục ứng dụng bị tác động, chạy lần lượt bốn lệnh. Kiểm tra số bộ thực sự được chạy, không chỉ mã thoát.

```sh
npm run lint
npx tsc --noEmit
npm test
npm run build
```

| Ứng dụng | Bộ thực thi | Đối chiếu |
| --- | --- | --- |
| [Backend](../../../backend/package.json) | [Vitest](../../../backend/vitest.config.ts) | [CI backend](../../../.github/workflows/ci-backend.yml) |
| [Frontend](../../../frontend/package.json) | Node chọn `src/**/*.test.ts` và `src/**/*.test.tsx` | [CI frontend](../../../.github/workflows/ci-frontend.yml) chỉ chạy lint và build |

Các file Vitest [chatApi](../../../frontend/src/features/ai-chat/tests/chatApi.spec.ts) và [useChatStore](../../../frontend/src/features/ai-chat/tests/useChatStore.spec.ts) nằm ngoài mẫu chọn của Node. Không dùng kết quả đó để kết luận hai bộ này đã đạt.

## Kiểm tra alias theo service

[TypeScript ở gốc backend](../../../backend/tsconfig.json) chỉ khai báo alias chung. Mỗi service có cấu hình riêng cho `@/*`. Khi thấy lỗi phân giải module, chạy thêm từ `backend/`, ví dụ `npx tsc --noEmit -p apps/order-service/tsconfig.json`. Báo riêng kết quả của từng cấu hình và của lệnh ở gốc.

## Lần theo một quy tắc

1. Đọc [dùng điểm sau voucher](../../business/promotions/loyalty.md) và [hợp đồng tạo đơn](../services/order-service.md).
2. Đối chiếu [test đổi điểm](../../../backend/apps/order-service/src/modules/orders/tests/order-loyalty.spec.ts) và [test áp mã](../../../backend/apps/order-service/src/modules/orders/tests/create-order-voucher.spec.ts) với code thực thi.
3. Xác minh ba nhánh thành công, giá trị biên và từ chối. Ghi kết quả và phần chưa kiểm chứng trong issue.

Trong header test mới, dùng đường dẫn từ gốc repo tới bài hiện hành kèm tên mục, ví dụ `@trace docs/business/promotions/loyalty.md`. Khi di chuyển bài, kiểm tra cả liên kết Markdown và đường dẫn trong chú thích.
