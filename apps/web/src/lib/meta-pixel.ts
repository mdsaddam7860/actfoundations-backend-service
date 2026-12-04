export function generateMetaEventId(prefix = 'act'): string {
  return `${prefix}_${Date.now()}_${crypto.randomUUID().slice(0, 8)}`;
}

export function getMetaCookies(): { fbp?: string; fbc?: string } {
  if (typeof document === 'undefined') return {};
  const map = Object.fromEntries(
    document.cookie.split('; ').map((c) => {
      const [k, ...v] = c.split('=');
      return [k, v.join('=')];
    })
  );
  return { fbp: map._fbp, fbc: map._fbc };
}

export function trackPixelEvent(
  eventName: 'ViewContent' | 'InitiateCheckout' | 'Donate' | 'Purchase',
  params: Record<string, unknown>,
  eventId: string,
  hasConsent: boolean
) {
  if (!hasConsent || typeof window === 'undefined' || !(window as any).fbq) return;
  (window as any).fbq('track', eventName, params, { eventID: eventId });
}
