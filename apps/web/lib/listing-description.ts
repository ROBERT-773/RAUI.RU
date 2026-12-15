import { readRoomDetails } from './listing-room-details';
import { descriptionError } from '@raui/config/listing-text';
import {
  cleanListingAttributes,
  isListingScenario,
  listingMeasurementIssues,
  listingRequiredFields,
  LISTING_DESCRIPTION_LIMIT,
  usesFlatMeasurements,
} from '@raui/types/product';
import { attributeLabels } from './labels';
import {
  commercialLand,
  listingAttributeName,
} from './listing-attribute-fields';

export type DescriptionFacts = {
  title: string;
  deal: string;
  category: string;
  price: string;
  address: string;
  attributes: Record<string, unknown>;
};

// Price and photos may be entered later. Validate the kitchen only if entered.
export function generationHint(facts: DescriptionFacts) {
  const { address, attributes, category, deal } = facts;
  if (!isListingScenario(deal, category))
    return 'Выберите тип недвижимости и сделку.';
  if (address.trim().length < 3 || address.trim().length > 500)
    return 'Для генерации укажите адрес объекта.';
  const fields = listingRequiredFields(deal, category, attributes);
  if (
    usesFlatMeasurements(category) &&
    String(attributes.kitchen_area ?? '').trim()
  )
    fields.push('kitchen_area');
  const missing = fields.find((key) => {
    const raw = attributes[key];
    if (!String(raw ?? '').trim()) return true;
    if (['area', 'land_area', 'room_area'].includes(key)) return !positive(raw);
    if (key !== 'kitchen_area') return false;
    const size = Number(String(raw).replace(',', '.'));
    return (
      !Number.isFinite(size) ||
      size < 0 ||
      size > (positive(attributes.area) ?? 0)
    );
  });
  if (missing) {
    const name = attributeLabels[missing];
    return name
      ? 'Для генерации заполните поле «' +
          listingAttributeName(
            { code: missing, name },
            attributes.commercial_property_type === commercialLand,
            category,
          ) +
          '».'
      : 'Для генерации заполните обязательные характеристики.';
  }
  const issues = listingMeasurementIssues(attributes);
  if (category === 'room' && issues.room_details) return issues.room_details;
  return fields.map((key) => issues[key]).find(Boolean);
}

function positive(value: unknown) {
  if (typeof value !== 'number' && typeof value !== 'string') return;
  const n = Number(String(value).trim().replace(',', '.'));
  if (Number.isFinite(n) && n > 0) return n;
}
function count(value: unknown) {
  const n = positive(value);
  return Number.isInteger(n) ? n : undefined;
}
function formatted(value: number) {
  return value.toLocaleString('ru-RU').replace(/\s/g, ' ');
}
function clean(value: unknown) {
  return typeof value === 'string'
    ? value
        .trim()
        .replace(/\s+/gu, ' ')
        .replace(/[.,!;?]+$/u, '')
    : '';
}
function upper(value: string) {
  return value.charAt(0).toUpperCase() + value.slice(1);
}
function yes(value: unknown) {
  return value === true || value === 'true';
}

const propertyNames: Record<string, string> = {
  room: 'комната',
  house: 'дом',
  townhouse: 'таунхаус',
  land: 'земельный участок',
  commercial: 'коммерческое помещение',
  parking: 'место для автомобиля',
};
const list = new Intl.ListFormat('ru', { type: 'conjunction' });

