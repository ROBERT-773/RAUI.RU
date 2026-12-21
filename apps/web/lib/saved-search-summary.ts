import {
  commercialInfrastructureLabels,
  supportsCommercialLeaseType,
  supportsHouseOffer,
  supportsNewBuildSearch,
  supportsRentalBudgetSearch,
  type NewBuildSaleContract,
  type CommercialLeaseType,
  type CommercialInfrastructureCode,
  type SearchDistrict,
  type SearchDefinition,
} from '@raui/types/product';
import { readCommercialInfrastructure } from './commercial-infrastructure';
import {
  apartmentSaleGroup,
  apartmentSaleGroupLabel,
  normalizeSearchCategory,
} from './search-category';
import {
  longRentDurationLabels,
  readLongRentDuration,
  supportsGuestTerms,
  supportsLongRentDurationFilter,
} from './rental-facts';
import {
  attributeLabels,
  commercialLeaseTypeLabels,
  houseOfferFieldLabel,
  houseOfferLabels,
  listingAttributeValue,
  pricePeriod,
  readCommercialLeaseTypes,
  readHouseOffer,
  saleTypeOption,
  searchCategories,
} from './labels';
import {
  annualCommercialRentLabel,
  guestSearchAttributes,
  isSearchEnumAttribute,
  numericSearchSelection,
  officeFloorPreset,
  officeFloorPresets,
  roomSearchAttributes,
  searchAreaLabels,
  searchEnumSelection,
  squareMetersToSotkas,
  supportsAnnualCommercialRent,
  supportsCommercialOfficeSearchAttribute,
  supportsCountryGasSearch,
  supportsCountrySearchAttribute,
  supportsParkingSearchAttribute,
  supportsRoomSearchAttribute,
  validMoveInBudget,
} from './search-filter-capabilities';
import {
  newBuildCompletion,
  newBuildFinishLabels,
  newBuildFinishSelection,
  newBuildSaleContractLabels,
  newBuildSaleContractSelection,
} from './new-build-facts';
import { readSearchGeoAreas } from './search-geo-definition';

const deals: Record<string, string> = {
  sale: 'Купить',
  long_rent: 'Снять надолго',
  short_rent: 'Посуточно',
};
const sellers: Record<string, string> = {
  owner: 'Собственник',
  agent: 'Агент',
  agency: 'Агентство',
  developer: 'Застройщик',
  admin: 'Администратор',
};
const sources: Record<string, string> = {
  direct: 'Напрямую',
  agency: 'Агентство',
  developer: 'Застройщик',
  feed: 'Фид',
  api: 'API',
};
const sorts: Record<string, string> = {
  relevance: 'Сначала подходящие',
  newest: 'Сначала новые',
  oldest: 'Сначала старые',
  price_asc: 'Сначала дешевле',
  price_desc: 'Сначала дороже',
  price_m2_asc: 'Дешевле за м²',
  price_m2_desc: 'Дороже за м²',
  area_desc: 'Сначала больше площадь',
  metro_walk_asc: 'Ближе к метро пешком',
  street_asc: 'По улице',
};
const number = (value: number) => value.toLocaleString('ru-RU');
function range(value: { min?: number; max?: number }, format = number): string {
  const { min, max } = value;
  if (min !== undefined && max !== undefined)
    return min === max ? format(min) : `от ${format(min)} до ${format(max)}`;
  if (min !== undefined) return `от ${format(min)}`;
  if (max !== undefined) return `до ${format(max)}`;
  return '';
}

function calendarDate(value: number | undefined) {
  const parts = /^(\d{4})(\d{2})(\d{2})$/.exec(String(value));
  if (!parts) return;
  const iso = `${parts[1]}-${parts[2]}-${parts[3]}`;
  const time = Date.parse(iso + 'T00:00:00Z');
  if (Number.isFinite(time) && new Date(time).toISOString().startsWith(iso))
    return { time, label: `${parts[3]}.${parts[2]}.${parts[1]}` };
}

type Field = Exclude<
  keyof SearchDefinition,
  'attributes' | 'cursor' | 'limit' | 'ruralPath'
