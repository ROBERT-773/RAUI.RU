import { afterEach, expect, test, vi } from 'vitest';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react';
import SavedListingPreview from './saved-listing-preview';

afterEach(cleanup);

test('предпросмотр студии сохраняет дробную площадь и копейки в месячной ставке', () => {
  const listing = {
    title: 'Студия, 32,5 м²',
    description: 'Сдаётся студия.\n\nАренда — 59 000,5 ₽ в месяц.',
    price: '59000.50',
    deal_type: 'long_rent',
  };
  const props = {
    property: {
      category_code: 'apartment',
      attributes: { rooms: 0, area: 32.5 },
    },
    propertyFields: [
      { code: 'area', name: 'Площадь, м²', required: true },
      { code: 'rooms', name: 'Комнаты', required: true },
    ],
    media: [],
  };
  const { rerender } = render(
    <SavedListingPreview listing={listing} {...props} />,
  );
  const heading = screen.getByRole('heading');
  expect(heading.textContent).toBe(listing.title);
  expect(heading.querySelector('span')?.textContent).toBe('32,5 м²');
  expect(screen.getByText('Площадь, м²').textContent).toBe('Площадь,\u00a0м²');
  expect(screen.getByText('Студия').tagName).toBe('DD');
  expect(screen.getByText('32,5').tagName).toBe('DD');
  expect(screen.getByText('59 000,5 ₽ / мес.')).toBeTruthy();
  expect(screen.getByText(/1\s815 ₽\/м²/)).toBeTruthy();
  expect(screen.queryByText(/другая стоимость аренды/)).toBeNull();
  rerender(
    <SavedListingPreview
      {...props}
      listing={{ ...listing, price: '92000.00' }}
    />,
  );
  expect(screen.getByText('92 000 ₽ / мес.')).toBeTruthy();
  expect(screen.getByText(/другая стоимость аренды/)).toBeTruthy();
  expect(screen.getByText(/Аренда — 59 000,5 ₽ в месяц/)).toBeTruthy();
  rerender(
    <SavedListingPreview
      {...props}
      listing={{
        ...listing,
        description: 'Текст автора. Ранее аренда — 55 000 ₽ в месяц.',
      }}
    />,
  );
  expect(screen.queryByText(/другая стоимость аренды/)).toBeNull();
  for (const gap of [' ', '\u00a0', '\u202f']) {
    const area = `1${gap}050,12${gap}м²`;
    const title = 'Квартира ' + area;
    rerender(
      <SavedListingPreview listing={{ ...listing, title }} {...props} />,
    );
    expect(heading.textContent).toBe(title);
    expect(heading.querySelector('span')?.textContent).toBe(area);
  }
});

test('room measurements in the preview are readable and keep their original numbers', () => {
  render(
    <SavedListingPreview
      listing={{
        title: 'Квартира',
        deal_type: 'sale',
        price: '9000000',
        description: 'Две комнаты',
      }}
      property={{
        category_code: 'apartment',
        attributes: { room_details: '[{},{"area":12.5,"layout":"isolated"}]' },
      }}
      propertyFields={[
        {
          code: 'room_details',
          name: 'Площади и планировка комнат',
          required: false,
        },
      ]}
      media={[]}
      onComplete={vi.fn()}
    />,
  );
  expect(screen.getByText('Комната 2 — 12,5 м², изолированная')).toBeTruthy();
  expect(screen.queryByText(/"area"/)).toBeNull();
});

