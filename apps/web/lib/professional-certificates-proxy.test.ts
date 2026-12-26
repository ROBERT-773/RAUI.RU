import { afterEach, expect, test, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { GET, PATCH, POST } from '../app/api/[...path]/route';

vi.mock('server-only', () => ({}));

const origin = 'http://localhost:3100';
const upstream = 'http://127.0.0.1:3101';
const id = '502e551b-68c2-48ad-855e-cb9f1ea4ec1a';
const profile = 'ea461cf9-4593-4f20-bc89-64245d67764e';
const owner = '/v1/search/professional-profile/certificates';
const publicFile =
  '/v1/search/professionals/' + profile + '/certificates/' + id;

function fetchCertificate(
  path: string,
  method: 'GET' | 'POST' | 'PATCH' = 'GET',
  body?: object,
  requestOrigin = origin,
) {
  const url = new URL('/api' + path, origin);
  return { GET, POST, PATCH }[method](
    new NextRequest(url, {
      method,
      headers: {
        origin: requestOrigin,
        'content-type': 'application/json',
        cookie: 'raui_session=synthetic',
        'x-csrf-token': 'synthetic',
      },
      ...(body && { body: JSON.stringify(body) }),
    }),
    { params: Promise.resolve({ path: url.pathname.split('/').slice(2) }) },
  );
}

function prepare(fetcher: typeof fetch) {
  vi.stubEnv('API_INTERNAL_URL', upstream);
  vi.stubEnv('DEPLOYMENT_ENV', 'local');
  vi.stubEnv('WEB_ORIGIN', origin);
  vi.stubGlobal('fetch', fetcher);
}

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

test('streams certificate uploads, keeps the authorized visibility route and enforces PDF attachment by path', async () => {
  const upload = {
    filename: 'certificate.pdf',
    title: 'Документ',
    mime: 'application/pdf',
    base64: 'Zml4dHVyZQ==',
  };
  const fetcher = vi
    .fn<typeof fetch>()
    .mockImplementation(async (url, init) => {
      if (url === upstream + owner) {
        expect(init?.body).toBeInstanceOf(ReadableStream);
        expect(new Headers(init?.headers).get('x-csrf-token')).toBe(
          'synthetic',
        );
        expect(await new Response(init?.body).json()).toEqual(upload);
        return Response.json({ id, published: false }, { status: 201 });
      }
      if (init?.method === 'PATCH') {
        expect(url).toBe(upstream + owner + '/' + id);
        expect(await new Response(init.body).json()).toEqual({
          published: true,
        });
        return Response.json({ id, published: true });
      }
      if (url === upstream + publicFile) {
        return new Response('PDF fixture', {
          headers: {
            'Content-Type': 'application/pdf',
            'Content-Disposition': 'inline; filename="original.pdf"',
          },
        });
      }
      return new Response('WebP fixture', {
        headers: { 'Content-Type': 'image/webp' },
      });
    });
  prepare(fetcher);

  expect((await fetchCertificate(owner, 'POST', upload)).status).toBe(201);
  expect(
    (await fetchCertificate(owner + '/' + id, 'PATCH', { published: true }))
      .status,
  ).toBe(200);
  const pdf = await fetchCertificate(publicFile);
  expect(await pdf.text()).toBe('PDF fixture');
  expect(pdf.headers.get('content-type')).toBe('application/pdf');
  expect(pdf.headers.get('content-disposition')).toBe(
    'attachment; filename="certificate.pdf"',
  );
  expect(pdf.headers.get('cache-control')).toBe('private, no-store');
  expect(pdf.headers.get('x-content-type-options')).toBe('nosniff');
  const image = await fetchCertificate(owner + '/' + id);
  expect(image.headers.get('content-type')).toBe('image/webp');
  expect(image.headers.get('content-disposition')).toBeNull();
  expect(image.headers.get('cache-control')).toBe('private, no-store');
});

test('rejects invalid certificate requests and never renders unexpected upstream content', async () => {
  const fetcher = vi.fn<typeof fetch>().mockResolvedValue(
    new Response('<p>unexpected</p>', {
      headers: { 'Content-Type': 'text/html' },
    }),
  );
  prepare(fetcher);
  expect((await fetchCertificate(publicFile + '?file=1')).status).toBe(404);
  expect((await fetchCertificate(owner + '/wrong-id')).status).toBe(404);
  expect(
    (await fetchCertificate(publicFile, 'PATCH', { published: true })).status,
  ).toBe(404);
  expect(
    (
      await fetchCertificate(
        owner + '/' + id,
        'PATCH',
        { published: true },
        'https://other.invalid',
      )
    ).status,
  ).toBe(403);
  expect(fetcher).not.toHaveBeenCalled();
  const rejected = await fetchCertificate(publicFile);
  expect(rejected.status).toBe(502);
  expect(rejected.headers.get('cache-control')).toBe('private, no-store');
  expect(await rejected.text()).not.toContain('unexpected');
});
