// The catalogue supplies labels, enum options and admin-defined fields. This
// module owns applicability and dependencies shared by the UI and the API.
export const LISTING_DESCRIPTION_LIMIT = 3000;
export const listingModes = ['sale', 'long_rent', 'short_rent'] as const;
export const listingCategories = [
  'apartment',
  'secondary',
  'new_build',
  'room',
  'aparthotel',
  'house',
  'townhouse',
  'land',
  'commercial',
  'parking',
] as const;
export const commercialListingTypes = [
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
] as const;
type Answers = Readonly<Record<string, unknown>>;
const has = (list: readonly string[], value: string) => list.includes(value);
const flat = (category: string) =>
  has(['apartment', 'secondary', 'new_build'], category);
const house = (category: string) =>
  category === 'house' || category === 'townhouse';
const residential = (category: string) =>
  flat(category) ||
  house(category) ||
  category === 'aparthotel' ||
  category === 'room';
export function isListingScenario(
  deal?: string | null,
  category?: string | null,
): boolean {
  if (
    !deal ||
    !category ||
    !has(listingModes, deal) ||
    !has(listingCategories, category)
  )
    return false;
  if (deal !== 'sale' && has(['secondary', 'new_build'], category))
    return false;
  return deal !== 'short_rent' || residential(category);
}
export const usesFlatMeasurements = (category: string) =>
  flat(category) || category === 'aparthotel';
// Catalog migration 030 also governs XML imports. Relax only the manual form,
// without mutating the shared definition or creating an artificial zero.
export function manualListingDefinition<
  T extends { code: string; required: boolean },