function subjectOf(category: string, a: DescriptionFacts['attributes']) {
  if (category === 'room') {
    const n = readRoomDetails(a.room_details).length;
    if (n > 1)
      return (
        n +
        ' ' +
        { one: 'комната', few: 'комнаты', many: 'комнат' }[
          new Intl.PluralRules('ru').select(n) as 'one' | 'few' | 'many'
        ]
      );
  }

  if (category === 'commercial')
    return (
      clean(a.commercial_property_type).toLowerCase() ||
      'коммерческое помещение'
    );
  if (category === 'parking') {
    if (a.parking_unit_type === 'garage') return 'гараж';
    if (a.parking_unit_type === 'box') return 'гаражный бокс';
    if (a.parking_unit_type === 'parking_space') return 'машино-место';
  }
  if (!['apartment', 'secondary', 'new_build', 'aparthotel'].includes(category))
    return propertyNames[category] ?? 'объект недвижимости';
  if (a.rooms === 0 || a.rooms === '0' || a.rooms === 'studio' || yes(a.studio))
    return category === 'new_build' ? 'студия в новостройке' : 'студия';
  const rooms = count(a.rooms);
  const stem = rooms
    ? (['', 'одно', 'двух', 'трёх', 'четырёх', 'пяти'][rooms] ?? rooms + '-')
    : '';
  if (category === 'aparthotel')
    return (stem ? stem + 'комнатные ' : '') + 'апартаменты';
  return (
    (stem ? stem + 'комнатная ' : '') +
    (category === 'new_build' ? 'квартира в новостройке' : 'квартира')
  );
}

