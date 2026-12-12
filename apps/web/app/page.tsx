import { cookies, headers } from 'next/headers';
import HomeRecentListings from '../components/home-recent-listings';
import HomeDesktopReveal from '../components/home-desktop-reveal';
import type { SearchDefinition } from '@raui/types/product';
import Link from 'next/link';
import Image from 'next/image';
import type { Metadata } from 'next';
import { HomeGeography } from '../components/home-geography';
import HomePropertySearch from '../components/home-property-search';
import { apartmentSaleGroup } from '../lib/search-category';
import HomeHoliday from '../components/home-holiday';
import { Suspense } from 'react';
import BetaInvitation from '../components/beta-invitation';
import styles from './home-design.module.css';
import { jsonLd } from '../lib/security';
import { portalOperator } from '../lib/site-operator';
import { specializationLabels } from '../lib/professional-directory';
import { preferredCatalogRegion } from '../lib/region-catalog';
import {
  publicProfessionals,
  publicPromotionTariffs,
  publicRegistrationCount,
  publicRegions,
  recentListings,
  site,
} from '../lib/server';

export const metadata: Metadata = {
  title: 'Купить и снять недвижимость в России — РАУИ',
  description:
    'Квартиры, дома и участки по городам России. Поиск по карте и метро, продажа, аренда и памятка о том, как разместить объявление.',
  alternates: { canonical: site + '/' },
};

const organization = site + '/#organization';
const homeMarkup = jsonLd({
  '@context': 'https://schema.org',
  '@graph': [
    {
      '@type': 'WebSite',
      '@id': site + '/#website',
      name: 'РАУИ',
      url: site + '/',
      inLanguage: 'ru',
      publisher: { '@id': organization },
    },
    {
      '@type': 'Organization',
      '@id': organization,
      name: 'РАУИ',
      legalName: portalOperator.name,
      url: site + '/',
      logo: site + '/raui-logo.png',
    },
  ],
});

const quickCategories = [
  {
    label: 'Квартиры',
    category: 'apartment',
    tone: 'city',
    icon: 'M3 21h18M5 21V8l7-4v17m0-12h6.5v12M8 9v1m0 3v1m0 3v1m7.5-5v1m0 3v1',
  },
  {
    label: 'Дома',
    category: 'house',
    tone: 'home',
    icon: 'm3 11 9-7 9 7M5.5 9.5V20h13V9.5M10 20v-6h4v6',
  },
  {
    label: 'Участки',
    category: 'land',
    tone: 'land',
    icon: 'm3 9 8.5-4 9.5 4-8.5 4L3 9Zm0 4 9.5 4 8.5-4M3 17l9.5 4 8.5-4',
  },
  {
    label: 'Коммерческая',
    category: 'commercial',
    tone: 'work',
    icon: 'M3 9 5 4h14l2 5v2a2.25 2.25 0 0 1-4.5 0 2.25 2.25 0 0 1-4.5 0 2.25 2.25 0 0 1-4.5 0A2.25 2.25 0 0 1 3 11V9Zm0 0h18M5 13.25V20h14v-6.75M10 20v-5h4v5',
  },
] as const;

const quickSearchGroups: {
  id: string;
  title: string;
  links: { label: string; filters: SearchDefinition }[];
}[] = [
  {
    id: 'buy',
    title: 'Купить',
    links: [
      {
        label: 'Купить квартиру',
        filters: { dealType: 'sale', categoryGroup: apartmentSaleGroup },
      },
      {
        label: 'Новостройки',
        filters: { dealType: 'sale', category: 'new_build' },
      },
      { label: 'Купить дом', filters: { dealType: 'sale', category: 'house' } },
      {
        label: 'Купить участок',
        filters: { dealType: 'sale', category: 'land' },
      },
    ],
  },
  {
    id: 'rent',
    title: 'Снять надолго',
    links: [
      {
        label: 'Снять квартиру надолго',
        filters: { dealType: 'long_rent', category: 'apartment' },
      },
      {
        label: 'Снять дом надолго',
        filters: { dealType: 'long_rent', category: 'house' },
      },
      {
        label: 'Снять комнату',
        filters: { dealType: 'long_rent', category: 'room' },
      },
    ],
  },
  {
    id: 'daily',
    title: 'Посуточно',
    links: [
      {
        label: 'Снять квартиру посуточно',
        filters: { dealType: 'short_rent', category: 'apartment' },
      },
      {
        label: 'Снять дом посуточно',
        filters: { dealType: 'short_rent', category: 'house' },
      },
      {
        label: 'Однокомнатные квартиры',
        filters: {
          dealType: 'short_rent',
          category: 'apartment',
          attributes: { rooms: { min: 1, max: 1 } },
        },
      },
    ],
  },
];