>(category: string, field: T): T {
  return field.required &&
    field.code === 'kitchen_area' &&
    usesFlatMeasurements(category)
    ? { ...field, required: false }
    : field;
}
export function listingRequiredFields(
  deal: string,
  category: string,
  answers: Answers = {},
): string[] {
  if (!isListingScenario(deal, category)) return [];
  if (usesFlatMeasurements(category))
    return ['area', 'rooms', 'floor', 'floors'];
  if (category === 'room')
    return ['area', 'room_area', 'rooms_in_apartment', 'floor', 'floors'];
  if (house(category)) return ['area', 'rooms', 'floors', 'land_area'];
  if (category === 'land') return ['area', 'land_category', 'land_status'];
  if (category === 'parking')
    return [
      'area',
      'parking_unit_type',
      ...(has(['parking_space', 'box'], String(answers.parking_unit_type))
        ? ['parking_facility_type']
        : []),
    ];
  const type = answers.commercial_property_type;
  return [
    'area',
    'commercial_property_type',
    ...(type === 'Коммерческая земля'
      ? ['land_status']
      : type && type !== 'Готовый бизнес'
        ? ['commercial_building_use']
        : []),
  ];
}
export const listingFieldGroups = {
  building: [
    'country_house_use',
    'country_house_material',
    'building_type',
    'building_year',
    'floors',
    'floor',
    'rooms',
    'country_bedroom_count',
    'living_area',
    'kitchen_area',
    'room_details',
    'bathroom_area',
    'ceiling_height',
    'bathroom',
    'country_indoor_bathroom',
    'renovation',
    'balcony',
    'loggia',
    'window_view',
    'commercial_wall_material',
    'commercial_building_class',
    'commercial_finish',
    'commercial_center_name',
    'commercial_room_count',
    'commercial_hotel_rooms',
    'commercial_workplaces',
    'commercial_tenants',
  ],
  utilities: [
    'electricity',
    'water_supply',
    'water_source',
    'sewerage',
    'sewerage_type',
    'country_gas_source',
    'gas_supply',
    'country_heating_type',
    'heating',
    'ventilation',
    'commercial_power_kw',
    'commercial_ventilation',
    'commercial_water_points',
    'commercial_loading',
    'commercial_equipped',
  ],
  access: [
    'land_access',
    'highway',
    'highway_distance',
    'parking',
    'commercial_access',
    'commercial_has_parking',
    'commercial_has_separate_entrance',
    'commercial_showcase',
    'commercial_front_line',
    'commercial_legal_address',
    'okrug',
  ],
  site: [
    'garage_on_site',
    'bathhouse',
    'swimming_pool',
    'terrace',
    'gazebo',
    'barbecue',
  ],
  security: [
    'fence',
    'security',
    'fire_suppression',
    'access_control',
    'automatic_gates',
  ],
} as const;
const plot = ['land_category', 'land_status', 'land_access', 'land_shape'];
const commonLand = [
  'area',
  ...plot,
  'electricity',
  'gas_supply',
  'water_supply',
  'sewerage',
  'mortgage',
  'metro',
  'okrug',
  'highway',
  'highway_distance',
];
const parkingFields = [
  'area',
  'parking_unit_type',
  'parking_facility_type',
  'parking_status',
  'electricity',
  'water_supply',
  'heating',
  'security',
  'ventilation',
  'fire_suppression',
  'building_type',
  'building_year',
  'ceiling_height',
  'floor',
  'floors',
  'elevator',
  'equipment',
  'highway',
  'highway_distance',
  'metro',
  'mortgage',
  'okrug',
  'parking',
  'renovation',
  'parking_inspection_pit',
  'parking_pass',
];
const commercialByType: Record<string, readonly string[]> = {
  automatic_gates: ['Склад', 'Производство'],
  commercial_center_name: [
    'Офис',
    'Коворкинг',
    'Помещение в БЦ',
    'Торговая площадь',
  ],
  commercial_workplaces: ['Коворкинг', 'Офис', 'Помещение в БЦ'],
  commercial_legal_address: [
    'Офис',
    'Коворкинг',
    'Помещение в БЦ',
    'Помещение свободного назначения',
  ],
  commercial_showcase: ['Торговая площадь', 'Стрит-ритейл', 'Общепит'],
  commercial_front_line: [
    'Торговая площадь',
    'Стрит-ритейл',
    'Общепит',
    'Помещение свободного назначения',
  ],
  commercial_loading: ['Производство', 'Склад'],
  commercial_hotel_rooms: ['Гостиница'],
  commercial_tenants: ['Здание', 'Готовый бизнес'],
  commercial_business_kind: ['Готовый бизнес'],
  commercial_business_assets: ['Готовый бизнес'],
  commercial_water_points: [
    'Общепит',
    'Производство',
    'Помещение свободного назначения',
    'Стрит-ритейл',
    'Торговая площадь',
  ],
  commercial_equipped: [
    'Общепит',
    'Производство',
    'Готовый бизнес',
    'Гостиница',
    'Коворкинг',
  ],
  commercial_ventilation: [
    'Общепит',
    'Производство',
    'Склад',
    'Помещение свободного назначения',
    'Гостиница',
  ],
  commercial_room_count: [
    'Офис',
    'Коворкинг',
    'Помещение в БЦ',
    'Помещение свободного назначения',
    'Здание',
  ],
};
const residentialOnly = [
  'room_details',
  'rooms',
  'bathroom',
  'bathroom_area',
  'balcony',
  'balcony_count',
  'loggia',
  'loggia_count',
  'combined_bathrooms',
  'separate_bathrooms',
  'kitchen_furniture',
  'room_furniture',
  'dishwasher',
  'market',
  'living_area',
  'kitchen_area',
  'window_view',
  'washing_machine',
  'television',
  'refrigerator',
  'concierge',
  'intercom',
];
export const apartmentRentalAmenities = {
  ramp: 'Пандус',
  garbage_chute: 'Мусоропровод',
  barrier: 'Шлагбаум',
  car_free_yard: 'Двор без машин',
  bathtub: 'Ванна',
  shower: 'Душевая кабина',
  landline: 'Стационарный телефон',
} as const;
export function listingDealFieldVisible(deal: string, code: string) {
  if (
    code === 'apartment_layout' ||
    Object.hasOwn(apartmentRentalAmenities, code)
  )
    return deal === 'long_rent';
  if (code === 'rooms_for_rent') return deal === 'long_rent';
  if (has(['mortgage', 'market', 'new_build_sale_contract'], code))
    return deal === 'sale';
  return true;
}
function allowed(
  deal: string,
  category: string,
  code: string,
  a: Answers,
): boolean {
  if (deal && !listingDealFieldVisible(deal, code)) return false;
  if (code === 'water_source' || code === 'sewerage_type') {
    const parent = code === 'water_source' ? a.water_supply : a.sewerage;
    return (
      ['house', 'land', 'townhouse'].includes(category) &&
      (parent === true || parent === 'true')
    );
  }
  // The property is validated again before it is linked to a deal.
  // The deal-specific check above already excludes sales and nightly rentals.
  if (Object.hasOwn(apartmentRentalAmenities, code))
    return category === 'apartment';
  // Keep the existing per-room answers authoritative. Areas alone are
  // compatible with either a shared layout or a detailed room breakdown.
  if (code === 'apartment_layout')
    return (
      category === 'apartment' &&
      String(a.rooms) !== '0' &&
      !offeredRoomRows(a.room_details)?.some(
        (row) =>
          row && typeof row === 'object' && 'layout' in row && row.layout,
      )
    );
  if (/^(accessible_|accessibility_)|_door_width$/.test(code))
    return flat(category);
  if (category === 'parking') {
    if (!parkingFields.includes(code)) return false;
    if (code === 'parking_facility_type' && a.parking_unit_type === 'garage')
      return false;
    if (code === 'parking_status' && deal && deal !== 'sale') return false;
    if (a.parking_unit_type === 'parking_space') {
      if (
        has(
          [
            'parking_inspection_pit',
            'equipment',
            'renovation',
            'building_type',
          ],
          code,
        )
      )
        return false;
      if (
        a.parking_facility_type === 'ground' &&
        has(
          [
            'floor',
            'floors',
            'elevator',
            'ceiling_height',
            'ventilation',
            'heating',
            'water_supply',
            'building_year',
          ],
          code,
        )
      )
        return false;
    }
    return true;
  }
  if (category === 'land')
    return (
      commonLand.includes(code) ||
      (code !== 'garage_on_site' && has(listingFieldGroups.site, code)) ||
      has(['fence', 'security', 'country_gas_source'], code)
    );
  if (category === 'commercial') {
    const type = String(a.commercial_property_type ?? '');
    if (type === 'Коммерческая земля')
      return code === 'commercial_property_type' || commonLand.includes(code);
    if (code === 'land_area') return type === 'Здание';
    if (
      plot.includes(code) ||
      code.startsWith('country_') ||
      code.startsWith('parking_') ||
      code.startsWith('new_build_') ||
      has(residentialOnly, code) ||
      has(
        [
          'rooms_in_apartment',
          'rooms_for_rent',
          'room_area',
          'fire_suppression',
          'ventilation',
          'fence',
          'electricity',
          'water_supply',
          'sewerage',
          'gas_supply',
        ],
        code,
      ) ||
      has(listingFieldGroups.site, code)
    )
      return false;
    if (type === 'Здание' && code === 'floor') return false;
    if (code === 'commercial_power_kw' && type === 'Гостиница') return false;
    if (Object.hasOwn(commercialByType, code))
      return commercialByType[code]!.includes(type);
    return true;
  }
  if (
    code.startsWith('commercial_') ||
    code.startsWith('parking_') ||
    has(['automatic_gates', 'fire_suppression', 'ventilation'], code)
  )
    return false;
  if (has(['rooms_in_apartment', 'rooms_for_rent', 'room_area'], code))
    return category === 'room';
  if (code === 'bathroom_area') return category !== 'room';
  if (code.startsWith('new_build_'))
    return category === 'new_build' && (!deal || deal === 'sale');
  if (
    code.startsWith('country_') ||
    code === 'land_area' ||
    has(listingFieldGroups.site, code) ||
    code === 'fence' ||
    plot.includes(code)
  )
    return (
      house(category) &&
      !has(['land_shape', 'land_category', 'land_access'], code)
    );
  if (
    house(category) &&
    has(
      [
        'floor',
        'elevator',
        'market',
        'loggia',
        'passenger_elevators',
        'freight_elevators',
      ],
      code,
    )
  )
    return false;
  if (
    deal &&
    residential(category) &&
    !house(category) &&
    has(
      [
        'highway',
        'highway_distance',
        'gated_area',
        'gated_territory',
        'closed_territory',
        'market',
      ],
      code,
    )
  )
    return false;
  return true;
}
const integerFields = [
  'rooms',
  'rooms_in_apartment',
  'rooms_for_rent',
  'country_bedroom_count',
  'combined_bathrooms',
  'separate_bathrooms',
  'balcony_count',
  'loggia_count',
  'passenger_elevators',
  'freight_elevators',
  'commercial_room_count',
  'commercial_hotel_rooms',
  'commercial_workplaces',
  'commercial_water_points',
  'floor',
  'floors',
];
const mainFields = [
  'area',
  'land_area',
  'land_category',
  'land_status',
  'room_area',
  'rooms_in_apartment',
  'rooms_for_rent',
  'parking_unit_type',
  'parking_facility_type',
  'parking_status',
  'commercial_property_type',
  'commercial_building_use',
  'commercial_business_kind',
  'rooms',
  'floor',
  'floors',
  'kitchen_area',
  'living_area',
  'country_house_material',
  'country_bedroom_count',
  'commercial_hotel_rooms',
  'commercial_workplaces',
  'commercial_power_kw',
];
export function listingFieldRule(
  deal: string,
  category: string,
  code: string,
  answers: Answers = {},
  kind?: string,
) {
  const visible = allowed(deal, category, code, answers);
  const required =
    visible && listingRequiredFields(deal, category, answers).includes(code);
  const primary =
    visible &&
    (required ||
      (category === 'room' &&
        code === 'room_details' &&
        (deal !== 'short_rent' ||
          (offeredRoomRows(answers.room_details)?.length ?? 0) > 1)) ||
      (mainFields.includes(code) &&
        (!has(['floor', 'floors'], code) || residential(category))) ||
      code.startsWith('new_build_'));
  const group = code.includes('metro')
    ? 'access'
    : (Object.entries(listingFieldGroups).find(([, fields]) =>
        has(fields, code),
      )?.[0] ?? 'other');
  const control =
    code === 'rooms'
      ? 'chips'
      : integerFields.includes(code) || code === 'ceiling_height'
        ? 'stepper'
        : kind === 'number' ||
            [
              'building_year',
              'area',
              'land_area',
              'room_area',
              'living_area',
              'kitchen_area',
              'bathroom_area',
              'commercial_power_kw',
              'highway_distance',
            ].includes(code)
          ? 'numeric'
          : kind === 'boolean'
            ? 'switch'
            : has(
                  [
                    'commercial_property_type',
                    'commercial_building_use',
                    'land_category',
                    'country_heating_type',
                  ],
                  code,
                )
              ? 'select'
              : kind === 'enum' ||
                  ['building_type', 'bathroom', 'renovation'].includes(code)
                ? 'chips'
                : 'text';
  return { visible, required, primary, group, control };
}
export function cleanListingAttributes<T extends object>(
  deal: string,
  category: string,
  attributes: T,
): T {
  const cleaned = Object.fromEntries(
    Object.entries(attributes).filter(([code]) =>
      allowed(deal, category, code, attributes as Answers),
    ),
  );
  // A sale converted to a rental has no rental counter yet. Keep the
  // per-room breakdown and derive only a missing count, never override input.
  if (
    category === 'room' &&
    deal === 'long_rent' &&
    (cleaned.rooms_for_rent == null || cleaned.rooms_for_rent === '')
  ) {
    const count = offeredRoomRows(cleaned.room_details)?.length;
    if (count && count > 1)
      cleaned.rooms_for_rent =
        typeof cleaned.rooms_in_apartment === 'string' ? String(count) : count;
  }
  return cleaned as T;
}
export const shortRentTimeKeys = ['checkInTime', 'checkOutTime'] as const;
export const rentalCommissionPayers = ['owner', 'tenant'] as const;
export type RentalCommissionPayer = (typeof rentalCommissionPayers)[number];
export function isRentalCommissionPayer(
  value: unknown,
): value is RentalCommissionPayer {
  return value === 'owner' || value === 'tenant';
}
export function isLongRentHousing(deal: string, category: string) {
  return (
    deal === 'long_rent' &&
    residential(category) &&
    isListingScenario(deal, category)
  );
}
export const legacyPrepayments = [
  'Без предоплаты',
  '1 месяц',
  '2 месяца',
  '3 месяца и более',
] as const;
export const apartmentPrepayments = [
  '1 месяц',
  '2 месяца',
  '3 месяца',
  '4 месяца и более',
] as const;
// Preserve the old lower bound. Three or more months is not exactly three.
export const rentalPrepayments = [
  ...legacyPrepayments,
  '3 месяца',
  '4 месяца и более',
] as const;
export const shortRentTimePattern = /^(?:[01][0-9]|2[0-3]):[0-5][0-9]$/;
export function isShortRentTime(value: unknown): value is string {
  return typeof value === 'string' && shortRentTimePattern.test(value);
}

