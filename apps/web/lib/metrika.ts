import { accountTabs } from './account-tabs';
import metrika from '@raui/config/metrika.json';

export const portalCounter = metrika.portalCounter;
export const statisticsFramePath = '/visitor-statistics/frame';
export const portalOrigin = 'https://raui.ru';
export const metrikaOrigin = 'https://mc.yandex.ru';

export function statisticsDeployment(environment?: string, origin?: string) {
  return (
    environment === 'production' &&
    (origin === portalOrigin || origin === 'https://www.raui.ru')
  );
}

const publicSections = [
  'search',
  'snyat',
  'kupit',
  'kupit-kvartiru',
  'snyat-kvartiru',
  'kupit-dom-dacha-zemelnye_uchastki',
  'region',
  'moskva',
  'listings',
  'professionals',
  'hotels',
  'news',
  'articles',
  'services',
];
const deskSections = ['company', 'contacts', 'team', 'clients', 'analytics'];

export function statisticsPage(
  path: string,
  query: Pick<URLSearchParams, 'get'>,
): string | null {
  if (path === '/') return '/';
  if (path === '/account/listings') return '/account/listings';
  if (path === '/account/listings/new') return '/account/listings/new';
  if (path === '/account') {
    const section = deskSections.find((name) => name === query.get('section'));
    const tab = accountTabs.find(([name]) => name === query.get('tab'));
    return section
      ? '/account/' + section
      : tab
        ? '/account/' + tab[0]
        : '/account';
  }
  const root = publicSections.find(
    (name) => path === '/' + name || path.startsWith('/' + name + '/'),
  );
  return root ? '/' + root : null;
}

// Only pre-defined public labels may leave the browser. Campaign names, click IDs,
// search terms and arbitrary UTM values can contain personal information.
const campaignLabels = {
  utm_source: [
    'yandex',
    'google',
    'vk',
    'telegram',
    'newsletter',
    'partner',
    'raui',
  ],
  utm_medium: [
    'cpc',
    'organic',
    'social',
    'email',
    'referral',
    'display',
    'banner',
  ],
  utm_campaign: ['brand', 'catalog', 'launch', 'retargeting'],
};
export function safeCampaign(query: URLSearchParams) {
  const result = new URLSearchParams();
  for (const [key, allowed] of Object.entries(campaignLabels)) {
    const value = query.get(key);
    if (value && allowed.includes(value)) result.set(key, value);
  }
  return result.toString();
}

export function webvisorPage(path: string, query: URLSearchParams) {
  if (path.startsWith('/account/') && path !== '/account/listings/new')
    return false;
  if (!statisticsPage(path, query)) return false;

  const campaign = new URLSearchParams(safeCampaign(query));
  return [...query].every(
    ([key, value]) =>
      campaign.get(key) === value ||
      (path === '/account' && key === 'action' && value === 'register') ||
      (path === '/account' && key === 'social' && value === 'profile-ready') ||
      (path === '/account/listings/new' &&
        key === 'draft' &&
        /^(?:browser-)?[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(
          value,
        )),
  );
}

export function entrySource(referrer: string) {
  if (!referrer) return { referer: '', source: 'direct' };
  try {
    const url = new URL(referrer);
    if (statisticsDeployment('production', url.origin))
      return { referer: portalOrigin + '/', source: 'internal' };
    // Nested tenant names, credentials, IP addresses and private hosts may identify a visitor.
    if (
      !/^https?:$/.test(url.protocol) ||
      url.username ||
      url.password ||
      url.port ||
      !/^(?:www\.)?[a-z][a-z0-9-]*\.(?:ru|рф|xn--p1ai|com|net|org|de|fr|kz|by|su|uz|am|az|ge|kg|uk|com\.au|co\.uk)$/i.test(
        url.hostname,
      )
    )
      return { referer: '', source: 'referral' };
    return { referer: url.origin + '/', source: 'referral' };
  } catch {
    return { referer: '', source: 'unknown' };
  }
}

export const statisticsGoals = [
  'login_success',
  'registration_success',
  'listing_created',
  'listing_submitted',
  'message_sent',
] as const;
export type StatisticsGoal = (typeof statisticsGoals)[number];
export const goalEvent = 'raui-statistics-goal';

export function recordStatisticsGoal(goal: StatisticsGoal) {
  if (typeof window !== 'undefined' && statisticsGoals.includes(goal)) {
    window.dispatchEvent(new CustomEvent(goalEvent, { detail: goal }));
  }
}
