import { afterEach, expect, test, vi } from 'vitest';
import { cleanup, fireEvent, render, waitFor } from '@testing-library/react';
import {
  cleanListingAttributes,
  cleanListingTerms,
  commercialListingTypes,
  isListingScenario,
  listingRequiredFields,
  usesFlatMeasurements,
} from '@raui/types/product';
import { attributeLabels } from '../lib/labels';
import {
  attributeIssues,
  offerIssues,
  termsIssues,
  usesApartmentSteps,
} from '../lib/listing-form-validation';
import {
  dealAttributeFields,
  listingAttributeFields,
} from '../lib/listing-attribute-fields';
import { composeCopy } from '../lib/listing-description';
import {
  commissionIssue,
  displayPartnerCommission,
} from '../lib/partner-commission';
import { commercialRate } from '../lib/rental-facts';
import { api, money } from '../lib/client';
import ListingPropertyFields, {
  type PropertyField,
} from './listing-property-fields';
import NewListing from './new-listing';
import { readLocalListingDrafts } from '../lib/local-listing-draft';
import OwnerListings from './owner-listings';
import ListingOfferFields from './listing-offer-fields';

vi.mock('../lib/client', async (original) => ({
  ...(await original<typeof import('../lib/client')>()),
  api: vi.fn(),
}));
vi.mock('../lib/contact-settings', async (original) => ({
  ...(await original<typeof import('../lib/contact-settings')>()),
  getListingContactSettings: vi.fn(async () => ({
    mode: 'messages',
    phones: [],
    selectedPhoneIds: [],
    canEdit: true,
  })),
}));
vi.mock('../lib/metrika', () => ({ recordStatisticsGoal: vi.fn() }));

afterEach(() => {
  cleanup();
  sessionStorage.clear();
  localStorage.clear();
  vi.clearAllMocks();
});

const commerce = [
  'Офис',
  'Коворкинг',
  'Склад',
  'Торговая площадь',
  'Помещение свободного назначения',
  'Здание',
  'Производство',
  'Коммерческая земля',
  'Готовый бизнес',
  'Общепит',
  'Гостиница',
  'Стрит-ритейл',
  'Помещение в БЦ',
];
const parking = ['garage', 'box', 'parking_space'];
const saleRent = ['sale', 'long_rent'];
const deals = [...saleRent, 'short_rent'];
const pairs = (category: string, modes: string[], type = '') =>
  modes.map((deal) => ({ category, deal, type }));
// Order matches QA_TASKS F01…F51, including the general apartment sale rule.
const cases = [
  ...pairs('apartment', deals),
  ...pairs('secondary', ['sale']),
  ...pairs('new_build', ['sale']),
  ...['room', 'aparthotel', 'house', 'townhouse'].flatMap((c) =>
    pairs(c, deals),
  ),
  ...pairs('land', saleRent),
  ...commerce.flatMap((t) => pairs('commercial', saleRent, t)),
  ...parking.flatMap((t) => pairs('parking', saleRent, t)),
].map((s, i) => ({ ...s, id: 'F' + String(i + 1).padStart(2, '0') }));
type Scenario = (typeof cases)[number];

const field = (
  code: string,
  kind: PropertyField['kind'] = 'number',
  options: string[] = [],
): PropertyField => ({
  code,
  kind,
  name: attributeLabels[code] ?? code,
  required: false,
  options,
});
// Simulated catalogue only. All visibility and validation logic is the application's.
const catalog = [
  ...[
    'area',
    'room_area',
    'rooms',
    'rooms_in_apartment',
    'rooms_for_rent',
    'floor',
    'floors',
    'land_area',
    'kitchen_area',
    'living_area',
    'bathroom_area',
    'ceiling_height',
    'building_year',
    'commercial_hotel_rooms',
    'commercial_workplaces',
    'commercial_power_kw',
    'country_bedroom_count',
    'new_build_completion_year',
  ].map((code) => field(code)),
  ...[
    'elevator',
    'mortgage',
    'heating',
    'automatic_gates',
    'commercial_loading',
    'commercial_has_cafe',
    'parking_inspection_pit',
    'ventilation',
    'security',
    'accessible_building_entrance',
  ].map((code) => field(code, 'boolean')),
  field('commercial_property_type', 'enum', commerce),
  field('commercial_building_use', 'enum', [
    'business_center',
    'office_building',
  ]),
  field('commercial_business_kind', 'string'),
  field('parking_unit_type', 'enum', parking),
  field('parking_facility_type', 'enum', ['underground', 'ground']),
  field('land_category', 'enum', ['settlement', 'agricultural']),
  field('land_status', 'enum', ['ИЖС', 'ЛПХ']),
  field('land_access', 'enum', ['asphalt', 'gravel']),
  field('land_shape', 'enum', ['rectangular', 'irregular']),
];

