import { randomUUID } from 'node:crypto';
import type { CheckoutPaymentCommand, CheckoutPaymentReceipt } from '@/common/checkout/checkout-contract.js';
import { PaymentMethod } from '@/modules/orders/dto/create-order.dto.js';
import { OrderStatus, type AppliedVoucherSnapshot } from '@/modules/orders/entities/order.entity.js';
import type { InflightOrderData } from '@/modules/orders/repositories/order.redis.repository.js';
import type { CheckoutSelection, CheckoutQuote } from '@/modules/orders/services/checkout-confirmation.js';

export interface CheckoutSession {
  customer_id: string;
  restaurant_id: string;
  attempt_id: string;
  order_id: string;
  created_at: Date;
  expires_at: Date;
  selection: CheckoutSelection;
  quote: CheckoutQuote;
  phase: 'HOLDING' | 'CHARGING' | 'PENDING' | 'FAILED' | 'CANCELLING' | 'RELEASING' |
    'CANCELLED' | 'REVIEW' | 'COMMITTING' | 'HANDOFF' | 'NOTIFYING' | 'SENT';
  payment_request_id: string;
  payment_action: 'START' | 'RETRY';
  receipt: CheckoutPaymentReceipt | null;
  vouchers: AppliedVoucherSnapshot[];
  handoff: InflightOrderData | null;
  reason: string | null;
  revision: number;
}

export type SessionChange = Pick<CheckoutSession, 'phase'> & Partial<Pick<CheckoutSession,
  'payment_request_id' | 'payment_action' | 'receipt' | 'reason' | 'handoff' | 'vouchers'>>;

export function paymentCommand(s: CheckoutSession, action: CheckoutPaymentCommand['action']): CheckoutPaymentCommand {
  const method = s.selection.payment_method;
  return {
    action, order_id: s.order_id, request_id: s.payment_request_id,
    customer_id: s.customer_id, restaurant_id: s.restaurant_id,
    payment_method: method === PaymentMethod.CASH ? 'COD' : method,
    amount: s.quote.total_amount, expires_at: s.expires_at.toISOString(),
  };
}

export function handoffOrder(s: CheckoutSession): InflightOrderData {
  const { quote, selection, vouchers } = s;
  const total = (key: 'platform_funded' | 'merchant_funded' | 'partner_funded') =>
    vouchers.reduce((sum, voucher) => sum + voucher[key], 0);
  return {
    id: s.order_id, customer_id: s.customer_id, restaurant_id: s.restaurant_id,
    driver_id: null, status: OrderStatus.PENDING,
    delivery_address: selection.delivery_address, delivery_lat: selection.delivery_lat, delivery_lng: selection.delivery_lng,
    recipient_name: selection.recipient_name, recipient_phone: selection.recipient_phone,
    note: selection.note ?? null, payment_method: paymentCommand(s, 'STATUS').payment_method,
    subtotal: quote.subtotal, delivery_fee: quote.delivery_fee,
    points_used: quote.points_used, points_discount: quote.points_discount,
    voucher_id: vouchers[0]?.voucher_id ?? null,
    voucher_code: vouchers.length ? vouchers.map(v => v.code).join('+').slice(0, 50) : null,
    voucher_discount: quote.food_discount_amount + quote.shipping_discount_amount,
    food_discount: quote.food_discount_amount, shipping_discount: quote.shipping_discount_amount,
    platform_voucher_discount: total('platform_funded'), merchant_voucher_discount: total('merchant_funded'),
    partner_voucher_discount: total('partner_funded'), applied_vouchers: vouchers, total_amount: quote.total_amount,
    items: quote.items.map((item, index) => ({
      id: randomUUID(), menu_item_id: item.menu_item_id, name: item.name, category: item.category_name,
      quantity: item.quantity, unit_price: item.unit_price, notes: selection.items[index].notes,
      options: item.selected_modifiers.map(option => option.group_name + ': ' + option.choice_name),
    })),
    created_at: s.created_at.toISOString(), updated_at: new Date().toISOString(),
  };
}
