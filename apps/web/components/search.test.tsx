import { afterEach, expect, test, vi } from 'vitest';
import {
  act,
  render,
  screen,
  cleanup,
  fireEvent,
  within,
} from '@testing-library/react';
import SearchProduct from './search';
import PublicMobileTabs from './public-mobile-tabs';
import { AccountEntryLink } from './account-entry-link';
import HomePropertySearch from './home-property-search';
import type { SearchDefinition } from '@raui/types/product';
const navigation = vi.hoisted(() => ({ replace: vi.fn() }));
const { replace } = navigation;
vi.mock('next/navigation', () => ({ useRouter: () => navigation }));
vi.mock('next/dynamic', () => ({
  default:
    () =>
    ({ navigation }: { navigation?: React.ReactNode }) =>
      navigation ?? null,
}));
vi.mock('next/link', () => ({
  default: ({
    children,
    href,
    onClick,
    'aria-label': label,
  }: Pick<
    React.ComponentProps<typeof import('next/link').default>,
    'children' | 'href' | 'onClick' | 'aria-label'
  >) => {
    const url =
      typeof href === 'string'
        ? href
        : String(href.pathname) +
          '?' +
          new URLSearchParams(href.query as Record<string, string>);
    return (
      <a href={url} onClick={onClick} aria-label={label}>
        {children}
      </a>
    );
  },
}));
function stubFetch(
  name: string,
  implementation: (input: string, init?: RequestInit) => Promise<unknown>,
) {
  vi.stubGlobal(name, (input: RequestInfo | URL, init?: RequestInit) =>
    String(input) === '/api/v1/auth/csrf'
      ? Promise.resolve({
          ok: true,
          status: 200,
          json: async () => ({ csrfToken: 'test-session-csrf' }),
        } as Response)
      : implementation(String(input), init),
  );
}
afterEach(() => {
  cleanup();
  navigation.replace.mockClear();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
  window.history.replaceState({}, '', '/search');
});
function captureSearch(fields: unknown[] = []) {
  const fetch = vi.fn<
    (
      url: string,
      options?: RequestInit,
    ) => Promise<{ ok: boolean; json: () => Promise<unknown> }>
  >(async (url) => ({
    ok: true,
    json: async () =>
      url.includes('/categories/')
        ? fields
        : { items: [], total: 0, cursor: null, facets: {} },
  }));
  stubFetch('fetch', fetch);
  return fetch;
}
test('regional catalog opens filters on demand and keeps the draft after collapse', () => {
  captureSearch();
  render(
    <SearchProduct
      compactCatalog
      initialPage={{
        items: [],
        cursor: null,
        total: 0,
        totalIsEstimate: false,
        facets: {},
      }}
    />,
  );
  const toggle = screen.getByRole('button', {
    name: 'Фильтры и сохранение поиска',
  });
  expect(document.querySelector('form.search-filters')).toBeNull();
  fireEvent.click(toggle);
  expect(toggle.getAttribute('aria-expanded')).toBe('true');
  const input = document.querySelector<HTMLInputElement>(
    'form.search-filters input[name="min"]',
  )!;
  fireEvent.change(input, { target: { value: '32000' } });
  fireEvent.click(toggle);
  expect(toggle.getAttribute('aria-expanded')).toBe('false');
  fireEvent.click(toggle);
  expect(
    document.querySelector<HTMLInputElement>(
      'form.search-filters input[name="min"]',
    )?.value,
  ).toBe('32000');
  expect(screen.getByRole('button', { name: 'Найти' })).toBeTruthy();
});
test('list keeps an unlocated offer but only links a located offer to the map', () => {
  captureSearch();
  const offer = {
    id: 'warehouse',
    title: 'Склад в промзоне',
    category: 'commercial',
    deal_type: 'sale',
    price: 5000000,
    price_per_m2: null,
    locality: 'Москва',
    address: 'Москва, промзона',
    district: '',
    latitude: null,
    longitude: null,
    attributes: {},
    media: [],
  };
  render(
    <SearchProduct
      initialPage={{
        items: [
          offer,
          {
            ...offer,
            id: 'office',
            title: 'Офис',
            latitude: 55,
            longitude: 37,
          },
        ],
        total: 2,
        totalIsEstimate: false,
        cursor: null,
        facets: {},
      }}
    />,
  );
  expect(screen.getByRole('link', { name: offer.title })).toBeTruthy();
  expect(screen.getByText('Координаты не уточнены')).toBeTruthy();
  expect(
    screen.getByRole('link', { name: 'На карте' }).getAttribute('href'),
  ).toContain('/listings/office?');
});

function routedDefinition() {
  const target = replace.mock.calls.at(-1)![0] as string;
  const url = new URL(target, window.location.origin);
  return {
    url,
    definition: JSON.parse(
      url.searchParams.get('definition')!,
    ) as SearchDefinition,
  };
}
async function submitReadySearch() {
  const submit = screen.getByRole('button', { name: 'Найти' });
  await vi.waitFor(() => expect(submit).toHaveProperty('disabled', false));
  fireEvent.click(submit);
}

test('home search clears incompatible categories and keeps valid choices on deal changes', () => {
  render(<HomePropertySearch formId="home-search-categories" />);
  const form = screen.getByRole<HTMLFormElement>('search', {
    name: 'Поиск недвижимости',
  });
  const select = within(form).getByLabelText('Тип недвижимости');
  const selectDeal = (name: string) =>
    fireEvent.click(within(form).getByLabelText(name));
  fireEvent.change(select, { target: { value: 'new_build' } });
  selectDeal('Снять');
  expect(new FormData(form).get('category')).toBe('apartment');
  expect(within(form).queryByText('Новостройки')).toBeNull();
  fireEvent.change(select, { target: { value: 'land' } });
  selectDeal('Посуточно');
  expect(new FormData(form).get('category')).toBe('');
  for (const label of [
    'Участки',
    'Паркинг',
    'Коммерческая недвижимость',
    'Вторичное жильё',
  ])
    expect(within(form).queryByText(label)).toBeNull();
  fireEvent.change(select, { target: { value: 'house' } });
  selectDeal('Купить');
  expect(new FormData(form).get('category')).toBe('house');
  expect(within(form).getByText('Новостройки')).toBeTruthy();
});

test('apartment type on the home page sends a group for sale and an exact category for rent', () => {
  render(<HomePropertySearch formId="home-search-test" />);
  const form = screen.getByRole<HTMLFormElement>('search', {
    name: 'Поиск недвижимости',
  });
  const selection = within(form).getByLabelText('Тип недвижимости');
  expect(
    within(form).getByRole('option', { name: 'Все квартиры' }),
  ).toHaveProperty('selected', true);
  expect(within(form).getByPlaceholderText('Адрес, метро или ЖК')).toBeTruthy();
  expect(selection).toHaveProperty('value', 'apartments_for_sale');
  expect(new FormData(form).get('categoryGroup')).toBe('apartments_for_sale');
  expect(new FormData(form).has('category')).toBe(false);
  fireEvent.click(within(form).getByLabelText('Снять'));
  expect(selection).toHaveProperty('value', 'apartment');
  expect(new FormData(form).get('category')).toBe('apartment');
  expect(new FormData(form).has('categoryGroup')).toBe(false);
});

test('a selected group keeps the apartment filters and becomes an exact category when switching to rent', async () => {
  const fetch = captureSearch();
  render(
    <SearchProduct
      initialDefinition={{
        dealType: 'sale',
        category: 'apartment',
        attributes: { rooms: { min: 2 } },
      }}
    />,
  );
  const category = screen.getByLabelText('Объект');
  expect(category).toHaveProperty('value', 'apartment');
  fireEvent.change(category, { target: { value: 'apartments_for_sale' } });
  await submitReadySearch();
  expect(routedDefinition().definition).toMatchObject({
    categoryGroup: 'apartments_for_sale',
    dealType: 'sale',
    attributes: { rooms: { min: 2 } },
  });
  expect(routedDefinition().definition).not.toHaveProperty('category');
  expect(
    fetch.mock.calls.some(([url]) => url.endsWith('/apartment/attributes')),
  ).toBe(true);
  expect(
    fetch.mock.calls.some(([url]) =>
      url.includes('/apartments_for_sale/attributes'),
    ),
  ).toBe(false);

  fireEvent.click(screen.getByLabelText('Снять надолго'));
  expect(category).toHaveProperty('value', 'apartment');
  await submitReadySearch();
  expect(routedDefinition().definition).toMatchObject({
    category: 'apartment',
    dealType: 'long_rent',
    attributes: { rooms: { min: 2 } },
  });
  expect(routedDefinition().definition).not.toHaveProperty('categoryGroup');
});

test('the restored group appears in filters and survives saving and entering the map', async () => {
  const fetch = captureSearch();
  const definition = {
    categoryGroup: 'apartments_for_sale',
    dealType: 'sale',
    price: { max: 8_000_000 },
  } as const;
  render(<SearchProduct initialDefinition={definition} />);
  expect(
    screen.getByRole('heading', {
      name: 'Продажа квартир в новостройках и на вторичном рынке',
    }),
  ).toBeTruthy();
  expect(screen.getByLabelText('Объект')).toHaveProperty(
    'value',
    'apartments_for_sale',
  );
  expect(
    screen.getByRole('button', {
      name: 'Снять фильтр «Объект: Квартиры: новостройки и вторичка»',
    }),
  ).toBeTruthy();
  const save = screen.getByRole('button', { name: 'Сохранить поиск' });
  await vi.waitFor(() => expect(save).toHaveProperty('disabled', false));
  fireEvent.click(save);
  await vi.waitFor(() => {
    const saved = fetch.mock.calls.find(
      ([url]) => url === '/api/v1/account/saved-searches',
    );
    expect(JSON.parse(String(saved?.[1]?.body)).definition).toEqual(definition);
  });
  fireEvent.click(screen.getByRole('button', { name: 'Карта' }));
  expect(routedDefinition().url.searchParams.get('mode')).toBe('map');
  expect(routedDefinition().definition).toEqual(definition);

  fireEvent.click(
    screen.getByRole('button', { name: 'Снять фильтр «Сделка: Купить»' }),
  );
  expect(routedDefinition().definition).toEqual({ price: definition.price });
});
test('list toolbar only switches views, keeping personal links in the navigation', () => {
  captureSearch();
  render(
    <>
      <SearchProduct />
      <PublicMobileTabs signedIn={false} active="/search" />
    </>,
  );
  const views = within(screen.getByRole('group', { name: 'Вид выдачи' }));
  expect(views.getAllByRole('button').map((b) => b.textContent)).toEqual([
    'Список',
    'Карта',
  ]);
  expect(views.queryByRole('link')).toBeNull();
  expect(screen.queryByRole('link', { name: 'Аккаунт' })).toBeNull();

  expect(
    screen.getByRole('link', { name: 'Избранное' }).getAttribute('href'),
  ).toBe('/account?tab=favorite');
  expect(
    screen.getByRole('link', { name: 'Профиль' }).getAttribute('href'),
  ).toBe('/account');
});

test('submits the text query by relevance and retains explicit date sorting', async () => {
  captureSearch();
  render(<SearchProduct />);
  const sort = screen.getByRole('combobox', { name: 'Сортировка' });
  expect(sort).toHaveProperty('value', 'relevance');
  fireEvent.change(screen.getByPlaceholderText('Квартира, район, адрес'), {
    target: { value: 'Тверская 16' },
  });
  await submitReadySearch();
  expect(routedDefinition().definition).toMatchObject({
    q: 'Тверская 16',
    sort: 'relevance',
  });
  fireEvent.change(sort, { target: { value: 'newest' } });
  expect(routedDefinition().definition).toMatchObject({ sort: 'newest' });
});

test('changing order applies to the whole result set and retains the search filters', () => {
  captureSearch();
  render(
    <SearchProduct
      initialDefinition={{
        dealType: 'sale',
        district: 'Хамовники',
        cursor: 'old-page',
      }}
    />,
  );

  const sort = screen.getByRole('combobox', { name: 'Сортировка' });
  expect(sort.closest('form')).toBeNull();
  expect([...sort.querySelectorAll('option')]).toHaveLength(10);
  fireEvent.change(sort, { target: { value: 'price_m2_desc' } });

  expect(routedDefinition().definition).toEqual({
    dealType: 'sale',
    district: 'Хамовники',
    sort: 'price_m2_desc',
  });
});

test('shares the selected developer and complex across search, map and sorting and removes both on reset', async () => {
  const fetch = captureSearch();
  const fallback = fetch.getMockImplementation()!;
  const developerId = '11111111-1111-4111-8111-111111111111';
  const complexId = '22222222-2222-4222-8222-222222222222';
  fetch.mockImplementation(async (url, options) => {
    if (!url.startsWith('/api/v1/search/projects?'))
      return fallback(url, options);
    const params = new URLSearchParams(url.split('?')[1]);
    const developer = params.get('kind') === 'developer';
    if (!developer) expect(params.get('developerId')).toBe(developerId);
    return {
      ok: true,
      json: async () => ({
        items: [
          {
            id: developer ? developerId : complexId,
            name: developer ? 'Парк' : 'Панорама',
            locality: 'Москва',
            regionCode: '77',
          },
        ],
      }),
    };
  });
  const view = render(
    <SearchProduct
      initialFiltersOpen
      initialDefinition={{ dealType: 'sale', regionCode: '77' }}
    />,
  );
  fireEvent.change(screen.getByLabelText('Застройщик'), {
    target: { value: 'Па' },
  });
  fireEvent.click(await screen.findByRole('button', { name: 'Парк · Москва' }));
  fireEvent.change(screen.getByLabelText('ЖК'), { target: { value: 'Па' } });
  fireEvent.click(
    await screen.findByRole('button', { name: 'Панорама · Москва' }),
  );
  await submitReadySearch();

  const selected = routedDefinition().definition;
  expect(selected).toMatchObject({ developerId, complexId });
  view.rerender(
    <SearchProduct initialFiltersOpen initialDefinition={selected} />,
  );
  fireEvent.change(screen.getByRole('combobox', { name: 'Сортировка' }), {
    target: { value: 'newest' },
  });
  const sorted = routedDefinition().definition;
  expect(sorted).toMatchObject({ developerId, complexId, sort: 'newest' });
  view.rerender(
    <SearchProduct initialFiltersOpen initialDefinition={sorted} />,
  );
  fireEvent.click(screen.getByRole('button', { name: 'Карта' }));
  expect(routedDefinition().url.searchParams.get('mode')).toBe('map');
  expect(routedDefinition().definition).toMatchObject({
    developerId,
    complexId,
    sort: 'newest',
  });

  view.rerender(
    <SearchProduct
      initialFiltersOpen
      initialMode="map"
      initialDefinition={sorted}
    />,
  );
  fireEvent.click(screen.getByRole('button', { name: 'Сбросить фильтры' }));
  expect(routedDefinition().definition).not.toHaveProperty('developerId');
  expect(routedDefinition().definition).not.toHaveProperty('complexId');
});

