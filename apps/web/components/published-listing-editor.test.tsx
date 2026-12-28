import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { apartmentRentalAmenities } from '@raui/types/product';
import { afterEach, expect, test, vi } from 'vitest';
import { api, ApiError, ListingImageError } from '../lib/client';
import type { ListingFile } from '../lib/listing-photo-order';
import type { PropertyField } from './listing-property-fields';
import type { ListingTerms } from './listing-terms';
import PublishedListingEditor, {
  type PublishedListingField,
  type PublishedListingSection,
} from './published-listing-editor';

vi.mock('../lib/client', async (original) => ({
  ...(await original<typeof import('../lib/client')>()),
  api: vi.fn(),
}));

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

const listing = {
  id: 'listing-1',
  version: 3,
  title: 'Квартира рядом с парком',
  description: 'Квартира с отдельной кухней.',
  price: '55000',
  deal_type: 'long_rent',
};
const property = {
  version: 4,
  category_code: 'apartment',
  attributes: { area: 50, metro: 'Павелецкая' },
  address: { formatted: 'Москва, Тестовая улица, 4' },
};
const path = `v1/listings/${listing.id}/active-edit`;

function renderEditor(
  deal = listing.deal_type,
  category = property.category_code,
  media: ListingFile[] = [
    { id: 'existing-plan', state: 'ready', kind: 'floor_plan' },
  ],
  options: {
    sellerRole?: string;
    initialSection?: PublishedListingSection;
    initialField?: PublishedListingField;
    fields?: PropertyField[];
    terms?: ListingTerms;
    attributes?: Record<string, unknown>;
  } = {},
) {
  const onSaved = vi.fn();
  const { container } = render(
    <PublishedListingEditor
      listing={{
        ...listing,
        deal_type: deal,
        ...(deal === 'sale' && { terms: { saleType: 'alternative' } }),
        ...(options.terms && { terms: options.terms }),
      }}
      property={{
        ...property,
        category_code: category,
        attributes: options.attributes ?? property.attributes,
      }}
      fields={
        options.fields ?? [
          {
            code: 'area',
            name: 'Площадь',
            kind: 'number',
            required: true,
            options: [],
          },
          {
            code: 'metro',
            name: 'Метро',
            kind: 'string',
            required: false,
            options: [],
          },
        ]
      }
      media={media}
      initialSection={options.initialSection}
      sellerRole={options.sellerRole}
      initialField={options.initialField}
      onCancel={vi.fn()}
      onDirtyChange={vi.fn()}
      onSaved={onSaved}
      onBusyChange={vi.fn()}
      onSignInRequired={vi.fn()}
    />,
  );
  return { container, onSaved };
}

test('edits the live preview through the versioned form without losing ordered media and other fields', async () => {
  const media: ListingFile[] = [
    { id: 'public-cover', state: 'ready', kind: 'photo', rotation: 90 },
    { id: 'second-photo', state: 'ready', kind: 'photo' },
    { id: 'existing-plan', state: 'ready', kind: 'floor_plan' },
  ];
  const revision = {
    id: 'revision-preview',
    status: 'draft',
    version: 7,
    listingVersion: listing.version,
    propertyVersion: property.version,
    fields: {
      title: 'Несохранённое название',
      media: {
        photoIds: ['staged-cover', 'second-photo', 'public-cover'],
        floorPlanIds: ['existing-plan'],
      },
    },
  };
  const result = { state: 'pending', listing, revision: null };
  vi.mocked(api).mockImplementation(async (route, method) => {
    if (method === 'PATCH') return result;
    if (route === path) return { revision };
    if (route === 'v1/media/active-edit/revision-preview')
      return [{ id: 'staged-cover', state: 'ready', kind: 'photo' }];
    throw new Error('Unexpected request: ' + route);
  });
  const { onSaved } = renderEditor(undefined, undefined, media);
  const preview = within(
    await screen.findByRole('complementary', { name: 'Живой предпросмотр' }),
  );
  expect(
    preview
      .getByRole('img', { name: 'Обложка объявления' })
      .getAttribute('src'),
  ).toBe('/api/v1/media/active-edit/revision-preview/staged-cover/small');
  expect(preview.getByText('Несохранённое название')).toBeTruthy();

  const revisedTitle = 'Квартира с видом на парк';
  const revisedDescription = 'Две комнаты с окнами во двор.';
  fireEvent.click(
    preview.getByRole('button', { name: 'Редактировать название' }),
  );
  const title = preview.getByRole('textbox', {
    name: 'Название в предпросмотре',
  });
  fireEvent.change(title, { target: { value: revisedTitle } });
  fireEvent.keyDown(title, { key: 'Enter' });
  fireEvent.click(preview.getByRole('button', { name: 'Редактировать цену' }));
  const price = preview.getByRole('textbox', { name: 'Цена в предпросмотре' });
  fireEvent.change(price, { target: { value: '59 902,50' } });
  fireEvent.keyDown(price, { key: 'Enter' });
  fireEvent.click(preview.getByRole('button', { name: 'Редактировать цену' }));
  const secondPrice = preview.getByRole('textbox', {
    name: 'Цена в предпросмотре',
  });
  fireEvent.change(secondPrice, { target: { value: '60 003,90' } });
  fireEvent.keyDown(secondPrice, { key: 'Escape' });
  fireEvent.click(
    preview.getByRole('button', { name: 'Редактировать описание' }),
  );
  const description = preview.getByRole('textbox', {
    name: 'Описание в предпросмотре',
  });
  fireEvent.change(description, { target: { value: revisedDescription } });
  fireEvent.blur(description);
  expect(
    (screen.getByRole('textbox', { name: 'Название' }) as HTMLInputElement)
      .value,
  ).toBe(revisedTitle);
  expect(
    (
      screen.getByRole('textbox', {
        name: 'Цена, ₽ в месяц',
      }) as HTMLInputElement
    ).value,
  ).toBe('59 902,50');
  expect(
    (screen.getByRole('textbox', { name: 'Описание' }) as HTMLTextAreaElement)
      .value,
  ).toBe(revisedDescription);

  fireEvent.click(screen.getByRole('button', { name: 'Сохранить изменения' }));
  await vi.waitFor(() => expect(onSaved).toHaveBeenCalledWith(result));
  expect(
    vi.mocked(api).mock.calls.filter(([, method]) => method === 'PATCH'),
  ).toEqual([
    [
      path,
      'PATCH',
      {
        version: listing.version,
        propertyVersion: property.version,
        mode: 'submit',
        revision: { id: revision.id, version: revision.version },
        title: revisedTitle,
        description: revisedDescription,
        price: 59902.5,
        media: { ...revision.fields.media, rotations: {} },
      },
      { idempotencyKey: expect.any(String) },
    ],
  ]);
});

test('focuses the missing property field from the saved-listing recommendation', async () => {
  vi.mocked(api).mockResolvedValueOnce({ revision: null });
  await act(async () => {
    renderEditor(undefined, undefined, undefined, {
      initialSection: 'property',
      initialField: 'living_area',
      fields: [
        {
          code: 'living_area',
          name: 'Жилая площадь',
          kind: 'number',
          required: false,
          options: [],
        },
      ],
    });
  });
  expect(document.activeElement).toBe(screen.getByLabelText(/Жилая площадь/));
});

