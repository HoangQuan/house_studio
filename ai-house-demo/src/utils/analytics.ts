/**
 * Google Tag Manager (GTM-KFFKB3FF) + GA4 SPA tracking helper for Ngôi Nhà Số.
 * Pushes SPA `page_view` and custom events cleanly into `window.dataLayer`.
 */

const GA_ID = ((import.meta.env.VITE_GA_MEASUREMENT_ID as string | undefined) || '').trim();

declare global {
  interface Window {
    dataLayer?: unknown[];
    gtag?: (...args: unknown[]) => void;
  }
}

let initialized = false;

export function initGA(): void {
  if (initialized || typeof window === 'undefined') return;
  initialized = true;
  window.dataLayer = window.dataLayer || [];
  if (!window.gtag) {
    window.gtag = function gtag(...args: unknown[]) {
      window.dataLayer!.push(args);
    };
  }
  if (GA_ID && !document.getElementById('ga4-gtag-script')) {
    window.gtag('js', new Date());
    window.gtag('config', GA_ID, { send_page_view: false });
    const script = document.createElement('script');
    script.id = 'ga4-gtag-script';
    script.async = true;
    script.src = `https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(GA_ID)}`;
    document.head.appendChild(script);
  }
}

export function trackPageView(pagePath: string, pageTitle?: string): void {
  if (typeof window === 'undefined') return;
  if (!initialized) initGA();
  const title = pageTitle || document.title;
  const location = window.location.href;
  window.dataLayer?.push({
    event: 'page_view',
    page_path: pagePath,
    page_title: title,
    page_location: location,
  });
  if (GA_ID) {
    window.gtag?.('event', 'page_view', {
      page_path: pagePath,
      page_title: title,
      page_location: location,
    });
  }
}

export function trackEvent(
  eventName: string,
  params?: Record<string, string | number | boolean | undefined>
): void {
  if (typeof window === 'undefined') return;
  if (!initialized) initGA();
  window.dataLayer?.push({
    event: eventName,
    ...(params || {}),
  });
  if (GA_ID) {
    window.gtag?.('event', eventName, params || {});
  }
}