test('parking filters combine types, facility and status, preserving each selected value independently', async () => {
  const fetch = captureSearch([
    {
      code: 'parking_unit_type',
      name: 'Тип объекта',
      kind: 'enum',
      options: ['garage', 'parking_space', 'box'],
    },
    {
      code: 'parking_facility_type',
      name: 'Вид паркинга',
      kind: 'enum',
      options: ['ground', 'multilevel', 'underground'],
    },
    {
      code: 'parking_status',
      name: 'Статус',
      kind: 'enum',
      options: ['owned', 'cooperative', 'negotiable'],
    },
    {
      code: 'electricity',
      name: 'Электричество',
      kind: 'boolean',
      options: [],
    },
    {
      code: 'fire_suppression',
      name: 'Пожаротушение',
      kind: 'boolean',
      options: [],
    },
  ]);
  const definition: SearchDefinition = {
    category: 'parking',
    dealType: 'sale',
    attributes: {
      parking_unit_type: 'garage',
      electricity: false,
      parking: 'Сохраняемый старый выбор',
    },
  };
  const view = render(<SearchProduct initialDefinition={definition} />);
  const types = within(
    await screen.findByRole('group', { name: 'Тип объекта' }),
  );
  const facilities = within(
    screen.getByRole('group', { name: 'Вид паркинга' }),
  );
  const statuses = within(screen.getByRole('group', { name: 'Статус' }));
  const communications = within(
    screen.getByRole('group', { name: 'Коммуникации' }),
  );
  expect(types.getByRole('checkbox', { name: 'Гараж' })).toHaveProperty(
    'checked',
    true,
  );
  expect(communications.getByLabelText('Электричество')).toHaveProperty(
    'value',
    'false',
  );
  fireEvent.click(types.getByRole('checkbox', { name: 'Машино-место' }));
  fireEvent.click(facilities.getByRole('checkbox', { name: 'Наземный' }));
  fireEvent.click(facilities.getByRole('checkbox', { name: 'Подземный' }));
  fireEvent.click(statuses.getByRole('checkbox', { name: 'Кооператив' }));
  fireEvent.change(communications.getByLabelText('Пожаротушение'), {
    target: { value: 'true' },
  });
  await submitReadySearch();
  const applied = routedDefinition().definition;
  expect(applied.attributes).toEqual({
    parking_unit_type: { in: ['garage', 'parking_space'] },
    parking_facility_type: { in: ['ground', 'underground'] },
    parking_status: 'cooperative',
    electricity: false,
    fire_suppression: true,
    parking: 'Сохраняемый старый выбор',
  });
  view.rerender(<SearchProduct initialDefinition={applied} />);
  const save = screen.getByRole('button', { name: 'Сохранить поиск' });
  await vi.waitFor(() => expect(save).toHaveProperty('disabled', false));
  fireEvent.click(save);
  await vi.waitFor(() => {
    const saved = fetch.mock.calls.find(
      ([url]) => url === '/api/v1/account/saved-searches',
    );
    expect(JSON.parse(String(saved?.[1]?.body)).definition).toEqual(applied);
  });
  fireEvent.click(screen.getByRole('button', { name: 'Карта' }));
  expect(routedDefinition().url.searchParams.get('mode')).toBe('map');
  expect(routedDefinition().definition).toEqual(applied);
  expect(
    screen.getByRole('button', {
      name: 'Снять фильтр «Тип объекта: Машино-место»',
    }),
  ).toBeTruthy();
  fireEvent.click(
    screen.getByRole('button', { name: 'Снять фильтр «Тип объекта: Гараж»' }),
  );
  expect(routedDefinition().definition.attributes).toEqual({
    ...applied.attributes,
    parking_unit_type: 'parking_space',
  });
});

test('office filters preserve two lease types, enum choices, false amenities and legacy finishes', async () => {
  const fetch = captureSearch([
    {
      code: 'commercial_building_use',
      name: 'Назначение здания',
      kind: 'enum',
      options: ['business_center', 'office_building'],
    },
    {
      code: 'commercial_access',
      name: 'Доступ',
      kind: 'enum',
      options: ['open', 'passes'],
    },
    {
      code: 'commercial_has_parking',
      name: 'Парковка на объекте',
      kind: 'boolean',
      options: [],
    },
    { code: 'furniture', name: 'Мебель', kind: 'boolean', options: [] },
    {
      code: 'commercial_finish',
      name: 'Отделка помещения',
      kind: 'enum',
      options: ['Без отделки', 'Офисная отделка'],
    },
  ]);
  const definition: SearchDefinition = {
    category: 'commercial',
    dealType: 'long_rent',
    commercialLeaseTypes: ['direct'],
    commercialRentPricePerM2Year: { min: 18000 },
    attributes: {
      commercial_building_use: 'office_building',
      commercial_access: 'passes',
      commercial_has_parking: false,
      furniture: false,
      commercial_finish: 'С отделкой',
    },
  };
  const view = render(<SearchProduct initialDefinition={definition} />);
  const uses = within(
    await screen.findByRole('group', { name: 'Назначение здания' }),
  );
  const access = within(screen.getByRole('group', { name: 'Доступ' }));
  const lease = within(screen.getByRole('group', { name: 'Вид аренды' }));
  expect(uses.getByRole('checkbox', { name: 'Офисное здание' })).toHaveProperty(
    'checked',
    true,
  );
  expect(access.getByRole('checkbox', { name: 'По пропускам' })).toHaveProperty(
    'checked',
    true,
  );
  expect(lease.getByRole('checkbox', { name: 'Прямая аренда' })).toHaveProperty(
    'checked',
    true,
  );
  expect(screen.getByLabelText('Парковка на объекте')).toHaveProperty(
    'value',
    'false',
  );
  expect(screen.getByLabelText('Мебель')).toHaveProperty('value', 'false');
  expect(screen.getByLabelText('Отделка помещения')).toHaveProperty(
    'value',
    'С отделкой',
  );

  fireEvent.click(uses.getByRole('checkbox', { name: 'Бизнес-центр' }));
  fireEvent.click(access.getByRole('checkbox', { name: 'Открытый' }));
  fireEvent.click(lease.getByRole('checkbox', { name: 'Субаренда' }));
  await submitReadySearch();
  const applied = routedDefinition().definition;
  expect(applied).toMatchObject({
    commercialLeaseTypes: ['direct', 'sublease'],
    commercialRentPricePerM2Year: { min: 18000 },
    attributes: {
      ...definition.attributes,
      commercial_building_use: { in: ['business_center', 'office_building'] },
      commercial_access: { in: ['open', 'passes'] },
    },
  });
  view.rerender(<SearchProduct initialDefinition={applied} />);
  expect(
    screen.getByRole('button', {
      name: 'Снять фильтр «Парковка на объекте: Нет»',
    }),
  ).toBeTruthy();
  const save = screen.getByRole('button', { name: 'Сохранить поиск' });
  await vi.waitFor(() => expect(save).toHaveProperty('disabled', false));
  fireEvent.click(save);
  await vi.waitFor(() => {
    const saved = fetch.mock.calls.find(
      ([url]) => url === '/api/v1/account/saved-searches',
    );
    expect(JSON.parse(String(saved?.[1]?.body)).definition).toEqual(applied);
  });
  fireEvent.click(screen.getByRole('button', { name: 'Карта' }));
  expect(routedDefinition().url.searchParams.get('mode')).toBe('map');
  expect(routedDefinition().definition).toEqual(applied);
  fireEvent.click(
    screen.getByRole('button', {
      name: 'Снять фильтр «Вид аренды: Прямая аренда»',
    }),
  );
  expect(routedDefinition().definition.commercialLeaseTypes).toEqual([
    'sublease',
  ]);
  expect(routedDefinition().definition.attributes).toEqual(applied.attributes);

  fireEvent.click(screen.getByLabelText('Купить'));
  expect(screen.queryByRole('group', { name: 'Вид аренды' })).toBeNull();
  await submitReadySearch();
  expect(routedDefinition().definition.attributes).toEqual(applied.attributes);
  expect(routedDefinition().definition).not.toHaveProperty(
    'commercialLeaseTypes',
  );
  expect(routedDefinition().definition).not.toHaveProperty(
    'commercialRentPricePerM2Year',
  );
});

test('commercial infrastructure supports alternatives, map URLs, saved searches and independent clearing', async () => {
  const fetch = captureSearch([
    { code: 'commercial_has_cafe', name: 'Кафе', kind: 'boolean', options: [] },
  ]);
  const definition: SearchDefinition = {
    category: 'commercial',
    dealType: 'sale',
    commercialInfrastructure: ['commercial_has_cafe'],
  };
  const view = render(<SearchProduct initialDefinition={definition} />);
  const summary = await screen.findByText('Инфраструктура', {
    selector: 'summary',
  });
  fireEvent.click(summary);
  const facilities = within(
    screen.getByRole('group', {
      name: 'Достаточно одного из выбранных вариантов',
    }),
  );
  expect(facilities.getByRole('checkbox', { name: 'Кафе' })).toHaveProperty(
    'checked',
    true,
  );
  expect(screen.queryByRole('combobox', { name: 'Кафе' })).toBeNull();
  fireEvent.click(facilities.getByRole('checkbox', { name: 'Парк' }));
  await submitReadySearch();
  const applied = routedDefinition().definition;
  expect(applied.commercialInfrastructure).toEqual([
    'commercial_has_cafe',
    'commercial_has_park',
  ]);

  view.rerender(<SearchProduct initialDefinition={applied} />);
  fireEvent.click(screen.getByRole('button', { name: 'Карта' }));
  expect(routedDefinition().url.searchParams.get('mode')).toBe('map');
  expect(routedDefinition().definition.commercialInfrastructure).toEqual(
    applied.commercialInfrastructure,
  );
  const save = screen.getByRole('button', { name: 'Сохранить поиск' });
  await vi.waitFor(() => expect(save).toHaveProperty('disabled', false));
  fireEvent.click(save);
  await vi.waitFor(() => {
    const saved = fetch.mock.calls.find(
      ([url]) => url === '/api/v1/account/saved-searches',
    );
    expect(JSON.parse(String(saved?.[1]?.body)).definition).toEqual(applied);
  });
  fireEvent.click(
    screen.getByRole('button', {
      name: 'Снять фильтр «Инфраструктура: Кафе»',
    }),
  );
  expect(routedDefinition().definition.commercialInfrastructure).toEqual([
    'commercial_has_park',
  ]);
  fireEvent.change(screen.getByLabelText('Объект'), {
    target: { value: 'parking' },
  });
  await submitReadySearch();
  expect(routedDefinition().definition).not.toHaveProperty(
    'commercialInfrastructure',
  );
});

test('move-in budget, monthly rent, commission and owner are independent and survive map and saved search', async () => {
  const fetch = captureSearch();
  const view = render(
    <SearchProduct
      initialDefinition={{ dealType: 'long_rent', category: 'apartment' }}
    />,
  );
  const quick = within(screen.getByRole('group', { name: 'Быстрые фильтры' }));
  fireEvent.click(quick.getByText('Цена и заселение', { selector: 'summary' }));
  const moveIn = quick.getByLabelText('На заселение до, ₽');
  fireEvent.change(quick.getByLabelText('Цена до'), {
    target: { value: '60000' },
  });
  fireEvent.change(moveIn, { target: { value: '150 000' } });
  fireEvent.blur(moveIn);
  expect(moveIn).toHaveProperty('value', (150000).toLocaleString('ru-RU'));
  expect(quick.getByText(/Если плательщик не указан/)).toBeTruthy();
  expect(quick.getByText(/Без расчёта жильё не попадёт/)).toBeTruthy();
  fireEvent.click(quick.getByLabelText('Без комиссии'));
  expect(quick.getByLabelText('От собственника')).toHaveProperty(
    'checked',
    false,
  );
  fireEvent.click(quick.getByLabelText('От собственника'));
  expect(screen.getByLabelText('Кто сдаёт')).toHaveProperty('value', 'owner');
  await submitReadySearch();
  const applied = routedDefinition().definition;
  expect(applied).toMatchObject({
    dealType: 'long_rent',
    category: 'apartment',
    sellerType: 'owner',
    price: { max: 60000 },
    moveInMax: 150000,
    noCommission: true,
  });
  expect(applied.attributes?.rent_commission).toBeUndefined();
  view.rerender(<SearchProduct initialDefinition={applied} />);
  const save = screen.getByRole('button', { name: 'Сохранить поиск' });
  await vi.waitFor(() => expect(save).toHaveProperty('disabled', false));
  fireEvent.click(save);
  await vi.waitFor(() => {
    const saved = fetch.mock.calls.find(
      ([url]) => url === '/api/v1/account/saved-searches',
    );
    expect(JSON.parse(String(saved?.[1]?.body)).definition).toEqual(applied);
  });
  fireEvent.click(screen.getByRole('button', { name: 'Карта' }));
  expect(routedDefinition().url.searchParams.get('mode')).toBe('map');
  expect(routedDefinition().definition).toEqual(applied);
  fireEvent.click(
    screen.getByRole('button', {
      name: /Снять фильтр «На заселение: до 150\s000 ₽»/,
    }),
  );
  const remaining = routedDefinition().definition;
  expect(remaining).not.toHaveProperty('moveInMax');
  expect(remaining).toMatchObject({
    sellerType: 'owner',
    price: { max: 60000 },
    noCommission: true,
  });
  view.rerender(<SearchProduct initialDefinition={remaining} />);
  fireEvent.click(
    screen.getByRole('button', { name: 'Снять фильтр «От собственника»' }),
  );
  const agentAllowed = routedDefinition().definition;
  expect(agentAllowed).not.toHaveProperty('sellerType');
  expect(agentAllowed).toHaveProperty('noCommission', true);
  view.rerender(<SearchProduct initialDefinition={agentAllowed} />);
  fireEvent.click(
    screen.getByRole('button', { name: 'Снять фильтр «Без комиссии»' }),
  );
  expect(routedDefinition().definition).not.toHaveProperty('noCommission');
});

test('mobile rental filters clear stale budgets and synchronize the seller with advanced selection', async () => {
  captureSearch();
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: query === '(max-width: 719px)',
  }));
  render(
    <SearchProduct
      initialDefinition={{
        dealType: 'long_rent',
        category: 'room',
        sellerType: 'owner',
        moveInMax: 50000,
        noCommission: true,
      }}
    />,
  );
  const owner = screen.getByLabelText('От собственника');
  expect(owner).toHaveProperty('checked', true);
  fireEvent.change(screen.getByLabelText('Кто сдаёт'), {
    target: { value: 'agent' },
  });
  expect(owner).toHaveProperty('checked', false);
  expect(screen.getByLabelText('Без комиссии')).toHaveProperty('checked', true);
  fireEvent.change(screen.getByLabelText('Объект'), {
    target: { value: 'commercial' },
  });
  expect(screen.queryByLabelText('На заселение до, ₽')).toBeNull();
  expect(screen.queryByLabelText('Без комиссии')).toBeNull();
  fireEvent.change(screen.getByLabelText('Объект'), {
    target: { value: 'house' },
  });
  expect(screen.getByLabelText('На заселение до, ₽')).toHaveProperty(
    'value',
    '',
  );
  expect(screen.getByLabelText('Без комиссии')).toHaveProperty(
    'checked',
    false,
  );
  fireEvent.click(screen.getByLabelText('Без комиссии'));
  fireEvent.click(screen.getByLabelText('Посуточно'));
  expect(screen.queryByLabelText('На заселение до, ₽')).toBeNull();
  expect(screen.queryByLabelText('Без комиссии')).toBeNull();
  await submitReadySearch();
  const applied = routedDefinition().definition;
  expect(applied).toMatchObject({
    category: 'house',
    dealType: 'short_rent',
    sellerType: 'agent',
  });
  expect(applied).not.toHaveProperty('moveInMax');
  expect(applied).not.toHaveProperty('noCommission');
});

