import { afterEach, expect, test, vi } from 'vitest';
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import NewListing from './new-listing';
import OwnerListings from './owner-listings';
import { api } from '../lib/client';
vi.mock('../lib/client', () => ({ api: vi.fn() }));
afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});
function setup(fail = false) {
  let failed = false;
  vi.mocked(api).mockImplementation(async (path, method) => {
    if (path === 'v1/organizations')
      return [
        {
          id: 'agency-1',
          name: 'Город',
          kind: 'agency',
          active: true,
          membership_active: true,
        },
        {
          id: 'agency-2',
          name: 'Архивное агентство',
          kind: 'agency',
          active: true,
          membership_active: false,
        },
      ];
    if (path === 'v1/categories')
      return [
        { code: 'apartment', name: 'Квартира' },
        { code: 'land', name: 'Участок' },
      ];
    if (path.endsWith('/attributes'))
      return [
        {
          code: 'area',
          name: 'Площадь',
          kind: 'number',
          required: true,
          options: [],
        },
      ];
    if (path === 'v1/properties' && method === 'POST')
      return { id: 'property-1' };
    if (path === 'v1/listings' && method === 'POST') {
      if (fail && !failed) {
        failed = true;
        throw new Error('Недоступно');
      }
      return { id: 'listing-1' };
    }
    throw new Error(path);
  });
}
async function fill(deal = 'sale', agency?: string) {
  await screen.findByRole('option', { name: 'Квартира' });
  if (agency) {
    await screen.findByRole('option', { name: 'Город' });
    expect(
      screen.queryByRole('option', { name: 'Архивное агентство' }),
    ).toBeNull();
    fireEvent.change(screen.getByLabelText('От чьего имени'), {
      target: { value: agency },
    });
  }
  fireEvent.change(screen.getByLabelText('Категория'), {
    target: { value: 'apartment' },
  });
  fireEvent.change(screen.getByLabelText('Сделка'), {
    target: { value: deal },
  });
  await screen.findByLabelText('Площадь *');
  const next = () =>
    fireEvent.click(screen.getByRole('button', { name: 'Далее' }));
  next();
  for (const [label, value] of [
    ['Адрес', 'Москва, улица 1'],
    ['Населённый пункт', 'Москва'],
    ['Долгота', '0'],
    ['Широта', '0'],
  ] as const)
    fireEvent.change(screen.getByLabelText(label), { target: { value } });
  next();
  fireEvent.change(screen.getByLabelText('Площадь *'), {
    target: { value: '40' },
  });
  next();
  for (const [label, value] of [
    ['Заголовок', 'Квартира рядом с парком'],
    [
      deal === 'long_rent'
        ? 'Цена, ₽ в месяц'
        : deal === 'short_rent'
          ? 'Цена, ₽ за сутки'
          : 'Цена, ₽',
      deal === 'long_rent'
        ? '50000'
        : deal === 'short_rent'
          ? '5000'
          : '5000000',
    ],
  ] as const)
    fireEvent.change(screen.getByLabelText(label), { target: { value } });
}

const owner = {
  role: 'owner',
  email_verified_at: 'verified',
  phone_verified_at: 'verified',
};
const quotaPath = 'v1/account/publication-quota';
const monthlyBlock =
  /недоступна до начала следующего месяца по московскому времени/;
const activeBlock =
  /Приостановите действующее объявление перед новой публикацией/;
const quotaPanel = () =>
  within(screen.getByRole('region', { name: 'Лимит публикации объектов' }));

