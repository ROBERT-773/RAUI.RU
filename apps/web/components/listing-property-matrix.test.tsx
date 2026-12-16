import { cleanup, render, within } from '@testing-library/react';
import { afterEach, expect, test } from 'vitest';
import { attributeLabels } from '../lib/labels';
import {
  commercialLand,
  dealAttributeFields,
  listingAttributeFields,
} from '../lib/listing-attribute-fields';
import { usesApartmentSteps } from '../lib/listing-form-validation';
import ListingPropertyFields, {
  type PropertyField,
} from './listing-property-fields';

afterEach(cleanup);

function field(
  code: string,
  kind: PropertyField['kind'] = 'number',
  options: string[] = [],
): PropertyField {
  return {
    code,
    kind,
    options,
    name: attributeLabels[code] ?? code,
    required: code === 'area',
  };
}

// The old catalog exposes common building fields even for land and parking.
// Include type-specific fields together so a stale definition cannot reappear.
const definitions = [
  ...[
    'area',
    'floor',
    'floors',
    'rooms',
    'living_area',
    'bathroom_area',
    'room_area',
    'rooms_in_apartment',
    'rooms_for_rent',
    'land_area',
    'country_bedroom_count',
    'new_build_completion_year',
  ].map((code) => field(code)),
  ...[
    'elevator',
    'loggia',
    'mortgage',
    'ventilation',
    'automatic_gates',
    'commercial_has_cafe',
    'accessible_building_entrance',
    'accessibility_lift_platform',
  ].map((code) => field(code, 'boolean')),
  field('entrance_door_width', 'enum', ['cm_65_69', 'cm_80_plus']),
  field('land_category', 'enum', ['settlement', 'agricultural']),
  field('land_status', 'enum', ['ИЖС', 'ЛПХ', 'Садоводство']),
  field('land_access', 'enum', ['asphalt', 'gravel']),
  field('land_shape', 'enum', ['rectangular', 'irregular']),
  field('parking_unit_type', 'enum', ['garage', 'parking_space', 'box']),
  field('parking_facility_type', 'enum', [
    'ground',
    'multilevel',
    'underground',
  ]),
  field('parking', 'string'),
];

const flat = [
  'floor',
  'floors',
  'rooms',
  'living_area',
  'bathroom_area',
  'elevator',
  'loggia',
  'parking',
];
const access = [
  'accessible_building_entrance',
  'accessibility_lift_platform',
  'entrance_door_width',
];
const house = [
  'floors',
  'rooms',
  'living_area',
  'bathroom_area',
  'parking',
  'land_area',
  'country_bedroom_count',
  'land_status',
];
const room = [
  'floor',
  'floors',
  'room_area',
  'rooms_in_apartment',
  'elevator',
  'loggia',
  'parking',
];
const parking = [
  'floor',
  'floors',
  'elevator',
  'parking_unit_type',
  'parking_facility_type',
  'ventilation',
];
const office = [
  'floor',
  'floors',
  'elevator',
  'parking',
  'commercial_has_cafe',
];

