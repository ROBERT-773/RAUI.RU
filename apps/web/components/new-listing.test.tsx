import { afterEach, expect, onTestFinished, test, vi } from 'vitest';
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
import { readLocalListingDrafts } from '../lib/local-listing-draft';
import { nearbyMetroStations } from '../lib/nearby-metro';
import { recordStatisticsGoal } from '../lib/metrika';
vi.mock('../lib/metrika', () => ({ recordStatisticsGoal: vi.fn() }));
const map = vi.hoisted(() => ({ simulateSelection: false }));
vi.mock('./listing-location-map', async (original) => {
  const { ListingPointPicker } =
    await original<typeof import('./listing-location-map')>();
  return {
    ListingPointPicker: (props: Parameters<typeof ListingPointPicker>[0]) =>
      map.simulateSelection ? (
        <button
          type="button"
          onClick={() =>
            props.onConfirm({ latitude: 55.9501, longitude: 37.4948 })
          }
        >
          Подтвердить точку на карте
        </button>
      ) : (
        <ListingPointPicker {...props} />
      ),
  };
});
import OwnerListings from './owner-listings';
import { api, ApiError, ListingDraftLimitError } from '../lib/client';
vi.mock('../lib/client', async (original) => ({
  ...(await original<typeof import('../lib/client')>()),
  api: vi.fn(),
}));
afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.restoreAllMocks();
  vi.resetAllMocks();
  map.simulateSelection = false;
});
async function advanceStep(
  button = screen.getByRole('button', { name: /^(Указать адрес|Далее)/ }),
) {
  await act(async () => {
    fireEvent.click(button);
  });
}

function setupListingEndpoints(fail: boolean | ApiError) {
  let failed = false;
  vi.mocked(api).mockImplementation(async (path, method) => {
    if (path.startsWith('v1/account/listing-drafts/page?'))
      return { items: [], next: null };
    if (path.startsWith('v1/geo/geocode?'))
      return [
        {
          formatted: 'Москва, улица 1',
          locality: 'Москва',
          regionCode: 'moscow',
          longitude: 37.6,
          latitude: 55.7,
        },
        {
          formatted: 'Тула, улица 1',
          locality: 'Тула',
          regionCode: 'tula',
          longitude: 37.6,
          latitude: 54.2,
        },
      ];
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
        { code: 'commercial', name: 'Коммерческая недвижимость' },
      ];
    if (path === 'v1/categories/commercial/attributes')
      return [
        {
          code: 'commercial_property_type',
          name: 'Тип коммерческого помещения',
          kind: 'enum',
          required: true,
          options: ['Офис', 'Склад', 'Коммерческая земля'],
        },
        {
          code: 'area',
          name: 'Площадь',
          kind: 'number',
          required: true,
          options: [],
        },
        {
          code: 'floor',
          name: 'Этаж',
          kind: 'number',
          required: false,
          options: [],
        },
        {
          code: 'floors',
          name: 'Этажей',
          kind: 'number',
          required: false,
          options: [],
        },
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
        {
          code: 'floor',
          name: 'Этаж',
          kind: 'number',
          required: false,
          options: [],
        },
        {
          code: 'floors',
          name: 'Этажей',
          kind: 'number',
          required: false,
          options: [],
        },
      ];
    if (path === 'v1/listings' && method === 'POST') {
      if (fail && !failed) {
        failed = true;
        throw fail instanceof ApiError ? fail : new Error('Недоступно');
      }
      return { id: 'listing-1' };
    }
    throw new Error(path);
  });
}
function setup(failFirstListing: boolean | ApiError = false) {
  setupListingEndpoints(failFirstListing);
  const fallback = vi.mocked(api).getMockImplementation()!;
  const drafts = new Map<
    string,
    {
      id: string;
      version: number;
      updated_at?: string;
      form: Record<string, unknown>;
    }
  >();
  vi.mocked(api).mockImplementation(async (path, method, body, options) => {
    if (path.startsWith('v1/account/listing-drafts/page?')) {
      const params = new URLSearchParams(path.split('?')[1]);
      const start = Number(params.get('after') ?? 0);
      const q = params.get('q')?.toLowerCase(),
        deal = params.get('deal'),
        status = params.get('status');
      const rows = [...drafts.values()].filter(({ id, form }) => {
        return (
          (!status || status === 'draft') &&
          (!deal ||
            (deal === 'sale'
              ? form.deal === 'sale'
              : /rent$/.test(String(form.deal)))) &&
          (!q ||
            id.toLowerCase() === q ||
            [form.title, form.address, form.locality].some((x) =>
              String(x).toLowerCase().includes(q),
            ))
        );
      });
      return {
        items: rows.slice(start, start + 20),
        next: rows.length > start + 20 ? String(start + 20) : null,
      };
    }
    if (
      path.startsWith('v1/account/listing-drafts/') &&
      (!method || method === 'GET')
    ) {
      const record = drafts.get(path.split('/').at(-1)!);
      if (!record) throw new ApiError('Not found', 404);
      return record;
    }
    if (path.startsWith('v1/account/listing-drafts/') && method === 'DELETE') {
      const id = path.split('/').at(-1)!;
      if (drafts.get(id)?.version !== (body as { version: number }).version)
        throw new ApiError('Conflict', 409);
      drafts.delete(id);
      return;
    }
    if (path.startsWith('v1/account/listing-drafts/') && method === 'PUT') {
      const id = path.split('/').at(-1)!;
      const { version, form } = body as {
        version: number;
        form: Record<string, unknown>;
      };
      const existing = drafts.get(id);
      if (
        existing &&
        (existing.version === version || existing.version === version + 1) &&
        JSON.stringify(existing.form) === JSON.stringify(form)
      )
        return existing;
      if ((existing?.version ?? 0) !== version)
        throw new ApiError('Conflict', 409);
      const row = { id, version: version + 1, form };
      drafts.set(id, row);
      return row;
    }
    return fallback(path, method, body, options);
  });
  return drafts;
}

