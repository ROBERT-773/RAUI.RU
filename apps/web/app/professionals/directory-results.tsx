import Link from 'next/link';
import { ProfessionalFacts } from '../../components/professional-facts';
import { ProfessionalIdentity } from '../../components/professional-identity';
import {
  directoryResultAnchors,
  directorySource,
  type DirectoryEntry,
  type DirectoryLayout,
} from '../../lib/professional-directory';
import type { ProfessionalDirectoryEntry } from '../../lib/server';
import styles from './directory.module.css';

type Profile = ProfessionalDirectoryEntry;

function Rating({ profile, href }: { profile: Profile; href: string }) {
  const { rating, reviewCount, showRating } = profile;
  if (reviewCount === undefined) return null;
  if (reviewCount === 0)
    return <p className={styles.resultRating}>Пока нет отзывов</p>;
  const paintedRating = Math.round((rating ?? 0) * 2) / 2;
  return (
    <p className={styles.resultRating}>
      {showRating !== false && rating != null && (
        <>
          <span className={styles.resultStars} aria-hidden="true">
            {[1, 2, 3, 4, 5].map((star) => (
              <span
                key={star}
                className={
                  star <= paintedRating
                    ? styles.resultStarFull
                    : star - paintedRating === 0.5
                      ? styles.resultStarHalf
                      : undefined
                }
              >
                ★
              </span>
            ))}
          </span>
          <strong>
            {rating.toLocaleString('ru-RU', { maximumFractionDigits: 1 })} из 5
          </strong>
        </>
      )}
      <Link
        id={directoryResultAnchors.reviews + profile.id}
        href={href + '#professional-reviews'}
      >
        Отзывы: {reviewCount.toLocaleString('ru-RU')}
      </Link>
    </p>
  );
}

export default function DirectoryResults({
  items,
  directoryQuery,
  layout,
  kind,
  regions,
}: {
  items: Profile[];
  directoryQuery: string;
  layout: DirectoryLayout;
  kind: Profile['kind'];
  regions: { code: string; name: string }[];
}) {
  const pictured = items.filter(({ imageId }) => imageId);
  const unpictured = items.filter(({ imageId }) => !imageId);

  function cards(profiles: Profile[]) {
    return (
      <ul
        role="list"
        className={`${styles.results} ${layout === 'tiles' ? styles.resultTiles : styles.resultRows}`}
      >
        {profiles.map((profile) => {
          const href = (entry: DirectoryEntry) =>
            '/professionals/' +
            encodeURIComponent(profile.id) +
            '?' +
            new URLSearchParams({
              from: directorySource(directoryQuery, entry),
            });
          const rating = <Rating profile={profile} href={href('reviews')} />;
          const excerpt = layout === 'list' && profile.reviewExcerpt?.trim();
          const agencies =
            profile.kind === 'agent' ? (profile.agencies ?? []) : [];
          const remaining =
            (profile.agencyCount ?? agencies.length) - agencies.length;
          return (
            <li className={styles.resultCard} key={profile.id}>
              <ProfessionalIdentity
                className={styles.resultIdentity}
                profile={profile}
                profileHref={href('profile')}
                profileLinkId={directoryResultAnchors.profile + profile.id}
                showRole={false}
              >
                {agencies.length > 0 && (
                  <ul
                    role="list"
                    className={styles.resultAgencies}
                    aria-label="Агентства риелтора"
                  >
                    {agencies.map(({ id, name }) => (
                      <li key={id} className={styles.resultAgencyName}>
                        {name}
                      </li>
                    ))}
                    {remaining > 0 && (
                      <li>Ещё {remaining.toLocaleString('ru-RU')} в профиле</li>
                    )}
                  </ul>
                )}
              </ProfessionalIdentity>
              {excerpt ? (
                <div className={styles.resultFeedback}>
                  {rating}
                  <q className={styles.resultQuote}>{excerpt}</q>
                </div>
              ) : (
                rating
              )}
              <ProfessionalFacts profile={profile} regions={regions} />
              {typeof profile.listingCount === 'number' && (
                <div className={styles.resultActions}>
                  <Link
                    id={directoryResultAnchors.listings + profile.id}
                    href={href('listings') + '#professional-listings'}
                  >
                    Активные объявления (
                    {profile.listingCount.toLocaleString('ru-RU')})
                  </Link>
                </div>
              )}
            </li>
          );
        })}
      </ul>
    );
  }

  return (
    <>
      {pictured.length > 0 && cards(pictured)}
      {unpictured.length > 0 && (
        <section
          className={styles.unpictured}
          aria-labelledby="directory-unpictured"
        >
          <h2 id="directory-unpictured">
            {kind === 'agency' ? 'Агентства без логотипа' : 'Агенты без фото'}
          </h2>
          {cards(unpictured)}
        </section>
      )}
    </>
  );
}
