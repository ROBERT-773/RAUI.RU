import { descriptionError } from '@raui/config/listing-text';
import { compareListings } from './listing-comparison';

export type DescriptionFacts = {
  title: string;
  deal: string;
  category: string;
  price: string;
  address: string;
  attributes: Record<string, unknown>;
  features?: string[];
};
export type CopyPlatform = 'raui' | 'cian' | 'avito' | 'social';
export type ListingCopy = { text: string; titles: string[]; analysis: string };

function positive(value: unknown) {
  if (typeof value !== 'number' && typeof value !== 'string') return;
  const n = Number(String(value).trim().replace(',', '.'));
  if (Number.isFinite(n) && n > 0) return n;
}
function formatted(value: number) {
  return value.toLocaleString('ru-RU').replace(/\s/g, ' ');
}
function clean(value: string) {
  return value
    .trim()
    .replace(/\s+/g, ' ')
    .replace(/[.,!;?]+$/u, '');
}
function upper(value: string) {
  return value.charAt(0).toUpperCase() + value.slice(1);
}
const propertyNames: Record<string, string> = {
  room: 'комната',
  house: 'дом',
  townhouse: 'таунхаус',
  land: 'земельный участок',
  commercial: 'коммерческая недвижимость',
  parking: 'объект паркинга',
};
const limits = { raui: 3000, cian: 3000, avito: 650, social: 950 };

