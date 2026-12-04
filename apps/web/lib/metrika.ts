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

export const publicStatisticsSections = [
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

export function publicStatisticsPage(path: string) {
  if (path === '/') return '/';
  const root = publicStatisticsSections.find(
    (name) => path === '/' + name || path.startsWith('/' + name + '/'),
  );
  return root ? '/' + root : null;
}

export function statisticsPage(
  path: string,
  query: Pick<URLSearchParams, 'get'>,
): string | null {
  if (path === '/account/listings') return '/account/listings';
  if (path === '/account') {
    const section = deskSections.find((name) => name === query.get('section'));
    const tab = accountTabs.find(([name]) => name === query.get('tab'));
    return section
      ? '/account/' + section
      : tab
        ? '/account/' + tab[0]
        : '/account';
  }
  return publicStatisticsPage(path);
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
