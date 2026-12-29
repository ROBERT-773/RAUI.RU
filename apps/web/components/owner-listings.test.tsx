import { afterEach, beforeAll, expect, test, vi } from 'vitest';
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import OwnerListings from './owner-listings';
import type { PhotoUploadSlot } from '../lib/listing-upload-attempt';
import { feedbackIdentityEvent } from '../lib/feedback-draft';
import { recordStatisticsGoal } from '../lib/metrika';
vi.mock('../lib/metrika', () => ({ recordStatisticsGoal: vi.fn() }));
import ListingSummary from './listing-summary';
import {
  api,
  ApiError,
  ListingContentError,
  ListingImageError,
  ListingContactSelectionChangedError,
} from '../lib/client';
import { getListingContactSettings } from '../lib/contact-settings';
vi.mock('../lib/contact-settings', async (original) => ({
  ...(await original<typeof import('../lib/contact-settings')>()),
  getListingContactSettings: vi.fn(async () => ({
    mode: 'messages',
    phones: [],
    selectedPhoneIds: [],
    canEdit: true,
  })),
}));
vi.mock('../lib/client', async (original) => ({
  ...(await original<typeof import('../lib/client')>()),
  api: vi.fn(),
}));
vi.mock('./new-listing', () => ({
  default: ({
    children,
    onCreated,
  }: {
    children: React.ReactNode;
    onCreated?: (id: string) => void;
  }) => (
    <>
      <p>Создание объекта</p>
      <button onClick={() => onCreated?.(listing.id)}>
        Открыть только что созданный черновик
      </button>
      {children}
    </>
  ),
}));
const listing = {
  id: '11111111-1111-4111-8111-111111111111',
  title: 'Квартира у парка',
  price: '9000000',
  description: 'Реальная квартира',
  terms: { saleType: 'direct' },
  status: 'draft',
  version: 3,
  deal_type: 'sale',
};
// Keep cold decoder setup separate from the file validation timer.
beforeAll(async () => {
  await import('../lib/listing-image-edit');
});
afterEach(() => {
  cleanup();
  localStorage.clear();
  sessionStorage.removeItem('raui:listing-stage:' + listing.id);
  vi.resetAllMocks();
});
function setup(
  status = 'draft',
  historyUnavailable = false,
  photoCount = 5,
  role = 'owner',
) {
  const savedListing =
    role === 'agency'
      ? { ...listing, organization_id: 'agency-1', seller_id: 'employee-1' }
      : listing;
  vi.mocked(api).mockImplementation(async (path, method, body) => {
    if (path === 'v1/auth/me')
      return {
        role,
        email_verified_at: 'now',
        phone_verified_at: 'now',
      };
    if (path === 'v1/account/publication-quota')
      return { applies: true, limit: 1, publishedObjects: 0, remaining: 1 };
    if (path === 'v1/listings?limit=20') return [{ ...savedListing, status }];
    if (path.startsWith('v1/listings?limit=20&')) return [];
    if (path.endsWith('/history')) {
      if (historyUnavailable) throw new Error('History unavailable');
      return [
        {
          event: 'moderation.decided',
          after_data: { reason: 'Уточните описание' },
        },
      ];
    }
    if (path.startsWith('v1/media/listing/'))
      return Array.from({ length: photoCount }, (_, index) => ({
        id: `photo-${index}`,
        state: 'ready',
        kind: 'photo',
      }));
    if (method === 'PATCH')
      return { ...savedListing, ...(body as object), version: 4 };
    if (path.endsWith('/transitions'))
      return { ...listing, ...(body as object), version: 4 };
    return { ...savedListing, status };
  });
}

function showActions(trigger: HTMLElement, name: string) {
  fireEvent.click(trigger);
  return within(screen.getByRole('dialog', { name }));
}

async function advanceToPrice() {
  await screen.findByRole('heading', { name: 'Фото и видео' });
  expect(screen.getByText('Шаг 5 из 8')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Далее к описанию' }));
  await screen.findByRole('heading', { name: 'Описание', level: 1 });
  expect(screen.getByText('Шаг 6 из 8')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'К цене и условиям' }));
  await screen.findByRole('heading', { name: 'Цена и условия', level: 1 });
  expect(screen.getByText('Шаг 7 из 8')).toBeTruthy();
}

test.each([0, 1, 2, 3, 4, 5])(
  'returning to photos after proceeding with %i ready photos',
  async (count) => {
    setup('draft', false, count);
    render(<OwnerListings creationOnly initialListingId={listing.id} />);
    await screen.findByRole('heading', { name: 'Фото и видео' });
    if (count < 5)
      expect(
        screen.getByText(
          count < 3
            ? new RegExp(`Прошло: ${count}. Не хватает: ${3 - count}`)
            : /Рекомендуем добавить ещё/,
        ),
      ).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Далее к описанию' }));
    await screen.findByRole('heading', { name: 'Описание', level: 1 });
    const back = within(
      screen.getByRole('navigation', { name: 'Шаги подачи' }),
    ).getByRole('button', { name: /Фото и видео/ });
    expect(back.hasAttribute('data-complete')).toBe(count >= 3);
    expect(
      Boolean(screen.queryByText(`Фото для модерации · ${count} из 3`)),
    ).toBe(count < 3);
    expect(back.textContent?.includes('Не готово')).toBe(count < 3);
    fireEvent.click(back);
    await screen.findByRole('heading', { name: 'Фото и видео' });
  },
);

async function openRowActions(title = listing.title) {
  const name = 'Действия: ' + title;
  return showActions(await screen.findByRole('button', { name }), name);
}

function openPublicationActions() {
  return openRowActions('Управление публикацией');
}

async function clickPublicationAction(name: string) {
  const menu = await openPublicationActions();
  fireEvent.click(menu.getByRole('button', { name }));
  expect(
    screen.queryByRole('dialog', { name: 'Действия: Управление публикацией' }),
  ).toBeNull();
}

test('rechecks the signed-in account after connectivity returns', async () => {
  setup();
  const fallback = vi.mocked(api).getMockImplementation()!;
  let online = false;
  vi.mocked(api).mockImplementation((path, ...args) => {
    if (path === 'v1/auth/me' && !online)
      return Promise.reject(new TypeError('Failed to fetch'));
    return fallback(path, ...args);
  });
  render(<OwnerListings />);
  await screen.findByRole('button', { name: 'Повторить подключение' });
  expect(screen.queryByRole('button', { name: listing.title })).toBeNull();
  online = true;
  fireEvent(window, new Event('online'));
  expect(
    await screen.findByRole('button', { name: listing.title }),
  ).toBeTruthy();
});

test('clears the old listings when the account changes in another tab', async () => {
  setup();
  const fallback = vi.mocked(api).getMockImplementation()!;
  let switchingAccount = false;
  vi.mocked(api).mockImplementation((path, ...args) => {
    if (path === 'v1/auth/me' && switchingAccount)
      return Promise.resolve({
        id: 'another-user',
        role: 'buyer',
        email_verified_at: 'now',
        phone_verified_at: 'now',
      });
    return fallback(path, ...args);
  });
  render(<OwnerListings />);
  await screen.findByRole('button', { name: listing.title });
  switchingAccount = true;
  fireEvent(
    window,
    new StorageEvent('storage', { key: feedbackIdentityEvent }),
  );
  expect(screen.queryByText(listing.title)).toBeNull();
  expect(
    await screen.findByRole('link', { name: 'Перейти в каталог' }),
  ).toBeTruthy();
});

test('dashboard status counters link to the corresponding cabinet filters', async () => {
  vi.mocked(api).mockResolvedValue({
    total: 10,
    sale: 7,
    rent: 3,
    active: 4,
    drafts: 3,
    removed: 2,
    archived: 1,
  });
  render(<ListingSummary />);
  for (const [name, status] of [
    ['Активные 4', 'published'],
    ['Черновики 3', 'draft'],
    ['Снятые 2', 'paused'],
    ['Архив 1', 'archived'],
  ] as const) {
    expect(
      (await screen.findByRole('link', { name })).getAttribute('href'),
    ).toBe('/account/listings?status=' + status);
  }
});

test('status counters query all matching pages and refresh on return to the cabinet', async () => {
  setup();
  const fallback = vi.mocked(api).getMockImplementation()!;
  const page = Array.from({ length: 20 }, (_, index) => ({
    ...listing,
    id: 'active-' + index,
    title: 'Объект ' + index,
    status: 'published',
  }));
  let active = 21;
  vi.mocked(api).mockImplementation(async (path, ...args) => {
    if (String(path).split('?')[0] === 'v1/listings/summary')
      return {
        total: 30,
        sale: 25,
        rent: 5,
        active,
        drafts: 4,
        removed: 3,
        archived: 2,
      };
    if (path === 'v1/listings?limit=20&status=published') return page;
    if (path === 'v1/listings?limit=20&after=active-19&status=published')
      return [{ ...page[0], id: 'last', title: 'Последний объект' }];
    if (path === 'v1/listings?limit=20&status=paused')
      return [{ ...listing, title: 'Снятый объект', status: 'paused' }];
    return fallback(path, ...args);
  });
  render(<OwnerListings initialStatus="published" />);
  const group = within(
    await screen.findByRole('region', { name: 'Объявления по статусу' }),
  );
  expect(
    (await group.findByRole('button', { name: 'Активные 21' })).getAttribute(
      'aria-pressed',
    ),
  ).toBe('true');
  for (const name of ['Черновики 4', 'Снятые 3', 'Архив 2'])
    expect(group.getByRole('button', { name })).toBeTruthy();
  // Limit accessible-name computation to the matching item on a full page.
  async function expectListingButton(name: string) {
    const title = await screen.findByText(name, { selector: 'button > span' });
    const container = title.closest('button')?.parentElement;
    if (!container) throw new Error('Missing button for ' + name);
    expect(within(container).getByRole('button', { name })).toBeTruthy();
  }
  fireEvent.click(
    await screen.findByText('Показать ещё объявления', { selector: 'button' }),
  );
  await expectListingButton('Последний объект');
  fireEvent.click(group.getByRole('button', { name: 'Снятые 3' }));
  await expectListingButton('Снятый объект');
  expect(screen.queryByRole('button', { name: 'Последний объект' })).toBeNull();
  expect(
    screen.getByLabelText<HTMLSelectElement>('Фильтр по статусу').value,
  ).toBe('paused');
  active = 20;
  fireEvent.focus(window);
  await group.findByRole('button', { name: 'Активные 20' });
});

test('an active filter and opened detail refresh when the listing reaches its deadline', async () => {
  vi.useFakeTimers();
  const start = Date.parse('2026-11-28T12:00:00Z');
  vi.setSystemTime(start);
  setup('published');
  const fallback = vi.mocked(api).getMockImplementation()!;
  const deadline = start + 1000;
  vi.mocked(api).mockImplementation(async (path, ...args) => {
    const active = Date.now() < deadline;
    const row = {
      ...listing,
      status: active ? 'published' : 'paused',
      published_at: new Date(deadline - 30 * 86_400_000).toISOString(),
    };
    if (String(path).split('?')[0] === 'v1/listings/summary')
      return {
        total: 1,
        sale: 1,
        rent: 0,
        active: +active,
        drafts: 0,
        removed: +!active,
        archived: 0,
      };
    if (path === 'v1/listings?limit=20&status=published')
      return active ? [row] : [];
    if (path === 'v1/listings/' + row.id) return row;
    return fallback(path, ...args);
  });
  try {
    await act(async () => {
      render(<OwnerListings initialStatus="published" />);
    });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: listing.title }));
    });
    const name = 'Действия: Управление публикацией';
    const publishedMenu = showActions(
      screen.getByRole('button', { name }),
      name,
    );
    expect(
      publishedMenu.getByRole('button', { name: 'Обновить дату публикации' }),
    ).toBeTruthy();
    fireEvent.click(
      publishedMenu.getByRole('button', { name: 'Закрыть меню' }),
    );
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1000);
    });
    expect(screen.getByRole('button', { name: 'Снятые 1' })).toBeTruthy();
    const pausedMenu = showActions(screen.getByRole('button', { name }), name);
    expect(
      pausedMenu.queryByRole('button', { name: 'Обновить дату публикации' }),
    ).toBeNull();
    expect(screen.queryByRole('button', { name: listing.title })).toBeNull();
    expect(screen.getByText('Статус: Приостановлено')).toBeTruthy();
  } finally {
    vi.useRealTimers();
  }
});

test('a published listing can change only its price from the open editor', async () => {
  setup('published');
  const fallback = vi.mocked(api).getMockImplementation()!;
  const idPath = 'v1/listings/' + listing.id;
  vi.mocked(api).mockImplementation(async (path, method, body, options) => {
    if (path === idPath + '/price')
      return { ...listing, status: 'published', version: 4, price: '8800000' };
    return fallback(path, method, body, options);
  });
  render(<OwnerListings />);
  fireEvent.click(await screen.findByRole('button', { name: listing.title }));
  const editor = within(
    await screen.findByRole('region', { name: 'Редактирование объявления' }),
  );
  await clickPublicationAction('Изменить цену');
  fireEvent.change(editor.getByRole('spinbutton'), {
    target: { value: '8800000' },
  });
  fireEvent.click(editor.getByRole('button', { name: 'Сохранить цену' }));
  await screen.findByText('Цена сохранена.');
  expect(api).toHaveBeenCalledWith(
    idPath + '/price',
    'PATCH',
    { version: 3, price: 8800000 },
    { idempotencyKey: expect.any(String) },
  );
  expect(screen.getByText('Статус: Опубликовано')).toBeTruthy();
  expect(
    vi.mocked(api).mock.calls.some(([path]) => path.endsWith('/transitions')),
  ).toBe(false);
});

test('quick price edit and renewal use the current version and the correct listing', async ({
  onTestFinished,
}) => {
  const errors = vi.spyOn(console, 'error');
  onTestFinished(() => {
    errors.mockRestore();
  });
  setup('published');
  const fallback = vi.mocked(api).getMockImplementation()!;
  const day = 86_400_000;
  const now = Date.now();
  let saved = {
    ...listing,
    status: 'published',
    views: 0,
    contact_reveals: 4,
    published_at: new Date(now - day - 60_000).toISOString(),
  };
  const idPath = 'v1/listings/' + listing.id;
  let failures = 1;
  vi.mocked(api).mockImplementation(async (path, method, body, options) => {
    if (path === 'v1/listings?limit=20')
      return [{ ...saved, id: 'other', title: 'Другое объявление' }, saved];
    if (path === idPath) return saved;
    if (path === idPath + '/price') {
      saved = {
        ...saved,
        price: String((body as { price: number }).price),
        version: 4,
      };
      return saved;
    }
    if (path === idPath + '/renew') {
      if (failures-- > 0) throw new Error('Временный сбой');
      saved = {
        ...saved,
        version: 5,
        published_at: new Date(now).toISOString(),
      };
      return saved;
    }
    return fallback(path, method, body, options);
  });
  render(<OwnerListings />);
  const row = within(
    (await screen.findByRole('button', { name: listing.title })).closest('tr')!,
  );
  const rowText = row
    .getByRole('button', { name: listing.title })
    .closest('tr')!.textContent;
  expect(rowText).toContain('29 дней до снятия');
  const rowCounts = () => {
    const stats = row.getByLabelText('Статистика объявления', {
      selector: 'dl',
    });
    expect(within(stats).getByTitle('Просмотры · За 14 дней')).toBeTruthy();
    expect(
      within(stats).getByTitle('Открытия телефона · За 14 дней'),
    ).toBeTruthy();
    return within(stats)
      .getAllByRole('definition')
      .map((item) => item.textContent);
  };
  expect(rowCounts()).toEqual(['0', '4', 'н/д']);
  const initialMenu = await openRowActions();
  expect(
    initialMenu
      .getByRole('link', { name: /Открыть в каталоге/ })
      .getAttribute('href'),
  ).toBe('/listings/' + listing.id);
  fireEvent.click(initialMenu.getByRole('button', { name: 'Закрыть меню' }));
  fireEvent.click(
    (await openRowActions()).getByRole('button', { name: /Изменить цену/ }),
  );
  fireEvent.change(row.getByRole('spinbutton'), {
    target: { value: '8800000' },
  });
  fireEvent.click(row.getByRole('button', { name: 'Сохранить цену' }));
  await screen.findByText('Цена сохранена.');
  expect(api).toHaveBeenCalledWith(
    idPath + '/price',
    'PATCH',
    { version: 3, price: 8800000 },
    { idempotencyKey: expect.any(String) },
  );
  expect(rowCounts()).toEqual(['0', '4', 'н/д']);
  const currentMenu = await openRowActions();
  expect(
    currentMenu.getByRole('button', { name: /Снять с публикации/ }),
  ).toBeTruthy();
  fireEvent.click(currentMenu.getByRole('button', { name: 'Закрыть меню' }));
  fireEvent.click(row.getByRole('button', { name: listing.title }));
  expect(
    vi.mocked(api).mock.calls.some(([path]) => path.endsWith('/transitions')),
  ).toBe(false);
  const activity = within(
    await screen.findByRole('region', { name: 'Статистика объявления' }),
  );
  const counters = activity.getByLabelText('Статистика объявления', {
    selector: 'dl',
  });
  expect(within(counters).getAllByRole('term')).toHaveLength(4);
  expect(
    within(counters)
      .getAllByRole('definition')
      .map((item) => item.textContent),
  ).toEqual(['0', '4', 'н/д', 'н/д']);
  await clickPublicationAction('Обновить дату публикации');
  await screen.findByText('Временный сбой');
  await clickPublicationAction('Обновить дату публикации');
  await screen.findByText('Дата публикации обновлена.');
  const requests = vi
    .mocked(api)
    .mock.calls.filter(([path]) => path === idPath + '/renew');
  expect(requests).toHaveLength(2);
  expect(requests[1]).toEqual(requests[0]);
  expect(requests[0]).toEqual([
    idPath + '/renew',
    'POST',
    { version: 4 },
    { idempotencyKey: expect.any(String) },
  ]);
  const dates = [...document.querySelectorAll('time')].filter(
    (element) => element.dateTime === new Date(now + 30 * day).toISOString(),
  );
  expect(dates).toHaveLength(2);
  for (const date of dates)
    expect(date.parentElement?.textContent).toContain('30 дней до снятия');
  expect(
    errors.mock.calls.filter(([message]) => /same key/i.test(String(message))),
  ).toEqual([]);
});

