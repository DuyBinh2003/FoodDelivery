import { createHash } from 'node:crypto';
import type { CheckoutQuoteDto } from '@/modules/orders/dto/checkout-quote.dto.js';
import type { CheckoutQuoteUseCase } from '@/modules/orders/usecases/checkout-quote.usecase.js';

export type CheckoutQuote = Awaited<ReturnType<CheckoutQuoteUseCase['execute']>>;

export type CheckoutSelection = Omit<CheckoutQuoteDto, 'items'> & {
  items: (CheckoutQuoteDto['items'][number] & { notes?: string })[];
  recipient_name: string;
  recipient_phone: string;
  note?: string;
};

function hash(parts: readonly unknown[]): string {
  return createHash('sha256').update(JSON.stringify(parts)).digest('hex');
}

function deliveryLines(items: CheckoutSelection['items']): string[] {
  // A sum of individually valid quantities can exceed Number.MAX_SAFE_INTEGER for free items.
  const quantities = new Map<string, bigint>();
  for (const item of items) {
    const modifiers = (item.selected_modifiers ?? [])
      .map(({ group_id, choice_id }) => JSON.stringify([group_id, choice_id]))
      .sort();
    const variant = JSON.stringify([item.menu_item_id, modifiers, item.notes?.trim() ?? '']);
    const quantity = (quantities.get(variant) ?? 0n) + BigInt(item.quantity);
    quantities.set(variant, quantity);
  }
  return Array.from(quantities, ([variant, quantity]) => JSON.stringify([variant, quantity.toString()])).sort();
}

function pricedLines(items: CheckoutQuote['items']): string[] {
  const lines = new Map<string, { quantity: bigint; lineTotal: number }>();
  for (const item of items) {
    const modifiers = item.selected_modifiers
      .map(({ group_id, choice_id, group_name, choice_name, price }) =>
        JSON.stringify([group_id, choice_id, group_name, choice_name, price]))
      .sort();
    const variant = JSON.stringify([
      item.menu_item_id, item.name, item.category_id, item.category_name, item.unit_price, modifiers,
    ]);
    const line = lines.get(variant) ?? { quantity: 0n, lineTotal: 0 };
    line.quantity += BigInt(item.quantity);
    line.lineTotal += item.line_total;
    lines.set(variant, line);
  }
  return Array.from(lines, ([variant, { quantity, lineTotal }]) =>
    JSON.stringify([variant, quantity.toString(), lineTotal])).sort();
}

export function deliveryKey(input: CheckoutSelection): string {
  return hash([
    'delivery',
    input.restaurant_id,
    input.recipient_name.trim(),
    input.recipient_phone.trim(),
    input.delivery_address.trim(),
    input.note?.trim() ?? '',
    deliveryLines(input.items),
  ]);
}

export function confirmationKey(input: CheckoutSelection, quote: CheckoutQuote): string {
  const vouchers = quote.selected_vouchers
    .map(({ voucher_id, code, name, category, discount_amount }) =>
      JSON.stringify([voucher_id, code, name, category, discount_amount]))
    .sort();

  // The confirmed quote binds the applied points after any adjustment.
  return hash([
    'confirmation',
    deliveryKey(input),
    input.payment_method,
    input.delivery_lat,
    input.delivery_lng,
    pricedLines(quote.items),
    vouchers,
    quote.subtotal,
    quote.delivery_fee,
    quote.food_discount_amount,
    quote.shipping_discount_amount,
    quote.points_used,
    quote.points_discount,
    quote.final_subtotal,
    quote.final_delivery_fee,
    quote.total_amount,
  ]);
}

export function requestKey(input: CheckoutSelection, confirmation: string): string {
  return hash([
    'request',
    deliveryKey(input),
    input.payment_method,
    input.delivery_lat,
    input.delivery_lng,
    (input.voucher_ids ?? []).slice().sort(),
    input.points_to_use ?? 0,
    confirmation,
  ]);
}
