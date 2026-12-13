import { describe, expect, it, vi, afterEach } from 'vitest';
import {
  entrySource,
  safeCampaign,
  statisticsDeployment,
  statisticsPage,
  webvisorPage,
} from './metrika';
import { GET } from '../app/visitor-statistics/frame/route';
import { contentSecurityPolicy } from './security';

afterEach(() => vi.unstubAllEnvs());

describe('visitor statistics data boundary', () => {
  it('enables only the official deployment origins', () => {
    expect(statisticsDeployment('production', 'https://raui.ru')).toBe(true);
    expect(statisticsDeployment('production', 'https://www.raui.ru')).toBe(
      true,
    );
    expect(statisticsDeployment('production', 'https://test.raui.ru')).toBe(
      false,
    );
    expect(statisticsDeployment('preview', 'https://raui.ru')).toBe(false);
    expect(statisticsDeployment('production', 'http://raui.ru')).toBe(false);
  });
  it.each([
    ['/listings/secret-id', 'phone=79000000000', '/listings'],
    ['/professionals/private-name', '', '/professionals'],
    ['/account', 'tab=messages&thread=private', '/account/messages'],
    ['/account', 'section=company&organization=private', '/account/company'],
    ['/account/listings', 'agency=private', '/account/listings'],
    ['/account', 'tab=unknown&section=constructor', '/account'],
    ['/account/reset-password', 'token=private', null],
    ['/account/verify-email', 'token=private', null],
    ['/admin/support', '', null],
    ['/api/test', '', null],
  ])('maps %s %s to %s', (path, search, expected) => {
    expect(statisticsPage(path!, new URLSearchParams(search!))).toBe(expected);
  });
  it('accepts only fixed campaign labels and public referring domains', () => {
    expect(
      safeCampaign(
        new URLSearchParams(
          'utm_source=vk&utm_medium=cpc&utm_campaign=brand&utm_content=secret&yclid=secret',
        ),
      ),
    ).toBe('utm_source=vk&utm_medium=cpc&utm_campaign=brand');
    expect(
      safeCampaign(
        new URLSearchParams(
          'utm_source=somebody%40example.com&utm_campaign=123456789&utm_term=private',
        ),
      ),
    ).toBe('');
    expect(entrySource('https://yandex.ru/search?text=private').referer).toBe(
      'https://yandex.ru/',
    );
    expect(entrySource('https://www.example.com/path?private').referer).toBe(
      'https://www.example.com/',
    );
    for (const url of [
      'https://person:pw@example.com/',
      'https://10.0.0.1/',
      'https://token.example.com/path',
      'https://example.com:9443/',
      'file:///docs',
      'bad',
    ])
      expect(entrySource(url).referer).toBe('');
    expect(entrySource('')).toEqual({ referer: '', source: 'direct' });
  });
  it('allows the replay tag in the portal document, while keeping the other tags isolated', async () => {
    const request = new Request('https://raui.ru/visitor-statistics/frame');
    vi.stubEnv('DEPLOYMENT_ENV', 'preview');
    vi.stubEnv('SITE_URL', 'https://raui.ru');
    expect(GET(request).status).toBe(404);
    vi.stubEnv('DEPLOYMENT_ENV', 'production');
    expect(GET(new Request(request.url + '?token=private')).status).toBe(404);
    const response = GET(request);
    const policy = response.headers.get('Content-Security-Policy')!;
    expect(policy).toContain('sandbox allow-scripts');
    expect(policy).not.toContain('allow-same-origin');
    expect(policy).not.toContain('mc.yandex.ru');
    expect(response.headers.get('Referrer-Policy')).toBe('no-referrer');
    const nonce = 'YWJjZGVmZ2hpamtsbW5vcA==';
    expect(contentSecurityPolicy(nonce)).not.toContain('mc.yandex.ru');
    const mainPolicy = contentSecurityPolicy(nonce, { metrika: true });
    expect(mainPolicy).toContain('https://mc.yandex.ru');
    expect(mainPolicy).toContain('https://*.webvisor.org');
    expect(mainPolicy).not.toContain('googletagmanager.com');
    expect(mainPolicy).not.toContain('top-fwz1.mail.ru');
  });
  it.each([
    ['/account', 'action=register', true],
    ['/account', 'tab=messages', false],
    ['/account', 'section=wallet', false],
    ['/account', 'action=register&token=private', false],
    ['/account/listings/new', '', true],
    [
      '/account/listings/new',
      'draft=11111111-2222-4333-8444-555555555555',
      true,
    ],
    [
      '/account/listings/new',
      'listing=11111111-2222-4333-8444-555555555555',
      false,
    ],
    ['/account/reset-password', '', false],
    ['/search', 'q=private+address', false],
    ['/services', 'utm_source=yandex', true],
  ])(
    'uses Webvisor on eligible pages only (%s, %s)',
    (path, query, expected) => {
      expect(webvisorPage(path, new URLSearchParams(query))).toBe(expected);
    },
  );
  it('only enables configured providers inside the consented statistics frame', async () => {
    vi.stubEnv('DEPLOYMENT_ENV', 'production');
    vi.stubEnv('SITE_URL', 'https://raui.ru');
    vi.stubEnv('ANALYTICS_METRIKA_ID', '12345678');
    vi.stubEnv('ANALYTICS_VK_PIXEL_ID', '9988766');
    vi.stubEnv('ANALYTICS_GA4_ID', 'G-EXAMPLE123');
    const request = new Request('https://raui.ru/visitor-statistics/frame');
    const response = GET(request);
    const policy = response.headers.get('Content-Security-Policy');
    const html = await response.text();
    expect(html).not.toContain('12345678');
    expect(html).toContain('gaId = "G-EXAMPLE123", vkId = "9988766"');
    expect(policy).toContain('https://www.googletagmanager.com');
    expect(policy).toContain('https://top-fwz1.mail.ru/js/code.js');
    expect(contentSecurityPolicy('YWJjZGVmZ2hpamtsbW5vcA==')).not.toContain(
      'googletagmanager.com',
    );
    vi.stubEnv('ANALYTICS_GA4_ID', '<script>');
    vi.stubEnv('ANALYTICS_VK_PIXEL_ID', '');
    const disabled = GET(request);
    expect(disabled.headers.get('Content-Security-Policy')).not.toContain(
      'googletagmanager.com',
    );
    expect(await disabled.text()).toContain('gaId = "", vkId = ""');
  });
});
