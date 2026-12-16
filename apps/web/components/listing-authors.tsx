import Link from 'next/link';
import {
  ArrowDown,
  ArrowUpRight,
  ChevronRight,
  House,
  MessageSquareText,
  Phone,
  SquarePen,
  UserRound,
} from 'lucide-react';
import type { ListingProfessional, SellerType } from '../lib/server';
import { ProfileStars, sellerRoles } from './professional-identity';
import { AuthorPicture } from './listing-author-picture';
import styles from './listing-authors.module.css';

type Authors = { profiles?: ListingProfessional[] | undefined };
const plural = new Intl.PluralRules('ru-RU');
function count(n: number, one: string, few: string, many: string) {
  const form = plural.select(n);
  return (
    n.toLocaleString('ru-RU') +
    ' ' +
    (form === 'one' ? one : form === 'few' ? few : many)
  );
}

export function ListingAuthorSummary({ profiles = [] }: Authors) {
  const agent = profiles.find((p) => p.kind === 'agent');
  const agency = profiles.find((p) => p.kind === 'agency');
  const first = agent ?? agency;
  if (!first) return null;
  return (
    <Link
      prefetch={false}
      className={styles.summary}
      href="#listing-professionals"
    >
      <AuthorPicture profile={first} compact />
      <span>
        <strong>{first.name}</strong>
        <span>{agent && agency ? agency.name : sellerRoles[first.kind]}</span>
      </span>
      <ArrowDown size={18} aria-hidden="true" />
    </Link>
  );
}

function Reputation({
  profile,
  href,
}: {
  profile: ListingProfessional;
  href: string;
}) {
  const { rating, reviewCount, writtenReviewCount, showRating } = profile;
  const scored =
    showRating !== false &&
    typeof rating === 'number' &&
    rating >= 1 &&
    rating <= 5;
  const hasText =
    typeof writtenReviewCount === 'number' && writtenReviewCount > 0;
  // Missing statistics on older API versions are not a zero score.
  const empty = showRating !== false && rating === null && reviewCount === 0;
  return (
    <Link
      className={styles.reputation}
      prefetch={false}
      href={href + '#professional-reviews'}
    >
      <span className={styles.linkSubject}>
        {profile.kind === 'agency' ? 'Отзывы об агентстве' : 'Отзывы об агенте'}{' '}
        «{profile.name}».
      </span>
      {scored && (
        <>
          <strong>
            {rating.toLocaleString('ru-RU', {
              minimumFractionDigits: 1,
              maximumFractionDigits: 1,
            })}
          </strong>
          <ProfileStars score={rating} className={styles.stars} />
          {typeof reviewCount === 'number' && (
            <span>{count(reviewCount, 'оценка', 'оценки', 'оценок')}</span>
          )}
        </>
      )}
      {empty && <span>Пока нет оценок</span>}
      {(hasText || (!scored && !empty)) && (
        <span className={styles.reviews}>
          {hasText
            ? count(writtenReviewCount, 'отзыв', 'отзыва', 'отзывов')
            : 'Отзывы'}
        </span>
      )}
    </Link>
  );
}

export function ListingAuthors({
  profiles = [],
  sellerType = 'other',
  callsAllowed = false,
  messagesAllowed = false,
  managed = false,
}: Authors & {
  sellerType?: SellerType | undefined;
  callsAllowed?: boolean;
  messagesAllowed?: boolean;
  managed?: boolean;
}) {
  return (
    <section className={styles.section} aria-labelledby="listing-professionals">
      <div className={styles.heading}>
        <h2 id="listing-professionals">Автор объявления</h2>
        {(callsAllowed || messagesAllowed) && (
          <Link
            prefetch={false}
            className={styles.contact}
            href="#seller-contact"
          >
            {callsAllowed ? (
              <Phone size={17} aria-hidden="true" />
            ) : (
              <MessageSquareText size={17} aria-hidden="true" />
            )}
            {callsAllowed
              ? messagesAllowed
                ? 'Телефон и чат'
                : 'Телефон'
              : 'Чат с автором'}
            <ChevronRight size={17} aria-hidden="true" />
          </Link>
        )}
      </div>
      {profiles.length > 0 ? (
        <ul className={styles.profiles} role="list">
          {profiles.map((profile) => {
            const href = '/professionals/' + encodeURIComponent(profile.id);
            const agency = profile.kind === 'agency';
            const listings = profile.activeListings;
            const subject = agency ? 'агентства' : 'агента';
            const portfolioLabel =
              typeof listings === 'number'
                ? count(listings, 'объект', 'объекта', 'объектов')
                : 'Все объекты';
            return (
              <li key={profile.id} className={styles.card}>
                <div className={styles.cover}>
                  <Link
                    prefetch={false}
                    href={href}
                    className={styles.identity}
                    aria-label={profile.name}
                  >
                    <AuthorPicture profile={profile} />
                    <span className={styles.caption}>
                      <span>{agency ? 'Агентство недвижимости' : 'Агент'}</span>
                      <strong>{profile.name}</strong>
                    </span>
                    <ArrowUpRight size={20} aria-hidden="true" />
                  </Link>
                  <Reputation href={href} profile={profile} />
                </div>
                <div className={styles.actions}>
                  <Link
                    prefetch={false}
                    href={href + '#professional-listings'}
                    aria-label={
                      portfolioLabel + ' ' + subject + ' «' + profile.name + '»'
                    }
                  >
                    <House size={17} aria-hidden="true" />
                    {portfolioLabel}
                  </Link>
                  {!managed && (
                    <Link
                      prefetch={false}
                      href={href + '?review=1#professional-review-form'}
                    >
                      <SquarePen size={17} aria-hidden="true" />
                      {agency ? 'Оценить агентство' : 'Оценить агента'}
                    </Link>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className={styles.fallback}>
          <UserRound size={20} aria-hidden="true" />
          {sellerType === 'other'
            ? 'Публичная карточка недоступна'
            : sellerRoles[sellerType]}
        </p>
      )}
    </section>
  );
}