async function chooseApartment(deal = 'Продать') {
  if (deal.startsWith('Сдать')) {
    const rent = screen.queryByRole('button', { name: 'Сдать' });
    if (rent) fireEvent.click(rent);
  }
  const dealOption = screen.queryByRole('button', { name: deal });
  if (dealOption) fireEvent.click(dealOption);
  if (!screen.queryByRole('button', { name: 'Изменить тип недвижимости' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Квартира' }));
}

function enterApartmentFloors() {
  fireEvent.change(screen.getByLabelText('Этаж *'), { target: { value: '5' } });
  fireEvent.change(screen.getByLabelText('Этажей *'), {
    target: { value: '12' },
  });
}

test('requires a deal and the apartment market type before showing the address action', async () => {
  const drafts = setup();
  const respond = vi.mocked(api).getMockImplementation()!;
  vi.mocked(api).mockImplementation(async (path, ...args) =>
    path === 'v1/categories'
      ? [
          { code: 'apartment', name: 'Квартира' },
          { code: 'secondary', name: 'Вторичное жильё' },
          { code: 'new_build', name: 'Новостройка' },
          { code: 'house', name: 'Дом' },
        ]
      : respond(path, ...args),
  );
  render(<NewListing onCreated={vi.fn()} sellerRole="owner" />);
  expect(
    screen
      .getByRole('button', { name: 'Продать' })
      .getAttribute('aria-pressed'),
  ).toBe('false');
  expect(screen.getByText('Шаг 1 из 5')).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Квартира' })).toBeNull();
  await chooseApartment();
  expect(screen.queryByRole('button', { name: 'Дом' })).toBeNull();
  expect(
    screen.queryByRole('button', { name: /^(Указать адрес|Далее)/ }),
  ).toBeNull();
  expect(screen.getByRole('button', { name: 'Новостройка' })).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Вторичное жильё' }));
  expect(screen.getByText('Шаг 2 из 5')).toBeTruthy();
  const next = screen.getByRole<HTMLButtonElement>('button', {
    name: 'Указать адрес',
  });
  await waitFor(() => expect(next.disabled).toBe(false));
  expect(screen.queryByRole('textbox', { name: 'Адрес' })).toBeNull();
  const draft = screen.getByRole('button', { name: 'Сохранить в черновики' });
  expect(
    next.compareDocumentPosition(draft) & Node.DOCUMENT_POSITION_FOLLOWING,
  ).toBeTruthy();
  await advanceStep(next);
  expect(screen.getByText('Шаг 3 из 5')).toBeTruthy();
  const address = screen.getByRole<HTMLInputElement>('textbox', {
    name: 'Адрес',
  });
  expect(address.value).toBe('');
  expect(address.disabled).toBe(false);
  const map = screen.getByRole('group', { name: 'Выберите дом на карте' });
  expect(
    address.compareDocumentPosition(map) & Node.DOCUMENT_POSITION_FOLLOWING,
  ).toBeTruthy();
  fireEvent.change(address, { target: { value: 'Тверская, 1' } });
  expect(address.value).toBe('Тверская, 1');
  expect(screen.getByRole('group', { name: 'Выберите дом на карте' })).toBe(
    map,
  );
  expect([...drafts.values()]).toMatchObject([
    { form: { deal: 'sale', category: 'secondary', step: 1 } },
  ]);
});

test.each(['saved', 'changed choice', 'conflict', 'lost response'] as const)(
  'one address click waits for the in-flight draft write: %s',
  async (backgroundOutcome) => {
    const drafts = setup();
    const respond = vi.mocked(api).getMockImplementation()!;
    let finishBackground!: () => void;
    const backgroundReply = new Promise<void>((resolve) => {
      finishBackground = resolve;
    });
    const writes: {
      path: string;
      version: number;
      step: number;
      deal: string;
      category: string;
    }[] = [];
    const changedChoice = backgroundOutcome === 'changed choice';
    vi.mocked(api).mockImplementation(async (path, method, body, options) => {
      if (path === 'v1/categories')
        return [
          { code: 'apartment', name: 'Квартира' },
          { code: 'secondary', name: 'Вторичное жильё' },
          { code: 'new_build', name: 'Новостройка' },
        ];
      if (path.startsWith('v1/account/listing-drafts/') && method === 'PUT') {
        const { version, form } = body as {
          version: number;
          form: { step: number; deal: string; category: string };
        };
        const { step, deal, category } = form;
        writes.push({ path, version, step, deal, category });
        if (writes.length === 1) {
          await backgroundReply;
          if (backgroundOutcome === 'conflict')
            throw new ApiError('Conflict', 409);
          if (backgroundOutcome === 'lost response') {
            await respond(path, method, body, options);
            throw new Error('Connection interrupted after saving');
          }
        }
      }
      return respond(path, method, body, options);
    });

    render(
      <NewListing
        accountUserId="owner-address-autosave"
        sellerRole="owner"
        onCreated={vi.fn()}
      />,
    );
    await chooseApartment();
    fireEvent.click(
      screen.getByRole('button', {
        name: changedChoice ? 'Новостройка' : 'Вторичное жильё',
      }),
    );
    await waitFor(() => expect(writes).toHaveLength(1), { timeout: 3000 });
    expect(writes[0]).toMatchObject({
      version: 0,
      step: 0,
      deal: 'sale',
      category: changedChoice ? 'new_build' : 'secondary',
    });

    if (changedChoice) {
      fireEvent.click(
        screen.getByRole('button', { name: 'Изменить тип недвижимости' }),
      );
      fireEvent.click(screen.getByRole('button', { name: 'Квартира' }));
      fireEvent.click(screen.getByRole('button', { name: 'Вторичное жильё' }));
    }
    const next = screen.getByRole<HTMLButtonElement>('button', {
      name: 'Указать адрес',
    });
    if (changedChoice) await waitFor(() => expect(next.disabled).toBe(false));
    await advanceStep(next);
    if (changedChoice) fireEvent.submit(next.closest('form')!);
    expect(writes).toHaveLength(1);
    expect(screen.queryByRole('textbox', { name: 'Адрес' })).toBeNull();
    await act(async () => finishBackground());

    if (backgroundOutcome === 'conflict') {
      await screen.findByText(/Черновик изменился или уже завершён/);
      expect(screen.queryByRole('textbox', { name: 'Адрес' })).toBeNull();
      expect(writes).toHaveLength(1);
      return;
    }
    if (backgroundOutcome === 'lost response') {
      await screen.findByText(/Не удалось сохранить форму в кабинете/);
      expect(screen.queryByRole('textbox', { name: 'Адрес' })).toBeNull();
      expect(writes).toHaveLength(1);
      expect(readLocalListingDrafts('owner-address-autosave')).toMatchObject([
        { inFlight: { version: 0, form: { step: 0, category: 'secondary' } } },
      ]);
      return;
    }

    await screen.findByRole('textbox', { name: 'Адрес' });
    const nextVersion = changedChoice ? 2 : 1;
    expect(writes).toEqual([
      writes[0],
      ...(changedChoice
        ? [{ ...writes[0], version: 1, category: 'secondary' }]
        : []),
      { ...writes[0], version: nextVersion, step: 1, category: 'secondary' },
    ]);
    expect([...drafts.values()]).toMatchObject([
      {
        version: nextVersion + 1,
        form: { step: 1, deal: 'sale', category: 'secondary' },
      },
    ]);
  },
);

test.each(['saved', 'conflict', 'closed'] as const)(
  'one click advances the same address once its autosave finishes: %s',
  async (outcome) => {
    const drafts = setup();
    const respond = vi.mocked(api).getMockImplementation()!;
    const address = 'Москва, Тверская улица, 19';
    const writes: { path: string; version: number; step: number }[] = [];
    let finishAutosave!: () => void;
    const autosave = new Promise<void>((resolve) => (finishAutosave = resolve));
    let awaitingAutosave = false;
    vi.mocked(api).mockImplementation(async (path, method, body, options) => {
      if (path.startsWith('v1/account/listing-drafts/') && method === 'PUT') {
        const { version, form } = body as {
          version: number;
          form: { address: string; step: number };
        };
        writes.push({ path, version, step: form.step });
        if (!awaitingAutosave && form.step === 1 && form.address === address) {
          awaitingAutosave = true;
          await autosave;
          if (outcome === 'conflict') throw new ApiError('Conflict', 409);
        }
      }
      return respond(path, method, body, options);
    });

    const view = render(
      <NewListing
        standalone
        accountUserId="owner-address-step-two"
        onCreated={vi.fn()}
      />,
    );
    await chooseApartment();
    await screen.findByLabelText('Площадь *');
    await advanceStep();
    for (const [label, value] of [
      ['Адрес', address],
      ['Населённый пункт', 'Москва'],
      ['Долгота', '37.62'],
      ['Широта', '55.76'],
    ] as const)
      fireEvent.change(screen.getByLabelText(label), { target: { value } });
    await waitFor(() => expect(awaitingAutosave).toBe(true), { timeout: 3000 });
    const pending = writes.at(-1)!;
    const advance = screen.getByRole<HTMLButtonElement>('button', {
      name: 'К характеристикам',
    });
    expect(advance.disabled).toBe(false);
    await advanceStep(advance);
    fireEvent.submit(advance.form!);
    expect(writes.at(-1)).toBe(pending);
    expect(
      screen.queryByRole('heading', { name: 'Параметры квартиры' }),
    ).toBeNull();
    if (outcome === 'closed') view.unmount();
    await act(async () => finishAutosave());

    if (outcome === 'saved') {
      await screen.findByRole('heading', { name: 'Параметры квартиры' });
      expect(readLocalListingDrafts('owner-address-step-two')).toMatchObject([
        { form: { address, step: 2 } },
      ]);
      await waitFor(
        () =>
          expect(writes.filter(({ step }) => step === 2)).toEqual([
            { path: pending.path, version: pending.version + 1, step: 2 },
          ]),
        { timeout: 3000 },
      );
      expect([...drafts.values()]).toMatchObject([
        { version: pending.version + 2, form: { address, step: 2 } },
      ]);
    } else {
      expect(writes.at(-1)).toBe(pending);
      if (outcome === 'conflict')
        await screen.findByText(/Черновик изменился или уже завершён/);
    }
  },
);

test.each(['saved', 'conflict', 'closed'] as const)(
  'one tap opens photos after the last parameter autosaves: %s',
  async (outcome) => {
    const drafts = setup();
    const respond = vi.mocked(api).getMockImplementation()!;
    let finish!: () => void;
    const paused = new Promise<void>((resolve) => (finish = resolve));
    let waiting = false;
    vi.mocked(api).mockImplementation(async (path, method, body, options) => {
      if (
        method === 'PUT' &&
        path.startsWith('v1/account/listing-drafts/') &&
        !waiting &&
        (body as { form: { attributes: { area?: string } } }).form.attributes
          .area === '48'
      ) {
        waiting = true;
        await paused;
        if (outcome === 'conflict') throw new ApiError('Conflict', 409);
      }
      return respond(path, method, body, options);
    });
    const created = vi.fn();
    const view = render(
      <NewListing
        standalone
        accountUserId="owner-photo-handoff"
        onCreated={created}
      />,
    );
    await chooseApartment('Сдать надолго');
    await screen.findByLabelText('Площадь *');
    await advanceStep();
    for (const [label, value] of [
      ['Адрес', 'Москва, Тверская улица, 19'],
      ['Населённый пункт', 'Москва'],
      ['Долгота', '37.62'],
      ['Широта', '55.76'],
    ] as const)
      fireEvent.change(screen.getByLabelText(label), { target: { value } });
    await advanceStep(
      screen.getByRole('button', { name: 'К характеристикам' }),
    );
    enterApartmentFloors();
    fireEvent.change(screen.getByLabelText('Площадь *'), {
      target: { value: '48' },
    });
    await waitFor(() => expect(waiting).toBe(true), { timeout: 3000 });
    const advance = screen.getByRole<HTMLButtonElement>('button', {
      name: 'Перейти к фотографиям',
    });
    expect(advance.disabled).toBe(false);
    fireEvent.click(advance);
    fireEvent.submit(advance.form!);
    const posts = () =>
      vi
        .mocked(api)
        .mock.calls.filter(
          ([path, method]) => path === 'v1/listings' && method === 'POST',
        );
    expect(posts()).toHaveLength(0);
    if (outcome === 'closed') view.unmount();
    await act(async () => finish());
    if (outcome === 'saved') {
      await waitFor(() =>
        expect(created).toHaveBeenCalledExactlyOnceWith('listing-1'),
      );
      expect(posts()).toHaveLength(1);
      const saved = [...drafts.values()][0]!;
      expect(posts()[0]![2]).toMatchObject({
        formDraft: { id: saved.id, version: saved.version },
        property: { attributes: { area: 48 } },
      });
    } else {
      expect(posts()).toHaveLength(0);
      if (outcome === 'conflict')
        await screen.findByText(/Черновик изменился или уже завершён/);
    }
  },
);

test('long apartment cards keep both choices after changing the deal and leave address details optional', async () => {
  setup();
  render(<NewListing standalone onCreated={vi.fn()} />);
  const button = (name: string) => screen.getByRole('button', { name });
  const card = (name: string) => button(name).closest('[data-required-card]');
  expect(card('Сдать')).toBeTruthy();
  fireEvent.click(button('Сдать'));
  expect(card('Сдать надолго')).toBeTruthy();
  fireEvent.click(button('Сдать надолго'));
  await screen.findByRole('button', { name: 'Квартира' });
  expect(card('Квартира')).toBeTruthy();
  fireEvent.click(button('Квартира'));
  await screen.findByLabelText('Площадь *');
  fireEvent.click(button('Изменить сделку'));
  fireEvent.click(button('Сдать'));
  fireEvent.click(button('Сдать надолго'));
  const summary = card('Изменить тип недвижимости');
  expect(summary).toBeTruthy();
  expect(summary).toBe(card('Изменить сделку'));
  expect(summary?.textContent).toContain('Квартира');
  await advanceStep(button('Указать адрес'));
  const address = screen.getByLabelText('Адрес');
  expect(address.closest('[data-required-card]')).toBeTruthy();
  const manual = screen.getByText('Уточнить адрес вручную').closest('details')!;
  expect(manual.open).toBe(false);
  fireEvent.click(manual.querySelector('summary')!);
  expect(manual.open).toBe(true);
  fireEvent.change(address, { target: { value: 'Москва' } });
  expect(screen.getByLabelText('Район').closest('details')).toBe(manual);
  fireEvent.change(screen.getByLabelText('Район'), {
    target: { value: 'Центральный' },
  });
  fireEvent.click(manual.querySelector('summary')!);
  expect(manual.open).toBe(false);
  expect(screen.getByLabelText('Район')).toHaveProperty('value', 'Центральный');
});

test('rental duration stays on the deal step and choosing the same deal keeps the selected property type', async () => {
  setup();
  render(<NewListing onCreated={vi.fn()} />);
  fireEvent.click(screen.getByRole('button', { name: 'Сдать' }));
  expect(
    screen.getByRole('group', { name: 'На какой срок сдаёте?' }),
  ).toBeTruthy();
  expect(screen.getByText('Шаг 1 из 5')).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Квартира' })).toBeNull();
  await chooseApartment('Сдать надолго');
  await screen.findByLabelText('Площадь *');
  fireEvent.click(screen.getByRole('button', { name: 'Изменить сделку' }));
  fireEvent.click(screen.getByRole('button', { name: 'Сдать' }));
  fireEvent.click(screen.getByRole('button', { name: 'Сдать надолго' }));
  expect(
    screen.getByRole('button', { name: 'Изменить тип недвижимости' }),
  ).toBeTruthy();
  expect(
    screen.getByRole<HTMLButtonElement>('button', { name: 'Указать адрес' })
      .disabled,
  ).toBe(false);
});

test.each([
  ['Сдать надолго', true],
  ['Сдать посуточно', false],
] as const)(
  'shows valid property choices in the same eight-step rental flow for %s',
  async (duration, allowsLand) => {
    setup();
    const respond = vi.mocked(api).getMockImplementation()!;
    vi.mocked(api).mockImplementation(async (path, ...args) =>
      path === 'v1/categories'
        ? [
            { code: 'apartment', name: 'Квартира' },
            { code: 'secondary', name: 'Вторичное жильё' },
            { code: 'new_build', name: 'Новостройка' },
            { code: 'house', name: 'Дом' },
            { code: 'aparthotel', name: 'Апартаменты' },
            { code: 'townhouse', name: 'Таунхаус' },
            { code: 'room', name: 'Комната' },
            { code: 'land', name: 'Участок' },
            { code: 'commercial', name: 'Коммерческая недвижимость' },
            { code: 'parking', name: 'Гараж' },
          ]
        : respond(path, ...args),
    );
    render(<NewListing standalone onCreated={vi.fn()} />);
    expect(screen.getByText('Шаг 1 из 8')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Сдать' }));
    fireEvent.click(screen.getByRole('button', { name: duration }));
    expect(screen.getByText('Шаг 2 из 8')).toBeTruthy();
    const nav = within(screen.getByRole('navigation', { name: 'Шаги подачи' }));
    expect(
      nav
        .getAllByRole('listitem')
        .map((item) => item.textContent?.replace(/^\d/, '')),
    ).toEqual([
      'Сделка',
      'Тип объекта',
      'Адрес',
      'Параметры объекта',
      'Фото и видео',
      'Описание',
      'Цена и условия',
      'Предпросмотр',
    ]);
    await screen.findByRole('button', { name: 'Квартира' });
    const choices = within(
      screen.getByRole('group', { name: 'Тип недвижимости' }),
    );
    for (const name of ['Дом', 'Комната', 'Апартаменты', 'Таунхаус']) {
      expect(choices.getByRole('button', { name })).toBeTruthy();
    }
    for (const name of ['Коммерческая недвижимость', 'Участок', 'Гараж']) {
      expect(Boolean(choices.queryByRole('button', { name }))).toBe(allowsLand);
    }
    for (const name of ['Вторичное жильё', 'Новостройка']) {
      expect(choices.queryByRole('button', { name })).toBeNull();
    }
  },
);

test('switching a sale draft to rent keeps the address but clears the former title, price, conditions and attributes', async () => {
  const drafts = setup();
  render(<NewListing onCreated={vi.fn()} />);
  await fill();
  fireEvent.click(screen.getByLabelText('Возможен торг'));
  for (let step = 0; step < 3; step++)
    fireEvent.click(screen.getByRole('button', { name: 'Назад' }));
  fireEvent.click(screen.getByRole('button', { name: 'Изменить сделку' }));
  await chooseApartment('Сдать надолго');
  await screen.findByLabelText('Площадь *');
  await advanceStep();
  expect([...drafts.values()][0]?.form).toMatchObject({
    step: 1,
    deal: 'long_rent',
    category: 'apartment',
    title: '',
    price: '',
    terms: {},
    address: 'Москва, улица 1',
  });
  expect([...drafts.values()][0]?.form.terms).toEqual({});
  expect([...drafts.values()][0]?.form.attributes).toEqual({});
});

// CI took 5.1 s for two mounts, draft persistence and reopening the editor.
test('changing an apartment sale to long rent reopens the same draft without the old offer', async () => {
  const drafts = setup();
  const created = vi.fn();
  const owner = 'owner-deal';
  const id = '11111111-1111-4111-8111-111111111111';
  const respond = vi.mocked(api).getMockImplementation()!;
  vi.mocked(api).mockImplementation(async (path, method, body, options) => {
    if (path === 'v1/listings' && method === 'POST') return { id };
    return respond(path, method, body, options);
  });
  const first = render(
    <NewListing accountUserId={owner} onCreated={created} />,
  );
  await fill('sale');
  fireEvent.click(screen.getByLabelText('Возможен торг'));
  await advanceStep(
    screen.getByRole('button', { name: 'Сохранить в черновики' }),
  );
  const [sale] = [...drafts.values()];
  expect(sale!.form).toMatchObject({
    title: 'Квартира рядом с парком',
    price: '5000000',
    deal: 'sale',
    terms: { negotiable: true },
  });
  for (let step = 0; step < 3; step++)
    fireEvent.click(screen.getByRole('button', { name: 'Назад' }));
  fireEvent.click(screen.getByRole('button', { name: 'Изменить сделку' }));
  await chooseApartment('Сдать надолго');
  await screen.findByLabelText('Площадь *');
  await advanceStep();
  await advanceStep();
  fireEvent.change(screen.getByLabelText('Площадь *'), {
    target: { value: '40' },
  });
  enterApartmentFloors();
  await advanceStep(
    screen.getByRole('button', { name: 'Сохранить в черновики' }),
  );
  const saved = drafts.get(sale!.id)!;
  expect(drafts.size).toBe(1);
  expect(saved.version).toBeGreaterThan(sale!.version);
  expect(saved.form).toMatchObject({
    step: 2,
    category: 'apartment',
    deal: 'long_rent',
    address: sale!.form.address,
    title: '',
    price: '',
  });
  expect(saved.form.terms).toEqual({});
  expect(saved.form).not.toHaveProperty('description');
  first.unmount();
  localStorage.clear();
  const resumed = render(
    <NewListing
      standalone
      initialDraftId={saved.id}
      accountUserId={owner}
      onCreated={created}
    />,
  );
  await screen.findByRole('heading', { name: 'Параметры квартиры' });
  await screen.findByLabelText('Площадь *');
  await advanceStep(
    screen.getByRole('button', { name: 'Перейти к фотографиям' }),
  );
  await waitFor(() => expect(created).toHaveBeenCalledExactlyOnceWith(id));
  const post = vi
    .mocked(api)
    .mock.calls.find(
      ([path, method]) => path === 'v1/listings' && method === 'POST',
    )![2] as {
    dealType: string;
    title?: string;
    price?: number;
    description?: string;
    property: { category: string; attributes: Record<string, unknown> };
  };
  expect(post).toMatchObject({
    dealType: 'long_rent',
    formDraft: { id: saved.id, version: drafts.get(saved.id)!.version },
    property: { category: 'apartment' },
  });
  for (const field of ['title', 'price', 'description', 'terms'])
    expect(post).not.toHaveProperty(field);
  resumed.unmount();

  // The editor only sees the submitted fields. A browser copy from another
  // deal must not fill a newly empty title, description or price.
  const row = {
    id,
    property_id: 'property-deal',
    status: 'draft',
    version: 1,
    deal_type: post.dealType,
    title: post.title ?? '',
    description: post.description ?? '',
    price: post.price ?? null,
    terms: {},
  };
  vi.mocked(api).mockImplementation(async (path, ...args) => {
    if (path === 'v1/auth/me')
      return {
        id: owner,
        role: 'owner',
        email_verified_at: 'now',
        phone_verified_at: 'now',
      };
    if (path === 'v1/listings?limit=20') return [row];
    if (path === 'v1/listings/' + id) return row;
    if (path === 'v1/properties/' + row.property_id)
      return {
        id: row.property_id,
        version: 1,
        category_code: post.property.category,
        attributes: post.property.attributes,
      };
    if (path === 'v1/media/listing/' + id || path.endsWith('/history'))
      return [];
    return respond(path, ...args);
  });
  const key = 'raui:listing-offer:' + owner + ':' + id;
  const previous = JSON.stringify({
    version: row.version,
    dealType: sale!.form.deal,
    edits: {
      title: sale!.form.title,
      price: sale!.form.price,
      description: 'Продаётся квартира рядом с парком.',
    },
  });
  localStorage.setItem(key, previous);
  render(<OwnerListings initialListingId={id} />);
  await screen.findByText(/Проверьте локальные правки/);
  for (const name of ['Название', 'Описание', 'Цена, ₽ в месяц'])
    expect(screen.getByRole('textbox', { name })).toHaveProperty('value', '');
  expect(localStorage.getItem(key)).toBe(previous);
  expect(
    vi.mocked(api).mock.calls.filter(([, method]) => method === 'PATCH'),
  ).toEqual([]);
}, 10_000);

test('explains a restored deal without a property type and keeps it when leaving is cancelled', async () => {
  const drafts = setup();
  const respond = vi.mocked(api).getMockImplementation()!;
  vi.mocked(api).mockImplementation(async (path, ...args) => {
    if (path === 'v1/auth/me')
      return {
        id: 'owner-a',
        role: 'owner',
        email_verified_at: 'now',
        phone_verified_at: 'now',
      };
    if (path === 'v1/account/publication-quota') return { applies: false };
    return respond(path, ...args);
  });
  const notice = /Выбор сделки восстановлен из этого браузера/;
  const first = render(<OwnerListings creationOnly />);
  fireEvent.click(await screen.findByRole('button', { name: 'Продать' }));
  await screen.findByRole('button', { name: 'Квартира' });
  expect(screen.getByText('Шаг 2 из 8')).toBeTruthy();
  expect(screen.queryByText(notice)).toBeNull();
  const [saved] = readLocalListingDrafts('owner-a');
  expect(saved?.form).toMatchObject({ deal: 'sale', category: '' });
  first.unmount();

  render(<OwnerListings creationOnly />);
  const hint = await screen.findByText(notice);
  expect(hint.getAttribute('role')).toBe('status');
  expect(hint.textContent).toContain('«Изменить сделку»');
  await waitFor(() => {
    const leave = new Event('beforeunload', { cancelable: true });
    expect(window.dispatchEvent(leave)).toBe(false);
  });
  const cancel = vi.spyOn(window, 'confirm').mockReturnValue(false);
  fireEvent.click(screen.getByRole('link', { name: 'Мои объявления' }));
  expect(cancel).toHaveBeenCalledOnce();
  expect(screen.getByText('Шаг 2 из 8')).toBeTruthy();
  expect(screen.getByText(notice)).toBeTruthy();
  expect(readLocalListingDrafts('owner-a').map((draft) => draft.id)).toEqual([
    saved!.id,
  ]);
  expect(drafts.size).toBe(0);

  fireEvent.click(screen.getByRole('button', { name: 'Изменить сделку' }));
  expect(screen.getByText('Шаг 1 из 8')).toBeTruthy();
  expect(screen.queryByText(notice)).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Продать' }));
  expect(screen.queryByText(notice)).toBeNull();
});

test('restores a locally saved address for the same account and saves it when the connection returns', async () => {
  const drafts = setup();
  const online = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
  const created = vi.fn();
  const first = render(
    <NewListing accountUserId="owner-a" onCreated={created} />,
  );
  await chooseApartment();
  fireEvent.click(screen.getByRole('button', { name: /Расположение/ }));
  fireEvent.change(screen.getByRole('textbox', { name: 'Адрес' }), {
    target: { value: 'Москва, Тверская, 12' },
  });
  await screen.findByText(/Сохранено в этом браузере/);
  expect(drafts.size).toBe(0);
  first.unmount();

  const other = render(
    <NewListing accountUserId="owner-b" onCreated={created} />,
  );
  expect(screen.queryByRole('textbox', { name: 'Адрес' })).toBeNull();
  other.unmount();

  render(<NewListing accountUserId="owner-a" onCreated={created} />);
  expect(
    (await screen.findByRole<HTMLInputElement>('textbox', { name: 'Адрес' }))
      .value,
  ).toBe('Москва, Тверская, 12');
  online.mockReturnValue(true);
  fireEvent(window, new Event('online'));
  await waitFor(() =>
    expect([...drafts.values()]).toMatchObject([
      { version: 1, form: { address: 'Москва, Тверская, 12', step: 1 } },
    ]),
  );
  expect(created).not.toHaveBeenCalled();
  expect(
    vi
      .mocked(api)
      .mock.calls.filter(
        ([path, method]) => path === 'v1/listings' && method === 'POST',
      ),
  ).toHaveLength(0);
});

test('replays the exact draft payload after a lost response before sending newer edits', async () => {
  const drafts = setup();
  const respond = vi.mocked(api).getMockImplementation()!;
  const online = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true);
  let lost = true;
  let releaseReplay: (() => void) | undefined;
  vi.mocked(api).mockImplementation(async (path, ...args) => {
    const result = await respond(path, ...args);
    if (args[0] === 'PUT' && lost) {
      lost = false;
      online.mockReturnValue(false);
      throw new TypeError('lost response');
    }
    if (args[0] === 'PUT' && (args[1] as { version: number }).version === 0)
      await new Promise<void>((resolve) => {
        releaseReplay = resolve;
      });
    return result;
  });
  const first = render(
    <NewListing accountUserId="owner-a" onCreated={vi.fn()} />,
  );
  await chooseApartment();
  fireEvent.click(screen.getByRole('button', { name: /Расположение/ }));
  const address = screen.getByRole('textbox', { name: 'Адрес' });
  fireEvent.change(address, { target: { value: 'Тверская, 12' } });
  fireEvent.click(
    screen.getByRole('button', { name: 'Сохранить в черновики' }),
  );
  await screen.findByText(/Не удалось сохранить/);
  fireEvent.change(address, { target: { value: 'Тверская, 14' } });
  first.unmount();

  render(<NewListing accountUserId="owner-a" onCreated={vi.fn()} />);
  expect(
    (await screen.findByRole<HTMLInputElement>('textbox', { name: 'Адрес' }))
      .value,
  ).toBe('Тверская, 14');
  online.mockReturnValue(true);
  fireEvent(window, new Event('online'));
  await waitFor(() => expect(releaseReplay).toBeDefined());
  fireEvent.change(screen.getByRole('textbox', { name: 'Адрес' }), {
    target: { value: 'Тверская, 16' },
  });
  await act(async () => {
    releaseReplay?.();
  });
  await waitFor(() =>
    expect([...drafts.values()]).toMatchObject([
      { version: 2, form: { address: 'Тверская, 16' } },
    ]),
  );
  const puts = vi
    .mocked(api)
    .mock.calls.filter(([, method]) => method === 'PUT');
  expect(puts).toHaveLength(3);
  expect(puts[1]).toEqual(puts[0]);
  expect(puts[2]?.[0]).toBe(puts[0]?.[0]);
  expect(puts[2]?.[2]).toMatchObject({
    version: 1,
    form: { address: 'Тверская, 16' },
    accountUserId: 'owner-a',
  });
});

test('a browser draft for an agency stays hidden after the account loses membership', async () => {
  setup();
  const online = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
  const first = render(
    <NewListing
      accountUserId="agent-a"
      sellerRole="agent"
      onCreated={vi.fn()}
    />,
  );
  await chooseApartment();
  fireEvent.change(
    await screen.findByRole('combobox', { name: 'От чьего имени' }),
    {
      target: { value: 'agency-1' },
    },
  );
  await advanceStep();
  fireEvent.change(screen.getByRole('textbox', { name: 'Адрес' }), {
    target: { value: 'Москва, Тестовая улица, 9' },
  });
  await screen.findByText(/Сохранено в этом браузере/);
  first.unmount();

  const respond = vi.mocked(api).getMockImplementation()!;
  vi.mocked(api).mockImplementation((path, ...args) =>
    path === 'v1/organizations' ? Promise.resolve([]) : respond(path, ...args),
  );
  render(
    <NewListing
      accountUserId="agent-a"
      sellerRole="agent"
      onCreated={vi.fn()}
    />,
  );
  await waitFor(() =>
    expect(screen.queryByText('Загружаем агентства…')).toBeNull(),
  );
  online.mockReturnValue(true);
  await act(async () => {
    fireEvent(window, new Event('online'));
  });
  expect(screen.queryByRole('textbox', { name: 'Адрес' })).toBeNull();
  expect(
    screen.queryByRole('button', { name: /Продолжить.*Тестовая/ }),
  ).toBeNull();
  expect(
    vi.mocked(api).mock.calls.filter(([, method]) => method === 'PUT'),
  ).toHaveLength(0);
  online.mockReturnValue(false);
  await chooseApartment();
  await advanceStep();
  fireEvent.change(screen.getByRole('textbox', { name: 'Адрес' }), {
    target: { value: 'Москва, Моя улица, 4' },
  });
  expect(
    readLocalListingDrafts('agent-a')
      .map((draft) => draft.form.organizationId)
      .sort(),
  ).toEqual(['', 'agency-1']);
  expect(
    screen.queryByRole('button', { name: /Продолжить.*Тестовая/ }),
  ).toBeNull();
});

test('discarding an unconfirmed draft leaves a different server revision intact', async () => {
  const drafts = setup();
  const respond = vi.mocked(api).getMockImplementation()!;
  const online = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true);
  vi.spyOn(window, 'confirm').mockReturnValue(true);
  vi.mocked(api).mockImplementation(async (path, ...args) => {
    const result = await respond(path, ...args);
    if (args[0] === 'PUT') {
      online.mockReturnValue(false);
      throw new TypeError('lost response');
    }
    return result;
  });
  render(<NewListing accountUserId="owner-a" onCreated={vi.fn()} />);
  await chooseApartment();
  fireEvent.click(screen.getByRole('button', { name: /Расположение/ }));
  fireEvent.change(screen.getByRole('textbox', { name: 'Адрес' }), {
    target: { value: 'Тверская, 12' },
  });
  fireEvent.click(
    screen.getByRole('button', { name: 'Сохранить в черновики' }),
  );
  await screen.findByText(/Не удалось сохранить/);
  const [record] = drafts.values();
  drafts.set(record!.id, {
    ...record!,
    version: 2,
    form: { ...record!.form, title: 'Изменено в другой вкладке' },
  });
  fireEvent.click(
    screen.getByRole('button', { name: /Удалить черновик.*Тверская/ }),
  );
  await screen.findByText(/Черновик изменился или уже завершён/);
  expect(
    vi.mocked(api).mock.calls.filter(([, method]) => method === 'DELETE'),
  ).toHaveLength(0);
  expect(drafts.get(record!.id)?.form.title).toBe('Изменено в другой вкладке');
});

test('opening a conflicting server version preserves a separate local copy without creating a server draft', async () => {
  const drafts = setup();
  const online = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true);
  render(<NewListing accountUserId="owner-a" onCreated={vi.fn()} />);
  await chooseApartment();
  await waitFor(() =>
    expect(
      screen.getByRole<HTMLButtonElement>('button', { name: 'Указать адрес' })
        .disabled,
    ).toBe(false),
  );
  await advanceStep();
  const address = screen.getByRole<HTMLInputElement>('textbox', {
    name: 'Адрес',
  });
  const saved = [...drafts.values()][0]!;
  drafts.set(saved.id, {
    ...saved,
    version: 2,
    form: { ...saved.form, address: 'Москва, Садовая, 7' },
  });
  fireEvent.change(address, { target: { value: 'Москва, Тверская, 12' } });
  fireEvent.click(
    screen.getByRole('button', { name: 'Сохранить в черновики' }),
  );
  await screen.findByText(/Черновик изменился или уже завершён/);
  expect(
    await screen.findByRole('button', { name: /Продолжить.*Садовая/ }),
  ).toBeTruthy();
  expect(
    screen.getByRole('button', { name: /Продолжить.*Тверская/ }),
  ).toBeTruthy();
  online.mockReturnValue(false);
  fireEvent.click(
    screen.getByRole('button', { name: 'Открыть версию из кабинета' }),
  );
  await waitFor(() => expect(address.value).toBe('Москва, Садовая, 7'));
  expect(readLocalListingDrafts('owner-a')).toMatchObject([
    { version: 0, form: { address: 'Москва, Тверская, 12' } },
  ]);
  expect(drafts.size).toBe(1);
  expect(drafts.get(saved.id)?.version).toBe(2);
});

test('switching from personal to agency placement keeps both browser drafts', async () => {
  setup();
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
  render(
    <NewListing
      accountUserId="agent-a"
      sellerRole="agent"
      onCreated={vi.fn()}
    />,
  );
  await chooseApartment();
  await waitFor(() =>
    expect(
      screen.getByRole<HTMLButtonElement>('button', { name: 'Указать адрес' })
        .disabled,
    ).toBe(false),
  );
  await advanceStep();
  fireEvent.change(screen.getByRole('textbox', { name: 'Адрес' }), {
    target: { value: 'Москва, Тверская, 12' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Назад' }));
  fireEvent.change(screen.getByRole('combobox', { name: 'От чьего имени' }), {
    target: { value: 'agency-1' },
  });
  await advanceStep();
  fireEvent.change(screen.getByRole('textbox', { name: 'Адрес' }), {
    target: { value: 'Москва, Садовая, 7' },
  });
  expect(readLocalListingDrafts('agent-a')).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        form: expect.objectContaining({
          organizationId: '',
          address: 'Москва, Тверская, 12',
        }),
      }),
      expect.objectContaining({
        form: expect.objectContaining({
          organizationId: 'agency-1',
          address: 'Москва, Садовая, 7',
        }),
      }),
    ]),
  );
  fireEvent.click(screen.getByRole('button', { name: /Продолжить.*Тверская/ }));
  await waitFor(() =>
    expect(
      screen.getByRole<HTMLButtonElement>('button', { name: 'Указать адрес' })
        .disabled,
    ).toBe(false),
  );
  await advanceStep();
  expect(
    screen.getByRole<HTMLInputElement>('textbox', { name: 'Адрес' }).value,
  ).toBe('Москва, Тверская, 12');
});