test.each([
  ['photos', 'Фото'],
  ['description', 'Описание'],
  ['property', 'Характеристики'],
] as const)(
  'starts in the %s section after the edit session loads',
  async (initialSection, label) => {
    const savedScroll = Object.getOwnPropertyDescriptor(
      HTMLElement.prototype,
      'scrollIntoView',
    );
    const scroll = vi.fn();
    Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', {
      configurable: true,
      value: scroll,
    });
    try {
      let openSession!: (result: { revision: null }) => void;
      vi.mocked(api).mockReturnValueOnce(
        new Promise((resolve) => {
          openSession = resolve;
        }),
      );
      renderEditor(undefined, undefined, undefined, { initialSection });
      const heading = screen.getByRole('heading', {
        name: 'Редактирование объявления',
      });
      expect(document.activeElement).toBe(heading);
      expect(scroll).not.toHaveBeenCalled();

      await act(async () => {
        openSession({ revision: null });
      });
      const section = screen.getByRole('heading', { name: label, level: 3 });
      expect(document.activeElement).toBe(section);
      expect(section.getAttribute('tabindex')).toBe('-1');
      expect(
        screen.queryByRole('navigation', { name: 'Разделы объявления' }),
      ).toBeNull();
      expect(scroll).toHaveBeenCalledExactlyOnceWith({ block: 'start' });
    } finally {
      if (savedScroll)
        Object.defineProperty(
          HTMLElement.prototype,
          'scrollIntoView',
          savedScroll,
        );
      else Reflect.deleteProperty(HTMLElement.prototype, 'scrollIntoView');
    }
  },
);

test.each([undefined, 'property'] as const)(
  'keeps deal parameters available when the opening section is %s without category fields',
  async (initialSection) => {
    vi.mocked(api).mockResolvedValue({ revision: null });
    renderEditor(undefined, undefined, undefined, {
      ...(initialSection && { initialSection }),
      fields: [],
    });
    const parameters = await screen.findByRole('region', {
      name: 'Характеристики',
    });
    expect(within(parameters).getByLabelText('Вид сделки')).toBeTruthy();
    expect(screen.queryByText('Параметры квартиры')).toBeNull();
    expect(document.activeElement).toBe(
      screen.getByRole('heading', {
        name: initialSection ? 'Характеристики' : 'Редактирование объявления',
      }),
    );
  },
);

test('keeps a pending revision read-only when opening from advice', async () => {
  vi.mocked(api).mockResolvedValue({
    revision: {
      id: 'revision-1',
      version: 1,
      status: 'pending',
      listingVersion: listing.version,
      propertyVersion: property.version,
      fields: {},
    },
  });
  renderEditor(undefined, undefined, undefined, {
    initialSection: 'description',
  });
  await screen.findByText('Правки уже на проверке.');
  expect(screen.queryByRole('region', { name: 'Описание' })).toBeNull();
  expect(screen.getByRole('button', { name: 'К объявлению' })).toBeTruthy();
  expect(document.activeElement).toBe(
    screen.getByRole('heading', { name: 'Редактирование объявления' }),
  );
});

test('saves accessibility as a versioned revision and clears unknown answers', async () => {
  const pending = { state: 'pending', listing, revision: null };
  vi.mocked(api)
    .mockResolvedValueOnce({ revision: null })
    .mockResolvedValueOnce(pending);
  const { onSaved } = renderEditor('sale', undefined, undefined, {
    attributes: {
      ...property.attributes,
      concierge: true,
      elevator: true,
      accessible_elevator_90cm: true,
    },
    fields: [
      {
        code: 'entrance_door_width',
        name: 'Входная дверь',
        kind: 'enum',
        required: false,
        options: ['cm_65_69', 'cm_70_79', 'cm_80_plus'],
      },
      {
        code: 'accessible_elevator_90cm',
        name: 'Лифт с проёмом от 90 см',
        kind: 'boolean',
        required: false,
        options: [],
      },
      {
        code: 'accessible_unit_entrance',
        name: 'Безбарьерный вход в квартиру',
        kind: 'boolean',
        required: false,
        options: [],
      },
    ],
  });
  const user = userEvent.setup();
  const summary = await screen.findByText('Доступная среда', {
    selector: 'summary',
  });
  expect(summary.closest('details')?.open).toBe(false);
  await user.click(summary);
  const group = within(
    await screen.findByRole('group', { name: 'Доступная среда' }),
  );
  const entrance = group.getByRole<HTMLSelectElement>('combobox', {
    name: 'Безбарьерный вход в квартиру',
  });
  expect(entrance.value).toBe('');
  await user.selectOptions(entrance, 'false');
  await user.selectOptions(
    group.getByRole('combobox', { name: 'Лифт с проёмом от 90 см' }),
    '',
  );
  await user.selectOptions(
    group.getByRole('combobox', { name: 'Входная дверь' }),
    'cm_70_79',
  );
  await user.click(screen.getByRole('button', { name: 'Сохранить изменения' }));
  expect(api).toHaveBeenLastCalledWith(
    path,
    'PATCH',
    {
      version: listing.version,
      propertyVersion: property.version,
      mode: 'submit',
      attributes: {
        ...property.attributes,
        concierge: true,
        elevator: true,
        accessible_unit_entrance: false,
        entrance_door_width: 'cm_70_79',
      },
    },
    { idempotencyKey: expect.any(String) },
  );
  expect(onSaved).toHaveBeenCalledWith(pending);
});

const correctedAddress = {
  formatted: 'Ярославль, Республиканская улица, 4',
  locality: 'Ярославль',
  regionCode: 'yaroslavl_oblast',
  latitude: 57.6269,
  longitude: 39.8938,
};

test('requires a located suggestion for an address change and sends it for moderation', async () => {
  const pending = { state: 'pending', listing, revision: null };
  vi.mocked(api)
    .mockResolvedValueOnce({ revision: null, addressChangeAllowed: true })
    .mockResolvedValueOnce([
      { ...correctedAddress, regionCode: undefined, formatted: 'Без региона' },
      { ...correctedAddress, source: 'catalogue', houseHints: { floors: 12 } },
    ])
    .mockResolvedValueOnce(pending);
  const { onSaved } = renderEditor('sale');
  const user = userEvent.setup();
  await user.click(
    await screen.findByRole('button', { name: 'Исправить адрес' }),
  );
  const input = screen.getByRole('textbox', { name: 'Новый адрес' });
  const submit = screen.getByRole<HTMLButtonElement>('button', {
    name: 'Сохранить изменения',
  });
  await user.type(input, 'Ярославль, Республиканская 4');
  expect(submit.disabled).toBe(true);
  await user.keyboard('{Enter}');
  const candidate = await screen.findByRole('button', {
    name: correctedAddress.formatted,
  });
  expect(screen.queryByRole('button', { name: 'Без региона' })).toBeNull();
  expect(api).toHaveBeenCalledTimes(2);
  await user.click(candidate);
  expect(
    screen.getByText('Адрес объекта: ' + property.address.formatted),
  ).toBeTruthy();
  expect(
    screen.getByText('Адрес для проверки: ' + correctedAddress.formatted),
  ).toBeTruthy();
  expect(
    screen.getByRole('button', { name: 'Показать на карте' }),
  ).toBeTruthy();
  expect(screen.getByText(/адрес изменится после одобрения/)).toBeTruthy();
  await user.click(submit);
  expect(api).toHaveBeenLastCalledWith(
    path,
    'PATCH',
    {
      version: listing.version,
      propertyVersion: property.version,
      mode: 'submit',
      address: correctedAddress,
    },
    { idempotencyKey: expect.any(String) },
  );
  expect(onSaved).toHaveBeenCalledWith(pending);
});

test('reopens the selected address from a draft and can keep the published address', async () => {
  const revision = {
    id: 'address-revision',
    version: 3,
    status: 'draft',
    listingVersion: listing.version,
    propertyVersion: property.version,
    fields: { address: correctedAddress },
  };
  const applied = { state: 'applied', listing, revision: null };
  vi.mocked(api)
    .mockResolvedValueOnce({ revision, addressChangeAllowed: true })
    .mockResolvedValueOnce([])
    .mockResolvedValueOnce(applied);
  const { onSaved } = renderEditor('sale');
  await screen.findByText('Адрес для проверки: ' + correctedAddress.formatted);
  const user = userEvent.setup();
  await user.click(
    screen.getByRole('button', { name: 'Оставить текущий адрес' }),
  );
  expect(screen.queryByText(/Адрес для проверки/)).toBeNull();
  await user.click(screen.getByRole('button', { name: 'Сохранить изменения' }));
  expect(api).toHaveBeenLastCalledWith(
    path,
    'PATCH',
    {
      version: listing.version,
      propertyVersion: property.version,
      mode: 'submit',
      revision: { id: revision.id, version: revision.version },
    },
    { idempotencyKey: expect.any(String) },
  );
  expect(onSaved).toHaveBeenCalledWith(applied);
});

