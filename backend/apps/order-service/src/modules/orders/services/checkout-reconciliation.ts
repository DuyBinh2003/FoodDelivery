export interface ReconciliationCharge {
  transaction_id: string;
  amount: number;
  paid_at: string;
}

export interface ReconciliationAttempt {
  request_id: string;
  provider_ref: string;
  method: string;
  status: 'PAID' | 'UNPAID' | 'UNKNOWN';
  charges: ReconciliationCharge[];
  source?: 'ADMIN' | 'GATEWAY';
}

export interface ReconciliationCase {
  id: string;
  order_id: string;
  revision: number;
  state: 'OPEN' | 'CONTACT' | 'CANCEL' | 'SEND' | 'RESOLVED' | 'INCIDENT';
  owner_id: string | null;
  first_contact_at: Date | null;
  customer_response_at: Date | null;
  response: 'ACCEPT' | 'DECLINE' | null;
  evidence: ReconciliationAttempt[];
  automatic_evidence: ReconciliationAttempt[];
  accepted_transaction_id: string | null;
  accepted_provider: string | null;
  audit: unknown[];
  next_check_at: Date;
}

export function reconciliationDelay(created: Date, now: Date): number {
  const age = now.getTime() - created.getTime();
  if (age <= 20 * 60000) return 60000;
  return age <= 60 * 60000 ? 300000 : 1800000;
}
