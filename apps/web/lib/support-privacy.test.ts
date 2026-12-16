import { NextRequest } from 'next/server';
import { expect, test } from 'vitest';
import { proxy } from '../proxy';

test('applies the receipt referrer policy before resource loading on the ticket route only', async () => {
  const request = (path: string) =>
    proxy(new NextRequest('https://raui.ru' + path));
  const status = await request('/support/status');
  expect(status.headers.get('Referrer-Policy')).toBe('no-referrer');
  expect(status.headers.get('Content-Security-Policy')).toBeTruthy();
  expect((await request('/support')).headers.has('Referrer-Policy')).toBe(
    false,
  );
});
