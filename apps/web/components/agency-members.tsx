'use client';

import {
  Fragment,
  useContext,
  useEffect,
  useId,
  useRef,
  useState,
  type FormEvent,
} from 'react';
import { api } from '../lib/client';
import OrganizationInvitations, {
  type InvitationTarget,
} from './organization-invitations';
import OrganizationEmailOutbox from './organization-email-outbox';
import { ChevronUp, Mail, Phone, UserPlus } from 'lucide-react';
import { Button } from './ui/button';
import styles from './agency-members.module.css';
import OwnerAgentLink from './owner-agent-link';
import { PersonalAvatar, PersonalPortraitContext } from './personal-portrait';

type Role = 'admin' | 'member';
type Member = {
  user_id: string;
  display_name: string;
  role: Role | 'owner';
  active: boolean;
  first_name?: string | null;
  last_name?: string | null;
  work_phone?: string | null;
  work_email?: string | null;
  office_id?: string | null;
};
type Office = { id: string; name: string; address: string };
type Props = {
  ownerWorkspace?: boolean;
  agencyId: string;
  userId: string;
  role: string;
  offices?: Office[];
  kind?: 'agency' | 'developer';
};
type CorporateProfile = {
  firstName: string;
  lastName: string;
  phone: string;
  email: string;
  officeId: string | null;
};

const labels = {
  owner: 'Владелец',
  admin: 'Администратор',
  member: 'Сотрудник',
};
const statusTerms = new Map([
  ['активен', true],
  ['действующие', true],
  ['неактивен', false],
  ['бывший', false],
  ['бывшие', false],
]);
const employeesPerPage = 10;

function memberName(member: Member) {
  return (
    [member.first_name, member.last_name].filter(Boolean).join(' ') ||
    member.display_name
  );
}

function normalizeName(name: string) {
  return name.toLocaleLowerCase('ru').replaceAll('ё', 'е');
}

function memberInitials(name: string) {
  return name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((word) => Array.from(word)[0] ?? '')
    .join('')
    .toLocaleUpperCase('ru');
}

function ProfileForm({
  member,
  offices,
  busy,
  onSave,
  onCancel,
}: {
  member: Member;
  offices: Office[] | undefined;
  busy: boolean;
  onSave: (profile: CorporateProfile) => void;
  onCancel: () => void;
}) {
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const fields = new FormData(form);
    const field = (name: string) => String(fields.get(name) ?? '').trim();
    const phone = field('phone');
    const digits = phone.replace(/\D/g, '');
    if (
      !/^\+?[\d ()-]+$/.test(phone) ||
      digits.length < 7 ||
      digits.length > 15
    ) {
      const input = form.elements.namedItem('phone') as HTMLInputElement;
      input.setCustomValidity('Введите рабочий телефон из 7–15 цифр.');
      input.reportValidity();
      return;
    }
    onSave({
      firstName: field('firstName'),
      lastName: field('lastName'),
      phone,
      email: field('email'),
      officeId: offices
        ? field('officeId') || null
        : (member.office_id ?? null),
    });
  }
  return (
    <form
      aria-label="Карточка сотрудника"
      aria-busy={busy || undefined}
      className={styles.profile}
      onSubmit={submit}
      autoComplete="off"
    >
      <h4>Карточка сотрудника</h4>
      <label>
        Имя
        <input
          name="firstName"
          defaultValue={member.first_name ?? ''}
          required
          pattern={'.*\\S.*'}
          maxLength={100}
        />
      </label>
      <label>
        Фамилия
        <input
          name="lastName"
          defaultValue={member.last_name ?? ''}
          required
          pattern={'.*\\S.*'}
          maxLength={100}
        />
      </label>
      <label>
        Рабочий телефон
        <input
          name="phone"
          type="tel"
          defaultValue={member.work_phone ?? ''}
          required
          maxLength={25}
          onInput={(event) => event.currentTarget.setCustomValidity('')}
        />
      </label>
      <label>
        Рабочая почта
        <input
          name="email"
          type="email"
          defaultValue={member.work_email ?? ''}
          required
          maxLength={254}
        />
      </label>
      {offices && (
        <label>
          Офис
          <select name="officeId" defaultValue={member.office_id ?? ''}>
            <option value="">Без офиса</option>
            {member.office_id &&
              !offices.some((office) => office.id === member.office_id) && (
                <option value={member.office_id}>Назначенный офис</option>
              )}
            {offices.map((office) => (
              <option key={office.id} value={office.id}>
                {office.name} · {office.address}
              </option>
            ))}
          </select>
        </label>
      )}
      <div className={styles.formActions}>
        <Button type="submit" className={styles.primaryAction} disabled={busy}>
          Сохранить карточку
        </Button>
        <Button variant="outline" disabled={busy} onClick={onCancel}>
          Отмена
        </Button>
      </div>
    </form>
  );
}

