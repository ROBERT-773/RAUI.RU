import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import Page, { generateMetadata } from './page';

const refresh = vi.hoisted(() => vi.fn());
vi.mock('next/headers', () => ({ headers: async () => new Headers() }));
vi.mock('next/navigation', async (original) => ({
  ...(await original<typeof import('next/navigation')>()),
  useRouter: () => ({ refresh }),
}));

const params = Promise.resolve({ id: '00000000-0000-4000-8000-000000000001' });
const page = () => Page({ params, searchParams: Promise.resolve({}) });

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

test.each([500, 502, 503, 504])(
  'listing API %i keeps the retry action without publishing stale metadata',
  async (status) => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(null, { status })),
    );
    const metadata = await generateMetadata({ params });
    expect(metadata.robots).toEqual({ index: false, follow: true });
    expect(metadata.openGraph).toBeUndefined();
    const { container } = render(await page());
    expect(screen.getByRole('status').textContent).toContain(
      'Объявление временно недоступно',
    );
    expect(
      container.querySelector('script[type="application/ld+json"]'),
    ).toBeNull();
    expect(refresh).not.toHaveBeenCalled();
    const button = screen.getByRole('button', { name: 'Повторить' });
    fireEvent.click(button);
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('status').textContent).toContain(
      'Снова не удалось загрузить объявление',
    );
    fireEvent.click(button);
    expect(refresh).toHaveBeenCalledTimes(2);
  },
);

test('missing listing still returns notFound for both metadata and page', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response(null, { status: 404 })),
  );
  await expect(generateMetadata({ params })).rejects.toThrow(/404/);
  await expect(page()).rejects.toThrow(/404/);
});

test('request limit preserves Retry-After instead of refreshing immediately', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn(
      async () =>
        new Response(null, { status: 429, headers: { 'Retry-After': '18' } }),
    ),
  );
  expect((await generateMetadata({ params })).robots).toEqual({
    index: false,
    follow: true,
  });
  render(await page());
  expect(screen.getByRole('status').textContent).toContain(
    'Повторите через 18 сек.',
  );
  expect(screen.queryByRole('button', { name: 'Повторить' })).toBeNull();
  expect(refresh).not.toHaveBeenCalled();
});

test('listing transport timeout is recoverable, unexpected failures still propagate', async () => {
  const fetch = vi
    .fn()
    .mockRejectedValueOnce(new DOMException('expired', 'TimeoutError'))
    .mockRejectedValueOnce(new TypeError('fetch failed'))
    .mockRejectedValueOnce(new Error('ingress configuration'));
  vi.stubGlobal('fetch', fetch);
  expect((await generateMetadata({ params })).robots).toEqual({
    index: false,
    follow: true,
  });
  render(await page());
  expect(screen.getByRole('button', { name: 'Повторить' })).toBeTruthy();
  await expect(page()).rejects.toThrow('ingress configuration');
});
