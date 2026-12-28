import {
  apartmentRentalAmenities,
  commercialLeaseTypes,
  houseOffers,
  type CommercialLeaseType,
  type HouseOffer,
  type SaleType,
} from '@raui/types/product';
import {
  accessibilityFieldLabels,
  accessibilityWidthLabels,
  isAccessibilityDoor,
} from './listing-accessibility';
import { readRoomDetails, roomLayoutLabels } from './listing-room-details';

export const commercialLeaseTypeLabels = {
  direct: 'Прямая аренда',
  sublease: 'Субаренда',
} satisfies Record<CommercialLeaseType, string>;

export function readCommercialLeaseType(
  value: unknown,
): CommercialLeaseType | undefined {
  return commercialLeaseTypes.find((type) => type === value);
}

export function readCommercialLeaseTypes(
  value: unknown,
): CommercialLeaseType[] | undefined {
  if (!Array.isArray(value)) return;
  const selected = commercialLeaseTypes.filter((type) => value.includes(type));
  return selected.length ? selected : undefined;
}

export const houseOfferLabels = {
  whole: 'Дом целиком',
  part: 'Часть дома',
} satisfies Record<HouseOffer, string>;

export function readHouseOffer(value: unknown): HouseOffer | undefined {
  return houseOffers.find((offer) => offer === value);
}

export function houseOfferFieldLabel(deal?: string): string {
  return deal === 'long_rent' ? 'Что сдаётся' : 'Что продаётся';
}

export function listingContactCopy(deal?: string) {
  if (deal === 'long_rent' || deal === 'short_rent') {
    return {
      label: 'Автор объявления',
      action: 'Связаться с автором',
      message: 'Сообщение автору',
      callsDisabled: 'Автор отключил звонки по этому объявлению.',
    };
  }
  return {
    label: 'Продавец',
    action: 'Связаться с продавцом',
    message: 'Сообщение продавцу',
    callsDisabled: 'Продавец отключил звонки по этому объявлению.',
  };
}

export const searchCategories = [
  { code: 'apartment', label: 'Квартиры', genitive: 'квартир' },
  { code: 'room', label: 'Комнаты', genitive: 'комнат' },
  { code: 'aparthotel', label: 'Апартаменты', genitive: 'апартаментов' },
  { code: 'new_build', label: 'Новостройки', genitive: 'новостроек' },
  { code: 'secondary', label: 'Вторичное жильё', genitive: 'вторичного жилья' },
  { code: 'house', label: 'Дома', genitive: 'домов' },
  { code: 'townhouse', label: 'Таунхаусы', genitive: 'таунхаусов' },
  { code: 'land', label: 'Участки', genitive: 'участков' },
  {
    code: 'commercial',
    label: 'Коммерческая недвижимость',
    genitive: 'коммерческой недвижимости',
  },
  { code: 'parking', label: 'Паркинг', genitive: 'машино-мест' },
];

export const mapZoomTitles = {
  zoomInTitle: 'Увеличить масштаб',
  zoomOutTitle: 'Уменьшить масштаб',
};