export default function AgencyMembers(props: Props) {
  return <Directory key={props.userId + ':' + props.agencyId} {...props} />;
}

function Directory({
  agencyId,
  userId,
  role,
  offices,
  kind = 'agency',
  ownerWorkspace = false,
}: Props) {
  const path = 'v1/organizations/' + agencyId + '/members';
  const id = useId();
  const [members, setMembers] = useState<Member[]>();
  const [revision, setRevision] = useState(0);
  const [busy, setBusy] = useState(false);
  const writing = useRef(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(true);
  const [roleFilter, setRoleFilter] = useState('');
  const [page, setPage] = useState(1);
  const [editing, setEditing] = useState('');
  const [target, setTarget] = useState<
    (InvitationTarget & { email: string; revision: number }) | null
  >(null);
  const canManage = role === 'owner' || role === 'admin';
  const portrait = useContext(PersonalPortraitContext);
  const invitationInput = id + '-invitation';
  const inviteTrigger = useRef<HTMLButtonElement>(null);
  const [invitationOpen, setInvitationOpen] = useState<boolean>();
  const expanded = invitationOpen ?? (members?.length ?? 0) <= employeesPerPage;

  function showInvitations(open: boolean) {
    setInvitationOpen(open);
    if (!open) {
      inviteTrigger.current?.focus();
      return;
    }
    requestAnimationFrame(() => {
      const field = document.getElementById(invitationInput);
      field?.focus({ preventScroll: true });
      field?.scrollIntoView?.({ block: 'center' });
    });
  }

  useEffect(() => {
    let current = true;
    api<Member[]>(path)
      .then((items) => {
        if (current) setMembers(items);
      })
      .catch(() => {
        if (current) setError('Не удалось загрузить сотрудников.');
      });
    return () => {
      current = false;
    };
  }, [path, revision]);

  async function save(
    url: string,
    changes: CorporateProfile | { userId: string; role: Role; active: boolean },
  ) {
    if (writing.current) return;
    writing.current = true;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await api(url, 'PATCH', changes);
      setEditing('');
      try {
        setMembers(await api<Member[]>(path));
        setNotice('Изменения сохранены.');
      } catch {
        setMembers(undefined);
        setError('Изменения сохранены. Загрузите список сотрудников ещё раз.');
      }
    } catch (failure) {
      setError(
        failure instanceof Error
          ? failure.message
          : 'Не удалось сохранить изменения.',
      );
    } finally {
      writing.current = false;
      setBusy(false);
    }
  }

  const terms = normalizeName(query.trim()).split(/\s+/).filter(Boolean);
  const filtered = (members ?? []).filter((member) => {
    if (member.active !== active || (roleFilter && member.role !== roleFilter))
      return false;
    const searchText = normalizeName(
      [
        memberName(member),
        member.display_name,
        labels[member.role],
        member.active ? 'Активен действующий' : 'Неактивен бывший',
      ].join(' '),
    );
    return terms.every((term) => {
      const status = statusTerms.get(term);
      return status === undefined
        ? searchText.includes(term)
        : status === member.active;
    });
  });
  const pages = Math.max(1, Math.ceil(filtered.length / employeesPerPage));
  const currentPage = Math.min(page, pages);
  const firstIndex = (currentPage - 1) * employeesPerPage;
  const visible = filtered.slice(firstIndex, firstIndex + employeesPerPage);
  const activeCount = members?.filter((member) => member.active).length ?? 0;
  const hasFilters = terms.length > 0 || Boolean(roleFilter);

  function chooseStatus(status: boolean) {
    setActive(status);
    setPage(1);
    setEditing('');
  }

  function changePage(next: number) {
    setPage(next);
    setEditing('');
    requestAnimationFrame(() => {
      const panel = document.getElementById(id + '-panel');
      panel?.focus({ preventScroll: true });
      panel?.scrollIntoView?.({ block: 'start' });
    });
  }

  return (
    <section
      aria-label={
        kind === 'developer' ? 'Сотрудники застройщика' : 'Сотрудники агентства'
      }
      className={styles.directory}
    >
      <div className={styles.heading}>
        <h3>{kind === 'developer' ? 'Список сотрудников' : 'Сотрудники'}</h3>
        {canManage && members && (
          <button
            ref={inviteTrigger}
            className={styles.invite}
            type="button"
            aria-expanded={expanded}
            aria-controls={id + '-outbox'}
            onClick={() => showInvitations(!expanded)}
          >
            {expanded ? (
              <ChevronUp size={18} aria-hidden="true" />
            ) : (
              <UserPlus size={18} aria-hidden="true" />
            )}
            {expanded ? 'Свернуть приглашения' : 'Пригласить сотрудника'}
          </button>
        )}
      </div>
      {error && (
        <p className={styles.error} role="alert">
          {error}
        </p>
      )}
      {!members && error && (
        <Button
          variant="outline"
          onClick={() => {
            setError('');
            setRevision((n) => n + 1);
          }}
        >
          Обновить список
        </Button>
      )}
      {notice && (
        <p className={styles.notice} role="status">
          {notice}
        </p>
      )}
      {!members && !error && (
        <div className={styles.loading} role="status">
          <span>Загружаем сотрудников…</span>
          <span aria-hidden="true" />
          <span aria-hidden="true" />
        </div>
      )}
      {members && (
        <>
          {canManage && (
            <div
              id={id + '-outbox'}
              hidden={!expanded}
              className={styles.outbox}
              onKeyDown={(event) => {
                if (event.key === 'Escape' && !event.defaultPrevented) {
                  event.preventDefault();
                  showInvitations(false);
                }
              }}
            >
              {kind === 'agency' ? (
                <OrganizationEmailOutbox
                  key={target?.revision ?? 0}
                  organizationId={agencyId}
                  owner={role === 'owner'}
                  target={target}
                  inputId={invitationInput}
                />
              ) : (
                <OrganizationInvitations
                  key={target?.revision ?? 0}
                  organizationId={agencyId}
                  owner={role === 'owner'}
                  activeIds={members
                    .filter((member) => member.active)
                    .map((member) => member.user_id)}
                  target={target}
                  inputId={invitationInput}
                />
              )}
            </div>
          )}
          <div className={styles.controls}>
            <div
              role="tablist"
              aria-label="Статус сотрудников"
              className={styles.tabs}
              onKeyDown={(event) => {
                if (
                  !['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(
                    event.key,
                  )
                )
                  return;
                event.preventDefault();
                const next =
                  event.key === 'Home' || (event.key !== 'End' && !active);
                const tabs = event.currentTarget.querySelectorAll('button');
                tabs[next ? 0 : 1]?.focus();
                chooseStatus(next);
              }}
            >
              {[true, false].map((status) => (
                <Button
                  variant="ghost"
                  role="tab"
                  key={String(status)}
                  id={id + '-tab-' + status}
                  aria-selected={active === status}
                  aria-controls={id + '-panel'}
                  tabIndex={active === status ? 0 : -1}
                  onClick={() => chooseStatus(status)}
                >
                  {status ? 'Действующие' : 'Бывшие'}{' '}
                  <span>
                    {status ? activeCount : members.length - activeCount}
                  </span>
                </Button>
              ))}
            </div>
            <div className={styles.filters}>
              <div className={styles.search}>
                <svg
                  width="18"
                  height="18"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.6"
                  strokeLinecap="round"
                  aria-hidden="true"
                >
                  <circle cx="10.5" cy="10.5" r="5.5" />
                  <path d="m15 15 4 4" />
                </svg>
                <input
                  type="search"
                  aria-label="Поиск по имени, роли или статусу"
                  placeholder="Имя, роль или статус"
                  value={query}
                  onChange={(event) => {
                    setQuery(event.target.value);
                    setPage(1);
                    setEditing('');
                  }}
                />
              </div>
              <select
                aria-label="Роль сотрудника"
                value={roleFilter}
                onChange={(event) => {
                  setRoleFilter(event.target.value);
                  setPage(1);
                  setEditing('');
                }}
              >
                <option value="">Все роли</option>
                {Object.entries(labels).map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <div
            role="tabpanel"
            tabIndex={-1}
            id={id + '-panel'}
            aria-labelledby={id + '-tab-' + active}
            className={styles.scroll}
          >
            <table
              className={styles.table}
              role="table"
              aria-label="Список сотрудников"
            >
              <thead role="rowgroup">
                <tr role="row">
                  {['Сотрудник', 'Контакты', 'Офис', 'Действия'].map(
                    (heading) => (
                      <th key={heading} role="columnheader" scope="col">
                        {heading}
                      </th>
                    ),
                  )}
                </tr>
              </thead>
              <tbody role="rowgroup">
                {visible.map((member) => {
                  const name = memberName(member);
                  const own = member.user_id === userId;
                  const ownAgent =
                    ownerWorkspace &&
                    own &&
                    member.active &&
                    member.role === 'owner' &&
                    role === 'owner' &&
                    kind === 'agency';
                  const canManageMember =
                    canManage &&
                    !own &&
                    (member.role === 'member' ||
                      (role === 'owner' && member.role === 'admin'));
                  const office = offices?.find(
                    (item) => item.id === member.office_id,
                  );
                  return (
                    <Fragment key={member.user_id}>
                      <tr className={styles.memberRow} role="row">
                        <th role="rowheader" scope="row">
                          <div className={styles.memberIdentity}>
                            <span className={styles.avatar} aria-hidden="true">
                              {ownAgent &&
                              portrait &&
                              portrait.userId === userId ? (
                                <PersonalAvatar
                                  imageId={portrait.imageId}
                                  initials={memberInitials(name)}
                                />
                              ) : (
                                memberInitials(name)
                              )}
                            </span>
                            <div className={styles.memberDetails}>
                              <strong>{name}</strong>
                              <small>{labels[member.role]}</small>
                              <span
                                className={styles.badge}
                                data-active={member.active || undefined}
                              >
                                {member.active ? 'Активен' : 'Бывший'}
                              </span>
                            </div>
                          </div>
                        </th>
                        <td role="cell" data-label="Контакты">
                          {member.work_phone && (
                            <a
                              href={
                                'tel:' +
                                member.work_phone.replace(/[^\d+]/g, '')
                              }
                            >
                              <Phone size={15} aria-hidden="true" />
                              {member.work_phone}
                            </a>
                          )}
                          {member.work_email && (
                            <a href={'mailto:' + member.work_email}>
                              <Mail size={15} aria-hidden="true" />
                              {member.work_email}
                            </a>
                          )}
                          {!member.work_phone &&
                            !member.work_email &&
                            'Контакты не указаны'}
                        </td>
                        <td role="cell" data-label="Офис">
                          {office ? (
                            <>
                              <span>{office.name}</span>
                              <small>{office.address}</small>
                            </>
                          ) : member.office_id ? (
                            'Офис назначен'
                          ) : (
                            'Не назначен'
                          )}
                        </td>
                        <td role="cell" data-label="Действия">
                          <div className={styles.actions}>
                            {member.active && (own || canManageMember) && (
                              <Button
                                variant="outline"
                                size="sm"
                                className={styles.rowAction}
                                disabled={busy}
                                aria-expanded={editing === member.user_id}
                                onClick={() =>
                                  setEditing(
                                    editing === member.user_id
                                      ? ''
                                      : member.user_id,
                                  )
                                }
                              >
                                Редактировать карточку
                              </Button>
                            )}
                            {canManageMember && member.role !== 'owner' && (
                              <>
                                {role === 'owner' && member.active && (
                                  <Button
                                    variant="ghost"
                                    size="sm"
                                    className={styles.rowAction}
                                    disabled={busy}
                                    onClick={() =>
                                      void save(path, {
                                        userId: member.user_id,
                                        role:
                                          member.role === 'admin'
                                            ? 'member'
                                            : 'admin',
                                        active: true,
                                      })
                                    }
                                  >
                                    {member.role === 'admin'
                                      ? 'Назначить сотрудником'
                                      : 'Назначить администратором'}
                                  </Button>
                                )}
                                {member.active ? (
                                  <Button
                                    variant="ghost"
                                    size="sm"
                                    className={`${styles.rowAction} ${styles.dangerAction}`}
                                    disabled={busy}
                                    onClick={() =>
                                      void save(path, {
                                        userId: member.user_id,
                                        role:
                                          member.role === 'admin'
                                            ? 'admin'
                                            : 'member',
                                        active: false,
                                      })
                                    }
                                  >
                                    Отключить доступ
                                  </Button>
                                ) : (
                                  <Button
                                    variant="outline"
                                    size="sm"
                                    className={styles.rowAction}
                                    disabled={busy}
                                    onClick={() => {
                                      setInvitationOpen(true);
                                      setTarget((previous) => ({
                                        userId: member.user_id,
                                        email: member.work_email ?? '',
                                        role:
                                          member.role === 'admin'
                                            ? 'admin'
                                            : 'member',
                                        revision: (previous?.revision ?? 0) + 1,
                                      }));
                                    }}
                                  >
                                    Пригласить снова
                                  </Button>
                                )}
                              </>
                            )}
                            {!canManageMember &&
                              !(own && member.active) &&
                              'Нет доступных действий'}
                          </div>
                        </td>
                      </tr>
                      {editing === member.user_id && (
                        <tr className={styles.profileRow} role="row">
                          <td role="cell" colSpan={4}>
                            {ownAgent && <OwnerAgentLink />}
                            <ProfileForm
                              member={member}
                              offices={offices}
                              busy={busy}
                              onCancel={() => setEditing('')}
                              onSave={(profile) =>
                                void save(
                                  path + '/' + member.user_id + '/profile',
                                  profile,
                                )
                              }
                            />
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  );
                })}
                {!visible.length && (
                  <tr role="row">
                    <td role="cell" colSpan={4} className={styles.empty}>
                      {hasFilters
                        ? 'Сотрудники не найдены.'
                        : active
                          ? 'Действующих сотрудников пока нет.'
                          : 'Бывших сотрудников пока нет.'}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
            {pages > 1 && (
              <nav
                className={styles.pagination}
                aria-label="Страницы сотрудников"
              >
                <span aria-live="polite">
                  {firstIndex + 1}–{firstIndex + visible.length} из{' '}
                  {filtered.length}
                </span>
                <div>
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={currentPage === 1}
                    onClick={() => changePage(currentPage - 1)}
                  >
                    Назад
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={currentPage === pages}
                    onClick={() => changePage(currentPage + 1)}
                  >
                    Дальше
                  </Button>
                </div>
              </nav>
            )}
          </div>
          {canManage && kind === 'agency' && (
            <details>
              <summary>Ранее отправленные приглашения по коду</summary>
              <OrganizationInvitations
                organizationId={agencyId}
                owner={role === 'owner'}
                activeIds={[]}
                target={null}
                legacy
              />
            </details>
          )}
        </>
      )}
    </section>
  );
}
