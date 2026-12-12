'use client';

import { useState } from 'react';
import { searchCategories } from '../lib/labels';
import {
  apartmentSaleGroup,
  apartmentSaleGroupLabel,
} from '../lib/search-category';
import styles from './home-property-search.module.css';

const dealOptions = [
  ['sale', 'Купить'],
  ['long_rent', 'Снять надолго'],
  ['short_rent', 'Посуточно'],
] as const;

export default function HomePropertySearch({
  regionCode,
  formId,
}: {
  regionCode?: string | undefined;
  formId: string;
}) {
  const [deal, setDeal] = useState<(typeof dealOptions)[number][0]>('sale');
  const [category, setCategory] = useState<string>(apartmentSaleGroup);
  return (
    <form
      id={formId}
      action="/search"
      method="get"
      className={styles.form}
      role="search"
      aria-label="Поиск недвижимости"
    >
      {regionCode && <input name="region" type="hidden" value={regionCode} />}
      <fieldset className={styles.deals}>
        <legend className={styles.hidden}>Тип сделки</legend>
        {dealOptions.map(([value, label]) => (
          <label key={value} className={styles.deal}>
            <input
              className={styles.hidden}
              type="radio"
              name="deal"
              value={value}
              checked={value === deal}
              onChange={() => {
                setDeal(value);
                if (value !== 'sale' && category === apartmentSaleGroup)
                  setCategory('apartment');
              }}
            />
            <span>{label}</span>
          </label>
        ))}
      </fieldset>
      <div className={styles.controls}>
        <select
          name={category === apartmentSaleGroup ? 'categoryGroup' : 'category'}
          value={category}
          onChange={(event) => setCategory(event.currentTarget.value)}
          aria-label="Тип недвижимости"
          className={styles.category}
        >
          <option value="">Вся недвижимость</option>
          {deal === 'sale' && (
            <option value={apartmentSaleGroup}>
              {apartmentSaleGroupLabel}
            </option>
          )}
          {searchCategories.map(({ code, label }) => (
            <option value={code} key={code}>
              {label}
            </option>
          ))}
        </select>
        <div className={styles.query}>
          <input
            name="q"
            type="search"
            aria-label="Город, ЖК, район, метро или адрес"
            placeholder="Город, ЖК, район, метро или адрес"
            maxLength={200}
          />
          <button type="submit" className={styles.submit} aria-label="Найти">
            <span aria-hidden="true" />
          </button>
        </div>
        <button
          type="submit"
          name="filters"
          value="1"
          className={styles.filters}
        >
          Фильтры
        </button>
        <button type="submit" name="mode" value="map" className={styles.map}>
          На карте
        </button>
      </div>
    </form>
  );
}