const profileLimit = 3;
const professionalPageSize = 12;
const searchFormId = 'home-property-search';

const guides = [
  {
    title: 'Поиск на карте',
    description: 'Выберите район, улицу или станцию метро',
    image: 'neighborhood',
    mode: 'map',
  },
  {
    title: 'Узнать цену квартиры',
    description: 'Посмотрите цены на похожие квартиры',
    image: 'apartment',
    href: '/services/apartment-prices',
  },
  {
    title: 'Что проверить перед покупкой',
    description: 'Документы, реестры и инструкции',
    image: 'documents',
    href: '/articles/sdelka',
  },
  {
    title: 'Подготовиться к сдаче квартиры',
    description: 'Договор найма и опись имущества',
    image: 'rental',
    href: '/articles/sdelka/naem-i-opis',
  },
  {
    title: 'Уведомления о новых объявлениях',
    description: 'Откройте выдачу и нажмите «Сохранить поиск»',
    image: 'notifications',
  },
  {
    title: 'Каталог специалистов',
    description: 'Агенты и агентства по регионам',
    image: 'specialist',
    href: '/professionals',
  },
] as const;

async function homeProfessionals(
  regionCode: string | undefined,
  kind: 'agent' | 'agency',
) {
  const firstPage = await publicProfessionals(regionCode, kind);
  if (!firstPage) return null;
  const total = firstPage.counts[kind];
  if (total <= profileLimit) return firstPage.items.slice(0, profileLimit);

  const moscowDay = Math.floor((Date.now() + 3 * 60 * 60 * 1_000) / 86_400_000);
  const start = (moscowDay * profileLimit) % total;
  const positions = Array.from(
    { length: profileLimit },
    (_, index) => (start + index) % total,
  );
  const pageFor = (position: number) =>
    Math.floor(position / professionalPageSize) + 1;
  const pages = new Map([[1, firstPage.items]]);
  const needed = new Set(positions.map(pageFor));
  needed.delete(1);
  await Promise.all(
    [...needed].map(async (page) => {
      const response = await publicProfessionals(regionCode, kind, page);
      if (response) pages.set(page, response.items);
    }),
  );
  const selected = new Map(
    positions.flatMap((position) => {
      const profile = pages.get(pageFor(position))?.[
        position % professionalPageSize
      ];
      return profile ? [[profile.id, profile] as const] : [];
    }),
  );
  for (const profile of firstPage.items) {
    if (!selected.has(profile.id)) selected.set(profile.id, profile);
  }
  return [...selected.values()].slice(0, profileLimit);
}

function seasonalHomepageState() {
  const now = Date.now();
  const newYear = Date.parse('2027-01-01T00:00:00+03:00');
  const seasonEnd = Date.parse('2027-01-11T00:00:00+03:00');
  return {
    inSeason: now < seasonEnd,
    seconds: Math.max(0, Math.ceil((newYear - now) / 1000)),
  };
}

async function SeasonalHomepage() {
  const initial = seasonalHomepageState();
  if (!initial.inSeason) return null;
  const tariffs = initial.seconds > 0 ? await publicPromotionTariffs() : null;
  return (
    <HomeHoliday
      initial={initial}
      starterBalance={tariffs?.starterBalance ?? null}
    />
  );
}