test('a new building sale cannot be changed into a rental', async () => {
  const result = { state: 'pending', listing, revision: null };
  vi.mocked(api).mockImplementation(async (route, method) => {
    if (route !== path) throw new Error('Unexpected request: ' + route);
    return method === 'PATCH' ? result : { revision: null };
  });
  const { onSaved } = renderEditor('sale', 'new_build', undefined, {
    attributes: {
      area: 55,
      building_year: 2020,
      new_build_sale_contract: 'housing_cooperative',
    },
    fields: [
      {
        code: 'area',
        name: 'Площадь',
        kind: 'number',
        required: true,
        options: [],
      },
      {
        code: 'new_build_sale_contract',
        name: 'Вид договора',
        kind: 'enum',
        required: false,
        options: ['housing_cooperative', 'assignment'],
      },
    ],
  });
  expect(
    await screen.findByRole('radio', { name: 'Договор ЖСК' }),
  ).toHaveProperty('checked', true);
  const deal = screen.getByLabelText<HTMLSelectElement>('Вид сделки');
  expect(Array.from(deal.options, (option) => option.value)).toEqual(['sale']);
  fireEvent.change(deal, { target: { value: 'long_rent' } });
  expect(deal.value).toBe('sale');
  expect(screen.getByRole('radio', { name: 'Договор ЖСК' })).toHaveProperty(
    'checked',
    true,
  );
  expect(onSaved).not.toHaveBeenCalled();
});

test('an unknown deal never opens an editor with sale defaults', async () => {
  vi.mocked(api).mockResolvedValue({ revision: null });
  renderEditor('other_deal');
  expect((await screen.findByRole('alert')).textContent).toContain(
    'Не удалось определить вид сделки',
  );
  expect(screen.queryByLabelText('Вид сделки')).toBeNull();
  expect(screen.queryByLabelText('Цена, ₽')).toBeNull();
});

const transitions = [
  ['sale', 'long_rent'],
  ['sale', 'short_rent'],
  ['long_rent', 'sale'],
  ['long_rent', 'short_rent'],
  ['short_rent', 'sale'],
  ['short_rent', 'long_rent'],
] as const;

test.each(transitions)(
  'switching %s to %s clears all three edited fields before submit',
  async (from, to) => {
    vi.mocked(api).mockResolvedValue({ revision: null });
    const { container, onSaved } = renderEditor(from);
    const deal = await screen.findByLabelText('Вид сделки');
    const input = (name: string) =>
      container.querySelector<HTMLInputElement | HTMLTextAreaElement>(
        'form [name="' + name + '"]',
      )!;
    const values = {
      title: 'Прежний заголовок',
      description: 'Авторское описание до смены сделки.',
      price: '92000',
    };
    for (const [name, value] of Object.entries(values)) {
      fireEvent.change(input(name), { target: { value } });
      fireEvent.blur(input(name));
      expect(input(name).value.replace(/\s/g, '')).toBe(
        value.replace(/\s/g, ''),
      );
    }
    fireEvent.change(deal, { target: { value: to } });
    expect(screen.getByLabelText('Вид сделки')).toHaveProperty('value', to);
    for (const name of Object.keys(values)) {
      expect(input(name).value).toBe('');
      expect(input(name).getAttribute('aria-invalid')).not.toBe('true');
    }
    const preview = screen.getByRole('complementary', {
      name: 'Живой предпросмотр',
    });
    expect(preview.textContent).not.toContain(values.title);
    expect(preview.textContent).not.toContain(values.description);
    fireEvent.click(
      screen.getByRole('button', { name: 'Сохранить изменения' }),
    );
    expect(input('price').getAttribute('aria-invalid')).toBe('true');
    expect(input('description').getAttribute('aria-invalid')).toBe('true');
    expect(onSaved).not.toHaveBeenCalled();
    expect(
      vi.mocked(api).mock.calls.some(([, method]) => method === 'PATCH'),
    ).toBe(false);
  },
);

test.each(transitions)(
  '%s to %s sends intentionally re-entered values and keeps unrelated edits',
  async (from, to) => {
    const result = { state: 'pending', listing, revision: null };
    vi.mocked(api).mockImplementation(async (route, method) => {
      if (route !== path) throw new Error('Unexpected request: ' + route);
      return method === 'PATCH' ? result : { revision: null };
    });
    const { onSaved } = renderEditor(from, 'apartment', undefined, {
      terms: {
        ...(from === 'short_rent' && { minimumNights: 5, guestCapacity: 6 }),
        ...(from === 'long_rent' && { utilitiesIncluded: false }),
        ...(from !== 'sale' && { deposit: 18000 }),
        contactMode: 'messages',
      },
    });
    fireEvent.change(await screen.findByLabelText('Площадь *'), {
      target: { value: '62' },
    });
    fireEvent.change(screen.getByLabelText('Вид сделки'), {
      target: { value: to },
    });
    fireEvent.change(screen.getByLabelText('Название'), {
      target: { value: listing.title },
    });
    fireEvent.change(screen.getByRole('textbox', { name: 'Описание' }), {
      target: { value: listing.description },
    });
    const price =
      to === 'sale'
        ? 'Цена, ₽'
        : to === 'long_rent'
          ? 'Цена, ₽ в месяц'
          : 'Цена, ₽ за сутки';
    fireEvent.change(screen.getByLabelText(price), {
      target: { value: listing.price },
    });
    if (to === 'long_rent') {
      fireEvent.click(
        screen.getByRole('button', { name: 'Включены в стоимость' }),
      );
    } else if (to === 'short_rent') {
      fireEvent.change(screen.getByLabelText('Минимум ночей'), {
        target: { value: '2' },
      });
      fireEvent.change(screen.getByLabelText('Максимум гостей'), {
        target: { value: '3' },
      });
    } else {
      fireEvent.change(screen.getByLabelText('Тип продажи'), {
        target: { value: 'direct' },
      });
    }
    fireEvent.click(
      screen.getByRole('button', { name: 'Сохранить изменения' }),
    );
    await vi.waitFor(() => expect(onSaved).toHaveBeenCalledWith(result));
    expect(vi.mocked(api)).toHaveBeenCalledWith(
      path,
      'PATCH',
      expect.objectContaining({
        mode: 'submit',
        dealType: to,
        title: listing.title,
        description: listing.description,
        price: Number(listing.price),
        attributes: { ...property.attributes, area: 62 },
        terms: {
          contactMode: 'messages',
          ...(to === 'long_rent' && { utilitiesIncluded: true }),
          ...(to === 'short_rent' && { minimumNights: 2, guestCapacity: 3 }),
          ...(to === 'sale' && { saleType: 'direct' }),
        },
      }),
      { idempotencyKey: expect.any(String) },
    );
  },
);

test('a reopened draft for a different deal never borrows the old text, price or deposit', async () => {
  const revision = {
    id: 'different-deal',
    status: 'draft',
    version: 1,
    listingVersion: listing.version,
    propertyVersion: property.version,
    fields: { dealType: 'long_rent' },
  };
  vi.mocked(api).mockImplementation(async (route) => {
    if (route === path) return { revision };
    if (route === 'v1/media/active-edit/' + revision.id) return [];
    throw new Error('Unexpected request: ' + route);
  });
  const { container } = renderEditor('short_rent', 'apartment', undefined, {
    terms: { guestCapacity: 3, minimumNights: 2, deposit: 18000 },
  });
  await screen.findByLabelText('Цена, ₽ в месяц');
  for (const name of ['title', 'description', 'price', 'deposit']) {
    const field = container.querySelector<
      HTMLInputElement | HTMLTextAreaElement
    >('form [name="' + name + '"]');
    expect(field).toHaveProperty('value', '');
  }
});