test('removal and permanent deletion are distinct confirmed actions and update status counters', async () => {
  setup('published');
  const fallback = vi.mocked(api).getMockImplementation()!;
  const idPath = 'v1/listings/' + listing.id;
  let status = 'published';
  let deleted = false;
  vi.mocked(api).mockImplementation(async (path, method, body, options) => {
    const current = {
      ...listing,
      status,
      version: status === 'published' ? 3 : 4,
    };
    if (String(path).split('?')[0] === 'v1/listings/summary')
      return {
        total: deleted ? 0 : 1,
        sale: deleted ? 0 : 1,
        rent: 0,
        active: Number(status === 'published'),
        drafts: 0,
        removed: Number(status === 'paused' && !deleted),
        archived: 0,
      };
    if (path.startsWith('v1/listings?limit=20'))
      return deleted ? [] : [current];
    if (path === idPath + '/transitions') {
      status = 'paused';
      return { ...current, status, version: 4 };
    }
    if (path === idPath && method === 'DELETE') {
      deleted = true;
      return { id: listing.id, deleted };
    }
    return fallback(path, method, body, options);
  });
  const confirm = vi
    .spyOn(window, 'confirm')
    .mockReturnValueOnce(false)
    .mockReturnValueOnce(true)
    .mockReturnValueOnce(false)
    .mockReturnValueOnce(true);
  try {
    render(<OwnerListings initialStatus="published" />);
    const remove = async () =>
      fireEvent.click(
        (await openRowActions()).getByRole('button', {
          name: 'Снять с публикации: ' + listing.title,
        }),
      );
    await remove();
    expect(status).toBe('published');
    await remove();
    await screen.findByRole('button', { name: 'Активные 0' });
    expect(screen.queryByRole('button', { name: listing.title })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Снятые 1' }));
    const menu = await openRowActions();
    expect(
      menu.getByRole('button', { name: 'Перенести в архив: ' + listing.title }),
    ).toBeTruthy();
    fireEvent.click(
      menu.getByRole('button', {
        name: 'Удалить объявление: ' + listing.title,
      }),
    );
    expect(deleted).toBe(false);
    fireEvent.click(
      (await openRowActions()).getByRole('button', {
        name: 'Удалить объявление: ' + listing.title,
      }),
    );
    await screen.findByRole('button', { name: 'Снятые 0' });
    expect(confirm.mock.calls.at(-1)?.[0]).toContain(listing.title);
    expect(api).toHaveBeenCalledWith(
      idPath,
      'DELETE',
      { version: 4 },
      { idempotencyKey: expect.any(String) },
    );
    expect(screen.queryByRole('button', { name: listing.title })).toBeNull();
  } finally {
    confirm.mockRestore();
  }
});

test('a restorable archive entry moves to removed with the same ID after confirmation', async () => {
  setup('archived');
  const fallback = vi.mocked(api).getMockImplementation()!;
  const path = `v1/listings/${listing.id}/transitions`;
  let restored = false;
  vi.mocked(api).mockImplementation(async (route, method, body, options) => {
    const current = {
      ...listing,
      status: restored ? 'paused' : 'archived',
      version: restored ? 4 : 3,
      can_restore_archive: !restored,
    };
    if (route.split('?')[0] === 'v1/listings/summary')
      return {
        total: 1,
        sale: 1,
        rent: 0,
        active: 0,
        drafts: 0,
        removed: Number(restored),
        archived: Number(!restored),
      };
    if (route.startsWith('v1/listings?limit=20')) return [current];
    if (route === path) {
      restored = true;
      return { ...current, status: 'paused', version: 4 };
    }
    return fallback(route, method, body, options);
  });
  const confirm = vi
    .spyOn(window, 'confirm')
    .mockReturnValueOnce(false)
    .mockReturnValueOnce(true);
  try {
    render(<OwnerListings initialStatus="archived" />);
    const restore = async () =>
      fireEvent.click(
        (await openRowActions()).getByRole('button', {
          name: 'Восстановить из архива: ' + listing.title,
        }),
      );
    await restore();
    expect(api).not.toHaveBeenCalledWith(
      path,
      'POST',
      expect.anything(),
      expect.anything(),
    );
    await restore();
    expect(
      await screen.findByText(/восстановлено в разделе «Снятые»/),
    ).toBeTruthy();
    expect(api).toHaveBeenCalledWith(
      path,
      'POST',
      { version: 3, status: 'paused' },
      { idempotencyKey: expect.any(String) },
    );
    expect(screen.queryByRole('button', { name: listing.title })).toBeNull();
    fireEvent.click(await screen.findByRole('button', { name: 'Снятые 1' }));
    expect(
      await screen.findByRole('button', { name: listing.title }),
    ).toBeTruthy();
    expect(
      (await openRowActions()).queryByRole('button', {
        name: /Восстановить из архива/,
      }),
    ).toBeNull();
  } finally {
    confirm.mockRestore();
  }
});

test('bulk renewal only changes selected active listings and reconciles conflicts without reporting unknown writes as successful', async () => {
  setup('published');
  const fallback = vi.mocked(api).getMockImplementation()!;
  const publishedAt = new Date(Date.now() - 3 * 86_400_000).toISOString();
  const rows = [
    {
      ...listing,
      title: 'Выбранное активное',
      status: 'published',
      published_at: publishedAt,
    },
    {
      ...listing,
      id: 'expired',
      title: 'Уже истекло',
      status: 'published',
      published_at: publishedAt,
    },
    {
      ...listing,
      id: 'unknown',
      title: 'Потерянный ответ',
      status: 'published',
      published_at: publishedAt,
    },
    { ...listing, id: 'paused', title: 'Приостановленное', status: 'paused' },
    {
      ...listing,
      id: 'unselected',
      title: 'Не выбрано',
      status: 'published',
      published_at: publishedAt,
    },
  ];
  const stale = rows[1]!;
  const unknown = rows[2]!;
  vi.mocked(api).mockImplementation(async (path, method, body, options) => {
    if (path === 'v1/listings?limit=20') return rows;
    if (path === `v1/listings/${listing.id}/renew`)
      return { ...rows[0], version: 4, published_at: new Date().toISOString() };
    if (path === `v1/listings/${stale.id}/renew`)
      throw new ApiError('Version conflict', 409);
    if (path === `v1/listings/${stale.id}`)
      return {
        ...stale,
        status: 'paused',
        version: 9,
        title: 'Сверено после конфликта',
      };
    if (path === `v1/listings/${unknown.id}/renew`)
      throw new TypeError('Connection lost');
    return fallback(path, method, body, options);
  });
  const confirm = vi.spyOn(window, 'confirm');
  try {
    render(<OwnerListings />);
    for (const row of rows.slice(0, -1)) {
      fireEvent.click(
        await screen.findByRole('checkbox', { name: 'Выбрать: ' + row.title }),
      );
    }
    const toolbar = within(
      screen.getByRole('region', { name: 'Выбор объявлений' }),
    );
    const renew = () =>
      fireEvent.click(
        toolbar.getByRole('button', { name: 'Обновить дату размещения' }),
      );
    renew();
    await toolbar.findByText('Выполнено для 1 из 4');
    fireEvent.click(toolbar.getByText('Результаты по объявлениям'));
    expect(toolbar.getByText(/Результат не подтверждён/)).toBeTruthy();
    expect(toolbar.getByText(/Проверьте обновлённые данные/)).toBeTruthy();
    expect(
      await screen.findByRole('button', { name: 'Сверено после конфликта' }),
    ).toBeTruthy();
    expect(api).toHaveBeenCalledWith(`v1/listings/${stale.id}`);
    const renewals = () =>
      vi.mocked(api).mock.calls.filter(([path]) => path.endsWith('/renew'));
    expect(
      renewals().map(([path, method, body]) => [path, method, body]),
    ).toEqual(
      rows
        .slice(0, 3)
        .map(({ id, version }) => [
          `v1/listings/${id}/renew`,
          'POST',
          { version },
        ]),
    );
    expect(confirm).not.toHaveBeenCalled();
    renew();
    await toolbar.findByText('Выполнено для 0 из 3');
    expect(renewals()).toHaveLength(4);
    expect(renewals().at(-1)).toEqual(renewals()[2]);
  } finally {
    confirm.mockRestore();
  }
});

test('bulk archive uses current versions and bulk delete confirms the whole selection once', async () => {
  setup('published');
  const fallback = vi.mocked(api).getMockImplementation()!;
  const rows = [
    { ...listing, title: 'Активное', status: 'published' },
    { ...listing, id: 'paused', title: 'Приостановленное', status: 'paused' },
  ];
  vi.mocked(api).mockImplementation(async (path, method, body, options) => {
    if (path === 'v1/listings?limit=20') return rows;
    const row = rows.find(
      ({ id }) =>
        path === `v1/listings/${id}` ||
        path === `v1/listings/${id}/transitions`,
    );
    if (row && path.endsWith('/transitions'))
      return { ...row, version: 4, status: 'archived' };
    if (row && method === 'DELETE') return { id: row.id, deleted: true };
    return fallback(path, method, body, options);
  });
  const confirm = vi
    .spyOn(window, 'confirm')
    .mockReturnValueOnce(false)
    .mockReturnValueOnce(true);
  const writes = (method: string) =>
    vi
      .mocked(api)
      .mock.calls.filter(
        ([path, verb]) => path.startsWith('v1/listings/') && verb === method,
      );
  try {
    render(<OwnerListings />);
    const toggleAll = await screen.findByRole('checkbox', {
      name: 'Выбрать все показанные',
    });
    const toolbar = within(
      screen.getByRole('region', { name: 'Выбор объявлений' }),
    );
    fireEvent.click(toggleAll);
    fireEvent.click(toolbar.getByRole('button', { name: 'В архив' }));
    await toolbar.findByText('Выполнено для 2 из 2');
    expect(confirm).not.toHaveBeenCalled();
    expect(writes('POST')).toEqual(
      rows.map(({ id }) => [
        `v1/listings/${id}/transitions`,
        'POST',
        { version: 3, status: 'archived' },
        { idempotencyKey: expect.any(String) },
      ]),
    );
    fireEvent.click(toggleAll);
    fireEvent.click(toolbar.getByRole('button', { name: 'Удалить' }));
    expect(confirm).toHaveBeenCalledTimes(1);
    expect(writes('DELETE')).toHaveLength(0);
    await waitFor(() =>
      expect(
        toolbar
          .getByRole('button', { name: 'Удалить' })
          .getAttribute('aria-disabled'),
      ).not.toBe('true'),
    );
    fireEvent.click(toolbar.getByRole('button', { name: 'Удалить' }));
    await toolbar.findByText('Выполнено для 2 из 2');
    expect(confirm).toHaveBeenCalledTimes(2);
    expect(confirm).toHaveBeenLastCalledWith(expect.stringContaining('(2)'));
    expect(writes('DELETE')).toEqual(
      rows.map(({ id }) => [
        `v1/listings/${id}`,
        'DELETE',
        { version: 4 },
        { idempotencyKey: expect.any(String) },
      ]),
    );
    await waitFor(() =>
      expect(screen.queryByRole('button', { name: rows[0]!.title })).toBeNull(),
    );
  } finally {
    confirm.mockRestore();
  }
});

test('published listing opens with a warning when history is unavailable', async () => {
  setup('published', true);
  render(<OwnerListings />);
  fireEvent.click(await screen.findByRole('button', { name: listing.title }));
  const menu = await openPublicationActions();
  expect(menu.getByRole('button', { name: 'Приостановить' })).toBeTruthy();
  fireEvent.click(menu.getByRole('button', { name: 'Закрыть меню' }));
  expect((await screen.findByRole('alert')).textContent).toContain(
    'История объявления недоступна',
  );
});

test('the seller explicitly selects contact numbers, removes a number and reviews only the saved selection', async () => {
  setup();
  const phones = [
    { id: 'primary', phone: '+79990000001' },
    { id: 'second', phone: '+79990000002' },
    { id: 'third', phone: '+79990000003' },
  ];
  let ids: string[] = [];
  let mode: 'calls' | 'messages' = 'calls';
  const current = () => ({
    mode,
    phones,
    selectedPhoneIds: ids,
    canEdit: true,
  });
  vi.mocked(getListingContactSettings).mockImplementation(async () =>
    current(),
  );
  const original = vi.mocked(api).getMockImplementation()!;
  vi.mocked(api).mockImplementation(async (path, method, body, options) => {
    if (path.endsWith('/contact-settings') && method === 'PUT') {
      expect(body).toMatchObject({ expectedPhoneIds: ids });
      ids = (body as { phoneIds: string[] }).phoneIds;
      return current();
    }
    return original(path, method, body, options);
  });
  render(<OwnerListings />);
  fireEvent.click(await screen.findByRole('button', { name: listing.title }));
  const section = within(
    await screen.findByRole('region', { name: 'Контакты объявления' }),
  );
  const box = (suffix: string) =>
    section.getByRole<HTMLInputElement>('checkbox', {
      name: new RegExp(suffix + '$'),
    });
  expect(box('0001').checked).toBe(false);
  const profileLink = section.getByRole('link', {
    name: 'Настройки связи в профиле',
  });
  expect(profileLink.getAttribute('href')).toBe(
    '/account?section=contacts#contact-settings',
  );
  expect(profileLink.getAttribute('target')).toBe('_blank');
  fireEvent.click(box('0002'));
  await waitFor(() => expect(box('0002').checked).toBe(true));
  fireEvent.click(box('0001'));
  await waitFor(() => expect(box('0003').disabled).toBe(true));
  expect(ids).toEqual(['second', 'primary']);
  fireEvent.click(box('0001'));
  await waitFor(() => expect(box('0003').disabled).toBe(false));
  expect(ids).toEqual(['second']);
  fireEvent.click(
    screen.getByRole('button', { name: 'Перейти к предпросмотру' }),
  );
  const preview = within(
    await screen.findByRole('region', {
      name: 'Сохранённые данные объявления',
    }),
  );
  expect(preview.getByText('Телефон 1: +79990000002')).toBeTruthy();
  expect(preview.queryByText(/79990000001/)).toBeNull();
  expect(preview.queryByText('Сообщение на портале')).toBeNull();
  mode = 'messages';
  fireEvent.click(
    screen.getByRole('button', { name: 'Отправить на модерацию' }),
  );
  await screen.findByText(/Откройте предпросмотр ещё раз/);
  fireEvent.click(
    screen.getByRole('button', { name: 'Перейти к предпросмотру' }),
  );
  const changed = within(
    await screen.findByRole('region', {
      name: 'Сохранённые данные объявления',
    }),
  );
  expect(changed.getByText('Сообщение на портале')).toBeTruthy();
  expect(changed.queryByText(/79990000002/)).toBeNull();
});

test('a stale contact selection reloads the other tab’s saved choice and asks the seller to confirm it', async () => {
  setup();
  const initial = {
    mode: 'both' as const,
    phones: [
      { id: 'first', phone: '+79990000001' },
      { id: 'second', phone: '+79990000002' },
    ],
    selectedPhoneIds: ['first'],
    canEdit: true,
  };
  vi.mocked(getListingContactSettings)
    .mockResolvedValueOnce(initial)
    .mockResolvedValue({ ...initial, selectedPhoneIds: ['second'] });
  const original = vi.mocked(api).getMockImplementation()!;
  vi.mocked(api).mockImplementation(async (path, method, body, options) => {
    if (path.endsWith('/contact-settings') && method === 'PUT')
      throw new ListingContactSelectionChangedError();
    return original(path, method, body, options);
  });
  render(<OwnerListings />);
  fireEvent.click(await screen.findByRole('button', { name: listing.title }));
  const section = within(
    await screen.findByRole('region', { name: 'Контакты объявления' }),
  );
  fireEvent.click(section.getByRole('checkbox', { name: /0002$/ }));
  await screen.findByText(
    'Контакты изменились в другой вкладке. Проверьте номера и подтвердите выбор ещё раз.',
  );
  expect(
    section.getByRole<HTMLInputElement>('checkbox', { name: /0002$/ }).checked,
  ).toBe(true);
  expect(
    section.getByRole<HTMLInputElement>('checkbox', { name: /0001$/ }).checked,
  ).toBe(false);
  expect(
    vi.mocked(api).mock.calls.filter(([p]) => p.endsWith('/contact-settings')),
  ).toEqual([
    [
      `v1/listings/${listing.id}/contact-settings`,
      'PUT',
      { phoneIds: ['first', 'second'], expectedPhoneIds: ['first'] },
    ],
  ]);
});

test('organization editors cannot change another seller’s contacts', async () => {
  setup('draft', false, 5, 'agency');
  vi.mocked(getListingContactSettings).mockResolvedValue({
    mode: 'calls',
    phones: [],
    selectedPhoneIds: [],
    canEdit: false,
  });
  render(<OwnerListings />);
  fireEvent.click(await screen.findByRole('button', { name: listing.title }));
  const contacts = within(
    await screen.findByRole('region', { name: 'Способы связи' }),
  );
  expect(contacts.getByText('Публичный номер пока недоступен.')).toBeTruthy();
  expect(contacts.queryByRole('checkbox')).toBeNull();
});
test.each([
  { role: 'owner', representation: null },
  { role: 'agent', representation: 'От своего имени' },
  { role: 'agency', representation: 'От организации' },
])(
  '$role opens an existing draft and saves editable offer fields with its version',
  async ({ role, representation }) => {
    setup('draft', false, 5, role);
    render(<OwnerListings />);
    const draft = await screen.findByRole('button', {
      name: 'Квартира у парка',
    });
    const row = within(draft.closest('[data-listing-row], tr')!);
    expect(
      row.getAllByText('Черновик', { exact: true }).length,
    ).toBeGreaterThan(0);
    if (representation) expect(row.getByText(representation)).toBeTruthy();
    fireEvent.click(draft);
    const details = await screen.findByRole('article');
    if (representation)
      expect(
        within(details).getByText(representation, { exact: true }),
      ).toBeTruthy();
    else
      expect(
        within(details).queryByText(/От организации|От своего имени/),
      ).toBeNull();
    fireEvent.change(await screen.findByLabelText('Цена, ₽'), {
      target: { value: '9100000' },
    });
    fireEvent.click(
      screen.getByRole('button', { name: 'Сохранить изменения' }),
    );
    await screen.findByText('Изменения сохранены.');
    expect(api).toHaveBeenCalledWith(`v1/listings/${listing.id}`, 'PATCH', {
      version: 3,
      title: listing.title,
      price: 9100000,
      description: listing.description,
    });
  },
);
test('a complete draft can be saved without a manual title and never submits automatically', async () => {
  setup();
  render(<OwnerListings />);
  fireEvent.click(await screen.findByRole('button', { name: listing.title }));
  const title = await screen.findByLabelText<HTMLInputElement>('Название');
  expect(title.required).toBe(false);
  expect(
    document.getElementById(title.getAttribute('aria-describedby')!)
      ?.textContent,
  ).toBe('Необязательно');
  fireEvent.change(title, { target: { value: '  ' } });
  fireEvent.blur(title);
  expect(title.hasAttribute('aria-invalid')).toBe(false);
  fireEvent.click(screen.getByRole('button', { name: 'Сохранить изменения' }));
  await screen.findByText('Изменения сохранены.');
  expect(api).toHaveBeenCalledWith(
    `v1/listings/${listing.id}`,
    'PATCH',
    expect.objectContaining({ title: '' }),
  );
  expect(title.value).toBe('');
  expect(
    screen.getByRole<HTMLButtonElement>('button', { name: 'К публикации' })
      .disabled,
  ).toBe(false);
  expect(
    screen.queryByRole('heading', { name: 'Предпросмотр объявления' }),
  ).toBeNull();
  expect(
    vi.mocked(api).mock.calls.some(([url]) => url.endsWith('/transitions')),
  ).toBe(false);
});

// CI took 5.4 s for four saves. Keep each focus assertion on its own deadline.
test('saving a draft moves focus from missing description to price and then to the visible utility group', async () => {
  setupPricedApartmentRental();
  render(<OwnerListings />);
  fireEvent.click(await screen.findByRole('button', { name: listing.title }));
  const title = await screen.findByLabelText<HTMLInputElement>('Название');
  const description = screen.getByRole('textbox', { name: 'Описание' });
  const price = screen.getByRole('textbox', { name: 'Цена, ₽ в месяц' });
  const save = () =>
    fireEvent.click(
      screen.getByRole('button', { name: 'Сохранить изменения' }),
    );
  const focused = async (control: HTMLElement) => {
    await waitFor(() => expect(document.activeElement === control).toBe(true));
    expect(control.getAttribute('aria-invalid')).toBe('true');
    expect(
      control
        .getAttribute('aria-describedby')
        ?.split(' ')
        .some(
          (id) =>
            document.getElementById(id)?.getAttribute('role') === 'alert' ||
            Boolean(document.getElementById(id)?.textContent?.trim()),
        ),
    ).toBe(true);
  };
  fireEvent.change(title, { target: { value: '' } });
  fireEvent.change(description, { target: { value: '' } });
  fireEvent.change(price, { target: { value: '' } });
  save();
  await focused(description);
  expect(screen.getAllByText('Добавьте описание от 15 символов.')).toHaveLength(
    1,
  );
  const toDescription = screen.getByRole('button', { name: 'К описанию' });
  expect(toDescription.hasAttribute('aria-describedby')).toBe(false);
  expect(screen.queryByRole('button', { name: 'Описание' })).toBeNull();
  fireEvent.click(toDescription);
  await focused(description);
  expect(api).toHaveBeenCalledWith(
    `v1/listings/${listing.id}`,
    'PATCH',
    expect.objectContaining({ title: '', description: '', price: null }),
  );
  fireEvent.change(description, {
    target: { value: 'Двухкомнатная квартира с лоджией.' },
  });
  save();
  await focused(price);
  expect(screen.queryByText('Добавьте описание от 15 символов.')).toBeNull();
  expect(screen.getAllByText('Укажите цену больше нуля.')).toHaveLength(1);
  expect(screen.getByRole('button', { name: 'К цене' })).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Цена' })).toBeNull();
  const bills = screen.getByRole('group', { name: 'Коммунальные платежи' });
  const utility = within(bills).getByRole('button', {
    name: 'Включены в стоимость',
  });
  expect(bills.closest('[data-required-card]')).toBeTruthy();
  expect(bills.closest('details')).toBeNull();
  expect(within(bills).getAllByRole('button', { pressed: false })).toHaveLength(
    3,
  );
  fireEvent.change(price, { target: { value: '85000' } });
  save();
  await focused(utility);
  expect(utility.getAttribute('aria-pressed')).toBe('false');
  fireEvent.click(utility);
  expect(utility.getAttribute('aria-pressed')).toBe('true');
  save();
  await screen.findByRole('button', { name: 'К публикации' });
  expect(
    vi.mocked(api).mock.calls.some(([url]) => url.endsWith('/transitions')),
  ).toBe(false);
}, 10_000);

test('the draft editor identifies invalid title and price before sending a patch', async () => {
  setup();
  render(<OwnerListings />);
  fireEvent.click(await screen.findByRole('button', { name: listing.title }));
  const title = await screen.findByLabelText('Название');
  const form = title.closest('form');
  if (!form) throw new Error('Listing editor form is missing');
  fireEvent.change(title, { target: { value: 'Я' } });
  fireEvent.submit(form);
  expect(screen.getByRole('alert').textContent).toContain(
    'Введите заголовок длиной не менее трёх символов.',
  );
  fireEvent.change(title, { target: { value: listing.title } });
  fireEvent.change(screen.getByLabelText('Цена, ₽'), {
    target: { value: '0' },
  });
  fireEvent.submit(form);
  expect(screen.getByRole('alert').textContent).toContain(
    'Укажите цену больше нуля.',
  );
  expect(
    vi.mocked(api).mock.calls.some(([, method]) => method === 'PATCH'),
  ).toBe(false);
});
test('a stale draft keeps the edits and can be saved after reopening', async () => {
  setup();
  const respond = vi.mocked(api).getMockImplementation()!;
  const pathToDraft = `v1/listings/${listing.id}`;
  let latestVersion = listing.version;
  vi.mocked(api).mockImplementation(async (path, method, ...args) => {
    if (path === pathToDraft && method === 'PATCH' && latestVersion === 3) {
      latestVersion = 4;
      throw new ApiError('Conflict', 409);
    }
    if (path === pathToDraft && !method && latestVersion === 4)
      return { ...listing, version: 4, price: '9200000' };
    return respond(path, method, ...args);
  });
  render(<OwnerListings />);
  fireEvent.click(await screen.findByRole('button', { name: listing.title }));
  const price = (await screen.findByLabelText('Цена, ₽')) as HTMLInputElement;
  fireEvent.change(price, { target: { value: '9100000' } });
  fireEvent.click(screen.getByRole('button', { name: 'Сохранить изменения' }));

  expect((await screen.findByRole('alert')).textContent).toContain(
    'Объявление изменилось.',
  );
  expect(price.value).toBe('9 100 000');
  fireEvent.click(
    screen.getByRole('button', { name: 'Отменить несохранённые изменения' }),
  );
  fireEvent.click(screen.getByRole('button', { name: listing.title }));
  const freshPrice = (await screen.findByLabelText(
    'Цена, ₽',
  )) as HTMLInputElement;
  expect(freshPrice.value).toBe('9 200 000');
  fireEvent.change(freshPrice, { target: { value: '9100000' } });
  fireEvent.click(screen.getByRole('button', { name: 'Сохранить изменения' }));
  await screen.findByText('Изменения сохранены.');
  expect(api).toHaveBeenCalledWith(
    pathToDraft,
    'PATCH',
    expect.objectContaining({ version: 4, price: 9100000 }),
  );
});

test('a same-deal rental warns on both reopens until restored edits are saved', async () => {
  setupPricedApartmentRental();
  const respond = vi.mocked(api).getMockImplementation()!;
  vi.mocked(api).mockImplementation(async (path, ...args) =>
    path === 'v1/auth/me'
      ? { ...((await respond(path, ...args)) as object), id: 'draft-owner' }
      : respond(path, ...args),
  );
  const key = `raui:listing-offer:draft-owner:${listing.id}`;
  const version = listing.version - 1;
  const description = 'Сдаётся на год.\n\nОкна выходят во двор.';
  const edits = { description };
  const copy = { version, dealType: 'long_rent', edits };
  localStorage.setItem(key, JSON.stringify(copy));
  const warning = /Черновик на сервере изменился/;
  async function reopen(expected: string) {
    const view = render(<OwnerListings />);
    fireEvent.click(await screen.findByRole('button', { name: listing.title }));
    const field = await screen.findByRole('textbox', { name: 'Описание' });
    expect(field).toHaveProperty('value', expected);
    expect(screen.getByText(warning).closest('#listing-editor')).toBeTruthy();
    expect(JSON.parse(localStorage.getItem(key)!)).toEqual({
      ...copy,
      edits: { description: expected },
    });
    return { view, field };
  }
  const first = await reopen(description);
  const revised = description + ' Просмотр вечером.';
  fireEvent.change(first.field, { target: { value: revised } });
  first.view.unmount();
  await reopen(revised);
  expect(
    vi.mocked(api).mock.calls.some(([, method]) => method === 'PATCH'),
  ).toBe(false);
  fireEvent.click(screen.getByRole('button', { name: 'Сохранить изменения' }));
  await screen.findByText('Изменения сохранены.');
  expect(api).toHaveBeenCalledWith(
    'v1/listings/' + listing.id,
    'PATCH',
    expect.objectContaining({ version: listing.version, description: revised }),
  );
  expect(screen.queryByText(warning)).toBeNull();
  expect(localStorage.getItem(key)).toBeNull();
});

test.each([
  { dealType: 'long_rent', title: 'Двухкомнатная квартира 48 м²' },
  { dealType: undefined, title: 'Сдаётся квартира у парка' },
])(
  'a draft isolates unverified local offer ($dealType)',
  async ({ dealType, title }) => {
    setup();
    const respond = vi.mocked(api).getMockImplementation()!;
    vi.mocked(api).mockImplementation(async (path, ...args) =>
      path === 'v1/auth/me'
        ? { ...((await respond(path, ...args)) as object), id: 'draft-owner' }
        : respond(path, ...args),
    );
    const key = `raui:listing-offer:draft-owner:${listing.id}`;
    const description = 'Сдаётся на год. Просмотр после семи вечера.';
    const stored = JSON.stringify({
      version: listing.version,
      dealType,
      edits: { title, description, price: '92000' },
    });
    localStorage.setItem(key, stored);
    render(<OwnerListings />);
    fireEvent.click(await screen.findByRole('button', { name: listing.title }));
    expect(await screen.findByLabelText('Название')).toHaveProperty(
      'value',
      listing.title,
    );
    expect(screen.getByLabelText('Описание')).toHaveProperty(
      'value',
      listing.description,
    );
    expect(screen.getByLabelText('Цена, ₽')).toHaveProperty(
      'value',
      '9 000 000',
    );
    fireEvent.click(screen.getByText(/Проверьте локальные правки/));
    expect(screen.getByText('Описание — ' + description)).toBeTruthy();
    expect(screen.getByText('Цена — 92 000 ₽')).toBeTruthy();
    expect(localStorage.getItem(key)).toBe(stored);
    fireEvent.change(screen.getByLabelText('Название'), {
      target: { value: 'Светлая квартира' },
    });
    expect(JSON.parse(localStorage.getItem(key)!)).toEqual({
      version: listing.version,
      dealType: 'sale',
      edits: { title: 'Светлая квартира' },
    });
  },
);

test.each([
  { committed: false, otherTabEdit: false, resume: 'reload' },
  { committed: true, otherTabEdit: false, resume: 'reload' },
  { committed: false, otherTabEdit: true, resume: 'reload' },
  { committed: false, otherTabEdit: false, resume: 'list' },
  { committed: false, otherTabEdit: false, resume: 'list-with-tour' },
  { committed: false, otherTabEdit: false, resume: 'list-with-concurrent-tab' },
])(
  'a saved draft restores pending details through $resume ($committed, $otherTabEdit)',
  async ({ committed, otherTabEdit, resume }) => {
    setup('draft', false, 5, resume === 'reload' ? 'owner' : 'agent');
    const respond = vi.mocked(api).getMockImplementation()!;
    const path = `v1/listings/${listing.id}`;
    const checkpointKey = `raui:listing-offer:draft-owner:${listing.id}`;
    const newerCheckpoint = JSON.stringify({
      version: 3,
      edits: { price: '9200000' },
    });
    let online = false;
    let latest = listing;
    vi.mocked(api).mockImplementation(async (url, method, ...args) => {
      if (url === 'v1/auth/me') {
        const user = (await respond(url, method, ...args)) as object;
        return { ...user, id: 'draft-owner' };
      }
      if (url === path && !method) return latest;
      if (url === path && method === 'PATCH') {
        const { price, description } = args[0] as {
          price: number;
          description: string;
        };
        if (committed || online)
          latest = {
            ...latest,
            price: committed ? `${price}.00` : String(price),
            description,
            version: latest.version + 1,
          };
        if (!online) throw new TypeError('Connection lost');
        if (otherTabEdit) localStorage.setItem(checkpointKey, newerCheckpoint);
        return latest;
      }
      return respond(url, method, ...args);
    });

    const first = render(<OwnerListings />);
    fireEvent.click(await screen.findByRole('button', { name: listing.title }));
    fireEvent.change(await screen.findByLabelText('Цена, ₽'), {
      target: { value: '9100000' },
    });
    fireEvent.change(screen.getByLabelText('Описание'), {
      target: { value: 'Новое описание квартиры рядом с парком' },
    });
    fireEvent.click(
      screen.getByRole('button', { name: 'Сохранить изменения' }),
    );
    await screen.findByText(/Правки полей сохранены в этом браузере/);
    if (resume === 'reload') {
      first.unmount();
      render(<OwnerListings />);
    } else {
      const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true);
      try {
        const concurrentTab = resume === 'list-with-concurrent-tab';
        if (resume === 'list-with-tour' || concurrentTab)
          fireEvent.change(screen.getByLabelText('Ссылка на 3D-тур'), {
            target: { value: 'https://tour.example/flat' },
          });
        if (concurrentTab)
          confirm.mockImplementationOnce(() => {
            localStorage.setItem(checkpointKey, newerCheckpoint);
            return true;
          });
        fireEvent.click(
          screen.getByRole('button', { name: /К списку объявлений/ }),
        );
        if (concurrentTab) {
          await screen.findByText(/Не удалось подтвердить сохранение правок/);
          expect(screen.getByLabelText<HTMLInputElement>('Цена, ₽').value).toBe(
            '9 100 000',
          );
          expect(localStorage.getItem(checkpointKey)).toBe(newerCheckpoint);
          return;
        }
        if (resume === 'list-with-tour')
          expect(confirm).toHaveBeenCalledWith(
            expect.stringContaining(
              'Остальные несохранённые правки будут потеряны',
            ),
          );
        else expect(confirm).not.toHaveBeenCalled();
        await screen.findByText(/Правки черновика остались в этом браузере/);
      } finally {
        confirm.mockRestore();
      }
    }

    online = true;
    fireEvent.click(await screen.findByRole('button', { name: listing.title }));
    expect(
      (await screen.findByLabelText<HTMLInputElement>('Цена, ₽')).value,
    ).toBe('9 100 000');
    expect(screen.getByLabelText<HTMLTextAreaElement>('Описание').value).toBe(
      'Новое описание квартиры рядом с парком',
    );
    if (resume === 'list-with-tour')
      expect(
        screen.getByLabelText<HTMLInputElement>('Ссылка на 3D-тур').value,
      ).toBe('');
    if (!committed) {
      fireEvent.click(
        screen.getByRole('button', { name: 'Сохранить изменения' }),
      );
      await screen.findByText('Изменения сохранены.');
    }
    expect(latest).toMatchObject({ id: listing.id, version: 4 });
    expect(Number(latest.price)).toBe(9100000);
    expect(localStorage.getItem(checkpointKey)).toBe(
      otherTabEdit ? newerCheckpoint : null,
    );
    expect(
      vi.mocked(api).mock.calls.filter(([, method]) => method === 'PATCH'),
    ).toEqual(
      Array.from({ length: committed ? 1 : 2 }, () => [
        path,
        'PATCH',
        expect.objectContaining({ version: 3, price: 9100000 }),
      ]),
    );
  },
);
test('published offer must be paused before editing and then uses authoritative fresh data', async () => {
  setup('published');
  render(<OwnerListings />);
  fireEvent.click(await screen.findByRole('button', { name: listing.title }));
  await screen.findByRole('button', { name: 'Редактировать' });
  expect(
    screen.queryByRole('button', { name: 'Сохранить изменения' }),
  ).toBeNull();
  await clickPublicationAction('Приостановить');
  await waitFor(() =>
    expect(api).toHaveBeenCalledWith(
      `v1/listings/${listing.id}/transitions`,
      'POST',
      { version: 3, status: 'paused' },
      expect.objectContaining({ idempotencyKey: expect.any(String) }),
    ),
  );
});
test('a moderation correction link focuses the requested price section', async () => {
  setup('rejected');
  const previousUrl = window.location.href;
  const previousState = window.history.state;
  window.history.replaceState(
    null,
    '',
    `/account/listings?listing=${listing.id}&edit=1&section=price`,
  );
  try {
    render(<OwnerListings />);
    const price = await screen.findByLabelText('Цена, ₽');
    await waitFor(() => expect(document.activeElement).toBe(price));
    expect(api).not.toHaveBeenCalledWith(
      expect.any(String),
      'POST',
      expect.anything(),
      expect.anything(),
    );
  } finally {
    window.history.replaceState(previousState, '', previousUrl);
  }
});
test('seller searches by address, deal and status and can clear the selection', async () => {
  setup();
  render(<OwnerListings />);
  await screen.findByRole('button', { name: listing.title });
  fireEvent.change(
    screen.getByLabelText('Адрес, название или номер объявления'),
    { target: { value: 'Парк' } },
  );
  fireEvent.change(screen.getByLabelText('Фильтр по сделке'), {
    target: { value: 'rent' },
  });
  fireEvent.change(screen.getByLabelText('Фильтр по статусу'), {
    target: { value: 'archived' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Найти объявления' }));
  await waitFor(() =>
    expect(
      vi.mocked(api).mock.calls.some(([path]) => {
        const params = new URLSearchParams(path.split('?')[1]);
        return (
          params.get('q') === 'Парк' &&
          params.get('deal') === 'rent' &&
          params.get('status') === 'archived'
        );
      }),
    ).toBe(true),
  );
  expect(
    await screen.findByText('По этим фильтрам объявлений нет.'),
  ).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Сбросить фильтры' }));
  expect(
    await screen.findByRole('button', { name: listing.title }),
  ).toBeTruthy();
});
test('owner sees the saved published card and can cancel editing without pausing publication', async () => {
  setup('published');
  const fallback = vi.mocked(api).getMockImplementation()!;
  const active = { ...listing, status: 'published', property_id: 'property' };
  vi.mocked(api).mockImplementation(async (path, method, body, options) => {
    if (path === `v1/listings/${listing.id}`) return active;
    if (path === `v1/listings/${listing.id}/active-edit`)
      return { revision: null };
    if (path === 'v1/properties/property')
      return {
        version: 2,
        category_code: 'apartment',
        attributes: {},
        address: { formatted: 'Сохранённый адрес объекта' },
      };
    if (path === 'v1/categories/apartment/attributes') return [];
    return fallback(path, method, body, options);
  });
  render(<OwnerListings />);
  const table = await screen.findByRole('table', {
    name: 'Список объявлений',
  });
  fireEvent.click(within(table).getByRole('button', { name: listing.title }));
  const preview = await screen.findByRole('region', {
    name: 'Сохранённые данные объявления',
  });
  expect(within(preview).getByText(listing.description)).toBeTruthy();
  const firstPhoto = within(preview).getAllByRole('img')[0]!;
  const edit = screen.getByRole('button', { name: 'Редактировать' });
  expect(
    firstPhoto.compareDocumentPosition(edit) & Node.DOCUMENT_POSITION_FOLLOWING,
  ).toBeTruthy();
  const before = window.location.href;
  fireEvent.click(
    within(preview).getByRole('button', { name: 'Добавить планировку' }),
  );
  const targetGallery = await screen.findByRole('region', {
    name: 'Файлы объявления',
  });
  expect(document.activeElement).toBe(
    within(targetGallery).getByLabelText('Добавить планировку', {
      selector: 'input[type="file"]',
    }),
  );
  expect(window.location.href).toBe(before);
  const description = await screen.findByRole('textbox', { name: 'Описание' });
  expect(description).toHaveProperty('value', listing.description);
  fireEvent.change(description, { target: { value: 'Описание в черновике' } });
  const exit = vi.spyOn(window, 'confirm').mockReturnValue(true);
  fireEvent.click(screen.getByRole('button', { name: 'Выйти из редактора' }));
  expect(exit).toHaveBeenCalledOnce();
  exit.mockRestore();
  expect(
    within(
      await screen.findByRole('region', {
        name: 'Сохранённые данные объявления',
      }),
    ).getByText(listing.description),
  ).toBeTruthy();
  expect(screen.getByText('Статус: Опубликовано')).toBeTruthy();
  expect(
    vi
      .mocked(api)
      .mock.calls.filter(([, method]) => method && method !== 'GET'),
  ).toEqual([]);
  fireEvent.click(screen.getByRole('button', { name: 'Редактировать' }));
  expect(
    await screen.findByRole('button', { name: 'Сохранить изменения' }),
  ).toBeTruthy();
  expect(document.activeElement).toBe(
    screen.getByRole('heading', { name: 'Редактирование объявления' }),
  );
  expect(
    screen.queryByRole('region', { name: 'Сохранённые данные объявления' }),
  ).toBeNull();
  expect(
    screen.queryByRole('navigation', { name: 'Разделы объявления' }),
  ).toBeNull();
  const descriptionSection = screen.getByRole('region', {
    name: 'Описание',
  });
  expect(
    within(descriptionSection).getByRole('textbox', { name: 'Описание' }),
  ).toHaveProperty('value', listing.description);
  const gallery = screen.getByRole('region', { name: 'Файлы объявления' });
  expect(
    within(gallery).getByLabelText('Добавить фотографию', {
      selector: 'input[type="file"]',
    }),
  ).toBeTruthy();
  expect(
    within(gallery).getAllByRole('button', { name: 'Удалить фото' }),
  ).toHaveLength(5);
});

test.each([
  ['description', 'Описание'],
  ['photos', 'Фото'],
])(
  'a direct published correction link focuses its %s section',
  async (section, heading) => {
    setup('published');
    const fallback = vi.mocked(api).getMockImplementation()!;
    const active = { ...listing, status: 'published', property_id: 'property' };
    vi.mocked(api).mockImplementation(async (path, method, body, options) => {
      if (path === `v1/listings/${listing.id}`) return active;
      if (path === `v1/listings/${listing.id}/active-edit`)
        return { revision: null };
      if (path === 'v1/properties/property')
        return { version: 2, category_code: 'apartment', attributes: {} };
      if (path === 'v1/categories/apartment/attributes') return [];
      return fallback(path, method, body, options);
    });
    const previousUrl = window.location.href;
    const previousState = window.history.state;
    window.history.replaceState(
      null,
      '',
      `/account/listings?listing=${listing.id}&edit=1&section=${section}#listing-editor`,
    );
    try {
      render(<OwnerListings />);
      const target = await screen.findByRole('heading', {
        name: heading,
        level: 3,
      });
      expect(document.activeElement).toBe(target);
      expect(
        target
          .closest('[data-listing-section]')
          ?.getAttribute('data-listing-section'),
      ).toBe(section);
    } finally {
      window.history.replaceState(previousState, '', previousUrl);
    }
  },
);

test('one save sends the edited published offer for review and keeps the original card', async () => {
  setup('published');
  const fallback = vi.mocked(api).getMockImplementation()!;
  const path = 'v1/listings/' + listing.id;
  const address = 'Сохранённый адрес объекта';
  const active = {
    ...listing,
    status: 'published',
    property_id: 'property',
    terms: { saleType: 'alternative', negotiable: true },
  };
  vi.mocked(api).mockImplementation(async (route, method, body, options) => {
    if (route === path) return active;
    if (route === 'v1/properties/property')
      return {
        version: 2,
        category_code: 'apartment',
        attributes: {
          floor: 2,
          floors: 12,
          rooms: 1,
          room_details: '[{"area":14}]',
        },
        address: { formatted: address },
      };
    if (route === 'v1/categories/apartment/attributes')
      return [
        { code: 'floor', name: 'Этаж', required: false, kind: 'number' },
        { code: 'floors', name: 'Этажность', required: false, kind: 'number' },
        {
          code: 'rooms',
          name: 'Количество комнат',
          required: false,
          kind: 'number',
        },
        {
          code: 'room_details',
          name: 'Площади и планировка комнат',
          required: false,
          kind: 'string',
        },
      ];
    if (route === path + '/active-edit')
      return method === 'PATCH'
        ? { state: 'pending', listing: active, revision: { status: 'pending' } }
        : { revision: null };
    return fallback(route, method, body, options);
  });
  render(<OwnerListings />);
  fireEvent.click(
    await screen.findByRole('button', {
      name: 'Редактировать объявление: ' + listing.title,
    }),
  );
  const description = await screen.findByRole('textbox', { name: 'Описание' });
  const title = screen.getByRole('textbox', { name: 'Название' });
  const price = screen.getByRole('textbox', { name: 'Цена, ₽' });
  const deal = screen.getByRole('combobox', { name: 'Вид сделки' });
  const floor = screen.getByRole('spinbutton', { name: /^Этаж\s*\*$/ });
  expect(title).toHaveProperty('value', listing.title);
  expect(price).toHaveProperty('value', '9 000 000');
  expect(description).toHaveProperty('value', listing.description);
  expect(deal).toHaveProperty('value', 'sale');
  expect(floor).toHaveProperty('valueAsNumber', 2);
  expect(screen.getByLabelText('Тип продажи')).toHaveProperty(
    'value',
    'alternative',
  );
  expect(screen.getByText('Адрес объекта: ' + address)).toBeTruthy();
  expect(screen.queryByRole('textbox', { name: 'Адрес' })).toBeNull();
  expect(
    screen
      .getByRole('link', { name: 'Открыть опубликованное объявление' })
      .getAttribute('href'),
  ).toBe('/listings/' + listing.id);
  fireEvent.change(deal, { target: { value: 'long_rent' } });
  expect(title).toHaveProperty('value', '');
  const rentalPrice = screen.getByRole('textbox', { name: /^Цена.*₽/ });
  expect(rentalPrice).toHaveProperty('value', '');
  const rentalDescription = screen.getByRole('textbox', { name: 'Описание' });
  expect(rentalDescription).toHaveProperty('value', '');
  fireEvent.change(title, { target: { value: 'Квартира рядом с парком' } });
  fireEvent.change(rentalDescription, {
    target: { value: 'Новое описание той же квартиры' },
  });
  fireEvent.change(rentalPrice, { target: { value: '85000' } });
  const utilities = screen.getByRole('group', { name: 'Коммунальные платежи' });
  fireEvent.click(
    within(utilities).getByRole('button', {
      name: 'Арендатор оплачивает всю квитанцию',
    }),
  );
  // Switching the deal mounts the rental controls in their own section.
  const rentalFloor = screen.getByRole('spinbutton', { name: /^Этаж\s*\*$/ });
  expect(rentalFloor).toHaveProperty('valueAsNumber', 2);
  fireEvent.change(rentalFloor, { target: { value: '3' } });
  expect(rentalFloor).toHaveProperty('valueAsNumber', 3);
  fireEvent.click(
    screen.getByText('Площади и планировка комнат', { selector: 'summary' }),
  );
  const room = screen.getByLabelText('Площадь комнаты 1, м²');
  expect(room).toHaveProperty('valueAsNumber', 14);
  fireEvent.change(room, { target: { value: '18.5' } });
  expect(
    vi
      .mocked(api)
      .mock.calls.filter(([, method]) => method && method !== 'GET'),
  ).toEqual([]);
  fireEvent.click(screen.getByRole('button', { name: 'Сохранить изменения' }));
  await screen.findByText(/Правки отправлены на проверку/);
  expect(
    vi
      .mocked(api)
      .mock.calls.filter(([, method]) => method && method !== 'GET'),
  ).toEqual([
    [
      path + '/active-edit',
      'PATCH',
      {
        version: 3,
        propertyVersion: 2,
        mode: 'submit',
        title: 'Квартира рядом с парком',
        description: 'Новое описание той же квартиры',
        price: 85000,
        dealType: 'long_rent',
        terms: { utilitiesIncluded: false, utilitiesFullBill: true },
        attributes: {
          floor: 3,
          floors: 12,
          rooms: 1,
          room_details: '[{"area":18.5}]',
        },
      },
      { idempotencyKey: expect.any(String) },
    ],
  ]);
  expect(
    within(
      await screen.findByRole('region', {
        name: 'Сохранённые данные объявления',
      }),
    ).getByText(listing.description),
  ).toBeTruthy();
  expect(screen.getByText('Статус: Опубликовано')).toBeTruthy();
});

test.each(['save', 'cancel'] as const)(
  'published photo replacement uses private staging before %s',
  async (action) => {
    setup('published');
    const fallback = vi.mocked(api).getMockImplementation()!;
    const path = 'v1/listings/' + listing.id + '/active-edit';
    const privateMedia = 'v1/media/active-edit/revision-1';
    const active = { ...listing, status: 'published', property_id: 'property' };
    vi.mocked(api).mockImplementation(async (route, method, body, options) => {
      if (route === 'v1/listings/' + listing.id) return active;
      if (route === 'v1/properties/property')
        return { version: 2, category_code: 'apartment', attributes: {} };
      if (route === 'v1/categories/apartment/attributes')
        return [
          {
            code: 'living_area',
            name: 'Жилая площадь',
            kind: 'number',
            required: false,
            options: [],
          },
        ];
      if (route === 'v1/media/listing/' + listing.id) {
        const photos = (await fallback(
          route,
          method,
          body,
          options,
        )) as unknown[];
        return [
          ...photos,
          { id: 'existing-plan', state: 'ready', kind: 'floor_plan' },
        ];
      }
      if (route === privateMedia) return { id: 'replacement', state: 'ready' };
      if (route === path && method === 'PATCH') {
        if ((body as { mode: string }).mode === 'draft')
          return {
            state: 'draft',
            listing: active,
            revision: {
              id: 'revision-1',
              version: 1,
              status: 'draft',
              listingVersion: 3,
              propertyVersion: 2,
              fields: {},
            },
          };
        return {
          state: 'applied',
          listing: { ...active, version: 4 },
          revision: null,
        };
      }
      if (route === path && method === 'DELETE') return undefined;
      if (route === path) return { revision: null };
      return fallback(route, method, body, options);
    });
    render(<OwnerListings />);
    if (action === 'save') {
      const table = await screen.findByRole('table', {
        name: 'Список объявлений',
      });
      fireEvent.click(
        within(table).getByRole('button', { name: listing.title }),
      );
      const preview = within(
        await screen.findByRole('region', {
          name: 'Сохранённые данные объявления',
        }),
      );
      await preview.findByText('Указать жилую площадь');
      fireEvent.click(preview.getByRole('button', { name: 'Улучшить' }));
      const livingArea = await screen.findByLabelText('Жилая площадь');
      expect(document.activeElement).toBe(livingArea);
      fireEvent.change(livingArea, { target: { value: '24' } });
      expect(
        screen
          .getByRole('region', { name: 'Характеристики' })
          .contains(livingArea),
      ).toBe(true);
    } else {
      fireEvent.click(
        await screen.findByRole('button', {
          name: 'Редактировать объявление: ' + listing.title,
        }),
      );
    }
    const photosSection = await screen.findByRole('region', { name: 'Фото' });
    const gallery = within(
      within(photosSection).getByRole('region', {
        name: 'Файлы объявления',
      }),
    );
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true);
    try {
      fireEvent.click(
        gallery.getAllByRole('button', { name: 'Удалить фото' })[0]!,
      );
    } finally {
      confirm.mockRestore();
    }
    expect(
      vi
        .mocked(api)
        .mock.calls.filter(([, method]) => method && method !== 'GET'),
    ).toEqual([]);
    expect(gallery.getByText('4 из 21')).toBeTruthy();
    fireEvent.change(
      gallery.getByLabelText('Добавить фотографию', {
        selector: 'input[type="file"]',
      }),
      {
        target: {
          files: [
            new File(['test-image'], 'replacement.png', { type: 'image/png' }),
          ],
        },
      },
    );
    await gallery.findByText('5 из 21');
    expect(api).toHaveBeenCalledWith(
      privateMedia,
      'POST',
      {
        kind: 'photo',
        filename: 'replacement.png',
        mime: 'image/png',
        base64: expect.any(String),
      },
      { idempotencyKey: expect.any(String) },
    );
    expect(
      gallery.getAllByRole('img').map((image) => image.getAttribute('src')),
    ).toEqual(
      expect.arrayContaining([
        expect.stringContaining('/api/' + privateMedia + '/replacement/'),
        expect.stringContaining('/api/v1/media/existing-plan/'),
      ]),
    );
    if (action === 'save') {
      fireEvent.click(
        screen.getByRole('button', { name: 'Сохранить изменения' }),
      );
      await screen.findByText('Изменения сохранены.');
      expect(api).toHaveBeenCalledWith(
        path,
        'PATCH',
        {
          version: 3,
          propertyVersion: 2,
          mode: 'submit',
          revision: { id: 'revision-1', version: 1 },
          attributes: { living_area: 24 },
          media: {
            photoIds: [
              'photo-1',
              'photo-2',
              'photo-3',
              'photo-4',
              'replacement',
            ],
            floorPlanIds: ['existing-plan'],
            rotations: {},
          },
        },
        { idempotencyKey: expect.any(String) },
      );
    } else {
      const exit = vi.spyOn(window, 'confirm').mockReturnValue(true);
      fireEvent.click(
        screen.getByRole('button', { name: 'Выйти из редактора' }),
      );
      expect(exit).toHaveBeenCalledOnce();
      exit.mockRestore();
      await screen.findByRole('region', {
        name: 'Сохранённые данные объявления',
      });
      expect(api).toHaveBeenCalledWith(path, 'DELETE', {
        id: 'revision-1',
        version: 1,
      });
      expect(
        vi
          .mocked(api)
          .mock.calls.filter(
            ([route, method]) => route === path && method === 'PATCH',
          ),
      ).toHaveLength(1);
    }
    expect(
      vi
        .mocked(api)
        .mock.calls.filter(
          ([route, method]) =>
            method &&
            method !== 'GET' &&
            route !== path &&
            route !== privateMedia,
        ),
    ).toEqual([]);
    expect(screen.getByText('Статус: Опубликовано')).toBeTruthy();
  },
);

test('editing room details in a paused listing tracks unsaved changes and saves the room data', async () => {
  setup('paused');
  const fallback = vi.mocked(api).getMockImplementation()!;
  const listingPath = 'v1/listings/' + listing.id;
  const propertyPath = 'v1/properties/room-property';
  const saved = { ...listing, status: 'paused', property_id: 'room-property' };
  vi.mocked(api).mockImplementation(async (path, method, body, options) => {
    if (path === listingPath) return saved;
    if (path === propertyPath)
      return {
        id: 'room-property',
        version: method === 'PATCH' ? 3 : 2,
        category_code: 'apartment',
        attributes:
          method === 'PATCH'
            ? (body as { attributes: Record<string, unknown> }).attributes
            : { rooms: 1, area: 50, room_details: '[{"area":14}]' },
      };
    if (path === 'v1/categories/apartment/attributes')
      return [
        {
          code: 'rooms',
          name: 'Количество комнат',
          kind: 'number',
          required: false,
          options: [],
        },
        {
          code: 'area',
          name: 'Общая площадь',
          kind: 'number',
          required: false,
          options: [],
        },
        {
          code: 'room_details',
          name: 'Площади и планировка комнат',
          kind: 'string',
          required: false,
          options: [],
        },
      ];
    return fallback(path, method, body, options);
  });
  render(<OwnerListings />);
  fireEvent.click(await screen.findByRole('button', { name: listing.title }));
  const details = await screen.findByText('Площади и планировка комнат', {
    selector: 'summary',
  });
  fireEvent.click(details);
  const firstRoom = screen.getByLabelText('Площадь комнаты 1, м²');
  expect(firstRoom).toHaveProperty('valueAsNumber', 14);
  fireEvent.change(firstRoom, { target: { value: '16' } });
  expect(
    screen.getByRole('button', { name: 'Отменить правки характеристик' }),
  ).toBeTruthy();
  fireEvent.click(
    screen.getByRole('button', { name: 'Отменить правки характеристик' }),
  );
  expect(firstRoom).toHaveProperty('valueAsNumber', 14);
  fireEvent.change(firstRoom, { target: { value: '16' } });
  const rooms = screen.getByRole('group', {
    name: 'Быстрый выбор количества комнат',
  });
  fireEvent.click(within(rooms).getByRole('button', { name: '2' }));
  fireEvent.change(await screen.findByLabelText('Площадь комнаты 2, м²'), {
    target: { value: '12' },
  });
  fireEvent.click(within(rooms).getByRole('button', { name: '1' }));
  expect(screen.getByLabelText('Площадь комнаты 2, м²')).toHaveProperty(
    'valueAsNumber',
    12,
  );
  fireEvent.click(screen.getByRole('button', { name: 'Сохранить изменения' }));
  expect(
    screen.getAllByText(
      'Уберите сведения о комнатах сверх указанного количества.',
    ).length,
  ).toBeGreaterThan(0);
  expect(api).not.toHaveBeenCalledWith(
    propertyPath,
    'PATCH',
    expect.anything(),
  );
  fireEvent.click(within(rooms).getByRole('button', { name: '2' }));
  const area = screen.getByLabelText(/^Общая площадь\s*\*$/);
  fireEvent.change(area, { target: { value: '20' } });
  fireEvent.click(screen.getByRole('button', { name: 'Сохранить изменения' }));
  expect(
    screen.getAllByText(
      'Сумма площадей комнат не может превышать площадь объекта.',
    ).length,
  ).toBeGreaterThan(0);
  expect(api).not.toHaveBeenCalledWith(
    propertyPath,
    'PATCH',
    expect.anything(),
  );
  fireEvent.change(area, { target: { value: '50' } });
  fireEvent.click(screen.getByRole('button', { name: 'Сохранить изменения' }));
  await screen.findByText('Характеристики сохранены.');
  expect(api).toHaveBeenCalledWith(propertyPath, 'PATCH', {
    version: 2,
    attributes: {
      rooms: 2,
      area: 50,
      room_details: '[{"area":16},{"area":12}]',
    },
  });
});

test('shows the latest rejected edit to the owner without changing published status', async () => {
  setup('published');
  const fallback = vi.mocked(api).getMockImplementation()!;
  vi.mocked(api).mockImplementation(async (path, method, body, options) => {
    if (path === 'v1/listings/' + listing.id + '/history')
      return [
        { event: 'listing.active_edit.submitted', after_data: {} },
        {
          event: 'listing.active_edit.rejected',
          after_data: { reason: 'Исправьте описание ремонта.' },
        },
      ];
    return fallback(path, method, body, options);
  });
  render(<OwnerListings />);
  fireEvent.click(await screen.findByRole('button', { name: listing.title }));
  expect(await screen.findByText(/Исправьте описание ремонта\./)).toBeTruthy();
  expect(screen.getByText('Статус: Опубликовано')).toBeTruthy();
});

test('editing a paused listing preserves its address and saves existing content changes', async () => {
  setup('paused');
  const fallback = vi.mocked(api).getMockImplementation()!;
  const listingPath = 'v1/listings/' + listing.id;
  const propertyId = 'property-existing';
  const address = 'Сохранённый адрес объекта';
  let saved = {
    ...listing,
    status: 'paused',
    address,
    property_id: propertyId,
    terms: { saleType: 'alternative', negotiable: true } as Record<
      string,
      string | boolean
    >,
  };
  let property = {
    id: propertyId,
    version: 2,
    category_code: 'apartment',
    attributes: { floor: 2, floors: 12 },
    address: { formatted: address },
  };
  const media = Array.from({ length: 5 }, (_, i) => ({
    id: 'existing-photo-' + i,
    state: 'ready',
    kind: 'photo',
  }));
  vi.mocked(api).mockImplementation(async (path, method, body, options) => {
    if (path === listingPath) {
      if (method === 'PATCH')
        saved = { ...saved, ...(body as Partial<typeof saved>), version: 5 };
      return saved;
    }
    if (path === 'v1/properties/' + propertyId) {
      if (method === 'PATCH') {
        property = {
          ...property,
          attributes: (body as { attributes: typeof property.attributes })
            .attributes,
          version: 3,
        };
        saved = { ...saved, version: 6 };
      }
      return property;
    }
    if (path === 'v1/categories/apartment/attributes')
      return [
        { code: 'floor', name: 'Этаж', required: false, kind: 'number' },
        { code: 'floors', name: 'Этажность', required: false, kind: 'number' },
      ];
    if (path === 'v1/media/listing/' + listing.id) return [...media];
    if (path === 'v1/media/existing-photo-0' && method === 'DELETE') {
      media.shift();
      return {};
    }
    if (path === 'v1/media' && method === 'POST') {
      const replacement = { id: 'replacement', state: 'ready', kind: 'photo' };
      media.push(replacement);
      return replacement;
    }
    return fallback(path, method, body, options);
  });
  render(<OwnerListings />);
  fireEvent.click(
    await screen.findByRole('button', {
      name: 'Редактировать объявление: ' + listing.title,
    }),
  );
  const description = await screen.findByRole('textbox', {
    name: /^Описание$/,
  });
  expect(description).toHaveProperty('value', listing.description);
  expect(screen.queryByRole('textbox', { name: /^Адрес$/ })).toBeNull();
  const saleType = screen.getByLabelText('Тип продажи');
  expect(saleType).toHaveProperty('value', 'alternative');
  fireEvent.change(saleType, { target: { value: 'direct' } });
  fireEvent.change(description, {
    target: { value: 'Новое описание той же квартиры' },
  });
  fireEvent.click(
    screen.getByRole('button', { name: /^Сохранить изменения$/ }),
  );
  await screen.findByText('Изменения сохранены.');
  expect(saved.terms).toEqual({ saleType: 'direct', negotiable: true });
  expect(saved.address).toBe(address);
  expect(saved.description).toBe('Новое описание той же квартиры');

  const floor = screen.getByRole('spinbutton', { name: /^Этаж\s*\*$/ });
  expect(floor).toHaveProperty('valueAsNumber', 2);
  fireEvent.change(floor, { target: { value: '3' } });
  fireEvent.change(screen.getByLabelText('Название'), {
    target: { value: 'Квартира на третьем этаже' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Сохранить изменения' }));
  await screen.findByText('Характеристики сохранены.');
  expect(saved.title).toBe('Квартира на третьем этаже');
  expect(property.attributes).toEqual({ floor: 3, floors: 12 });
  expect(property.address.formatted).toBe(address);

  const confirmation = vi.spyOn(window, 'confirm').mockReturnValue(true);
  try {
    fireEvent.click(
      screen.getAllByRole('button', { name: /^Удалить фото$/ })[0]!,
    );
    await screen.findByText(/Фотография удалена/);
    expect(api).toHaveBeenCalledWith('v1/media/existing-photo-0', 'DELETE');
  } finally {
    confirmation.mockRestore();
  }
  fireEvent.change(screen.getByLabelText('Добавить фотографию'), {
    target: {
      files: [
        new File(['test-image'], 'новое-фото.png', { type: 'image/png' }),
      ],
    },
  });
  await waitFor(() =>
    expect(media.map(({ id }) => id)).toEqual([
      'existing-photo-1',
      'existing-photo-2',
      'existing-photo-3',
      'existing-photo-4',
      'replacement',
    ]),
  );
  expect(
    vi
      .mocked(api)
      .mock.calls.filter(([path]) => path === listingPath + '/transitions')
      .map(([, , body]) => body),
  ).toEqual([]);
});
test('archive changes the saved listing only after confirmation', async () => {
  setup('published');
  const confirm = vi
    .spyOn(window, 'confirm')
    .mockReturnValueOnce(false)
    .mockReturnValueOnce(true);
  try {
    render(<OwnerListings />);
    const saved = await screen.findByRole('button', { name: listing.title });
    fireEvent.click(saved);
    const transitionPath = `v1/listings/${listing.id}/transitions`;

    await clickPublicationAction('Перенести в архив');
    expect(
      vi.mocked(api).mock.calls.some(([path]) => path === transitionPath),
    ).toBe(false);
    const menu = await openPublicationActions();
    expect(
      menu.getByRole('link', { name: 'Открыть опубликованное объявление' }),
    ).toBeTruthy();

    fireEvent.click(menu.getByRole('button', { name: 'Перенести в архив' }));
    await screen.findByText('Объявление перенесено в архив.');
    expect(api).toHaveBeenCalledWith(
      transitionPath,
      'POST',
      { version: 3, status: 'archived' },
      expect.objectContaining({ idempotencyKey: expect.any(String) }),
    );
    expect(
      within(saved.closest('tr')!).getByText('В архиве', {
        selector: '[data-status="archived"]',
      }),
    ).toBeTruthy();
    expect(
      screen.queryByRole('button', { name: 'Перенести в архив' }),
    ).toBeNull();
    expect(
      screen.queryByRole('button', {
        name: 'Действия: Управление публикацией',
      }),
    ).toBeNull();
  } finally {
    confirm.mockRestore();
  }
});
test.each([false, true])(
  'a failed listing request can be retried, session expires: %s',
  async (sessionExpired) => {
    setup();
    const respond = vi.mocked(api).getMockImplementation()!;
    let listReads = 0;
    vi.mocked(api).mockImplementation(async (path, ...args) => {
      if (path === 'v1/listings?limit=20') {
        if (++listReads === 1) throw new Error('Temporary list failure');
        if (sessionExpired)
          throw new ApiError('Войдите в аккаунт, чтобы продолжить.', 401);
      }
      return respond(path, ...args);
    });
    render(<OwnerListings />);
    expect(
      await screen.findByText('Не удалось загрузить список объявлений.'),
    ).toBeTruthy();
    expect(screen.queryByText('Объявлений пока нет.')).toBeNull();
    fireEvent.click(
      screen.getByRole('button', { name: 'Повторить загрузку объявлений' }),
    );
    if (sessionExpired) {
      expect(
        await screen.findByRole('link', {
          name: 'Войти или зарегистрироваться',
        }),
      ).toBeTruthy();
      expect(screen.queryByText('Создание объекта')).toBeNull();
    } else {
      expect(
        await screen.findByRole('button', { name: listing.title }),
      ).toBeTruthy();
    }
    expect(
      screen.queryByText('Не удалось загрузить список объявлений.'),
    ).toBeNull();
  },
);
test('failed pagination keeps saved listings and retries the same cursor', async () => {
  setup();
  const respond = vi.mocked(api).getMockImplementation()!;
  const firstPage = Array.from({ length: 20 }, (_, index) => ({
    ...listing,
    id: `draft-${index}`,
    title: `Черновик ${index}`,
  }));
  const nextPagePath = 'v1/listings?limit=20&after=draft-19';
  let attempts = 0;
  vi.mocked(api).mockImplementation(async (path, ...args) => {
    if (path === 'v1/listings?limit=20') return firstPage;
    if (path === nextPagePath) {
      if (++attempts === 1) throw new Error('Страница временно недоступна.');
      return [{ ...listing, id: 'draft-next', title: 'Следующий черновик' }];
    }
    return respond(path, ...args);
  });

  render(<OwnerListings />);
  const loadMore = await screen.findByRole('button', {
    name: 'Показать ещё объявления',
  });
  fireEvent.click(loadMore);
  await screen.findByText('Страница временно недоступна.');
  expect(screen.getByRole('button', { name: 'Черновик 19' })).toBeTruthy();
  fireEvent.click(loadMore);
  await screen.findByRole('button', { name: 'Следующий черновик' });
  expect(attempts).toBe(2);
  expect(screen.getByRole('button', { name: 'Черновик 19' })).toBeTruthy();
  expect(
    screen.queryByRole('button', { name: 'Показать ещё объявления' }),
  ).toBeNull();
});
test('an expired session on opening a draft returns to sign-in', async () => {
  setup();
  const respond = vi.mocked(api).getMockImplementation()!;
  vi.mocked(api).mockImplementation(async (path, ...args) => {
    if (path === `v1/listings/${listing.id}`)
      throw new ApiError('Войдите в аккаунт, чтобы продолжить.', 401);
    return respond(path, ...args);
  });
  render(<OwnerListings />);
  fireEvent.click(await screen.findByRole('button', { name: listing.title }));
  expect(
    await screen.findByRole('link', { name: 'Войти или зарегистрироваться' }),
  ).toBeTruthy();
  expect(screen.queryByRole('button', { name: listing.title })).toBeNull();
});
test('failed access exposes no draft controls', async () => {
  vi.mocked(api).mockRejectedValue(
    new ApiError('Войдите в аккаунт, чтобы продолжить.', 401),
  );
  render(<OwnerListings />);
  await screen.findByRole('alert');
  expect(
    screen
      .getByRole('link', { name: 'Войти или зарегистрироваться' })
      .getAttribute('href'),
  ).toBe('/account?action=listings');
  expect(screen.queryByLabelText('Цена, ₽')).toBeNull();
});
test('only the creation screen carries the publication request through sign-in', async () => {
  vi.mocked(api).mockRejectedValue(
    new ApiError('Войдите в аккаунт, чтобы продолжить.', 401),
  );
  render(<OwnerListings creationOnly />);
  expect(
    (
      await screen.findByRole('link', { name: 'Войти или зарегистрироваться' })
    ).getAttribute('href'),
  ).toBe('/account?action=publish');
});
test('unverified phone does not expose creation or publication controls', async () => {
  setup();
  vi.mocked(api).mockImplementation(async (path) =>
    path === 'v1/auth/me'
      ? { role: 'owner', email_verified_at: 'now', phone_verified_at: null }
      : [],
  );
  render(<OwnerListings />);
  await screen.findByText('Чтобы редактировать и размещать объявления,', {
    exact: false,
  });
  expect(
    screen
      .getByRole('link', { name: 'подтвердите телефон' })
      .getAttribute('href'),
  ).toBe('/account?section=contacts#verify-primary-phone');
  expect(screen.queryByRole('button', { name: /^Далее/ })).toBeNull();
});

test('buyer is sent to the catalog without prompting for seller verification', async () => {
  vi.mocked(api).mockResolvedValue({
    role: 'buyer',
    email_verified_at: null,
    phone_verified_at: null,
  });
  render(<OwnerListings />);
  await screen.findByText('Размещение доступно в кабинете продавца.');
  expect(screen.getByRole('link', { name: 'Перейти в каталог' })).toBeTruthy();
  expect(
    screen.queryByRole('link', { name: 'Профиль и подтверждение контактов' }),
  ).toBeNull();
  expect(api).toHaveBeenCalledTimes(1);
});

test('pending registration directs the seller to the contact that still needs confirmation', async () => {
  vi.mocked(api).mockResolvedValue({
    role: 'agent',
    email_verified_at: null,
    phone_verified_at: 'now',
    registration_approval_state: 'pending',
  });
  render(<OwnerListings />);
  expect(
    (
      await screen.findByRole('link', { name: 'подтвердите почту' })
    ).getAttribute('href'),
  ).toBe('/account?section=contacts#verify-email');
  expect(screen.queryByText(/Дождитесь одобрения/)).toBeNull();
  expect(screen.queryByRole('button', { name: /^Далее/ })).toBeNull();
});

test('verified owner awaiting registration approval can read listings without editing them', async () => {
  setup();
  const fallback = vi.mocked(api).getMockImplementation()!;
  vi.mocked(api).mockImplementation((path, ...args) =>
    path === 'v1/auth/me'
      ? Promise.resolve({
          role: 'owner',
          email_verified_at: 'now',
          phone_verified_at: 'now',
          registration_approval_state: 'pending',
        })
      : fallback(path, ...args),
  );
  render(<OwnerListings />);
  await screen.findByText(
    /Редактировать и размещать объявления можно после одобрения регистрации/,
  );
  await screen.findByText(listing.title);
  expect(screen.queryByRole('button', { name: listing.title })).toBeNull();
  expect(screen.queryByRole('button', { name: /^Далее/ })).toBeNull();
});

test('an existing apartment draft requires rooms but not the kitchen and preserves other attributes', async () => {
  setup();
  const fallback = vi.mocked(api).getMockImplementation()!;
  const property = {
    id: 'property',
    version: 2,
    category_code: 'apartment',
    attributes: { area: 45, floor: 2, floors: 5 },
    address: { formatted: 'Москва, улица 1' },
  };
  vi.mocked(api).mockImplementation(async (path, method, body, options) => {
    if (path === `v1/listings/${listing.id}`)
      return { ...listing, property_id: property.id };
    if (path === 'v1/categories/apartment/attributes')
      return [
        {
          code: 'area',
          name: 'Общая площадь, м²',
          kind: 'number',
          required: true,
          options: [],
        },
        {
          code: 'kitchen_area',
          name: 'Площадь кухни, м²',
          kind: 'number',
          // Legacy catalog metadata must not require this in a manual listing.
          required: true,
          options: [],
        },
        {
          code: 'rooms',
          name: 'Комнаты',
          kind: 'number',
          required: false,
          options: [],
        },
      ];
    if (path === 'v1/properties/property')
      return method === 'PATCH'
        ? {
            ...property,
            version: 3,
            attributes: { area: 46, rooms: 3, floor: 2, floors: 5 },
          }
        : property;
    return fallback(path, method, body, options);
  });
  render(<OwnerListings />);
  fireEvent.click(await screen.findByRole('button', { name: listing.title }));
  await screen.findByLabelText('Общая площадь, м² *');
  const rooms = screen.getByRole('group', {
    name: 'Быстрый выбор количества комнат',
  });
  expect(rooms.querySelector('[aria-invalid="true"]')).toBeNull();
  const kitchen = screen.getByLabelText<HTMLInputElement>('Площадь кухни, м²');
  expect(kitchen.required).toBe(false);
  expect(kitchen.value).toBe('');
  const submit = screen.getByRole<HTMLButtonElement>('button', {
    name: 'Перейти к предпросмотру',
  });
  expect(submit.disabled).toBe(true);
  const areaInput = await screen.findByLabelText('Общая площадь, м² *');
  fireEvent.change(areaInput, { target: { value: '0' } });
  const characteristicsForm = areaInput.closest('form');
  if (!characteristicsForm) throw new Error('Characteristics form is missing');
  fireEvent.submit(characteristicsForm);
  expect(screen.getByRole('alert').textContent).toContain('Заполните: Комнаты');
  expect(kitchen.hasAttribute('aria-invalid')).toBe(false);
  fireEvent.click(within(rooms).getByRole('button', { name: '3' }));
  fireEvent.submit(characteristicsForm);
  expect(screen.getByRole('alert').textContent).toContain(
    'Укажите значение больше нуля в поле «Общая площадь, м²».',
  );
  fireEvent.change(areaInput, {
    target: { value: '46' },
  });
  expect(screen.queryByLabelText('Адрес')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Сохранить изменения' }));
  await screen.findByText('Характеристики сохранены.');
  expect(submit.disabled).toBe(false);
  expect(screen.getByText('Адрес объекта: Москва, улица 1')).toBeTruthy();
  expect(
    screen.getByText('Адрес сохранённого объявления изменить нельзя.'),
  ).toBeTruthy();
  expect(api).toHaveBeenCalledWith('v1/properties/property', 'PATCH', {
    version: 2,
    attributes: { area: 46, rooms: 3, floor: 2, floors: 5 },
  });
  const savedRooms = screen.getByRole('group', {
    name: 'Быстрый выбор количества комнат',
  });
  fireEvent.click(within(savedRooms).getByRole('button', { name: '4' }));
  expect(submit.disabled).toBe(true);
  const refresh = screen.getByRole<HTMLButtonElement>('button', {
    name: 'Обновить состояние',
  });
  const listingButton = screen.getByRole<HTMLButtonElement>('button', {
    name: listing.title,
  });
  expect(refresh.disabled).toBe(true);
  expect(listingButton.disabled).toBe(true);
  const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
  try {
    fireEvent.click(screen.getByRole('button', { name: 'Выйти' }));
    expect(confirm).toHaveBeenCalledWith(
      'В объявлении есть несохранённые правки. Выйти без сохранения?',
    );
  } finally {
    confirm.mockRestore();
  }
  expect(
    window.dispatchEvent(new Event('beforeunload', { cancelable: true })),
  ).toBe(false);
  fireEvent.click(
    screen.getByRole('button', { name: 'Отменить правки характеристик' }),
  );
  expect(submit.disabled).toBe(false);
  expect(refresh.disabled).toBe(false);
  expect(listingButton.disabled).toBe(false);
  expect(
    window.dispatchEvent(new Event('beforeunload', { cancelable: true })),
  ).toBe(true);
});

test('published offer links to the actual public route', async () => {
  setup('published');
  render(<OwnerListings />);
  fireEvent.click(await screen.findByRole('button', { name: listing.title }));
  const menu = await openPublicationActions();
  expect(
    menu
      .getByRole('link', { name: 'Открыть опубликованное объявление' })
      .getAttribute('href'),
  ).toBe(`/listings/${listing.id}`);
  fireEvent.click(menu.getByRole('button', { name: 'Обновить состояние' }));
  await screen.findByText('Состояние обновлено.');
});
test('unsaved offer changes cannot be overwritten by media refresh or navigation', async () => {
  setup();
  render(<OwnerListings />);
  fireEvent.click(await screen.findByRole('button', { name: listing.title }));
  fireEvent.change(await screen.findByLabelText('Цена, ₽'), {
    target: { value: '9990000' },
  });
  expect(
    (
      screen.getByRole('button', {
        name: 'Обновить состояние',
      }) as HTMLButtonElement
    ).disabled,
  ).toBe(true);
  expect(
    (screen.getByLabelText('Добавить фотографию') as HTMLInputElement).disabled,
  ).toBe(false);
  expect(
    (screen.getByRole('button', { name: listing.title }) as HTMLButtonElement)
      .disabled,
  ).toBe(true);
  fireEvent.click(
    screen.getByRole('button', { name: 'Отменить несохранённые изменения' }),
  );
  expect((screen.getByLabelText('Цена, ₽') as HTMLInputElement).value).toBe(
    '9 000 000',
  );
});
test.each([
  { status: 'processing', label: 'Вернуть в черновик', lostResponse: false },
  { status: 'moderation', label: 'Отозвать с модерации', lostResponse: false },
  { status: 'moderation', label: 'Отозвать с модерации', lostResponse: true },
])(
  'a $status listing returns to editing, lost response: $lostResponse',
  async ({ status, label, lostResponse }) => {
    setup(status);
    if (lostResponse) {
      const respond = vi.mocked(api).getMockImplementation()!;
      let withdrawn = false;
      vi.mocked(api).mockImplementation(async (path, method, ...args) => {
        if (path.endsWith('/transitions')) {
          withdrawn = true;
          throw new Error('Connection lost');
        }
        if (withdrawn && path === `v1/listings/${listing.id}`)
          return { ...listing, status: 'draft', version: 4 };
        return respond(path, method, ...args);
      });
    }
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true);
    try {
      render(<OwnerListings />);
      fireEvent.click(
        await screen.findByRole('button', { name: listing.title }),
      );
      fireEvent.click(await screen.findByRole('button', { name: label }));
      if (lostResponse) {
        await screen.findByText('Connection lost');
        fireEvent.click(screen.getByRole('button', { name: label }));
        await screen.findByText('Объявление уже в черновиках.');
      } else {
        await screen.findByText('Объявление возвращено в черновик.');
      }
      expect(api).toHaveBeenCalledWith(
        `v1/listings/${listing.id}/transitions`,
        'POST',
        { version: 3, status: 'draft' },
        expect.objectContaining({ idempotencyKey: expect.any(String) }),
      );
      expect(screen.getByLabelText('Описание')).toBeTruthy();
      expect(
        vi
          .mocked(api)
          .mock.calls.filter(([path]) => path.endsWith('/transitions')),
      ).toHaveLength(1);
      expect(confirm).toHaveBeenCalledTimes(status === 'moderation' ? 1 : 0);
    } finally {
      confirm.mockRestore();
    }
  },
);

test.each(['photos', 'description', 'price', 'characteristics'])(
  'submission rechecks updated %s before advancing the draft',
  async (changed) => {
    setup();
    const respond = vi.mocked(api).getMockImplementation()!;
    let mediaReads = 0;
    let listingReads = 0;
    let propertyReads = 0;
    vi.mocked(api).mockImplementation(async (path, ...args) => {
      if (changed === 'characteristics') {
        if (path === `v1/listings/${listing.id}`)
          return { ...listing, property_id: 'property' };
        if (path === 'v1/properties/property')
          return {
            id: 'property',
            version: ++propertyReads,
            category_code: 'apartment',
            attributes: propertyReads === 1 ? { area: 45 } : {},
          };
        if (path === 'v1/categories/apartment/attributes')
          return [
            {
              code: 'area',
              name: 'Общая площадь',
              kind: 'number',
              required: true,
              options: [],
            },
          ];
      }
      const result = await respond(path, ...args);
      if (
        changed === 'photos' &&
        path.startsWith('v1/media/listing/') &&
        ++mediaReads > 1 &&
        Array.isArray(result)
      )
        return result.slice(0, 2);
      if (
        (changed === 'description' || changed === 'price') &&
        path === `v1/listings/${listing.id}` &&
        ++listingReads > 1
      )
        return changed === 'description'
          ? { ...listing, description: 'Кратко', version: 4 }
          : { ...listing, price: null, version: 4 };
      return result;
    });
    render(<OwnerListings />);
    fireEvent.click(await screen.findByRole('button', { name: listing.title }));
    if (changed === 'characteristics')
      await screen.findByLabelText('Общая площадь *');
    const submit = await screen.findByRole<HTMLButtonElement>('button', {
      name: 'Перейти к предпросмотру',
    });
    expect(submit.disabled).toBe(false);
    fireEvent.click(submit);
    expect((await screen.findByRole('alert')).textContent).toContain(
      changed === 'photos'
        ? 'Список фотографий изменился.'
        : changed === 'description'
          ? 'Описание изменилось.'
          : changed === 'price'
            ? 'Укажите цену больше нуля.'
            : 'Проверьте обязательные характеристики объекта',
    );
    expect(submit.disabled).toBe(true);
    if (changed === 'photos') expect(screen.getByText('2 из 21')).toBeTruthy();
    if (changed === 'description')
      expect(screen.getByLabelText<HTMLTextAreaElement>('Описание').value).toBe(
        'Кратко',
      );
    if (changed === 'characteristics')
      expect(screen.getByLabelText('Общая площадь *')).toHaveProperty(
        'value',
        '',
      );
    if (changed === 'price')
      expect(screen.getByLabelText<HTMLInputElement>('Цена, ₽').value).toBe('');
    expect(
      vi.mocked(api).mock.calls.some(([path]) => path.endsWith('/transitions')),
    ).toBe(false);
  },
);

test('saving from preview returns to the list and keeps the draft private without a transition', async () => {
  setup();
  render(<OwnerListings />);
  fireEvent.click(await screen.findByRole('button', { name: listing.title }));
  fireEvent.click(
    await screen.findByRole('button', { name: 'Перейти к предпросмотру' }),
  );
  fireEvent.click(
    await screen.findByRole('button', { name: 'Сохранить в черновики' }),
  );
  await screen.findByText(/Черновик сохранён. Продолжить заполнение/);
  expect(
    screen.queryByRole('heading', { name: 'Предпросмотр объявления' }),
  ).toBeNull();
  expect(document.activeElement).toBe(
    screen.getByRole('heading', { name: 'Черновики' }),
  );
  expect(
    vi.mocked(api).mock.calls.some(([url]) => url.endsWith('/transitions')),
  ).toBe(false);
  fireEvent.click(screen.getByRole('button', { name: listing.title }));
  expect(await screen.findByRole('textbox', { name: 'Описание' })).toBeTruthy();
});

test('one save persists incomplete edits without publishing a draft with no photos', async () => {
  setup('draft', false, 0);
  render(<OwnerListings />);
  fireEvent.click(await screen.findByRole('button', { name: listing.title }));
  const description = await screen.findByRole('textbox', { name: 'Описание' });
  fireEvent.change(description, { target: { value: 'Начало' } });
  expect(
    screen.queryByRole('button', { name: 'Сохранить и выйти' }),
  ).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Сохранить изменения' }));
  await screen.findByText('Изменения сохранены.');
  expect(screen.getByText('Фото 0/21')).toBeTruthy();
  expect(api).toHaveBeenCalledWith(
    'v1/listings/' + listing.id,
    'PATCH',
    expect.objectContaining({ description: 'Начало' }),
  );
  expect(
    vi.mocked(api).mock.calls.some(([url]) => url.endsWith('/transitions')),
  ).toBe(false);
});

test('a full apartment photo gallery keeps Next below the last image and exit, closing tools keeps photos intact', async () => {
  setup('draft', false, 21);
  const fallback = vi.mocked(api).getMockImplementation()!;
  vi.mocked(api).mockImplementation(async (path, ...args) => {
    if (path === `v1/listings/${listing.id}`)
      return { ...listing, property_id: 'property-1', price: null };
    if (path === 'v1/properties/property-1')
      return {
        id: 'property-1',
        version: 1,
        category_code: 'apartment',
        attributes: { area: 40 },
      };
    if (path === 'v1/categories/apartment/attributes') return [];
    if (path.startsWith('v1/media/listing/'))
      return Array.from({ length: 21 }, (_, index) => ({
        id: 'photo-' + index,
        kind: 'photo',
        state: 'ready',
        variants: { thumb: true, small: true, large: true },
      }));
    return fallback(path, ...args);
  });
  const stageKey = 'raui:listing-stage:' + listing.id;
  sessionStorage.removeItem(stageKey);
  try {
    render(<OwnerListings creationOnly initialListingId={listing.id} />);
    await screen.findByRole('heading', { name: 'Фото и видео' });
    const next = screen.getByRole('button', { name: 'Далее к описанию' });
    const tools = screen.getByRole('button', {
      name: 'Редактировать — Фотография 21',
    });
    expect(
      tools.compareDocumentPosition(next) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(
      screen
        .getByRole('button', { name: 'Сохранить и выйти' })
        .compareDocumentPosition(next) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(
      screen.getByText(/Поворот и удаление доступны под фото/),
    ).toBeTruthy();
    expect(screen.getByText(/Достигнут лимит.*сначала удалите/)).toBeTruthy();
    fireEvent.click(tools);
    fireEvent.click(
      screen.getByRole('button', { name: 'Скрыть действия — Фотография 21' }),
    );
    expect(
      vi.mocked(api).mock.calls.some(([, method]) => method === 'DELETE'),
    ).toBe(false);
    fireEvent.click(next);
    await screen.findByRole('textbox', { name: 'Описание' });
  } finally {
    sessionStorage.removeItem(stageKey);
  }
});

test('one price bar validates a sale and saves a valid change once before preview', async () => {
  setup();
  const fallback = vi.mocked(api).getMockImplementation()!;
  const pathToDraft = `v1/listings/${listing.id}`;
  let savedPrice: string | null = null;
  vi.mocked(api).mockImplementation(async (path, method, body, options) => {
    if (path === pathToDraft) {
      if (method === 'PATCH')
        savedPrice = String((body as { price: number }).price);
      return {
        ...listing,
        property_id: 'property-1',
        price: savedPrice,
        terms: { saleType: 'direct' },
      };
    }
    if (path === 'v1/properties/property-1')
      return {
        id: 'property-1',
        version: 1,
        category_code: 'apartment',
        attributes: { area: 40 },
      };
    if (path === 'v1/categories/apartment/attributes') return [];
    return fallback(path, method, body, options);
  });
  const stageKey = 'raui:listing-stage:' + listing.id;
  sessionStorage.setItem(stageKey, 'price');
  try {
    render(<OwnerListings creationOnly initialListingId={listing.id} />);
    const price = await screen.findByRole('textbox', { name: 'Цена, ₽' });
    const preview = screen.getByRole<HTMLButtonElement>('button', {
      name: 'Предпросмотр',
    });
    expect(
      screen.queryByRole('button', { name: 'Посмотреть черновик' }),
    ).toBeNull();
    const save = screen.getByRole<HTMLButtonElement>('button', {
      name: 'Сохранить',
    });
    expect(preview.parentElement).toBe(save.parentElement);
    expect(save.parentElement?.hasAttribute('data-price-actions')).toBe(true);
    expect(save.disabled).toBe(true);
    expect(
      screen.getByRole('button', { name: 'Назад к описанию' }).parentElement,
    ).not.toBe(preview.parentElement);
    expect(
      screen.queryByRole('button', {
        name: /Сохранить изменения|Сохранить и выйти|Перейти к предпросмотру/,
      }),
    ).toBeNull();
    expect(price.hasAttribute('aria-invalid')).toBe(false);
    expect(preview.disabled).toBe(false);
    fireEvent.click(preview);
    expect(document.activeElement).toBe(price);
    expect(price.getAttribute('aria-invalid')).toBe('true');
    fireEvent.change(price, { target: { value: '0' } });
    fireEvent.click(preview);
    expect(document.activeElement).toBe(price);
    expect(price.getAttribute('aria-invalid')).toBe('true');
    expect(savedPrice).toBeNull();
    fireEvent.change(price, { target: { value: '12800000' } });
    expect(price).toHaveProperty('value', '12 800 000');
    expect(price.hasAttribute('aria-invalid')).toBe(false);
    expect(savedPrice).toBeNull();
    expect(save.disabled).toBe(false);
    fireEvent.click(preview);
    await screen.findByRole('heading', { name: 'Предпросмотр объявления' });
    expect(savedPrice).toBe('12800000');
    expect(
      vi
        .mocked(api)
        .mock.calls.filter(
          ([url, method]) => url === pathToDraft && method === 'PATCH',
        ),
    ).toHaveLength(1);
  } finally {
    sessionStorage.removeItem(stageKey);
  }
});

function setupPricedApartmentRental(deal = 'long_rent', fixed = false) {
  setup();
  const fallback = vi.mocked(api).getMockImplementation()!;
  let rental = {
    ...listing,
    deal_type: deal,
    property_id: 'property-1',
    price: '92000.00' as string | null,
    terms: {
      deposit: 46000,
      ...(fixed && {
        commissionMode: 'fixed',
        commissionFixed: 35000,
        commissionPayer: 'owner',
      }),
      ...(deal === 'short_rent' && { minimumNights: 2, guestCapacity: 3 }),
    },
  };
  vi.mocked(api).mockImplementation(async (path, method, body, options) => {
    if (path === `v1/listings/${listing.id}`) {
      if (method === 'PATCH')
        rental = {
          ...rental,
          ...(body as Partial<typeof rental>),
          version: rental.version + 1,
        };
      return rental;
    }
    if (path === 'v1/properties/property-1')
      return {
        id: 'property-1',
        version: 1,
        category_code: 'apartment',
        attributes: { area: 48 },
      };
    if (path === 'v1/categories/apartment/attributes') return [];
    return fallback(path, method, body, options);
  });
}

test('contacts in the rental preview focus the contact section inside the price step', async () => {
  setupPricedApartmentRental();
  const stageKey = 'raui:listing-stage:' + listing.id;
  sessionStorage.setItem(stageKey, 'price');
  try {
    render(<OwnerListings creationOnly initialListingId={listing.id} />);
    fireEvent.click(
      await screen.findByRole('button', { name: 'Включены в стоимость' }),
    );
    fireEvent.click(screen.getByRole('button', { name: 'Предпросмотр' }));
    await screen.findByRole('heading', { name: 'Предпросмотр объявления' });
    const sections = within(
      screen.getByRole('navigation', { name: 'Разделы объявления' }),
    );
    fireEvent.click(sections.getByRole('button', { name: 'Разделы' }));
    fireEvent.click(sections.getByRole('button', { name: /^Контакты/ }));
    expect(document.activeElement).toBe(
      screen.getByRole('group', { name: 'Контакты' }),
    );
    expect(sessionStorage.getItem(stageKey)).toBe('price');
  } finally {
    sessionStorage.removeItem(stageKey);
  }
});

test.each([
  { wizard: true, title: '' },
  { wizard: true, title: 'Два окна в тихий двор' },
  { wizard: false, title: '' },
  { wizard: false, title: 'Два окна в тихий двор' },
])(
  'generating the description keeps the manual title "$title" (wizard: $wizard)',
  async ({ wizard, title }) => {
    setupPricedApartmentRental();
    const fallback = vi.mocked(api).getMockImplementation()!;
    vi.mocked(api).mockImplementation(async (path, method, body, options) => {
      if (path === 'v1/listings/content-check') return { blocked: false };
      if (path === 'v1/properties/property-1')
        return {
          id: 'property-1',
          version: 1,
          category_code: 'apartment',
          address: { formatted: 'Москва, Тестовая улица, 4' },
          attributes: {
            area: 48,
            rooms: 2,
            floor: 4,
            floors: 12,
          },
        };
      return fallback(path, method, body, options);
    });
    if (wizard) {
      sessionStorage.setItem('raui:listing-stage:' + listing.id, 'photos');
      render(<OwnerListings creationOnly initialListingId={listing.id} />);
      await screen.findByRole('heading', { name: 'Фото и видео' });
      fireEvent.click(screen.getByRole('button', { name: 'Далее к описанию' }));
    } else {
      render(<OwnerListings />);
      fireEvent.click(
        await screen.findByRole('button', { name: listing.title }),
      );
    }
    const field = await screen.findByRole<HTMLInputElement>('textbox', {
      name: 'Название',
    });
    fireEvent.change(field, { target: { value: title } });
    const description = screen.getByRole<HTMLTextAreaElement>('textbox', {
      name: 'Описание',
    });
    const generate = async () => {
      fireEvent.click(
        screen.getByRole('button', { name: 'Сгенерировать описание' }),
      );
      const undo = await screen.findByRole('button', {
        name: 'Отменить генерацию',
      });
      expect(field.value).toBe(title);
      expect(description.value).toMatch(/^Сдаётся /);
      expect(description.value).not.toMatch(/кухн/iu);
      return undo;
    };
    fireEvent.click(await generate());
    expect(field.value).toBe(title);
    expect(description.value).toBe(listing.description);
    await generate();
    const text = description.value;
    fireEvent.click(
      screen.getByRole('button', {
        name: wizard ? 'К цене и условиям' : 'Сохранить изменения',
      }),
    );
    if (wizard) {
      await screen.findByRole('heading', { name: 'Цена и условия', level: 1 });
    } else {
      await screen.findByText('Изменения сохранены.');
      expect(field.value).toBe(title);
    }
    expect(api).toHaveBeenCalledWith(
      `v1/listings/${listing.id}`,
      'PATCH',
      expect.objectContaining({ title, description: text }),
    );
    expect(
      vi.mocked(api).mock.calls.some(([url]) => url.endsWith('/transitions')),
    ).toBe(false);
  },
);

test('the price step reveals the deposit with its presets and prioritizes the input on short screens', async () => {
  setupPricedApartmentRental();
  sessionStorage.setItem('raui:listing-stage:' + listing.id, 'price');
  render(<OwnerListings creationOnly initialListingId={listing.id} />);
  const field = await screen.findByLabelText('Залог, ₽');
  const section = field.closest<HTMLElement>('[data-listing-section="price"]')!;
  const sectionRect = vi
    .spyOn(section, 'getBoundingClientRect')
    .mockReturnValue(new DOMRect(0, 360, 300, 1100));
  const viewport = { offsetTop: 0, height: 540 };
  vi.stubGlobal('visualViewport', viewport);
  const fieldRect = vi
    .spyOn(field, 'getBoundingClientRect')
    .mockReturnValue(new DOMRect(0, 440, 270, 48));
  const presetsRect = vi
    .spyOn(
      screen.getByRole('group', { name: 'Размер залога' }),
      'getBoundingClientRect',
    )
    .mockReturnValue(new DOMRect(0, 498, 270, 96));
  const scroll = vi
    .spyOn(window, 'scrollBy')
    .mockImplementation(() => undefined);
  try {
    // WebKit can focus the enclosing section before a chip receives click.
    fireEvent.focus(section);
    expect(scroll).not.toHaveBeenCalled();
    fireEvent.focus(field);
    expect(scroll).toHaveBeenCalledWith({ top: 66, behavior: 'instant' });
    fieldRect.mockReturnValue(new DOMRect(0, 374, 270, 48));
    presetsRect.mockReturnValue(new DOMRect(0, 432, 270, 96));
    fireEvent.focus(field);
    expect(scroll).toHaveBeenCalledTimes(1);
    viewport.height = 140;
    fieldRect.mockReturnValue(new DOMRect(0, 110, 270, 48));
    presetsRect.mockReturnValue(new DOMRect(0, 168, 270, 96));
    fireEvent.focus(field);
    expect(scroll).toHaveBeenLastCalledWith({ top: 30, behavior: 'instant' });
  } finally {
    vi.unstubAllGlobals();
    sectionRect.mockRestore();
    fieldRect.mockRestore();
    presetsRect.mockRestore();
    scroll.mockRestore();
  }
});

test.each([
  [1, 1],
  [365, 9999],
] as const)(
  'a nightly apartment reopens saved limits of %s nights and %s guests',
  async (minimumNights, guestCapacity) => {
    setupPricedApartmentRental('short_rent');
    const open = () => {
      sessionStorage.setItem('raui:listing-stage:' + listing.id, 'price');
      return render(
        <OwnerListings creationOnly initialListingId={listing.id} />,
      );
    };
    const first = open();
    const fields = [
      ['Минимум ночей', '2', '366', minimumNights],
      ['Максимум гостей', '3', '10000', guestCapacity],
    ] as const;
    for (const [label, current, overflow, value] of fields) {
      const input = await screen.findByRole<HTMLInputElement>('textbox', {
        name: label,
      });
      expect(input.value).toBe(current);
      for (const invalid of ['0', '1.5', overflow]) {
        fireEvent.change(input, { target: { value: invalid } });
        expect(input.value).toBe(current);
        expect(input.getAttribute('aria-invalid')).toBe('true');
      }
      fireEvent.change(input, { target: { value: String(value) } });
      expect(input.value).toBe(String(value));
      expect(input.hasAttribute('aria-invalid')).toBe(false);
    }
    fireEvent.click(screen.getByRole('button', { name: 'Сохранить' }));
    await screen.findByText('Изменения сохранены.');
    const path = 'v1/listings/' + listing.id;
    const writes = vi
      .mocked(api)
      .mock.calls.filter(([url, method]) => url === path && method === 'PATCH');
    expect(writes).toHaveLength(1);
    expect(writes[0]![2]).toMatchObject({
      version: listing.version,
      terms: { deposit: 46000, minimumNights, guestCapacity },
    });

    first.unmount();
    localStorage.clear();
    vi.mocked(api).mockClear();
    open();
    for (const [label, , , value] of fields)
      expect(
        await screen.findByRole('textbox', { name: label }),
      ).toHaveProperty('value', String(value));
    expect(api).toHaveBeenCalledWith(path);
    expect(screen.getByLabelText('Залог, ₽')).toHaveProperty('value', '46 000');
    expect(
      vi.mocked(api).mock.calls.some(([, method]) => method === 'PATCH'),
    ).toBe(false);
  },
);

test('the price step saves daily check-in and check-out times with the other rental terms', async () => {
  setupPricedApartmentRental('short_rent');
  sessionStorage.setItem('raui:listing-stage:' + listing.id, 'price');
  render(<OwnerListings creationOnly initialListingId={listing.id} />);
  fireEvent.change(
    await screen.findByRole('combobox', { name: 'Время заезда' }),
    {
      target: { value: '14:30' },
    },
  );
  fireEvent.change(screen.getByRole('combobox', { name: 'Время выезда' }), {
    target: { value: '11:00' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Сохранить' }));
  await screen.findByText('Изменения сохранены.');
  expect(api).toHaveBeenCalledWith(
    `v1/listings/${listing.id}`,
    'PATCH',
    expect.objectContaining({
      terms: {
        deposit: 46000,
        minimumNights: 2,
        guestCapacity: 3,
        checkInTime: '14:30',
        checkOutTime: '11:00',
      },
    }),
  );
  expect(screen.getByLabelText('Время заезда')).toHaveProperty(
    'value',
    '14:30',
  );
  expect(screen.getByLabelText('Время выезда')).toHaveProperty(
    'value',
    '11:00',
  );
});

test.each([
  [true, 'Сохранить'],
  [true, 'Назад к описанию'],
  [false, 'Сохранить изменения'],
] as const)(
  'clearing a saved apartment rent persists across reopening (creation: %s, %s)',
  async (creationOnly, action) => {
    setupPricedApartmentRental();
    const stageKey = 'raui:listing-stage:' + listing.id;
    const open = () =>
      render(
        <OwnerListings
          creationOnly={creationOnly}
          initialListingId={listing.id}
        />,
      );
    const rent = () =>
      screen.findByRole<HTMLInputElement>('textbox', {
        name: 'Цена, ₽ в месяц',
      });
    sessionStorage.setItem(stageKey, 'price');
    try {
      const first = open();
      const input = await rent();
      expect(input.value).toBe('92 000');
      fireEvent.change(input, { target: { value: '' } });
      const button = screen.getByRole<HTMLButtonElement>('button', {
        name: action,
      });
      if (creationOnly) {
        const save = screen.getByRole<HTMLButtonElement>('button', {
          name: 'Сохранить',
        });
        const preview = screen.getByRole('button', { name: 'Предпросмотр' });
        const back = screen.getByRole('button', { name: 'Назад к описанию' });
        expect(save.value).toBe('save-step');
        expect(save.closest('[data-price-actions]')).toBeTruthy();
        expect(preview.closest('[data-price-actions]')).toBe(
          save.closest('[data-price-actions]'),
        );
        expect(back.closest('[data-price-actions]')).toBeNull();
        expect(back.getAttribute('value')).toBe('back-to-description');
        expect(
          screen.queryByRole('button', { name: 'Сохранить и выйти' }),
        ).toBeNull();
      }
      expect(button.formNoValidate || button.form?.noValidate).toBe(true);
      fireEvent(
        button.form!,
        new SubmitEvent('submit', {
          bubbles: true,
          cancelable: true,
          submitter: button,
        }),
      );
      if (action === 'Назад к описанию')
        await screen.findByRole('textbox', { name: 'Описание' });
      else {
        await screen.findByText('Изменения сохранены.');
        expect(await rent()).toBe(input);
      }
      expect(api).toHaveBeenCalledWith(
        `v1/listings/${listing.id}`,
        'PATCH',
        expect.objectContaining({ version: 3, price: null }),
      );
      first.unmount();
      localStorage.clear();
      sessionStorage.setItem(stageKey, 'price');
      open();
      const restored = await rent();
      expect(restored.value).toBe('');
      expect(screen.getByLabelText('Залог, ₽')).toHaveProperty(
        'value',
        '46 000',
      );
      const preview = screen.getByRole('button', {
        name: creationOnly ? 'Предпросмотр' : 'Перейти к предпросмотру',
      });
      expect(preview).toHaveProperty('disabled', !creationOnly);
      if (creationOnly) {
        fireEvent.click(preview);
        expect(document.activeElement).toBe(restored);
        expect(restored.getAttribute('aria-invalid')).toBe('true');
      }
    } finally {
      sessionStorage.removeItem(stageKey);
    }
  },
);

test.each([
  ['Платит арендатор', 'Комиссия, %', 'commission', 'percent', 'tenant', '50'],
  [
    'Платит собственник',
    'Комиссия, ₽',
    'commissionFixed',
    'fixed',
    'owner',
    '15000',
  ],
] as const)(
  'a draft can save %s without an amount but points to the incomplete commission before preview',
  async (mode, label, name, value, payer, amount) => {
    setupPricedApartmentRental('long_rent', value === 'fixed');
    const stageKey = 'raui:listing-stage:' + listing.id;
    sessionStorage.setItem(stageKey, 'price');
    try {
      render(<OwnerListings creationOnly initialListingId={listing.id} />);
      const commissionCard = (
        await screen.findByText('Комиссия', { selector: 'summary span' })
      ).closest('details')!;
      expect(commissionCard.open).toBe(false);
      fireEvent.click(commissionCard.querySelector('summary')!);
      const payerControl = within(commissionCard).getByRole('button', {
        name: mode,
      });
      expect(payerControl.getAttribute('aria-pressed')).toBe(
        String(payer === 'owner'),
      );
      if (payer === 'tenant')
        expect(
          within(commissionCard).queryByRole('button', {
            name: 'Платит собственник',
          }),
        ).toBeNull();
      fireEvent.click(payerControl);
      const field = screen.getByRole('textbox', { name: label });
      if (value === 'fixed') {
        expect(field).toHaveProperty('value', '35 000');
        fireEvent.change(field, { target: { value: '' } });
      }
      fireEvent.click(
        screen.getByRole('button', { name: 'Включены в стоимость' }),
      );
      fireEvent.click(screen.getByRole('button', { name: 'Сохранить' }));
      await screen.findByText('Изменения сохранены.');
      expect(api).toHaveBeenCalledWith(
        `v1/listings/${listing.id}`,
        'PATCH',
        expect.objectContaining({
          terms: {
            deposit: 46000,
            commissionMode: value,
            commissionPayer: payer,
            utilitiesIncluded: true,
          },
        }),
      );
      expect(
        screen.queryByRole('button', { name: /Цена и условия.*комиссии/ }),
      ).toBeNull();
      const preview = screen.getByRole('button', {
        name: 'Предпросмотр',
      });
      if (commissionCard.open)
        fireEvent.click(commissionCard.querySelector('summary')!);
      expect(commissionCard.open).toBe(false);
      fireEvent.click(preview);
      expect(field.getAttribute('name')).toBe(name);
      expect(field.closest('details')?.open).toBe(true);
      expect(document.activeElement).toBe(field);
      expect(field.getAttribute('aria-invalid')).toBe('true');
      expect(
        screen.queryByRole('heading', { name: 'Предпросмотр объявления' }),
      ).toBeNull();
      fireEvent.change(field, { target: { value: amount } });
      fireEvent.click(preview);
      await screen.findByRole('heading', { name: 'Предпросмотр объявления' });
      expect(api).toHaveBeenCalledWith(
        `v1/listings/${listing.id}`,
        'PATCH',
        expect.objectContaining({
          version: 4,
          terms: {
            deposit: 46000,
            commissionMode: value,
            commissionPayer: payer,
            utilitiesIncluded: true,
            [name]: Number(amount),
          },
        }),
      );
    } finally {
      sessionStorage.removeItem(stageKey);
    }
  },
);

test('an apartment rental draft opens photos and preserves partial rental terms on the same listing', async () => {
  setup('draft', false, 0);
  const fallback = vi.mocked(api).getMockImplementation()!;
  let rental = {
    ...listing,
    deal_type: 'long_rent',
    property_id: 'property-1',
    title: '',
    description: '',
    price: null as string | null,
  };
  vi.mocked(api).mockImplementation(async (path, method, body, options) => {
    if (path === `v1/listings/${listing.id}`) {
      if (method === 'PATCH')
        rental = {
          ...rental,
          ...(body as Partial<typeof rental>),
          version: rental.version + 1,
        };
      return rental;
    }
    if (path === 'v1/properties/property-1')
      return {
        id: 'property-1',
        version: 1,
        category_code: 'apartment',
        attributes: { area: 40 },
      };
    if (path === 'v1/categories/apartment/attributes') return [];
    return fallback(path, method, body, options);
  });
  const firstView = render(
    <OwnerListings creationOnly initialListingId={listing.id} />,
  );

  await screen.findByRole('heading', { name: 'Фото и видео' });
  expect(screen.queryByRole('textbox', { name: 'Описание' })).toBeNull();
  expect(screen.queryByRole('textbox', { name: 'Цена, ₽ в месяц' })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Далее к описанию' }));
  fireEvent.change(await screen.findByRole('textbox', { name: 'Название' }), {
    target: { value: 'Квартира рядом с парком' },
  });
  const invalidDescription = screen.getByRole('textbox', { name: 'Описание' });
  fireEvent.change(invalidDescription, {
    target: {
      value: 'Квартира рядом с парком, подробности на https://example.com',
    },
  });
  expect(invalidDescription.getAttribute('aria-invalid')).toBe('true');
  expect(
    within(invalidDescription.closest('form')!).getByRole('alert').textContent,
  ).toBe('Уберите ссылки на другие сайты.');
  for (const name of ['Назад к фото', 'К цене и условиям', 'Сохранить и выйти'])
    expect(
      screen.getByRole<HTMLButtonElement>('button', { name }).disabled,
    ).toBe(true);
  fireEvent.submit(invalidDescription.closest('form')!);
  expect(api).not.toHaveBeenCalledWith(
    `v1/listings/${listing.id}`,
    'PATCH',
    expect.anything(),
  );
  fireEvent.change(screen.getByRole('textbox', { name: 'Описание' }), {
    target: { value: 'Квартира в тихом районе рядом с парком.' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'К цене и условиям' }));
  await screen.findByRole('textbox', { name: 'Цена, ₽ в месяц' });
  expect(api).toHaveBeenCalledWith(`v1/listings/${listing.id}`, 'PATCH', {
    version: 3,
    title: 'Квартира рядом с парком',
    description: 'Квартира в тихом районе рядом с парком.',
  });
  expect(screen.queryByRole('textbox', { name: 'Описание' })).toBeNull();
  const price = screen.getByRole<HTMLInputElement>('textbox', {
    name: 'Цена, ₽ в месяц',
  });
  expect(price.getAttribute('aria-invalid')).toBeNull();
  fireEvent.blur(price);
  expect(price.getAttribute('aria-invalid')).toBe('true');
  const depositField = () =>
    screen.getByRole<HTMLInputElement>('textbox', { name: 'Залог, ₽' });
  function submitWithoutFullValidation(name: string) {
    const button = screen.getByRole<HTMLButtonElement>('button', { name });
    expect(button.value).toBe(
      name === 'Сохранить' ? 'save-step' : 'back-to-description',
    );
    expect(button.formNoValidate).toBe(true);
    // jsdom does not honor a submit button's formNoValidate in requestSubmit.
    fireEvent(
      button.form!,
      new SubmitEvent('submit', {
        bubbles: true,
        cancelable: true,
        submitter: button,
      }),
    );
  }
  fireEvent.change(depositField(), { target: { value: '20000' } });
  fireEvent.change(price, { target: { value: '0' } });
  submitWithoutFullValidation('Сохранить');
  expect(
    vi
      .mocked(api)
      .mock.calls.filter(
        ([path, method]) =>
          path === `v1/listings/${listing.id}` && method === 'PATCH',
      ),
  ).toHaveLength(1);

  fireEvent.change(price, { target: { value: '' } });
  submitWithoutFullValidation('Сохранить');
  await screen.findByText('Изменения сохранены.');
  expect(screen.getByRole('textbox', { name: 'Цена, ₽ в месяц' })).toBe(price);
  expect(screen.getByRole('button', { name: 'Сохранить' })).toHaveProperty(
    'disabled',
    true,
  );
  expect(api).toHaveBeenCalledWith(`v1/listings/${listing.id}`, 'PATCH', {
    version: 4,
    terms: { deposit: 20000 },
  });
  firstView.unmount();

  render(<OwnerListings creationOnly initialListingId={listing.id} />);
  const restoredPrice = await screen.findByRole<HTMLInputElement>('textbox', {
    name: 'Цена, ₽ в месяц',
  });
  expect(restoredPrice.value).toBe('');
  expect(depositField().value).toBe('20 000');
  fireEvent.change(depositField(), { target: { value: '22000' } });
  submitWithoutFullValidation('Назад к описанию');
  expect(
    (
      await screen.findByRole<HTMLTextAreaElement>('textbox', {
        name: 'Описание',
      })
    ).value,
  ).toBe('Квартира в тихом районе рядом с парком.');
  expect(api).toHaveBeenCalledWith(`v1/listings/${listing.id}`, 'PATCH', {
    version: 5,
    terms: { deposit: 22000 },
  });
  expect(
    vi
      .mocked(api)
      .mock.calls.filter(
        ([path, method]) => path === 'v1/listings' && method === 'POST',
      ),
  ).toHaveLength(0);
  sessionStorage.removeItem('raui:listing-stage:' + listing.id);
});

test.each([true, false])(
  'resuming an apartment sale saves terms without a price (creation route: %s)',
  async (creationOnly) => {
    setup('draft', false, 0);
    const fallback = vi.mocked(api).getMockImplementation()!;
    let sale = {
      ...listing,
      deal_type: 'sale',
      property_id: 'property-1',
      price: null as string | null,
      description: 'Квартира с видом на тихий двор.',
      terms: { saleType: 'alternative', negotiable: true },
    };
    vi.mocked(api).mockImplementation(async (path, method, body, options) => {
      if (path === `v1/listings/${listing.id}`) {
        if (method === 'PATCH')
          sale = {
            ...sale,
            ...(body as Partial<typeof sale>),
            version: sale.version + 1,
          };
        return sale;
      }
      if (path === 'v1/properties/property-1')
        return {
          id: 'property-1',
          version: 1,
          category_code: 'secondary',
          attributes: { area: 40, rooms: 2, mortgage: true },
        };
      if (path === 'v1/categories/secondary/attributes') return [];
      return fallback(path, method, body, options);
    });
    sessionStorage.removeItem('raui:listing-stage:' + listing.id);
    const firstView = render(
      <OwnerListings
        creationOnly={creationOnly}
        initialListingId={listing.id}
      />,
    );

    if (creationOnly) {
      await screen.findByRole('heading', { name: 'Фото и видео' });
      expect(screen.queryByRole('textbox', { name: 'Цена, ₽' })).toBeNull();
      fireEvent.click(screen.getByRole('button', { name: 'Далее к описанию' }));
    }
    expect(
      await screen.findByRole('textbox', { name: 'Описание' }),
    ).toHaveProperty('value', sale.description);
    if (creationOnly)
      fireEvent.click(
        screen.getByRole('button', { name: 'К цене и условиям' }),
      );
    const priceRole = 'textbox';
    const price = await screen.findByRole(priceRole, { name: 'Цена, ₽' });
    expect(price).toHaveProperty('value', '');
    const type = screen.getByLabelText('Тип продажи');
    expect(type).toHaveProperty('value', 'alternative');
    fireEvent.change(type, { target: { value: 'direct' } });
    const save = screen.getByRole<HTMLButtonElement>('button', {
      name: creationOnly ? 'Сохранить' : 'Сохранить изменения',
    });
    expect(save.formNoValidate || save.form?.noValidate).toBe(true);
    fireEvent(
      save.form!,
      new SubmitEvent('submit', {
        bubbles: true,
        cancelable: true,
        submitter: save,
      }),
    );
    await screen.findByText('Изменения сохранены.');
    expect(api).toHaveBeenCalledWith(
      `v1/listings/${listing.id}`,
      'PATCH',
      expect.objectContaining({
        terms: { saleType: 'direct', negotiable: true },
      }),
    );
    expect(sale.price).toBeNull();
    firstView.unmount();

    render(
      <OwnerListings
        creationOnly={creationOnly}
        initialListingId={listing.id}
      />,
    );
    expect(await screen.findByLabelText('Тип продажи')).toHaveProperty(
      'value',
      'direct',
    );
    expect(screen.getByRole(priceRole, { name: 'Цена, ₽' })).toHaveProperty(
      'value',
      '',
    );
    sessionStorage.removeItem('raui:listing-stage:' + listing.id);
  },
);

test('opening the same submitted listing in the creation route restores the confirmation', async () => {
  setup('moderation');
  render(<OwnerListings creationOnly initialListingId={listing.id} />);

  const confirmation = await screen.findByRole('heading', {
    name: 'На модерации',
  });
  expect(document.activeElement).toBe(confirmation);
  expect(
    screen.getByRole('link', { name: listing.title }).getAttribute('href'),
  ).toBe('/account/listings?listing=' + listing.id);
  expect(
    screen.getByRole('link', { name: 'Мои объявления' }).getAttribute('href'),
  ).toBe('/account/listings');
  expect(
    vi.mocked(api).mock.calls.some(([url]) => url.endsWith('/transitions')),
  ).toBe(false);
});

test('a policy rejection refreshes the version and only a second submission can block the account', async () => {
  setup();
  const respond = vi.mocked(api).getMockImplementation()!;
  let saved = listing;
  const attempts: string[] = [];
  vi.mocked(api).mockImplementation(async (url, method, body, options) => {
    if (url === `v1/listings/${listing.id}` && !method) return saved;
    if (url.endsWith('/transitions')) {
      const { status, version } = body as { status: string; version: number };
      expect(version).toBe(saved.version);
      saved = { ...saved, status, version: version + 1 };
      if (status === 'moderation') {
        attempts.push(options!.idempotencyKey!);
        saved = { ...saved, status: 'rejected', version: saved.version + 1 };
        throw new ListingContentError(
          'Объявление отклонено.',
          attempts.length === 2,
          saved.version,
        );
      }
      return saved;
    }
    return respond(url, method, body, options);
  });
  render(<OwnerListings creationOnly initialListingId={listing.id} />);
  await advanceToPrice();
  fireEvent.click(await screen.findByRole('button', { name: 'Предпросмотр' }));
  const submit = await screen.findByRole<HTMLButtonElement>('button', {
    name: 'Отправить на модерацию',
  });
  fireEvent.click(submit);
  await screen.findByText('Публикация остановлена');
  expect(attempts).toHaveLength(1);
  expect(screen.queryByText('Аккаунт заблокирован')).toBeNull();
  fireEvent.click(submit);
  await screen.findByText('Аккаунт заблокирован');
  expect(submit.disabled).toBe(true);
  expect(attempts).toHaveLength(2);
  expect(attempts[1]).not.toBe(attempts[0]);
});

test.each(['reconnect', 'leave', 'expire'] as const)(
  'handling the preview after a lost response: %s',
  async (action) => {
    setup();
    const respond = vi.mocked(api).getMockImplementation()!;
    let saved = listing;
    let sessionExpired = false;
    vi.mocked(api).mockImplementation(async (url, method, body, options) => {
      if (url === `v1/listings/${listing.id}` && !method) {
        if (sessionExpired)
          throw new ApiError('Войдите в аккаунт, чтобы продолжить.', 401);
        return saved;
      }
      if (url.endsWith('/transitions')) {
        const target = body as { version: number; status: string };
        expect(target.version).toBe(saved.version);
        saved = { ...saved, status: target.status, version: saved.version + 1 };
        if (target.status === 'moderation')
          throw new TypeError('Connection lost');
        return saved;
      }
      return respond(url, method, body, options);
    });

    render(<OwnerListings creationOnly initialListingId={listing.id} />);
    await advanceToPrice();
    fireEvent.click(
      await screen.findByRole('button', { name: 'Предпросмотр' }),
    );
    fireEvent.click(
      await screen.findByRole('button', { name: 'Отправить на модерацию' }),
    );
    const check = await screen.findByRole('button', {
      name: 'Проверить статус отправки',
    });
    const review = screen.getByRole('group', {
      name: 'Действия предпросмотра',
    });
    const feedback = await within(review).findByRole('alert');
    expect(feedback.textContent).toContain('Не удалось подтвердить отправку.');
    expect(check.getAttribute('aria-describedby')).toBe(feedback.id);
    if (action === 'expire') {
      sessionExpired = true;
      fireEvent.click(check);
      await screen.findByRole('link', { name: 'Войти или зарегистрироваться' });
      expect(screen.getByRole('alert').textContent).toBe(
        'Войдите в аккаунт, чтобы продолжить.',
      );
      expect(
        screen.queryByRole('button', { name: 'Проверить статус отправки' }),
      ).toBeNull();
    } else {
      const back = screen.getByRole<HTMLButtonElement>('button', {
        name: 'Вернуться к редактированию',
      });
      await waitFor(() => expect(back.disabled).toBe(false));
      fireEvent.click(back);
      expect(
        screen.getByRole('button', { name: 'Проверить статус отправки' }),
      ).toBeTruthy();
    }
    if (action === 'leave') {
      fireEvent.click(
        screen.getByRole('button', { name: 'Создать ещё объявление' }),
      );
      expect(
        screen.queryByRole('button', { name: 'Проверить статус отправки' }),
      ).toBeNull();
      const callsBeforeReconnect = vi.mocked(api).mock.calls.length;
      fireEvent(window, new Event('online'));
      expect(vi.mocked(api).mock.calls).toHaveLength(callsBeforeReconnect);
    } else if (action === 'reconnect') {
      fireEvent(window, new Event('online'));
      await screen.findByRole('heading', { name: 'На модерации' });
    }
    expect(
      vi
        .mocked(api)
        .mock.calls.filter(([url]) => url.endsWith('/transitions'))
        .map(([url, , body]) => [url, body]),
    ).toEqual([
      [
        `v1/listings/${listing.id}/transitions`,
        { version: 3, status: 'processing' },
      ],
      [
        `v1/listings/${listing.id}/transitions`,
        { version: 4, status: 'moderation' },
      ],
    ]);
  },
);

test.each([
  [false, null],
  [false, 'processing'],
  [false, 'moderation'],
  [false, 'before moderation'],
  [true, null],
  [true, 'moderation'],
  [true, 'before moderation'],
] as const)(
  'submission advances with fresh versions (creation page: %s, lost response: %s)',
  async (creationOnly, lostResponse) => {
    setup();
    let status = 'draft',
      version = 3;
    let responseLost = false;
    const base = vi.mocked(api).getMockImplementation()!;
    vi.mocked(api).mockImplementation(async (path, method, body, options) => {
      if (path === `v1/listings/${listing.id}`)
        return { ...listing, status, version };
      if (path.endsWith('/transitions')) {
        const input = body as { status: string; version: number };
        expect(input.version).toBe(version);
        if (
          lostResponse === 'before moderation' &&
          input.status === 'moderation' &&
          !responseLost
        ) {
          responseLost = true;
          throw new TypeError('Connection lost');
        }
        status = input.status;
        version++;
        if (status === lostResponse) throw new Error('Connection lost');
        return { ...listing, status, version };
      }
      return base(path, method, body, options);
    });
    render(
      <OwnerListings
        creationOnly={creationOnly}
        initialListingId={creationOnly ? listing.id : ''}
      />,
    );
    if (creationOnly) {
      await advanceToPrice();
    } else {
      fireEvent.click(
        await screen.findByRole('button', { name: listing.title }),
      );
    }
    fireEvent.click(
      await screen.findByRole('button', {
        name: creationOnly ? 'Предпросмотр' : 'Перейти к предпросмотру',
      }),
    );
    const rules = await screen.findByRole('link', {
      name: 'Правила размещения объявлений (в новой вкладке)',
    });
    expect(rules.getAttribute('href')).toBe('/support/placement-rules');
    expect(rules.getAttribute('target')).toBe('_blank');
    if (creationOnly) {
      expect(screen.getByText('Шаг 8 из 8')).toBeTruthy();
      expect(
        screen.queryByRole('heading', { name: 'Цена и условия', level: 1 }),
      ).toBeNull();
    }
    fireEvent.click(
      await screen.findByRole('button', { name: 'Отправить на модерацию' }),
    );
    if (lostResponse) {
      const checkStatus = await screen.findByRole('button', {
        name: 'Проверить статус отправки',
      });
      await waitFor(() =>
        expect((checkStatus as HTMLButtonElement).disabled).toBe(false),
      );
      expect(
        screen.queryByRole('heading', { name: 'На модерации' }),
      ).toBeNull();
      const writesBeforeCheck = vi
        .mocked(api)
        .mock.calls.filter(([url]) => url.endsWith('/transitions')).length;
      expect(
        screen.queryByRole('button', { name: 'Отправить на модерацию' }),
      ).toBeNull();
      if (lostResponse === 'moderation') {
        const statusReadCount = vi
          .mocked(api)
          .mock.calls.filter(
            ([url]) => url === `v1/listings/${listing.id}`,
          ).length;
        fireEvent(window, new Event('online'));
        await screen.findByText(/Объявление отправлено на модерацию/);
        expect(
          vi
            .mocked(api)
            .mock.calls.filter(([url]) => url === `v1/listings/${listing.id}`),
        ).toHaveLength(statusReadCount + 1);
      } else {
        fireEvent.click(checkStatus);
        await screen.findByText(/Отправка ещё не завершена/);
        expect(
          vi
            .mocked(api)
            .mock.calls.filter(([url]) => url.endsWith('/transitions')),
        ).toHaveLength(writesBeforeCheck);
        fireEvent.click(
          screen.getByRole('button', { name: 'Отправить на модерацию' }),
        );
      }
    }
    await screen.findByText(/Объявление отправлено на модерацию/);
    if (creationOnly) {
      const confirmation = screen.getByRole('heading', {
        name: 'На модерации',
      });
      expect(document.activeElement).toBe(confirmation);
      expect(
        screen
          .getByRole('link', { name: 'Мои объявления' })
          .getAttribute('href'),
      ).toBe('/account/listings');
      expect(
        screen.queryByRole('heading', { name: 'Предпросмотр объявления' }),
      ).toBeNull();
    }
    expect(recordStatisticsGoal).toHaveBeenCalledExactlyOnceWith(
      'listing_submitted',
    );
    const requests = vi
      .mocked(api)
      .mock.calls.filter((call) => call[0].endsWith('/transitions'));
    expect(requests.map((call) => call[2])).toEqual([
      { version: 3, status: 'processing' },
      { version: 4, status: 'moderation' },
      ...(lostResponse === 'before moderation'
        ? [{ version: 4, status: 'moderation' }]
        : []),
    ]);
    if (lostResponse === 'before moderation')
      expect(requests[2]?.[3]?.idempotencyKey).toBe(
        requests[1]?.[3]?.idempotencyKey,
      );
    expect(requests[0]?.[3]?.idempotencyKey).not.toBe(
      requests[1]?.[3]?.idempotencyKey,
    );
    expect(
      screen.queryByRole('button', { name: 'Отправить на модерацию' }),
    ).toBeNull();
  },
);
test.each(['listing', 'photos', 'property'])(
  'changed %s after preview requires a second review before submission',
  async (changed) => {
    setup();
    let changedAfterPreview = false;
    const base = vi.mocked(api).getMockImplementation()!;
    vi.mocked(api).mockImplementation(async (path, ...args) => {
      if (path === 'v1/listings/' + listing.id)
        return {
          ...listing,
          property_id: 'p',
          ...(changedAfterPreview && changed === 'listing'
            ? { price: '9100000', version: 4 }
            : {}),
        };
      if (path === 'v1/properties/p')
        return {
          id: 'p',
          version: changedAfterPreview && changed === 'property' ? 2 : 1,
          category_code: 'apartment',
          attributes: {},
        };
      if (path === 'v1/categories/apartment/attributes') return [];
      const result = await base(path, ...args);
      if (
        changedAfterPreview &&
        changed === 'photos' &&
        path.startsWith('v1/media/listing/') &&
        Array.isArray(result)
      )
        return [...result].reverse();
      return result;
    });
    render(<OwnerListings />);
    fireEvent.click(await screen.findByRole('button', { name: listing.title }));
    fireEvent.click(
      await screen.findByRole('button', { name: 'Перейти к предпросмотру' }),
    );
    const submit = await screen.findByRole('button', {
      name: 'Отправить на модерацию',
    });
    changedAfterPreview = true;
    fireEvent.click(submit);
    expect((await screen.findByRole('alert')).textContent).toContain(
      'Объявление изменилось',
    );
    expect(
      screen.queryByRole('button', { name: 'Отправить на модерацию' }),
    ).toBeNull();
    expect(
      screen.getByRole('button', { name: 'Перейти к предпросмотру' }),
    ).toBeTruthy();
    expect(
      vi.mocked(api).mock.calls.some(([path]) => path.endsWith('/transitions')),
    ).toBe(false);
  },
);

test('a replay which returns an archived listing is not sent to moderation', async () => {
  setup();
  const base = vi.mocked(api).getMockImplementation()!;
  vi.mocked(api).mockImplementation(async (path, method, body, options) =>
    path.endsWith('/transitions')
      ? { ...listing, status: 'archived', version: 6 }
      : base(path, method, body, options),
  );
  render(<OwnerListings />);
  fireEvent.click(await screen.findByRole('button', { name: listing.title }));
  fireEvent.click(
    await screen.findByRole('button', { name: 'Перейти к предпросмотру' }),
  );
  fireEvent.click(
    await screen.findByRole('button', { name: 'Отправить на модерацию' }),
  );
  expect((await screen.findByRole('alert')).textContent).toContain(
    'Статус объявления изменился',
  );
  expect(
    vi.mocked(api).mock.calls.filter(([path]) => path.endsWith('/transitions')),
  ).toHaveLength(1);
  expect(
    screen.queryByRole('button', { name: 'Отправить на модерацию' }),
  ).toBeNull();
});

test.each([0, 1, 2, 3, 4, 5, 21, 22])(
  'enforces publication photo limits for %i ready photos',
  async (count) => {
    setup('draft', false, count);
    render(<OwnerListings />);
    fireEvent.click(await screen.findByRole('button', { name: listing.title }));
    const submit = await screen.findByRole<HTMLButtonElement>('button', {
      name: 'Перейти к предпросмотру',
    });
    expect(submit.disabled).toBe(count < 3 || count > 21);
    expect(
      screen.getByLabelText<HTMLInputElement>('Добавить фотографию').disabled,
    ).toBe(count >= 21);
    const floorPlan = screen.getByLabelText<HTMLInputElement>(
      'Добавить планировку',
    );
    expect(floorPlan.disabled).toBe(false);
    if (count === 21) {
      fireEvent.change(floorPlan, {
        target: {
          files: [new File(['plan'], 'plan.png', { type: 'image/png' })],
        },
      });
      await screen.findByText('Планировка передана серверу.');
      expect(api).toHaveBeenCalledWith(
        'v1/media',
        'POST',
        expect.objectContaining({ kind: 'floor_plan', filename: 'plan.png' }),
        expect.any(Object),
      );
    }
  },
);

test('a batch that exceeds the photo limit leaves the final slot available', async () => {
  setup('draft', false, 20);
  const respond = vi.mocked(api).getMockImplementation()!;
  let uploaded = false;
  vi.mocked(api).mockImplementation(async (path, method, ...args) => {
    if (path === 'v1/media' && method === 'POST') {
      uploaded = true;
      return { id: 'last-photo' };
    }
    const result = await respond(path, method, ...args);
    if (
      path.startsWith('v1/media/listing/') &&
      uploaded &&
      Array.isArray(result)
    )
      return [...result, { id: 'last-photo', kind: 'photo', state: 'ready' }];
    return result;
  });
  render(<OwnerListings />);
  fireEvent.click(await screen.findByRole('button', { name: listing.title }));
  await screen.findByText('20 из 21');
  const input = screen.getByLabelText<HTMLInputElement>('Добавить фотографию');
  const first = new File(['photo'], 'first.png', { type: 'image/png' });
  const second = new File(['photo'], 'second.png', { type: 'image/png' });
  fireEvent.change(input, { target: { files: [first, second] } });
  expect((await screen.findByRole('alert')).textContent).toContain(
    'Можно добавить ещё 1 фото.',
  );
  expect(uploaded).toBe(false);
  expect(screen.queryByLabelText('Добавить фотографию')).toBeNull();
  fireEvent.click(
    screen.getByRole('button', { name: 'Добавить выбранные (1)' }),
  );
  await waitFor(() => expect(uploaded).toBe(true), { timeout: 3000 });
  await screen.findByText('21 из 21');
  expect(
    screen.getByLabelText<HTMLInputElement>('Добавить фотографию').disabled,
  ).toBe(true);
  expect(
    screen.getByLabelText<HTMLInputElement>('Добавить планировку').disabled,
  ).toBe(false);
});

test('the final step shows the saved offer and returns to its editor without submitting', async () => {
  setup();
  const base = vi.mocked(api).getMockImplementation()!;
  vi.mocked(api).mockImplementation(async (path, method, body, options) => {
    if (path === `v1/listings/${listing.id}`)
      return {
        ...listing,
        price: '9000000.00',
        deal_type: 'long_rent',
        terms: { deposit: 0, commission: 10, utilitiesIncluded: false },
      };
    const result = await base(path, method, body, options);
    if (path.startsWith('v1/media/listing/') && Array.isArray(result))
      return [{ id: 'plan', state: 'ready', kind: 'floor_plan' }, ...result];
    return result;
  });
  render(<OwnerListings />);
  fireEvent.click(await screen.findByRole('button', { name: listing.title }));
  expect(
    screen.queryByRole('button', { name: 'Отправить на модерацию' }),
  ).toBeNull();
  fireEvent.click(
    await screen.findByRole('button', { name: 'Перейти к предпросмотру' }),
  );
  await screen.findByRole('button', { name: 'Отправить на модерацию' });
  const preview = within(
    screen.getByRole('region', { name: 'Сохранённые данные объявления' }),
  );
  expect(preview.getByText(listing.description)).toBeTruthy();
  expect(preview.getByText('9 000 000 ₽ / мес.')).toBeTruthy();
  expect(preview.getByText('Долгосрочная аренда')).toBeTruthy();
  expect(preview.getByText('0 ₽')).toBeTruthy();
  expect(preview.getByText('10 %')).toBeTruthy();
  expect(preview.getByText('Нет')).toBeTruthy();
  expect(
    preview.getAllByRole('img', { name: 'Фото в предпросмотре' }),
  ).toHaveLength(5);
  expect(preview.getAllByRole('img').at(-1)?.getAttribute('alt')).toBe(
    'Планировка в предпросмотре',
  );
  expect(screen.queryByRole('textbox', { name: 'Описание' })).toBeNull();
  expect(document.activeElement?.textContent).toBe('Предпросмотр объявления');
  fireEvent.click(
    screen.getByRole('button', { name: 'Вернуться к редактированию' }),
  );
  expect(
    screen.queryByRole('button', { name: 'Отправить на модерацию' }),
  ).toBeNull();
  expect(
    screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'Описание' })
      .value,
  ).toBe(listing.description);
  expect(document.activeElement?.textContent).toBe(listing.title);
  expect(
    vi.mocked(api).mock.calls.some(([path]) => path.endsWith('/transitions')),
  ).toBe(false);
});

test('submission requires a saved description of at least fifteen characters', async () => {
  setup();
  const base = vi.mocked(api).getMockImplementation()!;
  vi.mocked(api).mockImplementation(async (path, method, body, options) =>
    path === `v1/listings/${listing.id}` && method !== 'PATCH'
      ? { ...listing, description: '   ' }
      : base(path, method, body, options),
  );
  render(<OwnerListings />);
  fireEvent.click(await screen.findByRole('button', { name: listing.title }));
  const field = await screen.findByLabelText('Описание');
  expect(field.getAttribute('aria-invalid')).toBeNull();
  expect(screen.getByLabelText('Описание — не заполнено')).toBeTruthy();
  const submit = screen.getByRole<HTMLButtonElement>('button', {
    name: 'Перейти к предпросмотру',
  });
  expect(submit.disabled).toBe(true);
  fireEvent.change(screen.getByLabelText('Описание'), {
    target: { value: ' 12345678901234 ' },
  });
  expect(screen.getByText(/Символов в описании: 14/)).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Сохранить изменения' }));
  await screen.findByText('Изменения сохранены.');
  expect(submit.disabled).toBe(true);
  fireEvent.change(screen.getByLabelText('Описание'), {
    target: { value: ' 123456789012345 ' },
  });
  expect(screen.getByText(/Символов в описании: 15/)).toBeTruthy();
  expect(submit.disabled).toBe(true);
  fireEvent.click(screen.getByRole('button', { name: 'Сохранить изменения' }));
  await waitFor(() => expect(submit.disabled).toBe(false));
});

test('a failed refresh after upload blocks the stale count until polling recovers', async () => {
  setup('draft', false, 20);
  const respond = vi.mocked(api).getMockImplementation()!;
  let postUploadReads = 0;
  let uploaded = false;
  vi.mocked(api).mockImplementation(async (path, method, ...args) => {
    if (path === 'v1/media' && method === 'POST') {
      uploaded = true;
      return { id: 'last-photo' };
    }
    if (path === `v1/listings/${listing.id}` && method !== 'PATCH' && uploaded)
      return { ...listing, version: 4 };
    const result = await respond(path, method, ...args);
    if (
      path.startsWith('v1/media/listing/') &&
      uploaded &&
      Array.isArray(result)
    ) {
      if (++postUploadReads === 1) throw new Error('Temporary read failure');
      return [...result, { id: 'last-photo', kind: 'photo', state: 'ready' }];
    }
    return result;
  });
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
  try {
    render(<OwnerListings />);
    fireEvent.click(await screen.findByRole('button', { name: listing.title }));
    await screen.findByText('20 из 21');
    const upload = screen.getByLabelText<HTMLInputElement>(
      'Добавить фотографию',
    );
    const submit = screen.getByRole<HTMLButtonElement>('button', {
      name: 'Перейти к предпросмотру',
    });
    fireEvent.change(upload, {
      target: {
        files: [new File(['photo'], 'last.png', { type: 'image/png' })],
      },
    });
    await screen.findByText(
      'Список файлов не обновился. Проверяем его повторно.',
    );
    expect(upload.disabled).toBe(true);
    expect(submit.disabled).toBe(true);
    const price = screen.getByLabelText<HTMLInputElement>('Цена, ₽');
    expect(price.matches(':disabled')).toBe(true);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(3000);
    });
    await screen.findByText('21 из 21');
    expect(upload.disabled).toBe(true);
    expect(submit.disabled).toBe(false);
    fireEvent.change(price, { target: { value: '9100000' } });
    fireEvent.click(
      screen.getByRole('button', { name: 'Сохранить изменения' }),
    );
    await screen.findByText('Изменения сохранены.');
    expect(api).toHaveBeenCalledWith(
      `v1/listings/${listing.id}`,
      'PATCH',
      expect.objectContaining({ version: 4, price: 9100000 }),
    );
  } finally {
    cleanup();
    vi.useRealTimers();
  }
});

test('a saved cover and the unsaved title reopen together on the same draft', async () => {
  setup();
  const respond = vi.mocked(api).getMockImplementation()!;
  const gallery = 'v1/media/listing/' + listing.id;
  const title = 'Квартира с видом на озеро';
  let version = listing.version;
  vi.mocked(api).mockImplementation(async (path, method, ...args) => {
    if (path === gallery + '/photo-order') return { version: ++version };
    if (path === 'v1/listings/' + listing.id) return { ...listing, version };
    const result = await respond(path, method, ...args);
    if (path === 'v1/auth/me')
      return { ...(result as object), id: 'draft-owner' };
    if (path === gallery && version > listing.version && Array.isArray(result))
      return [result[1], result[0], ...result.slice(2)];
    return result;
  });
  const view = render(<OwnerListings />);
  fireEvent.click(await screen.findByRole('button', { name: listing.title }));
  fireEvent.change(await screen.findByLabelText('Название'), {
    target: { value: title },
  });
  fireEvent.click(
    screen.getAllByRole('button', { name: 'Сделать обложкой' })[0]!,
  );
  await screen.findByText('Обложка и порядок фотографий сохранены.');
  view.unmount();
  render(<OwnerListings />);
  fireEvent.click(await screen.findByRole('button', { name: listing.title }));
  expect(await screen.findByLabelText('Название')).toHaveProperty(
    'value',
    title,
  );
  expect(
    screen.getByText(/Правки из этого браузера восстановлены/),
  ).toBeTruthy();
  const photos = within(
    screen.getByRole('region', { name: 'Файлы объявления' }),
  ).getAllByRole('img', { name: 'Фотография объекта' });
  expect(photos).toHaveLength(5);
  expect(photos[0]?.getAttribute('src')).toContain('/photo-1/');
  expect(
    vi
      .mocked(api)
      .mock.calls.filter(([, method]) => method && method !== 'GET'),
  ).toHaveLength(1);
});

test.each(['before', 'during'])(
  'choosing a ready cover preserves a video link typed %s the request and waits for explicit save',
  async (when) => {
    setup();
    const respond = vi.mocked(api).getMockImplementation()!;
    const url = 'v1/listings/' + listing.id;
    const gallery = 'v1/media/listing/' + listing.id;
    const first = { id: 'outside', kind: 'photo', state: 'ready' };
    const second = { id: 'kitchen', kind: 'photo', state: 'ready' };
    const pending = { id: 'room', kind: 'photo', state: 'processing' };
    const tour = 'https://rutube.ru/video/example/';
    let version = listing.version;
    let finish!: () => void;
    const response = new Promise<void>((resolve) => {
      finish = resolve;
    });
    vi.mocked(api).mockImplementation(async (path, method, body, options) => {
      if (path === gallery + '/photo-order') {
        await response;
        return { version: ++version };
      }
      if (path === gallery)
        return version === listing.version
          ? [first, pending, second]
          : [second, first, { ...pending, state: 'ready' }];
      if (path === url)
        return { ...listing, version, property_id: 'property-1' };
      if (path === 'v1/properties/property-1')
        return {
          id: 'property-1',
          version: 1,
          category_code: 'apartment',
          attributes: { area: 40 },
        };
      if (path === 'v1/categories/apartment/attributes') return [];
      return respond(path, method, body, options);
    });
    render(<OwnerListings creationOnly initialListingId={listing.id} />);
    const input =
      await screen.findByLabelText<HTMLInputElement>('Ссылка на видео');
    const edit = () => fireEvent.change(input, { target: { value: tour } });
    if (when === 'before') {
      edit();
      expect(screen.getAllByLabelText(/Позиция —/)[0]).toHaveProperty(
        'disabled',
        true,
      );
      expect(
        screen.getAllByLabelText('Отметить как планировку')[0],
      ).toHaveProperty('disabled', true);
    }
    expect(screen.getByText(/звёзды появятся после обработки/)).toBeTruthy();
    const star = screen.getByRole('button', { name: 'Сделать обложкой' });
    expect(star).toHaveProperty('disabled', false);
    fireEvent.click(star);
    expect(star).toHaveProperty('disabled', true);
    fireEvent.click(star);
    if (when === 'during') edit();
    finish();
    await screen.findByText('Обложка и порядок фотографий сохранены.');
    expect(input.value).toBe(tour);
    expect(
      vi
        .mocked(api)
        .mock.calls.filter(([, method]) => method && method !== 'GET'),
    ).toEqual([
      [
        gallery + '/photo-order',
        'PUT',
        {
          version: listing.version,
          photoIds: ['kitchen', 'outside'],
        },
      ],
    ]);
    fireEvent.click(screen.getByRole('button', { name: 'Далее к описанию' }));
    await screen.findByRole('textbox', { name: 'Описание' });
    expect(api).toHaveBeenCalledWith(url, 'PATCH', {
      version: listing.version + 1,
      externalMedia: { videoUrl: tour },
    });
  },
);

test.each([
  'upload',
  'rotate',
  'remove',
  'concurrent',
  'other-photo',
  'cover',
  'cover-lost',
  'cover-conflict',
  'cover-mismatch',
])(
  'a delayed media refresh preserves the dirty draft and only confirms its own revision: %s',
  async (change) => {
    setup();
    const respond = vi.mocked(api).getMockImplementation()!;
    const url = 'v1/listings/' + listing.id;
    const gallery = 'v1/media/listing/' + listing.id;
    const conflict = [
      'concurrent',
      'other-photo',
      'cover-conflict',
      'cover-mismatch',
    ].includes(change);
    const latestVersion = listing.version + (change === 'concurrent' ? 2 : 1);
    let updated = false;
    let reads = 0;
    const title = 'Светлая квартира с лоджией';
    vi.mocked(api).mockImplementation(async (path, method, body, options) => {
      if (path === gallery + '/photo-order' && method === 'PUT') {
        updated = true;
        if (change === 'cover-lost' || change === 'cover-mismatch')
          throw new TypeError('Lost response');
        if (change === 'cover-conflict')
          throw new ApiError('Stale listing version', 409);
        return { version: latestVersion };
      }
      if (path === 'v1/media' && method === 'POST') {
        updated = true;
        return { id: 'new-photo', state: 'queued' };
      }
      if (path === gallery + '/photo/photo-0/rotation' && method === 'PUT') {
        updated = true;
        return { version: listing.version + 1 };
      }
      if (path === 'v1/media/photo-0' && method === 'DELETE') {
        updated = true;
        return { ok: true };
      }
      if (updated && path === url) {
        if (method === 'PATCH') {
          if ((body as { version: number }).version !== latestVersion)
            throw new ApiError('Stale listing version', 409);
          return { ...listing, title, version: latestVersion + 1 };
        }
        return { ...listing, version: latestVersion };
      }
      const result = await respond(path, method, body, options);
      if (updated && path === gallery && Array.isArray(result)) {
        if (++reads === 1) throw new TypeError('Temporary read failure');
        if (change === 'cover-mismatch') return result;
        if (change.startsWith('cover'))
          return [result[1], result[0], ...result.slice(2)];
        if (change === 'remove') return result.slice(1);
        if (change === 'rotate')
          return [{ ...result[0], rotation: 90 }, ...result.slice(1)];
        const id = change === 'other-photo' ? 'different-photo' : 'new-photo';
        return [...result, { id, kind: 'photo', state: 'ready' }];
      }
      return result;
    });
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    try {
      render(<OwnerListings />);
      fireEvent.click(
        await screen.findByRole('button', { name: listing.title }),
      );
      const input = await screen.findByLabelText<HTMLInputElement>('Название');
      fireEvent.change(input, { target: { value: title } });
      if (change.startsWith('cover')) {
        fireEvent.click(
          screen.getAllByRole('button', { name: 'Сделать обложкой' })[0]!,
        );
      } else if (change === 'rotate' || change === 'remove') {
        const name = change === 'rotate' ? 'Повернуть вправо' : 'Удалить фото';
        fireEvent.click(screen.getAllByRole('button', { name })[0]!);
      } else {
        fireEvent.change(screen.getByLabelText('Добавить фотографию'), {
          target: {
            files: [new File(['test-photo'], 'new.png', { type: 'image/png' })],
          },
        });
      }
      await screen.findByText(
        'Список файлов не обновился. Проверяем его повторно.',
      );
      await act(async () => {
        await vi.advanceTimersByTimeAsync(3000);
      });
      expect(input.value).toBe(title);
      if (change.startsWith('cover')) {
        expect(
          screen.queryByText(/Не удалось проверить порядок фотографий/),
        ).toBeNull();
        expect(
          screen.getByText(
            conflict
              ? /Список готовых фотографий изменился/
              : 'Обложка и порядок фотографий сохранены.',
          ),
        ).toBeTruthy();
        expect(
          vi
            .mocked(api)
            .mock.calls.filter(([path]) => path.endsWith('/photo-order')),
        ).toHaveLength(1);
        expect(
          vi.mocked(api).mock.calls.some(([, method]) => method === 'PATCH'),
        ).toBe(false);
      }
      fireEvent.click(
        screen.getByRole('button', { name: 'Сохранить изменения' }),
      );
      expect(api).toHaveBeenCalledWith(
        url,
        'PATCH',
        expect.objectContaining({
          version: conflict ? listing.version : latestVersion,
          title,
        }),
      );
      await screen.findByText(
        conflict ? /Скопируйте нужные правки/ : 'Изменения сохранены.',
      );
      expect(input.value).toBe(title);
    } finally {
      cleanup();
      vi.useRealTimers();
    }
  },
);

test.each(['photos', 'quota'])(
  'photo polling stops when %s detects an expired session',
  async (source) => {
    setup();
    const respond = vi.mocked(api).getMockImplementation()!;
    let reads = 0;
    let quotaReads = 0;
    vi.mocked(api).mockImplementation(async (path, ...args) => {
      if (
        source === 'quota' &&
        path === 'v1/account/publication-quota' &&
        ++quotaReads > 1
      )
        throw new ApiError('Войдите в аккаунт, чтобы продолжить.', 401);
      if (path.startsWith('v1/media/listing/')) {
        if (++reads === 1)
          return [{ id: 'waiting', state: 'queued', kind: 'photo' }];
        throw new ApiError('Войдите в аккаунт, чтобы продолжить.', 401);
      }
      return respond(path, ...args);
    });
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    try {
      render(<OwnerListings />);
      fireEvent.click(
        await screen.findByRole('button', { name: listing.title }),
      );
      await screen.findByText('Принято сервером · В очереди на обработку');
      if (source === 'quota') {
        fireEvent.click(
          screen.getByRole('button', { name: 'Обновить лимит публикации' }),
        );
      } else {
        await act(async () => {
          await vi.advanceTimersByTimeAsync(3000);
        });
      }
      expect(
        await screen.findByRole('link', {
          name: 'Войти или зарегистрироваться',
        }),
      ).toBeTruthy();
      await act(async () => {
        await vi.advanceTimersByTimeAsync(9000);
      });
      expect(reads).toBe(source === 'quota' ? 1 : 2);
    } finally {
      cleanup();
      vi.useRealTimers();
    }
  },
);

test.each(['early', 'late', 'offline', '401', '429', 'unmounted'])(
  'long photo batch keeps the final refresh authoritative when the preview is %s',
  async (mode) => {
    setup('draft', false, 0);
    const fallback = vi.mocked(api).getMockImplementation()!;
    let finish!: () => void;
    let reply!: () => void;
    const tail = new Promise<void>((resolve) => {
      finish = resolve;
    });
    const preview = new Promise<void>((resolve) => {
      reply = resolve;
    });
    const rows = Array.from({ length: 12 }, (_, i) => ({
      id: 'batch-' + i,
      kind: 'photo',
      state: 'ready',
    }));
    let posts = 0;
    let reads = 0;
    vi.mocked(api).mockImplementation(async (path, method, body, options) => {
      if (path === 'v1/media' && method === 'POST') {
        const { position } = (body as { uploadBatch: { position: number } })
          .uploadBatch;
        posts++;
        if (position >= 8) await tail;
        return { id: rows[position]!.id, state: 'queued' };
      }
      if (posts && path.startsWith('v1/media/listing/')) {
        if (++reads > 1) return rows;
        await preview;
        if (mode === 'offline') throw new Error('Temporary read failure');
        if (mode === '401' || mode === '429')
          throw new ApiError('Preview unavailable', Number(mode));
        return [
          { ...rows[0], id: 'unknown' },
          { ...rows[2], state: 'failed' },
          rows[1],
          rows[0],
        ];
      }
      return fallback(path, method, body, options);
    });
    const { unmount } = render(<OwnerListings />);
    fireEvent.click(await screen.findByRole('button', { name: listing.title }));
    const field = await screen.findByLabelText('Добавить фотографию');
    const files = rows.map(
      ({ id }) => new File([id], id + '.jpg', { type: 'image/jpeg' }),
    );
    const sources = () =>
      screen
        .queryAllByAltText('Фотография объекта')
        .map((img) => img.getAttribute('src'));
    try {
      fireEvent.change(field, { target: { files } });
      await waitFor(() => expect(posts).toBe(12));
      expect(reads).toBe(1);
      if (mode === 'unmounted') {
        unmount();
        await act(async () => {
          reply();
          finish();
        });
        expect(reads).toBe(1);
        return;
      }
      if (mode !== 'late') await act(async () => reply());
      if (mode === 'early') {
        expect(sources()).toEqual([
          expect.stringContaining('batch-0/small'),
          expect.stringContaining('batch-1/small'),
        ]);
        expect(
          screen.getByText('Отклонено: не удалось обработать изображение.'),
        ).toBeTruthy();
      } else expect(sources()).toEqual([]);
      await act(async () => finish());
      await waitFor(() => expect(sources()).toHaveLength(12));
      if (mode === 'late') await act(async () => reply());
      expect(sources()).toEqual(
        rows.map(({ id }) => expect.stringContaining(id + '/small')),
      );
      expect(reads).toBe(2);
    } finally {
      reply();
      finish();
    }
  },
);

test('a fresh batch ready just after the first poll unlocks without waiting three seconds', async () => {
  setup('draft', false, 0);
  const fallback = vi.mocked(api).getMockImplementation()!;
  let uploaded = false;
  let reads = 0;
  vi.mocked(api).mockImplementation(async (path, method, ...args) => {
    if (path === 'v1/media' && method === 'POST') {
      uploaded = true;
      return { id: 'fresh', state: 'queued' };
    }
    if (uploaded && path.startsWith('v1/media/listing/')) {
      reads++;
      return [
        {
          id: 'fresh',
          kind: 'photo',
          state: reads < 3 ? 'processing' : 'ready',
        },
      ];
    }
    return fallback(path, method, ...args);
  });
  render(<OwnerListings />);
  fireEvent.click(await screen.findByRole('button', { name: listing.title }));
  const input = await screen.findByLabelText('Добавить фотографию');
  const poll = vi.spyOn(window, 'setTimeout');
  try {
    fireEvent.change(input, {
      target: {
        files: [new File(['test'], 'fresh.png', { type: 'image/png' })],
      },
    });
    await waitFor(() =>
      expect(poll.mock.calls.some(([, ms]) => ms === 200)).toBe(true),
    );
    expect(reads).toBe(1);
    await waitFor(() => expect(reads).toBe(3), { timeout: 2400 });
    expect(
      screen.getByAltText('Фотография объекта').getAttribute('src'),
    ).toContain('fresh/small');
    expect(reads).toBe(3);
  } finally {
    cleanup();
    poll.mockRestore();
  }
});

test('processed photos unlock submission without a manual refresh', async () => {
  setup();
  const base = vi.mocked(api).getMockImplementation()!;
  const imageStates = ['queued', 'processing'];
  vi.mocked(api).mockImplementation(async (path, method, body, options) => {
    if (path.startsWith('v1/media/listing/')) {
      const state = imageStates.shift();
      if (state) return [{ id: 'waiting', state, kind: 'photo' }];
    }
    return base(path, method, body, options);
  });
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
  try {
    render(<OwnerListings />);
    fireEvent.click(await screen.findByRole('button', { name: listing.title }));
    await screen.findByText('Принято сервером · В очереди на обработку');
    const submit = screen.getByRole<HTMLButtonElement>('button', {
      name: 'Перейти к предпросмотру',
    });
    expect(submit.disabled).toBe(true);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(3000);
    });
    expect(submit.disabled).toBe(true);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(3000);
    });
    expect(submit.disabled).toBe(false);
    expect(screen.queryByText('Фотография обрабатывается')).toBeNull();
  } finally {
    cleanup();
    vi.useRealTimers();
  }
});

test.each([false, true])(
  'moves the cover photo to plans and back, even if the first response is lost: %s',
  async (lostResponse) => {
    setup();
    const base = vi.mocked(api).getMockImplementation()!;
    const mediaPath = 'v1/media/listing/' + listing.id;
    const kindPath = mediaPath + '/file/photo-0/kind';
    const photo = {
      id: 'photo-0',
      state: 'ready',
      kind: 'photo',
      rotation: 90,
    };
    const second = { id: 'photo-1', state: 'ready', kind: 'photo' };
    let files = [photo, second];
    let version = listing.version;
    vi.mocked(api).mockImplementation(async (path, method, body, options) => {
      if (path === kindPath && method === 'PUT') {
        const change = body as { version: number; kind: string };
        expect(change.version).toBe(version);
        files = [second, { ...photo, kind: change.kind }];
        version++;
        if (lostResponse && change.kind === 'floor_plan')
          throw new TypeError('Failed to fetch');
        return { version };
      }
      if (path === mediaPath) return files;
      if (path === 'v1/listings/' + listing.id) return { ...listing, version };
      return base(path, method, body, options);
    });

    render(<OwnerListings />);
    fireEvent.click(await screen.findByRole('button', { name: listing.title }));
    const gallery = within(
      await screen.findByRole('region', { name: 'Файлы объявления' }),
    );
    fireEvent.click(
      gallery.getAllByRole('button', { name: 'Отметить как планировку' })[0]!,
    );
    await screen.findByText('Снимок перенесён в планировки.');
    expect(api).toHaveBeenCalledWith(kindPath, 'PUT', {
      version: 3,
      kind: 'floor_plan',
    });
    expect(gallery.getByText('Планировок: 1.')).toBeTruthy();
    expect(
      gallery
        .getByRole('img', { name: 'Фотография объекта' })
        .getAttribute('src'),
    ).toContain('/photo-1/');
    expect(
      gallery
        .getByRole('img', { name: 'Планировка объекта' })
        .getAttribute('src'),
    ).toContain('/photo-0/small?rotation=90');

    fireEvent.click(
      gallery.getByRole('button', { name: 'Вернуть в фотографии' }),
    );
    await screen.findByText('Планировка перенесена в фотографии.');
    expect(api).toHaveBeenCalledWith(kindPath, 'PUT', {
      version: 4,
      kind: 'photo',
    });
    expect(
      gallery.queryByRole('button', { name: 'Вернуть в фотографии' }),
    ).toBeNull();
    expect(
      gallery
        .getAllByRole('img', { name: 'Фотография объекта' })
        .map((image) => image.getAttribute('src')),
    ).toEqual([
      expect.stringContaining('/photo-1/'),
      expect.stringContaining('/photo-0/small?rotation=90'),
    ]);
  },
);

test.each([false, true])(
  'failed photo removal recovers when refresh fails: %s',
  async (failRefresh) => {
    setup();
    const base = vi.mocked(api).getMockImplementation()!;
    let removed = false;
    let refreshFailed = false;
    vi.mocked(api).mockImplementation(async (path, method, body, options) => {
      if (path === 'v1/media/bad' && method === 'DELETE') {
        removed = true;
        return { ok: true };
      }
      if (path.startsWith('v1/media/listing/')) {
        if (!removed) return [{ id: 'bad', state: 'failed', kind: 'photo' }];
        if (failRefresh && !refreshFailed) {
          refreshFailed = true;
          throw new Error('Temporary read failure');
        }
      }
      return base(path, method, body, options);
    });
    render(<OwnerListings />);
    fireEvent.click(await screen.findByRole('button', { name: listing.title }));
    await screen.findByText('Отклонено: не удалось обработать изображение.');
    expect(
      (
        screen.getByRole('button', {
          name: 'Перейти к предпросмотру',
        }) as HTMLButtonElement
      ).disabled,
    ).toBe(true);
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true);
    try {
      fireEvent.click(
        screen.getByRole('button', { name: 'Удалить фото с ошибкой' }),
      );
      if (failRefresh) {
        await screen.findByText(
          'Список файлов не обновился. Проверяем его повторно.',
        );
        const upload = screen.getByLabelText<HTMLInputElement>(
          'Добавить фотографию',
        );
        expect(upload.disabled).toBe(true);
        fireEvent.click(
          screen.getByRole('button', { name: 'Обновить состояние' }),
        );
        await screen.findByText('Состояние обновлено.');
        expect(upload.disabled).toBe(false);
      } else {
        await screen.findByText('Фотография удалена. Можно загрузить замену.');
      }
      expect(api).toHaveBeenCalledWith('v1/media/bad', 'DELETE');
      expect(
        screen.queryByText('Отклонено: не удалось обработать изображение.'),
      ).toBeNull();
    } finally {
      confirm.mockRestore();
    }
  },
);

test.each(['new', 'existing'])(
  'pictures from a %s draft show their selected name through acceptance and processing',
  async (entry) => {
    setup('draft', false, 0);
    const fallback = vi.mocked(api).getMockImplementation()!;
    const rows: { id: string; kind: string; state: string }[] = [];
    let release: (() => void) | undefined;
    vi.mocked(api).mockImplementation(async (path, method, body, options) => {
      if (path.startsWith('v1/media/listing/'))
        return rows.map((item) => ({ ...item }));
      if (path === 'v1/media' && method === 'POST') {
        const payload = body as { uploadBatch: { position: number } };
        const position = payload.uploadBatch.position;
        if (position === 0)
          await new Promise<void>((resolve) => {
            release = resolve;
          });
        const row = {
          id: 'selected-' + position,
          kind: 'photo',
          state: 'queued',
        };
        rows.push(row);
        rows.sort((a, b) => a.id.localeCompare(b.id));
        return { id: row.id, state: row.state };
      }
      return fallback(path, method, body, options);
    });
    render(<OwnerListings />);
    const opening =
      entry === 'new' ? 'Открыть только что созданный черновик' : listing.title;
    fireEvent.click(await screen.findByRole('button', { name: opening }));
    const field = await screen.findByLabelText<HTMLInputElement>(
      'Добавить фотографию',
    );
    const files = ['кухня.png', 'фасад.png'].map(
      (name) => new File(['тест-' + name], name, { type: 'image/png' }),
    );
    fireEvent.change(field, { target: { files } });
    const selected = within(
      await screen.findByRole('region', { name: 'Выбранные файлы' }),
    );
    await waitFor(() => expect(release).toBeTypeOf('function'));
    await selected.findByText(/Получили подтверждение для 1 из 2/);
    expect(selected.getByText('Отправляем файл')).toBeTruthy();
    expect(rows.map(({ id }) => id)).toEqual(['selected-1']);
    const video = screen.getByLabelText<HTMLInputElement>('Ссылка на видео');
    expect(video.disabled).toBe(true);
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    const link = document.createElement('a');
    link.href = '/account';
    document.body.append(link);
    try {
      expect(fireEvent.click(link)).toBe(false);
      expect(confirm).toHaveBeenCalledWith(
        expect.stringContaining('Загрузка фото'),
      );
    } finally {
      link.remove();
      confirm.mockRestore();
    }
    await act(async () => release!());
    await screen.findByText(/Получили подтверждение для 2 из 2/);
    await waitFor(() => expect(video.disabled).toBe(false));
    const gallery = within(
      screen.getByRole('region', { name: 'Файлы объявления' }),
    );
    const first = gallery.getByText('кухня.png').closest('li')!;
    const second = gallery.getByText('фасад.png').closest('li')!;
    expect(within(first).getByText(/В очереди на обработку/)).toBeTruthy();
    rows[0]!.state = 'ready';
    rows[1]!.state = 'failed';
    fireEvent.click(screen.getByRole('button', { name: 'Обновить состояние' }));
    await within(first).findByText('Прошло');
    expect(
      await within(second).findByText(
        'Отклонено: не удалось обработать изображение.',
      ),
    ).toBeTruthy();
    const serverImage = within(first).getByRole('img', {
      name: 'Фотография объекта',
    });
    expect(serverImage.getAttribute('src')).toContain('selected-0/small');
    await act(async () => {
      fireEvent.load(serverImage);
    });
    expect(within(first).getAllByRole('img')).toEqual([serverImage]);
  },
);

test.each([
  { ids: ['existing', 'existing'], added: 0, duplicates: 2, lost: false },
  {
    ids: ['one', 'one', 'two', 'existing'],
    added: 2,
    duplicates: 2,
    lost: false,
  },
  { ids: ['one', 'two', 'three'], added: 3, duplicates: 0, lost: true },
  {
    ids: ['one', 'two', 'two', 'existing', 'three'],
    added: 3,
    duplicates: 2,
    lost: true,
  },
])(
  'photo receipts count unique additions even after a lost reply (case %#)',
  async ({ ids, added, duplicates, lost }) => {
    setup('draft', false, 0);
    const fallback = vi.mocked(api).getMockImplementation()!;
    const stored = new Set(['existing']);
    let loseResponse = lost;
    vi.mocked(api).mockImplementation(async (path, method, body, options) => {
      if (path.startsWith('v1/media/listing/'))
        return [...stored].map((id) => ({ id, kind: 'photo', state: 'ready' }));
      if (path === 'v1/media' && method === 'POST') {
        const id = ids[parseInt((body as { filename: string }).filename, 10)]!;
        stored.add(id);
        if (loseResponse && id === 'two') {
          loseResponse = false;
          throw new TypeError('response lost after commit');
        }
        return { id, state: 'ready' };
      }
      if (path === 'v1/listings/' + listing.id)
        return { ...listing, version: listing.version + stored.size - 1 };
      return fallback(path, method, body, options);
    });
    render(<OwnerListings />);
    fireEvent.click(await screen.findByRole('button', { name: listing.title }));
    const input = await screen.findByLabelText<HTMLInputElement>(
      'Добавить фотографию',
    );
    const files = ids.map(
      (id, i) => new File([id], i + '.png', { type: 'image/png' }),
    );
    fireEvent.change(input, { target: { files } });
    if (lost) {
      const retry = await screen.findByText(
        'Повторить отправку «1.png»',
        {},
        { timeout: 5000 },
      );
      await waitFor(() => expect(retry).toHaveProperty('disabled', false));
      fireEvent.click(retry);
    }
    await waitFor(() => expect(input.disabled).toBe(false), { timeout: 5000 });
    const status = within(
      screen.getByRole('region', { name: 'Выбранные файлы' }),
    ).getByRole('status');
    expect(status.textContent).toContain(
      `Получили подтверждение для ${ids.length} из ${ids.length} файлов.`,
    );
    if (duplicates)
      expect(status.textContent).toContain(
        `Добавлено фото: ${added}. Пропущено повторов: ${duplicates}.`,
      );
    else expect(status.textContent).not.toContain('повторов');
    expect(screen.getByText(`${1 + added} из 21`)).toBeTruthy();
    expect(stored).toEqual(new Set(['existing', ...ids]));
  },
);

test('cancelling an uncertain transfer and selecting the same file reuses the original server receipt', async () => {
  setup('draft', false, 0);
  const fallback = vi.mocked(api).getMockImplementation()!;
  const server = new Map<string, { id: string; kind: string; state: string }>();
  const keys: string[] = [];
  vi.mocked(api).mockImplementation(async (path, method, body, options) => {
    if (path.startsWith('v1/media/listing/')) return [...server.values()];
    if (path === 'v1/media' && method === 'POST') {
      const key = options!.idempotencyKey!;
      keys.push(key);
      if (!server.has(key)) {
        server.set(key, {
          id: 'accepted-once',
          kind: 'photo',
          state: 'queued',
        });
        throw new TypeError('response lost after commit');
      }
      return server.get(key);
    }
    return fallback(path, method, body, options);
  });
  render(<OwnerListings />);
  fireEvent.click(await screen.findByRole('button', { name: listing.title }));
  const field = await screen.findByLabelText<HTMLInputElement>(
    'Добавить фотографию',
  );
  const file = new File(['one'], 'same-photo.png', {
    type: 'image/png',
    lastModified: 17,
  });
  fireEvent.change(field, { target: { files: [file] } });
  await screen.findByText(/Сервер не подтвердил приём/);
  fireEvent.click(
    screen.getByRole('button', { name: 'Отменить загрузку оставшихся файлов' }),
  );
  await screen.findByText('Оставшаяся загрузка отменена.');
  await waitFor(() => expect(field.disabled).toBe(false));
  fireEvent.change(field, { target: { files: [file] } });
  await screen.findByText(/Получили подтверждение для 1 из 1/);
  expect(server.size).toBe(1);
  expect(keys).toHaveLength(2);
  expect(keys[1]).toBe(keys[0]);
});

test.each([
  { blocked: false, rejectionFirst: false },
  { blocked: false, rejectionFirst: true },
  { blocked: true, rejectionFirst: false },
  { blocked: true, rejectionFirst: true },
])(
  'policy image rejection has no preview, saves valid uploads and stops on ban (blocked=$blocked, rejectionFirst=$rejectionFirst)',
  async ({ blocked, rejectionFirst }) => {
    setup('draft', false, 0);
    const respond = vi.mocked(api).getMockImplementation()!;
    type Upload = { filename: string; uploadBatch: PhotoUploadSlot };
    const uploaded: Upload[] = [];
    const release = new Map<string, () => void>();
    vi.mocked(api).mockImplementation(async (url, method, body, options) => {
      if (url === 'v1/media' && method === 'POST') {
        const { filename, uploadBatch } = body as Upload;
        uploaded.push({ filename, uploadBatch });
        if (filename === 'first.png' || filename === 'rejected.png') {
          await new Promise<void>((resolve) => release.set(filename, resolve));
        }
        if (filename === 'rejected.png') throw new ListingImageError(blocked);
        return { id: filename, state: 'ready' };
      }
      return respond(url, method, body, options);
    });
    render(<OwnerListings />);
    fireEvent.click(await screen.findByRole('button', { name: listing.title }));
    const input = await screen.findByLabelText<HTMLInputElement>(
      'Добавить фотографию',
    );
    const files = ['first.png', 'rejected.png', 'last.png'].map(
      (name) => new File(['test'], name, { type: 'image/png' }),
    );
    fireEvent.change(input, { target: { files } });

    // Hold both responses until the pair is in flight. Selection defines slots.
    await waitFor(() => expect(uploaded).toHaveLength(2));
    const id = uploaded[0]!.uploadBatch.id;
    expect(id).toMatch(/\S/);
    expect(uploaded).toEqual(
      expect.arrayContaining([
        { filename: 'first.png', uploadBatch: { id, position: 0 } },
        { filename: 'rejected.png', uploadBatch: { id, position: 1 } },
      ]),
    );
    const replies = rejectionFirst
      ? ['rejected.png', 'first.png']
      : ['first.png', 'rejected.png'];
    for (const name of replies) {
      expect(uploaded).toHaveLength(2);
      await act(async () => {
        release.get(name)!();
      });
    }

    const feedback = await screen.findByText(
      /Фотография нарушает правила портала/,
    );
    const alert = feedback.closest('[role="alert"]')!;
    expect(alert.textContent).toContain('Файл 2 отклонён · rejected.png');
    expect(alert.querySelector('img')).toBeNull();
    await screen.findByText(
      blocked ? /Аккаунт заблокирован/ : /Получили подтверждение для 2 из 3/,
    );
    expect(uploaded).toHaveLength(blocked ? 2 : 3);
    if (!blocked) {
      expect(uploaded[2]).toEqual({
        filename: 'last.png',
        uploadBatch: { id, position: 2 },
      });
    }
    fireEvent.click(
      screen.getByRole('button', { name: 'Убрать «rejected.png»' }),
    );
    expect(
      screen.queryByText(/Фотография нарушает правила портала/),
    ).toBeNull();
    await waitFor(() => expect(input.disabled).toBe(blocked));
    if (blocked) {
      expect(uploaded).toHaveLength(2);
    } else {
      fireEvent.change(input, { target: { files: [files[2]] } });
      await screen.findByText(/Получили подтверждение для 1 из 1/);
      expect(uploaded).toHaveLength(4);
      expect(uploaded[3]?.filename).toBe('last.png');
    }
  },
);

test('one upload can show several independent photo refusals and keep an accepted file', async () => {
  setup('draft', false, 0);
  const respond = vi.mocked(api).getMockImplementation()!;
  vi.mocked(api).mockImplementation(async (url, method, body, options) => {
    if (url === 'v1/media' && method === 'POST') {
      const { filename } = body as { filename: string };
      if (filename === 'person.png')
        throw new ListingImageError(false, 'PERSON_IN_IMAGE');
      if (filename === 'restricted.png')
        throw new ListingImageError(false, 'PROHIBITED_IMAGE');
      if (filename === 'other.png')
        throw new ListingImageError(false, 'NOT_REAL_ESTATE');
      return { id: filename, state: 'ready' };
    }
    return respond(url, method, body, options);
  });
  render(<OwnerListings />);
  fireEvent.click(await screen.findByRole('button', { name: listing.title }));
  const input = await screen.findByLabelText<HTMLInputElement>(
    'Добавить фотографию',
  );
  const files = ['person.png', 'car.png', 'restricted.png', 'other.png'].map(
    (name) => new File(['test'], name, { type: 'image/png' }),
  );
  fireEvent.change(input, { target: { files } });
  await screen.findByText(/Файл 4 отклонён · other.png/);
  const queue = within(screen.getByRole('region', { name: 'Выбранные файлы' }));
  expect(queue.getAllByRole('alert')).toHaveLength(3);
  expect(queue.getByText('Нарушение: присутствие людей')).toBeTruthy();
  expect(queue.getByText(/Файл 3 отклонён · restricted.png/)).toBeTruthy();
  fireEvent.click(
    queue.getByRole('button', { name: 'Убрать «restricted.png»' }),
  );
  expect(queue.getAllByRole('alert')).toHaveLength(2);
  expect(queue.getByText(/Получили подтверждение для 1 из 4/)).toBeTruthy();
  expect(queue.getByText(/Файл 1 отклонён · person.png/)).toBeTruthy();
  expect(queue.getByText(/Файл 4 отклонён · other.png/)).toBeTruthy();
  expect(queue.queryByText(/Файл 3 отклонён · restricted.png/)).toBeNull();
  await waitFor(() => expect(input.disabled).toBe(false));
  fireEvent.change(input, { target: { files: [files[1]] } });
  await screen.findByText(/Получили подтверждение для 1 из 1/);
  expect(queue.queryByRole('alert')).toBeNull();
});

test('invalid files stay named while valid files in the same selection upload', async () => {
  setup('draft', false, 0);
  const fallback = vi.mocked(api).getMockImplementation()!;
  vi.mocked(api).mockImplementation(async (path, method, body, options) => {
    if (path === 'v1/media' && method === 'POST') {
      if ((body as { filename: string }).filename === 'corrupt.png')
        throw new ApiError('Изображение не читается.', 400);
      return { id: 'good', state: 'queued' };
    }
    return fallback(path, method, body, options);
  });
  render(<OwnerListings />);
  fireEvent.click(await screen.findByRole('button', { name: listing.title }));
  fireEvent.change(await screen.findByLabelText('Добавить фотографию'), {
    target: {
      files: [
        new File(['x'], 'note.txt', { type: 'text/plain' }),
        new File(['x'], 'corrupt.png', { type: 'image/png' }),
        new File(['x'], 'good.png', { type: 'image/png' }),
      ],
    },
  });
  await screen.findByText(/Получили подтверждение для 1 из 3/);
  const region = within(
    screen.getByRole('region', { name: 'Выбранные файлы' }),
  );
  expect(
    within(region.getByText('note.txt').closest('li')!).getByText(/Нужен JPEG/),
  ).toBeTruthy();
  expect(
    within(region.getByText('corrupt.png').closest('li')!).getByText(
      /Изображение не читается/,
    ),
  ).toBeTruthy();
  expect(region.queryByRole('button')).toBeNull();
});

test.each(['retry', 'cancel', 'cancel after refresh failure'])(
  'a failed photo batch supports %s',
  async (action) => {
    setup();
    const base = vi.mocked(api).getMockImplementation()!;
    let failed = false;
    let failNextMediaRead = false;
    vi.mocked(api).mockImplementation(async (path, method, body, options) => {
      if (path.startsWith('v1/media/listing/') && failNextMediaRead) {
        failNextMediaRead = false;
        throw new Error('Temporary read failure');
      }
      if (path === 'v1/media' && method === 'POST') {
        if (
          !failed &&
          (body as { filename: string }).filename === 'second.png'
        ) {
          failed = true;
          throw new Error('Connection lost');
        }
        return { id: 'photo', state: 'pending' };
      }
      return base(path, method, body, options);
    });
    render(<OwnerListings />);
    fireEvent.click(await screen.findByRole('button', { name: listing.title }));
    fireEvent.drop(
      await screen.findByRole('group', { name: 'Загрузка фотографий' }),
      {
        dataTransfer: {
          files: [
            new File(['synthetic-image'], 'object.png', { type: 'image/png' }),
            new File(['second-' + action], 'second.png', { type: 'image/png' }),
            new File(['third'], 'third.png', { type: 'image/png' }),
          ],
        },
      },
    );
    await screen.findByText(/Не удалось подтвердить передачу файла/);
    expect(
      screen.getByText(
        /Получили подтверждение для 1 из 3.*Загрузка приостановлена/,
      ),
    ).toBeTruthy();
    // Reads and digests run concurrently within each pair. The API uses
    // the batch and position, not the arrival order, to order photos.
    const uploads = () =>
      vi.mocked(api).mock.calls.filter(([path]) => path === 'v1/media');
    function pair(offset: number, names: [string, string], start: number) {
      const calls = uploads();
      expect(calls).toHaveLength(offset + 2);
      return names.map((filename, index) => {
        const call = calls
          .slice(offset)
          .find(
            ([, , body]) =>
              (body as { filename: string }).filename === filename,
          );
        expect(call?.[1]).toBe('POST');
        expect(call?.[2]).toMatchObject({
          filename,
          uploadBatch: { id: batchId, position: start + index },
        });
        return call!;
      });
    }
    const batchId = (uploads()[0]?.[2] as { uploadBatch: { id: string } })
      .uploadBatch.id;
    expect(batchId).toEqual(expect.any(String));
    expect(batchId.length).toBeGreaterThan(0);
    const [, firstAttempt] = pair(0, ['object.png', 'second.png'], 0);
    if (action !== 'retry') {
      failNextMediaRead = action === 'cancel after refresh failure';
      fireEvent.click(
        screen.getByRole('button', {
          name: 'Отменить загрузку оставшихся файлов',
        }),
      );
      await screen.findByText('Оставшаяся загрузка отменена.');
      if (action === 'cancel after refresh failure') {
        await screen.findByText(
          'Список файлов не обновился. Проверяем его повторно.',
        );
        expect(
          screen.getByLabelText<HTMLInputElement>('Добавить фотографию')
            .disabled,
        ).toBe(true);
        fireEvent.click(
          screen.getByRole('button', { name: 'Обновить состояние' }),
        );
      }
      await waitFor(() =>
        expect(
          screen.getByLabelText<HTMLInputElement>('Добавить фотографию')
            .disabled,
        ).toBe(false),
      );
      pair(0, ['object.png', 'second.png'], 0);
      expect(
        screen.queryByRole('button', {
          name: 'Повторить отправку «second.png»',
        }),
      ).toBeNull();
      return;
    }
    fireEvent.click(
      screen.getByRole('button', { name: 'Повторить отправку «second.png»' }),
    );
    await screen.findByText('Фотографии переданы серверу.');
    const [secondAttempt] = pair(2, ['second.png', 'third.png'], 1);
    expect(firstAttempt![2]).toEqual(secondAttempt![2]);
    // Same payload and idempotency key, but a retry needs a fresh deadline.
    const { signal: firstDeadline, ...original } = firstAttempt![3]!;
    const { signal: retryDeadline, ...retried } = secondAttempt![3]!;
    expect(original).toEqual(retried);
    expect(original.idempotencyKey).toBeTruthy();
    expect(firstDeadline).toBeInstanceOf(AbortSignal);
    expect(retryDeadline).toBeInstanceOf(AbortSignal);
    expect(retryDeadline).not.toBe(firstDeadline);
    expect(retryDeadline?.aborted).toBe(false);
    expect(
      screen.queryByRole('button', { name: 'Повторить отправку «second.png»' }),
    ).toBeNull();
  },
);

test.each([
  new File(['bytes'], 'x'.repeat(201) + '.png', { type: 'image/png' }),
  new File(['bytes'], 'wrong.png', { type: 'image/jpeg' }),
])(
  'invalid image name or MIME leaves the file chooser usable (case %#)',
  async (file) => {
    setup();
    render(<OwnerListings />);
    fireEvent.click(await screen.findByRole('button', { name: listing.title }));
    const chooser = await screen.findByLabelText('Добавить фотографию');
    await waitFor(() => expect(chooser).toHaveProperty('disabled', false));
    fireEvent.change(chooser, { target: { files: [file] } });
    const message = await screen.findByText(
      'Выберите подходящие файлы. Причина указана рядом с каждым именем.',
      { selector: '[role="alert"]' },
      { timeout: 3000 },
    );
    expect(screen.getByRole('alert')).toBe(message);
    expect(screen.getByText(file.name)).toBeTruthy();
    expect(
      vi.mocked(api).mock.calls.filter((call) => call[0] === 'v1/media'),
    ).toHaveLength(0);
    expect(
      (screen.getByLabelText('Добавить фотографию') as HTMLInputElement)
        .disabled,
    ).toBe(false);
  },
);

function quotaSetup(count = 0, role = 'owner', used = 0) {
  setup();
  const base = vi.mocked(api).getMockImplementation()!;
  vi.mocked(api).mockImplementation(async (path, method, body, options) => {
    if (path === 'v1/auth/me')
      return {
        role,
        email_verified_at: 'now',
        phone_verified_at: 'now',
        registration_approval_state: 'approved',
      };
    if (path === 'v1/account/publication-quota')
      return {
        applies: role === 'owner',
        limit: role === 'owner' ? 1 : null,
        publishedObjects: role === 'owner' ? count : null,
        remaining:
          role === 'owner' ? Math.max(0, Math.min(1 - count, 3 - used)) : null,
        monthly:
          role === 'owner'
            ? {
                limit: 3,
                used,
                remaining: Math.max(0, 3 - used),
                resetsAt: '2029-12-31T21:00:00.000Z',
              }
            : null,
      };
    return base(path, method, body, options);
  });
}
test.each([
  [0, 1],
  [1, 0],
  [7, 0],
])(
  'quota shows authoritative %i objects and %i remaining while draft creation stays available',
  async (count, remaining) => {
    quotaSetup(count);
    render(<OwnerListings />);
    await screen.findByText(
      `Активных объявлений: ${count} из 1. Свободных мест: ${remaining}.`,
    );
    expect(screen.getByText('Создание объекта')).toBeTruthy();
    expect(
      vi
        .mocked(api)
        .mock.calls.filter(([path]) => path === 'v1/account/publication-quota'),
    ).toHaveLength(1);
  },
);
test('both limits are explained while the saved form remains accessible', async () => {
  quotaSetup(1, 'owner', 3);
  render(<OwnerListings />);
  const panel = await screen.findByRole('region', {
    name: 'Лимит публикации объектов',
  });
  await within(panel).findByText(/дождитесь обновления лимита/);
  expect(
    within(panel).getByText(/приостановите действующее объявление/),
  ).toBeTruthy();
  expect(
    within(panel).getByText(/можно сохранить заполненную форму/),
  ).toBeTruthy();
});
test.each([0, 2, 3, 4])(
  'shows %i monthly publications and the Moscow reset independently of active slots',
  async (used) => {
    quotaSetup(0, 'owner', used);
    render(<OwnerListings />);
    const panel = await screen.findByRole('region', {
      name: 'Лимит публикации объектов',
    });
    await within(panel).findByText(
      `Публикаций за месяц: ${used} из 3. Осталось: ${Math.max(0, 3 - used)}.`,
    );
    expect(
      within(panel).getByText('1 января 2030 г.').getAttribute('datetime'),
    ).toBe('2029-12-31T21:00:00.000Z');
    expect(
      within(panel).queryByText(/Для следующей публикации дождитесь/) !== null,
    ).toBe(used >= 3);
  },
);
test('non-owner has no owner quota panel or request', async () => {
  quotaSetup(0, 'agent');
  render(<OwnerListings />);
  await screen.findByText('Создание объекта');
  expect(
    screen.queryByRole('region', { name: 'Лимит публикации объектов' }),
  ).toBeNull();
  expect(
    vi
      .mocked(api)
      .mock.calls.some(([path]) => path === 'v1/account/publication-quota'),
  ).toBe(false);
});
test('quota failure offers manual refresh without inventing zero capacity', async () => {
  quotaSetup();
  const base = vi.mocked(api).getMockImplementation()!;
  let fail = true;
  vi.mocked(api).mockImplementation(async (path, method, body, options) => {
    if (path === 'v1/account/publication-quota' && fail)
      throw new Error('Unavailable');
    return base(path, method, body, options);
  });
  render(<OwnerListings />);
  await screen.findByText(
    'Не удалось загрузить лимит публикации. Обновите данные.',
  );
  expect(screen.queryByText(/Активных объявлений:/)).toBeNull();
  expect(screen.getByText('Создание объекта')).toBeTruthy();
  fail = false;
  fireEvent.click(
    screen.getByRole('button', { name: 'Обновить лимит публикации' }),
  );
  await screen.findByText('Активных объявлений: 0 из 1. Свободных мест: 1.');
});
test('late quota response after unmount never appears in another account', async () => {
  quotaSetup();
  const base = vi.mocked(api).getMockImplementation()!;
  let resolve!: (value: unknown) => void;
  vi.mocked(api).mockImplementation(async (path, method, body, options) =>
    path === 'v1/account/publication-quota'
      ? new Promise((done) => {
          resolve = done;
        })
      : base(path, method, body, options),
  );
  const previous = render(<OwnerListings />);
  await waitFor(() => expect(resolve).toBeTypeOf('function'));
  previous.unmount();
  quotaSetup(0, 'agent');
  render(<OwnerListings />);
  await screen.findByText('Создание объекта');
  resolve({ applies: true, limit: 1, publishedObjects: 7, remaining: 0 });
  await waitFor(() =>
    expect(screen.queryByText(/Активных объявлений:/)).toBeNull(),
  );
});
test.each(['failed', 'processing'])(
  'a reopened draft with 14 %s photos does not show a ready gallery or an empty cover',
  async (state) => {
    setup();
    const fallback = vi.mocked(api).getMockImplementation()!;
    vi.mocked(api).mockImplementation(async (path, ...args) => {
      if (path === 'v1/listings/' + listing.id && !args[0])
        return { ...listing, title: '' };
      if (path.startsWith('v1/media/listing/'))
        return Array.from({ length: 14 }, (_, i) => ({
          id: 'img-' + i,
          state,
          kind: 'photo',
          variants: {},
        }));
      return fallback(path, ...args);
    });
    render(<OwnerListings />);
    fireEvent.click(await screen.findByRole('button', { name: listing.title }));
    const next = await screen.findByRole('button', { name: 'Далее' });
    expect(screen.queryByRole('button', { name: 'К публикации' })).toBeNull();
    const cover = screen.getByRole('complementary', {
      name: 'Живой предпросмотр',
    });
    expect(
      within(cover).getByText(
        state === 'failed'
          ? /Не удалось обработать/
          : /Обрабатываем фотографии/,
      ),
    ).toBeTruthy();
    expect(screen.queryByText('Здесь появится обложка')).toBeNull();
    expect(screen.getByLabelText('Фото 14/21 — не заполнено')).toBeTruthy();
    fireEvent.click(next);
    const title = screen.getByLabelText('Название');
    expect((document.activeElement as HTMLElement).dataset.listingSection).toBe(
      'photos',
    );
    fireEvent.change(title, { target: { value: 'Квартира с видом на реку' } });
    fireEvent.click(
      screen.getByRole('button', { name: 'Сохранить изменения' }),
    );
    await screen.findByText('Изменения сохранены.');
    await waitFor(() =>
      expect(
        (document.activeElement as HTMLElement).dataset.listingSection,
      ).toBe('photos'),
    );
    expect((document.activeElement as HTMLElement).dataset.listingSection).toBe(
      'photos',
    );
    expect(
      vi.mocked(api).mock.calls.some(([url]) => url.endsWith('/transitions')),
    ).toBe(false);
  },
);
test('full quota keeps draft editing, media and moderation submission enabled', async () => {
  quotaSetup(1);
  render(<OwnerListings />);
  await screen.findByText('Активных объявлений: 1 из 1. Свободных мест: 0.');
  fireEvent.click(await screen.findByRole('button', { name: listing.title }));
  expect(
    (
      (await screen.findByRole('button', {
        name: 'Перейти к предпросмотру',
      })) as HTMLButtonElement
    ).disabled,
  ).toBe(false);
  expect(
    (screen.getByLabelText('Добавить фотографию') as HTMLInputElement).disabled,
  ).toBe(false);
  expect(
    screen.getByRole<HTMLButtonElement>('button', { name: 'К публикации' })
      .disabled,
  ).toBe(false);
  fireEvent.change(screen.getByLabelText('Название'), {
    target: { value: 'Дом у реки' },
  });
  const save = screen.getByRole<HTMLButtonElement>('button', {
    name: 'Сохранить изменения',
  });
  expect(save.disabled).toBe(false);
});

test.each([false, true])(
  'pausing refreshes authoritative quota, lost response: %s',
  async (lostResponse) => {
    quotaSetup(1);
    const base = vi.mocked(api).getMockImplementation()!;
    let pauseAttempted = false;
    vi.mocked(api).mockImplementation(async (path, method, body, options) => {
      if (path === 'v1/listings?limit=20')
        return [{ ...listing, status: 'published' }];
      if (path === `v1/listings/${listing.id}`)
        return { ...listing, status: 'published' };
      if (lostResponse && path.endsWith('/transitions') && !pauseAttempted) {
        pauseAttempted = true;
        throw new Error('Connection lost');
      }
      return base(path, method, body, options);
    });
    render(<OwnerListings />);
    await screen.findByText('Активных объявлений: 1 из 1. Свободных мест: 0.');
    fireEvent.click(screen.getByRole('button', { name: listing.title }));
    await clickPublicationAction('Приостановить');
    if (lostResponse) {
      await screen.findByText('Connection lost');
      await clickPublicationAction('Приостановить');
    }
    await screen.findByText('Размещение приостановлено.');
    const requests = vi
      .mocked(api)
      .mock.calls.filter(([path]) => path.endsWith('/transitions'));
    if (lostResponse) {
      expect(requests).toHaveLength(2);
      expect(requests[1]).toEqual(requests[0]);
    } else {
      expect(requests).toHaveLength(1);
    }
    const monthlyHelp = screen.getByText(
      /Приостановка не уменьшает число публикаций за месяц/,
    );
    expect(monthlyHelp.textContent).toMatch(
      /Повторная\s+публикация тоже учитывается в лимите/,
    );
    expect(monthlyHelp.textContent).toMatch(
      /Календарный месяц\s+считается по московскому времени/,
    );
    expect(
      screen.getByText('Активных объявлений: 1 из 1. Свободных мест: 0.'),
    ).toBeTruthy();
    expect(
      vi
        .mocked(api)
        .mock.calls.filter(([path]) => path === 'v1/account/publication-quota'),
    ).toHaveLength(2);
  },
);
test.each([false, true])(
  'refresh shows the new rejection reason, history initially fails: %s',
  async (failHistory) => {
    setup('moderation');
    const respond = vi.mocked(api).getMockImplementation()!;
    let listingReads = 0;
    let rejectionReads = 0;
    vi.mocked(api).mockImplementation(async (path, ...args) => {
      if (path === `v1/listings/${listing.id}` && ++listingReads > 1)
        return { ...listing, status: 'rejected', version: 4 };
      if (path.endsWith('/history') && listingReads > 1) {
        if (++rejectionReads === 1 && failHistory)
          throw new Error('History unavailable');
        return [
          {
            event: 'moderation.decided',
            after_data: { reason: 'Уточните планировку' },
          },
        ];
      }
      return respond(path, ...args);
    });
    render(<OwnerListings />);
    fireEvent.click(await screen.findByRole('button', { name: listing.title }));
    await screen.findByText('Статус: На модерации');
    fireEvent.click(screen.getByRole('button', { name: 'Обновить состояние' }));
    if (failHistory) {
      await screen.findByText(
        /Статус обновлён. Причину отклонения загрузить не удалось./,
      );
      expect(screen.getByText('Статус: Отклонено')).toBeTruthy();
      fireEvent.click(
        screen.getByRole('button', { name: 'Обновить состояние' }),
      );
    }
    expect(
      await screen.findByText('Причина отклонения: Уточните планировку'),
    ).toBeTruthy();
    expect(screen.getByText('Статус: Отклонено')).toBeTruthy();
    expect(
      screen.getByRole('button', { name: 'Сохранить изменения' }),
    ).toBeTruthy();
  },
);
test('explicit listing-state refresh also reloads quota', async () => {
  quotaSetup();
  render(<OwnerListings />);
  fireEvent.click(await screen.findByRole('button', { name: listing.title }));
  fireEvent.click(
    await screen.findByRole('button', { name: 'Обновить состояние' }),
  );
  await screen.findByText('Состояние обновлено.');
  expect(
    vi
      .mocked(api)
      .mock.calls.filter(([path]) => path === 'v1/account/publication-quota'),
  ).toHaveLength(2);
});

test.each([403, 503])(
  'quota status %i is recoverable and preserves draft access',
  async (status) => {
    quotaSetup();
    const base = vi.mocked(api).getMockImplementation()!;
    vi.mocked(api).mockImplementation(async (path, method, body, options) => {
      if (path === 'v1/account/publication-quota')
        throw new ApiError('Unavailable', status);
      return base(path, method, body, options);
    });
    render(<OwnerListings />);
    await screen.findByText(
      'Не удалось загрузить лимит публикации. Обновите данные.',
    );
    expect(screen.getByText('Создание объекта')).toBeTruthy();
    expect(screen.queryByText(/Активных объявлений:/)).toBeNull();
  },
);
test('expired quota session hides seller controls and asks for login', async () => {
  quotaSetup();
  const base = vi.mocked(api).getMockImplementation()!;
  vi.mocked(api).mockImplementation(async (path, method, body, options) => {
    if (path === 'v1/account/publication-quota')
      throw new ApiError('Войдите в аккаунт, чтобы продолжить.', 401);
    return base(path, method, body, options);
  });
  render(<OwnerListings />);
  await screen.findByText('Войдите в аккаунт, чтобы продолжить.');
  expect(screen.queryByText('Создание объекта')).toBeNull();
  expect(screen.queryByText(/Активных объявлений:/)).toBeNull();
});

test('fresh non-applicable quota hides owner panel after a role change', async () => {
  quotaSetup();
  const base = vi.mocked(api).getMockImplementation()!;
  vi.mocked(api).mockImplementation(async (path, method, body, options) =>
    path === 'v1/account/publication-quota'
      ? { applies: false, limit: null, publishedObjects: null, remaining: null }
      : base(path, method, body, options),
  );
  render(<OwnerListings />);
  await screen.findByText('Создание объекта');
  await waitFor(() =>
    expect(
      screen.queryByRole('region', { name: 'Лимит публикации объектов' }),
    ).toBeNull(),
  );
  expect(screen.queryByText(/Активных объявлений:/)).toBeNull();
});

test('saving a preview preserves focus the user moved to the cabinet menu while waiting', async () => {
  setup();
  render(
    <>
      <button>Меню кабинета</button>
      <OwnerListings />
    </>,
  );
  fireEvent.click(await screen.findByRole('button', { name: listing.title }));
  fireEvent.click(
    await screen.findByRole('button', { name: 'Перейти к предпросмотру' }),
  );
  const save = await screen.findByRole('button', {
    name: 'Сохранить в черновики',
  });
  const original = vi.mocked(api).getMockImplementation()!;
  let release: () => void = () => {};
  const waiting = new Promise<void>((resolve) => {
    release = resolve;
  });
  vi.mocked(api).mockImplementation(async (...args) => {
    if (args[0] === 'v1/listings/' + listing.id && !args[1]) await waiting;
    return original(...args);
  });
  fireEvent.click(save);
  const menu = screen.getByRole('button', { name: 'Меню кабинета' });
  menu.focus();
  await act(async () => {
    release();
  });
  await screen.findByText(/Черновик сохранён. Продолжить заполнение/);
  expect(document.activeElement).toBe(menu);
});

test.each([false, true])(
  'opening a saved listing respects focus while loading, moved to the cabinet menu: %s',
  async (moveToMenu) => {
    setup();
    const respond = vi.mocked(api).getMockImplementation()!;
    let release!: () => void;
    const pending = new Promise<void>((resolve) => {
      release = resolve;
    });
    vi.mocked(api).mockImplementation(async (path, ...args) => {
      if (path === 'v1/listings/' + listing.id) await pending;
      return respond(path, ...args);
    });
    render(
      <>
        <button>Меню кабинета</button>
        <OwnerListings />
      </>,
    );
    const row = await screen.findByRole('button', { name: listing.title });
    row.focus();
    fireEvent.click(row);
    await screen.findByText('Загружаем объявление…');
    const menu = screen.getByRole('button', { name: 'Меню кабинета' });
    if (moveToMenu) menu.focus();
    await act(async () => {
      release();
    });
    const editor = await screen.findByRole('heading', { name: listing.title });
    expect(document.activeElement).toBe(moveToMenu ? menu : editor);
  },
);

test.each(['title', 'cover', 'menu'] as const)(
  'return from a listing opened by %s preserves the inventory and focuses its row',
  async (source) => {
    setup('published', false, 5, 'agent');
    const fallback = vi.mocked(api).getMockImplementation()!;
    const active = {
      ...listing,
      status: 'published',
      cover_photo_id: 'photo-0',
    };
    const firstRows = Array.from({ length: 20 }, (_, index) => ({
      ...active,
      id: `page-${index + 1}`,
      title: `Предложение ${index + 1}`,
    }));
    const firstPage = 'v1/listings?limit=20&status=published';
    const details = `v1/listings/${listing.id}`;
    vi.mocked(api).mockImplementation(async (path, method, body, options) => {
      if (path === firstPage) return source === 'title' ? firstRows : [active];
      if (path === 'v1/listings?limit=20&after=page-20&status=published')
        return [active];
      if (path === details) return active;
      return fallback(path, method, body, options);
    });
    render(<OwnerListings initialStatus="published" />);
    if (source === 'title')
      fireEvent.click(
        await screen.findByRole('button', { name: 'Показать ещё объявления' }),
      );
    const title = await screen.findByRole('button', { name: listing.title });
    const row = title.closest<HTMLElement>('[data-listing-row], tr')!;
    const checkbox = within(row).getByRole('checkbox', {
      name: 'Выбрать: ' + listing.title,
    });
    fireEvent.click(checkbox);
    let top = 220;
    const measure = vi
      .spyOn(row, 'getBoundingClientRect')
      .mockImplementation(() => new DOMRect(0, top, 300, 180));
    const scroll = vi
      .spyOn(window, 'scrollBy')
      .mockImplementation(() => undefined);
    try {
      const opener =
        source === 'title'
          ? title
          : source === 'cover'
            ? within(row).getByRole('button', {
                name: 'Открыть карточку: ' + listing.title,
              })
            : (await openRowActions()).getByRole('button', {
                name: 'Открыть карточку: ' + listing.title,
              });
      opener.focus();
      fireEvent.click(opener);
      const back = await screen.findByRole('button', {
        name: /К списку объявлений/,
      });
      expect(document.activeElement).toBe(
        await screen.findByRole('heading', { name: listing.title, level: 2 }),
      );
      fireEvent.focus(window);
      await waitFor(() =>
        expect(
          vi.mocked(api).mock.calls.filter(([path]) => path === details),
        ).toHaveLength(2),
      );
      if (source !== 'title') top += 300;
      back.focus();
      fireEvent.click(back);
      expect(document.activeElement).toBe(title);
      expect(checkbox).toHaveProperty('checked', true);
      if (source === 'title')
        expect(
          screen.getByRole('button', { name: 'Предложение 1' }),
        ).toBeTruthy();
      expect(
        vi.mocked(api).mock.calls.filter(([path]) => path === firstPage),
      ).toHaveLength(1);
      if (source === 'title') expect(scroll).not.toHaveBeenCalled();
      else
        expect(scroll).toHaveBeenCalledExactlyOnceWith({
          top: 300,
          behavior: 'instant',
        });
    } finally {
      scroll.mockRestore();
      measure.mockRestore();
    }
  },
);

test('return from a directly opened listing focuses the list heading', async () => {
  setup('published', false, 5, 'agent');
  render(<OwnerListings initialListingId={listing.id} />);
  const back = await screen.findByRole('button', {
    name: /К списку объявлений/,
  });
  back.focus();
  fireEvent.click(back);
  expect(document.activeElement).toBe(
    screen.getByRole('heading', { name: 'Список объявлений' }),
  );
});

test.each(['seller', 'legacy'] as const)(
  'activity from a %s row rechecks ownership, leaves the list mounted and returns to the menu trigger',
  async (ownership) => {
    setup('published', false, 5, 'agent');
    const respond = vi.mocked(api).getMockImplementation()!;
    const active = {
      ...listing,
      status: 'published',
      ...(ownership === 'seller' && { seller_id: 'signed-in-agent' }),
    };
    const detailPath = 'v1/listings/' + listing.id;
    const activityPath = 'v1/analytics/listings/' + listing.id;
    let releaseDetails!: () => void;
    const pending = new Promise<void>((resolve) => {
      releaseDetails = resolve;
    });
    vi.mocked(api).mockImplementation(async (path, method, body, options) => {
      if (path === 'v1/auth/me')
        return {
          id: 'signed-in-agent',
          role: 'agent',
          email_verified_at: 'now',
          phone_verified_at: 'now',
        };
      if (path === 'v1/listings?limit=20')
        return [{ ...active, contact_reveals: 0 }];
      if (path === detailPath) {
        if (ownership === 'legacy') await pending;
        return active;
      }
      if (path === activityPath)
        return {
          schemaVersion: 1,
          windowDays: 14,
          daily: [],
          totals: {
            views: 7,
            contactReveals: 0,
            favorites: 0,
            leads: 0,
            messages: 0,
          },
        };
      return respond(path, method, body, options);
    });
    const previousUrl = window.location.href;
    render(<OwnerListings />);
    const title = await screen.findByRole('button', { name: listing.title });
    const menuTrigger = screen.getByRole('button', {
      name: 'Действия: ' + listing.title,
    });
    const menu = await openRowActions();
    const openActivity = menu.getByRole('button', {
      name: 'Статистика объявления: ' + listing.title,
    });
    expect(api).not.toHaveBeenCalledWith(activityPath);
    openActivity.focus();
    fireEvent.click(openActivity);
    if (ownership === 'legacy') {
      await screen.findByText('Проверяем доступ к статистике…');
      expect(screen.queryByRole('dialog')).toBeNull();
      expect(api).not.toHaveBeenCalledWith(activityPath);
      await act(async () => {
        releaseDetails();
      });
    }
    const panel = await screen.findByRole('dialog', {
      name: 'Статистика объявления',
      description: listing.title,
    });
    const close = within(panel).getByRole('button', {
      name: 'Закрыть статистику',
    });
    expect(document.activeElement).toBe(close);
    expect(window.location.href).toBe(previousUrl);
    expect(screen.getByRole('button', { name: listing.title })).toBe(title);
    expect(
      screen.queryByRole('button', { name: /К списку объявлений/ }),
    ).toBeNull();
    expect(api).toHaveBeenCalledWith(detailPath);
    expect(api).not.toHaveBeenCalledWith('v1/media/listing/' + listing.id);
    expect(api).not.toHaveBeenCalledWith(detailPath + '/history');
    expect(getListingContactSettings).not.toHaveBeenCalled();
    await within(panel).findByText('В избранном сейчас');
    expect(
      vi.mocked(api).mock.calls.filter(([path]) => path === activityPath),
    ).toEqual([[activityPath]]);

    fireEvent.click(close);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(menuTrigger);
    fireEvent.click(title);
    await screen.findByRole('button', {
      name: 'Статистика объявления',
      expanded: false,
    });
    expect(
      vi.mocked(api).mock.calls.filter(([path]) => path === activityPath),
    ).toHaveLength(1);
  },
);

test('activity stays unavailable for a colleague and stale ownership is checked again after opening', async () => {
  setup('published', false, 5, 'agency');
  const respond = vi.mocked(api).getMockImplementation()!;
  const detailPath = 'v1/listings/' + listing.id;
  const published = {
    ...listing,
    status: 'published',
    organization_id: 'agency',
  };
  const other = {
    ...published,
    id: 'colleague',
    title: 'Объявление коллеги',
    seller_id: 'another-agent',
  };
  const neverPublished = [
    { ...published, id: 'draft', title: 'Черновик автора', status: 'draft' },
    {
      ...published,
      id: 'pending',
      title: 'Первичная проверка',
      status: 'moderation',
    },
  ].map((row) => ({ ...row, seller_id: 'agency-admin', contact_reveals: 0 }));
  vi.mocked(api).mockImplementation(async (path, method, body, options) => {
    if (path === 'v1/auth/me')
      return {
        id: 'agency-admin',
        role: 'agency',
        email_verified_at: 'now',
        phone_verified_at: 'now',
      };
    if (path === 'v1/listings?limit=20')
      return [
        { ...published, seller_id: 'agency-admin', contact_reveals: 0 },
        { ...other, contact_reveals: 0 },
        ...neverPublished,
      ];
    if (path === detailPath)
      return { ...published, seller_id: 'another-agent' };
    return respond(path, method, body, options);
  });
  render(<OwnerListings />);
  for (const { title } of [other, ...neverPublished]) {
    const otherMenu = await openRowActions(title);
    expect(
      screen.queryByRole('button', { name: 'Открыть статистику: ' + title }),
    ).toBeNull();
    expect(
      otherMenu.queryByRole('button', { name: /^Статистика объявления/ }),
    ).toBeNull();
    fireEvent.click(otherMenu.getByRole('button', { name: 'Закрыть меню' }));
  }
  const ownMenu = await openRowActions();
  fireEvent.click(
    ownMenu.getByRole('button', {
      name: 'Статистика объявления: ' + listing.title,
    }),
  );
  await screen.findByText('Статистика этого объявления недоступна.');
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(screen.getByRole('button', { name: listing.title })).toBeTruthy();
  const updatedMenu = await openRowActions();
  expect(
    updatedMenu.queryByRole('button', { name: /^Статистика объявления/ }),
  ).toBeNull();
  expect(
    vi
      .mocked(api)
      .mock.calls.some(([path]) => path.startsWith('v1/analytics/listings/')),
  ).toBe(false);
});

test('direct card activity returns focus and closes immediately when another account signs in', async () => {
  setup('published', false, 5, 'agent');
  const fallback = vi.mocked(api).getMockImplementation()!;
  const row = { ...listing, status: 'published', seller_id: 'signed-in-agent' };
  let switched = false;
  vi.mocked(api).mockImplementation(async (path, ...args) => {
    if (path === 'v1/auth/me')
      return {
        id: switched ? 'different-agent' : row.seller_id,
        role: 'agent',
        email_verified_at: 'now',
        phone_verified_at: 'now',
      };
    if (path === 'v1/listings?limit=20') return switched ? [] : [row];
    if (path === 'v1/listings/' + row.id)
      return { ...row, title: 'Актуальное название' };
    if (path === 'v1/analytics/listings/' + row.id)
      return {
        schemaVersion: 1,
        windowDays: 14,
        daily: [],
        totals: {
          views: 7,
          contactReveals: 0,
          favorites: 0,
          leads: 0,
          messages: 0,
        },
      };
    return fallback(path, ...args);
  });
  render(<OwnerListings />);
  const direct = await screen.findByRole('button', {
    name: 'Открыть статистику: ' + row.title,
  });
  direct.focus();
  fireEvent.click(direct);
  const dialog = await screen.findByRole('dialog', {
    name: 'Статистика объявления',
    description: 'Актуальное название',
  });
  fireEvent(dialog, new Event('cancel', { cancelable: true }));
  expect(document.activeElement).toBe(direct);
  fireEvent.click(direct);
  await screen.findByText('В избранном сейчас');
  expect(document.body.style.overflow).toBe('hidden');
  switched = true;
  fireEvent(window, new Event('raui-session-changed'));
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(document.body.style.overflow).not.toBe('hidden');
  expect(screen.queryByText('Актуальное название')).toBeNull();
  await waitFor(() =>
    expect(
      vi.mocked(api).mock.calls.filter(([path]) => path === 'v1/auth/me'),
    ).toHaveLength(2),
  );
  expect(screen.queryByText(row.title)).toBeNull();
});

test.each(['focus', 'escape', 'session', 'mismatched-id'] as const)(
  'drops a delayed ownership response after %s without requesting activity',
  async (reason) => {
    setup('published', false, 5, 'agent');
    const fallback = vi.mocked(api).getMockImplementation()!;
    const row = {
      ...listing,
      status: 'published',
      seller_id: 'signed-in-agent',
    };
    let release!: () => void;
    const pending = new Promise<void>((resolve) => {
      release = resolve;
    });
    let switched = false;
    vi.mocked(api).mockImplementation(async (path, ...args) => {
      if (path === 'v1/auth/me')
        return {
          id: switched ? 'different-agent' : row.seller_id,
          role: 'agent',
          email_verified_at: 'now',
          phone_verified_at: 'now',
        };
      if (path === 'v1/listings?limit=20') return switched ? [] : [row];
      if (path === 'v1/listings/' + row.id) {
        await pending;
        return reason === 'mismatched-id' ? { ...row, id: 'different' } : row;
      }
      return fallback(path, ...args);
    });
    render(
      <>
        <button>Меню кабинета</button>
        <OwnerListings />
      </>,
    );
    const menu = await openRowActions();
    fireEvent.click(
      menu.getByRole('button', {
        name: 'Статистика объявления: ' + listing.title,
      }),
    );
    await screen.findByText('Проверяем доступ к статистике…');
    const external = screen.getByRole('button', { name: 'Меню кабинета' });
    if (reason === 'focus') external.focus();
    if (reason === 'escape') fireEvent.keyDown(document, { key: 'Escape' });
    if (reason === 'session') {
      switched = true;
      fireEvent(
        window,
        new StorageEvent('storage', { key: feedbackIdentityEvent }),
      );
    }
    await act(async () => {
      release();
    });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.queryByText('Проверяем доступ к статистике…')).toBeNull();
    expect(api).not.toHaveBeenCalledWith('v1/analytics/listings/' + row.id);
    if (reason === 'focus') expect(document.activeElement).toBe(external);
    if (reason === 'session')
      expect(screen.queryByText(listing.title)).toBeNull();
    if (reason === 'mismatched-id')
      expect(
        screen.getByText('Статистика этого объявления недоступна.'),
      ).toBeTruthy();
  },
);

test.each(['owned', 'unproved'] as const)(
  'direct %s listing never requests activity before opening it',
  async (access) => {
    setup('published', false, 5, 'agent');
    const respond = vi.mocked(api).getMockImplementation()!;
    vi.mocked(api).mockImplementation(async (path, method, body, options) => {
      if (path === 'v1/auth/me')
        return {
          id: 'signed-in-agent',
          role: 'agent',
          email_verified_at: 'now',
          phone_verified_at: 'now',
        };
      if (path === 'v1/listings?limit=20') return [];
      if (path === 'v1/listings/' + listing.id)
        return {
          ...listing,
          status: 'published',
          contact_reveals: 0,
          ...(access === 'owned' && { seller_id: 'signed-in-agent' }),
        };
      return respond(path, method, body, options);
    });
    render(<OwnerListings initialListingId={listing.id} />);
    await screen.findByRole('heading', { name: listing.title, level: 2 });
    const toggle = screen.queryByRole('button', {
      name: 'Статистика объявления',
      expanded: false,
    });
    if (access === 'owned') expect(toggle).toBeTruthy();
    else expect(toggle).toBeNull();
    expect(
      vi
        .mocked(api)
        .mock.calls.some(([path]) => path.startsWith('v1/analytics/listings/')),
    ).toBe(false);
  },
);

test('external media clears only one link in a versioned listing edit', async () => {
  setup();
  const fallback = vi.mocked(api).getMockImplementation()!;
  const path = 'v1/listings/' + listing.id;
  const media = {
    videoUrl: 'https://video.example/flat',
    virtualTourUrl: 'https://tour.example/flat',
  };
  vi.mocked(api).mockImplementation(async (url, method, ...args) => {
    if (url === path && !method) return { ...listing, externalMedia: media };
    if (url === path && method === 'PATCH')
      return {
        ...listing,
        version: 4,
        externalMedia: { virtualTourUrl: media.virtualTourUrl },
      };
    return fallback(url, method, ...args);
  });
  render(<OwnerListings />);
  fireEvent.click(await screen.findByRole('button', { name: listing.title }));
  const video =
    await screen.findByLabelText<HTMLInputElement>('Ссылка на видео');
  expect(video.value).toBe(media.videoUrl);
  fireEvent.change(video, { target: { value: 'http://video.example/flat' } });
  fireEvent.submit(video.form!);
  expect(screen.getByRole('alert').textContent).toContain('HTTPS');
  fireEvent.change(video, { target: { value: '' } });
  fireEvent.click(screen.getByRole('button', { name: 'Сохранить изменения' }));
  await screen.findByText('Изменения сохранены.');
  expect(api).toHaveBeenCalledWith(
    path,
    'PATCH',
    expect.objectContaining({ version: 3, externalMedia: { videoUrl: null } }),
  );
  expect(
    screen.getByLabelText<HTMLInputElement>('Ссылка на 3D-тур').value,
  ).toBe(media.virtualTourUrl);
});
