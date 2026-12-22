/**
 * @file checkout-reconciliation.spec.ts
 * @description Cadence at the automatic handoff boundary and long-running reconciliation.
 * @trace docs/business/payment/README.md
 * @trace docs/engineering/services/order-service.md
 */
import { describe, expect, it } from 'vitest';
import { reconciliationDelay } from '@/modules/orders/services/checkout-reconciliation.js';

describe('Reconciliation retry cadence', () => {
  const created=new Date('2026-01-01T12:00:00.000Z');
  it.each([[15,60000],[20,60000],[21,300000],[60,300000],[61,1800000],[1440,1800000]])(
    'polls again after %s minutes with interval %s', (age,delay) => {
      expect(reconciliationDelay(created,new Date(created.getTime()+age*60000))).toBe(delay);
    },
  );
});
