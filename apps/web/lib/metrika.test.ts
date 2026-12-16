import { describe, expect, it, vi, afterEach } from 'vitest';
import {
  entrySource,
  metrikaOrigin,
  safeCampaign,
  statisticsDeployment,
  statisticsPage,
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
    ['/support/status', '', null],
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
  it('restricts external analytics to the isolated document', async () => {
    const request = new Request('https://raui.ru/visitor-statistics/frame');
    vi.stubEnv('DEPLOYMENT_ENV', 'preview');
    vi.stubEnv('SITE_URL', 'https://raui.ru');
    expect(GET(request).status).toBe(404);
    vi.stubEnv('DEPLOYMENT_ENV', 'production');
    expect(GET(new Request(request.url + '?token=private')).status).toBe(404);
    const response = GET(request);
    const { headers } = response;
    const policy = headers.get('Content-Security-Policy')!;
    const directives = policy.split('; ');
    const nonce = (await response.text()).match(/<script nonce="([^"]+)"/)?.[1];
    expect(nonce).toBeTruthy();
    expect(
      directives.find((directive) => directive.startsWith('script-src ')),
    ).toBe(
      `script-src 'nonce-${nonce}' ${metrikaOrigin}/metrika/tag.js ${metrikaOrigin}/metrika/tag_phono.js`,
    );
    expect(
      directives.filter((directive) => directive.startsWith('frame-src ')),
    ).toEqual([`frame-src ${metrikaOrigin}/metrika/match.html`]);
    expect(headers.get('Referrer-Policy')).toBe('no-referrer');
    expect(directives).toContain('sandbox allow-scripts');
    expect(policy).not.toContain('allow-same-origin');
    expect(contentSecurityPolicy('YWJjZGVmZ2hpamtsbW5vcA==')).not.toContain(
      'mc.yandex.ru',
    );
  });
});
