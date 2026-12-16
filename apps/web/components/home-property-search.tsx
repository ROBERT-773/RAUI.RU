'use client';

import { useState, useSyncExternalStore } from 'react';
import { Search } from 'lucide-react';
import {
  readLocalityPreference,
  subscribeRegion,
  readRegionPreference,
} from '../lib/region-preference';
import { isListingScenario } from '@raui/types/product';
import { searchCategories } from '../lib/labels';
import { apartmentSaleGroup } from '../lib/search-category';
import styles from './home-property-search.module.css';

const dealOptions = [
  ['sale', 'Купить'],
  ['long_rent', 'Снять'],
  ['short_rent', 'Посуточно'],
] as const;

// WebKit can focus controls underneath the fixed tabs at large text sizes.
function revealSearchControl(target: HTMLElement) {
  const tabs = document.querySelector<HTMLElement>(
    'nav[aria-label="Нижняя навигация"]',
  );
  if (!tabs?.offsetHeight) return;
  window.requestAnimationFrame(() => {
    if (document.activeElement !== target || !tabs.offsetHeight) return;
    const field = target.closest('label') ?? target;
    const rect = field.getBoundingClientRect();
    const top = window.visualViewport?.offsetTop ?? 0;
    const bottom = Math.min(
      tabs.getBoundingClientRect().top,
      top + (window.visualViewport?.height ?? window.innerHeight),
    );
    const shift = Math.min(rect.bottom - bottom + 8, rect.top - top - 4);
    if (shift > 0)
      window.scrollBy({ top: Math.ceil(shift), behavior: 'instant' });
  });
}

export default function HomePropertySearch({
  regionCode,
  formId,
}: {
  regionCode?: string | undefined;
  formId: string;
}) {
  const [deal, setDeal] = useState<(typeof dealOptions)[number][0]>('sale');
  const [category, setCategory] = useState<string>(apartmentSaleGroup);
  const locality = useSyncExternalStore(
    subscribeRegion,
    readLocalityPreference,
    () => '',
  );
  const selectedRegion =
    useSyncExternalStore(subscribeRegion, readRegionPreference, () => null) ??
    regionCode;
  return (
    <form
      id={formId}
      action="/search"
      method="get"
      className={styles.form}
      role="search"
      aria-label="Поиск недвижимости"
      onFocus={(event) => revealSearchControl(event.target)}
    >
      {selectedRegion && (
        <input name="region" type="hidden" value={selectedRegion} />
      )}
      {selectedRegion && locality && (
        <input name="locality" type="hidden" value={locality} />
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
                if (
                  value !== 'sale' &&
                  (category === apartmentSaleGroup ||
                    category === 'secondary' ||
                    category === 'new_build')
                )
                  setCategory('apartment');
                else if (
                  category &&
                  category !== apartmentSaleGroup &&
                  !isListingScenario(value, category)
                )
                  setCategory('');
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
            <option value={apartmentSaleGroup}>Все квартиры</option>
          )}
          {searchCategories
            .filter(({ code }) => isListingScenario(deal, code))
            .map(({ code, label }) => (
              <option value={code} key={code}>
                {label}
              </option>
            ))}
        </select>
        <div className={styles.query}>
          <label className={styles.queryHint} htmlFor={formId + '-query'}>
            Адрес, метро или ЖК
          </label>
          <input
            id={formId + '-query'}
            name="q"
            type="search"
            aria-label="Город, ЖК, район, метро или адрес"
            placeholder="Адрес, метро или ЖК"
            maxLength={200}
          />
          <button
            type="submit"
            className={styles.submit}
            aria-label="Найти недвижимость"
            title="Найти недвижимость"
          >
            <Search size={20} aria-hidden="true" />
            <span>Найти</span>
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