export const apartmentRentalTerms = [
  'rentalPartnerBonusPercent',
  'utilitiesFullBill',
  'vacantFrom',
] as const;

// A calendar date, with no local time or offset. Reject dates that JS normalizes.
export function isVacantFrom(value: unknown): value is string {
  if (typeof value !== 'string' || !/^(?!0000)\d{4}-\d{2}-\d{2}$/.test(value))
    return false;
  const date = new Date(value + 'T00:00:00Z');
  return (
    Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value
  );
}

export function listingTermVisible(
  deal: string,
  category: string,
  key: string,
): boolean {
  if (key === 'contactName' || key === 'contactMode') return true;
  if (!has(listingModes, deal)) return false;
  if (has(shortRentTimeKeys, key))
    return deal === 'short_rent' && isListingScenario(deal, category);
  if (key === 'commissionPayer') return isLongRentHousing(deal, category);
  if (has(apartmentRentalTerms, key))
    return deal === 'long_rent' && category === 'apartment';
  const housing = residential(category);
  if (key === 'houseOffer')
    return category === 'house' && deal !== 'short_rent';
  if (has(['commissionMode', 'commission', 'commissionFixed'], key))
    return deal !== 'short_rent';
  if (deal === 'sale') {
    if (key === 'saleType') return housing;
    if (has(['ownerCount', 'ownershipPeriod', 'minorOwners'], key))
      return housing || category === 'land';
    if (key === 'registeredResidents')
      return housing && category !== 'aparthotel' && category !== 'new_build';
    return has(
      ['negotiable', 'partnerCommissionType', 'partnerCommissionAmount'],
      key,
    );
  }
  if (key === 'deposit') return true;
  if (has(['petsPolicy', 'smokingPolicy', 'childrenPolicy'], key))
    return housing;
  if (deal === 'short_rent')
    return (
      housing &&
      has(
        ['availableFrom', 'availableUntil', 'minimumNights', 'guestCapacity'],
        key,
      )
    );
  if (key === 'longRentDuration')
    return (
      housing ||
      category === 'land' ||
      category === 'parking' ||
      category === 'commercial'
    );
  if (key.startsWith('commercial'))
    return (
      category === 'commercial' &&
      has(
        [
          'commercialLeaseType',
          'commercialVat',
          'commercialExpenses',
          'commercialExpenseAmount',
          'commercialRatePerMetre',
        ],
        key,
      )
    );
  return has(['prepayment', 'utilitiesIncluded', 'utilitiesByMeter'], key);
}
export function cleanListingTerms<T extends object>(
  deal: string,
  category: string,
  terms: T,
): T {
  const values = terms as Answers;
  return Object.fromEntries(
    Object.entries(terms).filter(([key]) => {
      if (!listingTermVisible(deal, category, key)) return false;
      if (key === 'commercialExpenseAmount')
        return values.commercialExpenses === 'separate';
      if (key === 'commissionPayer')
        return values.commissionMode !== 'none' && values.commission !== 0;
      if (key === 'commissionFixed')
        return !values.commissionMode || values.commissionMode === 'fixed';
      if (key === 'commission') return values.commissionMode !== 'fixed';
      if (key === 'partnerCommissionAmount')
        return (
          values.partnerCommissionType === 'fixed' ||
          values.partnerCommissionType === 'percent'
        );
      return true;
    }),
  ) as T;
}
export function listingSaleTypeRequired(deal: string, category: string) {
  return (
    category !== 'new_build' && listingTermVisible(deal, category, 'saleType')
  );
}
export function listingTermsIssues(
  deal: string,
  category: string,
  terms: object,
  publish: boolean,
): Record<string, string> {
  const issues: Record<string, string> = {};
  const values = terms as Answers;
  const missing = (key: string) => values[key] == null || values[key] === '';
  if (!isListingScenario(deal, category)) return issues;
  if (
    publish &&
    (listingSaleTypeRequired(deal, category) ||
      (!missing('saleType') &&
        listingTermVisible(deal, category, 'saleType'))) &&
    !has(['direct', 'alternative'], String(values.saleType))
  )
    issues.saleType = 'Выберите тип продажи.';
  if (deal === 'short_rent') {
    for (const key of shortRentTimeKeys)
      if (values[key] !== undefined && !isShortRentTime(values[key]))
        issues[key] = 'Укажите время в формате ЧЧ:ММ от 00:00 до 23:59.';
    if (publish && missing('guestCapacity'))
      issues.guestCapacity = 'Укажите количество гостей.';
    if (publish && missing('minimumNights'))
      issues.minimumNights = 'Укажите минимум ночей.';
    const days =
      (Date.parse(String(values.availableUntil)) -
        Date.parse(String(values.availableFrom))) /
      86400000;
    if (days > 0 && days < Number(values.minimumNights))
      issues.availableUntil =
        'Период доступности короче минимального срока проживания.';
  }
  if (isLongRentHousing(deal, category)) {
    if (category === 'apartment') {
      if (values.vacantFrom !== undefined && !isVacantFrom(values.vacantFrom))
        issues.vacantFrom = 'Укажите корректную дату освобождения квартиры.';
      const bonus = values.rentalPartnerBonusPercent;
      if (
        bonus !== undefined &&
        (typeof bonus !== 'number' ||
          !Number.isFinite(bonus) ||
          bonus < 0 ||
          bonus > 100 ||
          Math.round(bonus * 100) / 100 !== bonus)
      )
        issues.rentalPartnerBonusPercent =
          'Укажите бонус от 0 до 100% с точностью до сотых.';
      if (
        values.utilitiesFullBill !== undefined &&
        (values.utilitiesFullBill !== true ||
          values.utilitiesIncluded !== false ||
          values.utilitiesByMeter === true)
      )
        issues.utilitiesIncluded =
          'Выберите один вариант оплаты коммунальных услуг.';
    }
    if (
      (publish &&
        values.utilitiesByMeter !== true &&
        missing('utilitiesIncluded')) ||
      (values.utilitiesIncluded !== undefined &&
        typeof values.utilitiesIncluded !== 'boolean') ||
      (values.utilitiesByMeter !== undefined &&
        typeof values.utilitiesByMeter !== 'boolean')
    )
      issues.utilitiesIncluded =
        'Укажите, как оплачиваются коммунальные платежи.';
    // Older offers store a commission without saying who pays it.
    if (values.commissionPayer !== undefined) {
      if (
        !isRentalCommissionPayer(values.commissionPayer) ||
        values.commissionMode === 'none'
      )
        issues.commissionPayer = 'Выберите, кто платит комиссию.';
      const fixed =
        values.commissionMode === 'fixed' ||
        values.commissionFixed !== undefined;
      const key = fixed ? 'commissionFixed' : 'commission';
      const amount = values[key];
      if (
        (publish && amount === undefined) ||
        (amount !== undefined &&
          (typeof amount !== 'number' ||
            !Number.isFinite(amount) ||
            amount <= 0 ||
            amount > (fixed ? 999999999 : 100) ||
            Math.round(amount * 100) / 100 !== amount))
      )
        issues[key] = fixed
          ? 'Укажите сумму комиссии в рублях или выберите «Без комиссии».'
          : 'Укажите комиссию от 0,01 до 100% или выберите «Без комиссии».';
    }
  }
  if (deal === 'long_rent' && category === 'commercial') {
    if (
      publish &&
      !has(['direct', 'sublease'], String(values.commercialLeaseType))
    )
      issues.commercialLeaseType = 'Укажите вид аренды.';
    if (
      !missing('commercialVat') &&
      !has(['included', 'excluded', 'exempt'], String(values.commercialVat))
    )
      issues.commercialVat = 'Укажите порядок оплаты НДС.';
    if (
      !missing('commercialExpenses') &&
      !has(['included', 'separate'], String(values.commercialExpenses))
    )
      issues.commercialExpenses = 'Укажите порядок оплаты расходов.';
    for (const key of ['commercialRatePerMetre', 'commercialExpenseAmount']) {
      if (missing(key)) continue;
      const amount = Number(values[key]);
      if (
        !Number.isFinite(amount) ||
        amount < (key === 'commercialRatePerMetre' ? 0.01 : 0) ||
        amount > 99_999_999_999_999 ||
        Math.round(amount * 100) / 100 !== amount
      )
        issues[key] = 'Проверьте сумму в рублях с точностью до копейки.';
    }
  }
  return issues;
}
function offeredRoomRows(raw: unknown): unknown[] | undefined {
  if (typeof raw !== 'string' || raw.length > 2000) return;
  try {
    const rows: unknown = JSON.parse(raw);
    if (Array.isArray(rows) && rows.length <= 40) return rows;
  } catch {
    return;
  }
}

