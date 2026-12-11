import type { Metadata } from 'next';
import { cookies } from 'next/headers';
import { cache } from 'react';
import { regionPreferenceCookie } from '../../lib/region-preference';
import Link from 'next/link';
import { publicProfessionals, publicRegions, site } from '../../lib/server';
import { ProfessionalIdentity } from '../../components/professional-identity';
import { ProfessionalFacts } from '../../components/professional-facts';
import {
  directoryParams,
  directoryFilters,
  pageNumber,
  serviceLabels,
  specializationLabels,
  type PageQuery,
  type ProfessionalKind,
} from '../../lib/professional-directory';
import styles from './directory.module.css';

type Props = { searchParams: Promise<PageQuery> };

const readNationalDirectory = cache(() =>
  publicProfessionals(undefined, 'agent'),
);

export async function generateMetadata({
  searchParams,
}: Props): Promise<Metadata> {
  const query = await searchParams;
  const directory = Object.keys(query).length
    ? null
    : await readNationalDirectory();
  const counts = directory?.counts;
  return {
    title: 'Агенты и агентства — RAUI.RU',
    alternates: { canonical: site + '/professionals' },
    robots: {
      index: Boolean(counts && (counts.agent > 0 || counts.agency > 0)),
      follow: true,
    },
  };
}

export default async function Page({ searchParams }: Props) {
  const [query, regions, preferences] = await Promise.all([
    searchParams,
    publicRegions(),
    cookies(),
  ]);
  const preferred =
    preferences.get(regionPreferenceCookie)?.value ??
    preferences.get('raui_region')?.value;
  const requested = typeof query.region === 'string' ? query.region : preferred;
  const region = regions.find((item) => item.code === requested)?.code;
  const kind = query.kind === 'agency' ? 'agency' : 'agent';
  const page = pageNumber(query.page);
  const filters = directoryFilters(query);
  const results =
    !region && kind === 'agent' && page === 1 && !Object.keys(filters).length
      ? await readNationalDirectory()
      : await publicProfessionals(region, kind, page, filters);
  const current = directoryParams(region, kind, filters, page);
  const href = (tab: ProfessionalKind, targetPage = 1) =>
    '/professionals?' + directoryParams(region, tab, filters, targetPage);
  return (
    <main id="content" className={styles.directory}>
      <h1>Агенты и агентства</h1>
      <nav className={styles.tabs} aria-label="Тип специалиста">
        {(['agent', 'agency'] as const).map((tab) => (
          <Link
            key={tab}
            href={href(tab)}
            aria-current={tab === kind ? 'page' : undefined}
          >
            {tab === 'agent' ? 'Агенты' : 'Агентства'}
            {results && (
              <span>{results.counts[tab].toLocaleString('ru-RU')}</span>
            )}
          </Link>
        ))}
      </nav>
      <form
        key={current}
        action="/professionals"
        method="get"
        className={styles.filters}
        aria-label="Найти специалиста"
      >
        <input name="kind" type="hidden" value={kind} />
        <label>
          {kind === 'agent' ? 'ФИО агента' : 'Название или ИНН агентства'}
          <input
            type="search"
            name="q"
            defaultValue={filters.q}
            maxLength={120}
            placeholder={
              kind === 'agent' ? 'Фамилия, имя, отчество' : 'Название или ИНН'
            }
          />
        </label>
        <label>
          Услуга
          <select name="service" defaultValue={filters.service ?? ''}>
            <option value="">Все услуги</option>
            {Object.entries(serviceLabels).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <label>
          Специализация
          <select
            name="specialization"
            defaultValue={filters.specialization ?? ''}
          >
            <option value="">Все специализации</option>
            {Object.entries(specializationLabels).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <label>
          Регион
          <select name="region" defaultValue={region ?? 'all'}>
            <option value="all">Все регионы</option>
            {regions.map((item) => (
              <option key={item.code} value={item.code}>
                {item.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          Район
          <input
            name="district"
            type="search"
            defaultValue={filters.district}
            maxLength={100}
            placeholder="Название района"
          />
        </label>
        <div className={styles.actions}>
          <button className="primary" type="submit">
            Найти
          </button>
          <Link href={'/professionals?' + directoryParams(region, kind, {})}>
            Сбросить фильтры
          </Link>
        </div>
      </form>
      {!results ? (
        <p>Каталог специалистов временно недоступен.</p>
      ) : results.items.length === 0 ? (
        <p>
          {page > 1
            ? 'На этой странице нет профилей.'
            : Object.keys(filters).length
              ? 'По этому запросу ничего не найдено.'
              : region
                ? 'В этом регионе пока нет опубликованных профилей.'
                : 'Пока нет опубликованных профилей.'}
        </p>
      ) : (
        <ul className={styles.results}>
          {results.items.map((profile) => {
            const profileHref =
              '/professionals/' +
              encodeURIComponent(profile.id) +
              '?' +
              new URLSearchParams({ from: current });
            return (
              <li key={profile.id}>
                <ProfessionalIdentity
                  profile={profile}
                  profileHref={profileHref}
                />
                {typeof profile.reviewCount === 'number' && (
                  <p>
                    {profile.showRating === false || profile.rating == null
                      ? 'Оценок пока нет'
                      : 'Рейтинг ' +
                        profile.rating.toLocaleString('ru-RU', {
                          maximumFractionDigits: 1,
                        }) +
                        ' из 5'}
                    {' · Отзывы: ' +
                      profile.reviewCount.toLocaleString('ru-RU')}
                  </p>
                )}
                <ProfessionalFacts profile={profile} regions={regions} />
                {typeof profile.listingCount === 'number' && (
                  <Link href={profileHref + '#professional-listings'}>
                    Активные объявления (
                    {profile.listingCount.toLocaleString('ru-RU')})
                  </Link>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {(page > 1 || results?.hasMore) && (
        <nav className={styles.pagination} aria-label="Страницы специалистов">
          {page > 1 && (
            <Link href={href(kind, results?.items.length ? page - 1 : 1)}>
              {results?.items.length ? 'Предыдущая' : 'На первую страницу'}
            </Link>
          )}
          <span>Страница {page}</span>
          {results?.hasMore && (
            <Link href={href(kind, page + 1)}>Следующая</Link>
          )}
        </nav>
      )}
    </main>
  );
}
