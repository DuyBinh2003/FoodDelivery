/**
 * @file checkout-menu.spec.ts
 * @description Kiểm thử tính giá từng dòng checkout từ thực đơn hiện hành.
 * @trace docs/business/ordering/checkout.md
 * @trace docs/engineering/services/order-service.md
 */

import { Logger } from '@nestjs/common';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { priceCheckoutItems } from '@/modules/orders/services/checkout-menu.js';

const RESTAURANT_ID = 'restaurant-1';
const MENU_ITEM = {
  id: 'pho-bo',
  restaurant_id: RESTAURANT_ID,
  category_id: 'pho',
  category: { id: 'pho', name: 'Phở' },
  name: 'Phở bò',
  price: '45000.00',
  original_price: '55000.00',
  is_available: true,
  options: [
    {
      id: 'size',
      name: 'Cỡ tô',
      required: true,
      min_choices: 1,
      max_choices: 1,
      choices: [
        { id: 'medium', name: 'Tô vừa', price: 0, is_default: true },
        { id: 'large', name: 'Tô lớn', price: 10000 },
      ],
    },
    {
      id: 'topping',
      name: 'Món thêm',
      required: false,
      max_choices: 3,
      choices: [{ id: 'egg', name: 'Trứng', price: 5000, is_default: true }],
    },
  ],
};
const LARGE = { group_id: 'size', choice_id: 'large' };
const MEDIUM = { group_id: 'size', choice_id: 'medium' };
const EGG = { group_id: 'topping', choice_id: 'egg' };
const CART_ITEM = { menu_item_id: MENU_ITEM.id, quantity: 1, selected_modifiers: [MEDIUM] };

