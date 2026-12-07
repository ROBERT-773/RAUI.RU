import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { api } from '../lib/client';
import PublishedListingEditor from './published-listing-editor';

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
  canEditOnlineShowing = false,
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
      fields={[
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
      ]}
      media={[{ id: 'existing-plan', state: 'ready', kind: 'floor_plan' }]}
      canEditOnlineShowing={canEditOnlineShowing}
      onCancel={vi.fn()}
      onDirtyChange={vi.fn()}
      onSaved={onSaved}
      onBusyChange={vi.fn()}
      onSignInRequired={vi.fn()}
    />,
  );
  return { container, onSaved };
}

test('active editing retains online showing when changing the deal and sends the choice for review', async () => {
  const result = { state: 'pending', listing, revision: null };
  vi.mocked(api).mockImplementation(async (route, method) => {
    if (route === path && method === 'PATCH') return result;
    if (route === path) return { revision: null };
    throw new Error('Unexpected request: ' + route);
  });
  const { onSaved } = renderEditor('sale', 'apartment', true);
  const checkbox = await screen.findByRole<HTMLInputElement>('checkbox', {
    name: 'Готов показать онлайн',
  });
  fireEvent.click(checkbox);
  fireEvent.change(screen.getByLabelText('Вид сделки'), {
    target: { value: 'short_rent' },
  });
  expect(checkbox.checked).toBe(true);
  fireEvent.change(screen.getByLabelText('Вид сделки'), {
    target: { value: 'sale' },
  });
  expect(checkbox.checked).toBe(true);
  fireEvent.click(screen.getByRole('button', { name: 'Сохранить изменения' }));
  await vi.waitFor(() => expect(onSaved).toHaveBeenCalledWith(result));
  expect(api).toHaveBeenCalledWith(
    path,
    'PATCH',
    expect.objectContaining({
      mode: 'submit',
      terms: { saleType: 'alternative', onlineShowing: true },
    }),
    expect.any(Object),
  );
});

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