function checkText(value: string) {
  const error = descriptionError(value);
  if (error) throw new Error(error);
}
// Omit secondary details only at sentence boundaries. Never cut an address, price or word.
function fit(
  required: string[],
  optional: string[],
  end: string[],
  limit: number,
) {
  const lines = required.filter(Boolean);
  const render = () => [...lines, ...end].filter(Boolean).join('\n\n');
  if (render().length > limit)
    throw new Error(
      'Сократите адрес или особенности объекта для выбранного формата.',
    );
  for (const item of optional.filter(Boolean)) {
    lines.push(item);
    if (render().length > limit) lines.pop();
  }
  return render();
}
export function composeCopy(
  facts: DescriptionFacts,
  platform: CopyPlatform,
): ListingCopy {
  const { category, deal, attributes: a } = facts;
  const apartment = [
    'apartment',
    'secondary',
    'new_build',
    'aparthotel',
  ].includes(category);
  const area = positive(
    category === 'room'
      ? a.room_area
      : category === 'land'
        ? a.land_area
        : a.area,
  );
  const address = clean(facts.address);
  if (!area && !address)
    throw new Error(
      'Укажите адрес или площадь объекта, чтобы составить описание.',
    );
  const rooms = positive(a.rooms),
    floor = positive(a.floor),
    floors = positive(a.floors);
  const rent = deal === 'long_rent' || deal === 'short_rent' || deal === 'rent';
  const studio =
    a.studio === true || a.studio === 'true' || a.rooms === 'studio';
  const plural = category === 'aparthotel' && !studio;
  const action = rent
    ? plural
      ? 'Сдаются'
      : 'Сдаётся'
    : plural
      ? 'Продаются'
      : 'Продаётся';
  const layout =
    rooms && Number.isInteger(rooms)
      ? rooms + '-комнатн' + (plural ? 'ые ' : 'ая ')
      : '';
  const subject = apartment
    ? studio
      ? 'студия'
      : layout +
        (plural ? 'апартаменты' : 'квартира') +
        (category === 'new_build' ? ' в новостройке' : '')
    : category === 'parking' && a.parking_unit_type === 'garage'
      ? 'гараж'
      : category === 'parking' && a.parking_unit_type === 'parking_space'
        ? 'машино-место'
        : (propertyNames[category] ?? 'объект недвижимости');
  const size = area ? formatted(area) + ' м²' : '';
  const level =
    floor && Number.isInteger(floor) && category !== 'land'
      ? 'на ' +
        floor +
        '-м этаже' +
        (floors && Number.isInteger(floors) && floors >= floor
          ? ' ' + floors + '-этажного дома'
          : '')
      : '';
  const intro =
    [
      action,
      deal === 'short_rent' ? 'посуточно' : '',
      subject,
      area ? 'площадью ' + size : '',
      level,
    ]
      .filter(Boolean)
      .join(' ') + '.';

  const yes = (v: unknown) => v === true || v === 'true';
  const living = positive(a.living_area),
    kitchen = positive(a.kitchen_area);
  const kitchenShare = kitchen && area && kitchen * 4 === area;
  const metrics = [
    apartment && living ? 'Жилая площадь — ' + formatted(living) + ' м².' : '',
    apartment && kitchen
      ? 'Кухня — ' +
        formatted(kitchen) +
        ' м²' +
        (kitchenShare && platform === 'raui'
          ? ', четверть всей площади квартиры.'
          : '.')
      : '',
  ]
    .filter(Boolean)
    .join(' ');
  const furnished =
    yes(a.furniture) ||
    a.finish === 'fine_with_furniture' ||
    (yes(a.room_furniture) && yes(a.kitchen_furniture));
  const options = [
    furnished
      ? 'с мебелью'
      : yes(a.room_furniture)
        ? 'мебель в комнатах'
        : yes(a.kitchen_furniture)
          ? 'кухонный гарнитур'
          : '',
    yes(a.air_conditioning) ? 'кондиционер' : '',
    yes(a.dishwasher) ? 'посудомоечная машина' : '',
    yes(a.balcony) || positive(a.balcony_count) ? 'балкон' : '',
    yes(a.loggia) || positive(a.loggia_count) ? 'лоджия' : '',
  ];
  const features = [
    ...new Set(
      [...(facts.features ?? []), ...options]
        .map((v) => upper(clean(v)))
        .filter(Boolean),
    ),
  ];
  const metro = typeof a.metro === 'string' ? clean(a.metro) : '';
  const minutes = positive(a.metro_walk_minutes);
  checkText([facts.title, address, metro, ...features].join('\n'));
  const { ranked, analysis, places } = compareListings(facts, features);
  const [lead, ...other] = ranked;
  const focus = lead && lead.length <= 48 ? lead : '';
  const windows = lead === 'Заменены окна' || lead === 'Окна заменены';
  const detail =
    windows && apartment
      ? 'В квартире ' + lead.toLowerCase() + '.'
      : lead === 'С мебелью'
        ? upper(subject) + ' с мебелью.'
        : lead
          ? lead + '.'
          : '';
  const transit = metro
    ? minutes
      ? 'До метро «' + metro + '» — ' + minutes + ' мин пешком.'
      : 'Метро «' + metro + '».'
    : '';
  const price = positive(facts.price);
  const period = deal === 'short_rent' ? ' в сутки' : rent ? ' в месяц' : '';
  const money = price ? formatted(price) + ' ₽' + period : '';
  const titles = [
    windows
      ? upper(subject) + ' с заменёнными окнами'
      : focus
        ? upper(subject) + ' — ' + focus[0]!.toLowerCase() + focus.slice(1)
        : '',
    metro && minutes
      ? upper(subject) +
        ' · ' +
        minutes +
        ' мин пешком до метро «' +
        metro +
        '»'
      : '',
    apartment && kitchen && level
      ? upper(subject) +
        ' с кухней ' +
        formatted(kitchen) +
        ' м² на ' +
        floor +
        '-м этаже'
      : level
        ? upper(subject) + ' ' + level
        : '',
    [
      upper(subject),
      size,
      deal === 'short_rent' ? 'посуточно' : rent ? 'в аренду' : 'на продажу',
    ]
      .filter(Boolean)
      .join(' '),
    address ? upper(subject) + ' · ' + address : '',
    money ? upper(subject) + ' за ' + money : '',
    (rent ? 'Аренда' : 'Продажа') + ' · ' + upper(subject),
    upper(subject),
  ].filter((v) => v && v.length <= 200 && !descriptionError(v));
  const social = platform === 'social',
    cian = platform === 'cian',
    short = platform === 'avito';
  const addressLine = address
    ? (cian ? 'Адрес — ' : '📍 ') + address + '.'
    : '';
  const nearby = [
    transit ? (cian ? '' : '🚇 ') + transit : '',
    places ? (cian ? '' : '🏫 ') + places : '',
  ]
    .filter(Boolean)
    .join('\n');
  const offer =
    deal === 'short_rent' ? 'Посуточно' : rent ? 'Аренда' : 'Продажа';
  const heading = social
    ? '🔑 ' + [offer, subject, size].filter(Boolean).join(' · ')
    : short
      ? [upper(subject), size, offer.toLowerCase()].filter(Boolean).join(' · ')
      : cian
        ? intro
        : '🔑 ' + intro;
  const body =
    (social || short) && level && floor
      ? 'Этаж ' +
        floor +
        (floors && floors >= floor ? ' из ' + floors : '') +
        '.'
      : '';
  const extras = other
    .filter((v) => !(places && v === 'Рядом парк' && places.includes('парка')))
    .map((v) => {
      if (v === 'С мебелью')
        return apartment
          ? 'В квартире есть мебель.'
          : 'Объект предлагается с мебелью.';
      if (
        ['Кондиционер', 'Посудомоечная машина', 'Лоджия', 'Балкон'].includes(v)
      )
        return 'Есть ' + v.toLowerCase() + '.';
      return v + '.';
    })
    .join(' ');
  const closing = money
    ? (cian ? (rent ? 'Аренда — ' : 'Стоимость — ') : '💰 ') + money + '.'
    : '';
  const summary = [detail, body].filter(Boolean).join(' ');
  const text = short
    ? fit(
        [heading, summary, closing, addressLine],
        [transit, extras],
        [],
        limits.avito,
      )
    : social
      ? fit(
          [heading, summary, addressLine],
          [nearby, [metrics, extras].filter(Boolean).join(' ')],
          [closing, 'Напишите, чтобы договориться о просмотре.'],
          limits.social,
        )
      : fit(
          [heading, detail, addressLine],
          [[metrics, extras].filter(Boolean).join(' '), nearby],
          [closing],
          limits[platform],
        );
  checkText(text);
  return { text, titles: [...new Set(titles)].slice(0, 3), analysis };
}

// Local mock. No listing or address data is sent to third parties.
export async function generateListingCopy(
  facts: DescriptionFacts,
  platform: CopyPlatform,
): Promise<ListingCopy> {
  const input = structuredClone(facts);
  await new Promise((resolve) => setTimeout(resolve, 850));
  return composeCopy(input, platform);
}
