import type { CheckoutQuote, CheckoutSelection } from '@/modules/orders/services/checkout-confirmation.js';

export interface CheckoutPreview {
  selection: CheckoutSelection;
  confirmation: string;
  quote: CheckoutQuote;
}

export interface CheckoutCommand {
  request_id: string;
  selection: CheckoutSelection;
  confirmation: string;
}

export type CheckoutResult =
  | { status: 'READY'; order_id: string; quote: CheckoutQuote }
  | { status: 'RECONFIRM'; preview: CheckoutPreview }
  | { status: 'REJECTED'; http_status: 422 | 503; error: { errorCode: string; message: string; errors?: unknown[] } };

export interface CheckoutAttempt {
  id: string;
  selection: CheckoutSelection;
  confirmation: string;
  result: CheckoutResult | null;
}

export interface CheckoutStore {
  begin(customerId: string, command: CheckoutCommand): Promise<CheckoutAttempt>;
  complete(customerId: string, id: string, result: CheckoutResult): Promise<CheckoutAttempt>;
  lookup(customerId: string, requestId: string): Promise<CheckoutAttempt | null>;
}
