'use client';
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
  type Ref,
} from 'react';
import {
  CheckCircle2,
  CircleAlert,
  Clock3,
  Globe2,
  LogOut,
  Mail,
  MonitorSmartphone,
  Phone,
  ShieldCheck,
  X,
  type LucideIcon,
} from 'lucide-react';
import { api } from '../lib/client';
import styles from './account-security.module.css';

function date(value: string, time = false) {
  if (!Number.isFinite(Date.parse(value))) return null;
  return (
    <time dateTime={value}>
      {new Intl.DateTimeFormat('ru-RU', {
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
        ...(time ? { hour: '2-digit', minute: '2-digit' } : {}),
      }).format(new Date(value))}
    </time>
  );
}

function SecurityDialog({
  title,
  icon: Icon,
  close,
  children,
  busy = false,
}: {
  title: string;
  icon: LucideIcon;
  close: () => void;
  children: ReactNode;
  busy?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const el = ref.current!;
    const old = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    if (typeof el.showModal === 'function') el.showModal();
    else el.setAttribute('open', '');
    return () => {
      if (el.open) el.close?.();
      document.body.style.overflow = old;
    };
  }, []);
  return (
    <dialog
      className={styles.dialog}
      ref={ref}
      aria-label={title}
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) close();
      }}
    >
      <div className={styles.top}>
        <span className={styles.symbol}>
          <Icon size={23} aria-hidden />
        </span>
        <button
          type="button"
          aria-label="Закрыть"
          className={styles.close}
          disabled={busy}
          onClick={close}
        >
          <X size={20} aria-hidden />
        </button>
      </div>
      <h3>{title}</h3>
      {children}
    </dialog>
  );
}

export function ContactCard({
  inline,
  channel,
  value,
  verified: verificationDate,
  children,
  secondary,
  canEdit = true,
  pending,
  headingRef,
  busy,
  onOpen,
}: {
  inline: boolean;
  channel: 'email' | 'phone';
  value: string | null;
  verified: string | null;
  children: ReactNode;
  secondary?: ReactNode;
  canEdit?: boolean;
  pending?: boolean;
  headingRef?: Ref<HTMLHeadingElement> | undefined;
  busy: boolean;
  onOpen?: (edit: boolean) => void;
}) {
  const [open, setOpen] = useState(false);
  const email = channel === 'email';
  const Icon = email ? Mail : Phone;
  const missing = !value?.trim();
  const verified = missing ? null : verificationDate;
  const add = email ? 'Добавить почту' : 'Добавить номер';
  const needsSupport = missing && email && !canEdit && !pending;
  const Status = verified ? CheckCircle2 : CircleAlert;
  const label = email ? 'Email' : 'Телефон';
  const edit = email ? 'Изменить почту' : 'Изменить номер';
  const [changing, setChanging] = useState(false);
  const show = (editContact = false) => {
    onOpen?.(editContact);
    setChanging(editContact);
    setOpen(true);
  };
  const stamp = verified && date(verified);
  if (inline)
    return (
      <section
        className="profile-contact"
        id={email ? 'verify-email' : 'verify-primary-phone'}
        tabIndex={-1}
        aria-label={email ? 'Подтверждение email' : 'Подтверждение телефона'}
      >
        <div className="contact-heading">
          <h3 ref={headingRef} tabIndex={-1}>
            {email ? 'Почта' : 'Телефон'}
          </h3>
          <span className="contact-state" data-verified={Boolean(verified)}>
            <Status aria-hidden size={16} />
            {verified ? 'Подтверждён' : 'Не подтверждён'}
          </span>
        </div>
        {needsSupport && <a href="/support">Написать в поддержку</a>}
        {((email && !missing) || verified) && (
          <div className="contact-action-row">
            <span className="contact-address">{value}</span>
          </div>
        )}
        {children}
      </section>
    );
  return (
    <section
      className={styles.card}
      tabIndex={-1}
      aria-label={email ? 'Подтверждение email' : 'Подтверждение телефона'}
      id={email ? 'verify-email' : 'verify-primary-phone'}
    >
      <div className={styles.top}>
        <span className={styles.symbol}>
          <Icon size={22} aria-hidden />
        </span>
        <span className={styles.badge} data-verified={Boolean(verified)}>
          <Status size={16} aria-hidden />
          {verified ? 'Подтверждён' : 'Не подтверждён'}
        </span>
      </div>
      <div>
        <h3 ref={headingRef} tabIndex={-1}>
          {label}
        </h3>
        <strong className={styles.contact}>
          {missing ? (email ? 'Почта не указана' : 'Номер не указан') : value}
        </strong>
        {pending ? (
          <p>Ожидает подтверждения новый адрес</p>
        ) : stamp ? (
          <p>Дата подтверждения · {stamp}</p>
        ) : (
          !verified && (
            <p>
              {needsSupport
                ? 'Обратитесь в поддержку, чтобы добавить почту.'
                : email
                  ? 'Для восстановления доступа к аккаунту'
                  : 'Для связи с клиентами по объявлениям'}
            </p>
          )
        )}
      </div>
      <div className={styles.footer}>
        {needsSupport ? (
          <a href="/support">Написать в поддержку</a>
        ) : (
          (!verified || canEdit || pending) && (
            <button
              className={verified ? styles.secondary : styles.primary}
              type="button"
              aria-haspopup="dialog"
              disabled={busy}
              onClick={() => show(Boolean(verified))}
            >
              {pending
                ? 'Проверить смену почты'
                : missing
                  ? add
                  : verified
                    ? edit
                    : 'Подтвердить'}
            </button>
          )
        )}
        {!email && !missing && !verified && (
          <button
            className={styles.secondary}
            type="button"
            aria-haspopup="dialog"
            disabled={busy}
            onClick={() => show(true)}
          >
            Изменить номер
          </button>
        )}
        {secondary}
      </div>
      {open && (
        <SecurityDialog
          busy={busy}
          close={() => setOpen(false)}
          icon={Icon}
          title={
            pending
              ? 'Смена почты'
              : missing
                ? add
                : verified || changing
                  ? edit
                  : email
                    ? 'Подтверждение Email'
                    : 'Подтверждение телефона'
          }
        >
          {children}
        </SecurityDialog>
      )}
    </section>
  );
}