test('prioritises missing basics and offers specific improvements for the published card', () => {
  const onComplete = vi.fn();
  const listing = {
    title: 'Квартира',
    deal_type: 'sale',
    price: '5000000',
    description: '  ',
  };
  const property = {
    category_code: 'apartment',
    attributes: {
      living_area: 42,
      window_view: '',
      renovation: 'Косметический',
    },
  };
  const propertyFields = [
    { code: 'living_area', name: 'Жилая площадь', required: false },
    { code: 'window_view', name: 'Вид из окон', required: false },
    { code: 'renovation', name: 'Ремонт', required: false },
  ];
  const photo = { id: 'photo', kind: 'photo', state: 'ready' };
  const view = render(
    <SavedListingPreview
      listing={listing}
      property={property}
      propertyFields={propertyFields}
      media={[photo]}
      onComplete={onComplete}
    />,
  );
  const suggestions = within(
    screen.getByRole('region', { name: 'Что можно дополнить' }),
  );
  const completion = within(
    screen.getByRole('region', { name: 'Информативность' }),
  );
  expect(completion.getByText('Нужны основные сведения')).toBeTruthy();
  expect(
    suggestions.queryByRole('button', { name: 'Указать жилую площадь' }),
  ).toBeNull();
  fireEvent.click(completion.getByRole('button', { name: 'Улучшить' }));
  fireEvent.click(
    suggestions.getByRole('button', { name: 'Добавить планировку' }),
  );
  fireEvent.click(
    suggestions.getByRole('button', { name: 'Добавить описание' }),
  );
  fireEvent.click(
    suggestions.getByRole('button', { name: 'Указать вид из окон' }),
  );
  expect(onComplete.mock.calls).toEqual([
    ['description', 'description'],
    ['photos', 'floor_plan'],
    ['description', 'description'],
    ['property', 'window_view'],
  ]);
  view.rerender(
    <SavedListingPreview
      listing={{ ...listing, description: 'Светлая квартира' }}
      property={{
        ...property,
        attributes: { ...property.attributes, window_view: 'Во двор' },
      }}
      propertyFields={propertyFields}
      media={[photo, { id: 'plan', kind: 'floor_plan', state: 'processing' }]}
      onComplete={onComplete}
    />,
  );
  expect(
    screen.queryByRole('region', { name: 'Что можно дополнить' }),
  ).toBeNull();
  expect(completion.getByText('Рекомендации выполнены')).toBeTruthy();
  expect(completion.queryByRole('button', { name: 'Улучшить' })).toBeNull();
  view.rerender(
    <SavedListingPreview
      listing={{ ...listing, description: 'Светлая квартира' }}
      property={property}
      propertyFields={propertyFields}
      media={[photo, { id: 'plan', kind: 'floor_plan', state: 'processing' }]}
      onComplete={onComplete}
    />,
  );
  expect(completion.getByText('Можно дополнить')).toBeTruthy();
  fireEvent.click(completion.getByRole('button', { name: 'Улучшить' }));
  expect(onComplete).toHaveBeenLastCalledWith('property', 'window_view');
});

test('previews saved fields and excludes photos that are still processing', () => {
  render(
    <SavedListingPreview
      listing={{
        title: 'Квартира у парка',
        deal_type: 'sale',
        price: '5000000',
        description: 'Сохранённое описание',
      }}
      property={{
        category_code: 'apartment',
        attributes: {},
        address: { formatted: 'Москва, улица 1' },
      }}
      propertyFields={[]}
      media={[
        { id: 'pending', kind: 'photo', state: 'processing' },
        { id: 'plan', kind: 'floor_plan', state: 'ready' },
        { id: 'photo', kind: 'photo', state: 'ready' },
        { id: 'next', kind: 'photo', state: 'ready' },
      ]}
    />,
  );
  const heading = screen.getByRole('heading', {
    name: 'Квартира у парка',
  });
  expect(heading.closest('details')).toBeNull();
  expect(screen.queryByRole('region', { name: 'Метро и МЦД' })).toBeNull();
  expect(screen.getByText('Сохранённое описание')).toBeTruthy();
  expect(screen.getByText('Москва, улица 1')).toBeTruthy();
  expect(
    screen.getAllByRole('img').map((image) => image.getAttribute('src')),
  ).toEqual([
    '/api/v1/media/photo/small',
    '/api/v1/media/next/small',
    '/api/v1/media/plan/small',
  ]);
  const price = screen.getByText(/5\s000\s000/);
  expect(
    screen.getAllByRole('img')[0]!.compareDocumentPosition(price) &
      Node.DOCUMENT_POSITION_FOLLOWING,
  ).toBeTruthy();
});

test('external media displays only safe links and hides absent media for older listings', () => {
  const listing = {
    title: 'Квартира',
    deal_type: 'sale',
    price: null,
    description: '',
  };
  const props = { property: null, propertyFields: [], media: [] };
  const view = render(<SavedListingPreview {...props} listing={listing} />);
  expect(
    screen.queryByRole('region', { name: 'Что можно дополнить' }),
  ).toBeNull();
  expect(screen.queryAllByRole('link')).toHaveLength(0);
  const media = {
    videoUrl: 'https://video.example/flat',
    virtualTourUrl: 'https://tour.example/flat',
  };
  view.rerender(
    <SavedListingPreview
      {...props}
      listing={{ ...listing, externalMedia: media }}
    />,
  );
  const links = screen.getAllByRole('link');
  expect(links.map((l) => l.getAttribute('href'))).toEqual(
    Object.values(media),
  );
  for (const link of links) {
    expect(link.getAttribute('target')).toBe('_blank');
    expect(link.getAttribute('rel')).toContain('noopener');
    expect(link.getAttribute('rel')).toContain('noreferrer');
  }
  view.rerender(
    <SavedListingPreview
      {...props}
      listing={{
        ...listing,
        externalMedia: {
          videoUrl: 'http://video.example/a',
          virtualTourUrl: 'https://user:pass@tour.example/a',
        },
      }}
    />,
  );
  expect(screen.queryAllByRole('link')).toHaveLength(0);
});

