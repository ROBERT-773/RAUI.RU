'use client';

import {
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from 'react';
import { Building2 } from 'lucide-react';
import Link from 'next/link';
import { api } from '../lib/client';
import AgentPublicProfile from './agent-public-profile';
import OwnerAgentLink from './owner-agent-link';
import { useDeskOrganizations } from './personal-portrait';
import AgencyMembers from './agency-members';
import OrganizationWorkspace from './organization-workspace';
import ProfileProgress from './profile-progress';
import s from './partner-desk.module.css';
import DeveloperProjects from './developer-projects';
import OrganizationInvitations, {
  InvitationCode,
} from './organization-invitations';
import ProfessionalFeedLinks from './professional-feed-links';
import type { DashboardResource } from './use-cabinet-dashboard';

export type Organization = {
  id: string;
  name: string;
  kind: string;
  active: boolean;
  membership_role: string;
  membership_active: boolean;
  office_count?: number;
  employee_count?: number;
  public_inn?: string | null;
};

function subscribeToHash(callback: () => void) {
  window.addEventListener('hashchange', callback);
  return () => window.removeEventListener('hashchange', callback);
}

function isProfileEditorLink() {
  return window.location.hash === '#agency-profile-editor';
}

const noProfileEditorLink = () => false;

export default function AgencyPublicProfiles({
  userId,
  canCreate,
  progressContacts,
  kind = 'agency',
  view = 'all',
  onVerifyContacts,
  canList = true,
  canCreateDeveloperProject = false,
  showCompanyProfile = true,
  renderOverview,
}: {
  userId: string;
  canCreate: boolean;
  progressContacts?: {
    email_verified_at?: string | null;
    phone_verified_at?: string | null;
  };
  kind?: 'developer' | 'agency';
  view?:
    'all' | 'home' | 'company' | 'team' | 'analytics' | 'projects' | 'card';
  canList?: boolean;
  canCreateDeveloperProject?: boolean;
  showCompanyProfile?: boolean;
  renderOverview?: (
    organization: DashboardResource<{ id: string; name: string }>,
  ) => ReactNode;
  onVerifyContacts?: (() => void) | undefined;
}) {
  const [agencies, setAgencies] = useState<Organization[]>([]);
  const [accepted, setAccepted] = useState('');
  const [selectedId, setSelectedId] = useState('');
  const [renaming, setRenaming] = useState(false);
  const [createOverride, setShowCreate] = useState<boolean | null>(null);
  const [name, setName] = useState('');
  const [creating, setCreating] = useState(false);
  const [loading, setLoading] = useState(true);
  const [attempt, setAttempt] = useState(0);
  const [error, setError] = useState('');
  const creation = useRef<{ name: string; key: string } | null>(null);
  const developer = kind === 'developer';
  const developerWorkspace = developer && view !== 'all';
  const selectionKey = `raui-org-${userId}${developerWorkspace ? '-developer' : ''}`;
  const sectionName = agencies.some((item) => item.kind !== kind)
    ? 'Мои организации'
    : developer
      ? 'Организации застройщика'
      : 'Агентства';
  const sectionHeading =
    developer && sectionName === 'Мои организации'
      ? 'Членство в организациях'
      : sectionName;
  const loadOrganizations = useDeskOrganizations(userId);
  useEffect(() => {
    let active = true;
    // A GET started before accepting an invitation cannot include that change.
    loadOrganizations(Boolean(accepted) || attempt > 0)
      .then((organizations) => {
        if (!active) return;
        const manageable = organizations.filter(
          (item) =>
            item.active &&
            item.membership_active &&
            (!(developerWorkspace || view === 'projects') ||
              item.kind === 'developer'),
        );
        setAgencies(manageable);
        let remembered = '';
        try {
          if (view !== 'all') {
            remembered = sessionStorage.getItem(selectionKey) ?? '';
            if (!remembered && developerWorkspace)
              remembered = sessionStorage.getItem('raui-org-' + userId) ?? '';
          }
        } catch {
          /* The first current membership remains available. */
        }
        setSelectedId(
          (previous) =>
            manageable.find((item) => item.id === accepted)?.id ??
            manageable.find((item) => item.id === previous)?.id ??
            manageable.find((item) => item.id === remembered)?.id ??
            manageable[0]?.id ??
            '',
        );
      })
      .catch(() => {
        if (active) setError('Не удалось загрузить организации.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [
    accepted,
    attempt,
    developerWorkspace,
    selectionKey,
    userId,
    view,
    loadOrganizations,
  ]);
  useEffect(() => {
    if (selectedId && !loading && !error && view !== 'all' && view !== 'card') {
      try {
        sessionStorage.setItem(selectionKey, selectedId);
      } catch {
        /* Selection still works within this section. */
      }
    }
  }, [error, loading, selectedId, selectionKey, view]);
  const selected = loading
    ? undefined
    : agencies.find(({ id }) => id === selectedId);
  const overviewOrganization: DashboardResource<{ id: string; name: string }> =
    loading
      ? { state: 'loading' }
      : error
        ? {
            state: 'error',
            retry: () => {
              setError('');
              setLoading(true);
              setAttempt((current) => current + 1);
            },
          }
        : selected
          ? { state: 'ready', data: { id: selected.id, name: selected.name } }
          : {
              state: 'unavailable',
              message: 'Выберите компанию, чтобы открыть её аналитику.',
            };
  const editorRequested = useSyncExternalStore(
    subscribeToHash,
    isProfileEditorLink,
    noProfileEditorLink,
  );
  const editorReady =
    editorRequested && !loading && !error && view === 'company';
  const showCreate =
    createOverride ??
    (editorReady && !selected && canCreate && !onVerifyContacts);
  const [createdAgencyId, setCreatedAgencyId] = useState('');
  async function createAgency() {
    if (creating || loading || (view !== 'all' && onVerifyContacts)) return;
    const trimmed = name.trim();
    if (trimmed.length < 2) {
      setError('Введите название организации от двух символов.');
      return;
    }
    setCreating(true);
    setError('');
    if (creation.current?.name !== trimmed)
      creation.current = { name: trimmed, key: crypto.randomUUID() };
    try {
      const organization = await api<Organization>(
        'v1/organizations',
        'POST',
        { name: trimmed, kind },
        { idempotencyKey: creation.current.key },
      );
      setAgencies((previous) => [
        { ...organization, membership_role: 'owner', membership_active: true },
        ...previous.filter(({ id }) => id !== organization.id),
      ]);
      setSelectedId(organization.id);
      setCreatedAgencyId(organization.id);
      setName('');
      setShowCreate(false);
      creation.current = null;
    } catch (failure) {
      setError(
        failure instanceof Error
          ? failure.message
          : 'Не удалось создать организацию.',
      );
    } finally {
      setCreating(false);
    }
  }
  useEffect(() => {
    if (editorReady && selected)
      document.getElementById('agency-profile-editor')?.focus();
  }, [editorReady, selected]);
  const ownerWorkspace = kind === 'agency' && canCreate;
  if (view === 'card') {
    if (loading) return <p role="status">Загружаем карточку…</p>;
    if (error)
      return (
        <section>
          <p role="alert">{error}</p>
          <button
            type="button"
            onClick={() => {
              setLoading(true);
              setError('');
              setAttempt((current) => current + 1);
            }}
          >
            Попробовать снова
          </button>
        </section>
      );
    if (
      !ownerWorkspace ||
      !agencies.some(
        (item) => item.kind === 'agency' && item.membership_role === 'owner',
      )
    )
      return (
        <section>
          <p>
            Личная карточка агента доступна владельцу действующего агентства.
          </p>
          <Link href="/account?section=company">Моя компания</Link>
        </section>
      );
    return (
      <section aria-label="Личная карточка агента">
        <Link href="/account?section=company">← Моя компания</Link>
        <AgentPublicProfile expanded initialName="" />
      </section>
    );
  }
  const profile = (
    <section
      id="agencies"
      aria-label={view === 'projects' ? 'Проекты застройщика' : sectionName}
    >
      <div className={s.sectionHead}>
        <h2>
          {view === 'projects'
            ? 'Жилые комплексы и помещения'
            : view === 'all'
              ? sectionHeading
              : view === 'home'
                ? 'Моя компания'
                : view === 'team'
                  ? developer
                    ? 'Команда компании'
                    : 'Команда'
                  : view === 'analytics'
                    ? developer
                      ? 'Отчёт по компании'
                      : 'Аналитика компании'
                    : developer
                      ? 'Организации застройщика'
                      : 'Компании'}
        </h2>
        {canCreate && (view === 'home' || view === 'company') && (
          <button
            id="company-create"
            type="button"
            onClick={() => setShowCreate(!showCreate)}
            aria-expanded={showCreate}
          >
            {showCreate
              ? 'Отмена'
              : view === 'company'
                ? 'Добавить компанию'
                : 'Создать агентство'}
          </button>
        )}
      </div>
      {(view === 'all' || (view === 'team' && !developerWorkspace)) && (
        <>
          {userId && <InvitationCode userId={userId} />}
          <OrganizationInvitations
            onAccepted={(id) => {
              setLoading(true);
              setError('');
              setAccepted(id);
            }}
          />
        </>
      )}
      {selected &&
        selected.id === createdAgencyId &&
        selected.kind === 'agency' &&
        (view === 'company' || view === 'all') && (
          <p role="status">
            Агентство «{selected.name}» создано.{' '}
            <a href="#agency-profile-editor">
              Перейти к заполнению карточки агентства
            </a>
          </p>
        )}
      {!loading &&
        !error &&
        !developer &&
        progressContacts &&
        (view === 'home' || view === 'company') && (
          <ProfileProgress
            contacts={progressContacts}
            company={selected ?? null}
          />
        )}
      {loading && <p role="status">Загружаем организации…</p>}
      {error && <p role="alert">{error}</p>}
      {!loading && !error && !selected && view !== 'all' && (
        <p>
          {view === 'projects'
            ? 'Для проектов нужна организация застройщика.'
            : view === 'team'
              ? 'Сотрудники появятся здесь, когда к компании присоединится команда.'
              : view === 'analytics'
                ? 'Показатели появятся после добавления компании.'
                : 'У вас пока нет компании.'}{' '}
          {view === 'projects' ? (
            <Link
              href={
                developerWorkspace
                  ? '/account?section=company'
                  : '/account?section=organizations'
              }
            >
              {developerWorkspace ? 'Компания' : 'Мои организации'}
            </Link>
          ) : view === 'team' || view === 'analytics' ? (
            <Link href="/account?section=company">
              {developerWorkspace ? 'Компания' : 'Моя компания'}
            </Link>
          ) : null}
        </p>
      )}
      {showCreate && onVerifyContacts && (
        <p>
          Для создания компании подтвердите рабочие контакты.{' '}
          <Link href="/account?section=contacts">Открыть профиль</Link>
        </p>
      )}
      {canCreate && (view === 'all' || (showCreate && !onVerifyContacts)) && (
        <form
          className={s.companyCreateForm}
          onSubmit={(event) => {
            event.preventDefault();
            void createAgency();
          }}
        >
          {!developer && (
            <p>
              Введите название и нажмите «Создать агентство». Затем вы сможете
              заполнить карточку и добавить логотип.
            </p>
          )}
          <label className={s.nameLabel}>
            {developer ? 'Название застройщика' : 'Название агентства'}
            <input
              className={s.companyNameField}
              value={name}
              onChange={(event) => setName(event.target.value)}
              required
              maxLength={200}
              disabled={creating}
            />
          </label>
          <button disabled={creating || loading}>
            {creating
              ? 'Создаём…'
              : developer
                ? 'Создать организацию'
                : 'Создать агентство'}
          </button>
        </form>
      )}
      {view === 'company' && !developerWorkspace && agencies.length > 0 && (
        <ul className={s.companyCards} aria-label="Компании" role="list">
          {agencies.map((a) => (
            <li key={a.id}>
              <button
                type="button"
                aria-label={a.name}
                aria-pressed={selectedId === a.id}
                onClick={() => {
                  setSelectedId(a.id);
                  setRenaming(false);
                }}
              >
                <Building2 size={20} aria-hidden="true" />
                <span>
                  <strong>{a.name}</strong>
                  {a.public_inn && <small>ИНН {a.public_inn}</small>}
                  <small>
                    Офисы {a.office_count ?? '—'} · Сотрудники{' '}
                    {a.employee_count ?? '—'}
                  </small>
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {selected && (
        <>
          {view === 'company' &&
            ownerWorkspace &&
            selected.kind === 'agency' &&
            selected.membership_role === 'owner' && <OwnerAgentLink />}
          {(view !== 'company' || developerWorkspace) && (
            <label
              className={developerWorkspace ? s.companySelection : undefined}
            >
              {developerWorkspace
                ? 'Организация застройщика'
                : selected.kind === 'developer' ||
                    sectionName === 'Мои организации'
                  ? 'Организация'
                  : 'Агентство'}
              <select
                value={selectedId}
                disabled={developerWorkspace && creating}
                onChange={(event) => {
                  setSelectedId(event.target.value);
                  setRenaming(false);
                }}
              >
                {agencies.map(({ id, name }) => (
                  <option key={id} value={id}>
                    {name}
                  </option>
                ))}
              </select>
            </label>
          )}
          {(view === 'all' || view === 'home') &&
            selected.kind === 'agency' &&
            canList && (
              <Link
                href={`/account/listings/new?agency=${encodeURIComponent(selected.id)}`}
              >
                Перейти к подаче объявления
              </Link>
            )}
          {selected.kind === 'developer' &&
            (!developerWorkspace || view === 'projects') && (
              <DeveloperProjects
                key={developerWorkspace ? 'projects-' + selected.id : undefined}
                organizationId={selected.id}
                canCreate={canCreateDeveloperProject}
                expanded={view === 'projects'}
              />
            )}
          {view === 'company' &&
            ['owner', 'admin'].includes(selected.membership_role) && (
              <div>
                <h3>Настройки компании</h3>
                {selected.kind === 'agency' && (
                  <p>
                    <a href="#agency-profile-editor">
                      Заполнить карточку и добавить логотип
                    </a>
                  </p>
                )}
                <p>
                  <a href="#company-offices">Настроить офисы</a>
                </p>
                <button
                  type="button"
                  aria-expanded={renaming}
                  onClick={() => setRenaming((v) => !v)}
                >
                  Изменить название
                </button>
                {renaming && (
                  <form
                    key={selectedId}
                    className={s.inlineForm}
                    onSubmit={async (e) => {
                      e.preventDefault();
                      if (creating) return;
                      const next = String(
                        new FormData(e.currentTarget).get('name'),
                      ).trim();
                      setCreating(true);
                      setError('');
                      try {
                        const updated = await api<{
                          id: string;
                          name: string;
                        }>(
                          'v1/organizations/' + selected.id + '/name',
                          'PATCH',
                          { name: next },
                        );
                        setAgencies((old) =>
                          old.map((a) =>
                            a.id === updated.id
                              ? { ...a, name: updated.name }
                              : a,
                          ),
                        );
                        setRenaming(false);
                      } catch {
                        setError('Не удалось сохранить название компании.');
                      } finally {
                        setCreating(false);
                      }
                    }}
                  >
                    <label className={s.nameLabel}>
                      Название компании
                      <input
                        className={s.companyNameField}
                        required
                        name="name"
                        minLength={2}
                        maxLength={200}
                        defaultValue={selected.name}
                      />
                    </label>
                    <button disabled={creating}>Сохранить название</button>
                  </form>
                )}
              </div>
            )}
          {view !== 'all' &&
            view !== 'projects' &&
            !(view === 'home' && renderOverview) && (
              <OrganizationWorkspace
                key={selectedId}
                ownerWorkspace={ownerWorkspace}
                id={selectedId}
                role={selected.membership_role}
                kind={selected.kind === 'developer' ? 'developer' : 'agency'}
                userId={userId}
                view={view}
                onOfficeCount={(count) =>
                  setAgencies((old) =>
                    old.map((a) =>
                      a.id === selectedId ? { ...a, office_count: count } : a,
                    ),
                  )
                }
              />
            )}
          {view === 'all' && (
            <AgencyMembers
              key={selectedId}
              agencyId={selectedId}
              userId={userId}
              role={selected.membership_role}
              kind={selected.kind === 'developer' ? 'developer' : 'agency'}
            />
          )}
          {(view === 'all' || view === 'company') &&
            ['owner', 'admin'].includes(selected.membership_role) && (
              <>
                {!developerWorkspace && (
                  <ProfessionalFeedLinks
                    key={'feeds-' + selected.id}
                    organizationId={selected.id}
                    onVerifyContacts={onVerifyContacts}
                  />
                )}
                {selected.kind === 'agency' && showCompanyProfile && (
                  <div id="agency-profile-editor" tabIndex={-1}>
                    <AgentPublicProfile
                      key={`profile-${selectedId}`}
                      expanded={view === 'company'}
                      agencyId={selectedId}
                    />
                  </div>
                )}
              </>
            )}
        </>
      )}
    </section>
  );
  return view === 'home' && renderOverview ? (
    <>
      {renderOverview(overviewOrganization)}
      {profile}
    </>
  ) : (
    profile
  );
}