>;
export type SearchFilterPart = {
  field: Field | 'attributes';
  geo?: { regionCode: string; district?: SearchDistrict };
  label: string;
  value: string;
  attributes?: string[];
  contract?: NewBuildSaleContract;
  commercialLeaseType?: CommercialLeaseType;
  commercialInfrastructure?: CommercialInfrastructureCode;
  enumValue?: string;
};
export function describeSearchFilters(
  definition: SearchDefinition,
): SearchFilterPart[] {
  const parts: SearchFilterPart[] = [];
  const add = (
    field: SearchFilterPart['field'],
    label: string,
    value: string | undefined,
    attributes?: string[],
  ) => {
    if (typeof value === 'string' && value)
      parts.push({ field, label, value, ...(attributes && { attributes }) });
  };
  add(
    'category',
    'Объект',
    definition.category &&
      (searchCategories.find(({ code }) => code === definition.category)
        ?.label ??
        definition.category),
  );
  if (normalizeSearchCategory(definition).categoryGroup === apartmentSaleGroup)
    add('categoryGroup', 'Объект', apartmentSaleGroupLabel);
  add(
    'dealType',
    'Сделка',
    definition.dealType && (deals[definition.dealType] ?? definition.dealType),
  );
  if (definition.hasPhotos === true) add('hasPhotos', 'Фото', 'Только с фото');
  if (
    definition.countryGasAvailable === true &&
    supportsCountryGasSearch(definition.category)
  )
    add('countryGasAvailable', 'Газ или подключение', 'Да');
  if (definition.dealType === 'sale')
    add('saleType', 'Вид продажи', saleTypeOption(definition.saleType)?.label);
  if (definition.category === 'commercial') {
    for (const commercialInfrastructure of readCommercialInfrastructure(
      definition.commercialInfrastructure,
    ) ?? []) {
      parts.push({
        field: 'commercialInfrastructure',
        label: 'Инфраструктура',
        value: commercialInfrastructureLabels[commercialInfrastructure],
        commercialInfrastructure,
      });
    }
  }
  if (supportsCommercialLeaseType(definition.dealType, definition.category)) {
    const leaseTypes = readCommercialLeaseTypes(
      definition.commercialLeaseTypes,
    );
    for (const commercialLeaseType of leaseTypes ?? []) {
      parts.push({
        field: 'commercialLeaseTypes',
        label: 'Вид аренды',
        value: commercialLeaseTypeLabels[commercialLeaseType],
        commercialLeaseType,
      });
    }
  }
  const houseOffer = readHouseOffer(definition.houseOffer);
  if (
    houseOffer &&
    supportsHouseOffer(definition.dealType, definition.category)
  )
    add(
      'houseOffer',
      houseOfferFieldLabel(definition.dealType),
      houseOfferLabels[houseOffer],
    );
  if (definition.dealType === 'long_rent')
    add('prepayment', 'Предоплата', definition.prepayment);
  const duration = readLongRentDuration(definition.longRentDuration);
  if (
    duration &&
    supportsLongRentDurationFilter(definition.dealType, definition.category)
  )
    add('longRentDuration', 'Срок аренды', longRentDurationLabels[duration]);
  if (supportsNewBuildSearch(normalizeSearchCategory(definition))) {
    const completion = newBuildCompletion(definition.newBuildCompletion);
    if (completion)
      add(
        'newBuildCompletion',
        'Срок сдачи ЖК',
        [
          ...(completion.completed ? ['Сдан'] : []),
          ...(completion.years ?? []),
          ...(completion.fromYear ? [`с ${completion.fromYear} года`] : []),
        ].join(', '),
      );
    const finishes = newBuildFinishSelection(definition.newBuildFinishes);
    if (finishes)
      add(
        'newBuildFinishes',
        'Отделка новостройки',
        finishes.map((finish) => newBuildFinishLabels[finish]).join(', '),
      );
    for (const contract of newBuildSaleContractSelection(
      definition.newBuildSaleContracts,
    ) ?? []) {
      parts.push({
        field: 'newBuildSaleContracts',
        label: 'Условия продажи',
        value: newBuildSaleContractLabels[contract],
        contract,
      });
    }
  }
  add('q', 'Поиск', definition.q);
  if (definition.nearby)
    add(
      'nearby',
      'Расстояние от дома',
      `до ${number(definition.nearby.radiusMeters / 1000)} км`,
    );
  const travel = definition.travelTime;
  if (travel && ['pedestrian', 'bicycle', 'auto'].includes(travel.mode)) {
    const label = {
      pedestrian: 'пешком',
      bicycle: 'на велосипеде',
      auto: 'на автомобиле',
    }[travel.mode];
    add('travelTime', 'Время в пути', `${travel.minutes} мин ${label}`);
  }
  add('regionCode', 'Регион', definition.regionCode);
  add('locality', 'Город', definition.locality);
  add('district', 'Район', definition.district);
  for (const name of new Set(definition.districts ?? [])) {
    if (name !== definition.district) add('districts', 'Район', name);
  }
  for (const { regionCode, districts } of readSearchGeoAreas(
    definition.geoAreas,
  ) ?? []) {
    if (!districts) {
      parts.push({
        field: 'geoAreas',
        label: 'Регион',
        value: regionCode,
        geo: { regionCode },
      });
      continue;
    }
    for (const district of districts) {
      parts.push({
        field: 'geoAreas',
        label: 'Район',
        value: `${district.district}, ${district.locality}`,
        geo: { regionCode, district },
      });
    }
  }
  const commercialRent = supportsAnnualCommercialRent(
    definition.dealType,
    definition.category,
  );
  for (const [field, label, value, unit] of [
    [
      'price',
      commercialRent ? 'Цена помещения' : 'Цена',
      definition.price,
      '₽' + pricePeriod(definition.dealType ?? ''),
    ],
    [
      'pricePerM2',
      commercialRent ? 'Месячная ставка' : 'Цена за м²',
      definition.pricePerM2,
      commercialRent ? '₽/м²/мес.' : '₽/м²',
    ],
    [
      'commercialRentPricePerM2Year',
      'Годовая ставка',
      commercialRent ? definition.commercialRentPricePerM2Year : undefined,
      annualCommercialRentLabel.unit,
    ],
  ] as const) {
    const text = value && range(value);
    if (text) add(field, label, `${text} ${unit}`);
  }
  const attributes = { ...definition.attributes };
  if (
    supportsRentalBudgetSearch(
      definition.dealType,
      definition.category,
      definition.categoryGroup,
    )
  ) {
    if (validMoveInBudget(definition.moveInMax))
      add('moveInMax', 'На заселение', `до ${number(definition.moveInMax)} ₽`);
    if (definition.noCommission === true) {
      add('noCommission', 'Условия', 'Без комиссии');
      delete attributes.rent_commission;
    }
  }
  const acceptsGuests = supportsGuestTerms(definition.category);
  if (!acceptsGuests)
    for (const code of guestSearchAttributes) delete attributes[code];
  else if (definition.dealType !== 'short_rent')
    delete attributes.guest_capacity;
  if (
    Array.isArray(definition.metroStations) &&
    definition.metroStations.length
  ) {
    for (const name of new Set(definition.metroStations))
      add('metroStations', 'Метро', name);
    delete attributes.metro;
  }
  if (definition.dealType === 'short_rent') {
    const from = attributes.rental_available_from;
    const until = attributes.rental_available_until;
    const arrival =
      from && typeof from === 'object' && from.min === undefined
        ? calendarDate(from.max)
        : undefined;
    const departure =
      until && typeof until === 'object' && until.max === undefined
        ? calendarDate(until.min)
        : undefined;
    if (arrival && departure && departure.time > arrival.time) {
      const stay = ['rental_available_from', 'rental_available_until'];
      delete attributes.rental_available_from;
      delete attributes.rental_available_until;
      const nights = attributes.rental_minimum_nights;
      if (
        nights &&
        typeof nights === 'object' &&
        nights.min === undefined &&
        nights.max === (departure.time - arrival.time) / 86400000
      ) {
        stay.push('rental_minimum_nights');
        delete attributes.rental_minimum_nights;
      }
      if (acceptsGuests) {
        add('attributes', 'Заезд', arrival.label, stay);
        add('attributes', 'Выезд', departure.label, stay);
      } else {
        add(
          'attributes',
          'Период доступности',
          `с ${arrival.label} по ${departure.label}`,
          stay,
        );
      }
    }
    const guests = attributes.guest_capacity;
    if (
      guests &&
      typeof guests === 'object' &&
      guests.min !== undefined &&
      guests.max === undefined
    ) {
      add('attributes', 'Число гостей', number(guests.min), ['guest_capacity']);
      delete attributes.guest_capacity;
    }
  }
  for (const [key, value] of Object.entries(attributes)) {
    if (value == null) continue;
    const floorPreset =
      key === 'floor' &&
      definition.category === 'commercial' &&
      attributes.commercial_property_type === 'Офис'
        ? officeFloorPreset(value)
        : undefined;
    if (floorPreset) {
      add('attributes', 'Этаж', officeFloorPresets[floorPreset].label, [key]);
      continue;
    }
    if (
      !supportsCommercialOfficeSearchAttribute(key, definition.category) ||
      !supportsCountrySearchAttribute(key, definition.category) ||
      !supportsParkingSearchAttribute(key, definition.category)
    )
      continue;
    if (isSearchEnumAttribute(key)) {
      for (const enumValue of searchEnumSelection(key, value)) {
        parts.push({
          field: 'attributes',
          attributes: [key],
          label: attributeLabels[key] ?? key,
          value: listingAttributeValue(key, enumValue),
          enumValue,
        });
      }
      continue;
    }
    if (
      roomSearchAttributes.some((code) => key === code) &&
      !supportsRoomSearchAttribute(
        key,
        definition.category,
        definition.dealType,
      )
    )
      continue;
    const date =
      key === 'rental_available_from' || key === 'rental_available_until';
    const landArea =
      key === 'land_area' || (key === 'area' && definition.category === 'land');
    const areaLabel = searchAreaLabels(definition.category ?? '');
    const format = date
      ? (n: number) => calendarDate(n)?.label ?? String(n)
      : landArea
        ? (n: number) => number(squareMetersToSotkas(n))
        : number;
    add(
      'attributes',
      landArea
        ? 'Площадь участка, сот.'
        : key === 'area'
          ? `${areaLabel.name}, ${areaLabel.unit}`
          : definition.category === 'room' && key === 'rooms'
            ? 'Комнаты (старый фильтр)'
            : definition.category === 'commercial' && key === 'floors'
              ? 'Этажей в здании'
              : (attributeLabels[key] ?? key),
      typeof value === 'object'
        ? key === 'rooms_in_apartment' && Array.isArray(value.in)
          ? numericSearchSelection(value.in).map(number).join(', ')
          : range(value, format)
        : listingAttributeValue(key, value),
      [key],
    );
  }
  add(
    'sellerType',
    definition.dealType === 'long_rent' ? 'Кто сдаёт' : 'Продавец',
    definition.sellerType && sellers[definition.sellerType],
  );
  add(
    'sourceType',
    'Источник',
    definition.sourceType && sources[definition.sourceType],
  );
  add('publishedAfter', 'Опубликовано после', definition.publishedAfter);
  if (Array.isArray(definition.polygon) && definition.polygon.length > 0)
    add('polygon', 'Область поиска', 'Нарисованный контур');
  else if (Array.isArray(definition.bounds))
    add('bounds', 'Область поиска', 'Видимая часть карты');
  add('sort', 'Сортировка', definition.sort && sorts[definition.sort]);
  return parts;
}

export function savedSearchSummary(definition: SearchDefinition): string {
  return (
    describeSearchFilters(definition)
      .map(({ label, value }) => `${label}: ${value}`)
      .join(' · ') || 'Все объекты · Все сделки'
  );
}