test('показывает сохранённое время посуточной аренды без сдвига часов', () => {
  render(
    <SavedListingPreview
      listing={{
        title: 'Квартира',
        deal_type: 'short_rent',
        price: null,
        description: '',
        terms: { checkInTime: '16:20', checkOutTime: '09:45' },
      }}
      property={null}
      propertyFields={[]}
      media={[]}
    />,
  );
  expect(screen.getByText('Время заезда').nextElementSibling?.textContent).toBe(
    '16:20',
  );
  expect(screen.getByText('Время выезда').nextElementSibling?.textContent).toBe(
    '09:45',
  );
});

test('показывает сохранённые условия продажи владельцу', () => {
  const listing = {
    title: 'Квартира',
    deal_type: 'sale',
    price: null,
    description: '',
  };
  const props = { property: null, propertyFields: [], media: [] };
  const view = render(<SavedListingPreview {...props} listing={listing} />);
  expect(screen.getByText('Тип продажи')).toBeTruthy();
  expect(screen.getByText('Не указан')).toBeTruthy();
  view.rerender(
    <SavedListingPreview
      {...props}
      listing={{
        ...listing,
        terms: {
          saleType: 'alternative',
          ownershipPeriod: 'От 3 до 5 лет',
          ownerCount: '2',
          minorOwners: true,
          registeredResidents: '0',
          minorResidents: true,
          commission: 0,
        },
      }}
    />,
  );
  expect(screen.getByText('Альтернативная продажа')).toBeTruthy();
  expect(screen.queryByText('Не указан')).toBeNull();
  expect(screen.queryByText('Есть несовершеннолетние жильцы')).toBeNull();
  for (const [label, value] of [
    ['Срок владения', 'От 3 до 5 лет'],
    ['Собственников', '2'],
    ['Есть несовершеннолетние собственники', 'Да'],
    ['Зарегистрировано жильцов', '0'],
    ['Комиссия агента для клиента', 'Без комиссии'],
  ] as const) {
    expect(screen.getByText(label).nextElementSibling?.textContent).toBe(value);
  }
});

test('показывает все сохранённые станции с линиями и временем поездки в кабинете', () => {
  render(
    <SavedListingPreview
      listing={{
        title: 'Участок',
        deal_type: 'sale',
        price: null,
        description: '',
      }}
      property={{
        category_code: 'land',
        attributes: {
          metro: 'Долгопрудная',
          metro_walk_minutes: '8',
          metro_transit_minutes: 3,
          additional_metro: 'Белорусская',
          additional_metro_walk_minutes: '',
          metro_3: 'Маяковская',
          metro_3_transit_minutes: 14,
          metro_4: 'Пушкинская',
          area: 650,
        },
        address: {
          formatted: 'Долгопрудный, улица 1',
          latitude: 55.94,
          longitude: 37.52,
        },
      }}
      propertyFields={[
        { code: 'metro', name: 'Ближайшая станция метро', required: false },
        { code: 'area', name: 'Площадь', required: true },
      ]}
      media={[]}
    />,
  );
  const region = within(screen.getByRole('region', { name: 'Метро и МЦД' }));
  const [mcd, interchange, third, fourth] = region.getAllByRole('listitem');
  expect(mcd?.textContent).toContain('МЦД Долгопрудная');
  expect(mcd?.textContent).toContain('МЦД-1');
  expect(mcd?.textContent).toContain('8 мин пешком · 3 мин на транспорте');
  expect(interchange?.textContent).toContain('Метро Белорусская');
  expect(interchange?.textContent).toContain('Замоскворецкая, Кольцевая');
  expect(interchange?.textContent).not.toContain(' мин');
  expect(third?.textContent).toContain('14 мин на транспорте');
  expect(fourth?.textContent).toContain('Метро Пушкинская');
  expect(region.getAllByRole('listitem')).toHaveLength(4);
  expect(screen.queryByText('Ближайшая станция метро')).toBeNull();
  expect(screen.getByText('Площадь').nextElementSibling?.textContent).toBe(
    '650',
  );
});