function setup({ category, deal, type }: Scenario) {
  const values = cleanListingAttributes(deal, category, {
    area: 48,
    rooms: 2,
    floor: 3,
    floors: 7,
    room_area: 16,
    rooms_in_apartment: 3,
    land_area: 600,
    land_status: 'ИЖС',
    land_category: 'settlement',
    ...(category === 'commercial'
      ? {
          commercial_property_type: type,
          commercial_building_use: 'business_center',
        }
      : {}),
    ...(category === 'parking'
      ? { parking_unit_type: type, parking_facility_type: 'underground' }
      : {}),
  });
  const fields = listingAttributeFields(
    category,
    dealAttributeFields(catalog, deal),
    values.commercial_property_type,
    values,
    deal,
  );
  return { values, fields };
}
const compact = (value: string | null | undefined) =>
  value?.replaceAll(/\s/g, '') ?? '';
const events = (id: string, part: string, metrics: Record<string, unknown>) => {
  if (process.env.RAUI_FIELD_AUDIT === '1')
    console.log('RAUI_FIELD ' + JSON.stringify({ id, part, ...metrics }));
};

test('03 — exact 51 approved combinations and prohibited branches', () => {
  expect(cases).toHaveLength(51);
  expect(
    new Set(cases.map((s) => [s.category, s.deal, s.type].join(':'))).size,
  ).toBe(51);
  expect(commercialListingTypes).toEqual(commerce);
  for (const cat of ['commercial', 'land', 'parking'])
    expect(isListingScenario('short_rent', cat)).toBe(false);
  for (const cat of ['secondary', 'new_build'])
    for (const mode of ['long_rent', 'short_rent'])
      expect(isListingScenario(mode, cat)).toBe(false);
});

