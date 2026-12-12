'use client';

import { useState } from 'react';
import { homeSearchDefinition } from '../lib/home-search-definition';
import { searchCategories } from '../lib/labels';
import { apartmentSaleGroup } from '../lib/search-category';
import { encodeSearchDefinition } from '../lib/search-url-definition';
import HomeSearchAutocomplete, {
  type HomeSearchChoice,
} from './home-search-autocomplete';
import HomeStickySearch from './home-sticky-search';
import { supportsProjectFilters } from './project-search-filters';
import styles from './home-property-search.module.css';

const dealOptions = [
  ['sale', 'Купить'],
  ['long_rent', 'Снять'],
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
  const [query, setQuery] = useState<{
    value: string;
    choice?: HomeSearchChoice | undefined;
  }>({ value: '' });
  const allowComplex = supportsProjectFilters(
    deal,
    category === apartmentSaleGroup ? undefined : category,
  );
  const definition = homeSearchDefinition({
    choice: query.choice,
    deal,
    category,
    regionCode,
    allowComplex,
  });

  function changeQuery(value: string, choice?: HomeSearchChoice) {
    setQuery({ value, choice });
  }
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
      {definition && (
        <input
          name="definition"
          type="hidden"
          value={encodeSearchDefinition(definition)}
        />
      )}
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
        <div className={styles.categoryField}>
          <select
            name={
              category === apartmentSaleGroup ? 'categoryGroup' : 'category'
            }
            value={category}
            onChange={(event) => setCategory(event.currentTarget.value)}
            aria-label="Тип недвижимости"
            className={styles.category}
          >
            <option value="">Вся недвижимость</option>
            {deal === 'sale' && (
              <option value={apartmentSaleGroup}>Квартиры и новостройки</option>
            )}
            {searchCategories.map(({ code, label }) => (
              <option value={code} key={code}>
                {label}
              </option>
            ))}
          </select>
          <svg
            viewBox="0 0 16 16"
            fill="none"
            aria-hidden="true"
            className={styles.chevron}
          >
            <path d="m4 6 4 4 4-4" />
          </svg>
        </div>
        <div className={styles.query}>
          <HomeSearchAutocomplete
            name="q"
            value={query.value}
            onChange={changeQuery}
            regionCode={regionCode}
            allowComplex={allowComplex}
          />
          <button type="submit" className={styles.submit}>
            <svg viewBox="0 0 20 20" fill="none" aria-hidden="true">
              <path d="M13.5 13.5 17 17m-1.6-7.9a6.3 6.3 0 1 1-12.6 0 6.3 6.3 0 0 1 12.6 0Z" />
            </svg>
            Найти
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
      <HomeStickySearch
        formId={formId}
        query={query.value}
        onQueryChange={changeQuery}
        regionCode={regionCode}
        allowComplex={allowComplex}
      />
    </form>
  );
}