test('invalid move-in limit opens its field, correction applies and reset clears all rental filters', async () => {
  captureSearch();
  render(
    <SearchProduct
      initialDefinition={{
        dealType: 'long_rent',
        price: { max: 50000 },
        moveInMax: 123000,
        sellerType: 'owner',
        noCommission: true,
      }}
    />,
  );
  const limit = screen.getByLabelText('На заселение до, ₽');
  fireEvent.change(limit, { target: { value: '0' } });
  await submitReadySearch();
  expect(screen.getByText(/Укажите целую сумму/)).toBeTruthy();
  expect(limit.closest('details')).toHaveProperty('open', true);
  expect(document.activeElement).toBe(limit);
  expect(replace).not.toHaveBeenCalled();
  fireEvent.change(limit, { target: { value: '100 000' } });
  expect(screen.queryByText(/Укажите целую сумму/)).toBeNull();
  await submitReadySearch();
  expect(routedDefinition().definition).toMatchObject({
    moveInMax: 100000,
    price: { max: 50000 },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Сбросить фильтры' }));
  for (const key of ['moveInMax', 'noCommission', 'sellerType', 'price'])
    expect(routedDefinition().definition).not.toHaveProperty(key);
});

test('commercial annual rent is shared between quick and expanded filters without replacing price or legacy monthly rates', async () => {
  const fetch = captureSearch();
  const definition: SearchDefinition = {
    category: 'commercial',
    dealType: 'long_rent',
    price: { min: 100000 },
    pricePerM2: { min: 1500, max: 2500 },
    attributes: { commercial_property_type: 'Офис', area: { min: 30 } },
  };
  const view = render(<SearchProduct initialDefinition={definition} />);
  expect(screen.getByLabelText('Цена помещения от, ₽/мес.')).toHaveProperty(
    'value',
    '100000',
  );
  expect(screen.getByLabelText('Ставка от, ₽/м²/мес.')).toHaveProperty(
    'value',
    '1500',
  );
  fireEvent.click(
    screen.getByText('Ставка аренды, ₽/м²/год', { selector: 'summary' }),
  );
  const quick = within(
    screen.getByRole('group', { name: 'Ставка аренды, быстрый фильтр' }),
  );
  const extended = within(
    screen.getByRole('group', { name: 'Ставка аренды, ₽/м²/год' }),
  );
  fireEvent.change(quick.getByLabelText('От, ₽/м²/год'), {
    target: { value: '18000' },
  });
  expect(extended.getByLabelText('От')).toHaveProperty('value', '18000');
  fireEvent.change(extended.getByLabelText('До'), {
    target: { value: '24000' },
  });
  expect(quick.getByLabelText('До, ₽/м²/год')).toHaveProperty('value', '24000');
  await submitReadySearch();
  const applied = routedDefinition().definition;
  expect(applied).toMatchObject({
    price: definition.price,
    pricePerM2: definition.pricePerM2,
    attributes: definition.attributes,
    commercialRentPricePerM2Year: { min: 18000, max: 24000 },
  });
  view.rerender(<SearchProduct initialDefinition={applied} />);
  expect(
    screen.getByRole('button', {
      name: /Снять фильтр «Годовая ставка: от 18\s000 до 24\s000 ₽\/м²\/год»/,
    }),
  ).toBeTruthy();
  const save = screen.getByRole('button', { name: 'Сохранить поиск' });
  await vi.waitFor(() => expect(save).toHaveProperty('disabled', false));
  fireEvent.click(save);
  await vi.waitFor(() => {
    const saved = fetch.mock.calls.find(
      ([url]) => url === '/api/v1/account/saved-searches',
    );
    expect(JSON.parse(String(saved?.[1]?.body)).definition).toEqual(applied);
  });
  fireEvent.click(screen.getByRole('button', { name: 'Карта' }));
  expect(routedDefinition().url.searchParams.get('mode')).toBe('map');
  expect(routedDefinition().definition).toEqual(applied);
  fireEvent.click(screen.getByLabelText('Купить'));
  expect(
    screen.queryByRole('group', { name: 'Ставка аренды, ₽/м²/год' }),
  ).toBeNull();
  expect(screen.getByLabelText('Цена за м² от')).toHaveProperty('value', '');
  await submitReadySearch();
  expect(routedDefinition().definition).toMatchObject({
    category: 'commercial',
    dealType: 'sale',
  });
  expect(routedDefinition().definition.price?.min).toBeUndefined();
  expect(routedDefinition().definition.pricePerM2?.min).toBeUndefined();
  expect(routedDefinition().definition).not.toHaveProperty(
    'commercialRentPricePerM2Year',
  );
});

test('whole or part house filters survive saved searches and maps in supported deals only', async () => {
  const fetch = captureSearch();
  const definition: SearchDefinition = {
    category: 'house',
    dealType: 'long_rent',
    houseOffer: 'part',
  };
  render(<SearchProduct initialDefinition={definition} />);
  expect(screen.getByLabelText('Что сдаётся')).toHaveProperty('value', 'part');
  expect(
    screen.getByRole('button', {
      name: 'Снять фильтр «Что сдаётся: Часть дома»',
    }),
  ).toBeTruthy();
  const save = screen.getByRole('button', { name: 'Сохранить поиск' });
  await vi.waitFor(() => expect(save).toHaveProperty('disabled', false));
  fireEvent.click(save);
  await vi.waitFor(() => {
    const saved = fetch.mock.calls.find(
      ([url]) => url === '/api/v1/account/saved-searches',
    );
    expect(JSON.parse(String(saved?.[1]?.body)).definition).toEqual(definition);
  });
  fireEvent.click(screen.getByRole('button', { name: 'Карта' }));
  expect(routedDefinition().url.searchParams.get('mode')).toBe('map');
  expect(routedDefinition().definition).toEqual(definition);
  fireEvent.click(screen.getByLabelText('Купить'));
  const sold = screen.getByLabelText('Что продаётся');
  expect(sold).toHaveProperty('value', 'part');
  fireEvent.change(sold, { target: { value: 'whole' } });
  await submitReadySearch();
  expect(routedDefinition().definition).toMatchObject({
    category: 'house',
    dealType: 'sale',
    houseOffer: 'whole',
  });
  fireEvent.click(screen.getByLabelText('Посуточно'));
  expect(screen.queryByLabelText('Что сдаётся')).toBeNull();
  await submitReadySearch();
  expect(routedDefinition().definition).not.toHaveProperty('houseOffer');
  fireEvent.click(screen.getByLabelText('Купить'));
  fireEvent.change(screen.getByLabelText('Объект'), {
    target: { value: 'townhouse' },
  });
  expect(screen.queryByLabelText('Что продаётся')).toBeNull();
  await submitReadySearch();
  expect(routedDefinition().definition).not.toHaveProperty('houseOffer');
});

test('accessibility search restores and clears individual confirmed apartment features', async () => {
  captureSearch([
    {
      code: 'accessible_elevator_90cm',
      name: 'Лифт с проёмом от 90 см',
      kind: 'boolean',
      options: [],
    },
  ]);
  render(
    <SearchProduct
      initialFiltersOpen
      initialDefinition={{
        dealType: 'sale',
        categoryGroup: 'apartments_for_sale',
        attributes: { accessible_elevator_90cm: true },
      }}
    />,
  );
  expect(screen.getByText('Доступная среда')).toBeTruthy();
  const lift = screen.getByRole('checkbox', {
    name: 'Лифт с проёмом от 90 см',
  });
  expect(lift).toHaveProperty('checked', true);
  fireEvent.click(lift);
  fireEvent.click(
    screen.getByRole('checkbox', { name: 'Безбарьерный вход в подъезд' }),
  );
  await submitReadySearch();
  expect(routedDefinition().definition.attributes).toEqual({
    accessible_building_entrance: true,
  });
  fireEvent.change(screen.getByLabelText('Объект'), {
    target: { value: 'room' },
  });
  expect(screen.queryByText('Доступная среда')).toBeNull();
  await submitReadySearch();
  expect(routedDefinition().definition.attributes).toEqual({});
});

test('new build contracts restore, save and clear independently from the sale type', async () => {
  const fetch = captureSearch();
  const definition: SearchDefinition = {
    dealType: 'sale',
    categoryGroup: 'apartments_for_sale',
    saleType: 'alternative',
    newBuildSaleContracts: ['housing_cooperative', 'assignment'],
  };
  render(<SearchProduct initialDefinition={definition} />);
  const contracts = within(
    screen.getByRole('group', { name: 'Условия продажи' }),
  );
  expect(
    contracts.getByRole('checkbox', { name: 'Долевое участие (214-ФЗ)' }),
  ).toHaveProperty('checked', false);
  expect(
    contracts.getByRole('checkbox', { name: 'Договор ЖСК' }),
  ).toHaveProperty('checked', true);
  expect(
    contracts.getByRole('checkbox', { name: 'Переуступка' }),
  ).toHaveProperty('checked', true);
  expect(screen.getByLabelText('Вид продажи')).toHaveProperty(
    'value',
    'alternative',
  );
  const cooperative = screen.getByRole('button', {
    name: 'Снять фильтр «Условия продажи: Договор ЖСК»',
  });
  expect(
    screen.getByRole('button', {
      name: 'Снять фильтр «Условия продажи: Переуступка»',
    }),
  ).toBeTruthy();

  const save = screen.getByRole('button', { name: 'Сохранить поиск' });
  await vi.waitFor(() => expect(save).toHaveProperty('disabled', false));
  fireEvent.click(save);
  await vi.waitFor(() => {
    const saved = fetch.mock.calls.find(
      ([url]) => url === '/api/v1/account/saved-searches',
    );
    expect(JSON.parse(String(saved?.[1]?.body)).definition).toEqual(definition);
  });
  fireEvent.click(screen.getByRole('button', { name: 'Карта' }));
  expect(routedDefinition().url.searchParams.get('mode')).toBe('map');
  expect(routedDefinition().definition).toEqual(definition);
  fireEvent.click(cooperative);
  expect(routedDefinition().definition).toMatchObject({
    saleType: 'alternative',
    newBuildSaleContracts: ['assignment'],
  });

  await submitReadySearch();
  expect(routedDefinition().definition).toMatchObject({
    saleType: 'alternative',
    newBuildSaleContracts: ['housing_cooperative', 'assignment'],
  });
  fireEvent.change(screen.getByLabelText('Объект'), {
    target: { value: 'secondary' },
  });
  expect(screen.queryByRole('group', { name: 'Условия продажи' })).toBeNull();
  await submitReadySearch();
  expect(routedDefinition().definition).toMatchObject({
    category: 'secondary',
    saleType: 'alternative',
  });
  expect(routedDefinition().definition).not.toHaveProperty(
    'newBuildSaleContracts',
  );
});

test('new build search combines completed or planned handovers and multiple finishes in the shared apartment scope', async () => {
  const fetch = captureSearch();
  const year = new Date().getFullYear() + 1;
  const definition: SearchDefinition = {
    dealType: 'sale',
    categoryGroup: 'apartments_for_sale',
    newBuildCompletion: { completed: true, years: [year] },
    newBuildFinishes: ['pre_fine', 'fine_with_furniture'],
  };
  render(<SearchProduct initialDefinition={definition} />);
  const completion = within(
    screen.getByRole('group', { name: 'Срок сдачи ЖК' }),
  );
  const finishes = within(
    screen.getByRole('group', { name: 'Отделка новостройки' }),
  );
  expect(completion.getByRole('checkbox', { name: 'Сдан' })).toHaveProperty(
    'checked',
    true,
  );
  expect(
    completion.getByRole('checkbox', { name: String(year) }),
  ).toHaveProperty('checked', true);
  expect(
    finishes.getByRole('checkbox', { name: 'Предчистовая' }),
  ).toHaveProperty('checked', true);
  expect(
    finishes.getByRole('checkbox', { name: 'Чистовая с мебелью' }),
  ).toHaveProperty('checked', true);

  const chip = screen.getByRole('button', {
    name: `Снять фильтр «Срок сдачи ЖК: Сдан, ${year}»`,
  });
  const save = screen.getByRole('button', { name: 'Сохранить поиск' });
  await vi.waitFor(() => expect(save).toHaveProperty('disabled', false));
  fireEvent.click(save);
  await vi.waitFor(() => {
    const saved = fetch.mock.calls.find(
      ([url]) => url === '/api/v1/account/saved-searches',
    );
    expect(JSON.parse(String(saved?.[1]?.body)).definition).toEqual(definition);
  });
  fireEvent.click(screen.getByRole('button', { name: 'Карта' }));
  expect(routedDefinition().url.searchParams.get('mode')).toBe('map');
  expect(routedDefinition().definition).toEqual(definition);
  fireEvent.click(chip);
  expect(routedDefinition().definition.newBuildCompletion).toBeUndefined();
  expect(routedDefinition().definition.newBuildFinishes).toEqual(
    definition.newBuildFinishes,
  );

  fireEvent.change(completion.getByLabelText('С года'), {
    target: { value: String(year + 2) },
  });
  fireEvent.change(screen.getByLabelText('Объект'), {
    target: { value: 'new_build' },
  });
  await submitReadySearch();
  expect(routedDefinition().definition).toMatchObject({
    category: 'new_build',
    newBuildCompletion: { completed: true, years: [year], fromYear: year + 2 },
    newBuildFinishes: definition.newBuildFinishes,
  });
  fireEvent.change(screen.getByLabelText('Объект'), {
    target: { value: 'secondary' },
  });
  expect(screen.queryByRole('group', { name: 'Срок сдачи ЖК' })).toBeNull();
  await submitReadySearch();
  expect(routedDefinition().definition).not.toHaveProperty(
    'newBuildCompletion',
  );
  expect(routedDefinition().definition).not.toHaveProperty('newBuildFinishes');
});

test('room filters preserve exact counts, separate ranges and the explicit legacy filter', async () => {
  const fetch = captureSearch();
  const definition: SearchDefinition = {
    category: 'room',
    dealType: 'long_rent',
    attributes: {
      rooms_in_apartment: { in: [1, 3] },
      rooms_for_rent: { min: 1, max: 2 },
      room_area: { min: 14.5 },
      area: { max: 60 },
      rooms: { min: 2 },
    },
  };
  render(<SearchProduct initialDefinition={definition} />);
  const apartment = within(
    screen.getByRole('group', { name: 'Комнат в квартире' }),
  );
  expect(apartment.getByRole('checkbox', { name: '1' })).toHaveProperty(
    'checked',
    true,
  );
  expect(apartment.getByRole('checkbox', { name: '2' })).toHaveProperty(
    'checked',
    false,
  );
  expect(apartment.getByRole('checkbox', { name: '3' })).toHaveProperty(
    'checked',
    true,
  );
  expect(screen.getByLabelText('Общая площадь до, м²')).toHaveProperty(
    'value',
    '60',
  );
  const roomArea = within(
    screen.getByRole('group', { name: 'Площадь комнаты, м²' }),
  );
  expect(roomArea.getByLabelText('От')).toHaveProperty('value', '14.5');
  const rented = within(screen.getByRole('group', { name: 'Комнат в аренду' }));
  expect(rented.getByLabelText('До')).toHaveProperty('value', '2');
  expect(
    screen.getByRole('button', {
      name: 'Снять фильтр «Комнат в квартире: 1, 3»',
    }),
  ).toBeTruthy();

  const save = screen.getByRole('button', { name: 'Сохранить поиск' });
  await vi.waitFor(() => expect(save).toHaveProperty('disabled', false));
  fireEvent.click(save);
  await vi.waitFor(() => {
    const saved = fetch.mock.calls.find(
      ([url]) => url === '/api/v1/account/saved-searches',
    );
    expect(JSON.parse(String(saved?.[1]?.body)).definition).toEqual(definition);
  });
  fireEvent.click(screen.getByRole('button', { name: 'Карта' }));
  expect(routedDefinition().url.searchParams.get('mode')).toBe('map');
  expect(routedDefinition().definition).toEqual(definition);

  fireEvent.click(apartment.getByRole('checkbox', { name: '1' }));
  fireEvent.click(apartment.getByRole('checkbox', { name: '2' }));
  fireEvent.click(screen.getByLabelText('Купить'));
  expect(screen.queryByRole('group', { name: 'Комнат в аренду' })).toBeNull();
  await submitReadySearch();
  expect(routedDefinition().definition.attributes).toEqual({
    area: { max: 60 },
    room_area: { min: 14.5 },
    rooms: { min: 2 },
    rooms_in_apartment: { in: [2, 3] },
  });
  fireEvent.change(screen.getByLabelText('Объект'), {
    target: { value: 'apartment' },
  });
  expect(screen.queryByRole('group', { name: 'Комнат в квартире' })).toBeNull();
  await submitReadySearch();
  expect(routedDefinition().definition.attributes).toEqual({
    area: { max: 60 },
    rooms: { min: 2 },
  });
});

test('restores, saves and removes rental duration separately from prepayment', async () => {
  const fetch = captureSearch();
  const definition: SearchDefinition = {
    dealType: 'long_rent',
    category: 'room',
    prepayment: '1 месяц',
    longRentDuration: 'several_months',
  };
  render(<SearchProduct initialDefinition={definition} />);
  const duration = screen.getByLabelText('Срок аренды');
  expect(duration).toHaveProperty('value', 'several_months');
  expect(screen.getByLabelText('Предоплата')).toHaveProperty(
    'value',
    '1 месяц',
  );
  const chip = screen.getByRole('button', {
    name: 'Снять фильтр «Срок аренды: На несколько месяцев»',
  });
  const save = screen.getByRole('button', { name: 'Сохранить поиск' });
  await vi.waitFor(() => expect(save).toHaveProperty('disabled', false));
  fireEvent.click(save);
  await vi.waitFor(() => {
    const saved = fetch.mock.calls.find(
      ([url]) => url === '/api/v1/account/saved-searches',
    );
    expect(JSON.parse(String(saved?.[1]?.body)).definition).toEqual(definition);
  });

  fireEvent.click(screen.getByRole('button', { name: 'Карта' }));
  expect(routedDefinition().url.searchParams.get('mode')).toBe('map');
  expect(routedDefinition().definition).toEqual(definition);
  fireEvent.click(chip);
  expect(routedDefinition().definition).toMatchObject({
    category: 'room',
    dealType: 'long_rent',
    prepayment: '1 месяц',
  });
  expect(routedDefinition().definition).not.toHaveProperty('longRentDuration');

  fireEvent.change(duration, { target: { value: 'year_or_longer' } });
  await submitReadySearch();
  expect(routedDefinition().definition).toMatchObject({
    longRentDuration: 'year_or_longer',
    prepayment: '1 месяц',
  });
});

test.each([
  ['sale', 'Купить'],
  ['short_rent', 'Посуточно'],
  ['commercial', undefined],
] as const)(
  'retains duration only for long rent when changing to %s',
  async (value, label) => {
    captureSearch();
    render(
      <SearchProduct
        initialDefinition={{
          dealType: 'long_rent',
          category: 'room',
          longRentDuration: 'year_or_longer',
        }}
      />,
    );
    expect(screen.getByLabelText('Срок аренды')).toHaveProperty(
      'value',
      'year_or_longer',
    );
    if (label) fireEvent.click(screen.getByLabelText(label));
    else
      fireEvent.change(screen.getByLabelText('Объект'), { target: { value } });
    if (label) expect(screen.queryByLabelText('Срок аренды')).toBeNull();
    else
      expect(screen.getByLabelText('Срок аренды')).toHaveProperty(
        'value',
        'year_or_longer',
      );
    await submitReadySearch();
    expect(routedDefinition().definition).toMatchObject(
      label ? { dealType: value } : { category: value },
    );
    if (label)
      expect(routedDefinition().definition).not.toHaveProperty(
        'longRentDuration',
      );
    else
      expect(routedDefinition().definition).toHaveProperty(
        'longRentDuration',
        'year_or_longer',
      );
  },
);

test.each(['list', 'map'] as const)(
  'shows the same quick filters in %s mode',
  (initialMode) => {
    captureSearch();
    render(<SearchProduct initialMode={initialMode} />);

    const quick = within(
      screen.getByRole('group', { name: 'Быстрые фильтры' }),
    );
    expect(quick.getByText('Сделка', { selector: 'summary' })).toBeTruthy();
    expect(quick.getByLabelText('Объект')).toBeTruthy();
    expect(quick.getByText('Комнаты', { selector: 'summary' })).toBeTruthy();
    expect(quick.getByText('Цена', { selector: 'summary' })).toBeTruthy();
    expect(quick.getByLabelText('Регион')).toBeTruthy();
    expect(quick.getByRole('button', { name: 'По метро' })).toBeTruthy();
    expect(quick.getByRole('button', { name: 'Районы Москвы' })).toBeTruthy();
  },
);

test('mobile search groups location controls once and counts only applied filters', () => {
  captureSearch();
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: query === '(max-width: 719px)',
  }));
  render(
    <SearchProduct
      initialDefinition={{
        dealType: 'sale',
        price: { min: 2000000 },
        sort: 'price_asc',
      }}
    />,
  );
  const trigger = screen.getByText('Ещё фильтры', { selector: 'summary' });
  const chips = within(
    screen.getByRole('group', { name: 'Применённые фильтры' }),
  );
  expect(chips.getAllByRole('button', { name: /Снять фильтр/ })).toHaveLength(
    2,
  );
  expect(trigger.textContent).toContain('(2)');
  fireEvent.click(trigger);
  const region = screen.getByLabelText('Регион');
  expect(trigger.closest('details')?.contains(region)).toBe(true);
  expect(screen.getAllByRole('button', { name: 'По метро' })).toHaveLength(1);
});