describe('priceCheckoutItems', () => {
  afterEach(() => vi.restoreAllMocks());

  describe('Happy Path', () => {
    it('tính giá cơ sở và tùy chọn theo thực đơn, giữ nguyên các dòng món', () => {
      const items = [{ ...CART_ITEM, quantity: 2, selected_modifiers: [LARGE, EGG] }, CART_ITEM];
      const menu = [MENU_ITEM];
      const originalInputs = structuredClone({ menu, items });

      expect(priceCheckoutItems(RESTAURANT_ID, items, menu)).toEqual([
        {
          menu_item_id: MENU_ITEM.id,
          name: 'Phở bò',
          category_id: 'pho', category_name: 'Phở',
          quantity: 2,
          unit_price: 60000,
          line_total: 120000,
          selected_modifiers: [
            { ...LARGE, group_name: 'Cỡ tô', choice_name: 'Tô lớn', price: 10000 },
            { ...EGG, group_name: 'Món thêm', choice_name: 'Trứng', price: 5000 },
          ],
        },
        {
          menu_item_id: MENU_ITEM.id,
          name: 'Phở bò',
          category_id: 'pho', category_name: 'Phở',
          quantity: 1,
          unit_price: 45000,
          line_total: 45000,
          selected_modifiers: [{ ...MEDIUM, group_name: 'Cỡ tô', choice_name: 'Tô vừa', price: 0 }],
        },
      ]);
      expect({ menu, items }).toEqual(originalInputs);
    });
  });

  describe('Edge Cases', () => {
    it('chấp nhận món miễn phí có danh mục và tùy chọn null trong dữ liệu cũ', () => {
      expect(priceCheckoutItems(
        RESTAURANT_ID,
        [{ menu_item_id: MENU_ITEM.id, quantity: 1 }],
        [{ ...MENU_ITEM, price: 0, category_id: null, category: null, options: null }],
      )).toStrictEqual([{
        menu_item_id: MENU_ITEM.id,
        name: MENU_ITEM.name,
        quantity: 1,
        unit_price: 0,
        line_total: 0,
        selected_modifiers: [],
      }]);
    });

    it('cho phép chọn tại cả hai giới hạn của nhóm bắt buộc', () => {
      const [size] = MENU_ITEM.options;
      const menu = [{ ...MENU_ITEM, options: [{ ...size, min_choices: 2, max_choices: 2 }] }];

      expect(priceCheckoutItems(RESTAURANT_ID, [{ ...CART_ITEM, selected_modifiers: [LARGE, MEDIUM] }], menu))
        .toEqual([expect.objectContaining({ unit_price: 55000 })]);
    });
  });

  describe('Error & Rejection Flows', () => {
    it.each([
      { label: 'món biến mất', item: { ...CART_ITEM, menu_item_id: 'missing' }, menu: [MENU_ITEM] },
      { label: 'món đã hết hàng', item: CART_ITEM, menu: [{ ...MENU_ITEM, is_available: false }] },
      { label: 'số lượng lẻ', item: { ...CART_ITEM, quantity: 1.5 }, menu: [MENU_ITEM] },
      { label: 'số lượng bằng 0', item: { ...CART_ITEM, quantity: 0 }, menu: [MENU_ITEM] },
      { label: 'thành tiền vượt giới hạn', item: { ...CART_ITEM, quantity: Number.MAX_SAFE_INTEGER }, menu: [MENU_ITEM] },
    ])('trả ITEM_UNAVAILABLE khi $label', ({ item, menu }) => {
      expect(() => priceCheckoutItems(RESTAURANT_ID, [item], menu)).toThrow(expect.objectContaining({
        status: 422,
        response: expect.objectContaining({
          errorCode: 'ITEM_UNAVAILABLE',
          errors: [{ item_index: 0, menu_item_id: item.menu_item_id }],
        }),
      }));
    });

    it.each([
      { label: 'chưa chọn nhóm bắt buộc có mặc định', modifiers: undefined },
      { label: 'nhóm không còn', modifiers: [MEDIUM, { ...EGG, group_id: 'stale' }] },
      { label: 'lựa chọn thuộc nhóm khác', modifiers: [MEDIUM, { ...EGG, choice_id: LARGE.choice_id }] },
      { label: 'lựa chọn bị trùng', modifiers: [MEDIUM, EGG, EGG] },
      { label: 'vượt giới hạn nhóm', modifiers: [LARGE, MEDIUM] },
    ])('trả OPTION_UNAVAILABLE đúng dòng khi $label', ({ modifiers }) => {
      const items = [CART_ITEM, { ...CART_ITEM, selected_modifiers: modifiers }];

      expect(() => priceCheckoutItems(RESTAURANT_ID, items, [MENU_ITEM])).toThrow(expect.objectContaining({
        status: 422,
        response: expect.objectContaining({
          errorCode: 'OPTION_UNAVAILABLE',
          errors: [{ item_index: 1, menu_item_id: MENU_ITEM.id }],
        }),
      }));
    });

    it.each([
      { label: 'thực đơn sai cấu trúc', menu: { items: [MENU_ITEM] } },
      { label: 'món thuộc quán khác', menu: [{ ...MENU_ITEM, restaurant_id: 'other-restaurant' }] },
      { label: 'mã món bị trùng', menu: [MENU_ITEM, MENU_ITEM] },
      { label: 'sai danh mục món', menu: [{ ...MENU_ITEM, category: { id: 'other', name: 'Cơm' } }] },
      { label: 'giá DB có phần lẻ', menu: [{ ...MENU_ITEM, price: '45000.01' }] },
      { label: 'nhóm tùy chọn sai cấu trúc', menu: [{ ...MENU_ITEM, options: [{ ...MENU_ITEM.options[0], choices: null }] }] },
      { label: 'giá tùy chọn âm', menu: [{ ...MENU_ITEM, options: [{ ...MENU_ITEM.options[0], choices: [{ id: 'medium', name: 'Tô vừa', price: -1 }] }] }] },
    ])('ghi log và trả MENU_UNAVAILABLE khi $label', ({ menu }) => {
      const log = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);

      expect(() => priceCheckoutItems(RESTAURANT_ID, [CART_ITEM], menu)).toThrow(expect.objectContaining({
        status: 503,
        response: expect.objectContaining({ errorCode: 'MENU_UNAVAILABLE' }),
      }));
      expect(log).toHaveBeenCalledWith(expect.stringContaining(RESTAURANT_ID));
    });
  });
});