export function VerificationSuccess({
  channel,
  close,
}: {
  channel: 'email' | 'phone';
  close: () => void;
}) {
  return (
    <SecurityDialog
      icon={CheckCircle2}
      title={channel === 'phone' ? 'Телефон подтверждён' : 'Email подтверждён'}
      close={close}
    >
      <p>Данные сохранены в настройках аккаунта.</p>
      <button type="button" className={styles.primary} onClick={close}>
        Готово
      </button>
    </SecurityDialog>
  );
}

type LastLogin = {
  created_at: string;
  ip: string | null;
  device: string | null;
  current: boolean;
};
export function AccountSecurity({
  onSessionExpired,
}: {
  onSessionExpired: () => void;
}) {
  const [login, setLogin] = useState<LastLogin | null>(null);
  const [failed, setFailed] = useState(false);
  const [reload, setReload] = useState(0);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const locked = useRef(false);
  useEffect(() => {
    let active = true;
    api<LastLogin>('v1/auth/last-login')
      .then((value) => {
        if (!active) return;
        if (
          !value?.created_at ||
          !Number.isFinite(Date.parse(value.created_at))
        )
          throw new Error();
        setLogin(value);
      })
      .catch((e: unknown) => {
        if (!active) return;
        if (e instanceof Error && 'status' in e && e.status === 401)
          onSessionExpired();
        else setFailed(true);
      });
    return () => {
      active = false;
    };
  }, [onSessionExpired, reload]);
  async function logout() {
    if (locked.current) return;
    locked.current = true;
    setBusy(true);
    setError('');
    try {
      const answer = await api<{ ok: boolean }>('v1/auth/logout-all', 'POST');
      if (!answer?.ok) throw new Error();
      onSessionExpired();
    } catch (e) {
      if (e instanceof Error && 'status' in e && e.status === 401)
        onSessionExpired();
      else setError('Не удалось завершить сеансы. Повторите попытку.');
    } finally {
      locked.current = false;
      setBusy(false);
    }
  }
  return (
    <section className={styles.security} aria-label="Безопасность">
      <div className={styles.heading}>
        <ShieldCheck aria-hidden size={23} />
        <h3>Безопасность</h3>
      </div>
      <div className={styles.login}>
        <div>
          <strong>Последний вход</strong>
          {login ? (
            <div className={styles.meta}>
              <span>
                <MonitorSmartphone size={17} aria-hidden />
                {login.device || 'Устройство неизвестно'}
              </span>
              <span>
                <Globe2 size={16} aria-hidden />
                {login.ip ? 'IP ' + login.ip : 'IP не записан'}
              </span>
              <span>
                <Clock3 size={16} aria-hidden />
                {date(login.created_at, true)}
              </span>
            </div>
          ) : failed ? (
            <p role="status">
              Не удалось загрузить сведения о входе.{' '}
              <button
                type="button"
                onClick={() => {
                  setFailed(false);
                  setReload((v) => v + 1);
                }}
              >
                Повторить
              </button>
            </p>
          ) : (
            <p role="status">Проверяем данные входа…</p>
          )}
        </div>
        <button
          className={styles.signOut}
          type="button"
          aria-haspopup="dialog"
          onClick={() => {
            setError('');
            setOpen(true);
          }}
        >
          <LogOut size={17} aria-hidden />
          Выйти со всех устройств
        </button>
      </div>
      {open && (
        <SecurityDialog
          title="Выйти со всех устройств?"
          icon={LogOut}
          busy={busy}
          close={() => setOpen(false)}
        >
          <p>
            Вы выйдете из аккаунта на всех устройствах, включая это. Для
            продолжения потребуется снова войти.
          </p>
          {error && <p role="alert">{error}</p>}
          <div className={styles.actions}>
            <button
              className={styles.secondary}
              disabled={busy}
              type="button"
              onClick={() => setOpen(false)}
            >
              Отмена
            </button>
            <button
              className={styles.danger}
              disabled={busy}
              type="button"
              onClick={() => void logout()}
            >
              {busy ? 'Завершаем сеансы…' : 'Выйти везде'}
            </button>
          </div>
        </SecurityDialog>
      )}
    </section>
  );
}
