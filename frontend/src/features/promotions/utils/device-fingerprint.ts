const DEVICE_FP_STORAGE_KEY = 'fd_device_fingerprint';

/**
 * Sinh hoặc lấy Device Fingerprint duy nhất trên trình duyệt hiện tại.
 * Tránh dùng chung một chuỗi cứng giữa mọi người dùng web.
 */
export function getOrCreateDeviceFingerprint(): string {
  if (typeof window === 'undefined') {
    return 'ssr_client';
  }

  try {
    const existing = window.localStorage.getItem(DEVICE_FP_STORAGE_KEY);
    if (existing && existing.trim().length > 8) {
      return existing;
    }

    const randomPart =
      typeof window.crypto !== 'undefined' && typeof window.crypto.randomUUID === 'function'
        ? window.crypto.randomUUID()
        : `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 12)}`;

    const fp = `web_${randomPart}`;
    window.localStorage.setItem(DEVICE_FP_STORAGE_KEY, fp);
    return fp;
  } catch (error: unknown) {
    console.warn('[DeviceFingerprint] Unable to access localStorage:', error);
    return `web_session_${Date.now().toString(36)}`;
  }
}