test('opening advanced filters on mobile brings the panel above the bottom navigation only on open', () => {
  captureSearch();
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: query === '(max-width: 719px)',
  }));
  const callbacks: FrameRequestCallback[] = [];
  vi.stubGlobal('requestAnimationFrame', (fn: FrameRequestCallback) =>
    callbacks.push(fn),
  );
  render(<SearchProduct />);
  const trigger = screen.getByText('Ещё фильтры', { selector: 'summary' });
  const scroll = vi.fn();
  trigger.scrollIntoView = scroll;
  fireEvent.click(trigger);
  callbacks.splice(0).forEach((fn) => fn(0));
  expect(scroll).toHaveBeenCalledWith({ block: 'start' });
  fireEvent.click(trigger);
  callbacks.splice(0).forEach((fn) => fn(0));
  expect(scroll).toHaveBeenCalledOnce();
});

test('Escape closes mobile advanced filters and returns focus without discarding the draft', () => {
  captureSearch();
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: query === '(max-width: 719px)',
  }));
  render(<SearchProduct initialDefinition={{ dealType: 'short_rent' }} />);

  const trigger = screen.getByText('Ещё фильтры', { selector: 'summary' });
  const panel = trigger.closest('details');
  fireEvent.click(trigger);
  expect(panel?.open).toBe(true);

  const guests = screen.getByLabelText('Число гостей');
  fireEvent.change(guests, { target: { value: '3' } });
  guests.focus();
  fireEvent.keyDown(guests, { key: 'Escape' });
  expect(panel?.open).toBe(false);
  expect(document.activeElement).toBe(trigger);

  fireEvent.click(trigger);
  expect(screen.getByLabelText('Число гостей')).toHaveProperty('value', '3');
});

test('shows just the property type on the applied filter while keeping its remove action', () => {
  captureSearch();
  render(
    <SearchProduct
      initialDefinition={{ category: 'apartment', dealType: 'sale' }}
    />,
  );

  const filters = within(
    screen.getByRole('group', { name: 'Применённые фильтры' }),
  );
  const property = filters.getByRole('button', {
    name: 'Снять фильтр «Объект: Квартиры»',
  });
  expect(property.textContent).toBe('Квартиры×');
  fireEvent.click(property);
  expect(routedDefinition().definition).toEqual({ dealType: 'sale' });
});

test.each<[SearchDefinition, string]>([
  [
    { dealType: 'long_rent', category: 'apartment', locality: 'Москва' },
    'Аренда квартир в Москве на длительный срок',
  ],
  [
    { dealType: 'short_rent', category: 'apartment', regionCode: 'moscow' },
    'Посуточная аренда квартир в Москве',
  ],
  [
    { dealType: 'sale', category: 'apartment', district: 'Хамовники' },
    'Продажа квартир в районе Хамовники',
  ],
  [
    {
      dealType: 'sale',
      category: 'apartment',
      attributes: { metro: 'Тверская' },
    },
    'Продажа квартир рядом с метро «Тверская»',
  ],
  [{ category: 'house', regionCode: 'tatarstan' }, 'Дома в Татарстане'],
  [
    { category: 'house', locality: 'Нижний Тагил', regionCode: 'sverdlovsk' },
    'Дома · Нижний Тагил',
  ],
  [{ q: 'улица Мира' }, 'Недвижимость по запросу «улица Мира»'],
])(
  'shows the applied search in the heading for %o',
  async (definition, heading) => {
    captureSearch();
    render(<SearchProduct initialDefinition={definition} />);
    await screen.findByRole('heading', { level: 1, name: heading });
  },
);

test('keeps room limits in the quick filters and updates the heading only after applying the deal', async () => {
  captureSearch();
  const original: SearchDefinition = {
    dealType: 'sale',
    category: 'apartment',
    attributes: { rooms: { min: 0, max: 2 } },
  };
  const view = render(<SearchProduct initialDefinition={original} />);
  const toggle = screen.getByText('Комнаты', { selector: 'summary' });
  expect(toggle.closest('details')?.open).toBe(false);
  fireEvent.click(toggle);
  for (const [label, value] of [
    ['Комнат от', '0'],
    ['Комнат до', '2'],
  ] as const) {
    const input = screen.getByLabelText(label);
    expect(input.closest('details')?.open).toBe(true);
    expect(input).toHaveProperty('value', value);
  }
  fireEvent.click(screen.getByText('Сделка', { selector: 'summary' }));
  fireEvent.click(screen.getByRole('radio', { name: 'Посуточно' }));
  expect(screen.getByRole('heading', { level: 1 }).textContent).toBe(
    'Продажа квартир',
  );
  await submitReadySearch();
  const { definition } = routedDefinition();
  expect(definition.attributes?.rooms).toEqual({ min: 0, max: 2 });
  view.rerender(
    <SearchProduct initialDefinition={definition} initialMode="map" />,
  );
  expect(screen.getByRole('heading', { level: 1 }).textContent).toBe(
    'Посуточная аренда квартир',
  );
  view.rerender(<SearchProduct initialDefinition={original} />);
  expect(screen.getByRole('heading', { level: 1 }).textContent).toBe(
    'Продажа квартир',
  );
});

test.each([
  ['min', 'max', 'Цена до'],
  ['roomsMin', 'roomsMax', 'Комнат до'],
  ['areaMin', 'areaMax', 'Площадь до, м²'],
  ['m2min', 'm2max', 'Цена за м² до'],
])(
  'keeps the current results and focuses an inverted range %s / %s',
  async (from, to, label) => {
    captureSearch();
    const { container } = render(<SearchProduct />);
    const min = container.querySelector<HTMLInputElement>(
      'input[name="' + from + '"]',
    )!;
    const max = container.querySelector<HTMLInputElement>(
      'input[name="' + to + '"]',
    )!;
    fireEvent.change(min, { target: { value: '3' } });
    fireEvent.change(max, { target: { value: '2' } });
    await submitReadySearch();
    expect(replace).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(max);
    expect(max.validity.customError).toBe(true);
    expect(max.closest('details')?.open ?? true).toBe(true);
    expect(screen.getByRole('alert').textContent).toContain(label);
    fireEvent.change(min, { target: { value: '2' } });
    expect(max.validity.customError).toBe(false);
    await submitReadySearch();
    expect(replace).toHaveBeenCalledTimes(1);
  },
);

test('uses the archived search heading and preserves the title for a regional catalog', () => {
  captureSearch();
  const view = render(<SearchProduct />);
  expect(screen.getByRole('heading', { level: 1 }).textContent).toBe(
    'Расширенный поиск',
  );
  view.rerender(<SearchProduct title="Квартиры в Москве" />);
  expect(screen.getByRole('heading', { level: 1 }).textContent).toBe(
    'Квартиры в Москве',
  );
});

test.each(['Избранное', 'Профиль'])(
  'keeps unsaved filters and returns focus when a guest closes %s',
  async (name) => {
    captureSearch();
    window.history.replaceState({}, '', '/search?mode=list');
    render(
      <>
        <SearchProduct />
        <PublicMobileTabs signedIn={false} active="/search" />
      </>,
    );
    const price = screen.getByLabelText('Цена от') as HTMLInputElement;
    fireEvent.change(price, { target: { value: '2500000' } });
    const link = screen.getByRole('link', { name });
    fireEvent.click(link);
    expect(
      screen.getByRole('dialog', { name: 'Вход или регистрация' }),
    ).toBeTruthy();
    expect(window.location.search).toBe('?mode=list');
    fireEvent.click(screen.getByRole('button', { name: 'Закрыть' }));
    await vi.waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(document.activeElement).toBe(link);
    expect(price.value).toBe('2500000');
  },
);

test('selecting a metro station preserves region and price when switching to the map', async () => {
  stubFetch('fetch', async (url) => ({
    ok: true,
    json: async () =>
      url.includes('/attributes')
        ? [{ code: 'metro', name: 'Метро', kind: 'string', options: [] }]
        : { items: [], total: 0, cursor: null, facets: {} },
  }));
  const view = render(
    <SearchProduct
      initialDefinition={{
        category: 'apartment',
        regionCode: 'saint_petersburg',
        price: { max: 8500000 },
      }}
    />,
  );
  fireEvent.click(screen.getByText('Ещё фильтры', { exact: true }));
  const metro = await screen.findByLabelText('Метро');
  fireEvent.focus(metro);
  fireEvent.change(metro, { target: { value: 'Авто' } });
  fireEvent.click(
    screen.getByRole('button', { name: 'Автово · Кировско-Выборгская' }),
  );
  await submitReadySearch();
  const list = routedDefinition();
  expect(list.definition).toMatchObject({
    regionCode: 'saint_petersburg',
    price: { max: 8500000 },
    attributes: { metro: 'Автово' },
  });
  window.history.replaceState({}, '', list.url);
  view.rerender(<SearchProduct initialDefinition={list.definition} />);
  fireEvent.click(screen.getByRole('button', { name: /^Карта$/ }));
  const map = routedDefinition();
  expect(map.url.searchParams.get('mode')).toBe('map');
  expect(map.definition).toMatchObject({
    regionCode: 'saint_petersburg',
    price: { max: 8500000 },
    attributes: { metro: 'Автово' },
  });
});

test('exposes the metro diagram in map mode while filters are closed', () => {
  captureSearch();
  render(
    <SearchProduct
      initialMode="map"
      initialDefinition={{ regionCode: 'moscow', dealType: 'long_rent' }}
    />,
  );
  expect(screen.getByText('Ещё фильтры').closest('details')?.open).toBe(false);
  const metro = screen.getByRole('button', { name: 'По метро' });
  expect(metro.closest('details')).toBeNull();
  expect(metro.getAttribute('aria-haspopup')).toBe('dialog');
});