test.each([
  { category: 'apartment', deal: 'long_rent', expected: [...flat, ...access] },
  { category: 'apartment', deal: 'short_rent', expected: [...flat, ...access] },
  { category: 'secondary', deal: 'sale', expected: [...flat, ...access] },
  {
    category: 'new_build',
    deal: 'sale',
    expected: [...flat, ...access, 'new_build_completion_year'],
  },
  { category: 'aparthotel', deal: 'long_rent', expected: flat },
  {
    category: 'room',
    deal: 'long_rent',
    expected: [...room, 'rooms_for_rent'],
  },
  { category: 'room', deal: 'sale', expected: room },
  { category: 'house', deal: 'sale', expected: house },
  { category: 'townhouse', deal: 'long_rent', expected: house },
  {
    category: 'land',
    deal: 'sale',
    expected: ['land_category', 'land_status', 'land_access', 'land_shape'],
  },
  { category: 'commercial', deal: 'long_rent', type: 'Офис', expected: office },
  {
    category: 'commercial',
    deal: 'sale',
    type: 'Склад',
    expected: [...office, 'automatic_gates'],
  },
  {
    category: 'commercial',
    deal: 'sale',
    type: commercialLand,
    expected: ['land_status', 'land_category', 'land_access', 'land_shape'],
  },
  {
    category: 'parking',
    deal: 'sale',
    type: 'garage',
    expected: parking.filter((code) => code !== 'parking_facility_type'),
  },
  {
    category: 'parking',
    deal: 'long_rent',
    type: 'parking_space',
    expected: parking,
  },
])(
  'Sapphire fields for $category / $deal / $type',
  ({ category, deal, type, expected }) => {
    const commercialType = category === 'commercial' ? type : undefined;
    const fields = listingAttributeFields(
      category,
      dealAttributeFields(definitions, deal),
      commercialType,
    );
    const { container } = render(
      <ListingPropertyFields
        sapphire
        apartmentSteps={usesApartmentSteps(deal, category)}
        category={category}
        deal={deal}
        attributes={category === 'parking' ? { parking_unit_type: type } : {}}
        commercialType={commercialType}
        propertyFields={fields}
        dirty={false}
        disabled={false}
        onFieldChange={() => {}}
      />,
    );
    const visible =
      'input[name]:not([type="hidden"]):enabled,select[name]:enabled';
    const controls = Array.from(
      container.querySelectorAll<HTMLInputElement | HTMLSelectElement>(visible),
    ).filter((control) => !control.closest('[hidden]'));
    const roomChoices = { name: 'Быстрый выбор количества комнат' };
    if (expected.includes('rooms')) {
      const group = within(container).getByRole('group', roomChoices);
      const options = within(group).getAllByRole('button');
      expect(options.map((option) => option.textContent)).toEqual([
        ...(['house', 'townhouse'].includes(category) ? [] : ['Студия']),
        '1',
        '2',
        '3',
        '4',
        '5',
        '6+',
      ]);
      for (const option of options)
        expect(option.getAttribute('aria-pressed')).toBe('false');
      expect(controls.some((control) => control.name === 'rooms')).toBe(false);
      const submitted = group.querySelectorAll<HTMLInputElement>(
        'input[type="hidden"][name="rooms"]:enabled',
      );
      expect(submitted).toHaveLength(1);
      controls.push(...submitted);
    } else {
      expect(within(container).queryByRole('group', roomChoices)).toBeNull();
    }
    const names = new Set(controls.map((control) => control.name));
    expect(names).toEqual(
      new Set(['area', ...expected, ...(deal === 'sale' ? ['mortgage'] : [])]),
    );
    for (const group of container.querySelectorAll('fieldset, details')) {
      if (group.closest('[hidden]')) continue;
      expect(
        controls.some((control) => group.contains(control)),
        group.querySelector('legend,summary')?.textContent ?? category,
      ).toBe(true);
    }
  },
);

test('land category and permitted use retain distinct values when editing', () => {
  const attributes = {
    land_category: 'settlement',
    land_status: 'Садоводство',
    land_access: 'asphalt',
    land_shape: 'rectangular',
  };
  const { container, getByRole } = render(
    <form>
      <ListingPropertyFields
        category="land"
        attributes={attributes}
        commercialType={undefined}
        propertyFields={definitions.filter(({ code }) => code in attributes)}
        dirty={false}
        disabled={false}
      />
    </form>,
  );
  getByRole('group', { name: 'Категория земли' });
  getByRole('group', { name: 'Разрешённое использование' });
  getByRole('radio', { name: 'Земли населённых пунктов', checked: true });
  getByRole('radio', { name: 'Садоводство (СНТ)', checked: true });
  expect(
    Object.fromEntries(new FormData(container.querySelector('form')!)),
  ).toEqual(attributes);
});

