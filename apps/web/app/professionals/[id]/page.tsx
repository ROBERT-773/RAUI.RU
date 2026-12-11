import type { Metadata } from 'next';
import { headers } from 'next/headers';
import Link from 'next/link';
import { cache } from 'react';
import { jsonLd } from '../../../lib/security';
import { ProfessionalFacts } from '../../../components/professional-facts';
import {
  directoryEntry,
  directoryFilters,
  directoryLayout,
  directoryParams,
  directoryResultAnchors,
  directorySource,
  pageNumber,
  type PageQuery,
} from '../../../lib/professional-directory';
import styles from '../directory.module.css';
import { notFound, redirect } from 'next/navigation';
import { ProfessionalReviewForm } from '../../../components/professional-review-form';
import { Card } from '../../../components/card';
import {
  publicProfessional,
  publicProfessionalReviews,
  publicRegions,
  site,
  type ProfessionalReviews,
  type ProfessionalSummary,
} from '../../../lib/server';
import { ProfessionalIdentity } from '../../../components/professional-identity';

type Props = {
  params: Promise<{ id: string }>;
  searchParams: Promise<PageQuery>;
};

const loadProfile = cache(
  async (id: string, region: string | undefined, page: number) => {
    const regions = await publicRegions();
    const selected = regions.find(({ code }) => code === region);
    const profile = await publicProfessional(id, selected?.code, page);
    if (!profile) notFound();
    const workRegions = regions.filter(({ code }) =>
      profile.regionCodes.includes(code),
    );
    return { profile, regions, selected, workRegions };
  },
);

function profileUrl(profile: ProfessionalSummary) {
  return site + '/professionals/' + encodeURIComponent(profile.id);
}

export async function generateMetadata({
  params,
  searchParams,
}: Props): Promise<Metadata> {
  const [{ id }, { region, page }] = await Promise.all([params, searchParams]);
  const { profile, workRegions } = await loadProfile(
    id,
    typeof region === 'string' ? region : undefined,
    pageNumber(page),
  );
  const role =
    profile.kind === 'agency'
      ? 'агентство недвижимости'
      : 'агент по недвижимости';
  const title = profile.name + ' — ' + role + ' | RAUI.RU';
  const description = [
    profile.name + ' — ' + role + '.',
    ...(workRegions.length
      ? [
          'Регионы работы — ' +
            workRegions
              .slice(0, 3)
              .map((item) => item.name)
              .join(', ') +
            (workRegions.length > 3 ? ' и другие регионы.' : '.'),
        ]
      : []),
    'Активных объявлений — ' + profile.listingCount + '.',
    ...(profile.reviewCount
      ? ['Отзывов клиентов — ' + profile.reviewCount + '.']
      : []),
  ].join(' ');
  const canonical = profileUrl(profile);
  return {
    title,
    description,
    alternates: { canonical },
    openGraph: { title, description, url: canonical },
  };
}

function profileSchema(
  profile: ProfessionalSummary & { showRating?: boolean },
  reviews: ProfessionalReviews | null,
) {
  const url = profileUrl(profile);
  const itemReviewed = { '@id': url + '#professional' };
  const publicReviews =
    profile.showRating !== false &&
    reviews &&
    reviews.items.length > 0 &&
    reviews.reviewCount > 0 &&
    reviews.rating != null;
  return {
    '@context': 'https://schema.org',
    '@graph': [
      { '@type': 'ProfilePage', '@id': url, url, mainEntity: itemReviewed },
      {
        ...itemReviewed,
        '@type': profile.kind === 'agency' ? 'RealEstateAgent' : 'Person',
        name: profile.name,
        url,
      },
      ...(publicReviews
        ? [
            {
              '@type': 'AggregateRating',
              itemReviewed,
              ratingValue: reviews.rating,
              reviewCount: reviews.reviewCount,
              worstRating: 1,
              bestRating: 5,
            },
            ...reviews.items.map((review) => ({
              '@type': 'Review',
              itemReviewed,
              author: { '@type': 'Person', name: review.authorName },
              dateCreated: review.createdAt,
              reviewBody: review.text,
              reviewRating: {
                '@type': 'Rating',
                ratingValue: review.rating,
                worstRating: 1,
                bestRating: 5,
              },
            })),
          ]
        : []),
    ],
  };
}