test('short rental guest count uses a minimum capacity and clears on other deals', async () => {
  captureSearch();
  render(<SearchProduct initialDefinition={{ dealType: 'short_rent' }} />);
  expect(screen.getByLabelText('Цена за сутки от')).toBeTruthy();
  expect(screen.getByLabelText('Цена за сутки до')).toBeTruthy();
  expect(screen.getByLabelText('Число гостей').closest('details')?.open).toBe(
    false,
  );
  fireEvent.click(screen.getByText('Ещё фильтры', { exact: true }));
  fireEvent.change(screen.getByLabelText('Число гостей'), {
    target: { value: '3' },
  });
  fireEvent.change(screen.getByLabelText('Заезд'), {
    target: { value: '2026-12-30' },
  });
  fireEvent.change(screen.getByLabelText('Выезд'), {
    target: { value: '2027-01-02' },
  });
  await submitReadySearch();
  expect(routedDefinition().definition.attributes?.guest_capacity).toEqual({
    min: 3,
  });
  expect(routedDefinition().definition.attributes).toMatchObject({
    rental_available_from: { max: 20261230 },
    rental_available_until: { min: 20270102 },
    rental_minimum_nights: { max: 3 },
  });
  fireEvent.click(screen.getByRole('radio', { name: 'Снять надолго' }));
  expect(screen.queryByLabelText('Число гостей')).toBeNull();
  await submitReadySearch();
  expect(routedDefinition().definition.attributes).not.toHaveProperty(
    'guest_capacity',
  );
});
test('short rental dates restore from a link and reject a reversed stay', async () => {
  captureSearch();
  render(
    <SearchProduct
      initialDefinition={{
        dealType: 'short_rent',
        attributes: {
          rental_available_from: { max: 20261230 },
          rental_available_until: { min: 20270102 },
          rental_minimum_nights: { max: 3 },
        },
      }}
    />,
  );
  expect(screen.getByLabelText('Заезд')).toHaveProperty('value', '2026-12-30');
  expect(screen.getByLabelText('Выезд')).toHaveProperty('value', '2027-01-02');

  fireEvent.change(screen.getByLabelText('Выезд'), {
    target: { value: '2026-12-29' },
  });
  await submitReadySearch();
  expect(screen.getByText(/Выезд должен быть позже заезда/)).toBeTruthy();
  expect(replace).not.toHaveBeenCalled();

  fireEvent.click(screen.getByRole('radio', { name: 'Снять надолго' }));
  await submitReadySearch();
  for (const code of [
    'rental_available_from',
    'rental_available_until',
    'rental_minimum_nights',
  ]) {
    expect(routedDefinition().definition.attributes ?? {}).not.toHaveProperty(
      code,
    );
  }
});
test('long rental utilities filter restores explicit false and clears on sale', async () => {
  captureSearch();
  render(
    <SearchProduct
      initialDefinition={{
        dealType: 'long_rent',
        attributes: { utilities_included: false },
      }}
    />,
  );
  const field = screen.getByLabelText('Коммунальные платежи включены');
  expect(field).toHaveProperty('value', 'false');
  fireEvent.change(field, { target: { value: 'true' } });
  await submitReadySearch();
  expect(routedDefinition().definition.attributes?.utilities_included).toBe(
    true,
  );

  fireEvent.click(screen.getByRole('radio', { name: 'Купить' }));
  expect(screen.queryByLabelText('Коммунальные платежи включены')).toBeNull();
  await submitReadySearch();
  expect(routedDefinition().definition.dealType).toBe('sale');
  expect(routedDefinition().definition.attributes).not.toHaveProperty(
    'utilities_included',
  );
});
test.each(['list', 'map'] as const)(
  'restores and applies the photo filter in %s mode',
  async (initialMode) => {
    captureSearch();
    render(
      <SearchProduct
        initialFiltersOpen
        initialMode={initialMode}
        initialDefinition={{ hasPhotos: true }}
      />,
    );
    const filter = screen.getByLabelText('Только с фото');
    expect(filter).toHaveProperty('checked', true);
    fireEvent.click(filter);
    await submitReadySearch();
    expect(routedDefinition().definition).not.toHaveProperty('hasPhotos');
    fireEvent.click(filter);
    await submitReadySearch();
    const { url, definition } = routedDefinition();
    expect(url.searchParams.get('mode')).toBe(initialMode);
    expect(definition.hasPhotos).toBe(true);
  },
);
test('pending or failed advanced lookup blocks form submission until retry safely restores saved attributes', async () => {
  const replies: {
    resolve: (value: unknown) => void;
    reject: (error: Error) => void;
  }[] = [];
  stubFetch(
    'fetch',
    vi.fn(async (url: string) => ({
      ok: true,
      json: () =>
        url.includes('/categories/')
          ? new Promise((resolve, reject) => replies.push({ resolve, reject }))
          : Promise.resolve({
              items: [],
              total: 0,
              totalIsEstimate: false,
              cursor: null,
              facets: {},
            }),
    })),
  );
  const view = render(
    <SearchProduct
      initialDefinition={{
        category: 'apartment',
        attributes: {
          elevator: false,
          floor: { max: 8 },
          unseen: 'saved',
        },
      }}
    />,
  );
  await screen.findByText(/Объявления не найдены/);
  const form = view.container.querySelector('form')!;
  fireEvent.submit(form);
  expect(replace).not.toHaveBeenCalled();
  expect(screen.getByRole('button', { name: 'Найти' })).toHaveProperty(
    'disabled',
    true,
  );
  await act(async () => replies[0]!.reject(new Error('unavailable')));
  fireEvent.submit(form);
  expect(replace).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: /Повторить.*фильтр/ }));
  await vi.waitFor(() => expect(replies).toHaveLength(2));
  await act(async () =>
    replies[1]!.resolve([
      { code: 'elevator', name: 'Лифт', kind: 'boolean', options: [] },
      { code: 'floor', name: 'Этаж', kind: 'number', options: [] },
    ]),
  );
  expect(screen.getByRole('button', { name: 'Найти' })).toHaveProperty(
    'disabled',
    false,
  );
  fireEvent.submit(form);
  expect(routedDefinition().definition.attributes).toEqual({
    elevator: false,
    floor: { max: 8 },
    unseen: 'saved',
  });
  fireEvent.change(screen.getByLabelText('Лифт'), { target: { value: '' } });
  fireEvent.change(screen.getByLabelText('До'), { target: { value: '' } });
  fireEvent.submit(form);
  expect(routedDefinition().definition.attributes).toEqual({ unseen: 'saved' });
});
test('category submission waits for current fields and visibly removes prior-category attributes', async () => {
  const replies: ((value: unknown) => void)[] = [];
  stubFetch(
    'fetch',
    vi.fn(async (url: string) => ({
      ok: true,
      json: () =>
        url.includes('/categories/')
          ? new Promise((resolve) => replies.push(resolve))
          : Promise.resolve({
              items: [],
              total: 0,
              totalIsEstimate: false,
              cursor: null,
              facets: {},
            }),
    })),
  );
  const view = render(
    <SearchProduct
      initialDefinition={{
        category: 'apartment',
        attributes: { elevator: false, rooms: { min: 2, max: 4 } },
      }}
    />,
  );
  await vi.waitFor(() => expect(replies).toHaveLength(1));
  await act(async () =>
    replies[0]!([
      { code: 'elevator', name: 'Лифт', kind: 'boolean', options: [] },
    ]),
  );
  fireEvent.change(screen.getByLabelText('Объект'), {
    target: { value: 'house' },
  });
  fireEvent.submit(view.container.querySelector('form')!);
  expect(replace).not.toHaveBeenCalled();
  expect(screen.queryByLabelText('Лифт')).toBeNull();
  await vi.waitFor(() => expect(replies).toHaveLength(2));
  await act(async () =>
    replies[1]!([
      { code: 'elevator', name: 'Лифт', kind: 'boolean', options: [] },
    ]),
  );
  expect(screen.getByLabelText('Лифт')).toHaveProperty('value', '');
  expect(screen.getByText(/фильтры.*предыдущ.*категории/i)).toBeTruthy();
  fireEvent.submit(view.container.querySelector('form')!);
  expect(routedDefinition().definition.attributes).toEqual({
    rooms: { min: 2, max: 4 },
  });
  expect(routedDefinition().definition.category).toBe('house');
});
test('does not send room bounds with commercial property searches', async () => {
  captureSearch();
  render(
    <SearchProduct
      initialDefinition={{
        category: 'apartment',
        attributes: { rooms: { min: 2 } },
      }}
    />,
  );
  fireEvent.change(screen.getByLabelText('Объект'), {
    target: { value: 'commercial' },
  });
  expect(screen.queryByLabelText('Комнат от')).toBeNull();
  await submitReadySearch();
  expect(routedDefinition().definition).toMatchObject({
    category: 'commercial',
    attributes: {},
  });
});
test('clears saved mortgage and market filters when applying a rental', async () => {
  captureSearch();
  render(
    <SearchProduct
      initialDefinition={{
        category: 'apartment',
        dealType: 'sale',
        attributes: { mortgage: true, market: 'Вторичное жильё' },
      }}
    />,
  );
  fireEvent.click(screen.getByRole('radio', { name: 'Снять надолго' }));
  await submitReadySearch();
  expect(routedDefinition().definition).toMatchObject({
    dealType: 'long_rent',
    attributes: {},
  });
});
test('resets from the filter panel without losing location, category, rooms or map', () => {
  captureSearch();
  render(
    <SearchProduct
      initialMode="map"
      initialFiltersOpen
      initialDefinition={{
        regionCode: '77',
        category: 'apartment',
        price: { min: 1 },
        attributes: { rooms: { min: 2 } },
      }}
    />,
  );
  fireEvent.click(screen.getByRole('button', { name: 'Сбросить фильтры' }));
  const { url, definition } = routedDefinition();
  expect(url.searchParams.get('mode')).toBe('map');
  expect(url.searchParams.get('filters')).toBe('1');
  expect(definition).toEqual({
    regionCode: '77',
    category: 'apartment',
    attributes: { rooms: { min: 2 } },
  });
});
test.each(['sale', 'long_rent', 'short_rent'] as const)(
  'reset in the filter panel keeps the applied deal and region but clears the price for %s',
  (dealType) => {
    captureSearch();
    render(
      <SearchProduct
        initialFiltersOpen
        initialDefinition={{
          dealType,
          regionCode: 'moscow',
          price: { min: 35000, max: 88000 },
        }}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Сбросить фильтры' }));
    expect(routedDefinition().definition).toEqual({
      dealType,
      regionCode: 'moscow',
    });
  },
);

test('explicit clear all removes the deal and the price, a single deal has only its own removal button', () => {
  captureSearch();
  const view = render(
    <SearchProduct
      initialDefinition={{ dealType: 'long_rent', price: { max: 88000 } }}
    />,
  );
  fireEvent.click(screen.getByRole('button', { name: 'Очистить всё' }));
  expect(routedDefinition().definition).toEqual({});
  view.rerender(
    <SearchProduct initialDefinition={{ dealType: 'long_rent' }} />,
  );
  expect(screen.queryByRole('button', { name: /^Очистить/ })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: /Снять фильтр «Сделка/ }));
  expect(routedDefinition().definition).toEqual({});
});

test('applies the pending price and photo requirement when sorting, keeping zero', async () => {
  captureSearch();
  render(<SearchProduct initialFiltersOpen />);
  const sort = await screen.findByRole('combobox', { name: 'Сортировка' });
  fireEvent.change(screen.getByLabelText('Цена от'), {
    target: { value: '0' },
  });
  fireEvent.change(screen.getByLabelText('Цена до'), {
    target: { value: '3900000' },
  });
  fireEvent.click(screen.getByLabelText('Только с фото'));
  fireEvent.change(sort, { target: { value: 'price_asc' } });
  expect(routedDefinition().definition).toMatchObject({
    sort: 'price_asc',
    price: { min: 0, max: 3900000 },
    hasPhotos: true,
  });
  expect(replace).toHaveBeenCalledTimes(1);
});

test('rejects inverted prices on sorting with one error next to the upper bound', async () => {
  captureSearch();
  render(<SearchProduct />);
  const sort = await screen.findByRole('combobox', { name: 'Сортировка' });
  const min = screen.getByLabelText('Цена от');
  const max = screen.getByLabelText('Цена до');
  fireEvent.change(min, { target: { value: '3100000' } });
  fireEvent.change(max, { target: { value: '3000000' } });
  fireEvent.change(sort, { target: { value: 'newest' } });
  expect(replace).not.toHaveBeenCalled();
  expect(screen.getAllByRole('alert')).toHaveLength(1);
  expect(max.getAttribute('aria-describedby')).toBe(
    screen.getByRole('alert').id,
  );
  expect(max.closest('details')?.contains(screen.getByRole('alert'))).toBe(
    true,
  );
  expect(document.activeElement).toBe(max);
  const panel = max.closest('details')!;
  panel.open = false;
  fireEvent.click(screen.getByRole('button', { name: 'Найти' }));
  expect(panel.open).toBe(true);
  expect(document.activeElement).toBe(max);
  expect(replace).not.toHaveBeenCalled();
  fireEvent.change(max, { target: { value: '3100000' } });
  expect(screen.queryByRole('alert')).toBeNull();
  expect(max.hasAttribute('aria-invalid')).toBe(false);
  fireEvent.change(sort, { target: { value: 'newest' } });
  expect(routedDefinition().definition).toMatchObject({
    sort: 'newest',
    price: { min: 3100000, max: 3100000 },
  });
});

test('removing a saved search is explicit in both controls', async () => {
  const calls: string[] = [];
  stubFetch('fetch', async (url, init) => {
    if (url.includes('account/saved-searches'))
      calls.push(init?.method ?? 'GET');
    return {
      ok: true,
      status: 200,
      json: async () =>
        url.includes('account/saved-searches')
          ? { id: 'sample' }
          : url.includes('categories/')
            ? []
            : { items: [], total: 0, facets: {} },
    };
  });
  render(<SearchProduct initialFiltersOpen />);
  const expanded = screen.getByRole('button', {
    name: 'Сохранить текущий поиск',
  });
  await vi.waitFor(() => expect(expanded).toHaveProperty('disabled', false));
  fireEvent.click(expanded);
  await vi.waitFor(() =>
    expect(expanded.textContent).toBe('Убрать из сохранённых'),
  );
  expect(calls).toEqual(['POST']);
  expect(
    screen.getAllByRole('button', { name: 'Убрать из сохранённых' }),
  ).toHaveLength(2);
  fireEvent.click(expanded);
  await vi.waitFor(() =>
    expect(expanded.textContent).toBe('Сохранить текущий поиск'),
  );
  expect(calls).toEqual(['POST', 'DELETE']);
});

test('enables saving after reverting the last edit and avoids a zero-result invitation', async () => {
  captureSearch();
  render(<SearchProduct initialFiltersOpen />);
  await screen.findByRole('button', { name: 'Применить фильтры' });
  const save = screen.getByRole('button', { name: 'Сохранить текущий поиск' });
  const photos = screen.getByLabelText('Только с фото');
  fireEvent.click(photos);
  expect(save).toHaveProperty('disabled', true);
  fireEvent.click(photos);
  await vi.waitFor(() => expect(save).toHaveProperty('disabled', false), {
    timeout: 1800,
  });
  expect(replace).not.toHaveBeenCalled();
});

test('a sale price cannot turn into a nightly rent', async () => {
  captureSearch();
  render(
    <SearchProduct
      initialDefinition={{
        category: 'apartment',
        dealType: 'sale',
        price: { min: 3000000, max: 5000000 },
        pricePerM2: { min: 170000 },
      }}
    />,
  );
  fireEvent.click(screen.getByLabelText('Посуточно'));
  expect(screen.getByLabelText('Цена за сутки от')).toHaveProperty('value', '');
  expect(screen.getByLabelText('Цена за сутки до')).toHaveProperty('value', '');
  fireEvent.change(screen.getByLabelText('Цена за сутки до'), {
    target: { value: '5000' },
  });
  await submitReadySearch();
  expect(routedDefinition().definition.price).toEqual({ max: 5000 });
  expect(routedDefinition().definition.pricePerM2?.min).toBeUndefined();
});

