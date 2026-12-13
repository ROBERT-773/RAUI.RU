import { randomBytes } from 'node:crypto';
import { analyticsConfig } from '../../../lib/analytics-config';
import { analyticsEvents } from '../../../lib/analytics';
import { portalOrigin, statisticsDeployment } from '../../../lib/metrika';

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
  const { ga: gaId, vk: vkId } = analyticsConfig();
  const googleTag = 'https://www.googletagmanager.com';
  const googleCollection =
    'https://www.google-analytics.com https://region1.google-analytics.com';
  const vkTag = 'https://top-fwz1.mail.ru';
  const vendorConnections = [gaId && googleCollection, vkId && vkTag]
    .filter(Boolean)
    .join(' ');
  const policy = [
    "default-src 'none'",
    'sandbox allow-scripts',
    `script-src 'nonce-${nonce}' ${gaId ? ' ' + googleTag : ''}${vkId ? ' ' + vkTag + '/js/code.js' : ''}`,
    'connect-src ' + (vendorConnections || "'none'"),
    'img-src ' + (vendorConnections || "'none'"),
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
      const gaId = ${JSON.stringify(gaId)}, vkId = ${JSON.stringify(vkId)};
      const allowedEvents = ${JSON.stringify(analyticsEvents)};
      let currentPage = '${portalOrigin}/';
      function vendorTag(src) {
        const tag = document.createElement('script');
        tag.src = src;
        tag.referrerPolicy = 'no-referrer';
        document.head.appendChild(tag);
      }
      if (gaId) {
        window.dataLayer = [];
        window.gtag = function () { window.dataLayer.push(arguments); };
        window.gtag('js', new Date());
        window.gtag('config', gaId, {
          send_page_view: false, page_location: currentPage, page_referrer: '',
          allow_google_signals: false, allow_ad_personalization_signals: false
        });
        vendorTag('${googleTag}/gtag/js?id=' + gaId);
      }
      if (vkId) {
        window._tmr = [];
        vendorTag('${vkTag}/js/code.js');
      }
      function vkGoal(goal, listingId) {
        if (vkId) window._tmr.push({ id: vkId, type: 'reachGoal', goal,
          ...(listingId ? { params: { listing_id: listingId } } : {})
        });
      }
      function googleEvent(action, data = {}) {
        if (gaId) window.gtag('event', action, {
          page_location: currentPage, page_referrer: '', ...data, send_to: gaId
        });
      }
      function interaction(value) {
        if (!value || !Object.hasOwn(allowedEvents, value.category) ||
            !allowedEvents[value.category].includes(value.action)) return;
        const listingId = value.category === 'listing' &&
          typeof value.listingId === 'string' &&
          /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(value.listingId)
            ? value.listingId : undefined;
        const params = listingId ? { listing_id: listingId } : {};
        if (value.ga) googleEvent(value.action, {
          ...params, event_category: value.category, ...(listingId ? { event_label: listingId } : {})
        });
        else vkGoal(value.action, listingId);
      }
      port.onmessage = ({ data }) => {
        if (data.interaction) { interaction(data.interaction); return; }
        if (data.url) {
          currentPage = data.url;
          googleEvent('page_view', { page_referrer: data.referer });
          if (vkId) window._tmr.push({ id: vkId, type: 'pageView', url: currentPage, referrer: data.referer });
        }
        if (data.goal) {
          googleEvent(data.goal);
          vkGoal(data.goal);
        }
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
