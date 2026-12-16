import Link from 'next/link';
import { UsersRound } from 'lucide-react';
import AgencyTeamSearch from './agency-team-search';
import ProfessionalProfileFocus from './professional-profile-focus';
import { ProfessionalIdentity, ProfileStars } from './professional-identity';
import {
  teamMemberAnchor,
  teamMemberAnchorPrefix,
  teamSource,
  type PublicTeam,
  type PublicTeamMember,
} from '../lib/professional-team';
import s from '../app/professionals/directory.module.css';

const employeeCount = new Intl.PluralRules('ru-RU');
const employeeWords = {
  one: 'сотрудник',
  few: 'сотрудника',
  many: 'сотрудников',
  other: 'сотрудника',
};

export default function AgencyPublicTeam({
  id,
  team,
  query,
  page,
  profileQuery,
}: {
  id: string;
  team: PublicTeam | null;
  query: string;
  page: number;
  profileQuery: URLSearchParams;
}) {
  const href = '/professionals/' + encodeURIComponent(id);
  const search = new URLSearchParams(profileQuery);
  search.delete('teamPage');
  search.delete('teamQ');
  const source = teamSource(id, profileQuery);
  const withPhotos = team?.items.filter((member) => member.imageId) ?? [];
  const withoutPhotos = team?.items.filter((member) => !member.imageId) ?? [];

  function teamHref(next: number) {
    const params = new URLSearchParams(search);
    if (query) params.set('teamQ', query);
    if (next > 1) params.set('teamPage', String(next));
    return href + (params.size ? '?' + params : '') + '#agency-team';
  }

  function members(items: PublicTeamMember[]) {
    return (
      <ul className={s.teamList}>
        {items.map((member) => (
          <li key={member.id}>
            <ProfessionalIdentity
              className={s.teamMember}
              profile={member}
              profileLinkId={teamMemberAnchor(member.id)}
              profileHref={
                '/professionals/' +
                encodeURIComponent(member.id) +
                '?' +
                new URLSearchParams({ teamFrom: source })
              }
            />
            {member.rating != null && (
              <p className={s.teamRating}>
                <span className={s.memberScore}>
                  <ProfileStars
                    score={member.rating}
                    className={s.coverStars}
                  />
                  <strong>
                    {member.rating.toLocaleString('ru-RU', {
                      minimumFractionDigits: 1,
                      maximumFractionDigits: 1,
                    })}{' '}
                    из 5
                  </strong>
                </span>
                {member.writtenReviewCount !== undefined && (
                  <span>
                    Оценки: {member.reviewCount.toLocaleString('ru-RU')} ·
                    Отзывы: {member.writtenReviewCount.toLocaleString('ru-RU')}
                  </span>
                )}
              </p>
            )}
            {member.rating == null && Boolean(member.writtenReviewCount) && (
              <p className={s.teamRating}>
                Отзывы: {member.writtenReviewCount?.toLocaleString('ru-RU')}
              </p>
            )}
          </li>
        ))}
      </ul>
    );
  }

  return (
    <section className={s.team} aria-labelledby="agency-team">
      <header className={s.teamHeader}>
        <h2 id="agency-team" tabIndex={-1}>
          <UsersRound size={20} aria-hidden="true" />
          Команда агентства
        </h2>
        {team && (
          <p>
            {team.total.toLocaleString('ru-RU')}{' '}
            {
              employeeWords[
                employeeCount.select(team.total) as keyof typeof employeeWords
              ]
            }
          </p>
        )}
      </header>
      <ProfessionalProfileFocus
        anchorPrefix={teamMemberAnchorPrefix}
        sectionId="agency-team"
        scope={id + ':' + page + ':' + query}
      />
      {team ? (
        <>
          {(team.total > 1 || query) && (
            <AgencyTeamSearch
              key={id}
              href={href}
              filters={Object.fromEntries(search)}
              query={query}
              page={page}
            />
          )}
          {query && (
            <p aria-live="polite">
              Найдено: {team.matched.toLocaleString('ru-RU')}
            </p>
          )}
          {team.total === 0 ? (
            <p>Публичные профили сотрудников пока не добавлены.</p>
          ) : team.matched === 0 ? (
            <p>Такого сотрудника нет в команде. Попробуйте другую фамилию.</p>
          ) : team.items.length === 0 ? (
            <p>На этой странице нет сотрудников.</p>
          ) : (
            <>
              {withPhotos.length > 0 && members(withPhotos)}
              {withoutPhotos.length > 0 && (
                <div className={s.teamWithoutPhotos}>
                  <h3>Сотрудники без фото</h3>
                  {members(withoutPhotos)}
                </div>
              )}
            </>
          )}
          {(page > 1 || team.hasMore) && (
            <nav className={s.pagination} aria-label="Страницы команды">
              {page > 1 && (
                <Link href={teamHref(team.items.length ? page - 1 : 1)}>
                  {team.items.length ? 'Предыдущая' : 'На первую страницу'}
                </Link>
              )}
              <span>Страница {page}</span>
              {team.hasMore && <Link href={teamHref(page + 1)}>Следующая</Link>}
            </nav>
          )}
        </>
      ) : (
        <p>Список сотрудников временно недоступен.</p>
      )}
    </section>
  );
}
