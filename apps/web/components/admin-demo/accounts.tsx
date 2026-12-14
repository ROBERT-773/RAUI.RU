import { useState } from 'react';
import {
  Ban,
  CheckCircle2,
  ChevronRight,
  EyeOff,
  House,
  ShieldCheck,
  Star,
} from 'lucide-react';
import { Avatar, Empty, SearchBox } from './common';
import { visibleOffers, type Desk } from './model';

const plural = new Intl.PluralRules('ru-RU');
function listingCount(count: number) {
  const form = plural.select(count);
  const noun =
    form === 'one'
      ? 'объявление'
      : form === 'few'
        ? 'объявления'
        : 'объявлений';
  return count + ' ' + noun;
}

function BlockedBadge() {
  return (
    <span className="rd-badge rd-red rd-blocked">
      <Ban size={13} aria-hidden /> Заблокирован
    </span>
  );
}

export function Accounts({ view, open }: Desk) {
  const [query, search] = useState('');
  const [group, filter] = useState(0);
  if (!view.owner) return null;
  const term = query.trim().toLowerCase();
  const rows = view.owner.accounts.filter(
    (a) =>
      (!group || (group === 1 ? !a.company : a.company)) &&
      [a.name, a.email, a.id].join(' ').toLowerCase().includes(term),
  );
  return (
    <>
      <div className="rd-heading">
        <h1>Пользователи</h1>
        <SearchBox
          label="Имя, компания, почта или ID"
          value={query}
          onChange={search}
        />
      </div>
      <div className="rd-tabs" role="group" aria-label="Тип аккаунта">
        {['Все', 'Агенты', 'Агентства'].map((t, i) => (
          <button key={t} aria-pressed={i === group} onClick={() => filter(i)}>
            {t}
          </button>
        ))}
      </div>
      <div className="rd-card rd-accounts">
        {rows.map((a) => (
          <button
            key={a.id}
            onClick={() => open('account', a.id)}
            className="rd-item rd-account"
            aria-haspopup="dialog"
          >
            <Avatar name={a.name} company={a.company} />
            <span className="rd-column">
              <b>{a.name}</b>
              <small>
                {a.company ? 'Агентство' : 'Агент'} · {a.email}
              </small>
            </span>
            <span className="rd-account-badges">
              {a.pro && <span className="rd-badge rd-gold">PRO</span>}
              {a.banned ? (
                <BlockedBadge />
              ) : (
                <span className="rd-badge rd-green">
                  {listingCount(visibleOffers(a).length)}
                </span>
              )}
            </span>
            <ChevronRight size={16} aria-hidden />
          </button>
        ))}
        {!rows.length && <Empty>По вашему запросу никого не нашли</Empty>}
      </div>
    </>
  );
}

export function AccountDetails({ view, id, run, busy }: Desk & { id: string }) {
  const [confirm, ask] = useState(false);
  const account = view.owner?.accounts.find((a) => a.id === id);
  if (!account) return null;

  const { name, company, email, pro, banned, offers } = account;
  const count = visibleOffers(account).length;
  const confirming = confirm && !banned;

  return (
    <div className="rd-stack rd-account-details">
      <div className="rd-row">
        <Avatar name={name} company={company} size={56} />
        <div className="rd-column">
          <small>
            {company ? 'Агентство' : 'Агент'} · ID {id}
          </small>
          <h2>{name}</h2>
          <small>{email}</small>
        </div>
      </div>
      <div className="rd-account-badges" role="status">
        {banned ? (
          <BlockedBadge />
        ) : (
          <span className="rd-badge rd-green">
            <CheckCircle2 size={13} aria-hidden /> Активен
          </span>
        )}
        {pro && <span className="rd-badge rd-gold">PRO</span>}
      </div>

      <section className="rd-column">
        <h3>Объявления в каталоге · {count}</h3>
        {banned && !!offers.length && (
          <p>Публикации скрыты до разблокировки аккаунта.</p>
        )}
        {offers.length ? (
          <ul className="rd-offers">
            {offers.map((title) => (
              <li key={title}>
                {banned ? (
                  <EyeOff size={17} aria-hidden />
                ) : (
                  <House size={17} aria-hidden />
                )}
                {title}
              </li>
            ))}
          </ul>
        ) : (
          <p>У аккаунта нет объявлений.</p>
        )}
      </section>

      <div className="rd-account-actions">
        {!banned && !confirming && (
          <button
            className="rd-outline"
            disabled={busy}
            onClick={() =>
              run(
                { op: 'account', id, key: 'pro', enabled: !pro },
                pro ? 'Статус PRO снят' : 'Статус PRO выдан',
              )
            }
          >
            <Star size={16} aria-hidden />
            {pro ? 'Снять PRO' : 'Выдать PRO'}
          </button>
        )}
        {confirming && (
          <p role="alert" className="rd-account-warning">
            {count > 0
              ? 'Все объявления этого аккаунта будут скрыты до разблокировки.'
              : 'Этот аккаунт будет заблокирован.'}
          </p>
        )}
        <button
          className={banned ? 'rd-primary' : 'rd-outline rd-neg'}
          disabled={busy}
          onClick={async () => {
            if (!banned && !confirming) {
              ask(true);
              return;
            }
            if (
              await run(
                { op: 'account', id, key: 'banned', enabled: !banned },
                banned ? 'Доступ восстановлен' : 'Аккаунт заблокирован',
              )
            )
              ask(false);
          }}
        >
          {banned ? (
            <ShieldCheck size={16} aria-hidden />
          ) : (
            <Ban size={16} aria-hidden />
          )}
          {banned
            ? 'Разблокировать'
            : confirming
              ? count
                ? 'Заблокировать и скрыть объявления'
                : 'Подтвердить блокировку'
              : 'Заблокировать'}
        </button>
        {confirming && (
          <button
            className="rd-outline"
            disabled={busy}
            onClick={() => ask(false)}
          >
            Отмена
          </button>
        )}
      </div>
    </div>
  );
}
