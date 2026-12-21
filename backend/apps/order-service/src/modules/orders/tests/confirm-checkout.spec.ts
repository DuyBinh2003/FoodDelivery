/**
 * @file confirm-checkout.spec.ts
 * @description Kiểm thử xác nhận lại số tiền và tra cứu lần đặt nội bộ.
 * @trace docs/business/ordering/checkout.md # Xác nhận số tiền đặt món
 * @trace docs/engineering/services/order-service.md # Xác nhận và tra cứu lần đặt
 */

import { ServiceUnavailableException, UnprocessableEntityException } from '@nestjs/common';
import { isUUID } from 'class-validator';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PaymentMethod } from '@/modules/orders/dto/create-order.dto.js';
import { VoucherCategory } from '@/modules/orders/enums/voucher-category.enum.js';
import type {
  CheckoutAttempt, CheckoutCommand, CheckoutStore,
} from '@/modules/orders/services/checkout-attempt.js';
import {
  confirmationKey, type CheckoutQuote, type CheckoutSelection,
} from '@/modules/orders/services/checkout-confirmation.js';
import { ConfirmCheckoutUseCase } from '@/modules/orders/usecases/confirm-checkout.usecase.js';
import type { CheckoutQuoteUseCase } from '@/modules/orders/usecases/checkout-quote.usecase.js';

const CUSTOMER_ID = '11111111-1111-4111-a111-111111111111';
const RESTAURANT_ID = '22222222-2222-4222-a222-222222222222';
const MENU_ITEM_ID = '33333333-3333-4333-a333-333333333333';
const VOUCHER_ID = '44444444-4444-4444-a444-444444444444';
const REQUEST_ID = '55555555-5555-4555-a555-555555555555';
const OTHER_REQUEST_ID = '66666666-6666-4666-a666-666666666666';
const ATTEMPT_ID = '77777777-7777-4777-a777-777777777777';
const OTHER_ATTEMPT_ID = '88888888-8888-4888-a888-888888888888';

const TOPPING = {
  group_id: 'extras', group_name: 'Món thêm', choice_id: 'egg', choice_name: 'Trứng', price: 4_000,
};
const CHILI = {
  group_id: 'sauces', group_name: 'Nước chấm', choice_id: 'chili', choice_name: 'Sa tế', price: 1_000,
};
const VOUCHER = {
  voucher_id: VOUCHER_ID, code: 'PHO20K', name: 'Giảm tiền món', category: VoucherCategory.PLATFORM_DISCOUNT,
  discount_amount: 20_000,
};
const SELECTION: CheckoutSelection = {
  restaurant_id: RESTAURANT_ID,
  recipient_name: 'Nguyễn Lan',
  recipient_phone: '0912345678',
  delivery_address: '12 Nguyễn Huệ, TP. Hồ Chí Minh',
  delivery_lat: 10.775,
  delivery_lng: 106.700,
  note: 'Gọi khi đến',
  payment_method: PaymentMethod.MOMO,
  items: [
    { menu_item_id: MENU_ITEM_ID, quantity: 1, notes: 'Không hành' },
    {
      menu_item_id: MENU_ITEM_ID, quantity: 1,
      selected_modifiers: [
        { group_id: TOPPING.group_id, choice_id: TOPPING.choice_id },
        { group_id: CHILI.group_id, choice_id: CHILI.choice_id },
      ],
    },
  ],
  voucher_ids: [VOUCHER_ID],
  points_to_use: 4_000,
};
const QUOTE: CheckoutQuote = {
  items: [
    { menu_item_id: MENU_ITEM_ID, name: 'Phở bò', quantity: 1, unit_price: 50_000, line_total: 50_000,
      selected_modifiers: [] },
    { menu_item_id: MENU_ITEM_ID, name: 'Phở bò', quantity: 1, unit_price: 55_000, line_total: 55_000,
      selected_modifiers: [TOPPING, CHILI] },
  ],
  subtotal: 105_000,
  delivery_fee: 15_000,
  selected_vouchers: [VOUCHER],
  food_discount_amount: 20_000,
  shipping_discount_amount: 0,
  points_requested: 4_000,
  points_used: 4_000,
  points_discount: 40_000,
  points_adjustment: null,
  final_subtotal: 45_000,
  final_delivery_fee: 15_000,
  total_amount: 60_000,
};