test('filter preview uses an API total for the new ranges without applying the draft', async () => {
  const fetch = vi.fn(async (url: string, init?: RequestInit) => ({
    ok: true,
    json: async () =>
      url.includes('/categories/')
        ? []
        : url.endsWith('/v1/search') && init?.body
          ? {
              items: [],
              total: 3,
              totalIsEstimate: true,
              cursor: null,
              facets: {},
            }
          : { items: [], total: 0, cursor: null, facets: {} },
  }));
  stubFetch('fetch', fetch);
  render(
    <SearchProduct
      initialFiltersOpen
      initialPage={{
        items: [],
        total: 8,
        totalIsEstimate: false,
        cursor: null,
        facets: {},
      }}
    />,
  );
  expect(
    screen.getByRole('button', { name: 'Смотреть 8 объявлений' }),
  ).toBeTruthy();
  fireEvent.change(screen.getByLabelText('Площадь до, м²'), {
    target: { value: '40' },
  });
  expect(
    screen.queryByRole('button', { name: 'Смотреть 8 объявлений' }),
  ).toBeNull();
  expect(
    (
      await screen.findByRole('button', {
        name: 'Смотреть объявления. Примерно 3 объявления',
      })
    ).textContent,
  ).toBe('Смотреть объявления (≈3)');
  const [, request] = fetch.mock.calls.find(([url]) =>
    url.endsWith('/v1/search'),
  )!;
  expect(JSON.parse(String(request?.body))).toMatchObject({
    limit: 1,
    attributes: { area: { max: 40 } },
  });
  expect(replace).not.toHaveBeenCalled();
});
test('reads plot area in sotkas without changing the square-meter search contract', async () => {
  captureSearch();
  render(
    <SearchProduct
      initialFiltersOpen
      initialDefinition={{
        category: 'land',
        attributes: { area: { min: 1200 } },
      }}
    />,
  );
  expect(screen.getByLabelText('Площадь участка от, сот.')).toHaveProperty(
    'value',
    '12',
  );
  fireEvent.click(
    screen.getByText('Площадь участка, сот.', { selector: 'summary' }),
  );
  const quick = within(
    screen.getByRole('group', { name: 'Площадь участка, быстрый фильтр' }),
  );
  expect(quick.getByLabelText('От, сот.')).toHaveProperty('value', '12');
  fireEvent.change(quick.getByLabelText('До, сот.'), {
    target: { value: '18.29' },
  });
  expect(screen.getByLabelText('Площадь участка до, сот.')).toHaveProperty(
    'value',
    '18.29',
  );
  await submitReadySearch();
  expect(routedDefinition().definition.attributes?.area).toEqual({
    min: 1200,
    max: 1829,
  });
  expect(routedDefinition().definition.attributes?.land_area).toBeUndefined();
});
test.each(['house', 'townhouse'])(
  'filters the land and building areas independently for %s and keeps old links working',
  async (category) => {
    stubFetch(
      'fetch',
      vi.fn(async (url: string) => ({
        ok: true,
        json: async () =>
          url.includes('/categories/')
            ? [
                {
                  code: 'land_area',
                  name: 'Площадь участка, м²',
                  kind: 'number',
                  options: [],
                },
              ]
            : { items: [], total: 0, cursor: null, facets: {} },
      })),
    );
    const oldDefinition: SearchDefinition = {
      category,
      dealType: 'sale',
      attributes: { area: { min: 110, max: 180 } },
    };
    const view = render(
      <SearchProduct initialFiltersOpen initialDefinition={oldDefinition} />,
    );
    const land = within(
      await screen.findByRole('group', { name: 'Площадь участка, сот.' }),
    );
    expect(screen.getByLabelText('Площадь дома от, м²')).toHaveProperty(
      'value',
      '110',
    );
    expect(land.getByLabelText('От')).toHaveProperty('value', '');
    fireEvent.click(
      screen.getByText('Площадь дома, м²', { selector: 'summary' }),
    );
    const quickHouse = within(
      screen.getByRole('group', { name: 'Площадь дома, быстрый фильтр' }),
    );
    expect(quickHouse.getByLabelText('От, м²')).toHaveProperty('value', '110');
    expect(quickHouse.getByLabelText('До, м²')).toHaveProperty('value', '180');
    await submitReadySearch();
    expect(routedDefinition().definition.attributes).toEqual(
      oldDefinition.attributes,
    );

    fireEvent.click(
      screen.getByText('Площадь участка, сот.', { selector: 'summary' }),
    );
    const quickLand = within(
      screen.getByRole('group', { name: 'Площадь участка, быстрый фильтр' }),
    );
    fireEvent.change(quickLand.getByLabelText('От, сот.'), {
      target: { value: '6.29' },
    });
    expect(land.getByLabelText('От')).toHaveProperty('value', '6.29');
    fireEvent.change(land.getByLabelText('До'), { target: { value: '12' } });
    expect(quickLand.getByLabelText('До, сот.')).toHaveProperty('value', '12');
    await submitReadySearch();
    const appliedDefinition = routedDefinition().definition;
    expect(appliedDefinition.attributes).toEqual({
      area: { min: 110, max: 180 },
      land_area: { min: 629, max: 1200 },
    });

    view.unmount();
    render(
      <SearchProduct
        initialFiltersOpen
        initialDefinition={appliedDefinition}
      />,
    );
    const restoredLand = within(
      await screen.findByRole('group', { name: 'Площадь участка, сот.' }),
    );
    expect(restoredLand.getByLabelText('От')).toHaveProperty('value', '6.29');
    expect(restoredLand.getByLabelText('До')).toHaveProperty('value', '12');
    expect(screen.getByLabelText('Площадь дома до, м²')).toHaveProperty(
      'value',
      '180',
    );
    fireEvent.click(
      screen.getByRole('button', {
        name: 'Снять фильтр «Площадь участка, сот.: от 6,29 до 12»',
      }),
    );
    expect(routedDefinition().definition.attributes).toEqual(
      oldDefinition.attributes,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Карта' }));
    expect(routedDefinition().url.searchParams.get('mode')).toBe('map');
    expect(routedDefinition().definition.attributes).toEqual(
      appliedDefinition.attributes,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Сбросить фильтры' }));
    expect(routedDefinition().definition.attributes).toBeUndefined();
    expect(screen.getByLabelText('Площадь до, м²')).toHaveProperty('value', '');
  },
);

test.each(['land', 'commercial', 'parking'])(
  'keeps the short rental availability period without guest filters for %s',
  async (category) => {
    const fetch = captureSearch();
    const dates = {
      rental_available_from: { max: 20270102 },
      rental_available_until: { min: 20270105 },
      rental_minimum_nights: { max: 3 },
    };
    render(
      <SearchProduct
        initialFiltersOpen
        initialDefinition={{
          dealType: 'short_rent',
          category,
          attributes: {
            ...dates,
            guest_capacity: { min: 2 },
            allows_children: true,
          },
        }}
      />,
    );
    const period = within(
      screen.getByRole('group', { name: 'Период доступности' }),
    );
    expect(period.getByLabelText('Доступно с')).toHaveProperty(
      'value',
      '2027-01-02',
    );
    expect(period.getByLabelText('Доступно до')).toHaveProperty(
      'value',
      '2027-01-05',
    );
    expect(screen.queryByLabelText('Число гостей')).toBeNull();
    expect(screen.queryByLabelText('Можно с детьми')).toBeNull();
    expect(
      screen.getByRole('button', {
        name: /Снять фильтр.*Период доступности.*02.01.2027.*05.01.2027/,
      }),
    ).toBeTruthy();
    const save = screen.getByRole('button', { name: 'Сохранить поиск' });
    await vi.waitFor(() => expect(save).toHaveProperty('disabled', false));
    fireEvent.click(save);
    await vi.waitFor(() => {
      const request = fetch.mock.calls.find(
        ([url]) => url === '/api/v1/account/saved-searches',
      );
      expect(
        JSON.parse(String(request?.[1]?.body)).definition.attributes,
      ).toEqual(dates);
    });
    await submitReadySearch();
    expect(routedDefinition().definition.attributes).toEqual(dates);
  },
);

test('country materials, bedrooms, gas availability and an exact old gas filter respect object scope', async () => {
  stubFetch(
    'fetch',
    vi.fn(async (url: string) => ({
      ok: true,
      json: async () =>
        url.includes('/categories/')
          ? [
              {
                code: 'country_house_material',
                name: 'Материал дома',
                kind: 'enum',
                options: ['brick', 'frame'],
              },
              {
                code: 'country_heating_type',
                name: 'Тип отопления',
                kind: 'enum',
                options: ['stove', 'electric'],
              },
              {
                code: 'country_bedroom_count',
                name: 'Количество спален',
                kind: 'number',
                options: [],
              },
              {
                code: 'country_gas_source',
                name: 'Газоснабжение',
                kind: 'enum',
                options: [
                  'connected',
                  'connection_possible',
                  'gasholder',
                  'none',
                ],
              },
              { code: 'gas_supply', name: 'Газ', kind: 'boolean', options: [] },
            ]
          : { items: [], total: 0, cursor: null, facets: {} },
    })),
  );
  const definition: SearchDefinition = {
    category: 'house',
    dealType: 'sale',
    attributes: {
      country_house_material: 'frame',
      country_heating_type: 'electric',
      country_bedroom_count: { min: 2, max: 4 },
      gas_supply: false,
    },
  };
  const view = render(<SearchProduct initialDefinition={definition} />);
  const materials = within(
    await screen.findByRole('group', { name: 'Материал дома' }),
  );
  const heating = within(screen.getByRole('group', { name: 'Тип отопления' }));
  expect(materials.getByRole('checkbox', { name: 'Каркасный' })).toHaveProperty(
    'checked',
    true,
  );
  expect(
    heating.getByRole('checkbox', { name: 'Электрическое' }),
  ).toHaveProperty('checked', true);
  const bedrooms = within(
    screen.getByRole('group', { name: 'Количество спален' }),
  );
  expect(bedrooms.getByLabelText('От')).toHaveProperty('value', '2');
  expect(bedrooms.getByLabelText('От')).toHaveProperty('step', '1');
  expect(screen.queryByLabelText('Газ', { exact: true })).toBeNull();
  expect(
    screen.getByRole('button', { name: 'Снять фильтр «Газ: Нет»' }),
  ).toBeTruthy();
  fireEvent.click(materials.getByRole('checkbox', { name: 'Кирпичный' }));
  fireEvent.click(heating.getByRole('checkbox', { name: 'Печное' }));
  fireEvent.change(bedrooms.getByLabelText('От'), { target: { value: '3' } });
  fireEvent.change(screen.getByLabelText('Газоснабжение'), {
    target: { value: 'gasholder' },
  });
  fireEvent.click(screen.getByLabelText('Газ или подключение'));
  await submitReadySearch();
  const applied = routedDefinition().definition;
  expect(applied).toMatchObject({
    countryGasAvailable: true,
    attributes: {
      country_house_material: { in: ['brick', 'frame'] },
      country_heating_type: { in: ['stove', 'electric'] },
      country_bedroom_count: { min: 3, max: 4 },
      country_gas_source: 'gasholder',
      gas_supply: false,
    },
  });
  view.rerender(<SearchProduct initialDefinition={applied} />);
  expect(
    screen.getByRole('button', {
      name: 'Снять фильтр «Газоснабжение: Газгольдер»',
    }),
  ).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Карта' }));
  expect(routedDefinition().url.searchParams.get('mode')).toBe('map');
  expect(routedDefinition().definition).toEqual(applied);
  fireEvent.click(
    screen.getByRole('button', {
      name: 'Снять фильтр «Материал дома: Каркасный»',
    }),
  );
  expect(routedDefinition().definition.attributes).toMatchObject({
    country_house_material: 'brick',
    country_heating_type: { in: ['stove', 'electric'] },
  });

  fireEvent.change(screen.getByLabelText('Объект'), {
    target: { value: 'land' },
  });
  expect(screen.queryByRole('group', { name: 'Материал дома' })).toBeNull();
  expect(screen.queryByRole('group', { name: 'Тип отопления' })).toBeNull();
  expect(screen.queryByRole('group', { name: 'Количество спален' })).toBeNull();
  const gas = await screen.findByLabelText('Газоснабжение');
  fireEvent.change(gas, { target: { value: 'connection_possible' } });
  await submitReadySearch();
  expect(routedDefinition().definition).toMatchObject({
    category: 'land',
    countryGasAvailable: true,
    attributes: { country_gas_source: 'connection_possible' },
  });
  expect(routedDefinition().definition.attributes).not.toHaveProperty(
    'country_house_material',
  );
  expect(routedDefinition().definition.attributes).not.toHaveProperty(
    'country_bedroom_count',
  );

  fireEvent.change(screen.getByLabelText('Объект'), {
    target: { value: 'apartment' },
  });
  expect(screen.queryByLabelText('Газ или подключение')).toBeNull();
  expect(screen.queryByLabelText('Газоснабжение')).toBeNull();
  await submitReadySearch();
  expect(routedDefinition().definition).not.toHaveProperty(
    'countryGasAvailable',
  );
  expect(routedDefinition().definition.attributes).not.toHaveProperty(
    'country_gas_source',
  );
});

test('country house search restores and submits boolean amenities and the distinct house use', async () => {
  stubFetch(
    'fetch',
    vi.fn(async (url: string) => ({
      ok: true,
      json: async () =>
        url.includes('/categories/')
          ? [
              { code: 'bathhouse', name: 'Баня', kind: 'boolean', options: [] },
              {
                code: 'swimming_pool',
                name: 'Бассейн',
                kind: 'boolean',
                options: [],
              },
              {
                code: 'terrace',
                name: 'Терраса',
                kind: 'boolean',
                options: [],
              },
              {
                code: 'country_house_use',
                name: 'Назначение дома',
                kind: 'enum',
                options: ['seasonal', 'permanent'],
              },
            ]
          : { items: [], total: 0, cursor: null, facets: {} },
    })),
  );
  render(
    <SearchProduct
      initialDefinition={{
        category: 'townhouse',
        dealType: 'sale',
        attributes: {
          bathhouse: true,
          swimming_pool: false,
          terrace: true,
          country_house_use: 'permanent',
        },
      }}
    />,
  );
  const use = await screen.findByLabelText('Назначение дома');
  expect(use).toHaveProperty('value', 'permanent');
  expect(
    screen.getByRole('option', { name: 'Сезонное проживание' }),
  ).toBeTruthy();
  fireEvent.change(use, { target: { value: 'seasonal' } });
  await submitReadySearch();
  expect(routedDefinition().definition.attributes).toEqual({
    bathhouse: true,
    swimming_pool: false,
    terrace: true,
    country_house_use: 'seasonal',
  });
  fireEvent.change(screen.getByLabelText('Объект'), {
    target: { value: 'land' },
  });
  await submitReadySearch();
  expect(routedDefinition().definition.attributes).toEqual({});
});
test('a saved enum value omitted by the lookup remains visible and survives until deliberately cleared', async () => {
  stubFetch(
    'fetch',
    vi.fn(async (url: string) => ({
      ok: true,
      json: async () =>
        url.includes('/categories/')
          ? [
              {
                code: 'commercial_finish',
                name: 'Отделка',
                kind: 'enum',
                options: ['modern'],
              },
            ]
          : {
              items: [],
              total: 0,
              totalIsEstimate: false,
              cursor: null,
              facets: {},
            },
    })),
  );
  const view = render(
    <SearchProduct
      initialDefinition={{
        category: 'commercial',
        attributes: { commercial_finish: 'legacy' },
      }}
    />,
  );
  await screen.findByLabelText('Отделка');
  expect(screen.getByLabelText('Отделка')).toHaveProperty('value', 'legacy');
  expect(screen.getByText(/legacy.*сохранённое значение/)).toBeTruthy();
  fireEvent.submit(view.container.querySelector('form')!);
  expect(routedDefinition().definition.attributes).toEqual({
    commercial_finish: 'legacy',
  });
  fireEvent.change(screen.getByLabelText('Отделка'), { target: { value: '' } });
  fireEvent.submit(view.container.querySelector('form')!);
  expect(routedDefinition().definition.attributes).toEqual({});
});
test('same-route navigation restores the executed definition, visible fields and mode', async () => {
  const fetch = captureSearch();
  const view = render(
    <SearchProduct initialDefinition={{ q: 'first', category: 'apartment' }} />,
  );
  await screen.findByText(/Объявления не найдены/);
  fireEvent.change(screen.getByLabelText('Поиск'), {
    target: { value: 'unsaved draft' },
  });
  const saved: SearchDefinition = {
    q: 'saved',
    category: 'house',
    dealType: 'long_rent',
    locality: 'Москва',
    price: { min: 0, max: 100000 },
    sort: 'price_desc',
    attributes: { rooms: { min: 2, max: 4 }, area: { max: 90 } },
  };
  // Keep the same rendered SearchProduct instance, as Next same-route navigation does.
  view.rerender(<SearchProduct initialDefinition={saved} initialMode="map" />);
  await vi.waitFor(() =>
    expect(
      fetch.mock.calls.filter(([url]) => url === '/api/v1/search').at(-1)?.[1],
    ).toMatchObject({ body: JSON.stringify(saved) }),
  );
  expect(screen.getByLabelText('Поиск')).toHaveProperty('value', 'saved');
  expect(screen.getByLabelText('Объект')).toHaveProperty('value', 'house');
  expect(screen.getByRole('radio', { name: 'Снять надолго' })).toHaveProperty(
    'checked',
    true,
  );
  expect(screen.getByLabelText('Город')).toHaveProperty('value', 'Москва');
  expect(screen.getByLabelText('Цена от')).toHaveProperty('value', '0');
  expect(screen.getByLabelText('Цена до')).toHaveProperty('value', '100000');
  expect(screen.getByLabelText('Сортировка')).toHaveProperty(
    'value',
    'price_desc',
  );
  expect(screen.getByLabelText('Комнат от')).toHaveProperty('value', '2');
  expect(screen.getByLabelText('Комнат до')).toHaveProperty('value', '4');
  expect(screen.getByLabelText('Площадь дома от, м²')).toHaveProperty(
    'value',
    '',
  );
  expect(screen.getByLabelText('Площадь дома до, м²')).toHaveProperty(
    'value',
    '90',
  );
  expect(
    screen
      .getByRole('button', { name: 'Скрыть панель' })
      .getAttribute('aria-expanded'),
  ).toBe('true');
});
for (const attributes of [
  { rooms: { min: 2, max: 4 }, area: { min: 40.5, max: 90.5 } },
  { rooms: { max: 3 }, area: { max: 70 } },
]) {
  test(`unchanged submit preserves room/area ranges ${JSON.stringify(attributes)} in URL and executed definition`, async () => {
    const fetch = captureSearch();
    const view = render(<SearchProduct initialDefinition={{ attributes }} />);
    await screen.findByText(/Объявления не найдены/);
    expect(
      (
        screen.getByLabelText('Площадь от, м²') as HTMLInputElement
      ).checkValidity(),
    ).toBe(true);
    expect(
      (
        screen.getByLabelText('Площадь до, м²') as HTMLInputElement
      ).checkValidity(),
    ).toBe(true);
    await submitReadySearch();
    await vi.waitFor(() => expect(replace).toHaveBeenCalled());
    const { url, definition } = routedDefinition();
    expect(definition.attributes).toEqual(attributes);
    // Execute the new definition only after navigation supplies the URL state.
    expect(
      fetch.mock.calls.filter(([path]) => path === '/api/v1/search'),
    ).toHaveLength(1);
    window.history.replaceState({}, '', url);
    view.rerender(<SearchProduct initialDefinition={definition} />);
    await vi.waitFor(() =>
      expect(
        fetch.mock.calls
          .filter(([path]) => path === '/api/v1/search')
          .at(-1)?.[1],
      ).toMatchObject({ body: JSON.stringify(definition) }),
    );
    expect(screen.getByLabelText('Комнат до')).toHaveProperty(
      'value',
      String(attributes.rooms.max),
    );
    expect(screen.getByLabelText('Площадь до, м²')).toHaveProperty(
      'value',
      String(attributes.area.max),
    );
  });
}
test('range edits preserve the other endpoint, accept zero and clear only the intended bounds', async () => {
  captureSearch();
  const view = render(
    <SearchProduct
      initialDefinition={{
        attributes: { rooms: { min: 2, max: 4 }, area: { min: 40, max: 90 } },
      }}
    />,
  );
  await screen.findByText(/Объявления не найдены/);
  fireEvent.change(screen.getByLabelText('Комнат от'), {
    target: { value: '0' },
  });
  fireEvent.change(screen.getByLabelText('Площадь от, м²'), {
    target: { value: '' },
  });
  await submitReadySearch();
  let current = routedDefinition();
  expect(current.definition.attributes).toEqual({
    rooms: { min: 0, max: 4 },
    area: { max: 90 },
  });
  window.history.replaceState({}, '', current.url);
  view.rerender(<SearchProduct initialDefinition={current.definition} />);
  await screen.findByText(/Объявления не найдены/);
  for (const label of ['Комнат от', 'Комнат до', 'Площадь до, м²'])
    fireEvent.change(screen.getByLabelText(label), { target: { value: '' } });
  await submitReadySearch();
  current = routedDefinition();
  expect(current.definition.attributes).toEqual({});
});
test('a late previous-search response cannot replace the new route or finish its loading', async () => {
  const replies: ((value: unknown) => void)[] = [];
  stubFetch(
    'fetch',
    vi.fn(async (url: string) => ({
      ok: true,
      json: () =>
        url === '/api/v1/regions' || url === '/api/v1/search/region-counts'
          ? Promise.resolve({ items: [] })
          : url.includes('/categories/')
            ? Promise.resolve([])
            : new Promise((resolve) => replies.push(resolve)),
    })),
  );
  const view = render(<SearchProduct initialDefinition={{ q: 'old' }} />);
  await vi.waitFor(() => expect(replies).toHaveLength(1));
  view.rerender(<SearchProduct initialDefinition={{ q: 'new' }} />);
  await vi.waitFor(() => expect(replies).toHaveLength(2));
  replies[0]!({ items: [], total: 999, facets: {} });
  await vi.waitFor(() =>
    expect(
      screen
        .getAllByRole('status')
        .some((status) => status.textContent?.includes('Загрузка')),
    ).toBe(true),
  );
  expect(screen.queryByText(/999/)).toBeNull();
  replies[1]!({ items: [], total: 7, facets: {} });
  expect(await screen.findByText('Примерно 7 объявлений')).toBeTruthy();
});

test('removes one applied filter while keeping the map, zero price and other attributes', async () => {
  captureSearch();
  render(
    <SearchProduct
      initialMode="map"
      initialDefinition={{
        regionCode: 'moscow',
        price: { min: 0, max: 4000000 },
        attributes: { rooms: { min: 2 }, utilities_included: false },
        cursor: 'previous',
      }}
    />,
  );
  const remove = screen.getByRole('button', {
    name: /Снять фильтр.*Комнаты.*от 2/,
  });
  expect(remove.closest('details')).toBeNull();
  expect(
    screen.getByRole('button', {
      name: /Снять фильтр.*Коммунальные платежи включены.*Нет/,
    }),
  ).toBeTruthy();
  fireEvent.click(remove);
  const { url, definition } = routedDefinition();
  expect(url.searchParams.get('mode')).toBe('map');
  expect(definition).toEqual({
    regionCode: 'moscow',
    price: { min: 0, max: 4000000 },
    attributes: { utilities_included: false },
  });
});

test.each([3, 1])(
  'clears the requested stay as one filter and preserves independent night limits (%i)',
  async (nights) => {
    captureSearch();
    render(
      <SearchProduct
        initialDefinition={{
          dealType: 'short_rent',
          attributes: {
            rental_available_from: { max: 20270102 },
            rental_available_until: { min: 20270105 },
            rental_minimum_nights: { max: nights },
            guest_capacity: { min: 2 },
          },
        }}
      />,
    );
    fireEvent.click(
      screen.getByRole('button', {
        name: /Снять фильтр.*Даты поездки.*02.01.2027.*05.01.2027/,
      }),
    );
    expect(routedDefinition().definition.attributes).toEqual({
      guest_capacity: { min: 2 },
      ...(nights === 1 && { rental_minimum_nights: { max: 1 } }),
    });
  },
);

test('a list opened from a previous polygon link requests and saves the entire ring', async () => {
  const fetch = captureSearch();
  const polygon: [number, number][] = [
    [36, 54],
    [38, 54],
    [38, 56],
    [36, 54],
  ];
  render(
    <SearchProduct
      initialDefinition={{
        locality: 'Москва',
        polygon,
        bounds: [37, 55, 37.1, 55.1],
      }}
    />,
  );
  await vi.waitFor(() => {
    const search = fetch.mock.calls.find(([url]) => url === '/api/v1/search');
    expect(search).toBeTruthy();
    expect(JSON.parse(String(search?.[1]?.body))).toEqual({
      locality: 'Москва',
      polygon,
    });
  });
  const save = screen.getByRole('button', { name: 'Сохранить поиск' });
  await vi.waitFor(() => expect(save).toHaveProperty('disabled', false));
  fireEvent.click(save);
  await vi.waitFor(() => {
    const saved = fetch.mock.calls.find(
      ([url]) => url === '/api/v1/account/saved-searches',
    );
    expect(saved).toBeTruthy();
    expect(JSON.parse(String(saved?.[1]?.body)).definition).toEqual({
      locality: 'Москва',
      polygon,
    });
  });
});

test('clears the drawn area and its enclosing bounds together without removing the city', () => {
  captureSearch();
  render(
    <SearchProduct
      initialMode="map"
      initialDefinition={{
        locality: 'Москва',
        bounds: [36, 54, 38, 57],
        polygon: [
          [36, 54],
          [37, 54],
          [37, 55],
          [36, 54],
        ],
      }}
    />,
  );
  fireEvent.click(
    screen.getByRole('button', { name: /Снять фильтр.*Нарисованный контур/ }),
  );
  expect(routedDefinition().definition).toEqual({ locality: 'Москва' });
});

test('catalogue constraints stay fixed while the visitor can remove the applied price', () => {
  captureSearch();
  render(
    <SearchProduct
      rural={{ category: 'house', cityName: 'Истра', areaName: 'Истринский' }}
      initialDefinition={{
        ruralPath: '/moskva/istra',
        regionCode: 'moscow',
        dealType: 'sale',
        category: 'house',
        price: { max: 5000000 },
      }}
    />,
  );
  expect(
    screen.queryByRole('button', {
      name: /Снять фильтр.*(?:Сделка|Объект|Регион)/,
    }),
  ).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: /Снять фильтр.*Цена/ }));
  expect(routedDefinition().definition).toEqual({
    ruralPath: '/moskva/istra',
    regionCode: 'moscow',
    dealType: 'sale',
    category: 'house',
  });
});

