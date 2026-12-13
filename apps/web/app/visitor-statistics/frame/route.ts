import { randomBytes } from 'node:crypto';
import {
  metrikaOrigin,
  portalCounter,
  portalOrigin,
  statisticsDeployment,
} from '../../../lib/metrika';

// The tag lives in a document with no DOM from the portal, no parent referrer
// and an opaque security origin. It receives only the parent's dedicated port.
export function GET(request: Request) {
  const url = new URL(request.url);
  if (
    !statisticsDeployment(process.env.DEPLOYMENT_ENV, process.env.SITE_URL) ||
    url.search
  )
    return new Response(null, { status: 404 });
  const nonce = randomBytes(16).toString('base64');
  const policy = [
    "default-src 'none'",
    'sandbox allow-scripts',
    `script-src 'nonce-${nonce}' ${metrikaOrigin}/metrika/tag.js ${metrikaOrigin}/metrika/tag_phono.js`,
    'connect-src ' + metrikaOrigin,
    'img-src ' + metrikaOrigin,
    `frame-src ${metrikaOrigin}/metrika/match.html`,
    'frame-ancestors ' + portalOrigin + ' https://www.raui.ru',
    "form-action 'none'",
    "base-uri 'none'",
  ].join('; ');
  return new Response(
    `<!doctype html><html lang="ru"><head><meta charset="utf-8"><title></title></head><body><script nonce="${nonce}">
    addEventListener('message', function connect(event) {
      if (parent === self || event.source !== parent ||
          !['https://raui.ru', 'https://www.raui.ru'].includes(event.origin) ||
          event.data !== 'raui-statistics' || !event.ports[0]) return;
      removeEventListener('message', connect);
      const port = event.ports[0];
      const id = ${portalCounter};
      let ready = false, loading = false, retries = 0, pending = [];
      function send(item) {
        if (item.goal) window.ym(id, 'reachGoal', item.goal);
        else window.ym(id, 'hit', item.url, {
          referer: item.referer, title: '',
          ...(item.source ? { params: { entry_source: item.source } } : {})
        });
      }
      function load() {
        if (loading || ready) return;
        loading = true;
        const tag = document.createElement('script');
        tag.src = '${metrikaOrigin}/metrika/tag.js';
        tag.referrerPolicy = 'no-referrer';
        tag.onload = () => {
          window.ym(id, 'init', { defer: true, clickmap: false, trackLinks: false,
            accurateTrackBounce: false, childIframe: false, ecommerce: false,
            webvisor: false, sendTitle: false, trackHash: false, disableYtm: true });
          ready = true;
          pending.forEach(send);
          pending = [];
        };
        tag.onerror = () => {
          tag.remove();
          if (++retries <= 2) setTimeout(() => { loading = false; load(); }, retries * 1000);
          else loading = false;
        };
        document.head.appendChild(tag);
      }
      window.ym = function () { (window.ym.a ||= []).push(arguments); };
      window.ym.l = Date.now();
      port.onmessage = ({ data }) => {
        if (ready) send(data);
        else { if (pending.length < 50) pending.push(data); load(); }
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
