import { afterEach, expect, test, vi } from 'vitest';
afterEach(() => {
  vi.unstubAllGlobals();
  sessionStorage.clear();
  vi.resetModules();
});
type TestFetch = (
  url: string,
  request?: RequestInit,
) => Promise<ReturnType<typeof reply>>;
const reply = (value: unknown = {}, status = 200) => ({
  ok: status >= 200 && status < 300,
  status,
  headers: new Headers(),
  json: async () => value,
});

test.each([
  ['v1/media', 'PROHIBITED_IMAGE', 'Фотография нарушает правила портала'],
  ['v1/media', 'PERSON_IN_IMAGE', 'Пожалуйста, загрузите фото без людей.'],
  [
    'v1/media/active-edit/rev',
    'NOT_REAL_ESTATE',
    'Фотография не относится к недвижимости.',
  ],
  [
    'v1/media/active-edit/rev',
    'PERSON_IN_IMAGE',
    'Пожалуйста, загрузите фото без людей.',
  ],
] as const)(
  'a known rejection of a listing image has a safe message at %s',
  async (path, code, expected) => {
    const fetcher = vi
      .fn()
      .mockResolvedValueOnce(reply({ csrfToken: 'test' }))
      .mockResolvedValueOnce(
        reply({ code, message: 'internal error', accountBlocked: false }, 422),
      );
    vi.stubGlobal('fetch', fetcher);
    const { api, ListingImageError } = await import('./client');
    const error = await api(path, 'POST', {}).catch((e) => e);
    if (!(error instanceof ListingImageError))
      throw new Error('Expected a listing image refusal');
    expect(error).toMatchObject({ status: 422, code, accountBlocked: false });
    expect(error.message).toContain(expected);
    expect(error.message).not.toContain('internal error');
  },
);

test.each([
  [
    'v1/media',
    'HEIC_CONVERSION_FAILED',
    400,
    'Не удалось прочитать фото HEIC/HEIF',
  ],
  [
    'v1/media/active-edit/rev',
    'HEIC_CONVERSION_BUSY',
    503,
    'Обработка HEIC временно занята',
  ],
] as const)(
  'shows a safe conversion error for %s',
  async (path, code, status, text) => {
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValueOnce(reply({ csrfToken: 'test' }))
        .mockResolvedValueOnce(
          reply({ code, message: 'internal decoder error' }, status),
        ),
    );
    const { api } = await import('./client');
    await expect(api(path, 'POST', {})).rejects.toMatchObject({
      status,
      message: expect.stringContaining(text),
    });
  },
);

test.each([
  ['v1/account/listing-drafts/draft', 'PUT', 'form.terms.checkInTime', true],
  ['v1/listings/one/active-edit', 'PATCH', 'terms.checkOutTime', true],
  ['v1/listings', 'POST', 'terms.checkInTime', true],
  ['v1/listings', 'POST', 'terms.contactName', false],
  ['v1/account/contact-settings', 'PUT', 'terms.checkOutTime', false],
] as const)(
  'keeps time validation guidance scoped to %s and %s %s',
  async (path, method, field, applies) => {
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValueOnce(reply({ csrfToken: 'test' }))
        .mockResolvedValueOnce(
          reply({ fields: [{ path: field, message: 'private details' }] }, 400),
        ),
    );
    const { api } = await import('./client');
    await expect(api(path, method, {})).rejects.toMatchObject({
      status: 400,
      message: applies
        ? 'Проверьте время заезда и выезда. Для посуточной аренды укажите время от 00:00 до 23:59 или оставьте поле пустым.'
        : 'Не удалось выполнить запрос. Попробуйте ещё раз.',
    });
  },
);

test('only a listing submission exposes the moderated refusal and committed version', async () => {
  const request = {
    code: 'PROHIBITED_CONTENT',
    message: 'Объявление отклонено.',
    accountBlocked: true,
    status: 'rejected',
    version: 6,
  };
  const fetcher = vi.fn(async (url: string) =>
    url.endsWith('csrf') ? reply({ csrfToken: 'test' }) : reply(request, 422),
  );
  vi.stubGlobal('fetch', fetcher);
  const { api } = await import('./client');
  await expect(
    api('v1/listings/abc/transitions', 'POST', {}),
  ).rejects.toMatchObject({
    message: request.message,
    accountBlocked: true,
    rejectedVersion: 6,
    status: 422,
  });
  await expect(api('v1/account', 'PATCH', {})).rejects.toMatchObject({
    message: 'Не удалось выполнить запрос. Попробуйте ещё раз.',
  });
});

