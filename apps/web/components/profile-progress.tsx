'use client';

import { useEffect, useState } from 'react';
import { api } from '../lib/client';
import Image from 'next/image';
import DeskHelp from './desk-help';
import styles from './agent-desk.module.css';

type Profile = {
  id?: string;
  published?: boolean;
  visible?: boolean;
  name?: string;
  imageId?: string | null;
  about?: string;
  services?: string[];
  specializations?: string[];
  regionCodes?: string[];
  publicInn?: string | null;
  rating?: number | null;
  reviewCount?: number;
  writtenReviewCount?: number;
};
type Contacts = {
  email_verified_at?: string | null;
  phone_verified_at?: string | null;
};
type Company = {
  id: string;
  name: string;
  office_count?: number;
  membership_role: string;
};
type Step = [boolean, string, string];

export default function ProfileProgress({
  contacts,
  company,
  agentName,
  privateSetup = false,
}: {
  contacts: Contacts;
  company?: Company | null;
  agentName?: string;
  privateSetup?: boolean;
}) {
  const agency = company !== undefined;
  const path = company
    ? 'v1/search/professional-profile/agency/' + encodeURIComponent(company.id)
    : agency
      ? ''
      : 'v1/search/professional-profile';
  const [result, setResult] = useState<{
    path: string;
    profile: Profile | null;
  } | null>(null);
  const [failed, setFailed] = useState<{
    path: string;
    revision: number;
  } | null>(null);
  const [revision, refresh] = useState(0);
  useEffect(() => {
    const reload = () => refresh((n) => n + 1);
    window.addEventListener('raui-profile-saved', reload);
    window.addEventListener('focus', reload);
    return () => {
      window.removeEventListener('raui-profile-saved', reload);
      window.removeEventListener('focus', reload);
    };
  }, []);
  useEffect(() => {
    let active = true;
    if (path)
      api<{ profile: Profile | null }>(path)
        .then(({ profile }) => {
          if (active) setResult({ path, profile });
        })
        .catch(() => {
          if (active) setFailed({ path, revision });
        });
    return () => {
      active = false;
    };
  }, [path, revision]);
  if (company && !['owner', 'admin'].includes(company.membership_role))
    return null;
  if (failed?.path === path && failed.revision === revision)
    return (
      <p>
        Не удалось проверить заполнение профиля.{' '}
        <button onClick={() => refresh((n) => n + 1)}>Попробовать снова</button>
      </p>
    );
  if (path && result?.path !== path)
    return <p>Проверяем заполнение профиля…</p>;
  const profile = path ? result?.profile : null;
  const editor = agency
    ? '/account?section=company#agency-profile-editor'
    : '/account?section=card#personal-editor';
  const editorPath = editor.split('#')[0]!;
  const steps: Step[] = [
    [
      Boolean(contacts.email_verified_at),
      'Подтвердить почту',
      '/account?section=contacts',
    ],
    [
      Boolean(contacts.phone_verified_at),
      'Подтвердить телефон',
      '/account?section=contacts#verify-primary-phone',
    ],
  ];
  if (agency)
    steps.push([
      Boolean(company),
      'Создать агентство',
      '/account?section=company#agency-profile-editor',
    ]);
  steps.push(
    [
      Boolean(profile?.name),
      agency ? 'Заполнить карточку компании' : 'Заполнить карточку агента',
      editor,
    ],
    [
      Boolean(profile?.imageId),
      agency ? 'Добавить логотип' : 'Добавить фото',
      agency
        ? '/account?section=company#company-logo'
        : editorPath + '#agent-photo',
    ],
  );
  const field = (id: string) => editorPath + '#profile-' + id;
  steps.push(
    [
      Boolean(profile?.about?.trim()),
      agency ? 'Рассказать об агентстве' : 'Рассказать о себе',
      field('about'),
    ],
    [
      Boolean(profile?.regionCodes?.length),
      'Выбрать регионы работы',
      field('regions'),
    ],
    [Boolean(profile?.services?.length), 'Указать услуги', field('services')],
    [
      Boolean(profile?.specializations?.length),
      'Выбрать специализации',
      field('specializations'),
    ],
  );
  if (agentName !== undefined && !agency) {
    const cardSteps = steps.slice(2);
    const missing = cardSteps.filter(([done]) => !done);
    const next =
      privateSetup && !profile?.name
        ? missing[0]
        : (missing.find(([, , href]) => href.endsWith('#agent-photo')) ??
          missing[0]);
    const displayName = profile?.name || agentName;
    const hints: Record<string, string> = {
      'Добавить фото':
        'Фото необязательно. Можно добавить портрет сейчас или позже, когда будете оформлять карточку.',
      'Заполнить карточку агента':
        'Проверьте имя, которое увидят клиенты, и сохраните карточку.',
      'Рассказать о себе':
        'Расскажите, с какими объектами и сделками вы работаете.',
      'Выбрать регионы работы':
        'Отметьте города и регионы, в которых вы помогаете клиентам.',
      'Указать услуги': 'Выберите, с чем к вам можно обратиться.',
      'Выбрать специализации':
        'Укажите типы недвижимости, на которых вы специализируетесь.',
    };
    const completed = cardSteps.length - missing.length;
    return (
      <section className={styles.card} aria-label="Моя карточка">
        <h2>Моя карточка</h2>
        {privateSetup && profile?.id && (
          <p>
            Ваша карточка сохранена. Вы можете вернуться к ней в любое время.
          </p>
        )}
        <div className={styles.identity}>
          {profile?.imageId ? (
            <Image
              className={styles.avatar}
              unoptimized
              width={68}
              height={68}
              src={
                '/api/v1/search/professional-profile/image/' +
                encodeURIComponent(profile.imageId)
              }
              alt="Фото агента"
            />
          ) : (
            <span className={styles.initials} aria-hidden="true">
              {displayName
                .trim()
                .split(/\s+/)
                .slice(0, 2)
                .map((word) => word[0])
                .join('')
                .toLocaleUpperCase('ru')}
            </span>
          )}
          <div>
            <p className={styles.person}>{displayName}</p>
            <p>Риелтор</p>
            {profile?.rating != null && profile.reviewCount ? (
              <p>
                {profile.rating.toLocaleString('ru-RU')} из 5 ·{' '}
                {profile.writtenReviewCount !== undefined && (
                  <>Оценки: {profile.reviewCount.toLocaleString('ru-RU')} · </>
                )}
                {profile.published &&
                profile.visible !== false &&
                profile.id ? (
                  <a
                    href={
                      '/professionals/' + profile.id + '#professional-reviews'
                    }
                  >
                    Отзывы (
                    {(
                      profile.writtenReviewCount ?? profile.reviewCount
                    ).toLocaleString('ru-RU')}
                    )
                  </a>
                ) : (
                  'Отзывов: ' +
                  (
                    profile.writtenReviewCount ?? profile.reviewCount
                  ).toLocaleString('ru-RU')
                )}
              </p>
            ) : (
              <p>Пока нет оценок</p>
            )}
          </div>
        </div>
        <div className={styles.progressLine}>
          <span>Заполнение карточки</span>
          <strong>
            {completed} из {cardSteps.length}
          </strong>
        </div>
        <progress
          aria-label="Заполнение карточки"
          value={completed}
          max={cardSteps.length}
        />
        <p className={styles.nextHint}>
          {next ? hints[next[1]] : 'Все разделы карточки заполнены.'}
        </p>
        <div className={styles.cardActions}>
          <a className={styles.cta} href={next?.[2] ?? editor}>
            {next?.[1] ?? 'Редактировать карточку'}
          </a>
          <DeskHelp
            label={next?.[1] ?? 'Редактировать карточку'}
            text={
              next
                ? hints[next[1]]!
                : 'Откройте карточку, чтобы изменить фото, услуги или описание.'
            }
          />
        </div>
        {missing.length > 1 && (
          <details className={styles.steps}>
            <summary>Что ещё заполнить</summary>
            <ul>
              {missing
                .filter((step) => step !== next)
                .map(([, label, href]) => (
                  <li key={label}>
                    <a href={href}>{label}</a>
                    <DeskHelp label={label} text={hints[label]!} />
                  </li>
                ))}
            </ul>
          </details>
        )}
      </section>
    );
  }
  const missing = steps.filter(([done]) => !done);
  const percent = Math.round(
    (100 * (steps.length - missing.length)) / steps.length,
  );
  return (
    <section aria-label="Заполнение профиля">
      <h3>
        {percent === 100 ? '★ ' : ''}
        {agency ? 'Профиль компании' : 'Ваш профиль'} заполнен на {percent}%
      </h3>
      <progress aria-label="Заполнение профиля" value={percent} max={100} />
      {missing[0] && (
        <>
          {agency && (
            <p>
              Дополните карточку, чтобы клиенты видели, с кем будут работать.
            </p>
          )}
          <p>Осталось заполнить: {missing.length}</p>
          <ul>
            {missing.map(([, label, href]) => (
              <li key={label}>
                <a href={href}>{label}</a>
              </li>
            ))}
          </ul>
          <a
            className="profile-next-step"
            href={missing[0][2]}
            aria-label={'Дальше: ' + missing[0][1]}
          >
            Дальше
          </a>
        </>
      )}
    </section>
  );
}