function commandFor(
  selection = SELECTION, quote = QUOTE, requestId = REQUEST_ID,
): CheckoutCommand {
  return { request_id: requestId, selection, confirmation: confirmationKey(selection, quote) };
}

describe('ConfirmCheckoutUseCase', () => {
  const readQuote = vi.fn<CheckoutQuoteUseCase['execute']>();
  const store = {
    begin: vi.fn<CheckoutStore['begin']>(),
    complete: vi.fn<CheckoutStore['complete']>(),
    lookup: vi.fn<CheckoutStore['lookup']>(),
  } satisfies CheckoutStore;
  const fetchMock = vi.fn<typeof fetch>();
  let confirm: ConfirmCheckoutUseCase;

  function arrangeAttempt(command: CheckoutCommand, id = ATTEMPT_ID): CheckoutAttempt {
    const attempt: CheckoutAttempt = {
      id, selection: command.selection, confirmation: command.confirmation, result: null,
    };
    store.begin.mockResolvedValue(attempt);
    store.complete.mockImplementation(async (_customerId, _id, result) => ({ ...attempt, result }));
    return attempt;
  }

  beforeEach(() => {
    vi.resetAllMocks();
    readQuote.mockResolvedValue(QUOTE);
    store.lookup.mockResolvedValue(null);
    fetchMock.mockRejectedValue(new Error('Unexpected HTTP request'));
    vi.stubGlobal('fetch', fetchMock);
    confirm = new ConfirmCheckoutUseCase({ execute: readQuote }, store);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  describe('Happy Path', () => {
    it('kiểm tra lại giá trước khi lưu snapshot sẵn sàng cho phương thức online', async () => {
      const preview = await confirm.preview(CUSTOMER_ID, SELECTION);
      expect(preview).toEqual({ selection: SELECTION, confirmation: confirmationKey(SELECTION, QUOTE), quote: QUOTE });
      expect(store.begin).not.toHaveBeenCalled();
      expect(store.complete).not.toHaveBeenCalled();

      const command = { request_id: REQUEST_ID, selection: preview.selection, confirmation: preview.confirmation };
      const attempt = arrangeAttempt(command);
      let finishRevalidation!: (quote: CheckoutQuote) => void;
      const revalidation = new Promise<CheckoutQuote>((resolve) => { finishRevalidation = resolve; });
      readQuote.mockReturnValueOnce(revalidation);

      const pending = confirm.execute(CUSTOMER_ID, command);
      await vi.waitFor(() => expect(readQuote).toHaveBeenCalledTimes(2));
      expect(store.begin).toHaveBeenCalledExactlyOnceWith(CUSTOMER_ID, command);
      expect(readQuote).toHaveBeenNthCalledWith(2, CUSTOMER_ID, expect.objectContaining({
        payment_method: PaymentMethod.MOMO, points_to_use: 4_000, voucher_ids: [VOUCHER_ID], items: SELECTION.items,
      }));
      expect(store.complete).not.toHaveBeenCalled();

      finishRevalidation(QUOTE);
      const completed = await pending;
      expect(completed).toMatchObject({ ...attempt, result: { status: 'READY', quote: QUOTE } });
      expect(completed.result?.status === 'READY' && isUUID(completed.result.order_id)).toBe(true);
      expect(store.complete).toHaveBeenCalledExactlyOnceWith(CUSTOMER_ID, ATTEMPT_ID, completed.result);
    });
  });

  describe('Edge Cases', () => {
    it('tra cứu và phát lại kết quả đã lưu sau khi khách không nhận được phản hồi', async () => {
      const command = commandFor();
      arrangeAttempt(command);
      const completed = await confirm.execute(CUSTOMER_ID, command);
      store.lookup.mockResolvedValue(completed);
      store.begin.mockResolvedValue(completed);
      readQuote.mockRejectedValue(new Error('Quote should not be recalculated for a completed attempt'));

      await expect(confirm.lookup(CUSTOMER_ID, REQUEST_ID)).resolves.toEqual(completed);
      await expect(confirm.execute(CUSTOMER_ID, command)).resolves.toEqual(completed);
      expect(store.lookup).toHaveBeenCalledExactlyOnceWith(CUSTOMER_ID, REQUEST_ID);
      expect(readQuote).toHaveBeenCalledOnce();
      expect(store.complete).toHaveBeenCalledOnce();
    });

    it('kiểm tra lựa chọn ban đầu khi kho trả cùng lần đặt cho một thiết bị khác', async () => {
      const original = arrangeAttempt(commandFor());
      const otherDevice = commandFor({
        ...SELECTION, payment_method: PaymentMethod.CASH, voucher_ids: [], points_to_use: 0,
      }, QUOTE, OTHER_REQUEST_ID);

      await expect(confirm.execute(CUSTOMER_ID, otherDevice)).resolves.toEqual({
        ...original, result: { status: 'READY', order_id: expect.any(String), quote: QUOTE },
      });
      expect(store.begin).toHaveBeenCalledExactlyOnceWith(CUSTOMER_ID, otherDevice);
      expect(readQuote).toHaveBeenCalledExactlyOnceWith(CUSTOMER_ID, expect.objectContaining({
        payment_method: SELECTION.payment_method, voucher_ids: [VOUCHER_ID], points_to_use: 4_000,
      }));
    });

    it('kiểm tra riêng khi khách xác nhận lại một địa chỉ giao khác', async () => {
      const originalCommand = commandFor();
      arrangeAttempt(originalCommand);
      const original = await confirm.execute(CUSTOMER_ID, originalCommand);

      const selection = { ...SELECTION, delivery_address: '25 Lê Lợi, TP. Hồ Chí Minh' };
      const command = commandFor(selection, QUOTE, OTHER_REQUEST_ID);
      const attempt = arrangeAttempt(command, OTHER_ATTEMPT_ID);

      const completed = await confirm.execute(CUSTOMER_ID, command);
      expect(completed).toMatchObject({ ...attempt, result: { status: 'READY', quote: QUOTE } });
      expect(original.result).toMatchObject({ status: 'READY', order_id: expect.any(String) });
      expect(completed.result).not.toEqual(original.result);
      expect(store.begin).toHaveBeenNthCalledWith(2, CUSTOMER_ID, command);
      expect(readQuote).toHaveBeenNthCalledWith(2, CUSTOMER_ID, expect.objectContaining({
        delivery_address: selection.delivery_address,
      }));
    });

    it('giới hạn lần xác nhận ở số điểm hiển thị dù số dư đã tăng từ lúc xem', async () => {
      const selection = { ...SELECTION, points_to_use: 5_000 };
      readQuote.mockResolvedValueOnce({
        ...QUOTE,
        points_requested: 5_000,
        points_adjustment: { code: 'BALANCE_LIMIT', message: 'Số dư hiện có là 4.000 điểm.' },
      });
      const preview = await confirm.preview(CUSTOMER_ID, selection);
      expect(preview.selection.points_to_use).toBe(4_000);
      expect(preview.quote.points_requested).toBe(5_000);

      const command = { request_id: REQUEST_ID, selection: preview.selection, confirmation: preview.confirmation };
      arrangeAttempt(command);
      readQuote.mockImplementationOnce(async (_customerId, input) => {
        const points = Math.min(input.points_to_use ?? 0, 4_250);
        const pointsDiscount = points * 10;
        return {
          ...QUOTE,
          points_requested: points, points_used: points, points_discount: pointsDiscount,
          final_subtotal: 85_000 - pointsDiscount, total_amount: 100_000 - pointsDiscount,
        };
      });

      await expect(confirm.execute(CUSTOMER_ID, command)).resolves.toMatchObject({
        result: { status: 'READY', quote: { points_used: 4_000, total_amount: 60_000 } },
      });
      expect(readQuote).toHaveBeenNthCalledWith(2, CUSTOMER_ID, expect.objectContaining({ points_to_use: 4_000 }));
    });

    it.each([
      { label: 'phí giao giảm', quote: { ...QUOTE, delivery_fee: 12_000, final_delivery_fee: 12_000, total_amount: 57_000 } },
      { label: 'phí giao tăng', quote: { ...QUOTE, delivery_fee: 18_000, final_delivery_fee: 18_000, total_amount: 63_000 } },
      {
        label: 'phụ thu topping đổi mà thành tiền từng dòng giữ nguyên',
        quote: {
          ...QUOTE,
          items: [QUOTE.items[0], {
            ...QUOTE.items[1], selected_modifiers: [{ ...TOPPING, price: 3_000 }, { ...CHILI, price: 2_000 }],
          }],
        },
      },
      {
        label: 'mã ưu đãi đổi dù số tiền giữ nguyên',
        quote: { ...QUOTE, selected_vouchers: [{ ...VOUCHER, code: 'PHO20K-V2' }] },
      },
    ])('yêu cầu xác nhận lại khi $label', async ({ quote }) => {
      const command = commandFor();
      arrangeAttempt(command);
      readQuote.mockResolvedValue(quote);

      const result = {
        status: 'RECONFIRM',
        preview: { selection: SELECTION, confirmation: confirmationKey(SELECTION, quote), quote },
      };
      await expect(confirm.execute(CUSTOMER_ID, command)).resolves.toMatchObject({ result });
      expect(result.preview.confirmation).not.toBe(command.confirmation);
      expect(store.complete).toHaveBeenCalledExactlyOnceWith(CUSTOMER_ID, ATTEMPT_ID, result);
    });

    it('yêu cầu xác nhận lại khi gửi 5.000 điểm dù báo giá chỉ cho dùng 4.000', async () => {
      const command = commandFor({ ...SELECTION, points_to_use: 5_000 });
      arrangeAttempt(command);
      readQuote.mockResolvedValue({ ...QUOTE, points_requested: 5_000 });
      await expect(confirm.execute(CUSTOMER_ID, command)).resolves.toMatchObject({
        result: { status: 'RECONFIRM', preview: { selection: { points_to_use: 4_000 } } },
      });
    });

    it('từ chối số tiền vượt sức chứa của cột tiền đơn hàng', async () => {
      const command = commandFor();
      arrangeAttempt(command);
      readQuote.mockResolvedValue({ ...QUOTE, subtotal: 10_000_000_000_000 });
      await expect(confirm.execute(CUSTOMER_ID, command)).resolves.toMatchObject({
        result: { status: 'REJECTED', http_status: 422, error: { errorCode: 'AMOUNT_OUT_OF_RANGE' } },
      });
    });

    it('yêu cầu xác nhận lại nếu thay thông tin giao sau khi lấy báo giá', async () => {
      const command = commandFor();
      command.selection = { ...SELECTION, note: 'Gửi lễ tân' };
      arrangeAttempt(command);

      const result = {
        status: 'RECONFIRM',
        preview: { selection: command.selection, confirmation: confirmationKey(command.selection, QUOTE), quote: QUOTE },
      };
      await expect(confirm.execute(CUSTOMER_ID, command)).resolves.toMatchObject({ result });
      expect(store.complete).toHaveBeenCalledExactlyOnceWith(CUSTOMER_ID, ATTEMPT_ID, result);
    });
  });

  describe('Error & Rejection Flows', () => {
    it.each([
      { label: 'mã lần đặt không phải UUID', change: { request_id: 'invalid' }, invalidProperty: 'request_id' },
      {
        label: 'khách tự gửi tổng tiền', change: { selection: { ...SELECTION, total_amount: 1 } },
        invalidProperty: 'total_amount',
      },
      {
        label: 'khách tự gửi đơn giá của món',
        change: { selection: { ...SELECTION, items: [{ ...SELECTION.items[0], unit_price: 1 }] } },
        invalidProperty: 'unit_price',
      },
    ])('từ chối khi $label trước khi ghi lần đặt', async ({ change, invalidProperty }) => {
      await expect(confirm.execute(CUSTOMER_ID, { ...commandFor(), ...change })).rejects.toMatchObject({
        status: 400, response: { message: expect.arrayContaining([expect.stringContaining(invalidProperty)]) },
      });
      expect(readQuote).not.toHaveBeenCalled();
      expect(store.begin).not.toHaveBeenCalled();
      expect(store.complete).not.toHaveBeenCalled();
    });

    it('lưu lỗi 422 với đúng dòng phở có topping hết hàng', async () => {
      const command = commandFor();
      arrangeAttempt(command);
      const error = {
        errorCode: 'OPTION_UNAVAILABLE',
        message: 'Tùy chọn đã chọn không còn trên thực đơn. Vui lòng chọn lại.',
        errors: [{ item_index: 1, menu_item_id: MENU_ITEM_ID }],
      };
      readQuote.mockRejectedValue(new UnprocessableEntityException(error));

      const result = { status: 'REJECTED', http_status: 422, error };
      await expect(confirm.execute(CUSTOMER_ID, command)).resolves.toMatchObject({ selection: SELECTION, result });
      expect(store.complete).toHaveBeenCalledExactlyOnceWith(CUSTOMER_ID, ATTEMPT_ID, result);
    });

    it('giữ kết quả 503 của lần đặt dù nguồn phí giao đã phục hồi', async () => {
      const command = commandFor();
      arrangeAttempt(command);
      const error = { errorCode: 'FEE_UNAVAILABLE', message: 'Chưa kiểm tra được phí giao.' };
      readQuote.mockRejectedValueOnce(new ServiceUnavailableException(error));

      const rejected = await confirm.execute(CUSTOMER_ID, command);
      const result = { status: 'REJECTED', http_status: 503, error };
      expect(rejected.result).toEqual(result);

      store.begin.mockResolvedValue(rejected);
      await expect(confirm.execute(CUSTOMER_ID, command)).resolves.toEqual(rejected);
      expect(readQuote).toHaveBeenCalledOnce();
      expect(store.complete).toHaveBeenCalledExactlyOnceWith(CUSTOMER_ID, ATTEMPT_ID, result);
    });

    it('kiểm tra lại lần đặt chưa xong khi ghi snapshot bị gián đoạn', async () => {
      const command = commandFor();
      const attempt = arrangeAttempt(command);
      const error = new Error('Write interrupted before commit');
      store.complete.mockRejectedValueOnce(error);
      store.lookup.mockResolvedValue(attempt);

      await expect(confirm.execute(CUSTOMER_ID, command)).rejects.toBe(error);
      await expect(confirm.lookup(CUSTOMER_ID, REQUEST_ID)).resolves.toEqual(attempt);

      const freshQuote = { ...QUOTE, delivery_fee: 18_000, final_delivery_fee: 18_000, total_amount: 63_000 };
      readQuote.mockResolvedValue(freshQuote);
      await expect(confirm.execute(CUSTOMER_ID, command)).resolves.toMatchObject({
        id: ATTEMPT_ID,
        result: { status: 'RECONFIRM', preview: { quote: freshQuote } },
      });
      expect(readQuote).toHaveBeenCalledTimes(2);
      expect(store.complete).toHaveBeenCalledTimes(2);
    });

    it('phát lại kết quả của lần ghi đã commit trước khi kết nối bị ngắt', async () => {
      const command = commandFor();
      const attempt = arrangeAttempt(command);
      const error = new Error('Write committed but reply was lost');
      store.complete.mockImplementationOnce(async (_customerId, _id, result) => {
        const completed = { ...attempt, result };
        store.lookup.mockResolvedValue(completed);
        store.begin.mockResolvedValue(completed);
        throw error;
      });

      await expect(confirm.execute(CUSTOMER_ID, command)).rejects.toBe(error);
      const completed = await confirm.lookup(CUSTOMER_ID, REQUEST_ID);
      expect(completed).toMatchObject({ id: ATTEMPT_ID, result: { status: 'READY', order_id: expect.any(String) } });

      await expect(confirm.execute(CUSTOMER_ID, command)).resolves.toEqual(completed);
      expect(readQuote).toHaveBeenCalledOnce();
      expect(store.complete).toHaveBeenCalledOnce();
    });
  });
});