test.each(['v1/search', 'v1/search/map', 'v1/search/selection'])(
  'sends the public read-only POST for %s without cookies or a CSRF probe',
  async (path) => {
    const fetcher = vi.fn(async () => Response.json({ items: [] }));
    vi.stubGlobal('fetch', fetcher);
    const { api } = await import('./client');
    await expect(api(path, 'POST', { limit: 1 })).resolves.toEqual({
      items: [],
    });
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(fetcher).toHaveBeenCalledWith(
      '/api/' + path,
      expect.objectContaining({ method: 'POST', credentials: 'omit' }),
    );
  },
);

test('a credentials mutation with 429 exposes Retry-After without retrying', async () => {
  const fetcher = vi.fn(
    async () =>
      new Response(null, {
        status: 429,
        headers: { 'Retry-After': '20' },
      }),
  );
  vi.stubGlobal('fetch', fetcher);
  const { api } = await import('./client');
  await expect(api('v1/auth/login', 'POST', {})).rejects.toMatchObject({
    status: 429,
    retryAfterSeconds: 20,
  });
  expect(fetcher).toHaveBeenCalledTimes(1);
});

test('checks the session before transmitting a private inquiry body', async () => {
  const fetcher = vi
    .fn<TestFetch>()
    .mockResolvedValueOnce(reply({}, 401))
    .mockResolvedValueOnce(reply({ csrfToken: 'test-session' }))
    .mockResolvedValueOnce(reply({ threadId: 'thread' }, 201));
  vi.stubGlobal('fetch', fetcher);
  const { api } = await import('./client');
  const send = () =>
    api(
      'v1/account/inquiries/listing',
      'POST',
      { body: 'Черновик' },
      { requireSession: true },
    );
  await expect(send()).rejects.toMatchObject({ status: 401 });
  expect(fetcher).toHaveBeenCalledTimes(1);
  expect(fetcher.mock.calls[0]![0]).toBe('/api/v1/auth/csrf');
  await expect(send()).resolves.toEqual({ threadId: 'thread' });
  expect(fetcher).toHaveBeenCalledTimes(3);
  expect(fetcher.mock.calls[2]![1]).toMatchObject({
    method: 'POST',
    body: JSON.stringify({ body: 'Черновик' }),
    headers: { 'X-CSRF-Token': 'test-session' },
  });
});

test('only the protection for an existing account requests the document screen', async () => {
  const notified = vi.fn();
  window.addEventListener('raui-documents-required', notified);
  try {
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValueOnce(
          reply({ code: 'registration_acceptance_required' }, 428),
        )
        .mockResolvedValueOnce(
          reply({ code: 'account_documents_required' }, 428),
        ),
    );
    const { api } = await import('./client');
    await expect(
      api('v1/auth/email-sign-in/confirm', 'POST', {}),
    ).rejects.toMatchObject({ status: 428 });
    expect(notified).not.toHaveBeenCalled();
    await expect(api('v1/listings/mine')).rejects.toMatchObject({
      status: 428,
    });
    expect(notified).toHaveBeenCalledTimes(1);
  } finally {
    window.removeEventListener('raui-documents-required', notified);
  }
});

test('HTTP failures expose status without exposing backend error details', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => reply({ message: 'private provider details' }, 401)),
  );
  const { api } = await import('./client');
  await expect(api('v1/auth/me')).rejects.toMatchObject({
    status: 401,
    message: 'Войдите в аккаунт, чтобы продолжить.',
  });
});

test('a guest session probe produces the local sign-in state without parsing an empty body', async () => {
  const json = vi.fn();
  const fetcher = vi.fn(async () => ({ status: 204, ok: true, json }));
  vi.stubGlobal('fetch', fetcher);
  const { api } = await import('./client');
  await expect(api('v1/auth/me')).rejects.toMatchObject({ status: 401 });
  await expect(
    api('v1/account/listing-marks?ids=example'),
  ).rejects.toMatchObject({ status: 401 });
  await expect(
    api('v1/account/collections/recent', 'POST', {}, { requireSession: true }),
  ).rejects.toMatchObject({ status: 401 });
  expect(fetcher).toHaveBeenCalledTimes(3);
  expect(json).not.toHaveBeenCalled();
});

