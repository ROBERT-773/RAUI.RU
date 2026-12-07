import type { SaleType } from '@raui/types/product';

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
  area: 'Площадь, м²',
  rooms: 'Комнаты',
  floor: 'Этаж',
  floors: 'Этажей в доме',
  building_year: 'Год постройки',
  building_type: 'Тип дома',
  window_view: 'Вид из окон',
  security: 'Охрана',
  land_area: 'Площадь участка, м²',
  land_status: 'Статус земли',
  intercom: 'Домофон',
  concierge: 'Консьерж',
  gated_territory: 'Закрытая территория',
  electricity: 'Электричество',
  gas_supply: 'Газ',
  water_supply: 'Водоснабжение',
  sewerage: 'Канализация',
  heating: 'Отопление',
  garage_on_site: 'Гараж',
  bathhouse: 'Баня',
  swimming_pool: 'Бассейн',
  renovation: 'Ремонт',
  bathroom: 'Санузел',
  balcony: 'Балкон',
  loggia: 'Лоджия',
  balcony_count: 'Балконы, шт.',
  loggia_count: 'Лоджии, шт.',
  ceiling_height: 'Высота потолков, м',
  elevator: 'Лифт',
  parking: 'Парковка',
  furniture: 'Мебель',
  kitchen_furniture: 'Мебель на кухне',
  room_furniture: 'Мебель в комнатах',
  dishwasher: 'Посудомоечная машина',
  equipment: 'Техника',
  mortgage: 'Ипотека',
  market: 'Рынок',
  metro: 'Метро',
  metro_walk_minutes: 'Пешком до метро, мин',
  kitchen_area: 'Площадь кухни, м²',
  living_area: 'Жилая площадь, м²',
  room_details: 'Площади и планировка комнат',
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

export const pricePeriod = (dealType: string) => {
  if (dealType === 'long_rent') return ' / мес.';
  if (dealType === 'short_rent') return ' / сутки';
  return '';
};

export const formatListingPrice = (price: number | string, dealType: string) =>
  new Intl.NumberFormat('ru-RU', {
    style: 'currency',
    currency: 'RUB',
    maximumFractionDigits: 0,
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