test.each(cases)(
  '$id 03/07/08 — $category $type $deal, generation and filtering',
  (s) => {
    const { category, deal, type } = s;
    expect(isListingScenario(deal, category)).toBe(true);
    expect(usesApartmentSteps(deal, category)).toBe(true);
    const { values, fields } = setup(s);
    const sale = deal === 'sale',
      nightly = deal === 'short_rent';
    const required = listingRequiredFields(deal, category, values);
    expect(
      fields
        .filter((f) => f.required)
        .map((f) => f.code)
        .sort(),
    ).toEqual([...required].sort());
    expect(new Set(fields.map((f) => f.code)).size).toBe(fields.length);
    const terms = cleanListingTerms(deal, category, {
      saleType: 'direct',
      ownerCount: '2',
      ownershipPeriod: '3',
      minorOwners: false,
      negotiable: true,
      deposit: 0,
      prepayment: 'one_month',
      utilitiesIncluded: true,
      longRentDuration: 'year_or_longer',
      commercialLeaseType: 'direct',
      minimumNights: 2,
      guestCapacity: 3,
      checkInTime: '14:30',
      checkOutTime: '11:00',
    });
    for (const [key, expected] of [
      ['deposit', !sale],
      ['negotiable', sale],
      ['minimumNights', nightly],
      ['guestCapacity', nightly],
      ['checkInTime', nightly],
      ['checkOutTime', nightly],
      ['longRentDuration', deal === 'long_rent'],
      [
        'commercialLeaseType',
        deal === 'long_rent' && category === 'commercial',
      ],
    ] as const)
      expect(key in terms, key).toBe(expected);
    for (const key of sale
      ? ['prepayment', 'utilitiesIncluded']
      : ['saleType', 'ownerCount', 'ownershipPeriod', 'minorOwners'])
      expect(terms).not.toHaveProperty(key);
    if (!sale)
      expect(
        cleanListingAttributes(deal, category, { ...values, mortgage: true }),
      ).not.toHaveProperty('mortgage');
    if (category === 'commercial') {
      expect(values.commercial_property_type).toBe(type);
      const extra = cleanListingAttributes(deal, category, {
        ...values,
        commercial_loading: true,
        commercial_hotel_rooms: 9,
        commercial_business_kind: 'Студия',
      });
      expect('commercial_loading' in extra).toBe(
        ['Склад', 'Производство'].includes(type),
      );
      expect('commercial_hotel_rooms' in extra).toBe(type === 'Гостиница');
      expect('commercial_business_kind' in extra).toBe(
        type === 'Готовый бизнес',
      );
    }
    if (category === 'parking') {
      expect(values.parking_unit_type).toBe(type);
      expect('parking_facility_type' in values).toBe(type !== 'garage');
    }
    const copy = composeCopy({
      title: '',
      deal,
      category,
      price: '96000',
      address: 'Казань, ул. Тестовая, д. 1',
      attributes: values,
    });
    expect(
      copy.text.startsWith(
        sale ? 'Продаётся ' : nightly ? 'Сдаётся посуточно ' : 'Сдаётся ',
      ),
    ).toBe(true);
    expect(copy.text.includes('посуточно')).toBe(nightly);
    expect(compact(copy.text)).toContain(
      '96000₽' + (sale ? '' : nightly ? 'всутки' : 'вмесяц'),
    );
    expect(copy.title.length).toBeGreaterThan(2);
  },
);

test.each(cases)(
  '$id 05/13 — $category $type $deal, boundaries, prices and commissions',
  (s) => {
    const { category, deal, type } = s;
    const { values, fields } = setup(s);
    const check = (patch: Record<string, unknown>) =>
      attributeIssues(
        fields,
        { ...values, ...patch },
        type === 'Коммерческая земля',
      );
    for (const area of ['', 0, -1, 'abc', NaN, Infinity])
      expect(check({ area })).toHaveProperty('area');
    expect(check({ area: 48.125 })).not.toHaveProperty('area');
    if (
      fields.some((f) => f.code === 'floor') &&
      fields.some((f) => f.code === 'floors')
    ) {
      for (const floor of [-1, 0, 7])
        expect(check({ floor })).not.toHaveProperty('floor');
      for (const floor of [8, 1.5, Number.MAX_SAFE_INTEGER + 1])
        expect(check({ floor })).toHaveProperty('floor');
      for (const floors of [0, -1, 1.5, Number.MAX_SAFE_INTEGER + 1])
        expect(check({ floors })).toHaveProperty('floors');
    }
    if (usesFlatMeasurements(category)) {
      expect(check({ rooms: 0 })).not.toHaveProperty('rooms');
      expect(check({ rooms: 7 })).not.toHaveProperty('rooms');
      for (const rooms of ['', -1, 2.5])
        expect(check({ rooms })).toHaveProperty('rooms');
      expect(check({ kitchen_area: 49 })).toHaveProperty('kitchen_area');
    }
    if (deal === 'short_rent') {
      for (const [key, max] of [
        ['minimumNights', 365],
        ['guestCapacity', 9999],
      ] as const) {
        const validate = (value: unknown) =>
          termsIssues(
            deal,
            { minimumNights: 1, guestCapacity: 1, [key]: value },
            {},
            true,
            category,
          );
        for (const value of [undefined, 0, -1, max + 1, 1.5])
          expect(validate(value)).toHaveProperty(key);
        for (const value of [1, max])
          expect(validate(value)).not.toHaveProperty(key);
      }
    }
    for (const price of [0, -1, 1.111, 100_000_000_000_000, Infinity])
      expect(offerIssues('', price)).toHaveProperty('price');
    for (const price of [0.01, 96000, 99_999_999_999_999])
      expect(offerIssues('', price)).not.toHaveProperty('price');
    expect(compact(money(96000))).toBe('96000₽');
    expect(money(96000)).toMatch(/^96\s000\s₽$/);
    if (deal === 'sale') {
      expect(displayPartnerCommission('percent', 12.5, 96000)).toMatch(
        /12\s000\s₽$/,
      );
      expect(commissionIssue('percent', 101)).toBeTruthy();
      expect(commissionIssue('percent', 100)).toBeUndefined();
    } else if (deal === 'long_rent') {
      expect(
        termsIssues(
          deal,
          { commissionMode: 'percent', commission: 101 },
          {},
          true,
          category,
        ),
      ).toHaveProperty('commission');
      expect(
        termsIssues(
          deal,
          { commissionMode: 'percent', commission: 100 },
          {},
          true,
          category,
        ),
      ).not.toHaveProperty('commission');
      if (category === 'commercial')
        expect(commercialRate(96000, 48)).toBe(2000);
    }
  },
);

