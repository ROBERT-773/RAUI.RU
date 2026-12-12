import { expect, test } from 'vitest';
import {
  externalMediaError,
  mediaChanges,
  mediaHref,
} from './listing-external-media';

test('offers public HTTPS links and excludes unsuitable destinations', () => {
  expect(mediaHref('  HTTPS://video.example/c?id=ab#t=3  ')).toBe(
    'HTTPS://video.example/c?id=ab#t=3',
  );
  for (const invalid of [
    'http://video.example/a',
    '//video.example/a',
    'javascript:alert(1)',
    'https://user:pass@example.org/',
    'https://localhost',
    'https://127.1/',
    'https://[::1]/',
    'https://example.local/',
    'https://a.home.arpa/',
    'https://video.example/a\nb',
    'https://video.example\\file',
    'https://video.example/' + 'a'.repeat(2000),
  ]) {
    expect(mediaHref(invalid)).toBeUndefined();
    expect(externalMediaError({ videoUrl: invalid })).toContain('HTTPS');
  }
  expect(
    mediaChanges(
      { virtualTourUrl: ' https://tour.example/a ' },
      {
        videoUrl: 'https://video.example/a',
        virtualTourUrl: 'https://tour.example/a',
      },
    ),
  ).toEqual({ videoUrl: null });
  expect(externalMediaError({})).toBeUndefined();
});