export default async function Page({ params, searchParams }: Props) {
  const [{ id }, { region, page, from, reviewsPage }] = await Promise.all([
    params,
    searchParams,
  ]);
  const currentPage = pageNumber(page);
  const reviewPage = pageNumber(reviewsPage);
  const [{ profile, regions, selected, workRegions }, reviews, incoming] =
    await Promise.all([
      loadProfile(
        id,
        typeof region === 'string' ? region : undefined,
        currentPage,
      ),
      publicProfessionalReviews(id, reviewPage),
      headers(),
    ]);
  const rating =
    profile.showRating === false
      ? null
      : reviews
        ? reviews.rating
        : profile.rating;
  const reviewCount = reviews?.reviewCount ?? profile.reviewCount;
  const previous =
    typeof from === 'string'
      ? Object.fromEntries(new URLSearchParams(from))
      : {};
  const previousRegion = regions.find(
    (item) => item.code === previous.region,
  )?.code;
  const directoryQuery = directoryParams(
    previous.region === 'all' ? undefined : (previousRegion ?? selected?.code),
    profile.kind,
    directoryFilters(previous),
    pageNumber(previous.page),
    directoryLayout(previous.layout),
  );
  const directoryAnchor = directoryEntry(previous.entry);
  const directoryHref =
    '/professionals?' +
    directoryQuery +
    (typeof from === 'string'
      ? '#' + directoryResultAnchors[directoryAnchor] + encodeURIComponent(id)
      : '');
  function pageHref(
    number: number,
    regionCode = selected?.code,
    review = reviewPage,
  ) {
    const query = new URLSearchParams();
    if (regionCode) query.set('region', regionCode);
    if (typeof from === 'string') {
      query.set('from', directorySource(directoryQuery, directoryAnchor));
    }
    if (number > 1) query.set('page', String(number));
    if (review > 1) query.set('reviewsPage', String(review));
    return '/professionals/' + id + (query.size ? '?' + query : '');
  }
  if (currentPage > Math.max(1, profile.listingPageCount))
    redirect(pageHref(Math.max(1, profile.listingPageCount)));

  return (
    <main id="content" className={styles.profile}>
      <script
        type="application/ld+json"
        nonce={incoming.get('x-nonce') ?? undefined}
        dangerouslySetInnerHTML={{
          __html: jsonLd(profileSchema(profile, reviews)),
        }}
      />
      <Link className={styles.profileBack} href={directoryHref}>
        Агенты и агентства
      </Link>
      <header className={styles.profileHero}>
        <div className={styles.profileOverview}>
          <ProfessionalIdentity profile={profile} heading />
          {rating != null && (
            <p className={styles.profileRating}>
              <span aria-hidden="true">★</span> Рейтинг{' '}
              {rating.toLocaleString('ru-RU', { maximumFractionDigits: 1 })} из
              5
            </p>
          )}
        </div>
        <nav className={styles.profileLinks} aria-label="Разделы профиля">
          <Link href={pageHref(1, '') + '#professional-listings'}>
            Активные объявления ({profile.listingCount.toLocaleString('ru-RU')})
          </Link>
          <a href="#professional-reviews">
            Отзывы
            {typeof reviewCount === 'number'
              ? ' (' + reviewCount.toLocaleString('ru-RU') + ')'
              : ''}
          </a>
        </nav>
      </header>
      <div className={styles.profileDetails}>
        <ProfessionalFacts profile={profile} regions={regions} />
        {Boolean(profile.agencies?.length) && (
          <section aria-labelledby="professional-agencies">
            <h2 id="professional-agencies">
              {profile.agencies?.length === 1 ? 'Агентство' : 'Агентства'}
            </h2>
            <ul className={styles.professionalAgencies} role="list">
              {profile.agencies?.map((agency) => (
                <li key={agency.id}>
                  <Link
                    href={'/professionals/' + encodeURIComponent(agency.id)}
                  >
                    {agency.name}
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        )}
        {Boolean(profile.certificates?.length) && (
          <section aria-label="Сертификаты">
            <h2>Сертификаты</h2>
            <ul className={styles.certificates}>
              {profile.certificates?.map((id, index) => (
                <li key={id}>
                  <a
                    href={
                      '/api/v1/search/professionals/' +
                      profile.id +
                      '/certificates/' +
                      id
                    }
                  >
                    Сертификат {index + 1}
                  </a>
                </li>
              ))}
            </ul>
          </section>
        )}
        {workRegions.length > 0 && (
          <section aria-labelledby="professional-work-regions">
            <h2 id="professional-work-regions">Регионы работы</h2>
            <ul className={styles.workRegions}>
              {workRegions.map(({ code, name }) => (
                <li key={code}>{name}</li>
              ))}
            </ul>
          </section>
        )}
      </div>
      <section
        aria-labelledby="professional-reviews"
        className={styles.reviews}
      >
        <h2 id="professional-reviews">Рейтинг и отзывы клиентов</h2>
        {typeof rating === 'number' && (
          <p>
            Средняя оценка{' '}
            {rating.toLocaleString('ru-RU', { maximumFractionDigits: 1 })} из 5.
          </p>
        )}
        {reviews ? (
          <>
            {reviews.items.length ? (
              <ul className={styles.reviewList}>
                {reviews.items.map((review) => (
                  <li key={review.id}>
                    <strong>{review.authorName}</strong>
                    <span>{review.rating} из 5</span>
                    <time dateTime={review.createdAt}>
                      {new Date(review.createdAt).toLocaleDateString('ru-RU', {
                        timeZone: 'Europe/Moscow',
                      })}
                    </time>
                    <p>{review.text}</p>
                  </li>
                ))}
              </ul>
            ) : (
              <p>
                {reviewPage === 1
                  ? 'Опубликованных отзывов пока нет.'
                  : 'На этой странице отзывов нет.'}
              </p>
            )}
            {(reviewPage > 1 || reviews.hasMore) && (
              <nav className={styles.pagination} aria-label="Страницы отзывов">
                {reviewPage > 1 && (
                  <Link
                    href={
                      pageHref(currentPage, selected?.code, reviewPage - 1) +
                      '#professional-reviews'
                    }
                  >
                    Предыдущие отзывы
                  </Link>
                )}
                {reviews.hasMore && (
                  <Link
                    href={
                      pageHref(currentPage, selected?.code, reviewPage + 1) +
                      '#professional-reviews'
                    }
                  >
                    Следующие отзывы
                  </Link>
                )}
              </nav>
            )}
          </>
        ) : (
          <p>Не удалось загрузить отзывы.</p>
        )}
        <ProfessionalReviewForm key={id} profileId={id} />
      </section>
      <section aria-labelledby="professional-listings">
        <h2 id="professional-listings">Активные объявления</h2>
        {workRegions.length > 0 && (
          <nav className="toolbar" aria-label="Фильтр объявлений по региону">
            <Link
              href={pageHref(1, '')}
              aria-current={!selected ? 'page' : undefined}
            >
              Все регионы ({profile.listingCount.toLocaleString('ru-RU')})
            </Link>
            {workRegions.map(({ code, name }) => (
              <Link
                key={code}
                href={pageHref(1, code)}
                aria-current={selected?.code === code ? 'page' : undefined}
              >
                {name} (
                {(profile.listingCountsByRegion[code] ?? 0).toLocaleString(
                  'ru-RU',
                )}
                )
              </Link>
            ))}
          </nav>
        )}
        {profile.listings.length > 0 ? (
          <div className="cards">
            {profile.listings.map((listing) => (
              <Card key={listing.id} listing={listing} />
            ))}
          </div>
        ) : (
          <p>
            {selected
              ? 'В этом регионе пока нет опубликованных объявлений.'
              : 'У этого профиля пока нет опубликованных объявлений.'}
          </p>
        )}
        {profile.listingPageCount > 1 && (
          <nav className="toolbar" aria-label="Страницы объявлений">
            {currentPage > 1 && (
              <Link href={pageHref(currentPage - 1)}>Предыдущая</Link>
            )}
            <span>
              Страница {currentPage} из {profile.listingPageCount}
            </span>
            {currentPage < profile.listingPageCount && (
              <Link href={pageHref(currentPage + 1)}>Следующая</Link>
            )}
          </nav>
        )}
      </section>
    </main>
  );
}
