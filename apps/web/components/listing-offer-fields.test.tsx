import { afterEach, expect, test, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import ListingOfferFields from './listing-offer-fields';
import { offerIssues, termsIssues } from '../lib/listing-form-validation';

afterEach(cleanup);

test('long apartment rent calculates the monthly rate and clears it without area', () => {
  const view = (area: string) => (
    <ListingOfferFields
      sapphire
      section="price"
      category="apartment"
      deal="long_rent"
      price="92000"
      attributes={{ area }}
      title=""
      description=""
      terms={{}}
      dirty={false}
      disabled={false}
      onTitleChange={vi.fn()}
      onPriceChange={vi.fn()}
      onDescriptionChange={vi.fn()}
      onTermsChange={vi.fn()}
    />
  );
  const { rerender } = render(view('48'));
  expect(screen.getByText(/1\s917 ₽\/м²/)).toBeTruthy();
  for (const area of ['', '0']) {
    rerender(view(area));
    expect(screen.queryByText(/₽\/м²/)).toBeNull();
  }
});

test('long-rent housing requires a utility choice for preview but not an unfinished draft', () => {
  const validation = (terms: Record<string, unknown>, publish = true) =>
    termsIssues('long_rent', terms, {}, publish, 'apartment');
  expect(validation({}, false).utilitiesIncluded).toBeUndefined();
  for (const terms of [
    { utilitiesIncluded: false },
    { utilitiesIncluded: true },
    { utilitiesByMeter: true },
  ])
    expect(validation(terms).utilitiesIncluded).toBeUndefined();
  const issues = validation({});
  expect(issues.utilitiesIncluded).toBeTruthy();
  const { container } = render(
    <ListingOfferFields
      sapphire
      section="price"
      category="apartment"
      deal="long_rent"
      price="125000"
      title=""
      description=""
      terms={{}}
      issues={issues}
      dirty={false}
      disabled={false}
      onTitleChange={vi.fn()}
      onPriceChange={vi.fn()}
      onDescriptionChange={vi.fn()}
      onTermsChange={vi.fn()}
    />,
  );
  const message = issues.utilitiesIncluded!;
  expect(screen.queryByText(message)).toBeNull();
  fireEvent.blur(container.querySelector('[name="utilitiesIncluded"]')!);
  expect(screen.getByText(message)).toBeTruthy();
});

test.each([
  ['sale', 'Цена, ₽', 'Цена'],
  ['long_rent', 'Цена, ₽ в месяц', 'Цена в месяц'],
  ['short_rent', 'Цена, ₽ за сутки', 'Цена за сутки'],
] as const)(
  'a %s offer shows a single unit while keeping the full price name',
  (deal, name, label) => {
    render(
      <ListingOfferFields
        sapphire
        section="price"
        category="apartment"
        deal={deal}
        price="125000"
        title=""
        description=""
        terms={{}}
        dirty={false}
        disabled={false}
        onTitleChange={vi.fn()}
        onPriceChange={vi.fn()}
        onDescriptionChange={vi.fn()}
        onTermsChange={vi.fn()}
      />,
    );
    const field = screen.getByRole<HTMLInputElement>('textbox', { name });
    expect(field).toBe(screen.getByLabelText(name));
    expect(field.inputMode).toBe('numeric');
    expect(field.value).toBe('125 000');
    if (deal === 'long_rent') {
      expect(
        field.closest('[data-required-card]')?.querySelector('strong')
          ?.textContent,
      ).toBe(label);
    } else expect(field.closest('label')?.textContent).toBe(label);
    expect(
      field.closest('label')?.querySelectorAll('[data-unit="₽"]'),
    ).toHaveLength(1);
  },
);

test.each([
  ['long_rent', 'commercial', 'commercialLeaseType', 'Вид аренды'],
  ['sale', 'apartment', 'saleType', 'Тип продажи'],
  ['short_rent', 'room', 'minimumNights', 'Минимум ночей'],
  ['short_rent', 'house', 'guestCapacity', 'Максимум гостей'],
] as const)(
  'new %s %s terms wait for blur before flagging %s',
  (deal, category, key, label) => {
    const warning = 'Заполните поле «' + label + '»';
    render(
      <ListingOfferFields
        sapphire
        section="price"
        deal={deal}
        category={category}
        attributes={{ area: 54 }}
        price="50000"
        title="Объявление"
        description="Описание объекта."
        terms={{}}
        issues={{ [key]: warning }}
        dirty
        disabled={false}
        onTitleChange={vi.fn()}
        onPriceChange={vi.fn()}
        onDescriptionChange={vi.fn()}
        onTermsChange={vi.fn()}
      />,
    );
    const field = screen.getByLabelText(label);
    expect(field.getAttribute('aria-required')).toBe('true');
    fireEvent.blur(screen.getByLabelText(/^Цена, ₽/));
    expect(field.hasAttribute('aria-invalid')).toBe(false);
    expect(screen.queryByText(warning)).toBeNull();
    fireEvent.blur(field);
    expect(field.getAttribute('aria-invalid')).toBe('true');
    expect(screen.getByText(warning).id).toBe(
      field.getAttribute('aria-describedby'),
    );
  },
);

test('Sapphire uses the live sale price and total area for its unit price', () => {
  const view = (price: string, area: unknown, deal = 'sale') => (
    <ListingOfferFields
      sapphire
      section="price"
      category="apartment"
      deal={deal}
      attributes={{ area, living_area: 20 }}
      price={price}
      title=""
      description=""
      terms={{}}
      dirty={false}
      disabled={false}
      onTitleChange={vi.fn()}
      onPriceChange={vi.fn()}
      onDescriptionChange={vi.fn()}
      onTermsChange={vi.fn()}
    />
  );
  const { rerender } = render(view('9700000', '48.5'));
  expect(screen.getByText('200 000 ₽/м²')).toBeTruthy();
  rerender(view('4850000', 48.5));
  expect(screen.getByText('100 000 ₽/м²')).toBeTruthy();
  rerender(view('4850000', 0));
  expect(screen.queryByText(/₽\/м²/)).toBeNull();
  rerender(view('50000', 48.5, 'long_rent'));
  expect(screen.getByText('1 031 ₽/м²')).toBeTruthy();
});

test('short rental fields show daily pricing and delegate changes and reset', () => {
  const onPriceChange = vi.fn();
  const onReset = vi.fn();
  render(
    <ListingOfferFields
      deal="short_rent"
      title="Квартира"
      price="5000"
      description="  Текст  "
      terms={{}}
      dirty
      disabled={false}
      onTitleChange={vi.fn()}
      onPriceChange={onPriceChange}
      onDescriptionChange={vi.fn()}
      onTermsChange={vi.fn()}
      onReset={onReset}
    />,
  );
  fireEvent.change(screen.getByLabelText('Цена, ₽ за сутки'), {
    target: { value: '5500' },
  });
  expect(onPriceChange).toHaveBeenCalledWith('5500');
  expect(screen.getByText(/Символов в описании: 5/)).toBeTruthy();
  expect(screen.getByRole('textbox', { name: 'Описание' })).toHaveProperty(
    'maxLength',
    3000,
  );
  expect(screen.getByText(/9 \/ 3 000/)).toBeTruthy();
  fireEvent.click(
    screen.getByRole('button', { name: 'Отменить несохранённые изменения' }),
  );
  expect(onReset).toHaveBeenCalledOnce();
});

test('a blank title never blocks the description step or its generation action', () => {
  const missing = 'Добавьте описание от 15 символов.';
  render(
    <ListingOfferFields
      listingId="draft"
      category="apartment"
      address="Москва, улица 1"
      attributes={{ area: 48, kitchen_area: 10, rooms: 2, floor: 2, floors: 5 }}
      deal="sale"
      title=""
      price=""
      description=""
      terms={{}}
      section="description"
      issues={{ ...offerIssues('', 0), description: missing }}
      dirty={false}
      disabled={false}
      onTitleChange={vi.fn()}
      onPriceChange={vi.fn()}
      onDescriptionChange={vi.fn()}
      onTermsChange={vi.fn()}
    />,
  );
  const field = screen.getByLabelText<HTMLInputElement>('Название');
  expect(field.required).toBe(false);
  expect(field.hasAttribute('aria-invalid')).toBe(false);
  fireEvent.blur(field);
  expect(field.hasAttribute('aria-invalid')).toBe(false);
  expect(screen.getByText('Необязательно').id).toBe(
    field.getAttribute('aria-describedby'),
  );
  expect(screen.getByRole('alert').textContent).toBe(missing);
  expect(
    screen.getByRole('button', { name: 'Сгенерировать описание' }),
  ).toHaveProperty('disabled', false);
  expect(offerIssues('  ', 120000)).toEqual({});
  expect(offerIssues('К', 120000).title).toBeTruthy();
  expect(offerIssues('а'.repeat(201), 120000).title).toBeTruthy();
});