test.each([
  {
    limit: 10,
    message:
      'Достигнут лимит черновиков. Можно сохранить до 10 объектов. Продолжите или удалите один из черновиков.',
  },
  {
    limit: undefined,
    message:
      'Достигнут лимит черновиков. Продолжите или удалите один из черновиков.',
  },
])(
  'uses the server draft limit $limit in a recoverable conflict',
  async ({ limit, message }) => {
    vi.stubGlobal(
      'fetch',
      vi
        .fn<TestFetch>()
        .mockResolvedValueOnce(reply({ csrfToken: 'test-session' }))
        .mockResolvedValueOnce(
          reply({ code: 'LISTING_DRAFT_LIMIT_EXCEEDED', limit }, 409),
        ),
    );
    const { api } = await import('./client');
    await expect(
      api('v1/account/listing-drafts/local', 'PUT', {}),
    ).rejects.toMatchObject({
      status: 409,
      limit,
      message,
    });
  },
);

test('seller contact errors distinguish disabled messages, stale selection, and listings which need a phone', async () => {
  const listing = {
    id: '5ae72277-e111-4272-8bdb-4ebfacb79afa',
    title: 'Квартира с террасой',
  };
  vi.stubGlobal(
    'fetch',
    vi
      .fn()
      .mockResolvedValueOnce(reply({ code: 'LISTING_MESSAGES_DISABLED' }, 403))
      .mockResolvedValueOnce(
        reply({ code: 'LISTING_CONTACT_SELECTION_CHANGED' }, 409),
      )
      .mockResolvedValueOnce(
        reply(
          {
            code: 'contact_phone_required',
            total: 2,
            listings: [listing, { id: 'invalid', title: 'Ignore' }],
          },
          409,
        ),
      ),
  );
  const { api, ListingContactSelectionChangedError } = await import('./client');
  await expect(api('v1/account/inquiries/' + listing.id)).rejects.toMatchObject(
    { status: 403, message: 'Автор принимает только звонки.' },
  );
  await expect(
    api('v1/listings/' + listing.id + '/contact-settings'),
  ).rejects.toBeInstanceOf(ListingContactSelectionChangedError);
  await expect(api('v1/account/contact-settings')).rejects.toMatchObject({
    status: 409,
    total: 2,
    listings: [listing],
  });
});

test('a URL on an unapproved feed host gives safe administrator guidance', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () =>
      reply(
        {
          code: 'feed_host_not_approved',
          message: 'https://private.example?token=secret',
        },
        400,
      ),
    ),
  );
  const { api } = await import('./client');
  for (const path of [
    'v1/account/feeds/link',
    'v1/organizations/org-1/feeds/link',
  ]) {
    await expect(api(path)).rejects.toMatchObject({
      status: 400,
      message:
        'Домен выгрузки ещё не разрешён. Попросите администратора RAUI разрешить загрузку с этого домена.',
    });
  }
});

test('known publication quota conflict uses safe guidance instead of backend details', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () =>
      reply(
        {
          code: 'OWNER_PUBLICATION_QUOTA_EXCEEDED',
          message: 'private database details',
        },
        409,
      ),
    ),
  );
  const { api } = await import('./client');
  await expect(
    api('v1/admin/moderation/example/decision'),
  ).rejects.toMatchObject({
    status: 409,
    monthly: false,
    message:
      'Разрешено одно активное объявление. Чтобы освободить место, приостановите действующее объявление.',
  });
});

for (const [status, code] of [
  [409, 'STALE_VERSION'],
  [503, 'OWNER_PUBLICATION_QUOTA_EXCEEDED'],
] as const)
  test(`unrelated failure ${status}/${code} retains generic safe guidance`, async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => reply({ code, message: 'private details' }, status)),
    );
    const { api } = await import('./client');
    await expect(api('v1/example')).rejects.toMatchObject({
      status,
      message: 'Не удалось выполнить запрос. Попробуйте ещё раз.',
    });
  });