// Old single-room offers can store just the layout. With multiple rooms,
// room_area represents their sum and area still describes the whole flat.
export function offeredRoomsIssue(values: Answers) {
  if (!values.room_details) return;
  const rows = offeredRoomRows(values.room_details);
  if (!rows) return 'Проверьте параметры комнат.';
  if (rows.length <= 1) return;
  if (
    rows.length > Number(values.rooms_in_apartment) ||
    (values.rooms_for_rent && Number(values.rooms_for_rent) !== rows.length)
  )
    return 'Проверьте количество предлагаемых комнат.';
  let total = 0;
  for (const [i, row] of rows.entries()) {
    if (
      !row ||
      typeof row !== 'object' ||
      !('area' in row) ||
      typeof row.area !== 'number' ||
      !(row.area > 0 && row.area <= 1000)
    )
      return 'Укажите площадь комнаты ' + (i + 1) + '.';
    if (
      !('layout' in row) ||
      (row.layout !== 'isolated' && row.layout !== 'passage')
    )
      return 'Выберите планировку комнаты ' + (i + 1) + '.';
    total += row.area;
  }
  if (total > Number(values.area) + 0.001)
    return 'Сумма площадей комнат не может превышать площадь квартиры.';
  const offered = Number(values.room_area);
  if (!Number.isFinite(offered) || Math.abs(total - offered) > 0.001)
    return 'Сумма площадей комнат не совпадает с указанной площадью.';
}