for (const monthlyRemaining of [2, 0]) {
  test(`pausing an active listing with ${monthlyRemaining} publications left this month`, async () => {
    const listing = {
      id: 'offer',
      title: 'Квартира',
      version: 1,
      status: 'published',
      deal_type: 'sale',
      description: '',
      price: '5000000',
    };
    let quota = {
      applies: true,
      limit: 1,
      publishedObjects: 1,
      remaining: 0,
      monthlyRemaining,
    };
    vi.mocked(api).mockImplementation(async (path, method, body) => {
      if (path === 'v1/auth/me') return owner;
      if (path === quotaPath) return quota;
      if (path === 'v1/listings?limit=20') return [listing];
      if (path === 'v1/listings/offer') return listing;
      if (path === 'v1/listings/offer/transitions' && method === 'POST') {
        expect(body).toEqual({ version: 1, status: 'paused' });
        quota = {
          ...quota,
          publishedObjects: 0,
          remaining: monthlyRemaining ? 1 : 0,
        };
        return { ...listing, status: 'paused', version: 2 };
      }
      return [];
    });
    render(<OwnerListings />);
    await screen.findByText('Активных объявлений: 1 из 1.');
    const panel = quotaPanel();
    expect(panel.queryByText(/Свободных мест/)).toBeNull();
    expect(
      panel.getByText(monthlyRemaining ? activeBlock : monthlyBlock),
    ).toBeTruthy();
    if (!monthlyRemaining)
      expect(panel.getByText(/также потребуется приостановить/)).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: listing.title }));
    fireEvent.click(
      await screen.findByRole('button', { name: 'Приостановить' }),
    );
    await screen.findByText('Размещение приостановлено.');
    expect(panel.getByText(/Активных объявлений: 0 из 1/)).toBeTruthy();
    expect(panel.queryByText(activeBlock)).toBeNull();
    expect(panel.queryByText(/также потребуется приостановить/)).toBeNull();
    if (monthlyRemaining) {
      expect(panel.getByText(/Свободных мест: 1/)).toBeTruthy();
      expect(panel.queryByText(monthlyBlock)).toBeNull();
    } else {
      expect(panel.queryByText(/Свободных мест/)).toBeNull();
      expect(panel.getByText(monthlyBlock)).toBeTruthy();
    }
  });
}

test('refreshes a stale quota on a 409 and clears the form warning when the month changes', async () => {
  setup();
  const create = vi.mocked(api).getMockImplementation()!;
  let quota = {
    applies: true,
    limit: 1,
    publishedObjects: 0,
    remaining: 1,
    monthlyRemaining: 1,
  };
  vi.mocked(api).mockImplementation(async (path, method, ...args) => {
    if (path === 'v1/auth/me') return owner;
    if (path === quotaPath) return quota;
    if (path === 'v1/listings?limit=20') return [];
    if (path === 'v1/properties' && method === 'POST') {
      quota = { ...quota, remaining: 0, monthlyRemaining: 0 };
      throw Object.assign(new Error('Лимит исчерпан.'), {
        name: 'PublicationQuotaError',
      });
    }
    return create(path, method, ...args);
  });
  render(<OwnerListings />);
  await screen.findByText(/Свободных мест: 1/);
  await fill();
  fireEvent.click(screen.getByRole('button', { name: 'Сохранить черновик' }));
  const panel = quotaPanel();
  await panel.findByText(monthlyBlock);
  expect(panel.queryByText(/Свободных мест/)).toBeNull();
  expect(screen.getByRole('alert').textContent).toMatch(monthlyBlock);
  quota = { ...quota, remaining: 1, monthlyRemaining: 3 };
  fireEvent.click(
    panel.getByRole('button', { name: 'Обновить лимит публикации' }),
  );
  await panel.findByText(/Свободных мест: 1/);
  expect(screen.queryByRole('alert')).toBeNull();
  expect(screen.queryByText(monthlyBlock)).toBeNull();
  expect((screen.getByLabelText('Заголовок') as HTMLInputElement).value).toBe(
    'Квартира рядом с парком',
  );
});

