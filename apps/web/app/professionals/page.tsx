import {
  publicPageMeta,
  PublicPageMarkup,
} from '../../components/public-page-meta';
import type { Metadata } from 'next';
import { cookies, headers } from 'next/headers';
import { cache } from 'react';
import { regionPreferenceCookie } from '../../lib/region-preference';
import { catalogRegions } from '../../lib/region-catalog';
import Link from 'next/link';
import { ArrowRight, Building2, SearchX, UsersRound } from 'lucide-react';
import { publicProfessionals, publicRegions, site } from '../../lib/server';
import Breadcrumbs from '../../components/breadcrumbs';
import { directoryCrumbs } from './public-profile';
import ProfessionalProfileFocus from '../../components/professional-profile-focus';
import DirectoryResults from './directory-results';
import DirectoryAgencyFilter from './directory-agency-filter';
import {
  directoryParams,
  directoryFilters,
  directoryLayout,
  directoryResultAnchors,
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

const info = {
  title: 'Агенты и агентства — RAUI.RU',
  description:
    'Найдите агента или агентство недвижимости по региону, району и специализации. Сравните услуги, отзывы клиентов и активные объявления.',
  url: site + '/professionals',
};
export async function generateMetadata({
  searchParams,
}: Props): Promise<Metadata> {
  const query = await searchParams;
  const directory = Object.keys(query).length
    ? null
    : await readNationalDirectory();
  const counts = directory?.counts;
  return {
    ...publicPageMeta(info),
    robots: {
      index: Boolean(counts && (counts.agent > 0 || counts.agency > 0)),
      follow: true,
    },
  };
}

export default async function Page({ searchParams }: Props) {
  const [query, liveRegions, preferences, incoming] = await Promise.all([
    searchParams,
    publicRegions(),
    cookies(),
    headers(),
  ]);
  const regions = liveRegions.length
    ? liveRegions
    : catalogRegions.map(({ code, name }) => ({ code, name }));
  const preferred =
    preferences.get(regionPreferenceCookie)?.value ??
    preferences.get('raui_region')?.value;
  const requested = typeof query.region === 'string' ? query.region : preferred;
  const region = regions.find((item) => item.code === requested)?.code;
  const kind = query.kind === 'agency' ? 'agency' : 'agent';
  const page = pageNumber(query.page);
  const filters = directoryFilters(query);
  if (kind === 'agency') delete filters.agency;
  const layout = directoryLayout(query.layout);
  const results =
    !region && kind === 'agent' && page === 1 && !Object.keys(filters).length
      ? await readNationalDirectory()
      : await publicProfessionals(region, kind, page, filters);
  const current = directoryParams(region, kind, filters, page, layout);
  const href = (tab: ProfessionalKind, targetPage = 1) =>
    '/professionals?' +
    directoryParams(region, tab, filters, targetPage, layout);
  const filtered = Boolean(region || Object.keys(filters).length);
  const noMatches = results?.items.length === 0 && page === 1;
  const emptyDirectory = noMatches && !filtered;
  const resetHref =
    '/professionals?' + directoryParams(undefined, kind, {}, 1, layout);
  const EmptyIcon = filtered
    ? SearchX
    : kind === 'agency'
      ? Building2
      : UsersRound;
  const form = (
    <form
      key={directoryParams(region, kind, filters, page)}
      action="/professionals#professional-results"
      method="get"
      className={styles.filters}
      aria-label="Найти специалиста"
    >
      <input name="kind" type="hidden" value={kind} />
      {layout === 'tiles' && (
        <input name="layout" type="hidden" value={layout} />
      )}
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
      {kind === 'agent' && (
        <DirectoryAgencyFilter
          appliedId={filters.agency}
          appliedAgency={results?.agencyFilter}
        />
      )}
      <div className={styles.actions}>
        <button className="primary" type="submit">
          Найти
        </button>
        {filtered && !noMatches && (
          <Link href={resetHref}>Сбросить фильтры</Link>
        )}
      </div>
    </form>
  );

  return (
    <main id="content" className={styles.directory}>
      {results?.items.length === 0 && (
        <PublicPageMarkup info={info} nonce={incoming.get('x-nonce')} />
      )}
      <Breadcrumbs items={directoryCrumbs} />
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
      {!emptyDirectory && form}
      <section
        id="professional-results"
        aria-label="Результаты каталога"
        tabIndex={-1}
      >
        <ProfessionalProfileFocus
          anchorPrefix={Object.values(directoryResultAnchors)}
          sectionId="professional-results"
          scope={current}
        />
        {Boolean(results?.items.length) && (
          <nav className={styles.layoutSwitch} aria-label="Вид каталога">
            {(['list', 'tiles'] as const).map((view) => (
              <Link
                key={view}
                href={
                  '/professionals?' +
                  directoryParams(region, kind, filters, page, view)
                }
                scroll={false}
                aria-current={view === layout ? 'page' : undefined}
              >
                {view === 'list' ? 'Список' : 'Плитки'}
              </Link>
            ))}
          </nav>
        )}
        {!results ? (
          <div className={styles.notice}>
            <p>Каталог специалистов временно недоступен.</p>
            <a href={href(kind, page)}>Повторить запрос</a>
          </div>
        ) : noMatches ? (
          <div className={styles.notice}>
            <EmptyIcon size={28} aria-hidden="true" />
            <div>
              <h2>
                {filtered
                  ? 'По этим условиям никого не нашли'
                  : kind === 'agency'
                    ? 'Профилей агентств пока нет'
                    : 'Профилей агентов пока нет'}
              </h2>
              <p>
                {filtered
                  ? 'Измените параметры поиска или посмотрите все регионы.'
                  : 'Можно искать недвижимость по адресу, району или цене.'}
              </p>
            </div>
            {filtered ? (
              <Link href={resetHref}>Сбросить фильтры</Link>
            ) : (
              <Link href="/search?region=all">
                Перейти к объявлениям{' '}
                <ArrowRight size={17} aria-hidden="true" />
              </Link>
            )}
          </div>
        ) : results.items.length === 0 ? (
          <p>На этой странице нет профилей.</p>
        ) : (
          <DirectoryResults
            items={results.items}
            directoryQuery={current}
            layout={layout}
            kind={kind}
            regions={regions}
            nonce={incoming.get('x-nonce')}
          />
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
      </section>
      {emptyDirectory && (
        <details key={kind} className={styles.searchOptions}>
          <summary>Параметры поиска</summary>
          {form}
        </details>
      )}
    </main>
  );
}