test.each(cases)(
  '$id 04/11 — $category $type $deal, characteristics DOM',
  (s) => {
    const { category, deal, id } = s;
    const { values, fields } = setup(s);
    function panel(
      answers: Record<string, unknown>,
      onChange: (code: string, value: string) => void,
    ) {
      return (
        <ListingPropertyFields
          sapphire
          apartmentSteps={usesApartmentSteps(deal, category)}
          category={category}
          deal={deal}
          commercialType={values.commercial_property_type}
          propertyFields={fields.filter(
            (f) => f.code !== 'commercial_property_type',
          )}
          attributes={answers}
          dirty={false}
          disabled={false}
          onFieldChange={onChange}
        />
      );
    }
    const callback = vi.fn();
    const answers: Record<string, unknown> = { ...values, rooms: '' };
    const { container, rerender } = render(panel(answers, callback));
    const controls = [
      ...container.querySelectorAll<HTMLInputElement | HTMLSelectElement>(
        'input[name]:enabled:not([type="hidden"]),select[name]:enabled',
      ),
    ].filter((e) => !e.closest('[hidden]'));
    // A radio group has one selected value. A second group with repeated values or an additional text control is a duplicate.
    const names = controls.map((e) => e.name);
    const duplicates = [...new Set(names)].filter((name) => {
      const matching = controls.filter((el) => el.name === name);
      return (
        matching.length > 1 &&
        (!matching.every((el) => el.type === 'radio') ||
          new Set(matching.map((el) => el.value)).size !== matching.length)
      );
    });
    const group = container.querySelector(
      '[aria-label="Быстрый выбор количества комнат"]',
    );
    const required = fields
      .filter((f) => f.required && f.code !== 'commercial_property_type')
      .map((f) => f.code);
    const missing = required.filter(
      (name) => !names.includes(name) && !(name === 'rooms' && group),
    );
    const hidden = controls
      .filter(
        (e) => required.includes(e.name) && e.closest('details:not([open])'),
      )
      .map((e) => e.name);
    const optional = [
      ...container.querySelectorAll('details[data-section]'),
    ].filter((el) => !el.closest('[hidden]'));
    const roomInput = () =>
      container.querySelector<HTMLInputElement>(
        'input[name="rooms"]:not([type="hidden"])',
      );
    const card = container.querySelector(
      '[data-required-card="characteristics"]',
    );
    events(id, 'fields', {
      duplicates,
      missing,
      hidden,
      required,
      coreIcon: !!card?.querySelector('h4 svg'),
      starCount: container.querySelectorAll('[data-required-mark]').length,
      sections: optional.length,
      open: optional.filter((e) => e.hasAttribute('open')).length,
      counters: optional.filter((e) => e.querySelector('summary [data-filled]'))
        .length,
      sectionIcons: optional.filter((e) => e.querySelector('summary svg'))
        .length,
      rooms: group ? 'chips' : roomInput() ? 'direct' : 'other',
    });
    expect(duplicates).toEqual([]);
    if (required.length) {
      expect(card?.querySelector('h4 svg')).toBeTruthy();
      expect(
        card?.querySelector('[aria-label="Обязательно"]')?.textContent,
      ).toBe('*');
    }
    if (required.includes('rooms')) expect(group).toBeTruthy();
    for (const section of optional) {
      const indicator = section.querySelector('summary [data-filled]');
      expect(indicator?.textContent).toMatch(/^\d+\s*\/\s*\d+$/);
      expect(section.querySelector('summary svg')).toBeTruthy();
    }
    expect(hidden).toEqual([]);
    expect(missing).toEqual([]);
    if (group) {
      const choices = [...group.querySelectorAll('button')];
      const hasStudio = usesFlatMeasurements(category);
      expect(choices.map((e) => e.textContent)).toEqual([
        ...(hasStudio ? ['Студия'] : []),
        '1',
        '2',
        '3',
        '4',
        '5',
        '6+',
      ]);
      expect(roomInput()).toBeNull();
      if (hasStudio) {
        fireEvent.click(choices[0]!);
        expect(callback).toHaveBeenLastCalledWith('rooms', '0');
        rerender(panel({ ...answers, rooms: '0' }, callback));
        expect(roomInput()).toBeNull();
      }
      fireEvent.click(choices.at(-1)!);
      expect(callback).toHaveBeenLastCalledWith('rooms', '6');
      rerender(panel({ ...answers, rooms: '6' }, callback));
      expect(roomInput()?.min).toBe('6');
      fireEvent.change(roomInput()!, { target: { value: '7' } });
      expect(callback).toHaveBeenLastCalledWith('rooms', '7');
      rerender(panel({ ...answers, rooms: '7' }, callback));
      fireEvent.click(choices.find((b) => b.textContent === '2')!);
      rerender(panel({ ...answers, rooms: '2' }, callback));
      expect(roomInput()).toBeNull();
    }
  },
);

