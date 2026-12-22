import type { Metadata } from 'next';
import { headers } from 'next/headers';
import { portalPreviewImage } from '../../../components/public-page-meta';
import Link from 'next/link';
import { cache } from 'react';
import { jsonLd } from '../../../lib/security';
import Breadcrumbs from '../../../components/breadcrumbs';
import {
  directoryCrumbs,
  professionalEntity,
  profileImage,
  profilePath,
} from '../public-profile';
import {
  ArrowDownRight,
  ArrowUpRight,
  BriefcaseBusiness,
  Building2,
  FileCheck2,
  Globe2,
  House,
  MapPin,
  MessageSquareText,
  UsersRound,
} from 'lucide-react';
import { mediaHref } from '../../../lib/listing-external-media';
import AgencyPublicTeam from '../../../components/agency-public-team';
import ProfessionalProfileFocus from '../../../components/professional-profile-focus';
import {
  directoryFilters,
  directoryEntry,
  directoryLayout,
  directoryResultAnchors,
  directorySource,
  directoryParams,
  pageNumber,
  professionalDeal,
  professionalCertificates,
  serviceLabels,
  specializationLabels,
  type PageQuery,
  type ProfessionalDeal,
} from '../../../lib/professional-directory';
import { agencyReturn, teamSearch } from '../../../lib/professional-team';
import { publicWrittenReviewCount } from '../../../lib/professional-reviews';
import { profileListingAnchorPrefix } from '../../../lib/professional-listing-return';
import styles from '../directory.module.css';
import { notFound, redirect } from 'next/navigation';
import { ProfessionalReviewForm } from '../../../components/professional-review-form';
import { Card } from '../../../components/card';
import {
  publicProfessional,
  publicProfessionalReviews,
  publicProfessionalTeam,
  publicRegions,
  site,
  type ProfessionalReviews,
  type ProfessionalDirectoryEntry,
} from '../../../lib/server';
import {
  ProfessionalIdentity,
  ProfileStars,
} from '../../../components/professional-identity';

type Props = {
  params: Promise<{ id: string }>;
  searchParams: Promise<PageQuery>;
};

const loadProfile = cache(
  async (
    id: string,
    region: string | undefined,
    page: number,
    deal: ProfessionalDeal | '' = '',
  ) => {
    const regions = await publicRegions();
    const selected = regions.find(({ code }) => code === region);
    const profile = await publicProfessional(id, selected?.code, page, deal);
    if (!profile) notFound();
    const workRegions = regions.filter(({ code }) =>
      profile.regionCodes.includes(code),
    );
    return { profile, regions, selected, workRegions };
  },
);

export async function generateMetadata({
  params,
  searchParams,
}: Props): Promise<Metadata> {
  const [{ id }, { region, page, deal }] = await Promise.all([
    params,
    searchParams,
  ]);
  const { profile, workRegions } = await loadProfile(
    id,
    typeof region === 'string' ? region : undefined,
    pageNumber(page),
    professionalDeal(deal),
  );
  const role =
    profile.kind === 'agency'
      ? 'агентство недвижимости'
      : 'агент по недвижимости';
  const title = profile.name + ' — ' + role + ' | RAUI.RU';
  const writtenReviewCount = publicWrittenReviewCount(
    profile,
    profile.showRating,
  );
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
    'Активных объявлений — ' +
      (profile.listingPortfolioCount ?? profile.listingCount) +
      '.',
    ...(profile.showRating !== false &&
    profile.writtenReviewCount !== undefined &&
    profile.reviewCount
      ? ['Оценок — ' + profile.reviewCount + '.']
      : []),
    ...(writtenReviewCount
      ? ['Отзывов клиентов — ' + writtenReviewCount + '.']
      : []),
  ].join(' ');
  const canonical = site + profilePath(profile);
  const image = profileImage(profile);
  return {
    title,
    description,
    alternates: { canonical },
    openGraph: {
      type: profile.kind === 'agent' ? 'profile' : 'website',
      title,
      description,
      url: canonical,
      images: [
        image ? { url: image, alt: profile.name } : portalPreviewImage(),
      ],
    },
  };
}