test('offline media drafts recover other fields without storing link contents and resume online saves', async () => {
  const drafts = setup();
  const online = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
  const view = render(
    <NewListing accountUserId="owner-a" onCreated={vi.fn()} />,
  );
  await fill();
  const video = 'https://video.example/flat?token=private-first';
  fireEvent.change(screen.getByRole('textbox', { name: 'Ссылка на видео' }), {
    target: { value: video },
  });
  expect(
    screen.getByText(
      'Данные формы сохранены в этом браузере без ссылок на видео и 3D-тур.',
    ),
  ).toBeTruthy();
  expect(JSON.stringify({ ...localStorage })).not.toContain('private-first');
  online.mockReturnValue(true);
  fireEvent(window, new Event('online'));
  await waitFor(() =>
    expect([...drafts.values()][0]?.form.externalMedia).toEqual({
      videoUrl: video,
    }),
  );
  online.mockReturnValue(false);
  fireEvent.change(screen.getByRole('textbox', { name: 'Заголовок' }), {
    target: { value: 'Новый заголовок' },
  });
  fireEvent.change(screen.getByRole('textbox', { name: 'Ссылка на видео' }), {
    target: { value: 'https://name:private-second@video.example/flat' },
  });
  expect(JSON.stringify({ ...localStorage })).not.toMatch(
    /private-first|private-second/,
  );
  view.unmount();

  render(<NewListing accountUserId="owner-a" onCreated={vi.fn()} />);
  const title = await screen.findByRole<HTMLInputElement>('textbox', {
    name: 'Заголовок',
  });
  expect(title.value).toBe('Новый заголовок');
  expect(
    screen.getByRole<HTMLInputElement>('textbox', { name: 'Ссылка на видео' })
      .value,
  ).toBe('');
  online.mockReturnValue(true);
  fireEvent(window, new Event('online'));
  await waitFor(() =>
    expect([...drafts.values()][0]?.form).toMatchObject({
      title: 'Новый заголовок',
      externalMedia: { videoUrl: video },
    }),
  );
  fireEvent.change(title, { target: { value: 'Сохраняемый заголовок' } });
  fireEvent.change(screen.getByRole('textbox', { name: 'Ссылка на видео' }), {
    target: { value: 'https://name:private-second@video.example/flat' },
  });
  fireEvent(window, new Event('online'));
  await waitFor(() =>
    expect([...drafts.values()][0]?.form).toMatchObject({
      title: 'Сохраняемый заголовок',
      externalMedia: { videoUrl: video },
    }),
  );
  expect(
    JSON.stringify(
      vi.mocked(api).mock.calls.filter(([, method]) => method === 'PUT'),
    ),
  ).not.toContain('private-second');
  online.mockReturnValue(false);
  fireEvent.change(screen.getByRole('textbox', { name: 'Ссылка на видео' }), {
    target: { value: '' },
  });
  online.mockReturnValue(true);
  fireEvent(window, new Event('online'));
  await waitFor(() =>
    expect([...drafts.values()][0]?.form.externalMedia).toBeUndefined(),
  );
});

test('a lost media write response restores text without replaying a redacted request over the committed links', async () => {
  const drafts = setup();
  const respond = vi.mocked(api).getMockImplementation()!;
  const online = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
  const media = {
    videoUrl: 'https://video.example/flat?token=unconfirmed-secret',
  };
  vi.mocked(api).mockImplementation(async (path, ...args) => {
    const result = await respond(path, ...args);
    if (args[0] === 'PUT') {
      online.mockReturnValue(false);
      throw new TypeError('lost response');
    }
    return result;
  });
  const view = render(
    <NewListing accountUserId="owner-a" onCreated={vi.fn()} />,
  );
  await fill();
  fireEvent.change(screen.getByRole('textbox', { name: 'Ссылка на видео' }), {
    target: { value: media.videoUrl },
  });
  online.mockReturnValue(true);
  fireEvent(window, new Event('online'));
  await screen.findByText(/Не удалось сохранить/);
  fireEvent.change(screen.getByRole('textbox', { name: 'Заголовок' }), {
    target: { value: 'Локальные правки' },
  });
  expect(JSON.stringify({ ...localStorage })).not.toContain(
    'unconfirmed-secret',
  );
  view.unmount();

  render(<NewListing accountUserId="owner-a" onCreated={vi.fn()} />);
  expect(
    (
      await screen.findByRole<HTMLInputElement>('textbox', {
        name: 'Заголовок',
      })
    ).value,
  ).toBe('Локальные правки');
  online.mockReturnValue(true);
  fireEvent(window, new Event('online'));
  await screen.findByText(/Черновик изменился или уже завершён/);
  expect([...drafts.values()]).toMatchObject([
    { version: 1, form: { externalMedia: media } },
  ]);
  expect(
    vi.mocked(api).mock.calls.filter(([, method]) => method === 'PUT'),
  ).toHaveLength(1);
});

test('an interrupted step save retries the same draft and opens the saved step only after acknowledgement', async () => {
  const drafts = setup();
  const respond = vi.mocked(api).getMockImplementation()!;
  let lost = true;
  vi.mocked(api).mockImplementation(async (path, ...args) => {
    const result = await respond(path, ...args);
    if (args[0] === 'PUT' && lost) {
      lost = false;
      throw new TypeError('lost response');
    }
    return result;
  });
  render(<NewListing onCreated={vi.fn()} />);
  await chooseApartment();
  await screen.findByLabelText('Площадь *');
  await advanceStep();
  expect(screen.getByRole('alert').textContent).toMatch(/Не удалось сохранить/);
  expect(screen.getByRole('group', { name: 'Тип недвижимости' })).toBeTruthy();
  await advanceStep();
  expect(screen.getByRole('group', { name: 'Расположение' })).toBeTruthy();
  const saves = vi
    .mocked(api)
    .mock.calls.filter(([, method]) => method === 'PUT');
  expect(saves).toHaveLength(2);
  expect(saves[1]).toEqual(saves[0]);
  expect([...drafts.values()]).toMatchObject([
    { version: 1, form: { step: 1 } },
  ]);
});

test('an incomplete address and its step return from the account after a remount, alongside another draft', async () => {
  const drafts = setup();
  const saved = vi.fn();
  const view = render(<NewListing onCreated={saved} />);
  await chooseApartment();
  const next = screen.getByRole<HTMLButtonElement>('button', {
    name: /^(Указать адрес|Далее)/,
  });
  await waitFor(() => expect(next.disabled).toBe(false));
  await advanceStep(next);
  fireEvent.change(screen.getByLabelText('Адрес'), {
    target: { value: 'Москва, Тверская' },
  });
  fireEvent.click(
    screen.getByRole('button', { name: 'Сохранить в черновики' }),
  );
  await screen.findByText(/Черновик сохранён в кабинете/);
  expect(drafts.size).toBe(1);
  expect([...drafts.values()][0]?.form).toMatchObject({
    step: 1,
    category: 'apartment',
    address: 'Москва, Тверская',
    longitude: '',
    latitude: '',
  });
  fireEvent.click(
    screen.getByRole('button', { name: 'Начать другое объявление' }),
  );
  await chooseApartment();
  fireEvent.click(
    screen.getByRole('button', { name: 'Сохранить в черновики' }),
  );
  await waitFor(() => expect(drafts.size).toBe(2));
  expect(saved).not.toHaveBeenCalled();
  expect(
    vi
      .mocked(api)
      .mock.calls.some(([path]) =>
        ['v1/properties', 'v1/listings'].includes(path),
      ),
  ).toBe(false);
  view.unmount();
  render(<NewListing onCreated={saved} />);
  fireEvent.click(
    await screen.findByRole('button', { name: /Продолжить.*Тверская/ }),
  );
  expect(
    await screen.findByRole('group', { name: 'Расположение' }),
  ).toBeTruthy();
  expect(screen.getByLabelText<HTMLInputElement>('Адрес').value).toBe(
    'Москва, Тверская',
  );
  expect(
    screen.getByRole('button', { name: /^(Указать адрес|Далее)/ }),
  ).toBeTruthy();
});

test('protects unsaved address edits on reload and releases the warning after saving', async () => {
  setup();
  const view = render(<NewListing onCreated={() => {}} />);
  const canLeave = () =>
    window.dispatchEvent(new Event('beforeunload', { cancelable: true }));
  expect(canLeave()).toBe(true);
  await chooseApartment();
  const next = screen.getByRole<HTMLButtonElement>('button', {
    name: /^(Указать адрес|Далее)/,
  });
  await waitFor(() => expect(next.disabled).toBe(false));
  await advanceStep(next);
  const address = screen.getByLabelText('Адрес');
  fireEvent.change(address, { target: { value: 'Москва, Тверская' } });
  expect(canLeave()).toBe(false);

  fireEvent.click(
    screen.getByRole('button', { name: 'Сохранить в черновики' }),
  );
  await screen.findByText(/Черновик сохранён в кабинете/);
  await waitFor(() => expect(canLeave()).toBe(true));

  fireEvent.change(address, { target: { value: 'Москва, Тверская, 10' } });
  expect(canLeave()).toBe(false);
  fireEvent.change(address, { target: { value: 'Москва, Тверская' } });
  expect(canLeave()).toBe(true);

  fireEvent.change(address, { target: { value: 'Москва, Тверская, 12' } });
  view.unmount();
  expect(canLeave()).toBe(true);
});

test('the existing account draft limit shows its own error and preserves the local address', async () => {
  setup();
  const respond = vi.mocked(api).getMockImplementation()!;
  const capMessage =
    'Достигнут лимит черновиков. Можно сохранить до 10 объектов. Продолжите или удалите один из черновиков.';
  vi.mocked(api).mockImplementation((path, ...args) => {
    if (args[0] === 'PUT') throw new ListingDraftLimitError(10);
    return respond(path, ...args);
  });
  render(<NewListing accountUserId="owner-a" onCreated={vi.fn()} />);
  await chooseApartment();
  fireEvent.click(screen.getByRole('button', { name: /Расположение/ }));
  fireEvent.change(screen.getByRole('textbox', { name: 'Адрес' }), {
    target: { value: 'Москва, Тверская, 12' },
  });
  fireEvent.click(
    screen.getByRole('button', { name: 'Сохранить в черновики' }),
  );
  expect((await screen.findByRole('alert')).textContent).toBe(capMessage);
  expect(
    screen.getByRole<HTMLInputElement>('textbox', { name: 'Адрес' }).value,
  ).toBe('Москва, Тверская, 12');
  expect(
    screen.getByText(
      'Сохранено в этом браузере. Ожидается синхронизация с кабинетом.',
    ),
  ).toBeTruthy();
  expect(
    screen.queryByRole('button', { name: 'Сохранить отдельным черновиком' }),
  ).toBeNull();
  await waitFor(() =>
    expect(
      vi
        .mocked(api)
        .mock.calls.filter(([path]) =>
          path.startsWith('v1/account/listing-drafts/page?'),
        ),
    ).toHaveLength(2),
  );
});