function checkRequiredCards(priceBox: HTMLElement) {
  expect(priceBox.querySelector('input[name="price"]')).toBeTruthy();
  for (const field of priceBox.querySelectorAll(
    'input[name="price"],textarea, [aria-required="true"],button[name="utilitiesIncluded"],[name="minimumNights"],[name="guestCapacity"]',
  )) {
    const card = field.closest('[data-required-card]');
    expect(
      card?.querySelector('svg'),
      field.getAttribute('name') ?? 'required',
    ).toBeTruthy();
    expect(card?.querySelector('[aria-label="Обязательно"]')?.textContent).toBe(
      '*',
    );
    expect(field.closest('details:not([open])')).toBeNull();
  }
}

test.each(cases)(
  '$id 11 — $category $type $deal, visible mandatory cards in the owner editor',
  (s) => {
    const { category, deal } = s;
    const { values } = setup(s);
    const { container } = render(
      <ListingOfferFields
        ownerEditor
        showActions={false}
        category={category}
        deal={deal}
        title=""
        description=""
        price="96000"
        terms={{}}
        attributes={values}
        disabled={false}
        dirty={false}
        onTitleChange={vi.fn()}
        onPriceChange={vi.fn()}
        onDescriptionChange={vi.fn()}
        onTermsChange={vi.fn()}
      />,
    );
    expect(container.querySelector('textarea')).toBeTruthy();
    checkRequiredCards(container);
  },
);

