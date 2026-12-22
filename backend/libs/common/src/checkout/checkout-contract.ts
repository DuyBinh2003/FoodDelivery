export interface CheckoutPaymentCommand {
  action: 'START' | 'RETRY' | 'STATUS' | 'CANCEL';
  order_id: string;
  customer_id: string;
  restaurant_id: string;
  payment_method: 'COD' | 'WALLET' | 'VNPAY' | 'MOMO';
  amount: number;
  expires_at: string;
  request_id: string;
}

export interface CheckoutPaymentReceipt {
  status: 'PENDING_COD' | 'PENDING' | 'PAID' | 'FAILED' | 'CANCELLED' | 'REVIEW';
  order_id: string;
  customer_id: string;
  payment_method: CheckoutPaymentCommand['payment_method'];
  amount: number;
  request_id: string;
  paid_at?: string;
  payment_url?: string;
  transaction_ref?: string;
}

export interface CheckoutPointsCommand {
  action: 'HOLD' | 'COMMIT' | 'RELEASE' | 'RESTORE';
  customer_id: string;
  order_id: string;
  points: number;
}

export interface CheckoutPointsReceipt {
  order_id: string;
  customer_id: string;
  points: number;
  status: 'HELD' | 'COMMITTED' | 'RELEASED' | 'INSUFFICIENT';
}