function profileSchema(
  profile: ProfessionalDirectoryEntry,
  reviews: ProfessionalReviews | null,
) {
  const entity = professionalEntity(profile);
  const { url } = entity;
  const itemReviewed = { '@id': entity['@id'] };
  const publicReviews =
    profile.showRating !== false &&
    reviews &&
    reviews.reviewCount > 0 &&
    reviews.rating != null;
  return {
    '@context': 'https://schema.org',
    '@graph': [
      { '@type': 'ProfilePage', '@id': url, url, mainEntity: itemReviewed },
      entity,
      ...(publicReviews
        ? [
            {
              '@type': 'AggregateRating',
              itemReviewed,
              ratingValue: reviews.rating,
              ratingCount: reviews.reviewCount,
              reviewCount: reviews.writtenReviewCount ?? reviews.reviewCount,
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

const ratingPlural = new Intl.PluralRules('ru-RU');

function CoverRating({
  rating,
  count,
}: {
  rating: number;
  count: number | undefined;
}) {
  const score = Math.round(rating * 10) / 10;
  const label = score.toLocaleString('ru-RU', {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  });
  const form = count ? ratingPlural.select(count) : null;
  const votes = count
    ? count.toLocaleString('ru-RU') +
      ' ' +
      (form === 'one' ? 'оценка' : form === 'few' ? 'оценки' : 'оценок')
    : 'из 5';
  return (
    <Link
      prefetch={false}
      className={styles.profileRating}
      href="#professional-reviews"
      aria-label={'Рейтинг ' + label + ' из 5' + (count ? ', ' + votes : '')}
    >
      <strong>{label}</strong>
      <span>
        <ProfileStars className={styles.coverStars} score={score} />
        <span>{votes}</span>
      </span>
    </Link>
  );
}

export default async function Page({ params, searchParams }: Props) {
  const [
    { id },
    {
      region,
      page,
      deal,
      from,
      review,
      reviewsPage,
      teamQ,
      teamPage,
      teamFrom,
    },
  ] = await Promise.all([params, searchParams]);
  const currentPage = pageNumber(page);
  const selectedDeal = professionalDeal(deal);
  const reviewPage = pageNumber(reviewsPage);
  const [{ profile, regions, selected, workRegions }, reviews, incoming] =
    await Promise.all([
      loadProfile(
        id,
        typeof region === 'string' ? region : undefined,
        currentPage,
        selectedDeal,
      ),
      publicProfessionalReviews(id, reviewPage),
      headers(),
    ]);
  const teamPageNumber = pageNumber(teamPage);
  const openReview = review === '1';
  const nameSearch = teamSearch(teamQ);
  const team =
    profile.kind === 'agency'
      ? await publicProfessionalTeam(id, nameSearch, teamPageNumber)
      : null;
  const agencyOrigin =
    profile.kind === 'agent'
      ? agencyReturn(
          teamFrom,
          profile.id,
          profile.agencies ?? [],
          regions.map(({ code }) => code),
        )
      : null;
  const rating =
    profile.showRating === false
      ? null
      : reviews
        ? reviews.rating
        : profile.rating;
  const ratingCount = reviews?.reviewCount ?? profile.reviewCount;
  const writtenReviewCount = publicWrittenReviewCount(
    reviews ?? profile,
    profile.showRating,
  );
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
  const entry = directoryEntry(previous.entry);
  const directoryHref =
    '/professionals?' +
    directoryQuery +
    (typeof from === 'string'
      ? '#' + directoryResultAnchors[entry] + encodeURIComponent(id)
      : '');
  function pageParams(
    number: number,
    regionCode = selected?.code,
    review = reviewPage,
    listingDeal = selectedDeal,
  ) {
    const query = new URLSearchParams();
    if (regionCode) query.set('region', regionCode);
    if (listingDeal) query.set('deal', listingDeal);
    if (typeof from === 'string')
      query.set('from', directorySource(directoryQuery, entry));
    if (number > 1) query.set('page', String(number));
    if (review > 1) query.set('reviewsPage', String(review));
    if (profile.kind === 'agency') {
      if (nameSearch) query.set('teamQ', nameSearch);
      if (teamPageNumber > 1) query.set('teamPage', String(teamPageNumber));
    }
    if (agencyOrigin) query.set('teamFrom', agencyOrigin.source);
    return query;
  }
  function pageHref(
    number: number,
    regionCode = selected?.code,
    review = reviewPage,
    listingDeal = selectedDeal,
  ) {
    const query = pageParams(number, regionCode, review, listingDeal);
    return '/professionals/' + id + (query.size ? '?' + query : '');
  }
  if (currentPage > Math.max(1, profile.listingPageCount))
    redirect(pageHref(Math.max(1, profile.listingPageCount)));

  function listingsHref(
    page: number,
    regionCode = selected?.code,
    listingDeal = selectedDeal,
  ) {
    return (
      pageHref(page, regionCode, reviewPage, listingDeal) +
      '#professional-listings'
    );
  }

  const dealFilters = { '': 'Все', sale: 'Продажа', rent: 'Аренда' } as const;
  const certificates = professionalCertificates(profile).filter(
    ({ published }) => published,
  );
  const portfolioSize = profile.listingPortfolioCount ?? profile.listingCount;
  const portfolioCount = portfolioSize.toLocaleString('ru-RU');
  // A listing may be outside the professional's declared service area.
  const listingRegions = regions.filter(
    ({ code }) =>
      profile.regionCodes.includes(code) ||
      (profile.listingCountsByRegion[code] ?? 0) > 0 ||
      code === selected?.code,
  );
  const otherCount =
    profile.listingCount -
    listingRegions.reduce(
      (sum, { code }) => sum + (profile.listingCountsByRegion[code] ?? 0),
      0,
    );
  const agency = profile.kind === 'agency';
  const website = agency ? mediaHref(profile.websiteUrl) : undefined;
  const services = profile.services ?? [];
  const specialties = profile.specializations ?? [];
  const offices = profile.officeAddresses ?? [];
  const districts = profile.districts ?? [];
  const about = profile.about?.trim();
  const showDealFilters =
    Boolean(selectedDeal) || (profile.listingDeals?.length ?? 0) > 1;
  const listingSource = pageParams(currentPage);
  listingSource.set('profile', profile.id);
  const professionalFrom = listingSource.toString();

  return (
    <main id="content" className={styles.profile}>
      <script
        type="application/ld+json"
        nonce={incoming.get('x-nonce') ?? undefined}
        dangerouslySetInnerHTML={{
          __html: jsonLd(profileSchema(profile, reviews)),
        }}
      />
      <Breadcrumbs
        items={[
          ...directoryCrumbs,
          { label: profile.name, href: profilePath(profile) },
        ]}
      />
      {(agencyOrigin ||
        typeof from === 'string' ||
        selected ||
        profile.kind === 'agency') && (
        <Link
          className={styles.profileBack}
          href={agencyOrigin?.href ?? directoryHref}
        >
          {agencyOrigin ? 'К команде агентства' : 'Агенты и агентства'}
        </Link>
      )}
      <header className={styles.profileHero}>
        <div className={styles.profileOverview}>
          <ProfessionalIdentity
            profile={profile}
            heading
            className={styles.featured}
          />
          {rating != null && rating > 0 ? (
            <CoverRating rating={rating} count={ratingCount} />
          ) : (
            profile.showRating !== false &&
            ratingCount === 0 && (
              <p className={styles.noRating}>Пока без оценок</p>
            )
          )}
        </div>
        <nav className={styles.profileLinks} aria-label="Разделы профиля">
          {agency && (
            <Link prefetch={false} href="#agency-team">
              <UsersRound aria-hidden="true" size={21} />
              <span>
                Команда
                {team ? ' (' + team.total.toLocaleString('ru-RU') + ')' : ''}
              </span>
              <ArrowDownRight aria-hidden="true" size={18} />
            </Link>
          )}
          <Link
            aria-label={'Активные объявления (' + portfolioCount + ')'}
            href={listingsHref(1, '', '')}
          >
            <House aria-hidden="true" size={21} />
            <span className={styles.listingLabel}>
              <span className={styles.fullLabel}>Активные </span>объявления (
              {portfolioCount})
            </span>
            <ArrowDownRight aria-hidden="true" size={18} />
          </Link>
          <Link prefetch={false} href="#professional-reviews">
            <MessageSquareText aria-hidden="true" size={21} />
            <span>
              Отзывы
              {typeof writtenReviewCount === 'number'
                ? ' (' + writtenReviewCount.toLocaleString('ru-RU') + ')'
                : ''}
            </span>
            <ArrowDownRight aria-hidden="true" size={18} />
          </Link>
        </nav>
        {!agency && (
          <p className={styles.contactHint}>
            <strong>Как связаться с агентом</strong>{' '}
            {portfolioSize > 0 ? (
              <>
                <Link href={listingsHref(1, '', '')}>Выберите объявление</Link>.
                Агент указывает способы связи отдельно для каждого объекта.
              </>
            ) : (
              'Способы связи указаны в объявлениях. У агента пока нет активных объявлений.'
            )}
          </p>
        )}
      </header>
      <div className={styles.profileDetails}>
        {Boolean(about || services.length || specialties.length) && (
          <section aria-labelledby="professional-about">
            <h2 id="professional-about">
              <BriefcaseBusiness aria-hidden="true" size={20} />
              {agency ? 'О компании' : 'Об агенте'}
            </h2>
            {about && <p className={styles.bio}>{about}</p>}
            {services.length > 0 && (
              <div>
                <h3>Услуги</h3>
                <ul className={styles.services}>
                  {services.map((service) => (
                    <li key={service}>{serviceLabels[service]}</li>
                  ))}
                </ul>
              </div>
            )}
            {specialties.length > 0 && (
              <div>
                <h3>Специализация</h3>
                <ul className={styles.specialties}>
                  {specialties.map((specialty) => (
                    <li key={specialty}>{specializationLabels[specialty]}</li>
                  ))}
                </ul>
              </div>
            )}
          </section>
        )}
        {Boolean(
          workRegions.length ||
          offices.length ||
          districts.length ||
          website ||
          (agency && profile.publicInn),
        ) && (
          <section aria-labelledby="professional-work-regions">
            <h2 id="professional-work-regions">
              <MapPin aria-hidden="true" size={20} />
              {workRegions.length ? 'Регионы работы' : 'Место работы'}
            </h2>
            {workRegions.length > 0 && (
              <ul className={styles.workRegions}>
                {workRegions.map(({ code, name }) => (
                  <li key={code}>{name}</li>
                ))}
              </ul>
            )}
            {districts.length > 0 && (
              <div>
                <h3>Районы работы</h3>
                <p>
                  {districts
                    .map(({ regionCode, name }) => {
                      const region = regions.find(
                        (item) => item.code === regionCode,
                      );
                      return region ? name + ' (' + region.name + ')' : name;
                    })
                    .join(', ')}
                </p>
              </div>
            )}
            {offices.length > 0 && (
              <div>
                <h3>
                  {offices.length === 1 ? 'Адрес офиса' : 'Адреса офисов'}
                </h3>
                <ul className={styles.officeList}>
                  {offices.map((address) => (
                    <li key={address}>{address}</li>
                  ))}
                </ul>
              </div>
            )}
            {agency && profile.publicInn && (
              <div>
                <h3>ИНН агентства</h3>
                <p>{profile.publicInn}</p>
              </div>
            )}
            {website && (
              <a
                className={styles.website}
                href={website}
                rel="noopener noreferrer"
                target="_blank"
              >
                <Globe2 size={17} aria-hidden="true" />
                {new URL(website).host}
                <ArrowUpRight size={17} aria-hidden="true" />
              </a>
            )}
          </section>
        )}
        {Boolean(profile.agencies?.length) && (
          <section aria-labelledby="professional-agencies">
            <h2 id="professional-agencies">
              <Building2 size={20} aria-hidden="true" />
              {profile.agencies?.length === 1 ? 'Агентство' : 'Агентства'}
            </h2>
            <ul className={styles.professionalAgencies}>
              {profile.agencies?.map((agency) => (
                <li key={agency.id}>
                  <Link
                    href={
                      '/professionals/' +
                      encodeURIComponent(agency.id) +
                      '#agency-team'
                    }
                  >
                    {agency.name}
                    <ArrowUpRight size={18} aria-hidden="true" />
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        )}
        {certificates.length > 0 && (
          <section aria-labelledby="professional-certificates">
            <h2 id="professional-certificates">
              <FileCheck2 size={20} aria-hidden="true" />
              Дипломы и сертификаты
            </h2>
            <ul className={styles.certificates}>
              {certificates.map(({ id, title, mediaType }, index) => (
                <li key={id}>
                  <a
                    href={
                      '/api/v1/search/professionals/' +
                      encodeURIComponent(profile.id) +
                      '/certificates/' +
                      encodeURIComponent(id)
                    }
                    {...(mediaType === 'application/pdf' && {
                      download: 'certificate.pdf',
                    })}
                  >
                    <span className={styles.certificateTitle}>
                      {title || 'Сертификат ' + (index + 1)}
                    </span>
                    {mediaType === 'application/pdf' && (
                      <span
                        className={styles.certificateType}
                        aria-hidden="true"
                      >
                        PDF
                      </span>
                    )}
                    <ArrowUpRight size={18} aria-hidden="true" />
                  </a>
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
      {profile.kind === 'agency' && (
        <AgencyPublicTeam
          id={profile.id}
          team={team}
          query={nameSearch}
          page={teamPageNumber}
          profileQuery={pageParams(currentPage)}
        />
      )}
      <section
        aria-labelledby="professional-reviews"
        className={styles.reviews}
      >
        <h2 id="professional-reviews">
          <MessageSquareText size={20} aria-hidden="true" />
          Рейтинг и отзывы клиентов
        </h2>
        {typeof rating === 'number' && (
          <p>
            Средняя оценка{' '}
            {rating.toLocaleString('ru-RU', { maximumFractionDigits: 1 })} из 5.
          </p>
        )}
        {ratingCount !== undefined && writtenReviewCount !== undefined && (
          <p>
            {profile.showRating !== false && (
              <>Оценки: {ratingCount.toLocaleString('ru-RU')} · </>
            )}
            Отзывы: {writtenReviewCount.toLocaleString('ru-RU')}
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
                    {review.ownerReply && (
                      <div className={styles.reviewReply}>
                        <h3>
                          {profile.kind === 'agency'
                            ? 'Ответ агентства'
                            : 'Ответ риелтора'}
                        </h3>
                        <p>{review.ownerReply.text}</p>
                      </div>
                    )}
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
        <ProfessionalReviewForm
          key={id}
          profileId={id}
          kind={profile.kind}
          profileName={profile.name}
          initiallyOpen={openReview}
        />
      </section>
      <section aria-labelledby="professional-listings">
        <h2 id="professional-listings" tabIndex={-1}>
          <House size={20} aria-hidden="true" />
          Активные объявления
        </h2>
        <ProfessionalProfileFocus
          anchorPrefix={profileListingAnchorPrefix}
          sectionId="professional-listings"
          scope={professionalFrom}
        />
        {showDealFilters && (
          <nav
            className={`toolbar ${styles.profileRegions} ${styles.profileDeals}`}
            aria-label="Тип объявления"
          >
            {(Object.keys(dealFilters) as (keyof typeof dealFilters)[]).map(
              (option) => (
                <Link
                  key={option}
                  href={listingsHref(1, selected?.code, option)}
                  aria-current={selectedDeal === option ? 'page' : undefined}
                >
                  {dealFilters[option]}
                </Link>
              ),
            )}
          </nav>
        )}
        {(listingRegions.length > 0 || otherCount > 0) && (
          <nav
            className={`toolbar ${styles.profileRegions}`}
            aria-label="Фильтр объявлений по региону"
          >
            <Link
              href={listingsHref(1, '')}
              aria-current={!selected ? 'page' : undefined}
            >
              Все регионы ({profile.listingCount.toLocaleString('ru-RU')})
            </Link>
            {listingRegions.map(({ code, name }) => (
              <Link
                key={code}
                href={listingsHref(1, code)}
                aria-current={selected?.code === code ? 'page' : undefined}
              >
                {name} (
                {(profile.listingCountsByRegion[code] ?? 0).toLocaleString(
                  'ru-RU',
                )}
                )
              </Link>
            ))}
            {otherCount > 0 && (
              <span>
                Другие регионы ({otherCount.toLocaleString('ru-RU')}) — в списке
                «Все регионы»
              </span>
            )}
          </nav>
        )}
        {profile.listings.length > 0 ? (
          <div className="cards">
            {profile.listings.map((listing) => (
              <Card
                key={listing.id}
                listing={listing}
                professionalFrom={professionalFrom}
              />
            ))}
          </div>
        ) : (
          <p>
            {selectedDeal
              ? 'По выбранным условиям пока нет объявлений.'
              : selected
                ? 'В этом регионе пока нет опубликованных объявлений.'
                : 'У этого профиля пока нет опубликованных объявлений.'}
          </p>
        )}
        {profile.listingPageCount > 1 && (
          <nav className="toolbar" aria-label="Страницы объявлений">
            {currentPage > 1 && (
              <Link href={listingsHref(currentPage - 1)}>Предыдущая</Link>
            )}
            <span>
              Страница {currentPage} из {profile.listingPageCount}
            </span>
            {currentPage < profile.listingPageCount && (
              <Link href={listingsHref(currentPage + 1)}>Следующая</Link>
            )}
          </nav>
        )}
      </section>
    </main>
  );
}
