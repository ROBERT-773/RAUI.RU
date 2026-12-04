import { randomBytes } from 'node:crypto';
import { googleMeasurementId } from '../../../lib/ga4';
import {
  portalOrigin,
  publicStatisticsSections,
  statisticsDeployment,
} from '../../../lib/metrika';

const tagOrigin = 'https://www.googletagmanager.com';
const analyticsOrigin = 'https://*.google-analytics.com';

export function GET(request: Request) {
  const id = googleMeasurementId(process.env.GA4_MEASUREMENT_ID);
  if (
    !id ||
    !statisticsDeployment(process.env.DEPLOYMENT_ENV, process.env.SITE_URL) ||
    new URL(request.url).search
  )
    return new Response(null, { status: 404 });

  const nonce = randomBytes(16).toString('base64');
  const pages = [
    '/',
    ...publicStatisticsSections.map((section) => '/' + section),
  ];
  const policy = [
    "default-src 'none'",
    'sandbox allow-scripts',
    "script-src 'nonce-" + nonce + "' " + tagOrigin + '/gtag/js',
    'connect-src ' + analyticsOrigin,
    'img-src ' + analyticsOrigin,
    'frame-ancestors ' + portalOrigin + ' https://www.raui.ru',
    "form-action 'none'",
    "base-uri 'none'",
  ].join('; ');

  return new Response(
    `<!doctype html><html lang="ru"><head><meta charset="utf-8"><title>РАУИ</title></head><body><script nonce="${nonce}">
    addEventListener('message', function connect(event) {
      if (parent === self || event.source !== parent ||
          ![${JSON.stringify(portalOrigin)}, 'https://www.raui.ru'].includes(event.origin) ||
          event.data !== 'raui-google-statistics' || !event.ports[0]) return;
      removeEventListener('message', connect);
      const id = ${JSON.stringify(id)};
      const allowedPages = new Set(${JSON.stringify(pages)});
      const port = event.ports[0];
      let initialized = false;
      let loading = false, loaded = false, failures = 0;
      window.dataLayer = [];
      function gtag() { window.dataLayer.push(arguments); }
      window.gtag = gtag;
      function load() {
        if (loading || loaded || failures >= 3) return;
        loading = true;
        const tag = document.createElement('script');
        tag.src = ${JSON.stringify(tagOrigin + '/gtag/js?id=')} + id;
        tag.referrerPolicy = 'no-referrer';
        tag.onload = () => { loaded = true; loading = false; };
        tag.onerror = () => {
          tag.remove();
          failures++;
          if (failures < 3) setTimeout(() => { loading = false; load(); }, failures * 1000);
          else {
            loading = false;
            window.dataLayer.length = 0;
          }
        };
        document.head.appendChild(tag);
      }
      port.onmessage = ({ data: page }) => {
        if (!allowedPages.has(page) || failures >= 3 || (!loaded && window.dataLayer.length >= 50)) return;
        const parameters = {
          page_location: ${JSON.stringify(portalOrigin)} + page,
          page_referrer: '',
          page_title: 'РАУИ',
          ignore_referrer: true,
        };
        if (!initialized) {
          initialized = true;
          const denied = {
            analytics_storage: 'denied', ad_storage: 'denied',
            ad_user_data: 'denied', ad_personalization: 'denied',
          };
          gtag('consent', 'default', denied);
          gtag('consent', 'update', { ...denied, analytics_storage: 'granted' });
          gtag('js', new Date());
          gtag('config', id, {
            ...parameters,
            send_page_view: false,
            allow_google_signals: false,
            allow_ad_personalization_signals: false,
          });
        }
        gtag('set', parameters);
        gtag('event', 'page_view', { ...parameters, send_to: id });
        load();
      };
    });
  </script></body></html>`,
    {
      headers: {
        'Content-Type': 'text/html; charset=utf-8',
        'Content-Security-Policy': policy,
        'Referrer-Policy': 'no-referrer',
        'Cache-Control': 'no-store',
        'X-Frame-Options': 'SAMEORIGIN',
        'X-Robots-Tag': 'noindex, nofollow',
      },
    },
  );
}
