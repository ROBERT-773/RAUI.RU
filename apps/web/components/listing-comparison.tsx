import type { ListingCard } from '@raui/types/product';
import { useState } from 'react';
import {
  attributeLabels,
  dealLabel,
  formatListingPrice,
  listingAttributeValue,
  localizedListingTitle,
  pricePeriod,
  searchCategories,
} from '../lib/labels';
import styles from './listing-comparison.module.css';

type Item = Pick<
  ListingCard,
  'id' | 'title' | 'price' | 'deal_type' | 'category' | 'attributes' | 'address'
>;
const unspecified = 'Не указано';
const fields = [
  'area',
  'room_area',
  'rooms',
  'rooms_in_apartment',
  'floor',
  'floors',
  'living_area',
  'kitchen_area',
  'renovation',
  'ceiling_height',
  'land_area',
  'land_category',
  'land_access',
  'country_heating_type',
  'commercial_property_type',
  'commercial_building_class',
  'commercial_access',
  'commercial_has_parking',
  'parking_unit_type',
  'parking_facility_type',
  'security',
  'rent_deposit',
  'rent_commission',
];

function asNumber(value: unknown) {
  const number =
    typeof value === 'string' && /^-?\d+(?:[.,]\d+)?$/.test(value.trim())
      ? Number(value.replace(',', '.'))
      : value;
  return typeof number === 'number' && Number.isFinite(number) ? number : null;
}

function priceOf(item: Item, perMetre = false) {
  const price = asNumber(item.price);
  if (price === null || price <= 0) return unspecified;
  if (!perMetre) return formatListingPrice(price, item.deal_type);
  const { room_area, area, land_area, commercial_property_type } =
    item.attributes;
  const size = asNumber(
    item.category === 'room'
      ? room_area
      : item.category === 'land'
        ? (area ?? land_area)
        : area,
  );
  if (
    size === null ||
    size <= 0 ||
    (item.deal_type === 'long_rent' && commercial_property_type === 'Коворкинг')
  )
    return unspecified;
  const rate = price / size;
  if (!Number.isFinite(rate)) return unspecified;
  return rate < 1
    ? 'Менее 1\u00a0₽' + pricePeriod(item.deal_type)
    : formatListingPrice(rate, item.deal_type);
}

function fieldOf(item: Item, key: string) {
  const value = item.attributes[key];
  if (value == null || String(value).trim() === '') return unspecified;
  const number = asNumber(value);
  return number === null
    ? listingAttributeValue(key, value)
    : number.toLocaleString('ru-RU');
}

export function ListingComparison({ items }: { items: Item[] }) {
  const [onlyDifferent, setOnlyDifferent] = useState(false);
  const rows = [
    {
      label: 'Цена',
      values: items.map((item) => priceOf(item)),
      required: true,
    },
    {
      label: 'Цена за м²',
      values: items.map((item) => priceOf(item, true)),
      required: true,
    },
    {
      label: 'Сделка',
      values: items.map((item) => dealLabel(item.deal_type) ?? unspecified),
    },
    {
      label: 'Категория',
      values: items.map(
        (item) =>
          searchCategories.find((c) => c.code === item.category)?.label ??
          unspecified,
      ),
    },
    ...fields.map((key) => ({
      label: attributeLabels[key] ?? key,
      values: items.map((item) => fieldOf(item, key)),
    })),
  ]
    .filter(
      ({ values }) =>
        !onlyDifferent || items.length < 2 || new Set(values).size > 1,
    )
    .filter(
      (row) =>
        'required' in row || row.values.some((value) => value !== unspecified),
    );
  return (
    <section className={styles.comparison}>
      {items.length > 1 && (
        <label>
          <input
            type="checkbox"
            checked={onlyDifferent}
            onChange={(event) => setOnlyDifferent(event.target.checked)}
          />
          Только различия
        </label>
      )}
      <div
        className={styles.scroll}
        role="region"
        aria-label="Параметры объектов"
        tabIndex={0}
      >
        <table>
          <caption>Сравнение объектов</caption>
          <thead>
            <tr>
              <th scope="col">Параметр</th>
              {items.map((item) => (
                <th scope="col" key={item.id}>
                  {localizedListingTitle(item.title)}
                  {item.address && item.address !== item.title && (
                    <small>{item.address}</small>
                  )}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map(({ label, values }) => (
              <tr key={label}>
                <th scope="row">{label}</th>
                {items.map((item, index) => (
                  <td key={item.id}>{values[index]}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {!rows.length && (
        <p role="status">Различий в указанных параметрах нет.</p>
      )}
    </section>
  );
}
