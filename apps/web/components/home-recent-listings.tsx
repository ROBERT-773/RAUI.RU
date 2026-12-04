'use client';

import Link from 'next/link';
import { useEffect, useState, useSyncExternalStore } from 'react';
import { Card } from './card';
import MapIcon from './map-icon';
import styles from './listing-icon-actions.module.css';
import { api } from '../lib/client';
import { searchCategories } from '../lib/labels';
import {
  readRegionPreference,
  subscribeRegion,
} from '../lib/region-preference';
import type { recentListings } from '../lib/server';

type Feed = Awaited<ReturnType<typeof recentListings>>;
type Item = NonNullable<Feed>['items'][number];

function groupLabel(item: Item) {
  if (item.category === 'parking') return 'Гаражи и машино-места';
  if (item.category === 'commercial') {
    return item.attributes?.commercial_property_type === 'Готовый бизнес'
      ? 'Готовый бизнес'
      : 'Коммерческие помещения';
  }
  if (['apartment', 'secondary', 'new_build'].includes(item.category))
    return 'Квартиры';
  return (
    searchCategories.find((category) => category.code === item.category)
      ?.label ?? 'Другие объекты'
  );
}

export default function HomeRecentListings({
  initialRegion,
  initialListings,
}: {
  initialRegion: string;
  initialListings: Feed;
}) {
  const region =
    useSyncExternalStore(subscribeRegion, readRegionPreference, () => null) ??
    initialRegion;
  const [result, setResult] = useState<{ region: string; feed: Feed } | null>(
    null,
  );
  useEffect(() => {
    if (region === initialRegion) return;
    let active = true;
    const query = region
      ? '?' + new URLSearchParams({ regionCode: region })
      : '';
    api<Feed>('v1/search/recent' + query).then(
      (feed) => {
        if (active) setResult({ region, feed });
      },
      () => {
        if (active) setResult({ region, feed: null });
      },
    );
    return () => {
      active = false;
    };
  }, [region, initialRegion]);
  const feed =
    region === initialRegion
      ? initialListings
      : result?.region === region
        ? result.feed
        : undefined;
  const groups = new Map<string, Item[]>();
  for (const item of feed?.items ?? []) {
    const label = groupLabel(item);
    const group = groups.get(label);
    if (group) group.push(item);
    else groups.set(label, [item]);
  }
  return (
    <section className="home-preview" aria-labelledby="home-preview-heading">
      <div className="home-preview-heading">
        <h2 id="home-preview-heading">Свежие объявления</h2>
        <Link
          href={{
            pathname: '/search',
            query: {
              definition: JSON.stringify(region ? { regionCode: region } : {}),
            },
          }}
        >
          Все объявления
        </Link>
      </div>
      {feed === undefined ? (
        <p role="status">Загружаем объявления…</p>
      ) : feed === null ? (
        <p role="status">Не удалось загрузить свежие объявления.</p>
      ) : (
        groups.size === 0 && (
          <p>Пока нет свежих объявлений{region ? ' в этом регионе' : ''}.</p>
        )
      )}
      {Array.from(groups, ([label, items]) => (
        <section key={label} aria-label={label}>
          <h3>{label}</h3>
          {[
            { title: 'Продажа', deal: 'sale' },
            { title: 'Долгосрочная аренда', deal: 'long_rent' },
            { title: 'Посуточная аренда', deal: 'short_rent' },
          ].map(({ title, deal }) => {
            const offers = items.filter((item) => item.deal_type === deal);
            if (!offers.length) return null;
            return (
              <section key={deal} aria-label={title}>
                <h4>{title}</h4>
                <div className="cards">
                  {offers.map((item) => (
                    <Card
                      compactHome
                      key={item.id}
                      listing={item}
                      actions={
                        Number.isFinite(item.latitude) &&
                        Number.isFinite(item.longitude) && (
                          <Link
                            className={styles.compactMapAction}
                            href={
                              '/listings/' + item.id + '?showMap=1#object-map'
                            }
                            aria-label="Показать на карте"
                            data-tip="Показать на карте"
                          >
                            <MapIcon name="pin" />
                          </Link>
                        )
                      }
                    />
                  ))}
                </div>
              </section>
            );
          })}
        </section>
      ))}
    </section>
  );
}
