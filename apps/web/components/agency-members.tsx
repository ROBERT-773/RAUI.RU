'use client';

import {
  Fragment,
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
import styles from './agency-members.module.css';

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

function memberName(member: Member) {
  return (
    [member.first_name, member.last_name].filter(Boolean).join(' ') ||
    member.display_name
  );
}

function normalizeName(name: string) {
  return name.toLocaleLowerCase('ru').replaceAll('ё', 'е');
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
        <button type="submit" disabled={busy}>
          Сохранить карточку
        </button>
        <button type="button" disabled={busy} onClick={onCancel}>
          Отмена
        </button>
      </div>
    </form>
  );
}

export default function AgencyMembers(props: Props) {
  return <Directory key={props.agencyId} {...props} />;
}

function Directory({
  agencyId,
  userId,
  role,
  offices,
  kind = 'agency',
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
  const [editing, setEditing] = useState('');
  const [target, setTarget] = useState<
    (InvitationTarget & { revision: number }) | null
  >(null);
  const canManage = role === 'owner' || role === 'admin';
  const invitationInput = id + '-invitation';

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

  const terms = normalizeName(query.trim()).split(/\s+/);
  const visible = members?.filter(
    (member) =>
      member.active === active &&
      terms.every((term) => normalizeName(memberName(member)).includes(term)),
  );
  const activeCount = members?.filter((member) => member.active).length ?? 0;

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
          <a className={styles.invite} href={'#' + invitationInput}>
            Пригласить сотрудника
          </a>
        )}
      </div>
      {error && <p role="alert">{error}</p>}
      {!members && error && (
        <button
          type="button"
          onClick={() => {
            setError('');
            setRevision((n) => n + 1);
          }}
        >
          Обновить список
        </button>
      )}
      {notice && <p role="status">{notice}</p>}
      {!members && !error && <p role="status">Загружаем сотрудников…</p>}
      {members && (
        <>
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
                setActive(next);
                setEditing('');
              }}
            >
              {[true, false].map((status) => (
                <button
                  type="button"
                  role="tab"
                  key={String(status)}
                  id={id + '-tab-' + status}
                  aria-selected={active === status}
                  aria-controls={id + '-panel'}
                  tabIndex={active === status ? 0 : -1}
                  onClick={() => {
                    setActive(status);
                    setEditing('');
                  }}
                >
                  {status ? 'Действующие' : 'Бывшие'}{' '}
                  <span>
                    {status ? activeCount : members.length - activeCount}
                  </span>
                </button>
              ))}
            </div>
            <input
              type="search"
              aria-label="Поиск по имени и фамилии"
              placeholder="Поиск по имени и фамилии"
              value={query}
              onChange={(event) => {
                setQuery(event.target.value);
                setEditing('');
              }}
            />
          </div>
          <div
            role="tabpanel"
            id={id + '-panel'}
            aria-labelledby={id + '-tab-' + active}
            className={styles.scroll}
          >
            <table className={styles.table} aria-label="Список сотрудников">
              <thead>
                <tr>
                  {['Сотрудник', 'Контакты', 'Офис', 'Действия'].map(
                    (heading) => (
                      <th key={heading} scope="col">
                        {heading}
                      </th>
                    ),
                  )}
                </tr>
              </thead>
              <tbody>
                {visible?.map((member) => {
                  const own = member.user_id === userId;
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
                      <tr>
                        <th scope="row">
                          <strong>{memberName(member)}</strong>
                          <small>{labels[member.role]}</small>
                        </th>
                        <td data-label="Контакты">
                          {member.work_phone && (
                            <a
                              href={
                                'tel:' +
                                member.work_phone.replace(/[^\d+]/g, '')
                              }
                            >
                              {member.work_phone}
                            </a>
                          )}
                          {member.work_email && (
                            <a href={'mailto:' + member.work_email}>
                              {member.work_email}
                            </a>
                          )}
                          {!member.work_phone && !member.work_email && '—'}
                        </td>
                        <td data-label="Офис">
                          {office ? (
                            <>
                              <span>{office.name}</span>
                              <small>{office.address}</small>
                            </>
                          ) : member.office_id ? (
                            'Офис назначен'
                          ) : (
                            '—'
                          )}
                        </td>
                        <td>
                          <div className={styles.actions}>
                            {member.active && (own || canManageMember) && (
                              <button
                                type="button"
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
                              </button>
                            )}
                            {canManageMember && member.role !== 'owner' && (
                              <>
                                {role === 'owner' && member.active && (
                                  <button
                                    type="button"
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
                                  </button>
                                )}
                                {member.active ? (
                                  <button
                                    type="button"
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
                                  </button>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setTarget((previous) => ({
                                        userId: member.user_id,
                                        role:
                                          member.role === 'admin'
                                            ? 'admin'
                                            : 'member',
                                        revision: (previous?.revision ?? 0) + 1,
                                      }))
                                    }
                                  >
                                    Пригласить снова
                                  </button>
                                )}
                              </>
                            )}
                            {!canManageMember && !(own && member.active) && '—'}
                          </div>
                        </td>
                      </tr>
                      {editing === member.user_id && (
                        <tr>
                          <td colSpan={4}>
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
                {!visible?.length && (
                  <tr>
                    <td colSpan={4} className={styles.empty}>
                      {query.trim()
                        ? 'Сотрудники не найдены.'
                        : active
                          ? 'Действующих сотрудников пока нет.'
                          : 'Бывших сотрудников пока нет.'}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          {canManage && (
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
        </>
      )}
    </section>
  );
}