// Use the current form, including unsaved edits. Do not infer nearby places from an address.
export function composeCopy(facts: DescriptionFacts) {
  const { category, deal } = facts;
  if (!isListingScenario(deal, category))
    throw new Error('Выберите тип недвижимости и сделку.');
  const a = cleanListingAttributes(deal, category, facts.attributes);
  const home = category === 'house' || category === 'townhouse';
  const apartment = [
    'apartment',
    'secondary',
    'new_build',
    'aparthotel',
  ].includes(category);
  const plot =
    category === 'land' ||
    (category === 'commercial' &&
      a.commercial_property_type === 'Коммерческая земля');
  const area = positive(category === 'room' ? a.room_area : a.area);
  const address = clean(facts.address);
  if (!area && !address)
    throw new Error(
      'Укажите адрес или площадь объекта, чтобы составить описание.',
    );
  const subject = subjectOf(category, a);
  const plural =
    subject.endsWith('апартаменты') ||
    (category === 'room' &&
      readRoomDetails(a.room_details).length > 1 &&
      !subject.endsWith('комната'));
  const daily = deal === 'short_rent';
  const rent = daily || deal === 'long_rent';
  const actions: Record<string, string> = {
    sale: plural ? 'Продаются' : 'Продаётся',
    long_rent: plural ? 'Сдаются' : 'Сдаётся',
    short_rent: plural ? 'Сдаются посуточно' : 'Сдаётся посуточно',
  };
  const opening = actions[deal] + ' ' + subject;
  const size = area ? formatted(area) + ' м²' : '';
  const floor = count(a.floor);
  const floors = count(a.floors);
  const level =
    floor && !home && !plot
      ? 'на ' +
        floor +
        '-м этаже' +
        (floors && floors >= floor
          ? ' ' +
            floors +
            '-этажного ' +
            (apartment || category === 'room' ? 'дома' : 'здания')
          : '')
      : '';
  const living = positive(a.living_area);
  const kitchen = positive(a.kitchen_area);
  const rooms = count(a.rooms);
  const bedrooms = count(a.country_bedroom_count);
  const landArea = positive(a.land_area);
  const balcony = yes(a.balcony) || count(a.balcony_count);
  const loggia = yes(a.loggia) || count(a.loggia_count);
  const feature =
    apartment && loggia
      ? 'с лоджией'
      : apartment && balcony
        ? 'с балконом'
        : home && landArea
          ? 'на участке ' + formatted(landArea) + ' м²'
          : plot && a.land_status === 'ИЖС'
            ? 'под ИЖС'
            : category === 'parking' && yes(a.heating)
              ? 'с отоплением'
              : '';
  const title = [opening, size, feature].filter(Boolean).join(' ');
  const intro =
    [opening, size ? 'площадью ' + size : '', level].filter(Boolean).join(' ') +
    '.';
  const details: string[] = [];
  if (home) {
    if (landArea)
      details.push('Площадь участка — ' + formatted(landArea) + ' м².');
    if (floors) details.push('Этажей — ' + floors + '.');
    if (rooms)
      details.push(
        'Комнат — ' +
          rooms +
          (bedrooms ? ', из них спален — ' + bedrooms : '') +
          '.',
      );
    else if (bedrooms) details.push('Спален — ' + bedrooms + '.');
  }
  const totalRooms = count(a.rooms_in_apartment);
  if (category === 'room' && totalRooms)
    details.push('Комнат в квартире — ' + totalRooms + '.');
  if (apartment || home) {
    const measures = [
      living && 'жилая площадь — ' + formatted(living) + ' м²',
      kitchen && 'кухня — ' + formatted(kitchen) + ' м²',
    ]
      .filter(Boolean)
      .join(', ');
    if (measures) details.push(upper(measures) + '.');
  }
  if (plot && clean(a.land_status))
    details.push('Разрешённое использование — ' + clean(a.land_status) + '.');
  if (plot && a.land_access === 'asphalt')
    details.push('К участку ведёт асфальтированная дорога.');
  if (home || plot) {
    const extras = [
      yes(a.bathhouse) && 'баня',
      yes(a.swimming_pool) && 'бассейн',
      yes(a.gazebo) && 'беседка',
      yes(a.terrace) && 'терраса',
      yes(a.barbecue) && 'мангал',
      home && yes(a.garage_on_site) && 'гараж',
    ].filter((item): item is string => Boolean(item));
    if (extras.length)
      details.push('На участке есть ' + list.format(extras) + '.');
    const utilities = [
      yes(a.electricity) && 'электричество',
      yes(a.water_supply) && 'водоснабжение',
      yes(a.sewerage) && 'канализация',
      (a.country_gas_source === 'connected' ||
        (!a.country_gas_source && yes(a.gas_supply))) &&
        'газ',
    ].filter((item): item is string => Boolean(item));
    if (utilities.length) details.push('Есть ' + list.format(utilities) + '.');
  }
  const amenities: string[] = [];
  if (apartment || home || category === 'room') {
    if (yes(a.furniture) || yes(a.room_furniture)) amenities.push('мебель');
    if (yes(a.kitchen_furniture) && !yes(a.furniture))
      amenities.push('кухонный гарнитур');
    if (yes(a.air_conditioning)) amenities.push('кондиционер');
    if (yes(a.dishwasher)) amenities.push('посудомоечная машина');
    if (balcony) amenities.push('балкон');
    if (loggia && !home) amenities.push('лоджия');
  }
  if (category === 'parking') {
    if (yes(a.heating)) amenities.push('отопление');
    if (yes(a.ventilation)) amenities.push('вентиляция');
    if (yes(a.security)) amenities.push('охрана');
  }
  if (category === 'commercial' && !plot) {
    const height = positive(a.ceiling_height);
    if (height) details.push('Высота потолков — ' + formatted(height) + ' м.');
    if (yes(a.commercial_has_parking)) amenities.push('парковка');
    if (yes(a.commercial_has_separate_entrance) || yes(a.separate_entrance))
      amenities.push('отдельный вход');
  }
  if (amenities.length) details.push('Есть ' + list.format(amenities) + '.');
  const metro = clean(a.metro);
  const walk = count(a.metro_walk_minutes);
  const transit = count(a.metro_transit_minutes);
  const route = walk
    ? walk + ' мин пешком'
    : transit
      ? transit + ' мин на транспорте'
      : '';
  const location = [
    address && 'Адрес — ' + address + '.',
    metro &&
      (route
        ? 'До метро «' + metro + '» — ' + route + '.'
        : 'Метро «' + metro + '».'),
  ]
    .filter(Boolean)
    .join(' ');
  const price = positive(facts.price);
  const closing = price
    ? (rent ? 'Аренда — ' : 'Цена — ') +
      formatted(price) +
      ' ₽' +
      (daily ? ' в сутки' : rent ? ' в месяц' : '') +
      '.'
    : '';
  const text = [intro, details.join(' '), location, closing]
    .filter(Boolean)
    .join('\n\n');
  const error = descriptionError(title) || descriptionError(text);
  if (error) throw new Error(error);
  if (
    title.length < 3 ||
    title.length > 200 ||
    text.length < 15 ||
    text.length > LISTING_DESCRIPTION_LIMIT
  )
    throw new Error('Уточните данные объекта и попробуйте ещё раз.');
  return { title, text };
}