export const attributeLabels: Record<string, string> = {
  ...accessibilityFieldLabels,
  area: 'Площадь, м²',
  rooms: 'Комнаты',
  rooms_in_apartment: 'Комнат в квартире',
  rooms_for_rent: 'Комнат в аренду',
  room_area: 'Площадь комнаты, м²',
  floor: 'Этаж',
  floors: 'Этажей в доме',
  building_year: 'Год постройки',
  building_type: 'Тип дома',
  window_view: 'Вид из окон',
  security: 'Охрана',
  ventilation: 'Вентиляция',
  land_area: 'Площадь участка, м²',
  land_category: 'Категория земли',
  land_access: 'Подъезд к участку',
  land_shape: 'Форма участка',
  land_status: 'Статус земли',
  intercom: 'Домофон',
  concierge: 'Консьерж',
  gated_territory: 'Закрытая территория',
  electricity: 'Электричество',
  gas_supply: 'Газ',
  country_gas_source: 'Газоснабжение',
  water_supply: 'Водоснабжение',
  water_source: 'Источник воды',
  sewerage_type: 'Тип канализации',
  sewerage: 'Канализация',
  heating: 'Отопление',
  garage_on_site: 'Гараж',
  bathhouse: 'Баня',
  swimming_pool: 'Бассейн',
  barbecue: 'Мангал',
  terrace: 'Терраса',
  gazebo: 'Беседка',
  fence: 'Забор',
  country_house_use: 'Назначение дома',
  country_house_material: 'Материал дома',
  country_heating_type: 'Тип отопления',
  country_bedroom_count: 'Количество спален',
  country_indoor_bathroom: 'Санузел в доме',
  renovation: 'Ремонт',
  bathroom: 'Санузел',
  bathroom_area: 'Площадь санузлов, м²',
  balcony: 'Балкон',
  loggia: 'Лоджия',
  balcony_count: 'Балконы, шт.',
  loggia_count: 'Лоджии, шт.',
  ceiling_height: 'Высота потолков, м',
  elevator: 'Лифт',
  parking: 'Парковка',
  parking_unit_type: 'Тип объекта',
  parking_facility_type: 'Вид паркинга',
  parking_status: 'Статус',
  fire_suppression: 'Пожаротушение',
  furniture: 'Мебель',
  kitchen_furniture: 'Мебель на кухне',
  room_furniture: 'Мебель в комнатах',
  dishwasher: 'Посудомоечная машина',
  ...apartmentRentalAmenities,
  equipment: 'Техника',
  mortgage: 'Ипотека',
  market: 'Рынок',
  metro: 'Метро',
  metro_walk_minutes: 'Пешком до метро, мин',
  metro_transit_minutes: 'До метро на транспорте, мин',
  kitchen_area: 'Площадь кухни, м²',
  living_area: 'Жилая площадь, м²',
  room_details: 'Площади и планировка комнат',
  apartment_layout: 'Планировка квартиры',
  passenger_elevators: 'Пассажирские лифты',
  freight_elevators: 'Грузовые лифты',
  separate_bathrooms: 'Раздельные санузлы',
  combined_bathrooms: 'Совмещённые санузлы',
  internet: 'Интернет',
  air_conditioning: 'Кондиционер',
  refrigerator: 'Холодильник',
  washing_machine: 'Стиральная машина',
  television: 'Телевизор',
  okrug: 'Округ',
  highway: 'Шоссе',
  highway_distance: 'До шоссе, км',
  commercial_property_type: 'Тип коммерческого помещения',
  commercial_building_use: 'Тип здания',
  commercial_wall_material: 'Материал стен',
  commercial_access: 'Доступ',
  commercial_has_parking: 'Парковка на объекте',
  commercial_building_class: 'Класс здания',
  commercial_finish: 'Отделка помещения',
  automatic_gates: 'Автоматические ворота',
  separate_entrance: 'Отдельный вход',
  rent_deposit: 'Залог, ₽',
  rent_commission: 'Комиссия, %',
  utilities_included: 'Коммунальные платежи включены',
  guest_capacity: 'Вместимость, человек',
  rental_available_from: 'Начало доступности',
  rental_available_until: 'Конец доступности',
  rental_minimum_nights: 'Минимальный срок аренды, ночей',
  allows_children: 'Можно с детьми',
  allows_pets: 'Можно с животными',
  allows_smoking: 'Можно курить',
};
export const attributeValue = (value: unknown) =>
  typeof value === 'boolean' ? (value ? 'Да' : 'Нет') : String(value ?? '—');

export const listingOptionLabels: Record<
  string,
  Readonly<Record<string, string>>
