/**
 * @file checkout-confirmation.spec.ts
 * @description Kiểm thử nhận diện lần đặt và đối chiếu số tiền khách đã xác nhận.
 * @trace docs/business/ordering/checkout.md
 * @trace docs/engineering/services/order-service.md # Xác nhận và tra cứu lần đặt
 */
import 'reflect-metadata';
import { describe, expect, it } from 'vitest';
import { PaymentMethod } from '@/modules/orders/dto/create-order.dto.js';
import { VoucherCategory } from '@/modules/orders/enums/voucher-category.enum.js';
import {
  confirmationKey, deliveryKey, requestKey, type CheckoutQuote, type CheckoutSelection,
} from '@/modules/orders/services/checkout-confirmation.js';

const RESTAURANT_ID = '11111111-1111-4111-a111-111111111111';
const ITEM_ID = '22222222-2222-4222-a222-222222222222';
const SECOND_ITEM_ID = '33333333-3333-4333-a333-333333333333';
const FOOD_VOUCHER_ID = '44444444-4444-4444-a444-444444444444';
const SHIPPING_VOUCHER_ID = '55555555-5555-4555-a555-555555555555';
const ALTERNATE_ID = '66666666-6666-4666-a666-666666666666';

const SELECTION: CheckoutSelection = {
  restaurant_id: RESTAURANT_ID,
  delivery_address: '12 Nguyễn Huệ',
  delivery_lat: 10.774,
  delivery_lng: 106.703,
  recipient_name: 'Nguyễn Minh',
  recipient_phone: '0912345678',
  note: 'Gọi khi đến',
  payment_method: PaymentMethod.CASH,
  voucher_ids: [FOOD_VOUCHER_ID, SHIPPING_VOUCHER_ID],
  points_to_use: 2_000,
  items: [
    {
      menu_item_id: ITEM_ID,
      quantity: 2,
      selected_modifiers: [
        { group_id: 'extras', choice_id: 'egg' },
        { group_id: 'sauce', choice_id: 'soy' },
      ],
      notes: 'Ít hành',
    },
    { menu_item_id: SECOND_ITEM_ID, quantity: 1 },
  ],
};

const QUOTE: CheckoutQuote = {
  items: [
    {
      menu_item_id: ITEM_ID,
      name: 'Cơm',
      category_id: 'rice',
      category_name: 'Món cơm',
      unit_price: 55_000,
      quantity: 2,
      line_total: 110_000,
      selected_modifiers: [
        { group_id: 'extras', choice_id: 'egg', group_name: 'Món thêm', choice_name: 'Trứng', price: 5_000 },
        { group_id: 'sauce', choice_id: 'soy', group_name: 'Sốt', choice_name: 'Nước tương', price: 0 },
      ],
    },
    {
      menu_item_id: SECOND_ITEM_ID, name: 'Trà', unit_price: 10_000, quantity: 1,
      line_total: 10_000, selected_modifiers: [],
    },
  ],
  selected_vouchers: [
    {
      voucher_id: FOOD_VOUCHER_ID, code: 'MON5', name: 'Giảm tiền món',
      category: VoucherCategory.PLATFORM_DISCOUNT, discount_amount: 5_000,
    },
    {
      voucher_id: SHIPPING_VOUCHER_ID, code: 'GIAO5', name: 'Giảm phí giao',
      category: VoucherCategory.FREE_SHIPPING, discount_amount: 5_000,
    },
  ],
  subtotal: 120_000,
  delivery_fee: 15_000,
  food_discount_amount: 5_000,
  shipping_discount_amount: 5_000,
  points_requested: 2_000,
  points_used: 1_000,
  points_discount: 10_000,
  points_adjustment: { code: 'FOOD_LIMIT', message: 'Đơn này dùng tối đa 1.000 điểm.' },
  final_subtotal: 105_000,
  final_delivery_fee: 10_000,
  total_amount: 115_000,
};