test('type-specific controls replace duplicate defaults without losing amenities', () => {
  function codes(category: string, fields: string[]) {
    return listingAttributeFields(
      category,
      fields.map((code) => field(code)),
    ).map(({ code }) => code);
  }
  const homes = [
    'land_area',
    'country_house_material',
    'floors',
    'heating',
    'water_supply',
    'sewerage',
    'gas_supply',
    'electricity',
    'garage_on_site',
    'parking',
  ];
  for (const category of ['house', 'townhouse']) {
    expect(codes(category, [...homes, 'building_type'])).toEqual(homes);
  }
  const land = ['water_supply', 'sewerage', 'electricity', 'gas_supply'];
  expect(codes('land', [...land, 'kitchen_area', 'garage_on_site'])).toEqual(
    land,
  );
  const garage = ['parking_unit_type', 'security', 'heating', 'ventilation'];
  expect(codes('parking', [...garage, 'rooms', 'kitchen_area'])).toEqual(
    garage,
  );
  const commercial = ['commercial_has_parking', 'commercial_finish'];
  expect(
    codes('commercial', [...commercial, 'renovation', 'parking', 'rooms']),
  ).toEqual(commercial);
});

test('country utilities ask one question and keep old answers, including false', () => {
  const detailed = [
    'country_gas_source',
    'country_heating_type',
    'country_indoor_bathroom',
  ];
  const legacy = ['gas_supply', 'heating', 'bathroom'];
  const fields = [...legacy, ...detailed].map((code) => field(code));
  for (const category of ['house', 'townhouse']) {
    const visible = (answers: Record<string, unknown>) =>
      listingAttributeFields(category, fields, undefined, answers).map(
        (f) => f.code,
      );
    expect(visible({})).toEqual(detailed);
    expect(
      visible({ gas_supply: false, heating: 'false', bathroom: 'В доме' }),
    ).toEqual(legacy);
    expect(
      visible({ gas_supply: true, country_gas_source: 'connected' }),
    ).toEqual(detailed);
  }
  expect(listingAttributeFields('land', fields).map((f) => f.code)).toEqual([
    'country_gas_source',
  ]);
});

test('collapsed site features keep checkbox data, show progress and reveal errors', () => {
  const props = {
    category: 'house',
    commercialType: undefined,
    propertyFields: [
      field('area'),
      field('gazebo', 'boolean'),
      field('swimming_pool', 'boolean'),
      field('water_supply', 'boolean'),
    ],
    attributes: { gazebo: 'true', swimming_pool: 'false' },
    sapphire: true,
    dirty: false,
    disabled: false,
    onFieldChange: () => {},
  };
  const { container, rerender } = render(
    <form>
      <ListingPropertyFields {...props} />
    </form>,
  );
  const site = container.querySelector<HTMLDetailsElement>(
    '[data-section="site"]',
  )!;
  expect(site.open).toBe(false);
  expect(site.querySelector('summary')?.textContent).toContain('1 / 2');
  expect(site.querySelectorAll('input[type="checkbox"]')).toHaveLength(2);
  expect(new FormData(container.querySelector('form')!).get('gazebo')).toBe(
    'true',
  );
  rerender(
    <form>
      <ListingPropertyFields
        {...props}
        issues={{ water_supply: 'Уточните подключение' }}
      />
    </form>,
  );
  expect(
    container.querySelector<HTMLDetailsElement>('[data-section="utilities"]')!
      .open,
  ).toBe(true);
});

test('old catalogs keep their fallback controls and required fields', () => {
  const fields = [field('rooms'), field('living_area'), field('parking')];
  expect(listingAttributeFields('room', fields)).toEqual(fields);
  expect(listingAttributeFields('parking', fields)).toEqual([fields[2]]);
  const required = [{ ...field('floor'), required: true }];
  expect(listingAttributeFields('house', required)).toEqual([]);
});

test('a saved house never submits stale apartment accessibility answers', () => {
  const fields = [
    field('area'),
    { ...field('accessible_unit_entrance', 'boolean'), required: true },
  ];
  expect(listingAttributeFields('house', fields)).toEqual([fields[0]]);
  const { container, queryByRole } = render(
    <form>
      <ListingPropertyFields
        category="house"
        attributes={{ area: 120, accessible_unit_entrance: true }}
        commercialType={undefined}
        propertyFields={fields}
        dirty={false}
        disabled={false}
      />
    </form>,
  );
  expect(queryByRole('group', { name: 'Доступная среда' })).toBeNull();
  expect(
    Object.fromEntries(new FormData(container.querySelector('form')!)),
  ).toEqual({ area: '120' });
});
