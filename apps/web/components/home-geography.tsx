import {
  catalogRegionByCode,
  catalogRegions,
  regionalCatalogPath,
} from '../lib/region-catalog';
import type { SearchDefinition } from '@raui/types/product';
import { catalogHref } from '../lib/catalog-links';
import geography from '../lib/archived-geography.json';
import districts from '../lib/moscow-districts.json';
import styles from './home-geography.module.css';
import { SelectedGeography } from './selected-geography';

function Collection({
  title,
  names,
  featured,
  filters,
}: {
  title: string;
  names: string[];
  featured: string[];
  filters: (name: string) => SearchDefinition;
}) {
  const locations = [...new Set(names)];
  const shortcuts = featured.filter((name) => locations.includes(name));
  const remaining = locations.filter((name) => !shortcuts.includes(name));
  const renderLinks = (entries: string[], className: string | undefined) => (
    <ul className={className}>
      {entries.map((name) => (
        <li key={name}>
          <a href={catalogHref({ limit: 20, ...filters(name) })}>{name}</a>
        </li>
      ))}
    </ul>
  );

  return (
    <section className={styles.collection}>
      <h3>{title}</h3>
      {renderLinks(shortcuts, styles.shortcuts)}
      {remaining.length > 0 && (
        <details>
          <summary aria-label={`Ещё варианты: ${title}`}>Ещё варианты</summary>
          {renderLinks(remaining, styles.moreLinks)}
        </details>
      )}
    </section>
  );
}

export function HomeGeography({
  regions,
  preferred = '',
}: {
  regions: { code: string; name: string }[];
  preferred?: string;
}) {
  const namesByCode = new Map(
    [...catalogRegions, ...regions].map(({ code, name }) => [code, name]),
  );
  const sortedRegions = [...namesByCode].sort(([, first], [, second]) =>
    first.localeCompare(second, 'ru'),
  );

  return (
    <section
      className={styles.geography}
      aria-labelledby="home-geography-title"
    >
      <div className={styles.heading}>
        <h2 id="home-geography-title">Недвижимость по городам и регионам</h2>
        <SelectedGeography
          regions={sortedRegions.map(([code, name]) => ({ code, name }))}
          preferred={preferred}
        />
        <a href="#raui-footer">
          Помощь и контакты <span aria-hidden="true">↓</span>
        </a>
      </div>
      <div className={styles.collections}>
        <Collection
          title="У метро в Москве"
          names={geography.moscow}
          featured={['Арбатская', 'Тверская', 'Сокол']}
          filters={(name) => ({
            regionCode: 'moscow',
            category: 'apartment',
            metroStations: [name],
          })}
        />
        <Collection
          title="У метро в Петербурге"
          names={geography.petersburg}
          featured={['Невский проспект', 'Петроградская', 'Московская']}
          filters={(name) => ({
            regionCode: 'saint_petersburg',
            category: 'apartment',
            metroStations: [name],
          })}
        />
        <Collection
          title="По районам Москвы"
          names={districts}
          featured={['Арбат', 'Тверской', 'Хамовники']}
          filters={(name) => ({
            regionCode: 'moscow',
            category: 'apartment',
            district: name,
          })}
        />
        <Collection
          title="Подмосковье"
          names={geography.cities}
          featured={['Долгопрудный', 'Мытищи', 'Химки']}
          filters={(name) => ({ regionCode: 'moscow_oblast', locality: name })}
        />
      </div>
      <nav className={styles.regions} aria-label="Быстрые ссылки по регионам">
        <ul className={styles.regionLinks}>
          {sortedRegions.map(([regionCode, name]) => {
            const region = catalogRegionByCode(regionCode);
            const href = region
              ? regionalCatalogPath(region)
              : catalogHref({ limit: 20, regionCode });
            return (
              <li key={regionCode}>
                <a href={href}>{name}</a>
              </li>
            );
          })}
        </ul>
      </nav>
    </section>
  );
}