> = {
  land_category: {
    settlement: 'Земли населённых пунктов',
    agricultural: 'Земли сельскохозяйственного назначения',
    industrial: 'Земли промышленности и спецназначения',
    protected: 'Земли особо охраняемых территорий и объектов',
    forest: 'Земли лесного фонда',
    water: 'Земли водного фонда',
    reserve: 'Земли запаса',
  },
  land_status: { Садоводство: 'Садоводство (СНТ)' },
  land_access: {
    asphalt: 'Асфальт',
    gravel: 'Щебень или гравий',
    dirt: 'Грунтовая дорога',
    none: 'Нет подъезда',
  },
  land_shape: {
    rectangular: 'Прямоугольная',
    square: 'Квадратная',
    irregular: 'Неправильная',
    other: 'Другая',
  },
  commercial_building_use: {
    warehouse: 'Склад',
    shopping_center: 'Торговый центр',
    standalone: 'Отдельно стоящее здание',
    street_retail: 'Стрит-ритейл',
    business_center: 'Бизнес-центр',
    office_building: 'Офисное здание',
    administrative_building: 'Административное здание',
    mixed_use: 'Многофункциональный комплекс',
    flexible_use: 'Здание свободного назначения',
    residential_building: 'Жилое здание',
    mansion: 'Особняк',
  },
  commercial_access: {
    open: 'Открытый',
    passes: 'По пропускам',
  },
  parking_unit_type: {
    garage: 'Гараж',
    parking_space: 'Машино-место',
    box: 'Бокс',
  },
  parking_facility_type: {
    ground: 'Наземный',
    multilevel: 'Многоуровневый',
    underground: 'Подземный',
  },
  parking_status: {
    owned: 'Собственность',
    cooperative: 'Кооператив',
    negotiable: 'По договорённости',
  },
  country_house_use: {
    seasonal: 'Сезонное проживание',
    permanent: 'Постоянное проживание',
  },
  country_house_material: {
    brick: 'Кирпичный',
    wood: 'Деревянный',
    monolithic: 'Монолитный',
    panel: 'Панельный',
    frame: 'Каркасный',
    aerated_concrete: 'Газобетон',
    gas_silicate: 'Газосиликат',
    foam_concrete: 'Пенобетон',
  },
  country_heating_type: {
    central_gas: 'Центральное газовое',
    coal: 'Угольное',
    stove: 'Печное',
    fireplace: 'Камин',
    electric: 'Электрическое',
    autonomous_gas: 'Автономное газовое',
    diesel: 'Дизельное',
    solid_fuel_boiler: 'Твердотопливный котёл',
    none: 'Без отопления',
  },
  country_gas_source: {
    connected: 'Подключён',
    connection_possible: 'Можно подключить',
    gasholder: 'Газгольдер',
    none: 'Нет газа',
  },
};

export function listingAttributeValue(code: string, value: unknown): string {
  if (code === 'room_details') {
    const rooms = readRoomDetails(value).flatMap(({ area, layout }, index) => {
      const details = [
        area && area.toLocaleString('ru-RU') + ' м²',
        layout && roomLayoutLabels[layout].toLowerCase(),
      ].filter(Boolean);
      return details.length
        ? ['Комната ' + (index + 1) + ' — ' + details.join(', ')]
        : [];
    });
    return rooms.join(' · ') || 'Не указано';
  }
  if (
    isAccessibilityDoor(code) &&
    typeof value === 'string' &&
    Object.hasOwn(accessibilityWidthLabels, value)
  )
    return accessibilityWidthLabels[value]!;
  if (typeof value === 'string' && Object.hasOwn(listingOptionLabels, code)) {
    const options = listingOptionLabels[code];
    if (options && Object.hasOwn(options, value))
      return options[value] ?? value;
  }
  return attributeValue(value);
}

export function localizedListingTitle(title: string) {
  return title.replace(/(\d)\.(\d+)(?=\s*м²)/gu, '$1,$2');
}

export function listingDisplayNumber(value: unknown): number | null {
  const number =
    typeof value === 'string' && /^-?\d+(?:[.,]\d+)?$/.test(value.trim())
      ? Number(value.replace(',', '.'))
      : value;
  return typeof number === 'number' && Number.isFinite(number) ? number : null;
}

export const pricePeriod = (dealType: string) => {
  if (dealType === 'long_rent') return ' / мес.';
  if (dealType === 'short_rent') return ' / сутки';
  return '';
};

export const formatListingPrice = (
  price: number | string,
  dealType: string,
  maximumFractionDigits = 0,
) =>
  new Intl.NumberFormat('ru-RU', {
    style: 'currency',
    currency: 'RUB',
    minimumFractionDigits: 0,
    maximumFractionDigits,
  }).format(Number(price)) + pricePeriod(dealType);

const dealLabels: Record<string, string | undefined> = {
  sale: 'Продажа',
  long_rent: 'Долгосрочная аренда',
  short_rent: 'Посуточная аренда',
};

export const dealLabel = (dealType: string) => dealLabels[dealType];

export const saleTypeOptions = [
  { value: 'direct', label: 'Прямая продажа' },
  { value: 'alternative', label: 'Альтернативная продажа' },
] as const satisfies readonly { value: SaleType; label: string }[];

export const saleTypeOption = (value: unknown) =>
  saleTypeOptions.find((option) => option.value === value);