describe('Checkout confirmation', () => {
  describe('Happy Path', () => {
    it('identifies the same delivery, confirmation and request for repeated input', () => {
      const confirmation = confirmationKey(SELECTION, QUOTE);
      const keys = [deliveryKey(SELECTION), confirmation, requestKey(SELECTION, confirmation)];
      expect(keys).toEqual([
        deliveryKey(structuredClone(SELECTION)),
        confirmationKey(structuredClone(SELECTION), structuredClone(QUOTE)),
        requestKey(structuredClone(SELECTION), confirmation),
      ]);
      expect(keys).toHaveLength(new Set(keys).size);
      for (const key of keys) expect(key).toMatch(/^[0-9a-f]{64}$/);
    });
  });

  describe('Edge Cases', () => {
    it('recognizes reordered and split equivalent lines, including reordered stored object keys', () => {
      const [item, drink] = SELECTION.items;
      const [priced, pricedDrink] = QUOTE.items;
      const [egg, sauce] = priced.selected_modifiers;
      const splitItem = {
        notes: ' Ít hành ',
        quantity: 1,
        selected_modifiers: [{ choice_id: 'soy', group_id: 'sauce' }, { choice_id: 'egg', group_id: 'extras' }],
        menu_item_id: item.menu_item_id,
      };
      const splitPricedItem = {
        selected_modifiers: [
          { price: sauce.price, choice_name: sauce.choice_name, group_name: sauce.group_name,
            choice_id: sauce.choice_id, group_id: sauce.group_id },
          egg,
        ],
        line_total: priced.unit_price,
        unit_price: priced.unit_price,
        quantity: 1,
        category_name: priced.category_name,
        category_id: priced.category_id,
        name: priced.name,
        menu_item_id: priced.menu_item_id,
      };
      const reordered = {
        ...SELECTION,
        note: '\tGọi khi đến ',
        delivery_address: ' 12 Nguyễn Huệ ',
        recipient_name: 'Nguyễn Minh ',
        recipient_phone: ' 0912345678',
        items: [splitItem, { ...drink, selected_modifiers: [], notes: ' ' }, splitItem],
        voucher_ids: [SHIPPING_VOUCHER_ID, FOOD_VOUCHER_ID],
      };
      const savedQuote = {
        ...QUOTE,
        items: [pricedDrink, splitPricedItem, splitPricedItem],
        selected_vouchers: [...QUOTE.selected_vouchers].reverse(),
      };
      const confirmation = confirmationKey(SELECTION, QUOTE);
      expect(deliveryKey(reordered)).toBe(deliveryKey(SELECTION));
      expect(confirmationKey(reordered, savedQuote)).toBe(confirmation);
      expect(requestKey(reordered, confirmation)).toBe(requestKey(SELECTION, confirmation));
    });

    it('keeps the delivery identity when another device uses different payment, vouchers, points or coordinates', () => {
      const otherDevice = {
        ...SELECTION,
        payment_method: PaymentMethod.WALLET,
        voucher_ids: [],
        points_to_use: 0,
        delivery_lat: undefined,
        delivery_lng: undefined,
      };
      expect(deliveryKey(otherDevice)).toBe(deliveryKey(SELECTION));
      expect(confirmationKey(otherDevice, QUOTE)).not.toBe(confirmationKey(SELECTION, QUOTE));
    });

    it('accepts the same priced result when the customer directly confirms the adjusted points', () => {
      const confirmedSelection = { ...SELECTION, points_to_use: QUOTE.points_used };
      const recalculatedQuote = {
        ...QUOTE, points_requested: QUOTE.points_used, points_adjustment: null,
      };
      const confirmation = confirmationKey(SELECTION, QUOTE);
      expect(confirmationKey(confirmedSelection, recalculatedQuote)).toBe(confirmation);
      expect(requestKey(confirmedSelection, confirmation)).not.toBe(requestKey(SELECTION, confirmation));
    });

    it('matches absent optional choices and their equivalent empty values', () => {
      const omitted = { ...SELECTION, note: undefined, voucher_ids: undefined, points_to_use: undefined };
      const empty = { ...omitted, note: '  ', voucher_ids: [], points_to_use: 0 };
      expect(requestKey(empty, 'confirmation')).toBe(requestKey(omitted, 'confirmation'));
    });
  });

  describe('Error & Rejection Flows', () => {
    const [item, drink] = SELECTION.items;

    it.each<Partial<CheckoutSelection>>([
      { restaurant_id: ALTERNATE_ID },
      { delivery_address: '14 Nguyễn Huệ' },
      { recipient_name: 'Trần Minh' },
      { recipient_phone: '0912345679' },
      { note: 'Gọi trước khi đến' },
      { items: [{ ...item, menu_item_id: ALTERNATE_ID }, drink] },
      { items: [{ ...item, selected_modifiers: [{ group_id: 'extras', choice_id: 'fish' }] }, drink] },
      { items: [{ ...item, notes: 'Không hành' }, drink] },
      { items: [{ ...item, quantity: 3 }, drink] },
      { items: [{ ...item, quantity: 1 }, { ...item, quantity: 1, notes: 'Không hành' }, drink] },
    ])('distinguishes different deliveries when selection changes to %o', (change) => {
      expect(deliveryKey({ ...SELECTION, ...change })).not.toBe(deliveryKey(SELECTION));
    });

    it.each([
      'subtotal', 'delivery_fee', 'food_discount_amount', 'shipping_discount_amount', 'points_used',
      'points_discount', 'final_subtotal', 'final_delivery_fee', 'total_amount',
    ] as const)('requires reconfirmation when %s changes', (field) => {
      const quote = { ...QUOTE, [field]: QUOTE[field] + 1 };
      expect(confirmationKey(SELECTION, quote)).not.toBe(confirmationKey(SELECTION, QUOTE));
    });

    it('requires reconfirmation for a replacement voucher or adjusted voucher amount', () => {
      const [offer, shipping] = QUOTE.selected_vouchers;
      const confirmation = confirmationKey(SELECTION, QUOTE);
      for (const change of [
        { voucher_id: ALTERNATE_ID }, { discount_amount: 4_000 }, { code: 'MON10' },
        { category: VoucherCategory.MERCHANT_DISCOUNT },
      ]) {
        const requote = { ...QUOTE, selected_vouchers: [{ ...offer, ...change }, shipping] };
        expect(confirmationKey(SELECTION, requote)).not.toBe(confirmation);
      }
    });

    it('requires reconfirmation when an item or modifier changes and the payable amount matches', () => {
      const [priced, pricedDrink] = QUOTE.items;
      const [egg, sauce] = priced.selected_modifiers;
      const confirmation = confirmationKey(SELECTION, QUOTE);
      for (const change of [
        { name: 'Cơm chiên' },
        { unit_price: 56_000 },
        { line_total: 112_000 },
        { selected_modifiers: [{ ...egg, price: 6_000 }, sauce] },
        { selected_modifiers: [{ ...egg, choice_name: 'Trứng luộc' }, sauce] },
      ]) {
        const requote = { ...QUOTE, items: [{ ...priced, ...change }, pricedDrink] };
        expect(confirmationKey(SELECTION, requote)).not.toBe(confirmation);
      }
    });

    it('detects conflicts on reused request IDs after a change in payment, location, voucher or confirmation', () => {
      const confirmation = confirmationKey(SELECTION, QUOTE);
      const original = requestKey(SELECTION, confirmation);
      const changes = [
        { payment_method: PaymentMethod.WALLET },
        { delivery_lat: 10.775 },
        { voucher_ids: [SHIPPING_VOUCHER_ID, ALTERNATE_ID] },
      ];
      for (const change of changes) {
        expect(requestKey({ ...SELECTION, ...change }, confirmation)).not.toBe(original);
      }
      expect(requestKey(SELECTION, confirmationKey(SELECTION, { ...QUOTE, total_amount: 116_000 })))
        .not.toBe(original);
    });
  });
});