const listingId = '11111111-1111-4111-8111-111111111111';
test.each(cases)(
  '$id 07/10/11/13 — $category $type $deal, actual draft price step DOM',
  async (s) => {
    const { values } = setup(s);
    const { category, deal, id } = s;
    const terms = cleanListingTerms(deal, category, {
      saleType: 'direct',
      deposit: 30000,
      utilitiesIncluded: true,
      commissionMode: 'percent',
      commission: 10,
      minimumNights: 2,
      guestCapacity: 3,
      checkInTime: '14:30',
      checkOutTime: '11:00',
    });
    const listing = {
      id: listingId,
      property_id: 'test-property',
      deal_type: deal,
      price: '96000.00',
      version: 3,
      status: 'draft',
      title: 'Тестовый объект',
      description: 'Объявление только для локального теста.',
      terms,
    };
    const writes: string[] = [];
    vi.mocked(api).mockImplementation(async (path, method) => {
      if (method && method !== 'GET') writes.push(method + ' ' + path);
      if (path === 'v1/auth/me')
        return {
          role: 'agent',
          email_verified_at: 'now',
          phone_verified_at: 'now',
          registration_approval_state: 'approved',
        };
      if (path === 'v1/account/publication-quota')
        return { applies: true, limit: 10, publishedObjects: 0, remaining: 10 };
      if (path === 'v1/listings/' + listingId) return listing;
      if (path === 'v1/properties/test-property')
        return {
          id: 'test-property',
          version: 1,
          category_code: category,
          attributes: values,
        };
      if (path === 'v1/categories/' + category + '/attributes') return catalog;
      if (path.startsWith('v1/listings?limit=')) return [listing];
      if (path.startsWith('v1/media/listing/'))
        return Array.from({ length: 5 }, (_, i) => ({
          id: 'photo-' + i,
          state: 'ready',
          kind: 'photo',
        }));
      return [];
    });
    sessionStorage.setItem('raui:listing-stage:' + listingId, 'price');
    const { container } = render(
      <OwnerListings creationOnly initialListingId={listingId} />,
    );
    await waitFor(
      () =>
        expect(
          !!container.querySelector(
            '[data-listing-section="price"] input[name="price"]',
          ),
        ).toBe(true),
      { timeout: 1800 },
    );
    const priceBox = container.querySelector<HTMLElement>(
      '[data-listing-section="price"]',
    )!;
    const price = priceBox.querySelector<HTMLInputElement>(
      'input[name="price"]',
    )!;
    const bar = [
      ...container.querySelectorAll<HTMLElement>(
        '[data-listing-section="preview"]',
      ),
    ].filter((el) => !el.closest('[hidden]'));
    const inside = [
      ...priceBox
        .closest('form')!
        .querySelectorAll<HTMLButtonElement>('button'),
    ]
      .filter((el) => !el.closest('[hidden]') && el.type === 'submit')
      .map((e) => e.textContent);
    const text = compact(priceBox.textContent);
    const names = [
      ...priceBox.querySelectorAll<HTMLInputElement | HTMLSelectElement>(
        'input[name],select[name]',
      ),
    ]
      .filter((el) => !el.closest('[hidden]') && el.type !== 'hidden')
      .map((el) => el.name);
    const forbidden = names.filter((name) =>
      (deal === 'sale'
        ? [
            'deposit',
            'prepayment',
            'utilitiesIncluded',
            'minimumNights',
            'guestCapacity',
          ]
        : ['saleType', 'ownershipPeriod', 'ownerCount', 'mortgage']
      ).includes(name),
    );
    const bars = bar.map((el) =>
      [...el.querySelectorAll('button')]
        .filter((b) => !b.closest('[hidden]'))
        .map((b) => b.textContent),
    );
    events(id, 'price', {
      inside,
      bars,
      forbidden,
      price: price.value,
      perMetre: text.includes('₽/м²'),
      priceIcon: !!priceBox.querySelector('[data-required-card] svg'),
      priceStar: !!price
        .closest('[data-required-card]')
        ?.querySelector('[aria-label="Обязательно"]'),
      rate: priceBox.querySelector<HTMLInputElement>(
        'input[name="commercialRatePerMetre"]',
      )?.value,
      fields: names,
      commission: text.includes('9600₽'),
    });
    expect(writes).toEqual([]);
    checkRequiredCards(priceBox);
    expect(bar.length).toBe(1);
    expect(bar[0]?.hasAttribute('data-price-actions')).toBe(true);
    expect(bars).toEqual([['Сохранить', 'Предпросмотр']]);
    expect(inside).toEqual([]);
    expect(
      bar[0]?.querySelector<HTMLButtonElement>('[value="save-step"]')?.form,
    ).toBe(price.form);
    expect(
      container.querySelectorAll('button[value="back-to-description"]'),
    ).toHaveLength(1);
    expect(forbidden).toEqual([]);
    if (deal === 'short_rent') {
      for (const key of [
        'minimumNights',
        'guestCapacity',
        'checkInTime',
        'checkOutTime',
      ])
        expect(names).toContain(key);
    } else expect(text.includes('9600₽')).toBe(true);
    if (category === 'commercial' && deal === 'long_rent')
      expect(
        priceBox.querySelector<HTMLInputElement>(
          'input[name="commercialRatePerMetre"]',
        )?.value,
      ).toMatch(/^2\s000$/);
    expect(price.value).toMatch(/^96\s000$/);
    expect(priceBox.querySelectorAll('input[name="price"]')).toHaveLength(1);
    if (deal === 'sale' || (category === 'apartment' && deal === 'long_rent'))
      expect(text.includes(category === 'room' ? '6000₽/м²' : '2000₽/м²')).toBe(
        true,
      );
  },
);

