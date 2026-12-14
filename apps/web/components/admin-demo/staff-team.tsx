'use client';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import {
  Check,
  ChevronRight,
  FileText,
  Flag,
  ImageIcon,
  LockKeyhole,
  Mail,
  MessagesSquare,
  ShieldCheck,
  UserPlus,
  X,
} from 'lucide-react';
import { api, ApiError } from '../../lib/client';
import { Drawer } from '../ui/drawer';
import './staff-team.css';

const areas = [
  [
    'moderation.photo',
    'Проверка фото',
    'Фото',
    'Проверка снимков в объявлениях',
    ImageIcon,
  ],
  [
    'moderation.text',
    'Проверка текста',
    'Текст',
    'Проверка описаний объектов',
    FileText,
  ],
  [
    'support.complaints',
    'Жалобы',
    'Жалобы',
    'Разбор жалоб пользователей',
    Flag,
  ],
  [
    'support.chat',
    'Чаты поддержки',
    'Чаты',
    'Переписка с пользователями',
    MessagesSquare,
  ],
] as const;
type Right = (typeof areas)[number][0];
type Staff = {
  id: string;
  display_name: string | null;
  email: string | null;
  role: string;
  active: boolean;
  permissions: string[];
};
type Grants = { userId: string; permissions: string[] };
const endpoint = 'v1/admin/users';
const route = (id: string) =>
  endpoint + '/' + encodeURIComponent(id) + '/permissions';
const hasLegacy = (member: Staff) =>
  member.permissions.some(
    (key) => key === 'moderation.read' || key === 'moderation.decide',
  );
const registration = (member: Staff) =>
  member.permissions.some((key) => key.startsWith('registration.'));
const assigned = (member: Staff) =>
  areas.map(([key]) => key).filter((key) => member.permissions.includes(key));
const moderates = (member: Staff) =>
  hasLegacy(member) || assigned(member).length > 0;
const title = (member: Staff) =>
  member.display_name?.trim() || member.email || 'Сотрудник';
function explain(error: unknown, fallback: string) {
  if (error instanceof ApiError) {
    if (error.status === 401) return 'Войдите в аккаунт повторно.';
    if (error.status === 403)
      return 'Для этого действия нужен доступ администратора.';
    if (error.status === 429)
      return 'Слишком много запросов. Повторите через минуту.';
  }
  return fallback;
}

function Identity({ member }: { member: Staff }) {
  return (
    <span className="rd-person">
      <span className="rd-avatar" aria-hidden>
        {title(member)
          .split(/\s+/)
          .slice(0, 2)
          .map((s) => s[0])
          .join('')
          .toUpperCase()}
      </span>
      <span className="rd-column">
        <b>{title(member)}</b>
        {member.email && member.email !== title(member) && (
          <small>{member.email}</small>
        )}
      </span>
    </span>
  );
}

function Badges({ member }: { member: Staff }) {
  const owner = member.role === 'admin';
  return (
    <span className="rd-team-badges">
      {!member.active && <span className="rd-badge rd-red">Заблокирован</span>}
      {owner ? (
        <span className="rd-badge rd-blue">
          <ShieldCheck size={14} aria-hidden />
          Администратор
        </span>
      ) : (
        <>
          {moderates(member) && (
            <span className="rd-badge rd-green">Модератор</span>
          )}
          {areas.map(
            ([key, label, short]) =>
              member.permissions.includes(key) && (
                <span key={key} className="rd-badge" title={label}>
                  {short}
                </span>
              ),
          )}
          {hasLegacy(member) && (
            <span className="rd-badge rd-gold">Общая очередь</span>
          )}
          {registration(member) && (
            <span className="rd-badge">Регистрация</span>
          )}
        </>
      )}
    </span>
  );
}