export default async function Home({
  searchParams,
}: {
  searchParams: Promise<{ feedback?: string | string[] }>;
}) {
  const [preferences, incoming] = await Promise.all([cookies(), headers()]);
  const region = preferredCatalogRegion(preferences);
  const regionCode = region?.code;
  const [regions, listings, agents, agencies, registrations] =
    await Promise.all([
      publicRegions(),
      recentListings(regionCode),
      homeProfessionals(regionCode, 'agent'),
      homeProfessionals(regionCode, 'agency'),
      publicRegistrationCount(),
    ]);
  function regionalSearch(filters: SearchDefinition, mode?: 'map') {
    return {
      pathname: '/search',
      query: { definition: JSON.stringify({ ...filters, regionCode }), mode },
    };
  }
  return (
    <main id="content" className={`home-page ${styles.page}`}>
      <HomeDesktopReveal />
      <script
        type="application/ld+json"
        nonce={incoming.get('x-nonce') ?? undefined}
        dangerouslySetInnerHTML={{ __html: homeMarkup }}
      />
      <div
        id="home-sticky-search-target"
        className={styles.stickyAnchor}
        data-home-sticky-search
      />
      <div className={styles.opening}>
        <section
          className={styles.hero}
          aria-labelledby="home-title"
          data-home-parallax
        >
          <div className={styles.heroContent}>
            <h1 id="home-title">Найдите идеальную недвижимость</h1>
            <HomePropertySearch formId={searchFormId} regionCode={regionCode} />
            <nav aria-label="Популярные категории недвижимости">
              <ul className={styles.categoryGrid}>
                {quickCategories.map(({ label, category, tone, icon }) => (
                  <li key={category}>
                    <Link
                      className={styles.categoryTile}
                      data-tone={tone}
                      href={regionalSearch({ category })}
                      prefetch={false}
                    >
                      <span className={styles.categoryIcon} aria-hidden="true">
                        <svg viewBox="0 0 24 24" fill="none">
                          <path d={icon} />
                        </svg>
                      </span>
                      <span>{label}</span>
                      <svg
                        className={styles.categoryArrow}
                        viewBox="0 0 20 20"
                        fill="none"
                        aria-hidden="true"
                      >
                        <path d="M4 10h11m-4-4 4 4-4 4" />
                      </svg>
                    </Link>
                  </li>
                ))}
              </ul>
            </nav>
            <a className={styles.geographyJump} href="#home-geography-title">
              Города и регионы <span aria-hidden="true">↓</span>
            </a>
          </div>
        </section>
        <div className={styles.openingCover} data-home-opening-cover>
          <div className={styles.dockMarker} aria-hidden="true" />
          <HomeRecentListings
            initialRegion={regionCode ?? ''}
            initialListings={listings}
          />
        </div>
      </div>
      <Suspense fallback={null}>
        <SeasonalHomepage />
      </Suspense>
      {registrations !== null && registrations > 0 && (
        <p className={styles.community}>
          <strong>
            {new Intl.NumberFormat('ru-RU').format(registrations)}
          </strong>
          <span>Зарегистрировались на РАУИ за всё время</span>
        </p>
      )}
      <BetaInvitation
        initialDismissed={preferences.get('raui_beta_closed')?.value === '1'}
        initialOpen={(await searchParams).feedback === '1'}
      />
      <section
        className={styles.developments}
        aria-labelledby="home-developments-heading"
      >
        <Image
          src="/raui-moscow-evening.webp"
          alt=""
          width={800}
          height={354}
          sizes="(max-width: 640px) 100vw, 385px"
        />
        <div className={styles.developmentsCopy}>
          <h2 id="home-developments-heading">
            Жилые комплексы от застройщиков
          </h2>
          <Link
            href={regionalSearch({ dealType: 'sale', category: 'new_build' })}
            prefetch={false}
          >
            Смотреть новостройки <span aria-hidden="true">→</span>
          </Link>
        </div>
      </section>
      <section className="home-preview" aria-labelledby="home-guides-heading">
        <div className="home-preview-heading">
          <h2 id="home-guides-heading">Полезное о недвижимости</h2>
        </div>
        <ul className={styles.guideGrid}>
          {guides.map((guide) => {
            const content = (
              <>
                <Image
                  src={`/home/guide-${guide.image}.webp`}
                  alt=""
                  width={800}
                  height={354}
                  sizes="(max-width: 39rem) 100vw, (max-width: 54rem) 50vw, 33vw"
                />
                <span className={styles.guideCopy}>
                  <strong>{guide.title}</strong>
                  <span id={`home-guide-${guide.image}-description`}>
                    {guide.description}
                  </span>
                </span>
              </>
            );
            return (
              <li key={guide.image}>
                {'href' in guide ? (
                  <Link
                    className={styles.guideCard}
                    href={
                      guide.href === '/professionals'
                        ? {
                            pathname: guide.href,
                            query: { region: regionCode },
                          }
                        : guide.href
                    }
                    prefetch={false}
                  >
                    {content}
                  </Link>
                ) : (
                  <button
                    className={styles.guideCard}
                    type="submit"
                    form={searchFormId}
                    name={'mode' in guide ? 'mode' : undefined}
                    value={'mode' in guide ? guide.mode : undefined}
                    aria-label={guide.title}
                    aria-describedby={`home-guide-${guide.image}-description`}
                  >
                    {content}
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      </section>
      <section className="home-preview" aria-labelledby="home-journal-heading">
        <div className="home-preview-heading">
          <h2 id="home-journal-heading">Журнал РАУИ</h2>
          <Link href="/news" prefetch={false}>
            Все материалы журнала
          </Link>
        </div>
        <article className={styles.journalArticle}>
          <Image
            src="/raui-journal-apartment.webp"
            alt="Кухня на примере фотографии для объявления"
            width={900}
            height={398}
            sizes="(max-width: 760px) 100vw, 440px"
          />
          <div>
            <h3>Как подать объявление о квартире</h3>
            <ul>
              <li>
                <strong>Загрузите не меньше пяти фотографий.</strong> Снимите
                фасад или вход в дом, общий план комнаты, другую комнату или
                второй ракурс, кухню и санузел. Для обложки выберите общий план
                при дневном свете.
              </li>
              <li>
                <strong>Уточните параметры квартиры.</strong> Добавьте адрес,
                число комнат, общую и жилую площадь, площадь кухни, этаж и
                этажность дома. Опишите ремонт и укажите мебель и технику.
              </li>
              <li>
                <strong>Укажите цену и остальные платежи.</strong> Для аренды
                напишите цену за сутки или месяц, что в неё входит, сколько
                составляет залог и кто платит комиссию, если она есть. Проверьте
                фотографии, цену и способ связи в предпросмотре.
              </li>
            </ul>
            <Link href="/account/listings/new" prefetch={false}>
              Разместить объявление
            </Link>
          </div>
        </article>
        <nav
          className={styles.journalLinks}
          aria-label="Руководства по недвижимости"
        >
          <Link href="/articles/sdelka/peredacha-kvartiry" prefetch={false}>
            Как передать квартиру и ключи
          </Link>
          <Link href="/articles/sdelka/proverka-novostroyki" prefetch={false}>
            Как проверить новостройку и застройщика
          </Link>
          <Link
            href={region?.guidePath ?? '/articles/regions/moscow'}
            prefetch={false}
          >
            {region?.guideTitle ??
              'Как проверить обещанные минуты до метро в Москве'}
          </Link>
        </nav>
      </section>
      <section
        className="home-preview"
        aria-labelledby="home-professionals-heading"
      >
        <div className="home-preview-heading">
          <h2 id="home-professionals-heading">Специалисты по недвижимости</h2>
          {region && <span>{region.name}</span>}
        </div>
        <div className={styles.profileGroups}>
          {(
            [
              ['agent', 'Агенты', 'Все агенты', 'Объявления агентов', agents],
              [
                'agency',
                'Агентства',
                'Все агентства',
                'Объявления агентств',
                agencies,
              ],
            ] as const
          ).map(([kind, label, directoryLabel, listingLabel, profiles]) => (
            <section
              className={styles.profileGroup}
              key={kind}
              aria-labelledby={`home-${kind}-title`}
            >
              <div className={styles.profileHeading}>
                <h3 id={`home-${kind}-title`}>{label}</h3>
                <Link
                  prefetch={false}
                  href={{
                    pathname: '/professionals',
                    query: { kind, region: regionCode },
                  }}
                >
                  {directoryLabel}
                </Link>
              </div>
              {!profiles ? (
                <p>Профили временно недоступны.</p>
              ) : profiles.length ? (
                <ul className={styles.profileCards}>
                  {profiles.map((profile) => (
                    <li key={profile.id}>
                      <Link
                        className={styles.profileCard}
                        prefetch={false}
                        href={{
                          pathname:
                            '/professionals/' + encodeURIComponent(profile.id),
                          query: { region: regionCode },
                        }}
                      >
                        <span
                          className={
                            kind === 'agency'
                              ? styles.companyLogo
                              : styles.profileAvatar
                          }
                          aria-hidden="true"
                        >
                          {profile.imageId ? (
                            <Image
                              alt=""
                              src={`/api/v1/search/professionals/${encodeURIComponent(profile.id)}/image/${encodeURIComponent(profile.imageId)}`}
                              width={36}
                              height={36}
                              unoptimized
                            />
                          ) : (
                            profile.name
                              .trim()
                              .split(/\s+/)
                              .slice(0, 2)
                              .map((part) => part.charAt(0))
                              .join('')
                          )}
                        </span>
                        <span className={styles.profileCopy}>
                          <strong>{profile.name}</strong>
                          {profile.specializations?.[0] && (
                            <small>
                              {specializationLabels[profile.specializations[0]]}
                            </small>
                          )}
                          <span>Подробнее</span>
                        </span>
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
              {!profiles?.length && (
                <Link
                  href={regionalSearch({ sellerType: kind })}
                  prefetch={false}
                >
                  {listingLabel}
                </Link>
              )}
            </section>
          ))}
        </div>
      </section>
      <nav
        className={`home-preview ${styles.quickSearch}`}
        aria-labelledby="home-quick-search-heading"
      >
        <h2 id="home-quick-search-heading">Что обычно ищут</h2>
        <div className={styles.quickGroups}>
          {quickSearchGroups.map(({ id, title, links }) => (
            <section key={id} aria-labelledby={`home-quick-${id}`}>
              <h3 id={`home-quick-${id}`}>{title}</h3>
              <ul>
                {links.map(({ label, filters }) => (
                  <li key={label}>
                    <Link href={regionalSearch(filters)} prefetch={false}>
                      {label}
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
        <div className={styles.quickTools}>
          <Link href={regionalSearch({}, 'map')} prefetch={false}>
            Поиск на карте
          </Link>
          <Link href="#home-journal-heading" prefetch={false}>
            Журнал РАУИ
          </Link>
        </div>
      </nav>
      <HomeGeography regions={regions} />
    </main>
  );
}
