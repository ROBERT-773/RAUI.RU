import { Star } from 'lucide-react';
import Image from 'next/image';
import Link from 'next/link';
import type { ReactNode } from 'react';
import type { ProfessionalSummary, SellerType } from '../lib/server';
import { professionalExperienceLabel } from '../lib/professional-directory';
import { avatarAppearance } from '../lib/avatar';
import styles from './professional-identity.module.css';

const roles: Record<SellerType, string> = {
  owner: 'Собственник',
  agent: 'Агент по недвижимости',
  agency: 'Агентство недвижимости',
  developer: 'Застройщик',
  other: 'Автор объявления',
};

export function ProfileStars({
  score,
  className,
}: {
  score: number;
  className: string | undefined;
}) {
  return (
    <span className={className} aria-hidden="true">
      {[0, 1, 2, 3, 4].map((position) => {
        const percent = Math.max(
          0,
          Math.min(100, Math.round((score - position) * 100)),
        );
        return (
          <span key={position}>
            <Star size={19} fill="currentColor" />
            <Star
              size={19}
              fill="currentColor"
              style={{ clipPath: 'inset(0 ' + (100 - percent) + '% 0 0)' }}
            />
          </span>
        );
      })}
    </span>
  );
}

export function InitialAvatar({ name }: { name: string }) {
  const { initials, background, color } = avatarAppearance(name);
  return (
    <span
      aria-hidden="true"
      className={styles.initialAvatar}
      style={{ backgroundColor: background, color }}
    >
      {initials}
    </span>
  );
}

export function ProfessionalIdentity({
  profile,
  heading = false,
  profileHref,
  profileLinkId,
  className,
  children,
  showRole = true,
}: {
  profile: ProfessionalSummary;
  heading?: boolean;
  profileHref?: string;
  profileLinkId?: string;
  className?: string | undefined;
  children?: ReactNode;
  showRole?: boolean;
}) {
  const href = '/professionals/' + encodeURIComponent(profile.id);
  const experience =
    profile.kind === 'agent'
      ? professionalExperienceLabel(profile.experienceYears)
      : null;
  const month = profile.registeredMonth;
  const registration =
    month && /^[1-9]\d{3}-(0[1-9]|1[0-2])$/.test(month)
      ? new Date(month + '-01T12:00:00Z')
      : null;
  return (
    <div
      className={
        className ? styles.identity + ' ' + className : styles.identity
      }
    >
      {profile.imageId ? (
        <Image
          className={profile.kind === 'agency' ? styles.logo : styles.portrait}
          src={
            '/api/v1/search' +
            href +
            '/image/' +
            encodeURIComponent(profile.imageId)
          }
          data-agency={heading && profile.kind === 'agency' ? '' : undefined}
          width={heading ? 152 : 80}
          height={heading ? 152 : 80}
          alt={profile.kind === 'agency' ? 'Логотип агентства' : 'Фото агента'}
          unoptimized
        />
      ) : profile.kind === 'agent' || (heading && profile.kind === 'agency') ? (
        <InitialAvatar name={profile.name} />
      ) : null}
      <div className={styles.caption}>
        {heading && showRole && <p>{roles[profile.kind]}</p>}
        {heading ? (
          <h1>{profile.name}</h1>
        ) : (
          <Link href={profileHref ?? href} id={profileLinkId}>
            {profile.name}
          </Link>
        )}
        {!heading && showRole && <p>{roles[profile.kind]}</p>}
        {experience && <p>{experience}</p>}
        {registration && (
          <p>
            На РАУИ с{' '}
            <time dateTime={month!}>
              {registration
                .toLocaleDateString('ru-RU', {
                  day: 'numeric',
                  month: 'long',
                  year: 'numeric',
                  timeZone: 'UTC',
                })
                .replace(/^1 /, '')}
            </time>
          </p>
        )}
        {children}
      </div>
    </div>
  );
}
export function ListingAuthors({
  profiles = [],
  sellerType = 'other',
}: {
  profiles?: ProfessionalSummary[] | undefined;
  sellerType?: SellerType | undefined;
}) {
  return (
    <section className="panel" aria-labelledby="listing-professionals">
      <h2 id="listing-professionals">Кто разместил объявление</h2>
      {profiles.length > 0 ? (
        <ul className={styles.authors}>
          {profiles.map((profile) => (
            <li key={profile.id}>
              <ProfessionalIdentity profile={profile} />
            </li>
          ))}
        </ul>
      ) : (
        <p>{roles[sellerType]}</p>
      )}
    </section>
  );
}