test.each(cases)(
  '$id 08 — $category $type $deal, switching deal clears local draft offer',
  async (s) => {
    const { category, deal, id } = s;
    const { values } = setup(s);
    const oldTerms =
      deal === 'sale'
        ? { negotiable: true }
        : deal === 'short_rent'
          ? { deposit: 12000, minimumNights: 2, guestCapacity: 3 }
          : { deposit: 30000 };
    const oldForm = {
      step: 0,
      deal,
      category,
      organizationId: '',
      region: 'moscow',
      locality: 'Москва',
      address: 'Москва, ул. Тестовая, д. 1',
      longitude: '37.6',
      latitude: '55.7',
      title: 'Прежний заголовок',
      price: '96000',
      terms: oldTerms,
      attributes: Object.fromEntries(
        Object.entries(values).map(([k, v]) => [k, String(v)]),
      ),
    };
    const record = { id: listingId, version: 2, form: oldForm };
    const catalogs = [...new Set(cases.map((row) => row.category))].map(
      (code) => ({ code, name: code }),
    );
    const writes: string[] = [];
    vi.mocked(api).mockImplementation(async (path, method) => {
      if (method && method !== 'GET') writes.push(method + ' ' + path);
      if (path === 'v1/categories') return catalogs;
      if (path.startsWith('v1/categories/') && path.endsWith('/attributes'))
        return catalog;
      if (path.startsWith('v1/account/listing-drafts/page?'))
        return { items: [], next: null };
      if (path === 'v1/account/listing-drafts/' + listingId) return record;
      return [];
    });
    const actor = 'synthetic-' + id;
    const view = render(
      <NewListing
        standalone
        accountUserId={actor}
        initialDraftId={listingId}
        onCreated={vi.fn()}
      />,
    );
    const button = (name: string) =>
      [...view.container.querySelectorAll('button')].find(
        (el) =>
          (el.getAttribute('aria-label') ?? el.textContent?.trim()) === name &&
          !el.closest('[hidden]'),
      );
    await waitFor(() => expect(!!button('Изменить сделку')).toBe(true), {
      timeout: 1000,
    });
    const selection = button('Изменить сделку')!.closest(
      '[data-required-card]',
    );
    expect(selection?.querySelector('svg')).toBeTruthy();
    expect(
      selection?.querySelector('[aria-label="Обязательно"]')?.textContent,
    ).toBe('*');
    fireEvent.click(button('Изменить сделку')!);
    if (deal === 'sale') {
      fireEvent.click(button('Сдать')!);
      fireEvent.click(button('Сдать надолго')!);
    } else fireEvent.click(button('Продать')!);
    const next = readLocalListingDrafts(actor);
    expect(next.length).toBe(1);
    expect(next[0]?.id).toBe(listingId);
    expect(next[0]?.form).toMatchObject({
      deal: deal === 'sale' ? 'long_rent' : 'sale',
      address: oldForm.address,
      category: '',
      terms: {},
      attributes: {},
      price: '',
      title: '',
    });
    expect(next[0]?.form).not.toHaveProperty('description');
    expect(writes).toEqual([]);
  },
);