test('creates the property for the selected active agency', async () => {
  setup();
  const created = vi.fn();
  render(<NewListing onCreated={created} sellerRole="agency" />);
  const steps = screen.getByRole('list', { name: 'Шаги создания объявления' });
  expect(steps.tagName).toBe('OL');
  expect(Array.from(steps.children, (step) => step.textContent)).toEqual([
    'Сделка',
    'Расположение',
    'Характеристики',
    'Цена и описание',
  ]);
  await fill('sale', 'agency-1');
  expect(steps.querySelector('[aria-current="step"]')?.textContent).toBe(
    'Цена и описание',
  );
  fireEvent.click(screen.getByRole('button', { name: 'Сохранить черновик' }));
  await waitFor(() => expect(created).toHaveBeenCalledWith('listing-1'));
  expect(api).toHaveBeenCalledWith(
    'v1/properties',
    'POST',
    expect.objectContaining({ organizationId: 'agency-1' }),
    expect.any(Object),
  );
});
test('long rental offers use rent-specific terms when saving a draft', async () => {
  setup();
  const created = vi.fn();
  render(<NewListing onCreated={created} />);
  await fill('long_rent');
  expect(screen.queryByLabelText('Возможен торг')).toBeNull();
  fireEvent.change(screen.getByLabelText('Залог, ₽'), {
    target: { value: '10000' },
  });
  fireEvent.click(screen.getByLabelText('Коммунальные платежи включены'));
  fireEvent.click(screen.getByRole('button', { name: 'Сохранить черновик' }));
  await waitFor(() => expect(created).toHaveBeenCalledWith('listing-1'));
  expect(api).toHaveBeenCalledWith(
    'v1/listings',
    'POST',
    expect.objectContaining({
      dealType: 'long_rent',
      terms: { deposit: 10000, utilitiesIncluded: true },
    }),
    expect.any(Object),
  );
});
test('short rental drafts save guest capacity and the minimum stay', async () => {
  setup();
  const created = vi.fn();
  render(<NewListing onCreated={created} />);
  await fill('short_rent');
  fireEvent.change(screen.getByLabelText('Максимум гостей'), {
    target: { value: '4' },
  });
  fireEvent.change(screen.getByLabelText('Минимум ночей'), {
    target: { value: '2' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Сохранить черновик' }));
  await waitFor(() => expect(created).toHaveBeenCalledWith('listing-1'));
  expect(api).toHaveBeenCalledWith(
    'v1/listings',
    'POST',
    expect.objectContaining({
      dealType: 'short_rent',
      terms: { guestCapacity: 4, minimumNights: 2 },
    }),
    expect.any(Object),
  );
});
test('creates a draft with explicit region and zero coordinates', async () => {
  setup();
  const created = vi.fn();
  render(<NewListing onCreated={created} />);
  await fill();
  fireEvent.click(screen.getByRole('button', { name: 'Сохранить черновик' }));
  await waitFor(() => expect(created).toHaveBeenCalledWith('listing-1'));
  expect(api).toHaveBeenCalledWith(
    'v1/properties',
    'POST',
    expect.objectContaining({
      address: expect.objectContaining({
        regionCode: 'moscow',
        longitude: 0,
        latitude: 0,
      }),
      attributes: { area: 40 },
    }),
    expect.objectContaining({ idempotencyKey: expect.any(String) }),
  );
});
test('retains created property and retries identical listing request without duplicate property', async () => {
  setup(true);
  const created = vi.fn();
  render(<NewListing onCreated={created} />);
  await fill();
  fireEvent.click(screen.getByRole('button', { name: 'Сохранить черновик' }));
  await screen.findByRole('alert');
  expect(
    (screen.getByLabelText('Заголовок') as HTMLInputElement).closest('fieldset')
      ?.disabled,
  ).toBe(true);
  fireEvent.click(screen.getByRole('button', { name: 'Повторить сохранение' }));
  await waitFor(() => expect(created).toHaveBeenCalledWith('listing-1'));
  const calls = vi.mocked(api).mock.calls;
  expect(calls.filter(([path]) => path === 'v1/properties')).toHaveLength(1);
  const listingCalls = calls.filter(([path]) => path === 'v1/listings');
  expect(listingCalls[0]).toEqual(listingCalls[1]);
});
test('changing category clears category-specific values', async () => {
  setup();
  render(<NewListing onCreated={() => {}} />);
  await fill();
  for (let step = 0; step < 3; step++)
    fireEvent.click(screen.getByRole('button', { name: 'Назад' }));
  fireEvent.change(screen.getByLabelText('Категория'), {
    target: { value: 'land' },
  });
  await waitFor(() =>
    expect((screen.getByLabelText('Площадь *') as HTMLInputElement).value).toBe(
      '',
    ),
  );
});

test('ignores late definitions from a previous category', async () => {
  let release: ((value: unknown) => void) | undefined;
  vi.mocked(api).mockImplementation(async (path) => {
    if (path === 'v1/categories')
      return [
        { code: 'apartment', name: 'Квартира' },
        { code: 'land', name: 'Участок' },
      ];
    if (path === 'v1/categories/apartment/attributes')
      return new Promise((resolve) => {
        release = resolve;
      });
    return [
      {
        code: 'area',
        name: 'Площадь участка',
        kind: 'number',
        required: true,
        options: [],
      },
    ];
  });
  render(<NewListing onCreated={() => {}} />);
  await screen.findByRole('option', { name: 'Квартира' });
  fireEvent.change(screen.getByLabelText('Категория'), {
    target: { value: 'apartment' },
  });
  fireEvent.change(screen.getByLabelText('Категория'), {
    target: { value: 'land' },
  });
  await screen.findByLabelText('Площадь участка *');
  release?.([
    {
      code: 'rooms',
      name: 'Комнаты квартиры',
      kind: 'number',
      required: true,
      options: [],
    },
  ]);
  await waitFor(() =>
    expect(screen.queryByLabelText('Комнаты квартиры *')).toBeNull(),
  );
  expect(screen.getByLabelText('Площадь участка *')).toBeTruthy();
});

test('completed creation cannot resubmit and explicit reset creates a new attempt', async () => {
  setup();
  const created = vi.fn();
  render(<NewListing onCreated={created} />);
  await fill();
  fireEvent.click(screen.getByRole('button', { name: 'Сохранить черновик' }));
  await screen.findByRole('status');
  fireEvent.submit(screen.getByLabelText('Заголовок').closest('form')!);
  expect(created).toHaveBeenCalledTimes(1);
  fireEvent.click(
    screen.getByRole('button', { name: 'Создать ещё объявление' }),
  );
  await fill();
  fireEvent.click(screen.getByRole('button', { name: 'Сохранить черновик' }));
  await waitFor(() => expect(created).toHaveBeenCalledTimes(2));
  const properties = vi
    .mocked(api)
    .mock.calls.filter(([path]) => path === 'v1/properties');
  expect(properties).toHaveLength(2);
  expect(properties[0]?.[3]).not.toEqual(properties[1]?.[3]);
});
test('parent disabled state prevents new requests', async () => {
  setup();
  render(<NewListing disabled onCreated={() => {}} />);
  await screen.findByRole('option', { name: 'Квартира' });
  expect(
    (screen.getByLabelText('Категория') as HTMLSelectElement).closest(
      'fieldset',
    )?.disabled,
  ).toBe(true);
});
test('unmount during property creation does not create a listing or notify parent', async () => {
  setup();
  const created = vi.fn();
  const view = render(<NewListing onCreated={created} />);
  await fill();
  let release: ((value: unknown) => void) | undefined;
  vi.mocked(api).mockImplementation(
    async () =>
      new Promise((resolve) => {
        release = resolve;
      }),
  );
  fireEvent.click(screen.getByRole('button', { name: 'Сохранить черновик' }));
  view.unmount();
  await act(async () => {
    release?.({ id: 'property-1' });
  });
  expect(created).not.toHaveBeenCalled();
  expect(
    vi.mocked(api).mock.calls.filter(([path]) => path === 'v1/listings'),
  ).toHaveLength(0);
});

test('parent disabling while property request is pending pauses before listing creation', async () => {
  setup();
  const created = vi.fn();
  const view = render(<NewListing onCreated={created} />);
  await fill();
  let release: ((value: unknown) => void) | undefined;
  vi.mocked(api).mockImplementation(async (path) =>
    path === 'v1/properties'
      ? new Promise((resolve) => {
          release = resolve;
        })
      : { id: 'listing-1' },
  );
  fireEvent.click(screen.getByRole('button', { name: 'Сохранить черновик' }));
  view.rerender(<NewListing disabled onCreated={created} />);
  await act(async () => {
    release?.({ id: 'property-1' });
  });
  expect(created).not.toHaveBeenCalled();
  expect(
    vi.mocked(api).mock.calls.filter(([path]) => path === 'v1/listings'),
  ).toHaveLength(0);
  view.rerender(<NewListing onCreated={created} />);
  fireEvent.click(screen.getByRole('button', { name: 'Повторить сохранение' }));
  await waitFor(() => expect(created).toHaveBeenCalledWith('listing-1'));
});

test('reports busy until the final listing request settles', async () => {
  setup();
  const created = vi.fn();
  const busy = vi.fn();
  render(<NewListing onCreated={created} onBusyChange={busy} />);
  await fill();
  let release: ((value: unknown) => void) | undefined;
  vi.mocked(api).mockImplementation(async (path) =>
    path === 'v1/properties'
      ? { id: 'property-1' }
      : new Promise((resolve) => {
          release = resolve;
        }),
  );
  fireEvent.click(screen.getByRole('button', { name: 'Сохранить черновик' }));
  await waitFor(() => expect(release).toBeDefined());
  expect(busy.mock.calls).toEqual([[true]]);
  await act(async () => {
    release?.({ id: 'listing-1' });
  });
  expect(created).toHaveBeenCalledWith('listing-1');
  expect(busy.mock.calls).toEqual([[true], [false]]);
});