test.each([
  [0, false, '0 объявлений'],
  [0, true, '0 объявлений'],
  [1, false, '1 объявление'],
  [2, false, '2 объявления'],
  [11, false, '11 объявлений'],
  [21, true, 'Примерно 21 объявление'],
  [112, true, 'Примерно 112 объявлений'],
] as const)(
  'labels %i results (estimate %s) with the correct Russian form',
  (total, totalIsEstimate, label) => {
    captureSearch();
    render(
      <SearchProduct
        initialPage={{
          items: [],
          cursor: null,
          facets: {},
          total,
          totalIsEstimate,
        }}
      />,
    );
    expect(
      screen.getByRole('status', { name: 'Количество объявлений' }).textContent,
    ).toBe(label);
  },
);

test('loading → empty results and accessible filters', async () => {
  stubFetch(
    'fetch',
    vi.fn(async (url: string) => ({
      ok: true,
      json: async () =>
        url.includes('/categories/')
          ? []
          : { items: [], total: 0, cursor: null, facets: {} },
    })),
  );
  render(<SearchProduct />);
  expect(
    screen
      .getAllByRole('status')
      .some((status) => status.textContent?.includes('Загрузка')),
  ).toBe(true);
  expect(
    screen
      .getByRole('button', { name: 'Сохранить поиск' })
      .hasAttribute('disabled'),
  ).toBe(true);
  expect(await screen.findByText(/Объявления не найдены/)).toBeTruthy();
  expect(
    screen.queryByRole('button', { name: 'Убрать уточняющие фильтры' }),
  ).toBeNull();
  expect(screen.getByLabelText('Цена до')).toBeTruthy();
  expect(
    screen
      .getByRole('button', { name: 'Сохранить поиск' })
      .hasAttribute('disabled'),
  ).toBe(false);
});
test.each(['list', 'map'] as const)(
  'empty %s results clear refinements and keep the search context',
  async (initialMode) => {
    captureSearch();
    const base = {
      regionCode: '77',
      locality: 'Москва',
      category: 'apartment',
      dealType: 'long_rent',
      sort: 'newest',
    } as const;
    const bounds: SearchDefinition['bounds'] =
      initialMode === 'map' ? [37.58, 55.74, 37.63, 55.77] : undefined;
    render(
      <SearchProduct
        initialMode={initialMode}
        initialDefinition={{
          ...base,
          ...(bounds && { bounds }),
          q: 'тихий двор',
          district: 'Арбат',
          price: { max: 65000 },
          attributes: { rooms: { min: 2 } },
        }}
      />,
    );
    fireEvent.click(
      await screen.findByRole('button', { name: 'Убрать уточняющие фильтры' }),
    );
    const { url, definition } = routedDefinition();
    expect(url.searchParams.get('mode')).toBe(initialMode);
    expect(url.searchParams.has('filters')).toBe(false);
    expect(definition).toEqual({
      ...base,
      ...(bounds && { bounds }),
      q: 'тихий двор',
      attributes: { rooms: { min: 2 } },
    });
  },
);
test('Mytyshchi can drop just the area and undo a full refinement reset', async () => {
  captureSearch();
  const rooms = { min: 2, max: 2 };
  const base = { q: 'Мытищи', category: 'apartment' };
  const original = {
    ...base,
    price: { min: 5000000 },
    attributes: { rooms, area: { min: 1000 } },
  };
  const view = render(<SearchProduct initialDefinition={original} />);
  const single = await screen.findByRole('button', {
    name: /Снять только «Площадь/,
  });
  const reset = screen.getByRole('button', {
    name: 'Убрать уточняющие фильтры',
  });
  const description = document.getElementById(
    reset.getAttribute('aria-describedby')!,
  )!.textContent;
  expect(description).toContain('Площадь');
  expect(description).toContain('Цена');
  expect(description).not.toMatch(/Комнат|Мытищи/);
  fireEvent.click(single);
  expect(routedDefinition().definition).toEqual({
    ...base,
    price: original.price,
    attributes: { rooms },
  });
  view.rerender(
    <SearchProduct initialDefinition={routedDefinition().definition} />,
  );
  fireEvent.click(screen.getByRole('button', { name: 'Отменить сброс' }));
  expect(routedDefinition().definition).toEqual(original);
  view.rerender(<SearchProduct initialDefinition={original} />);
  fireEvent.click(
    await screen.findByRole('button', {
      name: 'Убрать уточняющие фильтры',
    }),
  );
  const reduced = routedDefinition().definition;
  expect(reduced).toEqual({ ...base, attributes: { rooms } });
  view.rerender(<SearchProduct initialDefinition={reduced} />);
  fireEvent.click(screen.getByRole('button', { name: 'Отменить сброс' }));
  expect(routedDefinition().definition).toEqual(original);
  view.rerender(<SearchProduct initialDefinition={original} />);
  expect(screen.queryByRole('button', { name: 'Отменить сброс' })).toBeNull();
});

test.each([1, 2, 3, 4])(
  'a room shortcut for %i keeps the location',
  async (roomCount) => {
    captureSearch();
    render(
      <SearchProduct
        initialDefinition={{
          regionCode: 'moscow_oblast',
          locality: 'Мытищи',
          category: 'apartment',
          attributes: { rooms: { max: 1 } },
        }}
      />,
    );
    fireEvent.click(screen.getByText('Комнаты', { selector: 'summary' }));
    const choices = within(
      screen.getByRole('group', { name: 'Быстрый выбор комнат' }),
    );
    const button = choices.getByRole('button', {
      name: roomCount === 4 ? '4+' : String(roomCount),
    });
    await vi.waitFor(() =>
      expect(
        screen.getByRole('button', { name: 'Найти' }).hasAttribute('disabled'),
      ).toBe(false),
    );
    fireEvent.click(button);
    expect(routedDefinition().definition).toMatchObject({
      regionCode: 'moscow_oblast',
      locality: 'Мытищи',
    });
    expect(routedDefinition().definition.attributes?.rooms).toEqual(
      roomCount === 4 ? { min: 4 } : { min: roomCount, max: roomCount },
    );
  },
);

test('a network failure explains how to retry without losing the search filters', async () => {
  const attempts: unknown[] = [];
  const definition = { dealType: 'sale', price: { max: 4000000 } } as const;
  stubFetch('fetch', async (url, init) => {
    if (url.includes('/categories/')) return { ok: true, json: async () => [] };
    if (url === '/api/v1/search') {
      attempts.push(JSON.parse(String(init?.body)));
      if (attempts.length === 1) throw new TypeError('Failed to fetch');
    }
    return {
      ok: true,
      json: async () => ({ items: [], total: 0, facets: {}, cursor: null }),
    };
  });
  render(<SearchProduct initialDefinition={definition} />);
  expect((await screen.findByRole('alert')).textContent).toContain(
    'Проверьте подключение к интернету',
  );
  fireEvent.click(screen.getByRole('button', { name: 'Повторить' }));
  await screen.findByText(/Объявления не найдены/);
  expect(attempts).toEqual([definition, definition]);
});
test.each(['<html>Gateway error</html>', '{"error":"Gateway error"}'])(
  'an invalid search response produces a readable error and can be retried (%s)',
  async (body) => {
    const attempts: unknown[] = [];
    const definition = { dealType: 'sale', price: { max: 4000000 } } as const;
    stubFetch('fetch', async (url, init) => {
      if (url.includes('/categories/'))
        return { ok: true, json: async () => [] };
      if (url === '/api/v1/search') {
        attempts.push(JSON.parse(String(init?.body)));
        if (attempts.length === 1) return new Response(body, { status: 200 });
      }
      return {
        ok: true,
        json: async () => ({ items: [], total: 0, facets: {}, cursor: null }),
      };
    });
    render(<SearchProduct initialDefinition={definition} />);
    expect((await screen.findByRole('alert')).textContent).toContain(
      'Не удалось загрузить объявления. Попробуйте ещё раз.',
    );
    fireEvent.click(screen.getByRole('button', { name: 'Повторить' }));
    await screen.findByText(/Объявления не найдены/);
    expect(attempts).toEqual([definition, definition]);
  },
);

test('retrying the next page on the map keeps visible offers and uses the same cursor', async () => {
  const requests: (string | null)[] = [];
  stubFetch('fetch', async (url, init) => {
    if (url.includes('/categories/')) return { ok: true, json: async () => [] };
    if (url !== '/api/v1/search')
      return { ok: true, json: async () => ({ items: [] }) };
    const { cursor } = JSON.parse(String(init?.body));
    requests.push(cursor ?? null);
    if (requests.length === 2) throw new TypeError('Failed to fetch');
    const title = cursor ? 'Квартира у парка' : 'Квартира у метро';
    return {
      ok: true,
      json: async () => ({
        items: [
          {
            id: cursor ? 'second' : 'first',
            title,
            media: [],
            attributes: {},
            price: 1000000,
            deal_type: 'sale',
          },
        ],
        total: 2,
        facets: {},
        cursor: cursor ? null : 'next-page',
      }),
    };
  });
  render(<SearchProduct initialMode="map" />);
  await screen.findByRole('heading', { name: 'Квартира у метро' });
  fireEvent.click(screen.getByRole('button', { name: 'Показать ещё' }));
  await screen.findByRole('alert');
  expect(
    screen.getByRole('heading', { name: 'Квартира у метро' }),
  ).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Показать ещё' }));
  await screen.findByRole('heading', { name: 'Квартира у парка' });
  expect(
    screen.getAllByRole('heading', { name: 'Квартира у метро' }),
  ).toHaveLength(1);
  expect(screen.queryByRole('alert')).toBeNull();
  expect(requests).toEqual([null, 'next-page', 'next-page']);
});