export function listingMeasurementIssues(
  values: Answers,
): Record<string, string> {
  const issues: Record<string, string> = {};
  const entered = (key: string) =>
    values[key] != null && String(values[key]).trim() !== '';
  const num = (key: string) => Number(String(values[key]).replace(',', '.'));
  if (
    entered('room_details') &&
    (entered('room_area') || entered('rooms_in_apartment'))
  ) {
    const issue = offeredRoomsIssue(values);
    if (issue) issues.room_details = issue;
  }
  for (const [key, name] of [
    ['room_area', 'Площадь комнаты'],
    ['living_area', 'Жилая площадь'],
  ] as const) {
    if (entered(key) && entered('area') && num(key) > num('area'))
      issues[key] = name + ' не может быть больше общей площади.';
  }
  if (entered('floor') && entered('floors') && num('floor') > num('floors'))
    issues.floor = 'Этаж не может быть больше количества этажей в доме.';
  for (const key of integerFields) {
    if (!entered(key)) continue;
    const min =
      key === 'floor'
        ? -Infinity
        : has(
              [
                'rooms',
                'combined_bathrooms',
                'separate_bathrooms',
                'balcony_count',
                'loggia_count',
                'passenger_elevators',
                'freight_elevators',
                'commercial_water_points',
              ],
              key,
            )
          ? 0
          : 1;
    if (!Number.isSafeInteger(num(key)) || num(key) < min)
      issues[key] =
        min === 1
          ? 'Укажите целое число от 1.'
          : min === 0
            ? 'Укажите целое число от 0.'
            : 'Укажите целый этаж.';
  }
  if (entered('commercial_power_kw') && !(num('commercial_power_kw') > 0))
    issues.commercial_power_kw = 'Укажите мощность больше нуля.';
  return issues;
}