export function StaffTeam() {
  const [members, setMembers] = useState<Staff[]>([]);
  const [cursor, setCursor] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [target, setTarget] = useState<Staff | 'new'>();
  const trigger = useRef<HTMLButtonElement>(null);

  async function list(after: string, signal?: AbortSignal) {
    setError('');
    setLoading(true);
    try {
      const rows = await api<Staff[]>(
        endpoint +
          '?staff=true' +
          (after ? '&after=' + encodeURIComponent(after) : ''),
        'GET',
        undefined,
        signal ? { signal } : undefined,
      );
      if (signal?.aborted) return;
      const staff = rows.filter(
        (m) => m.role === 'admin' || m.permissions.length > 0,
      );
      setMembers((current) =>
        after
          ? [
              ...current,
              ...staff.filter((m) => !current.some((c) => c.id === m.id)),
            ]
          : staff,
      );
      setCursor(rows.length === 100 ? rows.at(-1)!.id : '');
    } catch (e) {
      if (!signal?.aborted)
        setError(explain(e, 'Не удалось загрузить список сотрудников.'));
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }
  useEffect(() => {
    const controller = new AbortController();
    queueMicrotask(() => {
      if (!controller.signal.aborted) void list('', controller.signal);
    });
    return () => controller.abort();
  }, []);
  function open(button: HTMLButtonElement, member: Staff | 'new') {
    trigger.current = button;
    setNotice('');
    setTarget(member);
  }
  function updated(member: Staff) {
    setMembers((rows) => {
      if (!member.permissions.length)
        return rows.filter((row) => row.id !== member.id);
      return rows.some((row) => row.id === member.id)
        ? rows.map((row) => (row.id === member.id ? member : row))
        : [member, ...rows];
    });
    setNotice(
      (moderates(member)
        ? 'Права модератора сохранены для аккаунта '
        : 'Права модератора отозваны для аккаунта ') +
        (member.email || title(member)) +
        '.',
    );
    setTarget(undefined);
  }
  return (
    <>
      <div className="rd-heading rd-team-title">
        <h1>Сотрудники</h1>
        <button
          className="rd-primary"
          disabled={loading || !!error}
          onClick={(e) => open(e.currentTarget, 'new')}
        >
          <UserPlus size={18} aria-hidden />
          Добавить модератора
        </button>
      </div>
      {notice && (
        <p role="status" className="rd-team-notice">
          <Check size={17} aria-hidden />
          {notice}
        </p>
      )}
      <section
        className="rd-card rd-team rd-live-team"
        aria-label="Команда РАУИ"
        aria-busy={loading}
      >
        <div className="rd-line">
          <h2>Команда РАУИ</h2>
          {!loading && !error && !cursor && (
            <small>
              Сотрудников с доступом · {members.filter((m) => m.active).length}
            </small>
          )}
        </div>
        {members.map((m) => (
          <div className="rd-team-row" key={m.id}>
            <Identity member={m} />
            <Badges member={m} />
            {m.role === 'admin' ? (
              <small>Все права</small>
            ) : (
              <button
                className="rd-outline"
                aria-label={'Изменить права ' + (m.email || title(m))}
                disabled={loading}
                onClick={(e) => open(e.currentTarget, m)}
              >
                Права <ChevronRight size={15} aria-hidden />
              </button>
            )}
          </div>
        ))}
        {loading ? (
          <p role="status">Загружаем сотрудников…</p>
        ) : error ? (
          <div className="rd-stack">
            <p role="alert" className="rd-alert">
              {error}
            </p>
            <button className="rd-outline" onClick={() => void list(cursor)}>
              Повторить
            </button>
          </div>
        ) : cursor ? (
          <button
            className="rd-link rd-team-more"
            onClick={() => void list(cursor)}
          >
            Загрузить ещё сотрудников
          </button>
        ) : !members.length ? (
          <p>Сотрудников с доступом пока нет.</p>
        ) : null}
      </section>
      <section className="rd-teamnotes">
        <h2>Права модераторов</h2>
        <div className="rd-grants">
          {areas.map(([key, label, , detail, Icon]) => (
            <div className="rd-card rd-row" key={key}>
              <span className="rd-square rd-blue">
                <Icon size={20} aria-hidden />
              </span>
              <span className="rd-column">
                <b>{label}</b>
                <small>{detail}</small>
              </span>
            </div>
          ))}
        </div>
      </section>
      {target && (
        <StaffEditor
          target={target}
          trigger={trigger}
          close={() => setTarget(undefined)}
          updated={updated}
        />
      )}
    </>
  );
}

type EditorProps = {
  target: Staff | 'new';
  trigger: React.RefObject<HTMLButtonElement | null>;
  close: () => void;
  updated: (member: Staff) => void;
};
function StaffEditor({ target, trigger, close, updated }: EditorProps) {
  const adding = target === 'new';
  const emailField = useRef<HTMLInputElement>(null);
  const [email, setEmail] = useState('');
  const [lookup, setLookup] = useState<Staff>();
  const [member, setMember] = useState<Staff>();
  const [selected, setSelected] = useState<Right[]>([]);
  const [reason, setReason] = useState('');
  const [loading, setLoading] = useState(!adding);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [confirm, setConfirm] = useState(false);
  const [removeLegacy, setRemoveLegacy] = useState(false);
  const candidate = adding ? lookup : target;

  useEffect(() => {
    if (!candidate) return;
    const controller = new AbortController();
    const { signal } = controller;
    api<Grants>(route(candidate.id), 'GET', undefined, { signal })
      .then((data) => {
        if (signal.aborted) return;
        if (data.userId !== candidate.id) throw Error();
        const fresh = { ...candidate, permissions: data.permissions };
        setMember(fresh);
        setSelected(assigned(fresh));
      })
      .catch((e) => {
        if (!signal.aborted)
          setError(
            explain(
              e,
              'Не удалось получить действующие права. Откройте панель повторно.',
            ),
          );
      })
      .finally(() => {
        if (!signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [candidate]);

  async function find(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (loading || saving) return;
    const address = email.trim().toLowerCase();
    setError('');
    setLoading(true);
    try {
      const rows = await api<Staff[]>(
        endpoint + '?email=' + encodeURIComponent(address),
      );
      const match = rows.find((m) => m.email?.toLowerCase() === address);
      if (!match)
        setError(
          'Аккаунт с такой почтой не найден. Укажите адрес зарегистрированного пользователя.',
        );
      else if (match.role === 'admin')
        setError('У администратора уже есть доступ ко всем разделам.');
      else if (!match.active)
        setError('Нельзя назначить модератором заблокированного пользователя.');
      else {
        setLookup(match);
        return;
      }
    } catch (e) {
      setError(explain(e, 'Не удалось проверить адрес. Попробуйте ещё раз.'));
    }
    setLoading(false);
  }
  function reset() {
    setLookup(undefined);
    setMember(undefined);
    setError('');
    setSelected([]);
    setReason('');
    setConfirm(false);
    setRemoveLegacy(false);
    requestAnimationFrame(() => emailField.current?.focus());
  }
  const legacy = !!member && hasLegacy(member);
  const existing = !!member && moderates(member);
  const dirty =
    !!member &&
    (removeLegacy ||
      areas.some(
        ([key]) => member.permissions.includes(key) !== selected.includes(key),
      ));
  const canSave =
    member?.active &&
    dirty &&
    (selected.length > 0 || (legacy && !removeLegacy));
  async function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (
      !member ||
      saving ||
      loading ||
      reason.trim().length < 3 ||
      !(confirm ? existing : canSave)
    )
      return;
    setSaving(true);
    setError('');
    try {
      const data = await api<Grants>(route(member.id), 'PATCH', {
        rights: confirm ? [] : selected,
        reason: reason.trim(),
        ...(legacy && (confirm || removeLegacy)
          ? { revokeLegacyModeration: true }
          : {}),
      });
      if (data.userId !== member.id) throw Error();
      updated({ ...member, permissions: data.permissions });
    } catch (e) {
      setError(
        explain(
          e,
          'Не удалось подтвердить изменение прав. Проверьте текущий доступ перед повторной попыткой.',
        ),
      );
    } finally {
      setSaving(false);
    }
  }
  return (
    <Drawer
      open
      onOpenChange={(open) => {
        if (!open) close();
      }}
      appearance="navy"
      busy={saving}
      title={adding ? 'Добавить модератора' : 'Права модератора'}
      returnFocus={trigger}
      initialFocus={emailField}
    >
      <div
        className="rd rd-sheet rd-stack rd-staff-sheet"
        data-admin-panel="team"
      >
        <button
          type="button"
          className="rd-icon rd-dismiss"
          aria-label="Закрыть"
          onClick={close}
          disabled={saving}
        >
          <X size={17} aria-hidden />
        </button>
        {adding && !member && (
          <form className="rd-stack" onSubmit={find}>
            <div className="rd-agentsummary">
              <span className="rd-square">
                <ShieldCheck size={23} aria-hidden />
              </span>
              <span className="rd-column">
                <b>Модератор</b>
                <small>
                  Укажите почту зарегистрированного пользователя РАУИ.
                </small>
              </span>
            </div>
            <label>
              Электронная почта
              <span className="rd-fieldicon">
                <Mail size={17} aria-hidden />
                <input
                  ref={emailField}
                  name="email"
                  type="email"
                  autoComplete="off"
                  disabled={loading}
                  required
                  placeholder="name@example.ru"
                  maxLength={254}
                  value={email}
                  onChange={(e) => {
                    setEmail(e.target.value);
                    setError('');
                  }}
                />
              </span>
            </label>
            <button
              className="rd-primary"
              disabled={loading || !email.trim()}
              type="submit"
            >
              Найти пользователя
            </button>
          </form>
        )}
        {loading && <small role="status">Проверяем права…</small>}
        {member && (
          <form className="rd-stack" onSubmit={save}>
            <div className="rd-agentsummary">
              <Identity member={member} />
              {adding && (
                <button
                  type="button"
                  className="rd-link"
                  disabled={saving}
                  onClick={reset}
                >
                  Изменить
                </button>
              )}
            </div>
            {!member.active && (
              <p className="rd-alert">
                Аккаунт заблокирован. Доступ можно только отозвать.
              </p>
            )}
            {confirm ? (
              <div className="rd-stack rd-staff-revoke" role="alert">
                <h3>Отозвать права модератора?</h3>
                <p>
                  Пользователь потеряет доступ к очереди объявлений, жалобам и
                  чатам поддержки. Его личный кабинет сохранится.
                </p>
              </div>
            ) : (
              <>
                <div className="rd-line">
                  <h3>Права доступа</h3>
                  <small aria-live="polite">
                    Выбрано {selected.length} из {areas.length}
                  </small>
                </div>
                <div className="rd-toggles">
                  {areas.map(([key, label, , detail, Icon]) => {
                    const checked = selected.includes(key);
                    return (
                      <label className="rd-toggle" key={key}>
                        <Icon size={20} aria-hidden />
                        <span className="rd-column">
                          <b>{label}</b>
                          <small>{detail}</small>
                        </span>
                        <input
                          role="switch"
                          type="checkbox"
                          aria-label={label}
                          disabled={saving || !member.active}
                          checked={checked}
                          onChange={() =>
                            setSelected((current) =>
                              checked
                                ? current.filter((k) => k !== key)
                                : [...current, key],
                            )
                          }
                        />
                      </label>
                    );
                  })}
                </div>
                {legacy && (
                  <div className="rd-stack rd-staff-legacy">
                    <small>
                      У сотрудника также есть доступ к общей очереди. Он
                      действует независимо от переключателей фото и текста.
                    </small>
                    <label>
                      <input
                        type="checkbox"
                        checked={removeLegacy}
                        disabled={saving || !member.active}
                        onChange={() => setRemoveLegacy(!removeLegacy)}
                      />
                      Убрать прежний доступ к общей очереди
                    </label>
                  </div>
                )}
              </>
            )}
            {registration(member) && (
              <small>
                Права на рассмотрение заявок на регистрацию останутся без
                изменений.
              </small>
            )}
            <label>
              Причина изменения
              <textarea
                name="reason"
                required
                minLength={3}
                maxLength={2000}
                rows={2}
                placeholder="Для журнала действий, от 3 символов"
                value={reason}
                disabled={saving}
                onChange={(e) => setReason(e.target.value)}
              />
            </label>
            {!confirm && (
              <small className="rd-hint">
                <LockKeyhole size={15} aria-hidden />
                Управление пользователями, финансы и настройки портала доступны
                только администратору.
              </small>
            )}
            <div className="rd-actions">
              <button
                type="button"
                disabled={saving}
                className="rd-outline"
                onClick={() => (confirm ? setConfirm(false) : close())}
              >
                Отмена
              </button>
              <button
                type="submit"
                className={
                  confirm ? 'rd-primary rd-confirm-revoke' : 'rd-primary'
                }
                disabled={
                  saving || reason.trim().length < 3 || (!confirm && !canSave)
                }
              >
                {saving
                  ? 'Сохраняем…'
                  : confirm
                    ? 'Подтвердить отзыв'
                    : existing
                      ? 'Сохранить права'
                      : 'Выдать права'}
              </button>
            </div>
            {!confirm && existing && (
              <button
                type="button"
                className="rd-outline rd-neg"
                disabled={saving}
                onClick={() => setConfirm(true)}
              >
                Отозвать права модератора
              </button>
            )}
          </form>
        )}
        {error && (
          <p role="alert" className="rd-alert">
            {error}
          </p>
        )}
      </div>
    </Drawer>
  );
}
