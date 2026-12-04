import { describe, expect, it, vi, afterEach } from 'vitest';
import {
  entrySource,
  safeCampaign,
  statisticsDeployment,
  statisticsPage,
} from './metrika';
import { GET } from '../app/visitor-statistics/frame/route';
import { GET as googleFrame } from '../app/visitor-statistics/google-frame/route';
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
  it('restricts external analytics to the isolated document', () => {
    const request = new Request('https://raui.ru/visitor-statistics/frame');
    vi.stubEnv('DEPLOYMENT_ENV', 'preview');
    vi.stubEnv('SITE_URL', 'https://raui.ru');
    expect(GET(request).status).toBe(404);
    vi.stubEnv('DEPLOYMENT_ENV', 'production');
    expect(GET(new Request(request.url + '?token=private')).status).toBe(404);
    const headers = GET(request).headers;
    expect(headers.get('Referrer-Policy')).toBe('no-referrer');
    expect(headers.get('Content-Security-Policy')).toContain(
      'sandbox allow-scripts;',
    );
    expect(headers.get('Content-Security-Policy')).not.toContain(
      'allow-same-origin',
    );
    expect(contentSecurityPolicy('YWJjZGVmZ2hpamtsbW5vcA==')).not.toContain(
      'mc.yandex.ru',
    );
  });

  it('only serves the Google frame with a valid ID on the official deployment', async () => {
    const request = new Request(
      'https://raui.ru/visitor-statistics/google-frame',
    );
    vi.stubEnv('DEPLOYMENT_ENV', 'production');
    vi.stubEnv('SITE_URL', 'https://raui.ru');
    for (const id of ['', 'AW-TEST', 'G-TEST?visitor=private']) {
      vi.stubEnv('GA4_MEASUREMENT_ID', id);
      expect(googleFrame(request).status).toBe(404);
    }
    vi.stubEnv('GA4_MEASUREMENT_ID', 'G-TESTONLY123');
    expect(
      googleFrame(new Request(request.url + '?visitor=private')).status,
    ).toBe(404);
    const response = googleFrame(request);
    expect(response.status).toBe(200);
    expect(response.headers.get('Referrer-Policy')).toBe('no-referrer');
    const policy = response.headers.get('Content-Security-Policy');
    expect(policy).toContain('sandbox allow-scripts;');
    expect(policy).not.toContain('allow-same-origin');
    const source = await response.text();
    expect(source).toContain('send_page_view: false');
    expect(source).toContain('allow_google_signals: false');
    expect(source).toContain('allow_ad_personalization_signals: false');
    expect(contentSecurityPolicy('YWJjZGVmZ2hpamtsbW5vcA==')).not.toContain(
      'google-analytics.com',
    );
    vi.stubEnv('DEPLOYMENT_ENV', 'staging');
    expect(googleFrame(request).status).toBe(404);
  });
});
