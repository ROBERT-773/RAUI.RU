import { afterEach, expect, test, vi } from 'vitest';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { api, ApiError } from '../lib/client';
import ModerationWorkbench from './moderation-workbench';
vi.mock('../lib/client', async (original) => ({
  ...(await original<typeof import('../lib/client')>()),
  api: vi.fn(),
  money: (value: number) => String(value),
}));
const material = {
  caseId: 'case-1',
  listingVersion: 2,
  canDecide: true,
  listing: {
    id: 'listing-1',
    title: 'Квартира',
    description: 'Реальный объект',
    price: 100,
    deal_type: 'sale',
    version: 2,
  },
  property: { address: 'Москва', category_code: 'flat', attributes: {} },
  media: [],
};
afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});
function setup(
  fail = false,
  description = material.listing.description,
  media: { id: string; kind: string; state: string }[] = [],
  activeEdit = false,
) {
  vi.mocked(api).mockImplementation(async (path, method) => {
    if (method === 'POST') {
      if (fail) throw new Error('Доступ запрещён.');
      return { status: 'published' };
    }
    if (path.endsWith('/materials'))
      return {
        ...material,
        media,
        activeEdit,
        listing: { ...material.listing, description },
      };
    return [
      {
        id: 'case-1',
        listing_id: 'listing-1',
        listing_version: 2,
        state: 'pending',
      },
    ];
  });
  render(<ModerationWorkbench />);
}
async function select() {
  fireEvent.click(
    await screen.findByRole('button', { name: /Открыть проверку/ }),
  );
  await screen.findByText('Квартира');
}
test('rejects proposed changes while the published version stays available', async () => {
  setup(false, material.listing.description, [], true);
  await select();
  expect(screen.getByText('Проверка правок активного объявления')).toBeTruthy();
  fireEvent.change(screen.getByLabelText('Причина решения'), {
    target: { value: 'Уточните описание' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Отклонить правки' }));
  expect(screen.getByText(/Отклонить правки объявления/)).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Подтвердить решение' }));
  await screen.findByText(
    'Правки отклонены. Опубликованная версия доступна в каталоге.',
  );
});

test('opens the exact revision in the queue and displays proposed rental terms and photos', async () => {
  vi.mocked(api).mockImplementation(async (path) => {
    if (path === 'v1/admin/moderation/case-edit/materials')
      return {
        ...material,
        caseId: 'case-edit',
        listingVersion: 7,
        activeEdit: true,
        listing: {
          ...material.listing,
          title: 'Офис',
          deal_type: 'long_rent',
          version: 7,
          terms: { deposit: 0, commission: 0, utilitiesIncluded: false },
        },
        media: Array.from({ length: 5 }, (_, index) => ({
          id: `photo-${index}`,
          kind: 'photo',
          state: 'ready',
          rotation: index === 0 ? 90 : 0,
        })),
      };
    return [
      {
        id: 'case-edit',
        listing_id: 'listing-1',
        listing_version: 7,
        state: 'pending_edit',
      },
    ];
  });

  render(<ModerationWorkbench />);
  expect(
    await screen.findByText('Правки активного объявления', { exact: true }),
  ).toBeTruthy();
  fireEvent.click(
    await screen.findByRole('button', {
      name: 'Открыть проверку: объявление № 1, версия 7',
    }),
  );

  expect(await screen.findByRole('heading', { name: 'Офис' })).toBeTruthy();
  expect(screen.getByText('Тип сделки и условия')).toBeTruthy();
  expect(screen.getByText('Коммунальные платежи включены')).toBeTruthy();
  expect(
    screen.getAllByRole('img', { name: 'Фотография объекта для проверки' }),
  ).toHaveLength(5);
  expect(screen.getByRole('button', { name: 'Одобрить правки' })).toBeTruthy();
});

test.each(['long_rent', 'short_rent', 'sale'])(
  'moderation scopes private rental terms to the correct offer in %s',
  async (deal) => {
    vi.mocked(api).mockImplementation(async (path) => {
      if (path.endsWith('/materials'))
        return {
          ...material,
          activeEdit: true,
          property: { ...material.property, category_code: 'apartment' },
          listing: {
            ...material.listing,
            deal_type: deal,
            terms: {
              vacantFrom: '2028-02-29',
              rentalPartnerBonusPercent: 12.5,
              utilitiesFullBill: true,
              utilitiesIncluded: false,
            },
          },
        };
      return [
        {
          id: 'case-1',
          listing_id: 'listing-1',
          listing_version: 2,
          state: 'pending_edit',
        },
      ];
    });
    render(<ModerationWorkbench />);
    await select();
    for (const text of [
      'Дата освобождения',
      '29.02.2028',
      'Бонус посреднику, %',
      '12,5',
      'Арендатор оплачивает всю квитанцию',
    ]) {
      expect(Boolean(screen.queryByText(text))).toBe(deal === 'long_rent');
    }
  },
);

test('moderation queue uses the address, preserves case routing and formats nightly terms', async () => {
  const listingId = 'c0f66fb1-5bc5-4465-967e-e39bb6fec757';
  const address = 'Химки, Совхозная улица, 17';
  vi.mocked(api).mockImplementation(async (path) =>
    path.endsWith('/materials')
      ? {
          ...material,
          activeEdit: true,
          property: { ...material.property, category_code: 'apartment' },
          listing: {
            ...material.listing,
            id: listingId,
            deal_type: 'short_rent',
            price: 3500,
            terms: {
              availableFrom: '2028-02-29',
              availableUntil: '2028-03-02',
              deposit: 4500.05,
              minimumNights: 2,
            },
          },
        }
      : [
          {
            id: 'case-1',
            listing_id: listingId,
            listing_version: 2,
            address,
            state: 'pending_edit',
          },
        ],
  );
  render(<ModerationWorkbench />);
  const open = await screen.findByRole('button', {
    name: 'Открыть проверку: ' + address + ', версия 2',
  });
  expect(open.textContent).toBe('Открыть проверку');
  fireEvent.click(open);
  await screen.findByText('29.02.2028');
  expect(api).toHaveBeenCalledWith('v1/admin/moderation/case-1/materials');
  expect(screen.getByText('02.03.2028')).toBeTruthy();
  expect(screen.getByText('3 500 ₽ / сутки')).toBeTruthy();
  expect(screen.getByText('4 500,05 ₽')).toBeTruthy();
  expect(document.body.textContent).not.toContain(listingId);
  expect(document.body.textContent).not.toContain('2028-');
});

test('moderation counts only ready photos toward the approval requirement', async () => {
  setup(false, material.listing.description, [
    ...Array.from({ length: 4 }, (_, index) => ({
      id: `photo-${index}`,
      kind: 'photo',
      state: 'ready',
    })),
    { id: 'plan', kind: 'floor_plan', state: 'ready' },
    { id: 'pending', kind: 'photo', state: 'processing' },
  ]);
  await select();
  expect(screen.getByText('Готовых фотографий: 4.')).toBeTruthy();
  expect(
    screen.getByText('Для одобрения нужно от 5 до 21 готовой фотографии.'),
  ).toBeTruthy();
  expect(
    screen.getByText(/обработка всех загруженных файлов должна завершиться/),
  ).toBeTruthy();
});
test('moderation flags a short description before a decision', async () => {
  setup(false, '  Кратко  ');
  await select();
  expect(
    screen.getByText('В описании должно быть не менее 15 символов.'),
  ).toBeTruthy();
});
test('manual decision requires reason and separate confirmation', async () => {
  setup();
  await select();
  fireEvent.click(screen.getByRole('button', { name: 'Одобрить' }));
  expect(api).not.toHaveBeenCalledWith(
    expect.anything(),
    'POST',
    expect.anything(),
    expect.anything(),
  );
  fireEvent.change(screen.getByLabelText('Причина решения'), {
    target: { value: 'Объект проверен' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Одобрить' }));
  expect(
    screen.getByRole('button', { name: 'Подтвердить решение' }),
  ).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Подтвердить решение' }));
  await waitFor(() =>
    expect(api).toHaveBeenCalledWith(
      'v1/admin/moderation/case-1/decision',
      'POST',
      { decision: 'approve', reason: 'Объект проверен' },
      { idempotencyKey: expect.any(String) },
    ),
  );
  await screen.findByText('Решение сохранено.');
});
test('read-only moderation includes the materials and excludes the decision form', async () => {
  setup();
  const respond = vi.mocked(api).getMockImplementation()!;
  vi.mocked(api).mockImplementation(async (path, method, ...args) => {
    if (path.endsWith('/materials'))
      return { ...material, canDecide: false, activeEdit: true };
    return respond(path, method, ...args);
  });
  await select();
  expect(screen.getByText('Проверка правок активного объявления')).toBeTruthy();
  expect(screen.getByText('Реальный объект')).toBeTruthy();
  expect(screen.queryByLabelText('Причина решения')).toBeNull();
  expect(
    screen.queryByRole('button', { name: /Одобрить|Отклонить/ }),
  ).toBeNull();
});
test.each([false, true])(
  'rechecks decision permission after a forbidden POST (permission retained: %s)',
  async (canDecide) => {
    setup();
    const respond = vi.mocked(api).getMockImplementation()!;
    let responseForbidden = false;
    vi.mocked(api).mockImplementation(async (path, method, ...args) => {
      if (method === 'POST') {
        responseForbidden = true;
        throw new ApiError('Forbidden', 403);
      }
      if (responseForbidden && path.endsWith('/materials'))
        return { ...material, canDecide };
      return respond(path, method, ...args);
    });
    await select();
    fireEvent.change(screen.getByLabelText('Причина решения'), {
      target: { value: 'Сверены материалы' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Отклонить' }));
    fireEvent.click(
      screen.getByRole('button', { name: 'Подтвердить решение' }),
    );
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain(
      canDecide
        ? 'Решение не подтверждено сервером.'
        : 'Право принимать решение по этому объявлению недоступно.',
    );
    expect(screen.getByText('Реальный объект')).toBeTruthy();
    expect(
      Boolean(screen.queryByRole('button', { name: 'Подтвердить решение' })),
    ).toBe(canDecide);
    expect(Boolean(screen.queryByLabelText('Причина решения'))).toBe(canDecide);
  },
);
test.each([
  [401, 'Сессия завершилась.'],
  [403, 'Доступ к материалам завершился.'],
  [404, 'Материалы недоступны или изменились.'],
])(
  'hides the materials when the permission recheck returns %s',
  async (status, message) => {
    setup();
    const respond = vi.mocked(api).getMockImplementation()!;
    let responseForbidden = false;
    vi.mocked(api).mockImplementation(async (path, method, ...args) => {
      if (method === 'POST') {
        responseForbidden = true;
        throw new ApiError('Forbidden', 403);
      }
      if (responseForbidden && path.endsWith('/materials'))
        throw new ApiError('Unavailable', status);
      return respond(path, method, ...args);
    });
    await select();
    fireEvent.change(screen.getByLabelText('Причина решения'), {
      target: { value: 'Сверены материалы' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Отклонить' }));
    fireEvent.click(
      screen.getByRole('button', { name: 'Подтвердить решение' }),
    );
    expect((await screen.findByRole('alert')).textContent).toContain(message);
    expect(screen.queryByText('Реальный объект')).toBeNull();
    expect(screen.queryByLabelText('Причина решения')).toBeNull();
  },
);
test('a saved decision leaves other cases visible if queue refresh fails', async () => {
  const first = {
    address: 'Новая улица, 1',
    id: 'case-1',
    listing_id: 'listing-1',
    listing_version: 2,
    state: 'pending',
  };
  const remaining = {
    ...first,
    address: 'Новая улица, 2',
    id: 'case-2',
    listing_id: 'listing-2',
  };
  let queueReads = 0;
  vi.mocked(api).mockImplementation(async (path, method) => {
    if (method === 'POST') return { status: 'published' };
    if (path.endsWith('/materials')) return material;
    if (++queueReads === 1) return [first, remaining];
    if (queueReads === 2) throw new Error('Queue unavailable');
    return [remaining];
  });
  render(<ModerationWorkbench />);
  fireEvent.click(
    await screen.findByRole('button', {
      name: /Открыть проверку: Новая улица, 1/,
    }),
  );
  await screen.findByText('Квартира');
  fireEvent.change(screen.getByLabelText('Причина решения'), {
    target: { value: 'Объект проверен' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Одобрить' }));
  fireEvent.click(screen.getByRole('button', { name: 'Подтвердить решение' }));
  await screen.findByText(/Очередь не обновилась/);
  expect(screen.getByText('Решение сохранено.')).toBeTruthy();
  expect(
    screen.queryByRole('button', { name: /Открыть проверку: Новая улица, 1/ }),
  ).toBeNull();
  expect(
    screen.getByRole('button', { name: /Открыть проверку: Новая улица, 2/ }),
  ).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Обновить очередь' }));
  await waitFor(() => expect(queueReads).toBe(3));
  expect(screen.queryByText(/Очередь не обновилась/)).toBeNull();
});
test('session expiry during confirmation hides moderation materials', async () => {
  setup();
  const respond = vi.mocked(api).getMockImplementation()!;
  vi.mocked(api).mockImplementation(async (path, method, ...args) => {
    if (method === 'POST') throw new ApiError('Unauthorized', 401);
    return respond(path, method, ...args);
  });
  await select();
  fireEvent.change(screen.getByLabelText('Причина решения'), {
    target: { value: 'Объект проверен' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Одобрить' }));
  fireEvent.click(screen.getByRole('button', { name: 'Подтвердить решение' }));
  expect((await screen.findByRole('alert')).textContent).toContain(
    'Сессия завершилась.',
  );
  expect(
    screen.getByRole('link', { name: 'Войти снова' }).getAttribute('href'),
  ).toBe('/account');
  expect(screen.queryByRole('button', { name: /Открыть проверку/ })).toBeNull();
  expect(screen.queryByLabelText('Причина решения')).toBeNull();
  expect(screen.queryByText('Решение сохранено.')).toBeNull();
});
test('approval displays the server publication quota message and keeps the case open', async () => {
  setup();
  const respond = vi.mocked(api).getMockImplementation()!;
  const quotaMessage = 'Достигнут лимит: три публикации в календарный месяц.';
  vi.mocked(api).mockImplementation(async (path, method, ...args) => {
    if (method === 'POST') throw new ApiError(quotaMessage, 409);
    return respond(path, method, ...args);
  });
  await select();
  fireEvent.change(screen.getByLabelText('Причина решения'), {
    target: { value: 'Объект проверен' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Одобрить' }));
  fireEvent.click(screen.getByRole('button', { name: 'Подтвердить решение' }));
  expect((await screen.findByRole('alert')).textContent).toBe(quotaMessage);
  expect(
    screen.getByRole('button', { name: 'Подтвердить решение' }),
  ).toBeTruthy();
  expect(screen.queryByText('Решение сохранено.')).toBeNull();
});
test('denial never reports success and retry retains action key', async () => {
  setup(true);
  await select();
  fireEvent.change(screen.getByLabelText('Причина решения'), {
    target: { value: 'Недостоверные сведения' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Отклонить' }));
  fireEvent.click(screen.getByRole('button', { name: 'Подтвердить решение' }));
  await screen.findByRole('alert');
  expect(screen.queryByText('Решение сохранено.')).toBeNull();
  const first = vi.mocked(api).mock.calls.find((x) => x[1] === 'POST');
  fireEvent.click(screen.getByRole('button', { name: 'Подтвердить решение' }));
  await waitFor(() =>
    expect(
      vi.mocked(api).mock.calls.filter((x) => x[1] === 'POST'),
    ).toHaveLength(2),
  );
  expect(
    vi.mocked(api).mock.calls.filter((x) => x[1] === 'POST')[1]?.[3],
  ).toEqual(first?.[3]);
});
test('queue denial exposes no private materials or decisions', async () => {
  vi.mocked(api).mockRejectedValue(new Error('Доступ запрещён.'));
  render(<ModerationWorkbench />);
  await screen.findByRole('alert');
  expect(screen.queryByLabelText('Причина решения')).toBeNull();
});

test('late materials from earlier selection cannot replace current case', async () => {
  let resolveFirst: (value: unknown) => void = () => {};
  vi.mocked(api).mockImplementation(async (path) => {
    if (path.endsWith('case-1/materials'))
      return new Promise((resolve) => {
        resolveFirst = resolve;
      });
    if (path.endsWith('case-2/materials'))
      return {
        ...material,
        caseId: 'case-2',
        listing: { ...material.listing, title: 'Текущий объект' },
      };
    return [
      {
        id: 'case-1',
        listing_id: 'first',
        listing_version: 2,
        state: 'pending',
      },
      {
        id: 'case-2',
        listing_id: 'second',
        listing_version: 2,
        state: 'pending',
      },
    ];
  });
  render(<ModerationWorkbench />);
  fireEvent.click(
    await screen.findByRole('button', {
      name: /Открыть проверку: объявление № 1/,
    }),
  );
  fireEvent.click(
    screen.getByRole('button', { name: /Открыть проверку: объявление № 2/ }),
  );
  await screen.findByText('Текущий объект');
  resolveFirst(material);
  await waitFor(() => expect(screen.queryByText('Квартира')).toBeNull());
  expect(screen.getByText('Текущий объект')).toBeTruthy();
});
test('material denial never reveals decision controls', async () => {
  vi.mocked(api).mockImplementation(async (path) => {
    if (path.endsWith('/materials')) throw new Error('Forbidden');
    return [
      {
        id: 'case-1',
        listing_id: 'listing-1',
        listing_version: 2,
        state: 'pending',
      },
    ];
  });
  render(<ModerationWorkbench />);
  fireEvent.click(
    await screen.findByRole('button', { name: /Открыть проверку/ }),
  );
  await screen.findByRole('alert');
  expect(screen.queryByLabelText('Причина решения')).toBeNull();
});

test('safe ready photos and advisory findings require explicit human decision', async () => {
  vi.mocked(api).mockImplementation(async (path) =>
    path.endsWith('/materials')
      ? {
          ...material,
          listing: {
            ...material.listing,
            description:
              'Требуется предоплата до просмотра и паспорт в telegram',
          },
          media: [
            { id: 'safe-photo', kind: 'photo', state: 'ready' },
            { id: 'pending-photo', kind: 'photo', state: 'pending' },
          ],
        }
      : [
          {
            id: 'case-1',
            listing_id: 'listing-1',
            listing_version: 2,
            state: 'pending',
          },
        ],
  );
  render(<ModerationWorkbench />);
  await select();
  expect(screen.getByRole('img').getAttribute('src')).toBe(
    '/api/v1/admin/moderation/case-1/media/safe-photo/small',
  );
  expect(screen.getAllByRole('img')).toHaveLength(1);
  expect(screen.getByText(/Проверьте условия аванса/)).toBeTruthy();
  expect(screen.getByText(/Проверьте запрос персональных данных/)).toBeTruthy();
  expect(vi.mocked(api).mock.calls.every((call) => call[1] !== 'POST')).toBe(
    true,
  );
});

test('pending decision disables repeated actions until server responds', async () => {
  let resolveDecision: (value: unknown) => void = () => {};
  vi.mocked(api).mockImplementation(async (path, method) => {
    if (method === 'POST')
      return new Promise((resolve) => {
        resolveDecision = resolve;
      });
    if (path.endsWith('/materials')) return material;
    return [
      {
        id: 'case-1',
        listing_id: 'listing-1',
        listing_version: 2,
        state: 'pending',
      },
    ];
  });
  render(<ModerationWorkbench />);
  await select();
  fireEvent.change(screen.getByLabelText('Причина решения'), {
    target: { value: 'Проверено вручную' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Одобрить' }));
  fireEvent.click(screen.getByRole('button', { name: 'Подтвердить решение' }));
  expect(
    (
      screen.getByRole('button', {
        name: 'Подтвердить решение',
      }) as HTMLButtonElement
    ).disabled,
  ).toBe(true);
  expect(
    (
      screen.getByRole('button', {
        name: /Открыть проверку/,
      }) as HTMLButtonElement
    ).disabled,
  ).toBe(true);
  resolveDecision({ status: 'published' });
  await screen.findByText('Решение сохранено.');
});

test('known scalar attributes use labels and unknown or nested values stay hidden', async () => {
  vi.mocked(api).mockImplementation(async (path) =>
    path.endsWith('/materials')
      ? {
          ...material,
          property: {
            ...material.property,
            attributes: {
              area: 52,
              rooms: 2,
              balcony: true,
              renovation: '<script>unsafe</script>',
              private_contact: 'secret@example.test',
              floor: { internal: 'secret' },
            },
          },
        }
      : [
          {
            id: 'case-1',
            listing_id: 'listing-1',
            listing_version: 2,
            state: 'pending',
          },
        ],
  );
  render(<ModerationWorkbench />);
  await select();
  expect(screen.getByText('Площадь, м²')).toBeTruthy();
  expect(screen.getByText('52')).toBeTruthy();
  expect(screen.getByText('Да')).toBeTruthy();
  expect(screen.getByText('<script>unsafe</script>')).toBeTruthy();
  expect(document.querySelector('script')).toBeNull();
  expect(screen.queryByText(/secret@example/)).toBeNull();
  expect(screen.queryByText('Этаж')).toBeNull();
});

test.each([503, 403])(
  'a queue refresh failure handles cached cases according to status %i',
  async (status) => {
    let reads = 0;
    vi.mocked(api).mockImplementation(async () => {
      if (++reads > 1) throw new ApiError('Queue unavailable', status);
      return [
        {
          id: 'case-1',
          listing_id: 'listing-1',
          listing_version: 2,
          state: 'pending',
        },
      ];
    });
    render(<ModerationWorkbench />);
    await screen.findByRole('button', {
      name: /Открыть проверку: объявление № 1/,
    });
    fireEvent.click(screen.getByRole('button', { name: 'Обновить очередь' }));
    await screen.findByRole('alert');
    expect(
      Boolean(
        screen.queryByRole('button', {
          name: /Открыть проверку: объявление № 1/,
        }),
      ),
    ).toBe(status === 503);
  },
);
test('revoked material access clears the cached moderation queue', async () => {
  vi.mocked(api).mockImplementation(async (path) => {
    if (path.endsWith('/materials')) throw new ApiError('Forbidden', 403);
    return [
      {
        id: 'case-1',
        listing_id: 'listing-1',
        listing_version: 2,
        state: 'pending',
      },
    ];
  });
  render(<ModerationWorkbench />);
  fireEvent.click(
    await screen.findByRole('button', { name: /Открыть проверку/ }),
  );
  expect((await screen.findByRole('alert')).textContent).toContain(
    'Доступ к материалам завершился.',
  );
  expect(screen.queryByRole('button', { name: /Открыть проверку/ })).toBeNull();
  expect(screen.queryByLabelText('Причина решения')).toBeNull();
});
test('stale material failure can recover through explicit queue refresh', async () => {
  let attempt = 0;
  vi.mocked(api).mockImplementation(async (path) => {
    if (path.endsWith('/materials')) {
      if (attempt++ === 0) throw new Error('Stale');
      return material;
    }
    return [
      {
        id: 'case-1',
        listing_id: 'listing-1',
        listing_version: 2,
        state: 'pending',
      },
    ];
  });
  render(<ModerationWorkbench />);
  fireEvent.click(
    await screen.findByRole('button', { name: /Открыть проверку/ }),
  );
  await screen.findByRole('alert');
  fireEvent.click(screen.getByRole('button', { name: 'Обновить очередь' }));
  await waitFor(() => expect(screen.queryByRole('alert')).toBeNull());
  await select();
});

test('paginates in queue order and starts address searches from page one', async () => {
  const rows = Array.from({ length: 26 }, (_, index) => ({
    id: 'case-' + (index + 1),
    listing_id: 'listing-' + (index + 1),
    listing_version: 1,
    title: 'Квартира ' + (index + 1),
    address: 'Тестовый переулок, ' + (index + 1),
    created_at: '2026-11-26T10:00:00Z',
  }));
  vi.mocked(api).mockImplementation(async (path) => {
    const params = new URL(path, 'https://example.test').searchParams;
    if (params.has('q')) return [rows[25]];
    return params.has('after') ? [rows[25]] : rows;
  });
  render(<ModerationWorkbench />);
  await screen.findByText('Квартира 25');
  expect(screen.queryByText('Квартира 26')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Далее' }));
  await screen.findByText('Квартира 26');
  expect(screen.getByText('Страница 2')).toBeTruthy();
  expect(api).toHaveBeenCalledWith(
    'v1/admin/moderation?limit=26&after=case-25',
  );
  fireEvent.change(screen.getByRole('searchbox'), {
    target: { value: 'переулок' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Найти' }));
  await screen.findByRole('button', { name: 'Сбросить поиск' });
  const request = String(vi.mocked(api).mock.calls.at(-1)?.[0]);
  const params = new URL(request, 'https://example.test').searchParams;
  expect(params.get('q')).toBe('переулок');
  expect(params.has('after')).toBe(false);
  fireEvent.click(screen.getByRole('button', { name: 'Сбросить поиск' }));
  await screen.findByText('Квартира 25');
});

test('external media in moderation belongs to the selected listing version', async () => {
  setup();
  const fallback = vi.mocked(api).getMockImplementation()!;
  vi.mocked(api).mockImplementation(async (path, ...args) => {
    if (path.endsWith('/materials'))
      return {
        ...material,
        listing: {
          ...material.listing,
          externalMedia: { videoUrl: 'https://video.example/flat' },
        },
      };
    return fallback(path, ...args);
  });
  await select();
  expect(
    screen.getByRole('link', { name: /Смотреть видео/ }).getAttribute('href'),
  ).toBe('https://video.example/flat');
  expect(screen.queryByRole('link', { name: /3D-тур/ })).toBeNull();
});