test.each([
  ['sms/confirm', 'phone_otp_locked', 'verification', undefined, 900, 900],
  ['sms/confirm', 'phone_otp_locked', 'verification', '72', 900, 72],
  ['sms', 'phone_otp_rate_limited', 'cooldown', '42', undefined, 42],
  ['sms', 'phone_otp_rate_limited', 'hourly', undefined, 1510, 1510],
])(
  'preserves staff SMS limit details for %s / %s / %s / %s',
  async (route, code, limitReason, header, seconds, expected) => {
    const result = reply(
      {
        code,
        limitReason: code === 'phone_otp_locked' ? undefined : limitReason,
        retryAfterSeconds: seconds,
      },
      429,
    );
    if (header) result.headers.set('Retry-After', header);
    const fetch = vi.fn(async () => result);
    vi.stubGlobal('fetch', fetch);
    const { api } = await import('./client');
    await expect(
      api('v1/auth/staff-sign-in/' + route, 'POST', {}),
    ).rejects.toMatchObject({
      status: 429,
      retryAfterSeconds: expected,
      limitReason,
    });
    expect(fetch).toHaveBeenCalledTimes(1);
  },
);

test.each([
  ['v1/auth/phone-sign-in', 'phone_otp_rate_limited'],
  ['v1/auth/email-sign-in', 'email_sign_in_rate_limited'],
])('uses the retry time from %s without a session', async (path, code) => {
  const fetch = vi.fn(async () => reply({ code, retryAfterSeconds: 60 }, 429));
  vi.stubGlobal('fetch', fetch);
  const { api } = await import('./client');
  await expect(api(path, 'POST', {})).rejects.toMatchObject({
    status: 429,
    retryAfterSeconds: 60,
  });
  expect(fetch).toHaveBeenCalledTimes(1);
});

test.each([
  'v1/auth/phone-sign-in',
  'v1/auth/verification/phone/otp',
  'v1/account/contact-phones/request',
])('preserves a full-day SMS Retry-After from %s', async (path) => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () =>
      reply(
        {
          code: 'phone_otp_rate_limited',
          limitReason: 'daily',
          retryAfterSeconds: 86400,
        },
        429,
      ),
    ),
  );
  const { api } = await import('./client');
  await expect(api(path)).rejects.toMatchObject({
    status: 429,
    retryAfterSeconds: 86400,
    limitReason: 'daily',
  });
});

test('restored session without storage bootstraps before mutation', async () => {
  const fetch = vi.fn<TestFetch>(async (url) =>
    reply(url.endsWith('/csrf') ? { csrfToken: 'restored' } : { ok: true }),
  );
  vi.stubGlobal('fetch', fetch);
  const { api } = await import('./client');
  await api('v1/account/preferences', 'PATCH', { in_app: true });
  expect(fetch.mock.calls.map(([url]) => url)).toEqual([
    '/api/v1/auth/csrf',
    '/api/v1/account/preferences',
  ]);
  expect(fetch.mock.calls[1]?.[1]).toMatchObject({
    headers: { 'X-CSRF-Token': 'restored' },
  });
  expect(sessionStorage.getItem('raui_csrf')).toBeNull();
});

test('concurrent mutations share recovery but each later wave refreshes identity', async () => {
  let identity = 'A';
  let release!: () => void;
  const wait = new Promise<void>((resolve) => {
    release = resolve;
  });
  const requests: { url: string; token: string | undefined }[] = [];
  const fetch = vi.fn(async (url: string, request?: RequestInit) => {
    requests.push({
      url,
      token: (request?.headers as Record<string, string>)?.['X-CSRF-Token'],
    });
    if (url.endsWith('/csrf')) {
      await wait;
      return reply({ csrfToken: identity });
    }
    return reply();
  });
  vi.stubGlobal('fetch', fetch);
  const { api, setCsrf } = await import('./client');
  setCsrf('stale');
  const pending = Promise.all([
    api('v1/first', 'POST'),
    api('v1/second', 'DELETE'),
  ]);
  expect(requests).toHaveLength(1);
  release();
  await pending;
  expect(requests.slice(1).map((r) => r.token)).toEqual(['A', 'A']);
  identity = 'B';
  await api('v1/third', 'PATCH');
  expect(requests.at(-1)?.token).toBe('B');
  expect(requests.filter((r) => r.url.endsWith('/csrf'))).toHaveLength(2);
});

