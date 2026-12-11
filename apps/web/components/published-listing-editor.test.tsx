import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, test, vi } from 'vitest';
import { api } from '../lib/client';
import type { ListingFile } from '../lib/listing-photo-order';
import type { PropertyField } from './listing-property-fields';
import PublishedListingEditor, {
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
    initialSection?: PublishedListingSection;
    fields?: PropertyField[];
  } = {},
) {
  const onSaved = vi.fn();
  const { container } = render(
    <PublishedListingEditor
      listing={{
        ...listing,
        deal_type: deal,
        ...(deal === 'sale' && { terms: { saleType: 'alternative' } }),
      }}
      property={{ ...property, category_code: category }}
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
      onCancel={vi.fn()}
      onDirtyChange={vi.fn()}
      onSaved={onSaved}
      onBusyChange={vi.fn()}
      onSignInRequired={vi.fn()}
    />,
  );
  return { container, onSaved };
}

test.each([
  ['photos', 'Фото и видео'],
  ['description', 'Название и описание'],
  ['property', 'Параметры квартиры'],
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
      const section = screen.getByRole('region', { name: label });
      const navigation = within(
        screen.getByRole('navigation', { name: 'Разделы объявления' }),
      );
      expect(document.activeElement).toBe(section);
      expect(section.getAttribute('tabindex')).toBe('-1');
      expect(
        navigation
          .getByText(label)
          .closest('button')
          ?.getAttribute('aria-current'),
      ).toBe('step');
      expect(scroll).toHaveBeenCalledExactlyOnceWith({ block: 'start' });

      const deal = navigation.getByText('Сделка и адрес').closest('button')!;
      deal.focus();
      await userEvent.setup().keyboard('{Enter}');
      expect(document.activeElement).toBe(
        screen.getByLabelText('Вид сделки').closest('section'),
      );
      expect(deal.getAttribute('aria-current')).toBe('step');
      expect(scroll).toHaveBeenLastCalledWith({ block: 'center' });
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
  'leaves the default focus when the opening section is %s and no property fields are available',
  async (initialSection) => {
    vi.mocked(api).mockResolvedValue({ revision: null });
    renderEditor(undefined, undefined, undefined, {
      ...(initialSection && { initialSection }),
      fields: [],
    });
    const navigation = within(
      await screen.findByRole('navigation', { name: 'Разделы объявления' }),
    );
    expect(
      navigation
        .getByText('Сделка и адрес')
        .closest('button')
        ?.getAttribute('aria-current'),
    ).toBe('step');
    expect(navigation.queryByText('Параметры квартиры')).toBeNull();
    expect(document.activeElement).toBe(
      screen.getByRole('heading', { name: 'Редактирование объявления' }),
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
  expect(
    screen.queryByRole('navigation', { name: 'Разделы объявления' }),
  ).toBeNull();
  expect(screen.getByRole('button', { name: 'К объявлению' })).toBeTruthy();
  expect(document.activeElement).toBe(
    screen.getByRole('heading', { name: 'Редактирование объявления' }),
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
  'keeps apartment media before the offer when editing %s / %s',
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
    const navigation = await screen.findByRole('navigation', {
      name: 'Разделы объявления',
    });
    expect(
      Array.from(
        navigation.querySelectorAll('ol strong'),
        (item) => item.textContent,
      ),
    ).toEqual([
      'Сделка и адрес',
      'Параметры квартиры',
      'Фото и видео',
      'Название и описание',
      'Цена и условия',
    ]);
    expect(
      Array.from(
        container.querySelectorAll('form [data-listing-section]'),
        (item) => item.getAttribute('data-listing-section'),
      ),
    ).toEqual(['deal', 'property', 'photos', 'description', 'price']);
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
    fireEvent.click(
      within(navigation).getByRole('button', { name: /Фото и видео/ }),
    );
    expect(document.activeElement).toBe(
      container.querySelector('[data-listing-section="photos"]'),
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
  'keeps the existing active-editor order for %s / %s',
  async (deal, category) => {
    vi.mocked(api).mockResolvedValue({ revision: null });
    const { container } = renderEditor(deal, category);
    const navigation = await screen.findByRole('navigation', {
      name: 'Разделы объявления',
    });
    expect(
      Array.from(
        navigation.querySelectorAll('ol strong'),
        (item) => item.textContent,
      ),
    ).toEqual([
      'Сделка и адрес',
      'Характеристики',
      'Название и описание',
      'Цена и условия',
      'Фотографии и планировка',
    ]);
    expect(
      Array.from(
        container.querySelectorAll('form [data-listing-section]'),
        (item) => item.getAttribute('data-listing-section'),
      ),
    ).toEqual(['deal', 'property', 'description', 'price', 'photos']);
  },
);