// Used only for display and the public record. The draft's editable title may
// remain empty. Never copy addresses, descriptions or arbitrary text into it.
export function listingCardTitle(category?: string, attributes: Answers = {}) {
  const {
    rooms,
    parking_unit_type: unit,
    commercial_property_type: usage,
  } = attributes;
  const labels: Record<string, string> = {
    room: 'Комната',
    house: 'Дом',
    land: 'Земельный участок',
    townhouse: 'Таунхаус',
    parking:
      unit === 'parking_space'
        ? 'Машино-место'
        : unit === 'box'
          ? 'Гаражный бокс'
          : unit === 'garage'
            ? 'Гараж'
            : 'Гараж или машино-место',
    commercial:
      typeof usage === 'string' && has(commercialListingTypes, usage)
        ? usage
        : 'Коммерческая недвижимость',
  };
  let label =
    category && Object.hasOwn(labels, category) ? labels[category]! : '';
  if (flat(category ?? '') || category === 'aparthotel') {
    const count = String(rooms ?? '').trim();
    const prefix = /^[1-9]\d?$/.test(count) ? count + '-комнатн' : '';
    const studio =
      count === '0' || count === 'studio' || attributes.studio === true;
    if (category === 'aparthotel') {
      label = studio
        ? 'Апартаменты-студия'
        : prefix
          ? prefix + 'ые апартаменты'
          : 'Апартаменты';
    } else {
      label = studio ? 'Студия' : prefix ? prefix + 'ая квартира' : 'Квартира';
      if (category === 'new_build') label += ' в новостройке';
    }
  }
  if (category === 'room') {
    const count = offeredRoomRows(attributes.room_details)?.length;
    if (count && count > 1) {
      const form = new Intl.PluralRules('ru').select(count);
      label =
        count +
        ' ' +
        (form === 'one' ? 'комната' : form === 'few' ? 'комнаты' : 'комнат');
    }
  }
  const raw = category === 'room' ? attributes.room_area : attributes.area;
  const area = Number(
    String(raw ?? '')
      .trim()
      .replace(',', '.'),
  );
  if (!label) return 'Объект недвижимости';
  return Number.isFinite(area) && area > 0
    ? label +
        ', ' +
        area
          .toLocaleString('ru-RU', { maximumFractionDigits: 3 })
          .replace(/\s/g, ' ') +
        ' м²'
    : label;
}