for (const status of [401, 503])
  test(`recovery ${status} ${status === 401 ? 'allows anonymous request without stale token' : 'fails closed'}`, async () => {
    const fetch = vi.fn<TestFetch>(async (url) =>
      url.endsWith('/csrf') ? reply({}, status) : reply(),
    );
    vi.stubGlobal('fetch', fetch);
    const { api, setCsrf } = await import('./client');
    setCsrf('stale');
    if (status === 503) {
      await expect(api('v1/account/preferences', 'PATCH')).rejects.toThrow();
      expect(fetch).toHaveBeenCalledTimes(1);
    } else {
      await api('v1/account/preferences', 'PATCH');
      expect(fetch.mock.calls[1]?.[1]).toMatchObject({
        headers: { 'Content-Type': 'application/json' },
      });
      expect(
        (fetch.mock.calls[1]?.[1] as RequestInit).headers,
      ).not.toHaveProperty('X-CSRF-Token');
    }
  });

test('failed mutation is never replayed', async () => {
  const fetch = vi.fn<TestFetch>(async (url) =>
    url.endsWith('/csrf') ? reply({ csrfToken: 'token' }) : reply({}, 403),
  );
  vi.stubGlobal('fetch', fetch);
  const { api } = await import('./client');
  await expect(api('v1/account/preferences', 'PATCH')).rejects.toThrow();
  expect(fetch).toHaveBeenCalledTimes(2);
});

test('public credential and challenge routes and reads do not bootstrap', async () => {
  const fetch = vi.fn<TestFetch>(async () => reply());
  vi.stubGlobal('fetch', fetch);
  const { api } = await import('./client');
  for (const route of [
    'login',
    'register',
    'password-reset',
    'password-reset/confirm',
    'verification/email/confirm',
  ])
    await api('v1/auth/' + route, 'POST');
  await api('v1/auth/me');
  expect(fetch.mock.calls.some(([url]) => String(url).endsWith('/csrf'))).toBe(
    false,
  );
});

test('malformed recovery token fails closed', async () => {
  const fetch = vi.fn(async () => reply({}));
  vi.stubGlobal('fetch', fetch);
  const { api } = await import('./client');
  await expect(api('v1/account/preferences', 'PATCH')).rejects.toThrow();
  expect(fetch).toHaveBeenCalledTimes(1);
});

test('critical mutation forwards the same caller idempotency key with recovered CSRF', async () => {
  const fetch = vi.fn<TestFetch>(async (url) =>
    reply(url.endsWith('/csrf') ? { csrfToken: 'current' } : {}),
  );
  vi.stubGlobal('fetch', fetch);
  const { api } = await import('./client');
  await api(
    'v1/listings',
    'POST',
    { title: 'Объект' },
    { idempotencyKey: 'stable-request-key' },
  );
  expect(fetch.mock.calls[1]?.[1]).toMatchObject({
    headers: {
      'X-CSRF-Token': 'current',
      'Idempotency-Key': 'stable-request-key',
    },
  });
});

for (const [status, code, message] of [
  [400, 'phone_otp_invalid', 'Код недействителен или срок его действия истёк.'],
  [
    409,
    'phone_otp_contact_unavailable',
    'Не удалось подтвердить этот телефон. Обратитесь в поддержку.',
  ],
  [
    503,
    'phone_otp_unavailable',
    'SMS сейчас недоступно. Повторите запрос позже.',
  ],
  [
    429,
    'phone_otp_rate_limited',
    'Слишком много запросов SMS. Повторите запрос позже.',
  ],
] as const)
  test(`OTP ${code} exposes only bounded safe guidance`, async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        reply(
          { code, retryAfterSeconds: 12, message: 'private provider response' },
          status,
        ),
      ),
    );
    const { api } = await import('./client');
    await expect(api('v1/auth/verification/phone/otp')).rejects.toMatchObject({
      status,
      message,
      ...(status === 429 ? { retryAfterSeconds: 12 } : {}),
    });
  });
for (const seconds of [0, -1, 1.2, '12', 10000000])
  test(`OTP retry metadata rejects invalid value ${seconds}`, async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        reply(
          { code: 'phone_otp_rate_limited', retryAfterSeconds: seconds },
          429,
        ),
      ),
    );
    const { api } = await import('./client');
    await expect(api('v1/auth/verification/phone/otp')).rejects.toMatchObject({
      retryAfterSeconds: undefined,
    });
  });