test('switching a published house from sale to long rental keeps its explicit offer', async () => {
  const result = { state: 'pending', listing, revision: null };
  vi.mocked(api).mockImplementation(async (route, method) => {
    if (route !== path) throw new Error('Unexpected request: ' + route);
    return method === 'PATCH' ? result : { revision: null };
  });
  const { onSaved } = renderEditor('sale', 'house', undefined, {
    terms: {
      houseOffer: 'part',
      saleType: 'direct',
      negotiable: true,
      contactMode: 'calls',
    },
    attributes: { area: 55, mortgage: true },
  });
  expect(await screen.findByLabelText('Что продаётся')).toHaveProperty(
    'value',
    'part',
  );
  fireEvent.change(screen.getByLabelText('Вид сделки'), {
    target: { value: 'long_rent' },
  });
  expect(screen.getByLabelText('Что сдаётся')).toHaveProperty('value', 'part');
  const title = screen.getByLabelText('Название');
  const price = screen.getByLabelText('Цена, ₽ в месяц');
  const description = screen.getByRole('textbox', { name: 'Описание' });
  expect(title).toHaveProperty('value', '');
  expect(price).toHaveProperty('value', '');
  expect(description).toHaveProperty('value', '');
  fireEvent.click(screen.getByRole('button', { name: 'Сохранить изменения' }));
  expect(onSaved).not.toHaveBeenCalled();
  fireEvent.change(title, { target: { value: 'Часть дома в аренду' } });
  fireEvent.change(price, { target: { value: '85000' } });
  fireEvent.change(description, {
    target: { value: 'Сдаётся часть дома с отдельным входом.' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Сохранить изменения' }));
  expect(onSaved).not.toHaveBeenCalled();
  const utilities = screen.getByText('Включены в стоимость');
  if (!utilities.closest('details')?.open)
    fireEvent.click(screen.getByText('Условия сделки'));
  fireEvent.click(screen.getByRole('button', { name: 'Включены в стоимость' }));
  fireEvent.click(screen.getByRole('button', { name: 'Сохранить изменения' }));
  await vi.waitFor(() => expect(onSaved).toHaveBeenCalledWith(result));
  expect(vi.mocked(api)).toHaveBeenCalledWith(
    path,
    'PATCH',
    expect.objectContaining({
      dealType: 'long_rent',
      title: 'Часть дома в аренду',
      description: 'Сдаётся часть дома с отдельным входом.',
      price: 85000,
      terms: {
        houseOffer: 'part',
        contactMode: 'calls',
        utilitiesIncluded: true,
      },
      attributes: { area: 55 },
    }),
    { idempotencyKey: expect.any(String) },
  );
});

test('active long apartment edit saves optional amenities as booleans and preserves the room plan', async () => {
  const attributes = {
    rooms: 2,
    room_details: '[{"area":14,"layout":"isolated"}]',
    accessible_building_entrance: false,
    parking: 'За шлагбаумом',
    ...property.attributes,
  };
  const fields: PropertyField[] = Object.entries(apartmentRentalAmenities).map(
    ([code, name]) => ({
      code,
      name,
      kind: 'boolean',
      required: false,
      options: [],
    }),
  );
  const result = { state: 'pending', listing, revision: null };
  vi.mocked(api).mockImplementation(async (route, method) => {
    if (route !== path) throw new Error('Unexpected request: ' + route);
    return method === 'PATCH' ? result : { revision: null };
  });
  const { onSaved } = renderEditor('long_rent', 'apartment', undefined, {
    fields,
    attributes,
  });
  await screen.findByText('Дом и парковка');
  for (const name of [
    'Дом и парковка',
    'Планировка и отделка',
    'Мебель и техника',
  ])
    fireEvent.click(screen.getByText(name));
  for (const { name } of fields)
    fireEvent.click(screen.getByRole('checkbox', { name }));
  fireEvent.click(screen.getByRole('button', { name: 'Сохранить изменения' }));
  await vi.waitFor(() => expect(onSaved).toHaveBeenCalledWith(result));
  expect(vi.mocked(api)).toHaveBeenCalledWith(
    path,
    'PATCH',
    expect.objectContaining({
      attributes: {
        ...attributes,
        ...Object.fromEntries(fields.map(({ code }) => [code, true])),
      },
    }),
    { idempotencyKey: expect.any(String) },
  );
});

test('switching a published apartment to long rent reveals required controls once and folds optional details', async () => {
  vi.mocked(api).mockResolvedValue({ revision: null });
  const { container } = renderEditor('sale');
  const deal = await screen.findByLabelText('Вид сделки');
  const fold = deal.closest('details')!;
  fireEvent.click(fold.querySelector('summary')!);
  fireEvent.change(deal, { target: { value: 'long_rent' } });
  const form = container.querySelector('form')!;
  const controls = within(form);
  for (const name of [
    'Вид сделки',
    'Цена, ₽ в месяц',
    'Площадь *',
    'Описание',
  ]) {
    const field =
      name === 'Описание'
        ? controls.getByRole('textbox', { name })
        : controls.getByLabelText(name);
    expect(field.closest('details')).toBeNull();
    expect(field.closest('[data-required-card]')).toBeTruthy();
  }
  expect(controls.queryByLabelText('Тип продажи')).toBeNull();
  expect(controls.queryByText('Условия сделки')).toBeNull();
  expect(controls.queryByText('Параметры объекта')).toBeNull();
  expect(
    controls
      .getByRole('button', { name: 'Включены в стоимость' })
      .closest('details'),
  ).toBeNull();
  expect(controls.getByLabelText('Срок аренды').closest('details')?.open).toBe(
    false,
  );
  expect(controls.getByLabelText('Метро').closest('details')?.open).toBe(false);
  expect(
    screen.getAllByRole('button', { name: 'Сохранить изменения' }),
  ).toHaveLength(1);
  expect(controls.queryByText('Сохранить характеристики')).toBeNull();
});

test('reopened agent revision keeps monthly terms and private bonus through a single save', async () => {
  const terms = {
    utilitiesIncluded: false,
    utilitiesByMeter: true,
    longRentDuration: 'year_or_longer',
    vacantFrom: '2027-03-01',
    commissionMode: 'percent',
    commissionPayer: 'tenant',
    commission: 50,
    rentalPartnerBonusPercent: 12,
    prepayment: '4 месяца и более',
  };
  const revision = {
    id: 'existing-draft',
    status: 'draft',
    version: 5,
    listingVersion: listing.version,
    propertyVersion: property.version,
    fields: {
      dealType: 'long_rent',
      price: 92000,
      terms,
      description: 'Сдаётся квартира около сквера.',
    },
  };
  const result = { state: 'pending', listing, revision: null };
  vi.mocked(api).mockImplementation(async (route, method) => {
    if (route === 'v1/media/active-edit/existing-draft') return [];
    if (route !== path) throw new Error('Unexpected request: ' + route);
    return method === 'PATCH' ? result : { revision };
  });
  const { container, onSaved } = renderEditor('sale', 'apartment', undefined, {
    sellerRole: 'agent',
  });
  const price = await screen.findByLabelText('Цена, ₽ в месяц');
  expect(price).toHaveProperty('value', '92 000');
  const form = within(container.querySelector('form')!);
  expect(
    form
      .getByRole('button', { name: 'Арендатор платит по счётчикам' })
      .getAttribute('aria-pressed'),
  ).toBe('true');
  for (const title of ['Срок и заселение', 'Комиссия и бонус']) {
    const toggle = form.getByText(title);
    expect(toggle.closest('details')?.open).toBe(false);
    fireEvent.click(toggle);
  }
  expect(form.getByLabelText('Дата освобождения')).toHaveProperty(
    'value',
    '01.03.2027',
  );
  expect(form.getByLabelText('Срок аренды')).toHaveProperty(
    'value',
    terms.longRentDuration,
  );
  expect(form.getByLabelText('Бонус посреднику, %')).toHaveProperty(
    'value',
    '12',
  );
  expect(form.getByLabelText('Комиссия, %')).toHaveProperty('value', '50');
  expect(form.queryByRole('button', { name: 'Платит собственник' })).toBeNull();
  fireEvent.change(price, { target: { value: '93 000' } });
  const save = screen.getByRole('button', { name: 'Сохранить изменения' });
  fireEvent.click(save);
  await vi.waitFor(() => expect(onSaved).toHaveBeenCalledWith(result));
  const submitted = vi
    .mocked(api)
    .mock.calls.filter(([, method]) => method === 'PATCH');
  expect(submitted).toHaveLength(1);
  expect(submitted[0]?.[2]).toMatchObject({
    mode: 'submit',
    revision: { id: revision.id, version: revision.version },
    dealType: 'long_rent',
    price: 93000,
    terms,
  });
});

test('a missing room count focuses the first chip and an exact count is submitted once', async () => {
  const result = { state: 'pending', listing, revision: null };
  vi.mocked(api).mockImplementation(async (route, method) => {
    if (route !== path) throw new Error('Unexpected request: ' + route);
    return method === 'PATCH' ? result : { revision: null };
  });
  const { container, onSaved } = renderEditor(
    'long_rent',
    'apartment',
    undefined,
    {
      fields: [
        {
          code: 'rooms',
          name: 'Комнаты',
          kind: 'number',
          required: true,
          options: [],
        },
        {
          code: 'area',
          name: 'Площадь',
          kind: 'number',
          required: true,
          options: [],
        },
      ],
    },
  );
  const area = await screen.findByLabelText('Площадь *');
  fireEvent.change(area, { target: { value: '51' } });
  const chips = within(
    screen.getByRole('group', { name: 'Быстрый выбор количества комнат' }),
  );
  const studio = chips.getByRole('button', { name: 'Студия' });
  const save = screen.getByRole('button', { name: 'Сохранить изменения' });
  expect(studio.hasAttribute('aria-invalid')).toBe(false);
  expect(chips.queryByRole('spinbutton')).toBeNull();
  fireEvent.click(save);
  await vi.waitFor(() => expect(document.activeElement).toBe(studio));
  expect(studio.getAttribute('aria-invalid')).toBe('true');
  expect(
    vi.mocked(api).mock.calls.filter(([, method]) => method === 'PATCH'),
  ).toHaveLength(0);
  fireEvent.click(chips.getByRole('button', { name: '6+' }));
  fireEvent.change(
    chips.getByRole('spinbutton', { name: 'Точное количество комнат' }),
    { target: { value: '7' } },
  );
  expect(container.querySelectorAll('input[name=rooms]')).toHaveLength(1);
  fireEvent.click(save);
  await vi.waitFor(() => expect(onSaved).toHaveBeenCalledWith(result));
  const submitted = vi
    .mocked(api)
    .mock.calls.filter(([, method]) => method === 'PATCH');
  expect(submitted).toHaveLength(1);
  expect(submitted[0]?.[2]).toMatchObject({
    attributes: { rooms: 7, area: 51 },
  });
});

test('active room edits preserve the two room counts and the total area independently', async () => {
  const attributes = {
    area: 48,
    room_area: 14.5,
    rooms_in_apartment: 3,
    rooms_for_rent: 2,
    rooms: 7,
  };
  const fields: PropertyField[] = [
    {
      code: 'area',
      name: 'Площадь',
      kind: 'number',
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
    {
      code: 'room_area',
      name: 'Площадь комнаты, м²',
      kind: 'number',
      required: false,
      options: [],
    },
    {
      code: 'rooms_in_apartment',
      name: 'Комнат в квартире',
      kind: 'number',
      required: false,
      options: [],
    },
    {
      code: 'rooms_for_rent',
      name: 'Комнат в аренду',
      kind: 'number',
      required: false,
      options: [],
    },
  ];
  const result = { state: 'pending', listing, revision: null };
  vi.mocked(api).mockImplementation(async (route, method) => {
    if (route !== path) throw new Error('Unexpected request: ' + route);
    return method === 'PATCH' ? result : { revision: null };
  });
  const { onSaved } = renderEditor('long_rent', 'room', undefined, {
    fields,
    attributes,
  });
  const rented = await screen.findByLabelText('Комнат в аренду');
  expect(rented).toHaveProperty('value', '2');
  expect(screen.getByLabelText('Комнат в квартире *')).toHaveProperty(
    'value',
    '3',
  );
  expect(screen.getByLabelText(/Общая площадь/)).toHaveProperty('value', '48');
  expect(screen.queryByLabelText('Комнаты')).toBeNull();
  fireEvent.change(rented, { target: { value: '4' } });
  fireEvent.blur(rented);
  fireEvent.click(screen.getByRole('button', { name: 'Сохранить изменения' }));
  expect(screen.getByRole('alert').textContent).toBe(
    'Сдаваемых комнат не может быть больше, чем комнат в квартире.',
  );
  expect(
    vi.mocked(api).mock.calls.filter(([, method]) => method === 'PATCH'),
  ).toEqual([]);
  fireEvent.change(rented, { target: { value: '2' } });
  fireEvent.change(screen.getByLabelText('Площадь комнаты, м² *'), {
    target: { value: '15.5' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Сохранить изменения' }));
  await vi.waitFor(() => expect(onSaved).toHaveBeenCalledWith(result));
  expect(vi.mocked(api)).toHaveBeenCalledWith(
    path,
    'PATCH',
    expect.objectContaining({ attributes: { ...attributes, room_area: 15.5 } }),
    { idempotencyKey: expect.any(String) },
  );
});

test('clears only the saved long rental duration in an active edit', async () => {
  const terms = { prepayment: '1 месяц', longRentDuration: 'year_or_longer' };
  const result = { state: 'pending', listing, revision: null };
  vi.mocked(api).mockImplementation(async (route, method) => {
    if (route !== path) throw new Error('Unexpected request: ' + route);
    return method === 'PATCH' ? result : { revision: null };
  });
  const { onSaved } = renderEditor(undefined, undefined, undefined, { terms });
  const duration = await screen.findByLabelText('Срок аренды');
  expect(duration).toHaveProperty('value', 'year_or_longer');
  fireEvent.change(duration, { target: { value: '' } });
  fireEvent.click(screen.getByRole('button', { name: 'Сохранить изменения' }));
  await vi.waitFor(() => expect(onSaved).toHaveBeenCalledWith(result));
  expect(vi.mocked(api)).toHaveBeenCalledWith(
    path,
    'PATCH',
    {
      version: 3,
      propertyVersion: 4,
      mode: 'submit',
      terms: { prepayment: '1 месяц' },
    },
    { idempotencyKey: expect.any(String) },
  );
});

test('moves existing files between photos and plans and retries the same save', async () => {
  const media = Array.from({ length: 6 }, (_, index) => ({
    id: 'photo-' + index,
    state: 'ready',
    kind: 'photo',
  }));
  const result = { state: 'pending', listing, revision: null };
  let submissions = 0;
  vi.mocked(api).mockImplementation(async (route, method) => {
    if (route === path && method === 'PATCH') {
      if (++submissions === 1) throw new TypeError('Failed to fetch');
      return result;
    }
    if (route === path) return { revision: null };
    throw new Error('Unexpected request: ' + route);
  });
  const { onSaved } = renderEditor(listing.deal_type, property.category_code, [
    ...media,
    { id: 'existing-plan', state: 'ready', kind: 'floor_plan' },
  ]);
  const gallery = within(
    await screen.findByRole('region', { name: 'Файлы объявления' }),
  );
  fireEvent.click(
    gallery.getAllByRole('button', { name: 'Повернуть вправо' })[0]!,
  );
  fireEvent.click(
    gallery.getAllByRole('button', { name: 'Отметить как планировку' })[0]!,
  );
  expect(
    gallery
      .getAllByRole('img', { name: 'Фотография объекта' })[0]
      ?.getAttribute('src'),
  ).toContain('/photo-1/');
  expect(gallery.getByText('Планировок: 2.')).toBeTruthy();
  fireEvent.click(
    gallery.getAllByRole('button', { name: 'Вернуть в фотографии' })[0]!,
  );
  expect(gallery.getByText('Планировок: 1.')).toBeTruthy();
  expect(
    gallery
      .getByRole('img', { name: 'Планировка объекта' })
      .getAttribute('src'),
  ).toContain('/photo-0/');
  expect(vi.mocked(api).mock.calls.filter(([, method]) => method)).toEqual([]);

  const save = screen.getByRole('button', { name: 'Сохранить изменения' });
  fireEvent.click(save);
  await screen.findByRole('alert');
  fireEvent.click(save);
  await vi.waitFor(() => expect(onSaved).toHaveBeenCalledWith(result));
  const writes = vi
    .mocked(api)
    .mock.calls.filter(([, method]) => method === 'PATCH');
  expect(writes[0]).toEqual([
    path,
    'PATCH',
    {
      version: 3,
      propertyVersion: 4,
      mode: 'submit',
      media: {
        photoIds: [...media.slice(1).map(({ id }) => id), 'existing-plan'],
        floorPlanIds: ['photo-0'],
        rotations: { 'photo-0': 90 },
      },
    },
    { idempotencyKey: expect.any(String) },
  ]);
  expect(writes).toEqual([writes[0], writes[0]]);
});

test.each(['generated', 'pending'] as const)(
  'switching a deal clears text and undo even when generation is %s',
  async (state) => {
    let resolve!: (answer: { blocked: boolean }) => void;
    const pending = new Promise((complete) => {
      resolve = complete;
    });
    vi.mocked(api).mockImplementation(async (route) => {
      if (route === path) return { revision: null };
      if (route === 'v1/listings/content-check') return pending;
      throw new Error('Unexpected request: ' + route);
    });
    renderEditor('long_rent', 'apartment', undefined, {
      attributes: {
        ...property.attributes,
        rooms: 2,
        kitchen_area: 10,
        floor: 4,
        floors: 12,
      },
    });
    fireEvent.click(
      await screen.findByRole('button', { name: 'Сгенерировать описание' }),
    );
    expect(
      screen.getByRole('status', { name: 'Составляем описание' }),
    ).toBeTruthy();
    if (state === 'generated') {
      await act(async () => resolve({ blocked: false }));
      await screen.findByRole('button', { name: 'Отменить генерацию' });
    }
    fireEvent.change(screen.getByLabelText('Вид сделки'), {
      target: { value: 'sale' },
    });
    if (state === 'pending') await act(async () => resolve({ blocked: false }));
    expect(screen.getByLabelText('Название')).toHaveProperty('value', '');
    expect(screen.getByRole('textbox', { name: 'Описание' })).toHaveProperty(
      'value',
      '',
    );
    expect(screen.getByLabelText('Цена, ₽')).toHaveProperty('value', '');
    expect(
      screen.queryByRole('button', { name: 'Отменить генерацию' }),
    ).toBeNull();
    expect(
      screen.queryByRole('status', { name: 'Составляем описание' }),
    ).toBeNull();
    expect(
      vi.mocked(api).mock.calls.filter(([, method]) => method === 'PATCH'),
    ).toEqual([]);
  },
);

test('active edit does not restore a cleared title while generating or undoing a description', async () => {
  const result = { state: 'pending', listing, revision: null };
  vi.mocked(api).mockImplementation(async (route, method) => {
    if (route === 'v1/listings/content-check') return { blocked: false };
    if (route === path) return method === 'PATCH' ? result : { revision: null };
    throw new Error('Unexpected request: ' + route);
  });
  const { onSaved } = renderEditor('long_rent', 'apartment', undefined, {
    attributes: {
      ...property.attributes,
      rooms: 2,
      floor: 4,
      floors: 12,
    },
  });
  const title = await screen.findByRole<HTMLInputElement>('textbox', {
    name: 'Название',
  });
  fireEvent.change(title, { target: { value: '' } });
  fireEvent.blur(title);
  fireEvent.click(
    screen.getByRole('button', { name: 'Сгенерировать описание' }),
  );
  const undo = await screen.findByRole('button', {
    name: 'Отменить генерацию',
  });
  expect(title.value).toBe('');
  fireEvent.click(undo);
  expect(title.value).toBe('');
  fireEvent.click(screen.getByRole('button', { name: 'Сохранить изменения' }));
  await vi.waitFor(() => expect(onSaved).toHaveBeenCalledWith(result));
  expect(api).toHaveBeenCalledWith(
    path,
    'PATCH',
    expect.objectContaining({ mode: 'submit', title: '' }),
    expect.anything(),
  );
});

test('active edit keeps the seller title when generating or editing the description', async () => {
  const result = { state: 'applied', listing, revision: null };
  vi.mocked(api).mockImplementation(async (route, method) => {
    if (route === 'v1/listings/content-check') return { blocked: false };
    if (route === path) return method === 'PATCH' ? result : { revision: null };
    throw new Error('Unexpected request: ' + route);
  });
  const { onSaved } = renderEditor('long_rent', 'apartment', undefined, {
    attributes: {
      ...property.attributes,
      rooms: 2,
      kitchen_area: 10,
      floor: 4,
      floors: 12,
    },
  });
  const description = await screen.findByRole<HTMLTextAreaElement>('textbox', {
    name: 'Описание',
  });
  expect(
    screen.queryByRole('group', { name: 'Площадка для публикации' }),
  ).toBeNull();
  fireEvent.click(
    screen.getByRole('button', { name: 'Сгенерировать описание' }),
  );
  expect(
    screen.getByRole('status', { name: 'Составляем описание' }),
  ).toBeTruthy();
  const save = screen.getByRole<HTMLButtonElement>('button', {
    name: 'Сохранить изменения',
  });
  expect(save.disabled).toBe(true);
  await screen.findByRole('button', { name: 'Отменить генерацию' });
  expect(description.value).toContain('50 м²');
  expect(description.value).toContain(property.address.formatted);
  const title = listing.title;
  expect(description.value).toMatch(/^Сдаётся двухкомнатная квартира /);
  expect(api).toHaveBeenCalledWith(
    'v1/listings/content-check',
    'POST',
    { title, description: description.value },
    expect.objectContaining({ requireSession: true }),
  );
  expect(
    screen.getByRole<HTMLInputElement>('textbox', { name: 'Название' }).value,
  ).toBe(title);
  const text = description.value + ' Новые двери.';
  fireEvent.change(description, {
    target: { value: 'Подробности на https://example.com' },
  });
  expect(
    screen.queryByRole('group', { name: 'Варианты заголовка' }),
  ).toBeNull();
  expect(
    screen.queryByRole('button', { name: 'Скопировать описание' }),
  ).toBeNull();
  fireEvent.blur(description);
  expect(description.getAttribute('aria-invalid')).toBe('true');
  expect(save.disabled).toBe(true);
  fireEvent.submit(description.closest('form')!);
  expect(onSaved).not.toHaveBeenCalled();
  fireEvent.change(description, { target: { value: text } });
  expect(description.hasAttribute('aria-invalid')).toBe(false);
  fireEvent.click(save);
  await vi.waitFor(() => expect(onSaved).toHaveBeenCalledWith(result));
  expect(api).toHaveBeenCalledWith(
    path,
    'PATCH',
    expect.objectContaining({ mode: 'submit', description: text }),
    expect.anything(),
  );
  const change = vi
    .mocked(api)
    .mock.calls.find(([, method]) => method === 'PATCH');
  expect(change?.[2]).not.toHaveProperty('title');
});

test('keeps accepted files, skips invalid ones and retries just the unfinished part with the same key', async () => {
  const revision = {
    id: 'edit-retry',
    version: 1,
    status: 'draft',
    listingVersion: 3,
    propertyVersion: 4,
    fields: {},
  };
  const route = 'v1/media/active-edit/edit-retry';
  const sent: string[] = [];
  vi.mocked(api).mockImplementation(async (endpoint, method, body) => {
    if (endpoint === path)
      return { revision: method === 'PATCH' ? revision : null };
    if (endpoint === route && method === 'POST') {
      const { filename } = body as { filename: string };
      sent.push(filename);
      if (filename === 'bad.jpg') throw new ApiError('Повреждён файл.', 415);
      if (filename === 'two.jpg' && sent.length === 3)
        throw new Error('Потеря сети.');
      return { id: filename, kind: 'photo', state: 'ready' };
    }
    throw new Error('Unexpected request');
  });
  renderEditor();
  fireEvent.change(await screen.findByLabelText('Добавить фотографию'), {
    target: {
      files: [
        new File(['oops'], 'note.txt', { type: 'text/plain' }),
        ...['one.jpg', 'bad.jpg', 'two.jpg', 'three.jpg'].map(
          (name) => new File(['test'], name, { type: 'image/jpeg' }),
        ),
      ],
    },
  });
  const retry = await screen.findByRole(
    'button',
    {
      name: 'Повторить отправку «two.jpg»',
    },
    { timeout: 5000 },
  );
  expect(screen.getByText('note.txt')).toBeTruthy();
  expect(screen.getByText(/Повреждён файл/)).toBeTruthy();
  expect(sent).toEqual(['one.jpg', 'bad.jpg', 'two.jpg']);
  fireEvent.click(retry);
  await screen.findByText(
    /Получили подтверждение для 3 из 5/,
    {},
    { timeout: 5000 },
  );
  const calls = vi.mocked(api).mock.calls.filter(([url]) => url === route);
  expect(calls[2]?.[3]).toEqual(calls[3]?.[3]);
  expect(sent).toEqual([
    'one.jpg',
    'bad.jpg',
    'two.jpg',
    'two.jpg',
    'three.jpg',
  ]);
  expect(screen.getByText('3 из 21')).toBeTruthy();
}, 15000);

test('a replaced photo stays replaced after a lost response, cancellation and reopening at the 21 photo limit', async () => {
  const original = Array.from({ length: 21 }, (_, i) => ({
    id: 'photo-' + i,
    kind: 'photo',
    state: 'ready',
  }));
  const replacement = { id: 'private', state: 'ready', kind: 'photo' };
  const staged = 'v1/media/active-edit/replacing';
  let revision: unknown = null;
  const ids = original.slice(1).map(({ id }) => id);
  vi.mocked(api).mockImplementation(async (route, method, body) => {
    if (route === path && method === 'PATCH') {
      const { media } = body as { media: { photoIds: string[] } };
      expect(media.photoIds).toEqual(ids);
      revision = {
        id: 'replacing',
        version: 1,
        status: 'draft',
        listingVersion: 3,
        propertyVersion: 4,
        fields: { media },
      };
      return { revision, state: 'draft', listing };
    }
    if (route === path) return { revision };
    if (route === staged && method === 'POST') throw new Error('Потерян ответ');
    if (route === staged) return [replacement];
    throw new Error('Unexpected request: ' + route);
  });
  const open = () =>
    renderEditor(listing.deal_type, property.category_code, original);
  open();
  const gallery = within(
    await screen.findByRole('region', { name: 'Файлы объявления' }),
  );
  fireEvent.click(gallery.getAllByRole('button', { name: 'Удалить фото' })[0]!);
  expect(gallery.getByText('20 из 21')).toBeTruthy();
  fireEvent.change(gallery.getByLabelText('Добавить фотографию'), {
    target: { files: [new File(['test'], 'new.png', { type: 'image/png' })] },
  });
  // Wait for the upload result before querying buttons across 21 photo cards.
  const queue = within(
    await screen.findByRole('region', { name: 'Выбранные файлы' }),
  );
  await queue.findByText(/Сервер не подтвердил приём/, {}, { timeout: 3000 });
  fireEvent.click(
    queue.getByRole('button', { name: 'Отменить загрузку оставшихся файлов' }),
  );
  await gallery.findByText('21 из 21');
  expect(
    gallery
      .getAllByRole('img', { name: 'Фотография объекта' })
      .at(-1)
      ?.getAttribute('src'),
  ).toContain('private');
  cleanup();
  open();
  const after = within(
    await screen.findByRole('region', { name: 'Файлы объявления' }),
  );
  expect(after.getByText('21 из 21')).toBeTruthy();
  const pictures = after.getAllByRole('img', { name: 'Фотография объекта' });
  expect(pictures).toHaveLength(21);
  expect(pictures[0]?.getAttribute('src')).toContain('photo-1/');
  expect(pictures.at(-1)?.getAttribute('src')).toContain('private');
  expect(
    vi
      .mocked(api)
      .mock.calls.filter(
        ([url, method]) => url === staged && method === 'POST',
      ),
  ).toHaveLength(1);
});

test('a confirmed upload limit permits cancellation without locking an active edit', async () => {
  const revision = {
    id: 'cap',
    version: 1,
    status: 'draft',
    listingVersion: 3,
    propertyVersion: 4,
    fields: {},
  };
  vi.mocked(api).mockImplementation(async (route, method) => {
    if (route === path) return { revision };
    if (method === 'POST')
      throw new ApiError('Превышен лимит фотографий.', 409);
    return [];
  });
  renderEditor();
  const input = await screen.findByLabelText<HTMLInputElement>(
    'Добавить фотографию',
  );
  fireEvent.change(input, {
    target: { files: [new File(['test'], 'one.jpg', { type: 'image/jpeg' })] },
  });
  await screen.findByText(/Превышен лимит фотографий/);
  expect(screen.queryByText(/Сервер не подтвердил приём/)).toBeNull();
  fireEvent.click(
    screen.getByRole('button', { name: 'Отменить загрузку оставшихся файлов' }),
  );
  expect(input.disabled).toBe(false);
});

test('active edit keeps approved photos when one of the files is rejected', async () => {
  const photos = Array.from({ length: 5 }, (_, i) => ({
    id: 'p-' + i,
    state: 'ready',
    kind: 'photo',
  }));
  const revision = {
    id: 'edit-1',
    version: 1,
    status: 'draft',
    listingVersion: 3,
    propertyVersion: 4,
    fields: {},
  };
  const uploaded = { id: 'accepted', state: 'ready', kind: 'photo' };
  const result = { state: 'applied', listing, revision: null };
  vi.mocked(api).mockImplementation(async (route, method, body) => {
    if (route === path && method === 'PATCH')
      return (body as { mode: string }).mode === 'draft'
        ? { ...result, state: 'draft', revision }
        : result;
    if (route === path) return { revision: null };
    if (route === 'v1/media/active-edit/edit-1' && method === 'POST') {
      if ((body as { filename: string }).filename === 'person.png')
        throw new ListingImageError(false, 'PERSON_IN_IMAGE');
      if ((body as { filename: string }).filename === 'bad.png')
        throw new ListingImageError(false);
      return uploaded;
    }
    throw new Error('Unexpected request: ' + route);
  });
  const { onSaved } = renderEditor(
    listing.deal_type,
    property.category_code,
    photos,
  );
  const gallery = within(
    await screen.findByRole('region', { name: 'Файлы объявления' }),
  );
  fireEvent.change(gallery.getAllByLabelText('Добавить фотографию')[0]!, {
    target: {
      files: ['bad.png', 'person.png', 'car.png'].map(
        (name) => new File(['x'], name, { type: 'image/png' }),
      ),
    },
  });
  await screen.findByText(/Файл 1 отклонён · bad.png/);
  await screen.findByText(/Файл 2 отклонён · person.png/);
  await vi.waitFor(() =>
    expect(
      gallery.getAllByRole('img', { name: 'Фотография объекта' }),
    ).toHaveLength(6),
  );
  fireEvent.click(screen.getByRole('button', { name: 'Убрать «bad.png»' }));
  expect(screen.getByText('Нарушение: присутствие людей')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Сохранить изменения' }));
  await vi.waitFor(() => expect(onSaved).toHaveBeenCalledWith(result));
  expect(api).toHaveBeenCalledWith(
    path,
    'PATCH',
    expect.objectContaining({
      mode: 'submit',
      media: expect.objectContaining({
        photoIds: [...photos.map((item) => item.id), 'accepted'],
      }),
    }),
    expect.anything(),
  );
});

test.each(['ready', 'queued'] as const)(
  'uses the server plan type when the upload response is %s',
  async (state) => {
    const photos = Array.from({ length: 5 }, (_, index) => ({
      id: 'photo-' + index,
      state: 'ready',
      kind: 'photo',
    }));
    const revision = {
      id: 'revision-1',
      version: 1,
      status: 'draft',
      listingVersion: 3,
      propertyVersion: 4,
      fields: {},
    };
    const privateMedia = 'v1/media/active-edit/' + revision.id;
    const plan = { id: 'classified-plan', kind: 'floor_plan', state: 'ready' };
    const result = { state: 'applied', listing, revision: null };
    vi.mocked(api).mockImplementation(async (route, method, body) => {
      if (route === path && method === 'PATCH')
        return (body as { mode: string }).mode === 'draft'
          ? { ...result, state: 'draft', revision }
          : result;
      if (route === path) return { revision: null };
      if (route === privateMedia && method === 'POST')
        return state === 'ready'
          ? plan
          : { id: plan.id, kind: 'photo', state: 'queued' };
      if (route === privateMedia) return [plan];
      throw new Error('Unexpected request: ' + route);
    });
    const { onSaved } = renderEditor(
      listing.deal_type,
      property.category_code,
      photos,
    );
    const gallery = within(
      await screen.findByRole('region', { name: 'Файлы объявления' }),
    );
    fireEvent.change(gallery.getAllByLabelText('Добавить фотографию')[0]!, {
      target: {
        files: [new File(['test-image'], 'plan.png', { type: 'image/png' })],
      },
    });
    await gallery.findByRole(
      'img',
      { name: 'Планировка объекта' },
      { timeout: 3500 },
    );
    expect(
      gallery.getAllByRole('img', { name: 'Фотография объекта' }),
    ).toHaveLength(5);
    fireEvent.click(
      screen.getByRole('button', { name: 'Сохранить изменения' }),
    );
    await vi.waitFor(() => expect(onSaved).toHaveBeenCalledWith(result));
    expect(api).toHaveBeenCalledWith(
      path,
      'PATCH',
      expect.objectContaining({
        mode: 'submit',
        media: {
          photoIds: photos.map(({ id }) => id),
          floorPlanIds: [plan.id],
          rotations: {},
        },
      }),
      { idempotencyKey: expect.any(String) },
    );
  },
);

test.each([
  ['long_rent', 'apartment'],
  ['sale', 'apartment'],
  ['sale', 'secondary'],
  ['sale', 'new_build'],
])(
  'keeps the continuous editor and versions when editing %s / %s',
  async (deal, category) => {
    const revised = {
      ...listing,
      deal_type: deal,
      description: 'Квартира у парка с отдельной кухней.',
    };
    const result = { state: 'pending', listing: revised, revision: null };
    vi.mocked(api).mockImplementation(async (route, method) => {
      if (route === path && method === 'PATCH') return result;
      if (route === path) return { revision: null };
      throw new Error('Unexpected request: ' + route);
    });
    const { container, onSaved } = renderEditor(deal, category);
    await screen.findByRole('heading', { name: 'Фото', level: 3 });
    expect(
      Array.from(
        container.querySelectorAll('form > fieldset > section > h3'),
        (item) => item.textContent,
      ),
    ).toEqual([
      'Заголовок',
      'Описание',
      'Цена и условия',
      'Фото',
      'Характеристики',
      'Контакты',
    ]);
    expect(
      screen.getByText('Адрес объекта: ' + property.address.formatted),
    ).toBeTruthy();
    expect(screen.queryByRole('textbox', { name: 'Адрес' })).toBeNull();
    expect(
      within(
        container.querySelector('[data-listing-section="deal"]') as HTMLElement,
      ).getByLabelText('Метро', { exact: true }),
    ).toHaveProperty('value', 'Павелецкая');
    expect(screen.getByText('Планировок: 1.', { exact: false })).toBeTruthy();
    if (deal === 'sale')
      expect(screen.getByLabelText('Тип продажи')).toHaveProperty(
        'value',
        'alternative',
      );
    fireEvent.change(screen.getByRole('textbox', { name: 'Описание' }), {
      target: { value: revised.description },
    });
    fireEvent.click(
      screen.getByRole('button', { name: 'Сохранить изменения' }),
    );
    await vi.waitFor(() => expect(onSaved).toHaveBeenCalledWith(result));
    expect(
      vi.mocked(api).mock.calls.filter(([, method]) => method === 'PATCH'),
    ).toEqual([
      [
        path,
        'PATCH',
        {
          version: 3,
          propertyVersion: 4,
          mode: 'submit',
          description: revised.description,
        },
        { idempotencyKey: expect.any(String) },
      ],
    ]);
  },
);

test.each([
  ['sale', 'house'],
  ['long_rent', 'house'],
])(
  'uses the same continuous sections for %s / %s house listings',
  async (deal, category) => {
    vi.mocked(api).mockResolvedValue({ revision: null });
    const { container } = renderEditor(deal, category);
    await screen.findByRole('heading', { name: 'Фото', level: 3 });
    expect(
      Array.from(
        container.querySelectorAll('form > fieldset > section > h3'),
        (item) => item.textContent,
      ),
    ).toEqual([
      'Заголовок',
      'Описание',
      'Цена и условия',
      'Фото',
      'Характеристики',
      'Контакты',
    ]);
  },
);

test('shows one live snapshot, counts photos separately from readiness and waits for sale type', async () => {
  vi.mocked(api).mockResolvedValue({ revision: null });
  const photos: ListingFile[] = Array.from({ length: 8 }, (_, id) => ({
    id: 'cover-' + id,
    state: 'ready',
    kind: 'photo',
  }));
  renderEditor('sale', 'apartment', photos, { terms: {} });
  const preview = within(
    await screen.findByRole('complementary', { name: 'Живой предпросмотр' }),
  );
  const price = await screen.findByLabelText('Цена, ₽');
  const title = screen.getByLabelText('Название');
  const desc = screen.getByRole('textbox', { name: 'Описание' });
  expect(
    screen.getAllByRole('button', { name: 'Сохранить изменения' }),
  ).toHaveLength(1);
  expect(screen.getByText('Фото 8/21')).toBeTruthy();
  const badge = within(
    screen.getByRole('list', { name: 'Готовность объявления' }),
  ).getByText('Цена');
  expect(badge.dataset.done).toBe('false');
  const type = screen.getByLabelText('Тип продажи');
  expect(type.closest('details')?.open).toBe(false);
  fireEvent.change(type, { target: { value: 'direct' } });
  expect(badge.dataset.done).toBe('true');
  fireEvent.change(type, { target: { value: '' } });
  expect(badge.dataset.done).toBe('false');
  fireEvent.change(title, { target: { value: '' } });
  expect(title.hasAttribute('aria-invalid')).toBe(false);
  fireEvent.blur(title);
  expect(title.hasAttribute('required')).toBe(false);
  expect(title.hasAttribute('aria-invalid')).toBe(false);
  expect(
    document.getElementById(title.getAttribute('aria-describedby')!)
      ?.textContent,
  ).toBe('Необязательно');
  fireEvent.change(title, { target: { value: 'Я' } });
  expect(title.getAttribute('aria-invalid')).toBe('true');
  const heading = 'Светлая квартира с лоджией';
  const description =
    'Угловая лоджия с панорамными окнами. В квартире светлые комнаты.';
  fireEvent.change(title, { target: { value: heading } });
  fireEvent.change(desc, { target: { value: description } });
  fireEvent.change(price, { target: { value: '22 400 000' } });
  expect(preview.getByText(heading)).toBeTruthy();
  expect(preview.getByText(description)).toBeTruthy();
  expect(preview.getByText('22 400 000 ₽')).toBeTruthy();
  expect(
    preview
      .getByRole('img', { name: 'Обложка объявления' })
      .getAttribute('src'),
  ).toContain('cover-0');
  fireEvent.change(price, { target: { value: '12 000,55' } });
  expect(preview.getByText('12 000,55 ₽')).toBeTruthy();
});
