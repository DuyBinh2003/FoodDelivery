export interface ReconciliationCharge {
  transaction_id: string;
  amount: number;
  paid_at: string;
}

export interface ReconciliationAttempt {
  request_id: string;
  provider_ref: string | null;
  method: string;
  status: 'PAID' | 'UNPAID' | 'UNKNOWN';
  charges: ReconciliationCharge[];
}

export interface ReconciliationEvidence {
  order_id: string;
  customer_id: string;
  attempts: ReconciliationAttempt[];
  retry_after_seconds?: number;
}