test('conflicting partial saves keep local text and require an explicit reload', async () => {
  const drafts = setup();
  render(<NewListing onCreated={() => {}} />);
  await chooseApartment();
  fireEvent.click(
    screen.getByRole('button', { name: 'Сохранить в черновики' }),
  );
  await screen.findByText(/Черновик сохранён в кабинете/);
  const [row] = [...drafts.values()];
  drafts.set(row!.id, {
    ...row!,
    version: 2,
    form: { ...row!.form, title: 'Другая версия' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Изменить сделку' }));
  await chooseApartment('Сдать надолго');
  fireEvent.click(
    screen.getByRole('button', { name: 'Сохранить в черновики' }),
  );
  await screen.findByText(/Черновик изменился/);
  expect(screen.getByText('Сдать надолго', { exact: true })).toBeTruthy();
  expect(drafts.get(row!.id)?.form.title).toBe('Другая версия');
  expect(drafts.get(row!.id)?.version).toBe(2);
  fireEvent.click(
    screen.getByRole('button', { name: 'Сохранить отдельным черновиком' }),
  );
  await screen.findByText(/Черновик сохранён в кабинете/);
  expect(drafts.size).toBe(2);
  expect(
    [...drafts.values()].find((draft) => draft.id !== row!.id)?.form.deal,
  ).toBe('long_rent');
});

test('finishing a saved form binds one listing to its last saved version', async () => {
  const drafts = setup();
  const created = vi.fn();
  render(<NewListing onCreated={created} />);
  await chooseApartment();
  fireEvent.click(
    screen.getByRole('button', { name: 'Сохранить в черновики' }),
  );
  await screen.findByText(/Черновик сохранён в кабинете/);
  const [id] = drafts.keys();
  await fill();
  fireEvent.click(
    screen.getByRole('button', { name: 'Перейти к фотографиям' }),
  );
  await waitFor(() => expect(created).toHaveBeenCalledWith('listing-1'));
  expect(recordStatisticsGoal).toHaveBeenCalledExactlyOnceWith(
    'listing_created',
  );
  expect(drafts.get(id!)?.form).toMatchObject({
    step: 3,
    title: 'Квартира рядом с парком',
  });
  expect(
    vi.mocked(api).mock.calls.filter(([path]) => path === 'v1/properties'),
  ).toHaveLength(0);
  expect(api).toHaveBeenCalledWith(
    'v1/listings',
    'POST',
    expect.objectContaining({
      formDraft: { id, version: 5 },
      property: expect.objectContaining({ category: 'apartment' }),
    }),
    { idempotencyKey: 'draft-listing-' + id + '-5' },
  );
});

test.each([true, false])(
  'after interruption the seller resumes the final step with or without an earlier explicit save (%s)',
  async (explicitSave) => {
    const drafts = setup(true);
    const created = vi.fn();
    const first = render(<NewListing onCreated={created} />);
    await fill();
    if (explicitSave) {
      fireEvent.click(
        screen.getByRole('button', { name: 'Сохранить в черновики' }),
      );
      await screen.findByText(/Черновик сохранён в кабинете/);
    }
    fireEvent.click(
      screen.getByRole('button', { name: 'Перейти к фотографиям' }),
    );
    await screen.findByRole('alert');
    expect([...drafts.values()].map(({ form }) => form.title)).toEqual([
      'Квартира рядом с парком',
    ]);
    first.unmount();
    render(<NewListing onCreated={created} />);
    fireEvent.click(
      await screen.findByRole('button', { name: /Продолжить.*Квартира рядом/ }),
    );
    const submit = await screen.findByRole<HTMLButtonElement>('button', {
      name: 'Перейти к фотографиям',
    });
    await waitFor(() => expect(submit.disabled).toBe(false));
    fireEvent.click(submit);
    await waitFor(() => expect(created).toHaveBeenCalledTimes(1));
    expect(
      vi.mocked(api).mock.calls.filter(([path]) => path === 'v1/properties'),
    ).toHaveLength(0);
    const writes = vi
      .mocked(api)
      .mock.calls.filter(
        ([path, method]) => path === 'v1/listings' && method === 'POST',
      );
    expect(writes).toHaveLength(2);
    expect(writes[1]).toEqual(writes[0]);
  },
);

test('a server validation error lets the seller correct the same saved draft before continuing to photos', async () => {
  const drafts = setup();
  const respond = vi.mocked(api).getMockImplementation()!;
  let rejectFirst = true;
  vi.mocked(api).mockImplementation(async (path, ...args) => {
    if (path === 'v1/listings' && rejectFirst) {
      rejectFirst = false;
      throw new ApiError('Invalid listing data', 400);
    }
    return respond(path, ...args);
  });
  const created = vi.fn();
  render(<NewListing onCreated={created} />);
  await fill();
  fireEvent.click(
    screen.getByRole('button', { name: 'Перейти к фотографиям' }),
  );
  await screen.findByRole('alert');
  const title = screen.getByLabelText<HTMLInputElement>('Заголовок');
  expect(title.closest('fieldset')?.disabled).toBe(false);
  fireEvent.change(title, { target: { value: 'Исправленное объявление' } });
  fireEvent.click(
    screen.getByRole('button', { name: 'Перейти к фотографиям' }),
  );
  await waitFor(() => expect(created).toHaveBeenCalledWith('listing-1'));
  expect([...drafts.values()].map(({ form }) => form.title)).toEqual([
    'Исправленное объявление',
  ]);
  const writes = vi
    .mocked(api)
    .mock.calls.filter(
      ([path, method]) => path === 'v1/listings' && method === 'POST',
    );
  const [id] = drafts.keys();
  expect(
    writes.map(([, , body]) => (body as { formDraft: unknown }).formDraft),
  ).toEqual([
    { id, version: 4 },
    { id, version: 5 },
  ]);
});

async function fill(
  deal = 'sale',
  agency?: string,
  region?: string,
  checkFloors = false,
) {
  await chooseApartment(
    {
      sale: 'Продать',
      long_rent: 'Сдать надолго',
      short_rent: 'Сдать посуточно',
    }[deal] ?? 'Продать',
  );
  if (agency) {
    await screen.findByRole('option', { name: 'Город' });
    expect(
      screen.queryByRole('option', { name: 'Архивное агентство' }),
    ).toBeNull();
    fireEvent.change(screen.getByLabelText('От чьего имени'), {
      target: { value: agency },
    });
  }
  await screen.findByLabelText('Площадь *');
  await advanceStep();
  if (region) {
    fireEvent.change(screen.getByLabelText('Регион'), {
      target: { value: region },
    });
  }
  for (const [label, value] of [
    ['Адрес', 'Москва, улица 1'],
    ['Населённый пункт', 'Москва'],
    ['Долгота', '0'],
    ['Широта', '0'],
  ] as const)
    fireEvent.change(screen.getByLabelText(label), { target: { value } });
  await advanceStep();
  if (checkFloors) {
    const form = screen.getByLabelText('Площадь *').closest('form');
    if (!form) throw new Error('Listing form is missing');
    fireEvent.submit(form);
    expect(screen.getByRole('alert').textContent).toBe('Заполните: Площадь');
    enterApartmentFloors();
    fireEvent.change(screen.getByLabelText('Площадь *'), {
      target: { value: '0' },
    });
    await advanceStep();
    expect(screen.getByRole('alert').textContent).toBe(
      'Укажите значение больше нуля в поле «Площадь».',
    );
  }
  fireEvent.change(screen.getByLabelText('Площадь *'), {
    target: { value: '40' },
  });
  if (checkFloors) {
    fireEvent.change(screen.getByLabelText('Этаж *'), {
      target: { value: '8' },
    });
    fireEvent.change(screen.getByLabelText('Этажей *'), {
      target: { value: '5' },
    });
    await advanceStep();
    expect(screen.getByRole('alert').textContent).toBe(
      'Этаж не может быть больше количества этажей в доме.',
    );
    fireEvent.change(screen.getByLabelText('Этаж *'), {
      target: { value: '5' },
    });
  } else enterApartmentFloors();
  await advanceStep();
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
test('an expired session during creation keeps the typed fields and offers sign-in', async () => {
  setup();
  render(<NewListing onCreated={vi.fn()} />);
  await fill();
  const respond = vi.mocked(api).getMockImplementation()!;
  vi.mocked(api).mockImplementation(async (path, ...args) => {
    if (path.startsWith('v1/account/listing-drafts/') && args[0] === 'PUT')
      throw new ApiError('Войдите в аккаунт, чтобы продолжить.', 401);
    return respond(path, ...args);
  });
  fireEvent.click(
    screen.getByRole('button', { name: 'Перейти к фотографиям' }),
  );
  const link = await screen.findByRole('link', { name: 'Войти снова' });
  expect(link.getAttribute('href')).toBe('/account?action=publish');
  expect(screen.getByLabelText<HTMLInputElement>('Заголовок').value).toBe(
    'Квартира рядом с парком',
  );
  expect(
    screen.getByRole<HTMLButtonElement>('button', {
      name: 'Перейти к фотографиям',
    }).disabled,
  ).toBe(true);
  expect(
    vi.mocked(api).mock.calls.some(([path]) => path === 'v1/listings'),
  ).toBe(false);
});
test('agent can retry their agency lookup from a restored price step', async () => {
  const drafts = setup();
  const id = '11111111-1111-4111-8111-111111111111';
  const title = 'Квартира рядом с парком';
  drafts.set(id, {
    id,
    version: 1,
    form: {
      step: 3,
      category: 'apartment',
      deal: 'sale',
      region: 'moscow',
      organizationId: 'agency-1',
      locality: 'Москва',
      address: 'Москва, улица 1',
      longitude: '37.6',
      latitude: '55.7',
      attributes: { area: '40', floor: '5', floors: '12' },
      title,
      price: '11000000',
      terms: {},
    },
  });
  const base = vi.mocked(api).getMockImplementation()!;
  let firstAgencyRequest = true;
  vi.mocked(api).mockImplementation(async (path, ...args) => {
    if (path === 'v1/organizations' && firstAgencyRequest) {
      firstAgencyRequest = false;
      throw new ApiError('Service unavailable', 503);
    }
    return base(path, ...args);
  });
  const created = vi.fn();
  render(
    <NewListing
      sellerRole="agent"
      accountUserId="agent-1"
      initialDraftId={id}
      onCreated={created}
    />,
  );

  const advance = await screen.findByRole<HTMLButtonElement>('button', {
    name: 'Перейти к фотографиям',
  });
  expect(advance.disabled).toBe(true);
  expect(
    screen.getByRole<HTMLButtonElement>('button', {
      name: 'Изменить выбор на первом шаге',
    }).disabled,
  ).toBe(false);
  fireEvent.click(
    screen.getByRole('button', { name: 'Повторить загрузку агентств' }),
  );
  await waitFor(() => expect(advance.disabled).toBe(false));
  expect(screen.queryByText('Агентство: Город')).toBeNull();
  expect(screen.getByLabelText<HTMLInputElement>('Заголовок').value).toBe(
    title,
  );
  expect(screen.getByLabelText<HTMLInputElement>('Цена, ₽').value).toBe(
    '11000000',
  );
  expect(advance.disabled).toBe(false);

  fireEvent.click(advance);
  await waitFor(() => expect(created).toHaveBeenCalledWith('listing-1'));
  expect(api).toHaveBeenCalledWith(
    'v1/listings',
    'POST',
    expect.objectContaining({
      property: expect.objectContaining({ organizationId: 'agency-1' }),
      formDraft: expect.objectContaining({ id }),
    }),
    expect.anything(),
  );
});

test.each([
  { role: 'agent', replacement: '', step: 3 },
  { role: 'agency', replacement: 'agency-3', step: 2 },
  { role: 'agency', replacement: '', step: 3 },
])(
  'restored $role draft at step $step requires explicit representation when access is lost (replacement $replacement)',
  async ({ role, replacement, step }) => {
    const drafts = setup();
    const created = vi.fn();
    const initial = render(
      <NewListing sellerRole={role} onCreated={created} />,
    );
    await fill('sale', role === 'agent' ? 'agency-1' : undefined);
    if (step === 2)
      fireEvent.click(screen.getByRole('button', { name: 'Назад' }));
    fireEvent.click(
      screen.getByRole('button', { name: 'Сохранить в черновики' }),
    );
    await screen.findByText(/Черновик сохранён в кабинете/);
    expect([...drafts.values()][0]?.form.organizationId).toBe('agency-1');
    initial.unmount();
    const base = vi.mocked(api).getMockImplementation()!;
    vi.mocked(api).mockImplementation(async (path, ...args) =>
      path === 'v1/organizations'
        ? replacement
          ? [
              {
                id: replacement,
                name: 'Новое агентство',
                kind: 'agency',
                active: true,
                membership_active: true,
              },
            ]
          : []
        : base(path, ...args),
    );
    render(<NewListing sellerRole={role} onCreated={created} />);
    fireEvent.click(
      await screen.findByRole('button', { name: /Продолжить.*Квартира рядом/ }),
    );
    const advance = () =>
      screen.getByRole<HTMLButtonElement>('button', {
        name: /^(Указать адрес|Далее)/,
      });
    expect(
      (
        await screen.findByRole<HTMLButtonElement>('button', {
          name: step === 3 ? 'Перейти к фотографиям' : /^(Указать адрес|Далее)/,
        })
      ).disabled,
    ).toBe(true);
    fireEvent.click(
      await screen.findByRole('button', {
        name: 'Изменить выбор на первом шаге',
      }),
    );
    const who = await screen.findByRole<HTMLSelectElement>('combobox', {
      name: 'От чьего имени',
    });
    expect(document.activeElement).toBe(who);
    expect(who.selectedOptions[0]?.textContent).toContain('недоступно');
    if (role === 'agency' && !replacement) {
      expect(
        screen.queryByRole('option', { name: 'От своего имени' }),
      ).toBeNull();
      expect(advance().disabled).toBe(true);
      return;
    }
    const option = screen.getByRole<HTMLOptionElement>('option', {
      name: replacement ? 'Новое агентство' : 'От своего имени',
    });
    fireEvent.change(who, { target: { value: option.value } });
    await advanceStep(advance());
    expect(screen.getByLabelText<HTMLInputElement>('Адрес').value).toBe(
      'Москва, улица 1',
    );
    await advanceStep(advance());
    await advanceStep(advance());
    fireEvent.click(
      screen.getByRole('button', { name: 'Перейти к фотографиям' }),
    );
    await waitFor(() => expect(created).toHaveBeenCalledWith('listing-1'));
    const write = vi
      .mocked(api)
      .mock.calls.find(
        ([path, method]) => path === 'v1/listings' && method === 'POST',
      );
    const payload = write?.[2] as { property: { organizationId?: string } };
    expect(payload.property.organizationId).toBe(replacement || undefined);
  },
  12000,
);

test.each([false, true])(
  'restored coordinates stay until the address changes, including manual pins (%s)',
  async (suggested) => {
    setup();
    const initial = render(<NewListing onCreated={vi.fn()} />);
    await chooseApartment();
    await screen.findByLabelText('Площадь *');
    await advanceStep();
    fireEvent.change(screen.getByLabelText('Адрес'), {
      target: { value: 'улица 1' },
    });
    if (suggested) {
      fireEvent.click(screen.getByRole('button', { name: 'Найти адрес' }));
      fireEvent.click(
        await screen.findByRole('button', { name: 'Москва, улица 1' }),
      );
    } else {
      fireEvent.change(screen.getByLabelText('Долгота'), {
        target: { value: '37.6' },
      });
      fireEvent.change(screen.getByLabelText('Широта'), {
        target: { value: '55.7' },
      });
    }
    fireEvent.click(
      screen.getByRole('button', { name: 'Сохранить в черновики' }),
    );
    await screen.findByText(/Черновик сохранён в кабинете/);
    initial.unmount();
    render(<NewListing onCreated={vi.fn()} />);
    fireEvent.click(
      await screen.findByRole('button', { name: /Продолжить.*улица 1/ }),
    );
    await screen.findByRole('group', { name: 'Расположение' });
    const longitude = screen.getByLabelText<HTMLInputElement>('Долгота');
    const latitude = screen.getByLabelText<HTMLInputElement>('Широта');
    expect(longitude.value).not.toBe('');
    expect(latitude.value).not.toBe('');
    fireEvent.change(screen.getByLabelText('Адрес'), {
      target: { value: 'Москва, улица 2' },
    });
    expect(longitude.value).toBe('');
    expect(latitude.value).toBe('');
  },
);

test.each([
  ['Адрес', 'Садовая улица, 9'],
  ['Населённый пункт', 'Тула'],
  ['Регион', 'tula'],
])(
  'changing %s drops both typed coordinates before saving the draft',
  async (field, next) => {
    setup();
    render(
      <NewListing
        onCreated={vi.fn()}
        regions={[
          { code: 'moscow', name: 'Москва' },
          { code: 'tula', name: 'Тульская область' },
        ]}
      />,
    );
    await chooseApartment();
    await screen.findByLabelText('Площадь *');
    await advanceStep();
    const change = (name: string, value: string) =>
      fireEvent.change(screen.getByLabelText(name), { target: { value } });
    change('Регион', 'moscow');
    change('Населённый пункт', 'Москва');
    change('Адрес', 'Тверская улица, 19');
    change('Долгота', '37,6');
    change('Широта', '55,7');
    const lon = screen.getByLabelText<HTMLInputElement>('Долгота');
    const lat = screen.getByLabelText<HTMLInputElement>('Широта');
    expect([lon.value, lat.value]).toEqual(['37.6', '55.7']);
    change(field, next);
    expect([lon.value, lat.value]).toEqual(['', '']);
    fireEvent.click(
      screen.getByRole('button', { name: 'Сохранить в черновики' }),
    );
    await screen.findByText(/Черновик сохранён в кабинете/);
    const saved = vi
      .mocked(api)
      .mock.calls.filter(
        ([path, method]) =>
          path.startsWith('v1/account/listing-drafts') &&
          ['POST', 'PUT'].includes(String(method)),
      )
      .at(-1);
    expect(saved?.[2]).toMatchObject({ form: { longitude: '', latitude: '' } });
  },
);

test('pin before the first address survives typing, but not a subsequent move', async () => {
  setup();
  map.simulateSelection = true;
  const respond = vi.mocked(api).getMockImplementation()!;
  vi.mocked(api).mockImplementation(async (path, ...args) =>
    path === 'v1/geo/reverse-geocode' ? [] : respond(path, ...args),
  );
  render(<NewListing onCreated={vi.fn()} />);
  await chooseApartment();
  await screen.findByLabelText('Площадь *');
  await advanceStep();
  await act(async () => {
    fireEvent.click(
      screen.getByRole('button', { name: 'Подтвердить точку на карте' }),
    );
  });
  const lat = screen.getByLabelText<HTMLInputElement>('Широта');
  for (const [name, value] of [
    ['Адрес', 'Склад 7'],
    ['Населённый пункт', 'Москва'],
  ] as const) {
    const input = screen.getByLabelText(name);
    fireEvent.focus(input);
    for (let i = 1; i <= value.length; i++)
      fireEvent.change(input, { target: { value: value.slice(0, i) } });
    fireEvent.change(input, { target: { value: value.slice(0, -1) } });
    fireEvent.change(input, { target: { value } });
    fireEvent.blur(input);
    expect(lat.value).toBe('55.9501');
  }
  fireEvent.change(screen.getByLabelText('Адрес'), {
    target: { value: 'Склад 71' },
  });
  expect(lat.value).toBe('');
});

test('clearing a city keeps an exact suggestion from restoring the old point', async () => {
  setup();
  render(<NewListing standalone onCreated={vi.fn()} />);
  await chooseApartment();
  await screen.findByLabelText('Площадь *');
  await advanceStep();
  const address = screen.getByLabelText('Адрес');
  const city = screen.getByLabelText<HTMLInputElement>('Населённый пункт');
  const lat = screen.getByLabelText<HTMLInputElement>('Широта');
  fireEvent.change(address, { target: { value: 'Москва, улица 1' } });
  await waitFor(() => expect(lat.value).toBe('55.7'), { timeout: 2500 });
  fireEvent.change(city, { target: { value: '' } });
  expect(lat.value).toBe('');
  await screen.findByRole(
    'button',
    { name: 'Москва, улица 1' },
    { timeout: 2500 },
  );
  expect(city.value).toBe('');
  expect(lat.value).toBe('');
  fireEvent.click(
    screen.getByRole('button', { name: 'Сохранить в черновики' }),
  );
  await screen.findByText(/Черновик сохранён в кабинете/);
  const write = vi
    .mocked(api)
    .mock.calls.filter(
      ([path, m]) =>
        path.startsWith('v1/account/listing-drafts') &&
        ['POST', 'PUT'].includes(String(m)),
    )
    .at(-1);
  expect(write?.[2]).toMatchObject({
    form: {
      locality: '',
      addressScope: 'city-cleared',
      longitude: '',
      latitude: '',
    },
  });
});
test('an agency without an organization can open its setup section', async () => {
  setup();
  const respond = vi.mocked(api).getMockImplementation()!;
  vi.mocked(api).mockImplementation(async (path, ...args) =>
    path === 'v1/organizations' ? [] : respond(path, ...args),
  );
  render(<NewListing onCreated={vi.fn()} sellerRole="agency" />);
  const link = await screen.findByRole('link', {
    name: 'создайте агентство в кабинете',
  });
  expect(link.getAttribute('href')).toBe('/account#agencies');
  await chooseApartment();
  expect(
    (
      screen.getByRole('button', {
        name: /^(Указать адрес|Далее)/,
      }) as HTMLButtonElement
    ).disabled,
  ).toBe(true);
});
test('a revoked agency selection refreshes choices and keeps entered fields', async () => {
  setup();
  const respond = vi.mocked(api).getMockImplementation()!;
  let revoked = false;
  vi.mocked(api).mockImplementation(async (path, method, ...args) => {
    if (path === 'v1/listings' && method === 'POST') {
      revoked = true;
      throw new ApiError('Forbidden', 403);
    }
    if (path === 'v1/organizations' && revoked) return [];
    return respond(path, method, ...args);
  });
  render(<NewListing onCreated={vi.fn()} sellerRole="agent" />);
  await fill('sale', 'agency-1');
  fireEvent.click(
    screen.getByRole('button', { name: 'Перейти к фотографиям' }),
  );

  expect((await screen.findByRole('alert')).textContent).toContain(
    'Введённые данные сохранены в форме.',
  );
  await waitFor(() =>
    expect(
      vi.mocked(api).mock.calls.filter(([path]) => path === 'v1/organizations'),
    ).toHaveLength(2),
  );
  expect(
    screen.getByRole<HTMLButtonElement>('button', {
      name: /^(Указать адрес|Далее)/,
    }).disabled,
  ).toBe(true);
  const personal = await screen.findByRole<HTMLOptionElement>('option', {
    name: 'От своего имени',
  });
  fireEvent.change(screen.getByLabelText('От чьего имени'), {
    target: { value: personal.value },
  });
  await advanceStep();
  expect((screen.getByLabelText('Адрес') as HTMLInputElement).value).toBe(
    'Москва, улица 1',
  );
  await advanceStep();
  await advanceStep();
  expect((screen.getByLabelText('Заголовок') as HTMLInputElement).value).toBe(
    'Квартира рядом с парком',
  );
});
test('an agency account with multiple organizations submits the explicitly selected one', async () => {
  setup();
  const respond = vi.mocked(api).getMockImplementation()!;
  vi.mocked(api).mockImplementation(async (path, ...args) => {
    const result = await respond(path, ...args);
    if (path !== 'v1/organizations' || !Array.isArray(result)) return result;
    return [
      ...result,
      {
        id: 'agency-3',
        name: 'Квартал',
        kind: 'agency',
        active: true,
        membership_active: true,
      },
    ];
  });
  const created = vi.fn();
  render(<NewListing onCreated={created} sellerRole="agency" />);
  expect(screen.queryByLabelText('От чьего имени')).toBeNull();
  await chooseApartment();
  await screen.findByRole('option', { name: 'Квартал' });
  const representation = screen.getByLabelText(
    'От чьего имени',
  ) as HTMLSelectElement;
  expect(representation.value).toBe('');
  await screen.findByLabelText('Площадь *');
  expect(
    (
      screen.getByRole('button', {
        name: /^(Указать адрес|Далее)/,
      }) as HTMLButtonElement
    ).disabled,
  ).toBe(true);
  await fill('sale', 'agency-3');
  expect(screen.queryByLabelText('От чьего имени')).toBeNull();
  expect(screen.queryByText('Агентство: Квартал', { exact: true })).toBeNull();
  fireEvent.click(
    screen.getByRole('button', { name: 'Перейти к фотографиям' }),
  );
  await waitFor(() => expect(created).toHaveBeenCalledWith('listing-1'));
  expect(api).toHaveBeenCalledWith(
    'v1/listings',
    'POST',
    expect.objectContaining({
      property: expect.objectContaining({ organizationId: 'agency-3' }),
    }),
    expect.any(Object),
  );
});
test.each([
  { initialAgencyId: 'agency-1', available: true },
  { initialAgencyId: 'agency-2', available: false },
])(
  'an agent link asks for a choice only if the linked agency is unavailable ($initialAgencyId)',
  async ({ initialAgencyId, available }) => {
    setup();
    const created = vi.fn();
    render(
      <NewListing
        onCreated={created}
        sellerRole="agent"
        initialAgencyId={initialAgencyId}
      />,
    );
    if (!available) {
      expect(screen.queryByLabelText('От чьего имени')).toBeNull();
      await chooseApartment();
      const chooser = await screen.findByRole<HTMLSelectElement>('combobox', {
        name: 'От чьего имени',
      });
      expect(chooser.value).toBe('');
      expect(chooser.selectedOptions[0]?.textContent).toContain('недоступно');
      return;
    }

    await fill();
    expect(screen.queryByLabelText('От чьего имени')).toBeNull();
    expect(screen.queryByText('Агентство: Город')).toBeNull();
    fireEvent.click(
      screen.getByRole('button', { name: 'Перейти к фотографиям' }),
    );
    await waitFor(() => expect(created).toHaveBeenCalledWith('listing-1'));
    expect(api).toHaveBeenCalledWith(
      'v1/listings',
      'POST',
      expect.objectContaining({
        property: expect.objectContaining({ organizationId: initialAgencyId }),
      }),
      expect.any(Object),
    );
  },
);
test('an old agency link requires a personal choice before a developer continues', async () => {
  setup();
  render(
    <NewListing
      onCreated={vi.fn()}
      sellerRole="developer"
      initialAgencyId="agency-1"
    />,
  );
  await chooseApartment();
  await screen.findByLabelText('Площадь *');
  const next = screen.getByRole<HTMLButtonElement>('button', {
    name: /^(Указать адрес|Далее)/,
  });
  expect(next.disabled).toBe(true);
  const chooser = await screen.findByRole('combobox', {
    name: 'От чьего имени',
  });
  fireEvent.change(chooser, { target: { value: 'personal' } });
  expect(next.disabled).toBe(false);
  await advanceStep(next);
  expect(screen.getByRole('group', { name: 'Расположение' })).toBeTruthy();
});

test('a developer can create a listing for an active company they belong to', async () => {
  setup();
  const respond = vi.mocked(api).getMockImplementation()!;
  vi.mocked(api).mockImplementation(async (path, ...args) => {
    const result = await respond(path, ...args);
    if (path !== 'v1/organizations' || !Array.isArray(result)) return result;
    return [
      ...result,
      {
        id: 'developer-1',
        name: 'Стройка',
        kind: 'developer',
        active: true,
        membership_active: true,
      },
      {
        id: 'developer-inactive',
        name: 'Другое строительство',
        kind: 'developer',
        active: true,
        membership_active: false,
      },
    ];
  });

  const created = vi.fn();
  render(<NewListing onCreated={created} sellerRole="developer" />);
  await chooseApartment();
  await screen.findByRole('option', { name: 'Стройка' });
  expect(
    screen.queryByRole('option', { name: 'Другое строительство' }),
  ).toBeNull();
  expect(screen.queryByRole('option', { name: 'Город' })).toBeNull();
  fireEvent.change(screen.getByLabelText('От чьего имени'), {
    target: { value: 'developer-1' },
  });
  await fill();
  fireEvent.click(
    screen.getByRole('button', { name: 'Перейти к фотографиям' }),
  );
  await waitFor(() => expect(created).toHaveBeenCalledWith('listing-1'));
  expect(api).toHaveBeenCalledWith(
    'v1/listings',
    'POST',
    expect.objectContaining({
      property: expect.objectContaining({ organizationId: 'developer-1' }),
    }),
    expect.any(Object),
  );
});

test('an agency account defaults to its only active organization', async () => {
  setup();
  const created = vi.fn();
  render(<NewListing onCreated={created} sellerRole="agency" />);
  await fill();
  expect(screen.queryByLabelText('От чьего имени')).toBeNull();
  expect(screen.queryByText('Агентство: Город')).toBeNull();
  fireEvent.click(
    screen.getByRole('button', { name: 'Перейти к фотографиям' }),
  );
  await waitFor(() => expect(created).toHaveBeenCalledWith('listing-1'));
  expect(api).toHaveBeenCalledWith(
    'v1/listings',
    'POST',
    expect.objectContaining({
      property: expect.objectContaining({ organizationId: 'agency-1' }),
    }),
    expect.any(Object),
  );
});
test.each([
  { organizationId: 'agency-1', contextId: 'agency-3' },
  { organizationId: '', contextId: 'agency-1' },
])(
  'an agency cabinet restores the saved author of a draft ($organizationId)',
  async ({ organizationId, contextId }) => {
    const records = setup();
    const respond = vi.mocked(api).getMockImplementation()!;
    if (contextId === 'agency-3') {
      vi.mocked(api).mockImplementation(async (path, ...args) => {
        const result = await respond(path, ...args);
        if (path !== 'v1/organizations' || !Array.isArray(result))
          return result;
        return [
          ...result,
          {
            id: 'agency-3',
            name: 'Квартал',
            kind: 'agency',
            active: true,
            membership_active: true,
          },
        ];
      });
    }
    const draftId = 'older-draft';
    const title = 'Черновик с сохранённым автором';
    records.set(draftId, {
      id: draftId,
      version: 1,
      updated_at: '2026-03-20T08:00:00.000Z',
      form: {
        step: 3,
        category: 'apartment',
        deal: 'sale',
        region: 'moscow',
        organizationId,
        locality: 'Москва',
        address: 'Москва, улица 1',
        longitude: '37.6',
        latitude: '55.7',
        attributes: { area: '40', floor: '5', floors: '12' },
        title,
        price: '11000000',
        terms: {},
      },
    });
    render(
      <NewListing
        accountUserId="agent-1"
        initialAgencyId={contextId}
        initialDraftId={draftId}
        sellerRole="agency"
        onCreated={vi.fn()}
      />,
    );
    const advance = await screen.findByRole<HTMLButtonElement>('button', {
      name: 'Перейти к фотографиям',
    });
    expect(screen.getByLabelText<HTMLInputElement>('Заголовок').value).toBe(
      title,
    );

    if (!organizationId) {
      expect(advance.disabled).toBe(true);
      fireEvent.click(
        screen.getByRole('button', { name: 'Сохранить в черновики' }),
      );
      expect(
        vi.mocked(api).mock.calls.filter(([, method]) => method === 'PUT'),
      ).toHaveLength(0);
      expect(records.get(draftId)?.form.organizationId).toBe('');
      return;
    }

    expect(screen.queryByLabelText('От чьего имени')).toBeNull();
    fireEvent.click(advance);
    await waitFor(() =>
      expect(api).toHaveBeenCalledWith(
        'v1/listings',
        'POST',
        expect.objectContaining({
          property: expect.objectContaining({ organizationId }),
          formDraft: expect.objectContaining({ id: draftId }),
        }),
        expect.anything(),
      ),
    );
  },
);
test('commercial offers select their subtype before moving to the address', async () => {
  setup();
  const created = vi.fn();
  render(<NewListing onCreated={created} />);
  fireEvent.click(screen.getByRole('button', { name: 'Продать' }));
  fireEvent.click(
    await screen.findByRole('button', { name: 'Коммерческая недвижимость' }),
  );
  const subtype = await screen.findByLabelText('Тип коммерческого помещения *');
  await advanceStep();
  expect(screen.getByRole('group', { name: 'Тип недвижимости' })).toBeTruthy();
  fireEvent.change(subtype, { target: { value: 'Склад' } });
  await advanceStep();
  expect(
    await screen.findByRole('group', { name: 'Расположение' }),
  ).toBeTruthy();
  for (const [label, value] of [
    ['Адрес', 'Москва, улица 1'],
    ['Населённый пункт', 'Москва'],
    ['Долгота', '37.6'],
    ['Широта', '55.7'],
  ])
    fireEvent.change(screen.getByLabelText(label!), { target: { value } });
  const back = () =>
    fireEvent.click(screen.getByRole('button', { name: 'Назад' }));
  await advanceStep();
  fireEvent.change(screen.getByLabelText('Площадь *'), {
    target: { value: '40' },
  });
  fireEvent.change(screen.getByLabelText('Этаж'), { target: { value: '8' } });
  fireEvent.change(screen.getByLabelText('Этажей'), { target: { value: '5' } });
  back();
  back();
  fireEvent.change(screen.getByLabelText('Тип коммерческого помещения *'), {
    target: { value: 'Коммерческая земля' },
  });
  await advanceStep();
  await advanceStep();
  const landArea = screen.getByLabelText('Площадь участка, м² *');
  const landForm = landArea.closest('form');
  if (!landForm) throw new Error('Listing form is missing');
  fireEvent.change(landArea, { target: { value: '' } });
  fireEvent.submit(landForm);
  expect(screen.getByRole('alert').textContent).toBe(
    'Заполните: Площадь участка, м²',
  );
  fireEvent.change(landArea, { target: { value: '0' } });
  await advanceStep();
  expect(screen.getByRole('alert').textContent).toBe(
    'Укажите значение больше нуля в поле «Площадь участка, м²».',
  );
  fireEvent.change(landArea, { target: { value: '40' } });
  await advanceStep();
  expect(screen.getByRole('group', { name: 'Цена и условия' })).toBeTruthy();
  expect(screen.queryByLabelText('Описание')).toBeNull();
  fireEvent.change(screen.getByLabelText('Заголовок'), {
    target: { value: 'Коммерческий участок' },
  });
  fireEvent.change(screen.getByLabelText('Цена, ₽'), {
    target: { value: '5000000' },
  });
  fireEvent.click(
    screen.getByRole('button', { name: 'Перейти к фотографиям' }),
  );
  await waitFor(() => expect(created).toHaveBeenCalledWith('listing-1'));
  expect(api).toHaveBeenCalledWith(
    'v1/listings',
    'POST',
    expect.objectContaining({
      property: expect.objectContaining({
        attributes: {
          area: 40,
          commercial_property_type: 'Коммерческая земля',
        },
      }),
    }),
    expect.any(Object),
  );
});

function mockDeviceLocation(
  getCurrentPosition: Geolocation['getCurrentPosition'],
) {
  const previous = Object.getOwnPropertyDescriptor(navigator, 'geolocation');
  const locate = vi.fn(getCurrentPosition);
  Object.defineProperty(navigator, 'geolocation', {
    configurable: true,
    value: { getCurrentPosition: locate },
  });
  onTestFinished(() => {
    if (previous) Object.defineProperty(navigator, 'geolocation', previous);
    else Reflect.deleteProperty(navigator, 'geolocation');
  });
  return locate;
}

const devicePosition = {
  coords: { latitude: 55.7606, longitude: 37.6112, accuracy: 18 },
} as GeolocationPosition;
const nearbyAddress = {
  formatted: 'Москва, Тверская улица, 9',
  locality: 'Москва',
  regionCode: 'moscow',
  latitude: 55.7608,
  longitude: 37.6114,
};

test('merges only identical address points and lets the user choose a distinct building', async () => {
  setup();
  const respond = vi.mocked(api).getMockImplementation()!;
  const other = { ...nearbyAddress, latitude: 55.7609 };
  vi.mocked(api).mockImplementation(async (path, ...args) =>
    path === 'v1/geo/nominatim'
      ? {
          status: 'ok',
          candidates: [nearbyAddress, { ...nearbyAddress }, other],
        }
      : respond(path, ...args),
  );
  render(<NewListing standalone onCreated={vi.fn()} />);
  await chooseApartment();
  await screen.findByLabelText('Площадь *');
  await advanceStep();
  fireEvent.change(screen.getByLabelText('Адрес'), {
    target: { value: nearbyAddress.formatted },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Найти адрес' }));
  const choices = within(
    await screen.findByRole('list', { name: 'Найденные адреса' }),
  );
  expect(choices.getAllByRole('button')).toHaveLength(2);
  expect(choices.getByRole('button', { name: /Широта 55,7608/ })).toBeTruthy();
  fireEvent.click(choices.getByRole('button', { name: /Широта 55,7609/ }));
  expect(screen.getByLabelText<HTMLInputElement>('Широта').value).toBe(
    '55.7609',
  );
});

test('locating the device fills an empty address with the nearest known house', async () => {
  setup();
  const respond = vi.mocked(api).getMockImplementation()!;
  vi.mocked(api).mockImplementation(async (path, ...args) =>
    path === 'v1/geo/reverse-geocode'
      ? [nearbyAddress]
      : respond(path, ...args),
  );
  const locate = mockDeviceLocation((resolve) => resolve(devicePosition));
  render(<NewListing onCreated={vi.fn()} />);
  await chooseApartment();
  await screen.findByLabelText('Площадь *');
  await advanceStep();
  expect(locate).not.toHaveBeenCalled();
  const nearby = screen.getByRole('link', {
    name: /Посмотреть объявления рядом/,
  });
  expect(nearby.getAttribute('href')).toBe('/search?mode=map');
  expect(nearby.getAttribute('target')).toBe('_blank');
  fireEvent.click(
    screen.getByRole('button', { name: 'Определить адрес объекта' }),
  );
  await screen.findByText('Проверьте найденный адрес и точку на карте.');
  expect(api).toHaveBeenCalledWith(
    'v1/geo/reverse-geocode',
    'POST',
    { latitude: 55.7606, longitude: 37.6112 },
    { requireSession: true },
  );
  expect(screen.getByLabelText<HTMLInputElement>('Адрес').value).toBe(
    'Москва, Тверская улица, 9',
  );
  expect(
    screen.getByLabelText<HTMLInputElement>('Населённый пункт').value,
  ).toBe('Москва');
  expect(screen.getByLabelText<HTMLInputElement>('Широта').value).toBe(
    '55.7608',
  );
});

test('a standalone address suggestion fills only empty house fields and keeps manual changes when replaced', async () => {
  const drafts = setup();
  const firstAddress = {
    ...nearbyAddress,
    houseHints: {
      floors: 9,
      building_year: 1980,
      building_type: 'Кирпичный',
      ceiling_height: 3,
      highway_distance: 2,
      metro_walk_minutes: 4,
    },
  };
  const secondAddress = {
    ...firstAddress,
    formatted: 'Москва, Тверская улица, 11',
    latitude: 55.7609,
    district: 'Тверской',
    houseHints: { floors: 14, building_year: 2006, building_type: 'Другой' },
  };
  let suggestion: typeof firstAddress | typeof secondAddress = firstAddress;
  const respond = vi.mocked(api).getMockImplementation()!;
  vi.mocked(api).mockImplementation(async (path, ...args) => {
    if (path === 'v1/geo/reverse-geocode') return [suggestion];
    if (path === 'v1/categories/apartment/attributes')
      return [
        ...((await respond(path, ...args)) as object[]),
        {
          code: 'building_year',
          name: 'Год постройки',
          kind: 'number',
          required: false,
          options: [],
        },
        {
          code: 'building_type',
          name: 'Тип дома',
          kind: 'enum',
          required: false,
          options: ['Кирпичный'],
        },
      ];
    return respond(path, ...args);
  });
  mockDeviceLocation((resolve) => resolve(devicePosition));
  render(<NewListing standalone onCreated={vi.fn()} />);
  await chooseApartment();
  await screen.findByLabelText('Площадь *');
  await advanceStep();
  function locate() {
    fireEvent.click(
      screen.getByRole('button', { name: 'Определить адрес объекта' }),
    );
  }
  locate();
  const houseHint = await screen.findByText(
    /Из адресной подсказки заполнены характеристики/,
  );
  expect(houseHint.textContent).toContain('Этажей — 9');
  expect(houseHint.textContent).toContain('Год постройки — 1980');
  expect(houseHint.textContent).toContain('Тип дома — Кирпичный');
  await advanceStep(screen.getByRole('button', { name: 'К характеристикам' }));
  const floors = screen.getByLabelText<HTMLInputElement>('Этажей *');
  fireEvent.change(floors, { target: { value: '10' } });
  fireEvent.change(floors, { target: { value: '9' } });
  fireEvent.click(screen.getByRole('button', { name: 'Назад' }));

  suggestion = secondAddress;
  locate();
  fireEvent.click(
    await screen.findByRole('button', { name: 'Использовать найденный адрес' }),
  );
  const updatedHint = await screen.findByText(
    /Из адресной подсказки заполнены характеристики/,
  );
  expect(updatedHint.textContent).toContain('Год постройки — 2006');
  expect(updatedHint.textContent).not.toContain('Этажей');
  expect(updatedHint.textContent).not.toContain('Тип дома');
  const district = screen.getByLabelText<HTMLInputElement>('Район');
  expect(district.value).toBe('Тверской');
  fireEvent.change(district, { target: { value: 'Уточнённый район' } });
  await advanceStep(
    screen.getByRole('button', { name: 'Сохранить в черновики' }),
  );
  expect([...drafts.values()][0]?.form).toMatchObject({
    address: secondAddress.formatted,
    district: 'Уточнённый район',
    attributes: { floors: '9', building_year: '2006' },
    houseAutofill: { building_year: '2006' },
  });
  expect([...drafts.values()][0]?.form.attributes).not.toHaveProperty(
    'building_type',
  );
});

test.each(['existing address', 'address entered during lookup'])(
  'device location preserves the %s',
  async (scenario) => {
    setup();
    const respond = vi.mocked(api).getMockImplementation()!;
    let finish!: (value: [typeof nearbyAddress]) => void;
    const pending = new Promise<[typeof nearbyAddress]>((resolve) => {
      finish = resolve;
    });
    vi.mocked(api).mockImplementation(async (path, ...args) =>
      path === 'v1/geo/reverse-geocode' ? pending : respond(path, ...args),
    );
    mockDeviceLocation((resolve) => resolve(devicePosition));
    render(<NewListing onCreated={vi.fn()} />);
    await chooseApartment();
    await screen.findByLabelText('Площадь *');
    await advanceStep();
    const address = screen.getByLabelText<HTMLInputElement>('Адрес');
    function typeAddress() {
      fireEvent.change(address, { target: { value: 'Садовая улица, 11' } });
    }
    if (scenario === 'existing address') typeAddress();
    fireEvent.click(
      screen.getByRole('button', { name: 'Определить адрес объекта' }),
    );
    if (scenario === 'address entered during lookup') typeAddress();
    await act(async () => finish([nearbyAddress]));
    expect(address.value).toBe('Садовая улица, 11');
    const candidate = screen.queryByRole('button', {
      name: 'Использовать найденный адрес',
    });
    if (scenario === 'existing address') {
      expect(candidate).not.toBeNull();
      fireEvent.click(candidate!);
      expect(address.value).toBe(nearbyAddress.formatted);
    } else {
      expect(candidate).toBeNull();
    }
  },
);

test('with no address in range, the user can place the device point and enter the address', async () => {
  setup();
  const respond = vi.mocked(api).getMockImplementation()!;
  vi.mocked(api).mockImplementation(async (path, ...args) =>
    path === 'v1/geo/reverse-geocode' ? [] : respond(path, ...args),
  );
  mockDeviceLocation((resolve) => resolve(devicePosition));
  render(<NewListing onCreated={vi.fn()} />);
  await chooseApartment();
  await screen.findByLabelText('Площадь *');
  await advanceStep();
  fireEvent.click(
    screen.getByRole('button', { name: 'Определить адрес объекта' }),
  );
  const usePoint = await screen.findByRole('button', {
    name: 'Поставить точку на карте',
  });
  const latitude = screen.getByLabelText<HTMLInputElement>('Широта');
  expect(latitude.value).toBe('');
  fireEvent.click(usePoint);
  expect(latitude.value).toBe('55.7606');
  expect(screen.getByLabelText<HTMLInputElement>('Адрес').value).toBe('');
});

test('declining device location keeps the entered address and manual controls', async () => {
  setup();
  mockDeviceLocation((_resolve, reject) =>
    reject?.({ code: 1 } as GeolocationPositionError),
  );
  render(<NewListing onCreated={vi.fn()} />);
  await chooseApartment();
  await screen.findByLabelText('Площадь *');
  await advanceStep();
  const address = screen.getByLabelText<HTMLInputElement>('Адрес');
  fireEvent.change(address, { target: { value: 'Садовая улица, 11' } });
  fireEvent.click(
    screen.getByRole('button', { name: 'Определить адрес объекта' }),
  );
  await screen.findByText(/Разрешите доступ к местоположению/);
  expect(address.value).toBe('Садовая улица, 11');
  expect(screen.getByRole('button', { name: 'Найти адрес' })).toBeTruthy();
  expect(
    vi
      .mocked(api)
      .mock.calls.some(([path]) => path === 'v1/geo/reverse-geocode'),
  ).toBe(false);
});

const privateHint = 'Укажите адрес до номера дома, без номера квартиры.';
const privateAddress = 'Москва, Тверская улица, д. 8, кв. 9876';
const buildingAddress = 'Москва, 4-й квартал, д. 8/2, корп. 3, стр. 1';

test('private address prevents automatic GET and explicit POST until corrected', async () => {
  setup();
  const respond = vi.mocked(api).getMockImplementation()!;
  vi.mocked(api).mockImplementation(async (path, ...args) => {
    if (path === 'v1/geo/nominatim') return { status: 'ok', candidates: [] };
    return respond(path, ...args);
  });
  render(<NewListing standalone onCreated={vi.fn()} />);
  await chooseApartment('Сдать надолго');
  await screen.findByLabelText('Площадь *');
  await advanceStep();
  const address = screen.getByLabelText('Адрес');
  const search = screen.getByRole('button', { name: 'Найти адрес' });
  const calls = () =>
    vi
      .mocked(api)
      .mock.calls.filter(
        ([path]) =>
          path.startsWith('v1/geo/geocode?') || path === 'v1/geo/nominatim',
      );
  fireEvent.change(address, { target: { value: privateAddress } });
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 750));
  });
  await act(async () => {
    fireEvent.keyDown(address, { key: 'Enter' });
  });
  await advanceStep(search);
  expect(calls()).toHaveLength(0);
  expect(address).toHaveProperty('value', privateAddress);
  expect(document.activeElement).toBe(address);
  expect(screen.getAllByText(privateHint)).toHaveLength(1);
  fireEvent.change(address, { target: { value: buildingAddress } });
  expect(screen.queryByText(privateHint)).toBeNull();
  await waitFor(() => expect(calls()).toHaveLength(1), { timeout: 3000 });
  expect(calls()[0]![0]).toContain('v1/geo/geocode?');
  await act(async () => {
    fireEvent.keyDown(address, { key: 'Enter' });
  });
  expect(calls()[1]?.[0]).toBe('v1/geo/nominatim');
  expect(calls()[1]?.[2]).toEqual({ q: buildingAddress });
});

test.each([
  ['Адрес', 'address', privateAddress],
  ['Населённый пункт', 'locality', 'Москва, квартира №123'],
  ['Район', 'district', 'Тверской, комн. 47'],
] as const)(
  'private address in %s stays editable and blocks submission with coordinates',
  async (label, field, value) => {
    const drafts = setup();
    const id = '11111111-1111-4111-8111-111111111111';
    drafts.set(id, {
      id,
      version: 1,
      form: {
        step: 2,
        category: 'apartment',
        deal: 'long_rent',
        region: 'moscow',
        organizationId: '',
        locality: 'Москва',
        address: buildingAddress,
        longitude: '37.6',
        latitude: '55.7',
        attributes: { area: '40', floor: '4', floors: '9' },
        title: '',
        price: '',
        terms: {},
        [field]: value,
      },
    });
    render(
      <NewListing
        standalone
        initialDraftId={id}
        accountUserId="owner-a"
        onCreated={vi.fn()}
      />,
    );
    const submit = await screen.findByRole('button', {
      name: 'Перейти к фотографиям',
    });
    expect(screen.queryByText(privateHint)).toBeNull();
    await advanceStep(submit);
    expect(
      vi
        .mocked(api)
        .mock.calls.some(
          ([path, method]) => path === 'v1/listings' && method === 'POST',
        ),
    ).toBe(false);
    const target = screen.getByLabelText(label);
    expect(document.activeElement).toBe(target);
    expect(target).toHaveProperty('value', value);
    expect(target.getAttribute('aria-invalid')).toBe('true');
    expect(screen.getAllByText(privateHint)).toHaveLength(1);
    await advanceStep(screen.getByRole('button', { name: 'Найти адрес' }));
    expect(
      vi
        .mocked(api)
        .mock.calls.some(
          ([path]) =>
            path.startsWith('v1/geo/geocode?') || path === 'v1/geo/nominatim',
        ),
    ).toBe(false);
    await advanceStep(
      screen.getByRole('button', { name: 'К характеристикам' }),
    );
    expect(document.activeElement).toBe(target);
    await advanceStep(
      screen.getByRole('button', { name: 'Сохранить в черновики' }),
    );
    expect(drafts.get(id)?.form[field]).toBe(value);
    fireEvent.change(target, {
      target: { value: field === 'address' ? buildingAddress : 'Москва' },
    });
    expect(screen.queryByText(privateHint)).toBeNull();
    expect(target.getAttribute('aria-invalid')).toBeNull();
  },
);

test('selecting a geocoded address fills its locality and coordinates', async () => {
  setup();
  render(<NewListing onCreated={vi.fn()} />);
  await chooseApartment();
  await screen.findByLabelText('Площадь *');
  await advanceStep();
  fireEvent.change(screen.getByLabelText('Адрес'), {
    target: { value: 'улица 1' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Найти адрес' }));
  const suggestion = await screen.findByRole('button', {
    name: 'Москва, улица 1',
  });
  expect(screen.queryByRole('button', { name: 'Тула, улица 1' })).toBeNull();
  fireEvent.click(suggestion);
  expect(
    (screen.getByLabelText('Населённый пункт') as HTMLInputElement).value,
  ).toBe('Москва');
  expect((screen.getByLabelText('Долгота') as HTMLInputElement).value).toBe(
    '37.6',
  );
  expect((screen.getByLabelText('Широта') as HTMLInputElement).value).toBe(
    '55.7',
  );
  fireEvent.change(screen.getByLabelText('Адрес'), {
    target: { value: 'Москва, улица 2' },
  });
  expect((screen.getByLabelText('Долгота') as HTMLInputElement).value).toBe('');
  expect((screen.getByLabelText('Широта') as HTMLInputElement).value).toBe('');
});
test('the location step rejects a blank locality before continuing', async () => {
  setup();
  render(<NewListing onCreated={vi.fn()} />);
  await chooseApartment();
  await screen.findByLabelText('Площадь *');
  await advanceStep();
  for (const [label, value] of [
    ['Адрес', 'Москва, улица 1'],
    ['Населённый пункт', '   '],
    ['Долгота', '0'],
    ['Широта', '0'],
  ] as const)
    fireEvent.change(screen.getByLabelText(label), { target: { value } });
  await advanceStep();
  expect((await screen.findByRole('alert')).textContent).toContain(
    'Укажите населённый пункт',
  );
  fireEvent.change(screen.getByLabelText('Населённый пункт'), {
    target: { value: 'Москва' },
  });
  await advanceStep();
  expect(screen.queryByRole('alert')).toBeNull();
  expect(
    screen.getByRole('group', { name: 'Характеристики объекта' }),
  ).toBeTruthy();
});
test('a pending address lookup is ignored after the region changes', async () => {
  setup();
  const respond = vi.mocked(api).getMockImplementation()!;
  let finish!: (value: unknown) => void;
  const pending = new Promise((resolve) => {
    finish = resolve;
  });
  vi.mocked(api).mockImplementation(async (path, ...args) =>
    path.startsWith('v1/geo/geocode?') ? pending : respond(path, ...args),
  );
  render(<NewListing onCreated={vi.fn()} />);
  await chooseApartment();
  await screen.findByLabelText('Площадь *');
  await advanceStep();
  fireEvent.change(screen.getByLabelText('Адрес'), {
    target: { value: 'улица 1' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Найти адрес' }));
  await screen.findByRole('button', { name: 'Ищем адрес…' });
  fireEvent.change(screen.getByLabelText('Регион'), {
    target: { value: 'moscow_oblast' },
  });
  await act(async () => {
    finish([
      {
        formatted: 'Москва, улица 1',
        locality: 'Москва',
        longitude: 37.6,
        latitude: 55.7,
      },
    ]);
  });
  expect(screen.queryByRole('list', { name: 'Найденные адреса' })).toBeNull();
  expect((screen.getByLabelText('Адрес') as HTMLInputElement).value).toBe(
    'улица 1',
  );
  expect((screen.getByLabelText('Долгота') as HTMLInputElement).value).toBe('');
  expect(screen.getByRole('button', { name: 'Найти адрес' })).toBeTruthy();
});
test('a coordinate correction or a repeated house selection keeps the manual district until the address changes', async () => {
  map.simulateSelection = true;
  setup();
  const respond = vi.mocked(api).getMockImplementation()!;
  const match = { ...nearbyAddress, district: ' ', houseHints: { floors: 12 } };
  vi.mocked(api).mockImplementation(async (path, ...args) => {
    if (path === 'v1/geo/nominatim')
      return { candidates: [match], status: 'ok' };
    if (path === 'v1/geo/reverse-geocode') return [match];
    return respond(path, ...args);
  });
  render(<NewListing standalone onCreated={vi.fn()} />);
  await chooseApartment();
  await screen.findByLabelText('Площадь *');
  await advanceStep();
  const address = screen.getByLabelText('Адрес');
  fireEvent.change(address, { target: { value: match.formatted } });
  async function selectHouse() {
    fireEvent.click(screen.getByRole('button', { name: 'Найти адрес' }));
    fireEvent.click(
      await screen.findByRole('button', { name: match.formatted }),
    );
  }
  await selectHouse();
  const district = () => screen.getByLabelText<HTMLInputElement>('Район');
  fireEvent.change(district(), { target: { value: 'Тверской' } });
  for (const [label, value] of [
    ['Долгота', '37.62'],
    ['Широта', '55.75'],
  ] as const) {
    fireEvent.change(screen.getByLabelText(label), { target: { value } });
    expect(district().value).toBe('Тверской');
  }
  await selectHouse();
  expect(district().value).toBe('Тверской');
  expect(
    screen.getByText(/Из адресной подсказки заполнены характеристики/)
      .textContent,
  ).toContain('Этажей — 12');
  await act(async () => {
    fireEvent.click(
      screen.getByRole('button', { name: 'Подтвердить точку на карте' }),
    );
  });
  expect(district().value).toBe('Тверской');
  fireEvent.change(address, {
    target: { value: 'Москва, Тверская улица, 11' },
  });
  expect(district().value).toBe('');
});

test('a standalone address fills the region and city and keeps the selected map point', async () => {
  map.simulateSelection = true;
  const drafts = setup();
  const address = {
    formatted: 'Долгопрудный, Новый бульвар, 22',
    locality: 'Долгопрудный',
    regionCode: 'moscow_oblast',
    latitude: 55.9487,
    longitude: 37.4901,
  };
  const respond = vi.mocked(api).getMockImplementation()!;
  vi.mocked(api).mockImplementation(async (path, ...args) => {
    if (path === 'v1/geo/nominatim')
      return { candidates: [address], status: 'ok' };
    if (path.startsWith('v1/geo/geocode?')) return [address];
    if (path === 'v1/geo/reverse-geocode')
      return [{ ...address, formatted: 'Долгопрудный, Новый бульвар, 24' }];
    return respond(path, ...args);
  });
  render(<NewListing standalone accountUserId="owner-a" onCreated={vi.fn()} />);
  await chooseApartment();
  await screen.findByLabelText('Площадь *');
  await advanceStep();
  const manual = screen.getByText('Уточнить адрес вручную').closest('details');
  expect(manual?.open).toBe(false);
  fireEvent.change(screen.getByLabelText('Адрес'), {
    target: { value: address.formatted },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Найти адрес' }));
  fireEvent.click(
    await screen.findByRole('button', { name: address.formatted }),
  );
  expect(api).toHaveBeenCalledWith(
    'v1/geo/nominatim',
    'POST',
    { q: address.formatted },
    { requireSession: true },
  );
  expect(screen.getByLabelText<HTMLSelectElement>('Регион').value).toBe(
    'moscow_oblast',
  );
  expect(
    screen.getByLabelText<HTMLInputElement>('Населённый пункт').value,
  ).toBe('Долгопрудный');
  expect(manual?.open).toBe(false);
  fireEvent.change(screen.getByLabelText('Район'), {
    target: { value: 'Другой район' },
  });
  await act(async () =>
    fireEvent.click(
      screen.getByRole('button', { name: 'Подтвердить точку на карте' }),
    ),
  );
  expect(screen.getByLabelText<HTMLInputElement>('Район').value).toBe('');
  await advanceStep(
    screen.getByRole('button', { name: 'Сохранить в черновики' }),
  );
  expect([...drafts.values()][0]?.form).toMatchObject({
    address: 'Долгопрудный, Новый бульвар, 24',
    locality: 'Долгопрудный',
    region: 'moscow_oblast',
    latitude: '55.9501',
    longitude: '37.4948',
  });
});

test.each([
  { change: 'same address', selection: {}, keep: true },
  { change: 'same address and map point', selection: {}, keep: true },
  {
    change: 'different house at the same point',
    selection: { formatted: 'Москва, Тверская улица, 11' },
    keep: false,
  },
  {
    change: 'different point for the same address',
    selection: { longitude: 37.6201 },
    keep: false,
  },
])(
  'address lookup by Enter in a restored rental draft: $change',
  async ({ change, selection, keep }) => {
    const drafts = setup();
    map.simulateSelection = change === 'same address and map point';
    const original = map.simulateSelection
      ? { ...nearbyAddress, latitude: 55.9501, longitude: 37.4948 }
      : nearbyAddress;
    const id = '11111111-1111-4111-8111-111111111111';
    const stations = {
      metro: 'Тверская',
      metro_walk_minutes: '9',
      metro_transit_minutes: '12',
      additional_metro: 'Пушкинская',
      additional_metro_walk_minutes: '14',
      additional_metro_transit_minutes: '8',
    };
    drafts.set(id, {
      id,
      version: 1,
      form: {
        step: 1,
        category: 'apartment',
        deal: 'long_rent',
        region: nearbyAddress.regionCode,
        organizationId: '',
        locality: nearbyAddress.locality,
        address: nearbyAddress.formatted,
        longitude: String(original.longitude),
        latitude: String(original.latitude),
        coordinatesFromSuggestion: true,
        attributes: { ...stations, area: '40', floors: '9', floor: '4' },
        houseAutofill: { floors: '9' },
        title: '',
        price: '',
        terms: {},
      },
    });
    const candidate = {
      ...original,
      ...selection,
      houseHints: { floors: 12 },
    };
    const respond = vi.mocked(api).getMockImplementation()!;
    vi.mocked(api).mockImplementation(async (path, ...args) => {
      if (path === 'v1/categories/apartment/attributes')
        return [
          ...((await respond(path, ...args)) as object[]),
          ...Object.keys(stations).map((code) => ({
            code,
            name: code,
            kind: code.endsWith('_minutes') ? 'number' : 'string',
            required: false,
            options: [],
          })),
        ];
      if (path === 'v1/geo/nominatim')
        return { status: 'ok', candidates: [candidate] };
      if (path === 'v1/geo/reverse-geocode')
        return [{ ...candidate, latitude: candidate.latitude + 0.0001 }];
      if (path === 'v1/geo/travel-time/stations') return { routes: [] };
      return respond(path, ...args);
    });
    const view = () => (
      <NewListing
        standalone
        initialDraftId={id}
        accountUserId="owner-a"
        onCreated={vi.fn()}
      />
    );
    const first = render(view());
    await screen.findByText('Метро и МЦД');
    const address = screen.getByLabelText('Адрес');
    fireEvent.keyDown(address, { key: 'Enter' });
    fireEvent.click(
      await screen.findByRole('button', { name: candidate.formatted }),
    );
    expect(document.activeElement).toBe(address);
    if (map.simulateSelection) {
      await act(async () => {
        fireEvent.click(
          screen.getByRole('button', { name: 'Подтвердить точку на карте' }),
        );
      });
    }
    await advanceStep(
      screen.getByRole('button', { name: 'Сохранить в черновики' }),
    );
    const saved = drafts.get(id)!.form;
    expect(saved).toMatchObject({
      address: candidate.formatted,
      longitude: String(candidate.longitude),
      latitude: String(candidate.latitude),
      attributes: { area: '40', floor: '4' },
    });
    expect(saved.attributes).toEqual({
      area: '40',
      floor: '4',
      floors: keep ? '9' : '12',
      ...(keep ? stations : {}),
    });
    expect(saved.houseAutofill).toEqual({ floors: keep ? '9' : '12' });
    first.unmount();
    render(view());
    await screen.findByDisplayValue(candidate.formatted);
    await screen.findByLabelText('Площадь *');
    if (keep) {
      fireEvent.click(await screen.findByText('Метро и МЦД'));
      expect(
        screen.getByRole('button', { name: /Основная.*Тверская/ }),
      ).toBeTruthy();
      expect(
        screen.getByRole('button', { name: /Вторая.*Пушкинская/ }),
      ).toBeTruthy();
    } else {
      await waitFor(() =>
        expect(screen.queryByText('Проверяем время до станций…')).toBeNull(),
      );
      expect(screen.queryByText('Метро и МЦД')).toBeNull();
    }
  },
);

test.each([
  ['Сдать надолго', 'server'],
  ['Сдать надолго', 'offline'],
  ['Продать', 'server'],
  ['Продать', 'offline'],
] as const)(
  'a standalone apartment keeps selected stations and their route times with an address draft (%s, %s)',
  async (dealLabel, mode) => {
    const drafts = setup();
    const latitude = 55.7656;
    const longitude = 37.604;
    const stations = nearbyMetroStations(latitude, longitude);
    const respond = vi.mocked(api).getMockImplementation()!;
    vi.mocked(api).mockImplementation(async (path, ...args) => {
      if (path === 'v1/categories/apartment/attributes') {
        return [
          ...((await respond(path, ...args)) as unknown[]),
          ...[
            ['metro', 'Метро', 'string'],
            ['metro_walk_minutes', 'Пешком до метро, мин', 'number'],
            ['metro_transit_minutes', 'До метро на транспорте, мин', 'number'],
            ['additional_metro', 'Дополнительная станция метро', 'string'],
            [
              'additional_metro_walk_minutes',
              'До дополнительной станции пешком, мин',
              'number',
            ],
          ].map(([code, name, kind]) => ({
            code,
            name,
            kind,
            required: false,
            options: [],
          })),
        ];
      }
      if (path === 'v1/geo/nominatim')
        return {
          status: 'ok',
          candidates: [
            {
              formatted: 'Москва, улица 1',
              locality: 'Москва',
              regionCode: 'moscow',
              longitude,
              latitude,
            },
          ],
        };
      if (path === 'v1/geo/travel-time/stations')
        return {
          routes: stations.map(({ name }) =>
            name === 'Тверская'
              ? { walkMinutes: 9, transitMinutes: 12 }
              : name === 'Пушкинская'
                ? { walkMinutes: 14, transitMinutes: null }
                : { walkMinutes: null, transitMinutes: null },
          ),
        };
      return respond(path, ...args);
    });
    const created = vi.fn();
    const accountUserId = 'owner-a';
    const view = render(
      <NewListing
        standalone
        accountUserId={accountUserId}
        onCreated={created}
      />,
    );
    await chooseApartment(dealLabel);
    await screen.findByLabelText('Площадь *');
    await advanceStep();
    const address = within(screen.getByRole('group', { name: 'Расположение' }));
    expect(
      address.queryByRole('group', { name: 'Ближайшие станции' }),
    ).toBeNull();
    fireEvent.change(address.getByLabelText('Адрес'), {
      target: { value: 'улица 1' },
    });
    fireEvent.click(address.getByRole('button', { name: 'Найти адрес' }));
    fireEvent.click(
      await address.findByRole('button', { name: 'Москва, улица 1' }),
    );
    const metro = await address.findByText('Метро и МЦД');
    expect(metro.closest('details')?.open).toBe(false);
    fireEvent.click(metro);
    const transport = within(
      await address.findByRole('group', { name: 'Ближайшие станции' }),
    );
    fireEvent.click(
      await transport.findByRole('button', {
        name: /Тверская.*Пешком 9 мин.*На транспорте 12 мин/,
      }),
    );
    fireEvent.click(transport.getByRole('button', { name: 'Вторая' }));
    fireEvent.click(
      transport.getByRole('button', { name: /Пушкинская.*Пешком 14 мин/ }),
    );
    const online =
      mode === 'offline'
        ? vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false)
        : undefined;
    await advanceStep(
      screen.getByRole('button', { name: 'Сохранить в черновики' }),
    );
    const [saved] = online
      ? readLocalListingDrafts(accountUserId)
      : [...drafts.values()];
    const expected = {
      step: 1,
      attributes: {
        metro: 'Тверская',
        metro_walk_minutes: '9',
        metro_transit_minutes: '12',
        additional_metro: 'Пушкинская',
        additional_metro_walk_minutes: '14',
      },
    };
    expect(saved!.form).toMatchObject(expected);
    view.unmount();

    render(
      <NewListing
        standalone
        accountUserId={accountUserId}
        initialDraftId={saved!.id}
        onCreated={created}
      />,
    );
    const restoredMetro = await screen.findByText('Метро и МЦД');
    expect(restoredMetro.closest('details')?.open).toBe(false);
    fireEvent.click(restoredMetro);
    const restored = within(
      await screen.findByRole('group', { name: 'Ближайшие станции' }),
    );
    expect(
      restored.getByRole('button', { name: /Вторая.*Пушкинская/ }),
    ).toBeTruthy();
    expect(
      (
        await restored.findByRole('button', {
          name: /Тверская.*На транспорте 12 мин/,
        })
      ).getAttribute('aria-pressed'),
    ).toBe('true');
    if (online) {
      online.mockReturnValue(true);
      fireEvent(window, new Event('online'));
      await waitFor(() =>
        expect(drafts.get(saved!.id)?.form).toMatchObject(expected),
      );
    }
    await advanceStep(
      screen.getByRole('button', { name: 'К характеристикам' }),
    );
    const characteristics = within(
      screen.getByRole('group', { name: 'Характеристики объекта' }),
    );
    expect(
      characteristics.queryByLabelText('Метро', { exact: true }),
    ).toBeNull();
    expect(
      characteristics.queryByLabelText('До метро на транспорте, мин'),
    ).toBeNull();
    expect(
      characteristics.queryByLabelText('Дополнительная станция метро'),
    ).toBeNull();
  },
);

test.each([
  ['Сдать надолго', 'long_rent', null],
  ['Сдать посуточно', 'short_rent', null],
  ['Продать', 'sale', null],
  ['Продать', 'sale', 'Вторичное жильё'],
  ['Продать', 'sale', 'Новостройка'],
] as const)(
  'a standalone apartment retries the same draft conversion before asking for price (%s, %s, %s)',
  async (dealLabel, dealType, market) => {
    const drafts = setup(true);
    if (market) {
      const respond = vi.mocked(api).getMockImplementation()!;
      vi.mocked(api).mockImplementation(async (path, ...args) =>
        path === 'v1/categories'
          ? [
              { code: 'apartment', name: 'Квартира' },
              { code: 'secondary', name: 'Вторичное жильё' },
              { code: 'new_build', name: 'Новостройка' },
            ]
          : respond(path, ...args),
      );
    }
    const created = vi.fn();
    render(<NewListing standalone onCreated={created} />);
    await chooseApartment(dealLabel);
    if (market) fireEvent.click(screen.getByRole('button', { name: market }));
    await screen.findByLabelText('Площадь *');
    await advanceStep();
    for (const [label, value] of [
      ['Адрес', 'Москва, улица 1'],
      ['Населённый пункт', 'Москва'],
      ['Долгота', '37.6'],
      ['Широта', '55.7'],
    ] as const)
      fireEvent.change(screen.getByLabelText(label), { target: { value } });
    await advanceStep(
      screen.getByRole('button', { name: 'К характеристикам' }),
    );
    fireEvent.change(screen.getByLabelText('Площадь *'), {
      target: { value: '40' },
    });
    enterApartmentFloors();
    if (dealType === 'sale')
      expect(
        screen.getByRole('heading', { name: 'Параметры квартиры' }),
      ).toBeTruthy();
    expect(screen.getByText('Шаг 4 из 8')).toBeTruthy();
    expect(screen.queryByRole('group', { name: 'Цена и условия' })).toBeNull();
    await advanceStep(
      screen.getByRole('button', { name: 'Перейти к фотографиям' }),
    );
    const convert = () =>
      vi
        .mocked(api)
        .mock.calls.filter(
          ([path, method]) => path === 'v1/listings' && method === 'POST',
        );
    expect(drafts.size).toBe(1);
    const [draft] = [...drafts.values()];
    expect(draft!.form).toMatchObject({ step: 2, attributes: { area: '40' } });
    expect(convert()).toHaveLength(1);
    expect(convert()[0]).toEqual([
      'v1/listings',
      'POST',
      expect.objectContaining({
        dealType,
        property: expect.objectContaining({
          attributes: { area: 40, floor: 5, floors: 12 },
        }),
        formDraft: { id: draft!.id, version: draft!.version },
      }),
      { idempotencyKey: `draft-listing-${draft!.id}-${draft!.version}` },
    ]);
    expect(convert()[0]?.[2]).not.toHaveProperty('title');
    expect(convert()[0]?.[2]).not.toHaveProperty('price');

    await advanceStep(
      screen.getByRole('button', { name: 'Повторить сохранение' }),
    );
    expect(convert()).toHaveLength(2);
    expect(convert()[1]).toEqual(convert()[0]);
    expect(created).toHaveBeenCalledExactlyOnceWith('listing-1');
  },
);

test.each(['long_rent', 'sale'] as const)(
  'an existing standalone apartment can return to its saved price step (%s)',
  async (deal) => {
    const drafts = setup();
    const created = vi.fn();
    const view = render(<NewListing onCreated={created} />);
    await fill(deal);
    fireEvent.change(screen.getByLabelText('Заголовок'), {
      target: { value: 'К' },
    });
    await advanceStep(
      screen.getByRole('button', { name: 'Сохранить в черновики' }),
    );
    const [saved] = [...drafts.values()];
    const price = deal === 'long_rent' ? '50000' : '5000000';
    expect(saved!.form).toMatchObject({ step: 3, title: 'К', price });
    view.unmount();

    render(
      <NewListing
        standalone
        accountUserId="owner-a"
        initialDraftId={saved!.id}
        onCreated={created}
      />,
    );
    await screen.findByRole('heading', { name: 'Цена и условия' });
    expect(screen.getByText('Шаг 7 из 8')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Назад' }));
    await advanceStep(
      screen.getByRole('button', { name: 'К цене и условиям' }),
    );
    expect(screen.getByLabelText<HTMLInputElement>('Заголовок').value).toBe(
      'К',
    );
    expect(
      screen.getByLabelText<HTMLInputElement>(
        deal === 'long_rent' ? 'Цена, ₽ в месяц' : 'Цена, ₽',
      ).value,
    ).toBe(deal === 'long_rent' ? '50 000' : '5 000 000');
    expect(created).not.toHaveBeenCalled();
  },
);

test('long rental offers use rent-specific terms when saving a draft', async () => {
  setup();
  const created = vi.fn();
  render(<NewListing onCreated={created} />);
  await fill('long_rent');
  expect(screen.queryByLabelText('Возможен торг')).toBeNull();
  fireEvent.change(screen.getByLabelText('Залог, ₽'), {
    target: { value: '10000' },
  });
  expect(screen.getByRole('textbox', { name: 'Залог, ₽' })).toHaveProperty(
    'value',
    '10 000',
  );
  fireEvent.change(screen.getByLabelText('Срок аренды'), {
    target: { value: 'several_months' },
  });
  const separate = screen.getByRole('button', {
    name: 'Арендатор оплачивает всю квитанцию',
  });
  fireEvent.click(separate);
  expect(separate.getAttribute('aria-pressed')).toBe('true');
  fireEvent.click(
    screen.getByRole('button', { name: 'Перейти к фотографиям' }),
  );
  await waitFor(() => expect(created).toHaveBeenCalledWith('listing-1'));
  expect(api).toHaveBeenCalledWith(
    'v1/listings',
    'POST',
    expect.objectContaining({
      dealType: 'long_rent',
      terms: {
        longRentDuration: 'several_months',
        deposit: 10000,
        utilitiesIncluded: false,
        utilitiesFullBill: true,
      },
    }),
    expect.any(Object),
  );
});
test('a resumed new build draft can keep incomplete handover and finish details', async () => {
  const drafts = setup();
  const id = '11111111-1111-4111-8111-111111111111';
  const attributes = {
    area: '60',
    new_build_completion_status: 'under_construction',
    new_build_completion_quarter: '2',
    new_build_finish: 'pre_fine',
  };
  drafts.set(id, {
    id,
    version: 1,
    form: {
      step: 2,
      category: 'new_build',
      deal: 'sale',
      region: 'moscow',
      organizationId: '',
      locality: 'Москва',
      address: 'Москва, улица 1',
      longitude: '37.6',
      latitude: '55.7',
      attributes,
      title: 'Квартира рядом с парком',
      price: '7500000',
      terms: {},
    },
  });
  const respond = vi.mocked(api).getMockImplementation()!;
  vi.mocked(api).mockImplementation(async (path, ...args) => {
    if (path === 'v1/categories')
      return [{ code: 'new_build', name: 'Новостройка' }];
    if (path === 'v1/categories/new_build/attributes')
      return [
        {
          code: 'area',
          name: 'Площадь',
          kind: 'number',
          required: true,
          options: [],
        },
        {
          code: 'new_build_completion_status',
          name: 'Статус сдачи',
          kind: 'enum',
          required: false,
          options: ['under_construction', 'completed'],
        },
        {
          code: 'new_build_completion_year',
          name: 'Плановый год сдачи',
          kind: 'number',
          required: false,
          options: [],
        },
        {
          code: 'new_build_completion_quarter',
          name: 'Плановый квартал сдачи',
          kind: 'number',
          required: false,
          options: [],
        },
        {
          code: 'new_build_finish',
          name: 'Отделка новостройки',
          kind: 'enum',
          required: false,
          options: ['pre_fine', 'fine'],
        },
      ];
    return respond(path, ...args);
  });
  render(
    <NewListing
      accountUserId="owner-1"
      initialDraftId={id}
      onCreated={vi.fn()}
    />,
  );
  expect(await screen.findByLabelText('Плановый квартал сдачи')).toHaveProperty(
    'value',
    '2',
  );
  expect(screen.getByLabelText('Плановый год сдачи')).toHaveProperty(
    'value',
    '',
  );
  expect(screen.getByRole('radio', { name: 'Предчистовая' })).toHaveProperty(
    'checked',
    true,
  );
  fireEvent.click(screen.getByRole('radio', { name: 'Чистовая' }));
  const save = screen.getByRole('button', { name: 'Сохранить в черновики' });
  await vi.waitFor(() => expect(save).toHaveProperty('disabled', false));
  fireEvent.click(save);
  await vi.waitFor(() =>
    expect(drafts.get(id)?.form.attributes).toEqual({
      ...attributes,
      new_build_finish: 'fine',
    }),
  );
});

test('resuming a room offer restores apartment count, rented count and both areas', async () => {
  const drafts = setup();
  const id = '11111111-1111-4111-8111-111111111111';
  const attributes = {
    rooms_in_apartment: '3',
    rooms_for_rent: '2',
    area: '60',
    room_area: '17.5',
    room_details: '[{"area":14,"layout":"isolated"}]',
  };
  drafts.set(id, {
    id,
    version: 1,
    form: {
      step: 2,
      category: 'room',
      deal: 'long_rent',
      region: 'moscow',
      organizationId: '',
      locality: 'Москва',
      address: 'Москва, улица 1',
      longitude: '37.6',
      latitude: '55.7',
      attributes,
      title: 'Комната рядом с парком',
      price: '25000',
      terms: {},
    },
  });
  const respond = vi.mocked(api).getMockImplementation()!;
  vi.mocked(api).mockImplementation(async (path, ...args) => {
    if (path === 'v1/categories') return [{ code: 'room', name: 'Комната' }];
    if (path === 'v1/categories/room/attributes')
      return [
        ['rooms_in_apartment', 'Комнат в квартире'],
        ['rooms_for_rent', 'Комнат в аренду'],
        ['area', 'Площадь'],
        ['room_area', 'Площадь комнаты, м²'],
        ['room_details', 'Площади и планировка комнат'],
      ].map(([code, name]) => ({
        code,
        name,
        kind: code === 'room_details' ? 'string' : 'number',
        required: code === 'area',
        options: [],
      }));
    return respond(path, ...args);
  });
  const created = vi.fn();
  render(
    <NewListing
      accountUserId="owner-1"
      initialDraftId={id}
      onCreated={created}
    />,
  );
  expect(await screen.findByLabelText('Комнат в квартире *')).toHaveProperty(
    'value',
    '3',
  );
  expect(screen.getByLabelText('Комнат в аренду')).toHaveProperty('value', '2');
  expect(screen.getByLabelText(/Общая площадь/)).toHaveProperty('value', '60');
  expect(screen.getByLabelText('Площадь комнаты, м² *')).toHaveProperty(
    'value',
    '17,5',
  );
  expect(screen.queryByLabelText('Площадь комнаты 1, м²')).toBeNull();
  await advanceStep();
  fireEvent.click(
    screen.getByRole('button', { name: 'Перейти к фотографиям' }),
  );
  await waitFor(() => expect(created).toHaveBeenCalledWith('listing-1'));
  expect(vi.mocked(api)).toHaveBeenCalledWith(
    'v1/listings',
    'POST',
    expect.objectContaining({
      property: expect.objectContaining({
        attributes: {
          rooms_in_apartment: 3,
          rooms_for_rent: 2,
          area: 60,
          room_area: 17.5,
          room_details: attributes.room_details,
        },
      }),
    }),
    expect.any(Object),
  );
});

test('resuming a long rental draft restores its duration and prepayment independently', async () => {
  const drafts = setup();
  const id = '11111111-1111-4111-8111-111111111111';
  drafts.set(id, {
    id,
    version: 1,
    form: {
      step: 3,
      category: 'apartment',
      deal: 'long_rent',
      region: 'moscow',
      organizationId: '',
      locality: 'Москва',
      address: 'Москва, улица 1',
      longitude: '37.6',
      latitude: '55.7',
      attributes: { area: '40' },
      title: 'Квартира рядом с парком',
      price: '55000',
      terms: { longRentDuration: 'year_or_longer', prepayment: '1 месяц' },
    },
  });
  render(
    <NewListing
      accountUserId="owner-1"
      initialDraftId={id}
      onCreated={vi.fn()}
    />,
  );
  const duration = await screen.findByLabelText('Срок аренды');
  expect(duration).toHaveProperty('value', 'year_or_longer');
  const prepayment = screen.getByRole('group', { name: 'Предоплата, мес.' });
  expect(
    within(prepayment).getByRole('button', { name: '1 месяц' }),
  ).toHaveProperty('ariaPressed', 'true');
});

test('an invalid checkout stays editable and a corrected stay can proceed to photos', async () => {
  setup();
  const created = vi.fn();
  render(<NewListing onCreated={created} />);
  await fill('short_rent');
  vi.mocked(api).mockClear();
  const arrival = screen.getByLabelText('Доступно с');
  const departure = screen.getByLabelText(
    'Доступно до (дата выезда)',
  ) as HTMLInputElement;
  const next = screen.getByRole('button', { name: 'Перейти к фотографиям' });
  fireEvent.change(arrival, { target: { value: '2030-05-02' } });
  for (const day of ['2030-05-01', '2030-05-02']) {
    fireEvent.change(departure, { target: { value: day } });
    expect(departure.checkValidity()).toBe(false);
    await advanceStep(next);
    expect(api).not.toHaveBeenCalledWith(
      expect.stringContaining('v1/account/listing-drafts/'),
      'PUT',
      expect.anything(),
    );
    expect(api).not.toHaveBeenCalledWith(
      'v1/listings',
      'POST',
      expect.anything(),
      expect.anything(),
    );
  }
  fireEvent.change(arrival, { target: { value: '2030-05-01' } });
  expect(departure.checkValidity()).toBe(true);
  await advanceStep(next);
  await waitFor(() => expect(created).toHaveBeenCalledWith('listing-1'));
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
  fireEvent.click(
    screen.getByRole('button', { name: 'Перейти к фотографиям' }),
  );
  await waitFor(() => expect(created).toHaveBeenCalledWith('listing-1'));
  expect(api).toHaveBeenCalledWith(
    'v1/listings',
    'POST',
    expect.objectContaining({
      dealType: 'short_rent',
      terms: {
        guestCapacity: 4,
        minimumNights: 2,
      },
    }),
    expect.any(Object),
  );
});
test('creates a draft with explicit region and zero coordinates', async () => {
  setup();
  const created = vi.fn();
  render(
    <NewListing
      onCreated={created}
      regions={[
        { code: 'moscow', name: 'Москва' },
        { code: 'novosibirsk', name: 'Новосибирская область' },
      ]}
    />,
  );
  await fill('sale', undefined, 'novosibirsk');
  expect(screen.getByText('Регион: Новосибирская область')).toBeTruthy();
  fireEvent.click(
    screen.getByRole('button', { name: 'Перейти к фотографиям' }),
  );
  await waitFor(() => expect(created).toHaveBeenCalledWith('listing-1'));
  expect(api).toHaveBeenCalledWith(
    'v1/listings',
    'POST',
    expect.objectContaining({
      property: expect.objectContaining({
        address: expect.objectContaining({
          regionCode: 'novosibirsk',
          longitude: 0,
          latitude: 0,
        }),
        attributes: { area: 40, floor: 5, floors: 12 },
      }),
    }),
    expect.objectContaining({ idempotencyKey: expect.any(String) }),
  );
});
test.each([
  ['0,01', 19],
  ['48,125', -1],
] as const)(
  'long apartment reopens saved area %s and floor %s before posting numeric values',
  async (area, floor) => {
    const drafts = setup();
    const created = vi.fn();
    const open = (id = '') =>
      render(
        <NewListing
          standalone
          accountUserId="owner-boundaries"
          initialDraftId={id}
          onCreated={created}
        />,
      );
    const first = open();
    await chooseApartment('Сдать надолго');
    await screen.findByLabelText('Площадь *');
    await advanceStep();
    for (const [label, value] of [
      ['Адрес', 'Москва, Тверская улица, 19'],
      ['Населённый пункт', 'Москва'],
      ['Долгота', '37.62'],
      ['Широта', '55.76'],
    ] as const)
      fireEvent.change(screen.getByLabelText(label), { target: { value } });
    await advanceStep(
      screen.getByRole('button', { name: 'К характеристикам' }),
    );
    for (const [label, value] of [
      ['Площадь *', area],
      ['Этажей *', '19'],
      ['Этаж *', String(floor)],
    ] as const)
      fireEvent.change(screen.getByLabelText(label), { target: { value } });
    await advanceStep(
      screen.getByRole('button', { name: 'Сохранить в черновики' }),
    );
    const [saved] = [...drafts.values()];
    const numericArea = Number(area.replace(',', '.'));
    expect(saved!.form).toMatchObject({
      step: 2,
      deal: 'long_rent',
      category: 'apartment',
      attributes: {
        area: String(numericArea),
        floor: String(floor),
        floors: '19',
      },
    });
    first.unmount();
    localStorage.clear();
    open(saved!.id);
    await screen.findByRole('heading', { name: 'Параметры квартиры' });
    expect(await screen.findByLabelText('Площадь *')).toHaveProperty(
      'value',
      area,
    );
    expect(screen.getByLabelText('Этаж *')).toHaveProperty(
      'value',
      String(floor),
    );
    expect(screen.getByLabelText('Этажей *')).toHaveProperty('value', '19');
    await advanceStep(
      screen.getByRole('button', { name: 'Перейти к фотографиям' }),
    );
    await waitFor(() =>
      expect(created).toHaveBeenCalledExactlyOnceWith('listing-1'),
    );
    expect(api).toHaveBeenCalledWith(
      'v1/listings',
      'POST',
      expect.objectContaining({
        dealType: 'long_rent',
        formDraft: { id: saved!.id, version: drafts.get(saved!.id)!.version },
        property: expect.objectContaining({
          category: 'apartment',
          attributes: expect.objectContaining({
            area: numericArea,
            floor,
            floors: 19,
          }),
        }),
      }),
      expect.any(Object),
    );
  },
);

test('an invalid floor keeps the user on the characteristics step until corrected', async () => {
  setup();
  render(<NewListing onCreated={vi.fn()} />);
  await fill('sale', undefined, undefined, true);
  expect(
    screen.getByRole('button', { name: 'Перейти к фотографиям' }),
  ).toBeTruthy();
});
test.each([undefined, 'agency-1'])(
  'retries the same saved draft after a lost response for agency %s',
  async (agency) => {
    const drafts = setup(true);
    const created = vi.fn();
    render(
      <NewListing
        onCreated={created}
        sellerRole={agency ? 'agent' : 'owner'}
      />,
    );
    await fill('sale', agency);
    fireEvent.click(
      screen.getByRole('button', { name: 'Перейти к фотографиям' }),
    );
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('Не удалось перейти к фотографиям');
    expect(
      (screen.getByLabelText('Заголовок') as HTMLInputElement).closest(
        'fieldset',
      )?.disabled,
    ).toBe(true);
    fireEvent.click(
      screen.getByRole('button', { name: 'Повторить сохранение' }),
    );
    await waitFor(() => expect(created).toHaveBeenCalledWith('listing-1'));
    const calls = vi.mocked(api).mock.calls;
    expect(drafts.size).toBe(1);
    const saves = calls.filter(([, method]) => method === 'PUT');
    expect(
      saves.map(([, , body]) => (body as { form: { step: number } }).form.step),
    ).toEqual([1, 2, 3, 3]);
    expect(new Set(saves.map(([path]) => path)).size).toBe(1);
    const listingCalls = calls.filter(([path]) => path === 'v1/listings');
    expect(listingCalls[0]).toEqual(listingCalls[1]);
  },
);
test('saving an incomplete offer keeps the draft and focuses the missing price', async () => {
  const drafts = setup();
  render(<NewListing onCreated={vi.fn()} />);
  await fill();
  const price = screen.getByLabelText('Цена, ₽');
  fireEvent.change(screen.getByLabelText('Заголовок'), {
    target: { value: '' },
  });
  fireEvent.change(price, { target: { value: '' } });
  await advanceStep(
    screen.getByRole('button', { name: 'Сохранить в черновики' }),
  );
  expect([...drafts.values()][0]!.form).toMatchObject({ title: '', price: '' });
  expect(document.activeElement).toBe(price);
  expect(screen.getByRole('alert').textContent).toBe(
    'Укажите цену больше нуля.',
  );
});

test('an untitled offer reopens empty and can advance without a made-up title', async () => {
  const drafts = setup();
  const created = vi.fn();
  const first = render(<NewListing onCreated={created} />);
  await fill('long_rent');
  const title = screen.getByLabelText<HTMLInputElement>('Заголовок');
  expect(title.required).toBe(false);
  fireEvent.change(title, { target: { value: '' } });
  await advanceStep(
    screen.getByRole('button', { name: 'Сохранить в черновики' }),
  );
  const [saved] = [...drafts.values()];
  expect(saved!.form).toMatchObject({ step: 3, title: '', price: '50000' });
  first.unmount();
  render(
    <NewListing
      standalone
      accountUserId="owner-a"
      initialDraftId={saved!.id}
      onCreated={created}
    />,
  );
  await screen.findByRole('heading', { name: 'Цена и условия' });
  const restored = screen.getByLabelText<HTMLInputElement>('Заголовок');
  expect(restored.value).toBe('');
  fireEvent.change(restored, { target: { value: ' ' } });
  fireEvent.submit(restored.closest('form')!);
  await waitFor(() => expect(created).toHaveBeenCalledWith('listing-1'));
  const call = vi
    .mocked(api)
    .mock.calls.find(([path]) => path === 'v1/listings');
  expect(call?.[2]).not.toHaveProperty('title');
});

test('the final step identifies an invalid title and price', async () => {
  setup();
  render(<NewListing onCreated={vi.fn()} />);
  await fill();
  vi.mocked(api).mockClear();
  const title = screen.getByLabelText('Заголовок');
  const form = title.closest('form');
  if (!form) throw new Error('Listing form is missing');
  fireEvent.change(title, { target: { value: ' К ' } });
  fireEvent.submit(form);
  expect(screen.getByRole('alert').textContent).toBe(
    'Введите заголовок длиной не менее трёх символов.',
  );
  fireEvent.change(title, { target: { value: 'Квартира рядом с парком' } });
  fireEvent.change(screen.getByLabelText('Цена, ₽'), {
    target: { value: '0' },
  });
  fireEvent.submit(form);
  expect(screen.getByRole('alert').textContent).toBe(
    'Укажите цену больше нуля.',
  );
  expect(
    vi
      .mocked(api)
      .mock.calls.some(([, method]) => method === 'PUT' || method === 'POST'),
  ).toBe(false);
});
test('the address can be reviewed and corrected without losing the price or title', async () => {
  setup();
  render(<NewListing onCreated={vi.fn()} />);
  await fill();
  expect(screen.getByText('Адрес объекта: Москва, улица 1')).toBeTruthy();
  expect(document.activeElement).toBe(
    screen.getByText('Цена и условия', {
      selector: 'legend > [tabindex="-1"]',
    }),
  );
  fireEvent.click(screen.getByRole('button', { name: 'Исправить адрес' }));
  expect(document.activeElement).toBe(
    screen.getByText('Расположение', { selector: 'legend > [tabindex="-1"]' }),
  );
  fireEvent.change(screen.getByLabelText('Адрес'), {
    target: { value: 'Москва, улица 2' },
  });
  for (let step = 0; step < 2; step++) await advanceStep();
  expect(screen.getByText('Адрес объекта: Москва, улица 2')).toBeTruthy();
  expect((screen.getByLabelText('Цена, ₽') as HTMLInputElement).value).toBe(
    '5000000',
  );
  expect((screen.getByLabelText('Заголовок') as HTMLInputElement).value).toBe(
    'Квартира рядом с парком',
  );
});
test('changing category clears category-specific values', async () => {
  setup();
  render(<NewListing onCreated={() => {}} />);
  await fill();
  for (let step = 0; step < 3; step++)
    fireEvent.click(screen.getByRole('button', { name: 'Назад' }));
  fireEvent.click(
    screen.getByRole('button', { name: 'Изменить тип недвижимости' }),
  );
  fireEvent.click(screen.getByRole('button', { name: 'Участок' }));
  await waitFor(() =>
    expect((screen.getByLabelText('Площадь *') as HTMLInputElement).value).toBe(
      '',
    ),
  );
});

test.each(['sale', 'short_rent'])(
  'changing category keeps shared %s terms and removes only hidden ones',
  async (deal) => {
    const drafts = setup();
    const respond = vi.mocked(api).getMockImplementation()!;
    vi.mocked(api).mockImplementation(async (path, ...args) =>
      path === 'v1/categories'
        ? [
            { code: 'apartment', name: 'Квартира' },
            { code: 'room', name: 'Комната' },
            { code: 'land', name: 'Участок' },
          ]
        : respond(path, ...args),
    );
    render(<NewListing onCreated={vi.fn()} />);
    await fill(deal);
    if (deal === 'sale') {
      const residents = screen.getByRole('group', {
        name: 'Зарегистрировано жильцов',
      });
      fireEvent.click(within(residents).getByRole('button', { name: '2' }));
      fireEvent.click(screen.getByLabelText('Возможен торг'));
    } else {
      fireEvent.change(screen.getByLabelText('Максимум гостей'), {
        target: { value: '4' },
      });
      fireEvent.change(screen.getByLabelText('Минимум ночей'), {
        target: { value: '2' },
      });
      fireEvent.change(screen.getByLabelText('Доступно с'), {
        target: { value: '2030-05-02' },
      });
      fireEvent.change(screen.getByLabelText('Доступно до (дата выезда)'), {
        target: { value: '2030-05-05' },
      });
    }
    const changeType = async (name: string) => {
      fireEvent.click(
        screen.getByRole('button', { name: 'Изменить тип недвижимости' }),
      );
      fireEvent.click(screen.getByRole('button', { name }));
      await screen.findByLabelText(
        name === 'Комната' ? 'Общая площадь, м² *' : 'Площадь *',
      );
      await advanceStep();
      return [...drafts.values()][0]!.form.terms;
    };
    for (let step = 0; step < 3; step++)
      fireEvent.click(screen.getByRole('button', { name: 'Назад' }));
    expect(await changeType('Комната')).toMatchObject(
      deal === 'sale'
        ? { registeredResidents: '2', negotiable: true }
        : { guestCapacity: 4, minimumNights: 2, availableFrom: '2030-05-02' },
    );
    fireEvent.click(screen.getByRole('button', { name: 'Назад' }));
    if (deal === 'sale') {
      expect(await changeType('Участок')).toEqual({ negotiable: true });
    } else {
      fireEvent.click(
        screen.getByRole('button', { name: 'Изменить тип недвижимости' }),
      );
      expect(screen.queryByRole('button', { name: 'Участок' })).toBeNull();
    }
  },
);

test('ignores late definitions from a previous category', async () => {
  let release: ((value: unknown) => void) | undefined;
  vi.mocked(api).mockImplementation(async (path) => {
    if (path.startsWith('v1/account/listing-drafts/page?'))
      return { items: [], next: null };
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
  await chooseApartment();
  fireEvent.click(
    screen.getByRole('button', { name: 'Изменить тип недвижимости' }),
  );
  fireEvent.click(screen.getByRole('button', { name: 'Участок' }));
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
  fireEvent.click(
    screen.getByRole('button', { name: 'Перейти к фотографиям' }),
  );
  await screen.findByRole('status');
  fireEvent.submit(screen.getByLabelText('Заголовок').closest('form')!);
  expect(created).toHaveBeenCalledTimes(1);
  fireEvent.click(
    screen.getByRole('button', { name: 'Создать ещё объявление' }),
  );
  await fill();
  fireEvent.click(
    screen.getByRole('button', { name: 'Перейти к фотографиям' }),
  );
  await waitFor(() => expect(created).toHaveBeenCalledTimes(2));
  const listings = vi
    .mocked(api)
    .mock.calls.filter(([path]) => path === 'v1/listings');
  expect(listings).toHaveLength(2);
  expect(listings[0]?.[3]).not.toEqual(listings[1]?.[3]);
});
test('parent disabled state prevents new requests', async () => {
  setup();
  render(<NewListing disabled onCreated={() => {}} />);
  const deal = screen.getByRole<HTMLButtonElement>('button', {
    name: 'Продать',
  });
  expect(deal.closest('fieldset')?.disabled).toBe(true);
});
test('unmount during draft save does not create a listing or notify the parent', async () => {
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
  fireEvent.click(
    screen.getByRole('button', { name: 'Перейти к фотографиям' }),
  );
  view.unmount();
  await act(async () => {
    release?.({ id: 'draft-1', version: 1 });
  });
  expect(created).not.toHaveBeenCalled();
  expect(
    vi.mocked(api).mock.calls.filter(([path]) => path === 'v1/listings'),
  ).toHaveLength(0);
});

test('disabling the form during its save pauses before listing creation', async () => {
  setup();
  const created = vi.fn();
  const view = render(<NewListing onCreated={created} />);
  await fill();
  let release: ((value: unknown) => void) | undefined;
  const respond = vi.mocked(api).getMockImplementation()!;
  vi.mocked(api).mockImplementation(async (path, ...args) =>
    args[0] === 'PUT'
      ? new Promise((resolve) => {
          release = resolve;
        })
      : respond(path, ...args),
  );
  fireEvent.click(
    screen.getByRole('button', { name: 'Перейти к фотографиям' }),
  );
  view.rerender(<NewListing disabled onCreated={created} />);
  await act(async () => {
    const save = vi
      .mocked(api)
      .mock.calls.find(([, method]) => method === 'PUT')!;
    release?.({
      id: save[0].split('/').at(-1),
      version: 1,
      form: (save[2] as { form: unknown }).form,
    });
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
  busy.mockClear();
  let release: ((value: unknown) => void) | undefined;
  const respond = vi.mocked(api).getMockImplementation()!;
  vi.mocked(api).mockImplementation(async (path, ...args) =>
    path === 'v1/listings'
      ? new Promise((resolve) => {
          release = resolve;
        })
      : respond(path, ...args),
  );
  fireEvent.click(
    screen.getByRole('button', { name: 'Перейти к фотографиям' }),
  );
  await waitFor(() => expect(release).toBeDefined());
  expect(busy.mock.calls).toEqual([[true]]);
  await act(async () => {
    release?.({ id: 'listing-1' });
  });
  expect(created).toHaveBeenCalledWith('listing-1');
  expect(busy.mock.calls).toEqual([[true], [false]]);
});

test('approved agency without a confirmed phone reads its photos, metrics and unfinished forms without opening an editor', async () => {
  const drafts = setup();
  drafts.set('form-a', {
    id: 'form-a',
    version: 1,
    form: {
      step: 1,
      category: 'apartment',
      deal: 'sale',
      locality: 'Москва',
      address: 'Тверская 15',
      attributes: {},
      title: 'Черновая студия',
      price: '7900000',
    },
  });
  const fallback = vi.mocked(api).getMockImplementation()!;
  vi.mocked(api).mockImplementation(async (path, ...args) => {
    if (path === 'v1/auth/me')
      return {
        role: 'agency',
        display_name: 'Город',
        registration_approval_state: 'approved',
        email_verified_at: 'now',
        phone_verified_at: null,
        registrationPhoneRequired: false,
      };
    if (path === 'v1/listings/summary')
      return {
        total: 2,
        sale: 2,
        rent: 0,
        active: 1,
        drafts: 1,
        removed: 0,
        archived: 0,
      };
    if (path === 'v1/listings?limit=20')
      return [
        {
          id: 'published-id',
          title: 'Квартира на Тверской',
          address: 'Тверская 17',
          deal_type: 'sale',
          status: 'published',
          cover_photo_id: 'cover-id',
          price: '8100000',
          views: 0,
          contact_reveals: 4,
          version: 3,
        },
      ];
    if (path === 'v1/listings?limit=20&status=draft') return [];
    return fallback(path, ...args);
  });
  render(<OwnerListings />);
  fireEvent.click(await screen.findByRole('button', { name: 'Таблица' }));
  const table = within(
    await screen.findByRole('table', { name: 'Список объявлений' }),
  );
  await table.findByText('Черновая студия');
  expect(
    screen.getAllByRole('heading', { name: 'Мои объявления', level: 1 }),
  ).toHaveLength(1);
  expect(
    screen
      .getByRole('link', { name: 'подтвердите телефон' })
      .getAttribute('href'),
  ).toBe('/account?section=contacts#verify-primary-phone');
  const published = within(
    table.getByRole('row', { name: /Квартира на Тверской/ }),
  );
  for (const [label, value] of [
    ['Просмотры · За 14 дней', '0'],
    ['Открытия телефона · За 14 дней', '4'],
  ] as const) {
    const metric = published.getByTitle(label);
    expect(within(metric).getByRole('definition').textContent).toBe(value);
  }
  const menu = published.getByRole('button', {
    name: 'Действия: Квартира на Тверской',
  });
  expect(table.getAllByRole('button')).toEqual([menu]);
  fireEvent.click(menu);
  const actions = within(published.getByRole('dialog'));
  expect(actions.getAllByRole('link')).toHaveLength(1);
  expect(
    actions
      .getByRole('link', { name: /Открыть в каталоге/ })
      .getAttribute('href'),
  ).toBe('/listings/published-id');
  expect(
    actions
      .getAllByRole('button')
      .map((button) => button.getAttribute('aria-label')),
  ).toEqual(['Закрыть меню']);
  fireEvent.click(actions.getByRole('button', { name: 'Закрыть меню' }));
  const cover = published
    .getByRole('group', { name: 'Фотографии: Квартира на Тверской' })
    .querySelector('img')!;
  expect(new URL(cover.src).pathname).toBe('/api/v1/media/cover-id/small');
  expect(document.querySelector('form.listing-wizard')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Черновики 1' }));
  await waitFor(() =>
    expect(screen.queryByText('Квартира на Тверской')).toBeNull(),
  );
  await screen.findByText('Черновая студия');
  expect(
    vi.mocked(api).mock.calls.some(([, method]) => method && method !== 'GET'),
  ).toBe(false);
});

test('owner finds an unfinished form in the same paginated table and resumes the matching saved step', async () => {
  const records = setup();
  const fallback = vi.mocked(api).getMockImplementation()!;
  const form = {
    step: 1,
    category: 'apartment',
    deal: 'short_rent',
    region: 'moscow',
    organizationId: '',
    locality: 'Москва',
    address: 'Москва, Тверская, 17',
    longitude: '',
    latitude: '',
    attributes: {},
    title: 'Уютная студия',
    price: '',
    terms: {},
  };
  const draftId = 'abcd0000-0000-4000-8000-000000000001';
  const savedAt = '2026-01-15T12:34:56.123456Z';
  records.set(draftId, { id: draftId, version: 2, updated_at: savedAt, form });
  records.set('other-form', {
    id: 'other-form',
    version: 1,
    form: { ...form, title: 'Дом на продажу', deal: 'sale' },
  });
  const firstPage = Array.from({ length: 20 }, (_, i) => ({
    id: 'listing-' + i,
    title: 'Объект ' + i,
    status: 'published',
    deal_type: 'sale',
  }));
  const final = {
    id: 'listing-20',
    title: 'Ещё объект',
    status: 'published',
    deal_type: 'sale',
  };
  const finished = {
    id: 'completed-listing',
    title: form.title,
    status: 'draft',
    deal_type: form.deal,
    address: form.address,
  };
  vi.mocked(api).mockImplementation(async (path, ...args) => {
    if (path === 'v1/auth/me')
      return {
        id: 'seller-with-paginated-drafts',
        role: 'owner',
        email_verified_at: 'now',
        phone_verified_at: 'now',
      };
    if (path === 'v1/account/publication-quota') return { applies: false };
    if (path === 'v1/listings?limit=20') return firstPage;
    if (path === 'v1/listings?limit=20&after=listing-19') return [final];
    if (path.startsWith('v1/listings?limit=20&'))
      return records.has(draftId) ? [] : [finished];
    return fallback(path, ...args);
  });
  const inventory = render(<OwnerListings />);
  const table = () =>
    within(
      screen.getByRole('table', { name: /^(Список объявлений|Черновики)$/ }),
    );
  const resume = () =>
    table().getByRole('link', { name: 'Продолжить: Уютная студия' });
  await screen.findByRole('table', { name: 'Список объявлений' });
  await waitFor(() => expect(resume()).toBeTruthy());
  expect(table().getAllByRole('row')).toHaveLength(21);
  expect(
    screen.getAllByRole('link', { name: 'Продолжить: Уютная студия' }),
  ).toHaveLength(1);
  const more = () =>
    screen.queryByText('Показать ещё объявления', { selector: 'button' });
  fireEvent.click(more()!);
  const addedRow = (await table().findAllByText(final.title))[0]!.closest(
    'tr',
  )!;
  expect(
    within(addedRow).getByRole('button', { name: final.title }),
  ).toBeTruthy();
  expect(table().getAllByRole('row')).toHaveLength(24);
  expect(more()).toBeNull();
  const filter = async (text: string, deal: string, status: string) => {
    const panel = within(
      screen.getByRole('form', { name: 'Фильтры моих объявлений' }),
    );
    fireEvent.change(panel.getByRole('searchbox'), { target: { value: text } });
    fireEvent.change(panel.getByLabelText('Фильтр по сделке'), {
      target: { value: deal },
    });
    fireEvent.change(panel.getByLabelText('Фильтр по статусу'), {
      target: { value: status },
    });
    fireEvent.click(panel.getByRole('button', { name: 'Найти объявления' }));
    await waitFor(() =>
      expect(
        panel.getByRole<HTMLButtonElement>('button', {
          name: 'Найти объявления',
        }).disabled,
      ).toBe(false),
    );
    await waitFor(() =>
      expect(screen.queryByText('Загружаем сохранённые формы…')).toBeNull(),
    );
  };
  await filter('ТВЕРСКАЯ', 'rent', 'draft');
  expect(table().getAllByRole('row')).toHaveLength(2);
  const earlyRow = resume().closest('tr');
  expect(earlyRow?.textContent).toContain(form.address);
  expect(earlyRow?.textContent).toContain('Продолжить с шага «Расположение»');
  expect(earlyRow?.querySelector('time')?.dateTime).toBe(savedAt);
  await filter(draftId.toUpperCase(), 'rent', 'draft');
  expect(resume().getAttribute('href')).toBe(
    `/account/listings/new?draft=${draftId}`,
  );
  await filter(draftId, 'rent', 'published');
  expect(screen.queryByRole('table', { name: 'Список объявлений' })).toBeNull();
  expect(screen.getByText('По этим фильтрам объявлений нет.')).toBeTruthy();
  records.delete(draftId);
  await filter('ТВЕРСКАЯ', 'rent', 'draft');
  expect(table().getAllByRole('row')).toHaveLength(2);
  expect(table().getByRole('button', { name: form.title })).toBeTruthy();
  expect(
    screen.queryByRole('link', { name: 'Продолжить: Уютная студия' }),
  ).toBeNull();
  inventory.unmount();

  records.set(draftId, { id: draftId, version: 2, updated_at: savedAt, form });
  render(<OwnerListings creationOnly initialDraftId={draftId} />);
  await screen.findByRole('group', { name: 'Расположение' });
  expect(
    screen.getByLabelText<HTMLInputElement>('Адрес', { exact: true }).value,
  ).toBe(form.address);
  expect(screen.queryByRole('table')).toBeNull();
});

test('saved forms paginate, require confirmation to remove, and survive a failed or stale deletion', async () => {
  const records = setup();
  const form = {
    step: 0,
    category: 'apartment',
    deal: 'sale',
    region: 'moscow',
    organizationId: '',
    locality: 'Москва',
    address: '',
    longitude: '',
    latitude: '',
    attributes: {},
    price: '',
    terms: {},
  };
  for (let i = 1; i <= 43; i++) {
    const id = 'draft-' + i;
    records.set(id, {
      id,
      version: 1,
      form: { ...form, title: 'Объект ' + i },
    });
  }
  const apiImpl = vi.mocked(api).getMockImplementation()!;
  let offline = false;
  vi.mocked(api).mockImplementation((path, method, ...rest) =>
    method === 'DELETE' && offline
      ? Promise.reject(new Error('offline'))
      : apiImpl(path, method, ...rest),
  );
  const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
  try {
    render(<NewListing onCreated={() => {}} />);
    const btn = (i: number) =>
      screen.findByRole('button', { name: 'Удалить черновик: Объект ' + i });
    await btn(1);
    expect(
      screen.queryByRole('button', { name: 'Удалить черновик: Объект 21' }),
    ).toBeNull();
    fireEvent.click(
      screen.getByRole('button', { name: 'Показать ещё черновики' }),
    );
    await btn(21);
    fireEvent.click(
      screen.getByRole('button', { name: 'Показать ещё черновики' }),
    );
    await btn(43);
    expect(
      screen.queryByRole('button', { name: 'Показать ещё черновики' }),
    ).toBeNull();
    fireEvent.click(await btn(1));
    expect(confirm).toHaveBeenCalledWith('Удалить черновик «Объект 1»?');
    expect(
      vi.mocked(api).mock.calls.filter(([, method]) => method === 'DELETE'),
    ).toHaveLength(0);
    confirm.mockReturnValue(true);
    offline = true;
    fireEvent.click(await btn(1));
    await screen.findByText(/Не удалось удалить черновик/);
    expect(records.size).toBe(43);
    offline = false;
    const old = records.get('draft-1')!;
    records.set(old.id, { ...old, version: 2 });
    fireEvent.click(await btn(1));
    await screen.findByText(/Черновик изменился или уже завершён/);
    expect(records.size).toBe(43);
    fireEvent.click(await btn(1));
    await screen.findByText('Черновик удалён.');
    expect(records.size).toBe(42);
    expect(api).toHaveBeenCalledWith(
      'v1/account/listing-drafts/draft-1',
      'DELETE',
      { version: 2 },
    );
  } finally {
    confirm.mockRestore();
  }
});

test('external media resumes an incomplete private draft and sends both corrected links only on creation', async () => {
  const drafts = setup();
  const created = vi.fn();
  const view = render(<NewListing onCreated={created} />);
  await fill();
  const tour = 'https://tour.example/flat';
  const video = 'https://video.example/flat';
  fireEvent.change(screen.getByLabelText('Ссылка на видео'), {
    target: { value: 'пока ищу ссылку' },
  });
  fireEvent.change(screen.getByLabelText('Ссылка на 3D-тур'), {
    target: { value: tour },
  });
  fireEvent.click(
    screen.getByRole('button', { name: 'Сохранить в черновики' }),
  );
  await waitFor(() =>
    expect([...drafts.values()][0]?.form.externalMedia).toEqual({
      videoUrl: 'пока ищу ссылку',
      virtualTourUrl: tour,
    }),
  );
  view.unmount();
  render(<NewListing onCreated={created} />);
  fireEvent.click(
    await screen.findByRole('button', { name: /Продолжить.*Квартира рядом/ }),
  );
  const field = screen.getByLabelText<HTMLInputElement>('Ссылка на видео');
  await waitFor(() => expect(field.value).toBe('пока ищу ссылку'));
  fireEvent.submit(field.form!);
  expect(screen.getByRole('alert').textContent).toContain('HTTPS');
  expect(created).not.toHaveBeenCalled();
  fireEvent.change(field, { target: { value: video } });
  fireEvent.click(
    screen.getByRole('button', { name: 'Перейти к фотографиям' }),
  );
  await waitFor(() => expect(created).toHaveBeenCalledWith('listing-1'));
  expect(api).toHaveBeenCalledWith(
    'v1/listings',
    'POST',
    expect.objectContaining({
      externalMedia: { videoUrl: video, virtualTourUrl: tour },
      formDraft: expect.objectContaining({ version: expect.any(Number) }),
    }),
    expect.anything(),
  );
});

test.each([
  ['', ''],
  ['37.5', ''],
  ['181', '91'],
])(
  'optional point %s / %s never creates an origin or blocks a listing',
  async (lon, lat) => {
    setup();
    const created = vi.fn();
    render(<NewListing onCreated={created} />);
    await fill('sale');
    fireEvent.change(screen.getByLabelText('Долгота'), {
      target: { value: lon },
    });
    fireEvent.change(screen.getByLabelText('Широта'), {
      target: { value: lat },
    });
    fireEvent.click(
      screen.getByRole('button', { name: 'Перейти к фотографиям' }),
    );
    await waitFor(() => expect(created).toHaveBeenCalled());
    const call = vi
      .mocked(api)
      .mock.calls.find(
        ([path, method]) => path === 'v1/listings' && method === 'POST',
      );
    const body = call?.[2] as { property: { address: object } };
    expect(body.property.address).not.toHaveProperty('longitude');
    expect(body.property.address).not.toHaveProperty('latitude');
  },
);