test('a malformed initial response falls back to loading search results', async () => {
  const fetch = captureSearch();
  render(
    <SearchProduct initialPage={JSON.parse('{"error":"Gateway error"}')} />,
  );
  await screen.findByText(/Объявления не найдены/);
  expect(
    fetch.mock.calls.filter(([url]) => url === '/api/v1/search'),
  ).toHaveLength(1);
});
test('API error is actionable and retry reissues the request', async () => {
  const fetch = vi.fn(async (url: string) =>
    url === '/api/v1/regions'
      ? { ok: true, json: async () => ({ items: [] }) }
      : url.includes('/categories/')
        ? { ok: true, json: async () => [] }
        : { ok: false, status: 503 },
  );
  stubFetch('fetch', fetch);
  render(<SearchProduct />);
  expect(await screen.findByRole('alert')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Повторить' }));
  await vi.waitFor(() =>
    expect(
      fetch.mock.calls.filter((call) => call[0] === '/api/v1/search'),
    ).toHaveLength(2),
  );
});

test('regional options hide confirmed zeroes except the selected region, keeping unknown counts', async () => {
  stubFetch('fetch', async (url) => ({
    ok: true,
    json: async () =>
      url === '/api/v1/regions'
        ? {
            items: [
              { code: 'moscow', name: 'Москва' },
              { code: 'omsk', name: 'Омская область' },
              { code: 'tomsk', name: 'Томская область' },
            ],
          }
        : url === '/api/v1/search/region-counts'
          ? {
              items: [
                { code: 'moscow', count: 19 },
                { code: 'omsk', count: 0 },
              ],
            }
          : { items: [], total: 0, cursor: null, facets: {} },
  }));
  const view = render(<SearchProduct />);
  expect(
    await screen.findByRole('option', { name: 'Москва (19)' }),
  ).toBeTruthy();
  expect(
    screen.queryByRole('option', { name: 'Омская область (0)' }),
  ).toBeNull();
  expect(screen.getByRole('option', { name: 'Томская область' })).toBeTruthy();
  view.rerender(<SearchProduct initialDefinition={{ regionCode: 'omsk' }} />);
  expect(
    await screen.findByRole('option', { name: 'Омская область (0)' }),
  ).toBeTruthy();
});

test('catalogue region change clears geographic criteria and survives submit and save', async () => {
  const fetch = vi.fn().mockImplementation(async (url: string) => ({
    ok: true,
    json: async () =>
      url === '/api/v1/regions'
        ? {
            items: [
              { code: 'moscow', name: 'Москва' },
              { code: 'moscow_oblast', name: 'Московская область' },
            ],
          }
        : url.includes('/attributes')
          ? []
          : { items: [], total: 0, cursor: null, facets: {} },
  }));
  stubFetch('fetch', fetch);
  const view = render(
    <SearchProduct
      initialDefinition={{
        locality: 'Москва',
        district: 'ЦАО',
        cursor: 'old',
        bounds: [37, 55, 38, 56],
        polygon: [
          [37, 55],
          [38, 55],
          [38, 56],
          [37, 55],
        ],
        attributes: {
          metro: 'Арбатская',
          metro_walk_minutes: { max: 10 },
          metro_transit_minutes: { max: 15 },
          okrug: 'ЦАО',
          highway: 'М4',
          highway_distance: { max: 10 },
          rooms: { min: 2 },
        },
        q: 'дом',
        price: { max: 5000000 },
      }}
    />,
  );
  const select = await screen.findByLabelText('Регион');
  await screen.findByRole('option', { name: 'Московская область' });
  fireEvent.change(select, { target: { value: 'moscow_oblast' } });
  await vi.waitFor(() => expect(replace).toHaveBeenCalled());
  let routed = routedDefinition();
  window.history.replaceState({}, '', routed.url);
  view.rerender(<SearchProduct initialDefinition={routed.definition} />);
  await vi.waitFor(() =>
    expect((screen.getByLabelText('Город') as HTMLInputElement).value).toBe(''),
  );
  const navigations = replace.mock.calls.length;
  await submitReadySearch();
  await vi.waitFor(() =>
    expect(replace.mock.calls.length).toBeGreaterThan(navigations),
  );
  routed = routedDefinition();
  window.history.replaceState({}, '', routed.url);
  view.rerender(<SearchProduct initialDefinition={routed.definition} />);
  await vi.waitFor(() =>
    expect(
      screen
        .getByRole('button', { name: 'Сохранить поиск' })
        .hasAttribute('disabled'),
    ).toBe(false),
  );
  fireEvent.click(screen.getByRole('button', { name: 'Сохранить поиск' }));
  await vi.waitFor(() =>
    expect(
      fetch.mock.calls.some(
        ([url]) => url === '/api/v1/account/saved-searches',
      ),
    ).toBe(true),
  );
  const [, request] = fetch.mock.calls.find(
    ([url]) => url === '/api/v1/account/saved-searches',
  )!;
  const saved = JSON.parse(request.body).definition;
  expect(saved.regionCode).toBe('moscow_oblast');
  const target = navigation.replace.mock.calls.at(-1)![0] as string;
  const restored = JSON.parse(
    new URL(target, 'https://raui.test').searchParams.get('definition')!,
  );
  expect(restored).toEqual(saved);
  for (const key of ['locality', 'district', 'cursor', 'bounds', 'polygon'])
    expect(saved[key]).toBeUndefined();
  for (const key of [
    'metro',
    'metro_walk_minutes',
    'metro_transit_minutes',
    'okrug',
    'highway',
    'highway_distance',
  ])
    expect(saved.attributes[key]).toBeUndefined();
  expect(saved.q).toBe('дом');
  expect(saved.price.max).toBe(5000000);
  expect(saved.attributes.rooms.min).toBe(2);
});

test('a region missing from both directories does not expose a technical code', async () => {
  captureSearch();
  render(<SearchProduct initialDefinition={{ regionCode: 'test_region' }} />);
  expect(await screen.findByText('Регион: название недоступно')).toBeDefined();
  expect(document.body.textContent).not.toContain('test_region');
  fireEvent.click(screen.getByRole('button', { name: /Снять фильтр «Регион/ }));
  expect(routedDefinition().definition.regionCode).toBeUndefined();
});

test('retries the region directory in place and keeps the chosen region and unsubmitted price', async () => {
  let regionRequests = 0;
  const calls: string[] = [];
  stubFetch('fetch', async (url) => {
    calls.push(url);
    if (url === '/api/v1/regions') {
      const ok = ++regionRequests !== 1;
      return {
        ok,
        status: ok ? 200 : 503,
        json: async () => ({
          items: ok ? [{ code: 'moscow', name: 'Москва' }] : [],
        }),
      };
    }
    return {
      ok: true,
      json: async () =>
        url.includes('/attributes')
          ? []
          : { items: [], total: 0, cursor: null, facets: {} },
    };
  });
  render(
    <SearchProduct
      initialDefinition={{ regionCode: 'moscow' }}
      selectedRegions={[{ code: 'moscow', name: 'Москва' }]}
    />,
  );
  const region = screen.getByRole('combobox', { name: 'Регион' });
  const price = screen.getByLabelText('Цена до');
  expect(screen.getByText('Регион: Москва')).toBeDefined();
  fireEvent.change(price, { target: { value: '5400000' } });
  const retry = await screen.findByRole('button', {
    name: 'Повторить загрузку регионов',
  });
  expect(region).toHaveProperty('disabled', true);
  expect(region).toHaveProperty('value', 'moscow');
  expect(region.textContent).toContain('Москва');
  expect(document.body.textContent).not.toContain('moscow');
  fireEvent.click(retry);
  await vi.waitFor(() => expect(region).toHaveProperty('disabled', false));
  expect(region).toHaveProperty('value', 'moscow');
  expect(screen.getByRole('option', { name: 'Москва' })).toBeTruthy();
  expect(price).toHaveProperty('value', '5400000');
  expect(calls.filter((url) => url === '/api/v1/search')).toHaveLength(1);
  expect(replace).not.toHaveBeenCalled();
});

test('an empty region directory after retry finishes loading', async () => {
  let reads = 0;
  stubFetch('fetch', async (url) => ({
    ok: url !== '/api/v1/regions' || ++reads > 1,
    status: 503,
    json: async () =>
      url.includes('/attributes')
        ? []
        : { items: [], total: 0, cursor: null, facets: {} },
  }));
  render(<SearchProduct />);
  fireEvent.click(
    await screen.findByRole('button', { name: 'Повторить загрузку регионов' }),
  );
  expect(
    await screen.findByText('В справочнике пока нет регионов.'),
  ).toBeTruthy();
  expect(screen.queryByText('Загрузка регионов…')).toBeNull();
  fireEvent.click(
    screen.getByRole('button', { name: 'Повторить загрузку регионов' }),
  );
  await vi.waitFor(() => expect(reads).toBe(3));
  expect(
    await screen.findByText('В справочнике пока нет регионов.'),
  ).toBeTruthy();
});

test('catalogue failure is explicit and offers no invented regions', async () => {
  stubFetch(
    'fetch',
    vi.fn().mockImplementation(async (url: string) => ({
      ok: url !== '/api/v1/regions',
      status: 503,
      json: async () =>
        url.includes('/attributes')
          ? []
          : { items: [], total: 0, cursor: null, facets: {} },
    })),
  );
  render(<SearchProduct />);
  expect(await screen.findByText('Не удалось загрузить регионы.')).toBeTruthy();
  expect(screen.queryByRole('option', { name: 'Москва' })).toBeNull();
});

test('empty short rental results clear only the stay dates', async () => {
  captureSearch();
  render(
    <SearchProduct
      initialDefinition={{
        dealType: 'short_rent',
        district: 'Арбат',
        attributes: {
          guest_capacity: { min: 3 },
          rental_available_from: { max: 20261230 },
          rental_available_until: { min: 20270102 },
          rental_minimum_nights: { max: 3 },
        },
      }}
      initialMode="map"
    />,
  );
  fireEvent.click(
    await screen.findByRole('button', { name: 'Искать без дат' }),
  );
  const { url, definition } = routedDefinition();
  expect(url.searchParams.get('mode')).toBe('map');
  expect(definition).toMatchObject({
    dealType: 'short_rent',
    district: 'Арбат',
  });
  expect(definition.attributes).toEqual({ guest_capacity: { min: 3 } });
});

test('opens login for a guest saving the applied definition and keeps the current price draft on cancel', async () => {
  const submitted: unknown[] = [];
  stubFetch('fetch', async (url, init) => {
    if (url === '/api/v1/account/saved-searches') {
      submitted.push(JSON.parse(String(init?.body)));
      return { ok: false, status: 401, json: async () => ({}) };
    }
    return {
      ok: true,
      json: async () =>
        url.includes('/attributes') ? [] : { items: [], total: 0 },
    };
  });
  const definition = { dealType: 'sale', price: { max: 4000000 } } as const;
  render(<SearchProduct initialDefinition={definition} />);
  const trigger = screen.getByRole('button', { name: 'Сохранить поиск' });
  await vi.waitFor(() => expect(trigger).toHaveProperty('disabled', false));
  const price = screen.getByLabelText<HTMLInputElement>('Цена до', {
    exact: true,
  });
  fireEvent.change(price, { target: { value: '5700000' } });
  fireEvent.click(trigger);
  await screen.findByRole('dialog', { name: 'Войдите, чтобы сохранить поиск' });
  expect(submitted).toEqual([{ name: 'Мой поиск', definition }]);
  fireEvent.click(screen.getByRole('button', { name: 'Закрыть' }));
  await vi.waitFor(() =>
    expect(history.state?.rauiAccountAction).toBeUndefined(),
  );
  expect(price.value).toBe('5700000');
  expect(document.activeElement).toBe(trigger);
});

test.each([true, false])(
  'a late guest 401 cannot take over the cabinet dialog or invalidate a fresh save (finishes while open: %s)',
  async (finishesWhileOpen) => {
    const responses: (() => void)[] = [];
    stubFetch('fetch', async (url) => {
      if (url === '/api/v1/account/saved-searches') {
        return new Promise((resolve) => {
          responses.push(() =>
            resolve({ ok: false, status: 401, json: async () => ({}) }),
          );
        });
      }
      return {
        ok: true,
        json: async () =>
          url.includes('/attributes') ? [] : { items: [], total: 0 },
      };
    });
    render(
      <>
        <AccountEntryLink href="/account">Войти в кабинет</AccountEntryLink>
        <SearchProduct />
      </>,
    );
    const trigger = screen.getByRole('button', { name: 'Сохранить поиск' });
    const cabinet = screen.getByRole('link', { name: 'Войти в кабинет' });
    await vi.waitFor(() => expect(trigger).toHaveProperty('disabled', false));
    const url = location.href;
    fireEvent.click(trigger);
    await vi.waitFor(() => expect(responses).toHaveLength(1));
    fireEvent.click(cabinet);
    await screen.findByRole('dialog', { name: 'Вход или регистрация' });
    const cabinetState = history.state;
    if (finishesWhileOpen) {
      await act(async () => responses[0]!());
      expect(screen.getAllByRole('dialog')).toHaveLength(1);
      expect(history.state).toEqual(cabinetState);
    }
    expect(location.href).toBe(url);
    fireEvent.click(screen.getByRole('button', { name: 'Закрыть' }));
    await vi.waitFor(() =>
      expect(history.state?.rauiAccountEntry).toBeUndefined(),
    );
    expect(document.activeElement).toBe(cabinet);
    fireEvent.click(trigger);
    await vi.waitFor(() => expect(responses).toHaveLength(2));
    if (!finishesWhileOpen) {
      await act(async () => responses[0]!());
      expect(screen.queryByRole('dialog')).toBeNull();
      fireEvent.click(trigger);
      await act(async () => {});
      expect(responses).toHaveLength(2);
    }
    await act(async () => responses[1]!());
    await screen.findByRole('dialog', {
      name: 'Войдите, чтобы сохранить поиск',
    });
    expect(screen.getAllByRole('dialog')).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: 'Закрыть' }));
    await vi.waitFor(() =>
      expect(history.state?.rauiAccountAction).toBeUndefined(),
    );
    expect(location.href).toBe(url);
    expect(document.activeElement).toBe(trigger);
  },
);

test('returning from a later result restores fresh pages, the selected frame and the list position', async () => {
  const requests: (string | null)[] = [];
  const photos = ['p1', 'p2'].map((id) => ({
    id,
    url: '/v1/media/' + id + '/small',
  }));
  stubFetch('fetch', async (url, init) => {
    if (url.includes('/categories/')) return { ok: true, json: async () => [] };
    if (url !== '/api/v1/search')
      return { ok: true, json: async () => ({ items: [] }) };
    const { cursor } = JSON.parse(String(init?.body));
    requests.push(cursor ?? null);
    return {
      ok: true,
      json: async () => ({
        items: [
          {
            id: cursor ? 'b' : 'a',
            title: cursor ? 'Вторая' : 'Первая',
            media: photos,
            photoCount: 2,
            attributes: {},
            price: 1,
            deal_type: 'sale',
          },
        ],
        total: 2,
        facets: {},
        cursor: cursor ? null : 'more',
      }),
    };
  });
  const scroll = vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
  try {
    const view = render(
      <div onClick={(e) => e.preventDefault()}>
        <SearchProduct initialDefinition={{ regionCode: 'moscow' }} />
      </div>,
    );
    await screen.findByRole('link', { name: 'Первая' });
    fireEvent.click(screen.getByRole('button', { name: 'Далее' }));
    const item = await screen.findByRole('link', { name: 'Вторая' });
    expect(within(item).getByRole('img').getAttribute('alt')).toBe(
      'Фото недвижимости 1 из 2 — Вторая',
    );
    const article = item.closest('article')!;
    fireEvent.click(
      article.querySelector('button[aria-label="Следующее фото"]')!,
    );
    fireEvent.click(item);
    view.unmount();
    window.history.replaceState({}, '', '/search#result-b');
    render(<SearchProduct initialDefinition={{ regionCode: 'moscow' }} />);
    const restored = await screen.findByRole('link', { name: 'Вторая' });
    await vi.waitFor(() =>
      expect(restored.getAttribute('href')).toContain('photo=p2'),
    );
    expect(requests).toEqual([null, 'more', null, 'more']);
    expect(scroll).toHaveBeenCalled();
  } finally {
    scroll.mockRestore();
  }
});
