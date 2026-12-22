export const CHECKOUT_PAYMENT_KEY_PREFIX = 'CHECKOUT-';
export const CHECKOUT_GATEWAY_REFERENCE_PREFIX = 'CKO';

export function isCheckoutGatewayReference(reference: unknown): boolean {
  return typeof reference === 'string' && reference.startsWith(CHECKOUT_GATEWAY_REFERENCE_PREFIX) &&
    /^[a-f0-9]{32}$/.test(reference.slice(CHECKOUT_GATEWAY_REFERENCE_PREFIX.length));
}

export function legacyPaymentUuid(orderInfo?: string): string | undefined {
  return orderInfo?.match(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i)?.[0].toLowerCase();
}