test('monthly quota conflict explains calendar limit without leaking backend details', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () =>
      reply(
        {
          code: 'OWNER_MONTHLY_PUBLICATION_QUOTA_EXCEEDED',
          message: 'private details',
        },
        409,
      ),
    ),
  );
  const { api } = await import('./client');
  await expect(
    api('v1/admin/moderation/example/decision'),
  ).rejects.toMatchObject({
    status: 409,
    monthly: true,
    message:
      'За календарный месяц можно опубликовать три объявления. Лимит обновится первого числа в 00:00 по Москве.',
  });
});

function draftPhotoRequest(bytes = new Uint8Array([0, 255, 10, 13, 128, 0])) {
  const fetcher = vi
    .fn<TestFetch>()
    .mockResolvedValueOnce(reply({ csrfToken: 'current' }))
    .mockResolvedValueOnce(reply({ id: 'uploaded' }, 201));
  vi.stubGlobal('fetch', fetcher);
  const controller = new AbortController();
  const metadata = {
    listingId: 'draft',
    filename: 'Кухня №1.webp',
    mime: 'image/webp',
    uploadBatch: { id: 'batch', position: 1 },
  };
  const file = new File([bytes], metadata.filename, { type: metadata.mime });
  // jsdom's File does not always provide the browser's arrayBuffer method.
  const read = vi.fn(async () => bytes.buffer);
  Object.defineProperty(file, 'arrayBuffer', { value: read });
  const send = async () => {
    const { api } = await import('./client');
    return api(
      'v1/media',
      'POST',
      { ...metadata, base64: btoa(String.fromCharCode(...bytes)) },
      {
        draftPhoto: file,
        idempotencyKey: 'photo-attempt',
        signal: controller.signal,
      },
    );
  };
  return { send, fetcher, read, controller, bytes, metadata };
}

test('draft photo sends one UTF-8 metadata line and exact bytes in a single POST', async () => {
  const { send, fetcher, bytes, metadata } = draftPhotoRequest();
  await expect(send()).resolves.toEqual({ id: 'uploaded' });
  expect(fetcher.mock.calls.map(([url]) => url)).toEqual([
    '/api/v1/auth/csrf',
    '/api/v1/media',
  ]);
  const request = fetcher.mock.calls[1]![1]!;
  expect(request.method).toBe('POST');
  expect(request.signal?.aborted).toBe(false);
  const headers = new Headers(request.headers);
  expect(headers.get('content-type')).toBe('application/octet-stream');
  expect(headers.get('idempotency-key')).toBe('photo-attempt');
  expect(headers.get('x-csrf-token')).toBe('current');
  expect(request.body).toBeInstanceOf(Uint8Array);
  const frame = request.body as Uint8Array;
  const lf = frame.indexOf(10);
  expect(lf).toBeGreaterThan(0);
  const line = new TextDecoder('utf-8', { fatal: true }).decode(
    frame.subarray(0, lf),
  );
  expect(JSON.parse(line)).toStrictEqual(metadata);
  expect(frame.subarray(lf + 1)).toEqual(bytes);
});

test('draft photo cancelled during file read never reaches the media endpoint', async () => {
  const { send, fetcher, read, controller, bytes } = draftPhotoRequest();
  read.mockImplementationOnce(async () => {
    controller.abort();
    return bytes.buffer;
  });
  await expect(send()).rejects.toMatchObject({ name: 'AbortError' });
  expect(read).toHaveBeenCalledTimes(1);
  expect(fetcher.mock.calls.map(([url]) => url)).toEqual(['/api/v1/auth/csrf']);
});

test.each([
  [0, 0],
  [6, 0],
  [6, 5],
])(
  'draft photo rejects a file of size %i read as %i bytes before POST',
  async (size, length) => {
    const { send, fetcher, read, bytes } = draftPhotoRequest(
      new Uint8Array(size),
    );
    read.mockResolvedValueOnce(bytes.slice(0, length).buffer);
    await expect(send()).rejects.toThrow('Не удалось прочитать файл.');
    expect(read).toHaveBeenCalledTimes(1);
    expect(fetcher.mock.calls.map(([url]) => url)).toEqual([
      '/api/v1/auth/csrf',
    ]);
  },
);
