import { cookies } from 'next/headers';
import HomeRecentListings from '../components/home-recent-listings';
import type { SearchDefinition } from '@raui/types/product';
import Link from 'next/link';
import Image from 'next/image';
import type { Metadata } from 'next';
import { HomeGeography } from '../components/home-geography';
import HomePropertySearch from '../components/home-property-search';
import BetaInvitation from '../components/beta-invitation';
import styles from './home-design.module.css';
import {
  preferredCatalogRegion,
  regionalCatalogPath,
} from '../lib/region-catalog';
import {
  publicProfessionals,
  publicRegionCounts,
  publicRegistrationCount,
  publicRegions,
  recentListings,
  site,
} from '../lib/server';

export const metadata: Metadata = {
  title: 'Недвижимость — RAUI.RU',
  description: 'Поиск квартир и другой недвижимости по городу, метро и карте.',
  alternates: { canonical: site + '/' },
};

export default async function Home({
  searchParams,
}: {
  searchParams: Promise<{ feedback?: string | string[] }>;
}) {
  const [regions, preferences] = await Promise.all([
    publicRegions(),
    cookies(),
  ]);
  const region = preferredCatalogRegion(preferences);
  const regionCode = region?.code;
  const [listings, regionCounts, professionals, registrations] =
    await Promise.all([
      recentListings(regionCode),
      publicRegionCounts(),
      publicProfessionals(regionCode),
      publicRegistrationCount(),
    ]);
  function regionalSearch(filters: SearchDefinition) {
    return {
      pathname: '/search',
      query: { definition: JSON.stringify({ ...filters, regionCode }) },
    };
  }
  return (
    <main id="content" className="home-page">
      <section
        className={`home-hero ${styles.hero}`}
        aria-labelledby="home-title"
      >
        <div className={`home-hero-content ${styles.heroContent}`}>
          <h1 id="home-title">Недвижимость по всей России</h1>
          <HomePropertySearch key={regionCode ?? 'all'} regionCode={regionCode}>
            <Link
              href={
                region
                  ? regionalCatalogPath(region, 'sale')
                  : regionalSearch({
                      category: 'apartment',
                      dealType: 'sale',
                    })
              }
            >
              Купить квартиру
            </Link>
            <Link
              href={
                region
                  ? regionalCatalogPath(region, 'long_rent')
                  : regionalSearch({
                      category: 'apartment',
                      dealType: 'long_rent',
                    })
              }
            >
              Снять надолго
            </Link>
            <Link href={regionalSearch({ dealType: 'short_rent' })}>
              Снять посуточно
            </Link>
          </HomePropertySearch>
        </div>
        {(!regionCode || regionCode === 'moscow') && (
          <div className={styles.heroImage}>
            <Image
              src="/raui-moscow-evening.webp"
              alt=""
              fill
              loading="eager"
              fetchPriority="high"
              sizes="(min-width: 56rem) 42vw, 1px"
            />
          </div>
        )}
      </section>
      <div className={styles.community}>
        {registrations !== null && (
          <p>
            <strong>
              {new Intl.NumberFormat('ru-RU').format(registrations)}
            </strong>
            <span>Зарегистрировались на РАУИ за всё время</span>
          </p>
        )}
        <Link href="/account?action=register" prefetch={false}>
          Присоединиться к РАУИ
        </Link>
      </div>
      <BetaInvitation
        initialDismissed={preferences.get('raui_beta_closed')?.value === '1'}
        initialOpen={(await searchParams).feedback === '1'}
      />
      <HomeRecentListings
        initialRegion={regionCode ?? ''}
        initialListings={listings}
      />
      <section
        className="home-preview"
        aria-labelledby="home-professionals-heading"
      >
        <div className="home-preview-heading">
          <h2 id="home-professionals-heading">Агенты и агентства</h2>
          <Link
            href={{ pathname: '/professionals', query: { region: regionCode } }}
          >
            Каталог специалистов
          </Link>
        </div>
        <div className="home-professional-links">
          {(
            [
              ['agent', 'Агенты', 'Объявления агентов'],
              ['agency', 'Агентства', 'Объявления агентств'],
            ] as const
          ).map(([kind, label, link]) => {
            const profiles = professionals?.items.filter(
              (profile) => profile.kind === kind,
            );
            return (
              <section className="home-professional-group" key={kind}>
                <h3>{label}</h3>
                {!profiles ? (
                  <p>Профили временно недоступны.</p>
                ) : profiles.length ? (
                  <ul>
                    {profiles.map((profile) => (
                      <li key={profile.id}>
                        <Link
                          href={{
                            pathname: '/professionals/' + profile.id,
                            query: { region: regionCode },
                          }}
                        >
                          {profile.name}
                        </Link>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p>
                    {regionCode
                      ? 'В этом регионе пока нет опубликованных профилей.'
                      : 'Пока нет опубликованных профилей.'}
                  </p>
                )}
                <Link href={regionalSearch({ sellerType: kind })}>{link}</Link>
              </section>
            );
          })}
        </div>
      </section>
      <HomeGeography regions={regions} counts={regionCounts} />
      {region && (
        <section className="home-geography">
          <h2>О жилье в вашем регионе</h2>
          <Link href={region.guidePath}>{region.guideTitle}</Link>
        </section>
      )}
    </main>
  );
}
