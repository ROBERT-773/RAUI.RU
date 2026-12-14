import { useState, type FormEvent } from 'react';
import {
  ArrowRight,
  Mail,
  ShieldCheck,
  Check,
  ChevronRight,
  UserPlus,
  Image as ImageIcon,
  FileText,
  Flag,
  MessagesSquare,
  Send,
  LockKeyhole,
  LogOut,
  Download,
  Star,
  Ban,
  X,
  Clock3,
  ReceiptText,
  UserRoundCheck,
} from 'lucide-react';
import { Button } from '../ui/button';
import { menu, roleName, Sidebar, SearchBox, Avatar, Empty } from './common';
import { Finance, FinanceDetails } from './finance';
import {
  rights,
  grants,
  sections,
  visibleOffers,
  currency,
  type Desk,
  type Grant,
  type Panel,
  type Result,
} from './model';
export const panelTitles: Record<Panel, string> = {
  navigation: 'Меню',
  search: 'Поиск по кабинету',
  notifications: 'Уведомления',
  invite: 'Добавить модератора',
  team: 'Права модератора',
  account: 'Карточка пользователя',
  loan: 'Ипотечная заявка',
  payment: 'Платёж',
  macro: 'Шаблон ответа',
  rules: 'Правила размещения',
  calculator: 'Ипотечный калькулятор',
  mail: 'Тестовая почта',
  profile: 'Мой профиль',
  report: 'Рассмотрение жалобы',
  published: 'Объявления в каталоге',
};
const roles = {
  photo: [ImageIcon, 'Снимки, отмеченные ИИ'],
  text: [FileText, 'Описания с признаками нарушения'],
  reports: [Flag, 'Просмотр и разбор жалоб'],
  chat: [MessagesSquare, 'Переписка и готовые ответы'],
} as const;
const stateNames = {
  active: 'Активен',
  pending: 'Приглашён',
  revoked: 'Доступ отозван',
  expired: 'Срок истёк',
};
export function Management(desk: Desk) {
  const { view, open, tab, run, busy } = desk;
  const [query, search] = useState(''),
    [group, filter] = useState(0);
  const owner = view.owner;
  if (tab === 'reports')
    return (
      <>
        <div className="rd-heading">
          <h1>Жалобы</h1>
        </div>
        <div className="rd-card">
          {view.complaints.map((c) => (
            <button
              key={c.id}
              className="rd-item"
              onClick={() => open('report', c.id)}
            >
              <span className="rd-square rd-gold">
                <Flag size={19} />
              </span>
              <span className="rd-column">
                <b>{c.category}</b>
                <small>{c.object}</small>
              </span>
              <span className="rd-spacer" />
              <span
                className={
                  'rd-badge ' + (c.status === 'open' ? 'rd-gold' : 'rd-green')
                }
              >
                {c.status === 'open'
                  ? 'Новая'
                  : c.status === 'dismissed'
                    ? 'Отклонена'
                    : 'Рассмотрена'}
              </span>
              <ChevronRight size={17} />
            </button>
          ))}
        </div>
      </>
    );
  if (!owner) return null;
  if (tab === 'leads' || tab === 'payments') return <Finance {...desk} />;
  if (tab === 'team')
    return (
      <>
        <div className="rd-heading">
          <h1>Сотрудники</h1>
          <Button className="rd-primary" onClick={() => open('invite')}>
            <UserPlus size={18} />
            Добавить модератора
          </Button>
        </div>
        <div className="rd-card rd-team">
          <div className="rd-line">
            <h2>Команда РАУИ</h2>
            <small>
              Сотрудников с доступом ·{' '}
              {1 + owner.staff.filter((a) => a.status === 'active').length}
            </small>
          </div>
          <div className="rd-item">
            <Avatar name={view.me.name} />
            <span className="rd-column">
              <b>{view.me.name} · Вы</b>
              <small>{view.me.email}</small>
            </span>
            <span className="rd-spacer" />
            <span className="rd-badge rd-blue">Администратор</span>
            <small>Все права</small>
          </div>
          {owner.staff.map((m) => (
            <div key={m.id} className="rd-item">
              <Avatar name={m.name} />
              <div className="rd-column">
                <b>{m.name}</b>
                <small>{m.email}</small>
              </div>
              <div className="rd-spacer" />
              <span
                className={
                  'rd-badge ' +
                  (m.status === 'active'
                    ? 'rd-green'
                    : m.status === 'pending'
                      ? 'rd-gold'
                      : '')
                }
              >
                {stateNames[m.status]}
              </span>
              {m.status === 'pending' && (
                <button
                  className="rd-link"
                  onClick={async () => {
                    if (await run({ op: 'mail', id: m.id })) open('mail', m.id);
                  }}
                >
                  <Mail size={17} />
                  Письмо
                </button>
              )}
              {(m.status === 'active' || m.status === 'pending') && (
                <button
                  className="rd-outline"
                  aria-label={'Изменить права ' + m.email}
                  onClick={() => open('team', m.id)}
                >
                  Права
                  <ChevronRight size={15} />
                </button>
              )}
            </div>
          ))}
          {!owner.staff.length && (
            <Empty>
              <UserRoundCheck size={30} />
              Вы можете пригласить модератора и выбрать доступные ему разделы.
            </Empty>
          )}
        </div>
        <div className="rd-teamnotes">
          <h2>Права модераторов</h2>
          <div className="rd-grants">
            {rights.map((k) => {
              const [Icon, detail] = roles[k];
              return (
                <div key={k} className="rd-card rd-row">
                  <span className="rd-square rd-blue">
                    <Icon size={20} />
                  </span>
                  <span className="rd-column">
                    <b>{grants[k]}</b>
                    <small>{detail}</small>
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      </>
    );
  if (tab === 'audit')
    return (
      <>
        <div className="rd-heading">
          <h1>Журнал действий</h1>
        </div>
        <div className="rd-card">
          {owner.audit.map((a, i) => (
            <div key={i} className="rd-item">
              <Clock3 size={18} />
              <span className="rd-column">
                <b>{a.action}</b>
                <small>{a.actor}</small>
              </span>
              <span className="rd-spacer" />
              <small>{a.time}</small>
            </div>
          ))}
          {!owner.audit.length && <Empty>Действий пока нет</Empty>}
        </div>
      </>
    );
  if (tab === 'settings')
    return (
      <>
        <div className="rd-heading">
          <h1>Настройки</h1>
        </div>
        <form
          className="rd-card rd-stack rd-narrow"
          onSubmit={(e) => {
            e.preventDefault();
            const form = new FormData(e.currentTarget);
            void run(
              {
                op: 'settings',
                support: String(form.get('support')),
                review: String(form.get('review')),
              },
              'Настройки сохранены',
            );
          }}
        >
          <h2>Правила и поддержка</h2>
          <label>
            Почта поддержки
            <input
              name="support"
              type="email"
              required
              defaultValue={owner.settings.support}
            />
          </label>
          <label>
            Подсказка о сроке проверки
            <textarea
              name="review"
              maxLength={160}
              required
              defaultValue={owner.settings.review}
            />
          </label>
          <button className="rd-primary" disabled={busy}>
            Сохранить
          </button>
        </form>
      </>
    );
  const rows = owner.accounts.filter(
    (a) =>
      (!group || (group === 1 ? !a.company : a.company)) &&
      [a.name, a.email, a.id]
        .join(' ')
        .toLowerCase()
        .includes(query.trim().toLowerCase()),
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
      <div className="rd-tabs">
        {['Все', 'Агенты', 'Агентства'].map((t, i) => (
          <button key={t} aria-pressed={i === group} onClick={() => filter(i)}>
            {t}
          </button>
        ))}
      </div>
      <div className="rd-card">
        {rows.map((a) => (
          <button
            key={a.id}
            onClick={() => open('account', a.id)}
            className="rd-item"
          >
            <Avatar name={a.name} company={a.company} />
            <span className="rd-column">
              <b>{a.name}</b>
              <small>
                {a.company ? 'Агентство' : 'Агент'} · {a.email}
              </small>
            </span>
            <span className="rd-spacer" />
            {a.pro && <span className="rd-badge rd-gold">PRO</span>}
            <span className={'rd-badge ' + (a.banned ? 'rd-red' : 'rd-green')}>
              {a.banned
                ? 'Заблокирован'
                : 'В каталоге · ' + visibleOffers(a).length}
            </span>
            <ChevronRight size={16} />
          </button>
        ))}
        {!rows.length && <Empty>Никого не нашли</Empty>}
      </div>
    </>
  );
}
type Props = Desk & {
  panel: Panel;
  id: string;
  hide: () => void;
  mail: Result['mail'];
};
function Permissions({ view, id, run, busy, hide }: Props) {
  const member = view.owner?.staff.find((a) => a.id === id);
  const [selected, choose] = useState<Grant[]>(
    member?.rights ?? ['photo', 'text'],
  );
  const [confirm, ask] = useState(false);
  const save = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const email = String(new FormData(e.currentTarget).get('email'));
    const success = await run(
      member
        ? { op: 'rights', id, rights: selected }
        : { op: 'invite', email, rights: selected },
      member ? 'Доступ обновлён' : 'Приглашение доставлено в тестовую почту',
    );
    if (success) hide();
  };
  return (
    <form className="rd-stack rd-permissions" onSubmit={save}>
      <div className="rd-agentsummary">
        <span className="rd-square rd-blue">
          <ShieldCheck size={23} />
        </span>
        <div className="rd-column">
          <b>Модератор</b>
          <small>Только выбранные разделы</small>
        </div>
      </div>
      <label>
        Электронная почта
        <span className="rd-fieldicon">
          <Mail size={17} />
          <input
            autoComplete="off"
            disabled={!!member}
            placeholder="name@example.ru"
            type="email"
            name="email"
            defaultValue={member?.email}
            maxLength={254}
            required
          />
        </span>
      </label>
      <div className="rd-line">
        <h3>Права доступа</h3>
        <small>Выбрано {selected.length} из 4</small>
      </div>
      <div className="rd-toggles">
        {rights.map((key) => {
          const [Icon, detail] = roles[key],
            checked = selected.includes(key);
          return (
            <label className="rd-toggle" key={key}>
              <Icon size={20} />
              <span className="rd-column">
                <b>{grants[key]}</b>
                <small>{detail}</small>
              </span>
              <input
                type="checkbox"
                role="switch"
                aria-label={grants[key]}
                checked={checked}
                onChange={() =>
                  choose(
                    checked
                      ? selected.filter((a) => a !== key)
                      : [...selected, key],
                  )
                }
              />
            </label>
          );
        })}
      </div>
      <small className="rd-hint">
        <LockKeyhole size={16} />
        База пользователей, блокировки, финансы и настройки портала остаются
        доступны только администратору.
      </small>
      {!member && (
        <small>
          Письмо появится в тестовой почте стенда. Ссылка для создания пароля
          действует 24 часа.
        </small>
      )}
      <div className="rd-actions">
        <Button variant="outline" className="rd-outline" onClick={hide}>
          Отмена
        </Button>
        <Button
          className="rd-primary"
          disabled={busy || !selected.length}
          type="submit"
        >
          {member ? <Check size={16} /> : <Send size={16} />}
          {member ? 'Сохранить права' : 'Отправить приглашение'}
        </Button>
      </div>
      {member && (
        <button
          type="button"
          className="rd-outline rd-neg"
          disabled={busy}
          onClick={async () => {
            if (!confirm) {
              ask(true);
              return;
            }
            if (await run({ op: 'revoke', id }, 'Доступ отозван')) hide();
          }}
        >
          {confirm ? 'Подтвердить отзыв доступа' : 'Отозвать доступ'}
        </button>
      )}
    </form>
  );
}
function Calculator() {
  const [amount, loan] = useState(8000000),
    [term, years] = useState(20),
    [rate, interest] = useState(14);
  const i = rate / 1200;
  const payment =
    amount * (i ? i / (1 - (1 + i) ** (-term * 12)) : 1 / (term * 12));
  return (
    <div className="rd-stack">
      {[
        ['Сумма кредита, ₽', amount, loan],
        ['Срок, лет', term, years],
        ['Ставка, %', rate, interest],
      ].map(([label, value, setter]) => (
        <label key={String(label)}>
          {String(label)}
          <input
            type="number"
            min={0}
            value={Number(value)}
            onChange={(e) =>
              (setter as (n: number) => void)(
                Math.max(0, Number(e.target.value)),
              )
            }
          />
        </label>
      ))}
      <p>Примерный платёж в месяц</p>
      <h2>
        {Number.isFinite(payment) && term
          ? currency(Math.round(payment))
          : 'Проверьте срок и сумму'}
      </h2>
      <small>Демонстрационный расчёт без учёта страховки и комиссий.</small>
    </div>
  );
}
function Finder({ view, go, open }: Props) {
  const [query, search] = useState('');
  const items = [
    ...sections(view.me).map((t) => ({
      label: menu[t][0],
      action: () => go(t),
    })),
    ...view.queue.map((row) => ({
      label: row.title + ' · № ' + row.id,
      action: () => go('moderation', row.id),
    })),
    ...view.threads.map((t) => ({
      label: t.name + ' · ' + t.topic,
      action: () => go('chat', t.id),
    })),
    ...(view.owner?.accounts ?? []).map((a) => ({
      label: a.name + ' · ' + a.email,
      action: () => open('account', a.id),
    })),
  ].filter((t) => t.label.toLowerCase().includes(query.trim().toLowerCase()));
  return (
    <div className="rd-stack">
      <SearchBox
        label="Раздел, объявление или имя"
        value={query}
        onChange={search}
      />
      <div>
        {items.map((t) => (
          <button key={t.label} className="rd-item" onClick={t.action}>
            {t.label}
            <ArrowRight size={16} />
          </button>
        ))}
        {!items.length && <Empty>Ничего не найдено</Empty>}
      </div>
    </div>
  );
}
export function Details(props: Props) {
  const { panel, id, view, mail, run, busy, hide, open } = props;
  const [confirm, ask] = useState(false);
  const owner = view.owner;
  function body() {
    if (panel === 'navigation') return <Sidebar desk={props} />;
    if (panel === 'profile')
      return (
        <div className="rd-stack">
          <Avatar size={64} name={view.me.name} />
          <h2>{view.me.name}</h2>
          <p>{view.me.email}</p>
          <b>{roleName(!!owner)}</b>
          {!owner &&
            view.me.rights.map((r) => (
              <span className="rd-row" key={r}>
                <Check size={17} />
                {grants[r]}
              </span>
            ))}
          <small>Тестовая сессия. Действия остаются на локальном стенде.</small>
          <button className="rd-outline" onClick={() => run({ op: 'logout' })}>
            <LogOut size={18} />
            Выйти
          </button>
        </div>
      );
    if (panel === 'search') return <Finder {...props} />;
    if (panel === 'rules')
      return (
        <div className="rd-stack">
          <h2>Размещение объявления</h2>
          <p>
            Показывайте объект без людей, надписей и контактов. Указывайте
            актуальную цену и условия сделки. Для телефона используйте поля
            связи.
          </p>
          {owner && (
            <>
              <p>{owner.settings.review}</p>
              <p>{owner.settings.support}</p>
            </>
          )}
        </div>
      );
    if (panel === 'calculator') return <Calculator />;
    if (panel === 'report') {
      const c = view.complaints.find((a) => a.id === id);
      if (!c) return;
      return (
        <div className="rd-stack">
          <h2>{c.category}</h2>
          <small>{c.object}</small>
          <p>{c.body}</p>
          {c.status === 'open' &&
            (['resolved', 'dismissed'] as const).map((status) => (
              <button
                key={status}
                className={status === 'resolved' ? 'rd-primary' : 'rd-outline'}
                disabled={busy}
                onClick={async () => {
                  if (
                    await run({ op: 'report', id, status }, 'Решение сохранено')
                  )
                    hide();
                }}
              >
                {status === 'resolved'
                  ? 'Отметить рассмотренной'
                  : 'Отклонить жалобу'}
              </button>
            ))}
        </div>
      );
    }
    if (!owner) return null;
    if (panel === 'invite' || panel === 'team')
      return <Permissions {...props} />;
    if (panel === 'loan' || panel === 'payment')
      return <FinanceDetails {...props} panel={panel} />;
    if (panel === 'mail' && mail) {
      const letter =
        'Здравствуйте! Вас пригласили в команду модерации РАУИ. Чтобы приступить к работе, задайте пароль в течение 24 часов.';
      const eml =
        'From: local@raui.test\r\nTo: ' +
        mail.to +
        '\r\nSubject: RAUI invitation\r\nMIME-Version: 1.0\r\nContent-Type: text/plain; charset=utf-8\r\nContent-Transfer-Encoding: 8bit\r\n\r\n' +
        letter +
        '\r\n' +
        mail.link;
      return (
        <div className="rd-stack">
          <span className="rd-row">
            <Mail size={17} />
            {mail.to}
          </span>
          <h2>Приглашение в команду</h2>
          <p>{letter}</p>
          <a
            className="rd-primary"
            href={mail.link}
            target="_blank"
            rel="noreferrer"
          >
            Задать пароль
            <ArrowRight size={17} />
          </a>
          <small>
            В том же браузере вход сменит текущий профиль. Для отдельной сессии
            откройте ссылку в приватном окне.
          </small>
          <a
            className="rd-link"
            href={
              'data:message/rfc822;charset=utf-8,' + encodeURIComponent(eml)
            }
            download="invitation.eml"
          >
            <Download size={16} />
            Скачать письмо
          </a>
        </div>
      );
    }
    if (panel === 'macro') {
      const m = view.macros.find((t) => t.id === id);
      return (
        <form
          className="rd-stack"
          onSubmit={async (e) => {
            e.preventDefault();
            const f = new FormData(e.currentTarget);
            if (
              await run(
                {
                  op: 'macro',
                  id,
                  title: String(f.get('title')),
                  text: String(f.get('text')),
                },
                'Шаблон сохранён',
              )
            )
              hide();
          }}
        >
          <label>
            Название
            <input
              name="title"
              defaultValue={m?.title}
              maxLength={65}
              required
            />
          </label>
          <label>
            Текст ответа
            <textarea
              name="text"
              defaultValue={m?.text}
              rows={7}
              maxLength={1200}
              required
            />
          </label>
          <small>
            В переписке #rules и #calculator открывают правила и калькулятор.
          </small>
          <button className="rd-primary" disabled={busy}>
            Сохранить шаблон
          </button>
        </form>
      );
    }
    if (panel === 'published')
      return (
        <div className="rd-stack">
          <p>Активные объекты тестовых аккаунтов</p>
          {owner.accounts.map((a) =>
            visibleOffers(a).map((item) => (
              <button
                key={a.id + item}
                className="rd-item"
                onClick={() => open('account', a.id)}
              >
                <ReceiptText size={16} />
                <span className="rd-column">
                  {item}
                  <small>{a.name}</small>
                </span>
              </button>
            )),
          )}
        </div>
      );
    const a = owner.accounts.find((a) => a.id === id);
    if (!a) return null;
    return (
      <div className="rd-stack">
        <div className="rd-row">
          <Avatar name={a.name} company={a.company} size={56} />
          <div className="rd-column">
            <h2>{a.name}</h2>
            <small>{a.email}</small>
          </div>
        </div>
        <h3>Объявления в каталоге · {visibleOffers(a).length}</h3>
        {a.banned ? (
          <span className="rd-alert">
            Аккаунт заблокирован. Все объявления скрыты.
          </span>
        ) : (
          visibleOffers(a).map((title) => (
            <div key={title} className="rd-row">
              <Check size={17} />
              {title}
            </div>
          ))
        )}
        <button
          className="rd-outline"
          disabled={busy || a.banned}
          onClick={() =>
            run(
              { op: 'account', id, key: 'pro', enabled: !a.pro },
              a.pro ? 'Статус снят' : 'Статус PRO выдан',
            )
          }
        >
          <Star size={16} />
          {a.pro ? 'Снять статус PRO' : 'Выдать статус PRO'}
        </button>
        {confirm && (
          <p>
            Будут скрыты все объявления пользователя. Снять блокировку сможет
            администратор.
          </p>
        )}
        <button
          className="rd-outline rd-neg"
          disabled={busy}
          onClick={async () => {
            if (!a.banned && !confirm) {
              ask(true);
              return;
            }
            if (
              await run(
                { op: 'account', id, key: 'banned', enabled: !a.banned },
                a.banned ? 'Доступ восстановлен' : 'Аккаунт заблокирован',
              )
            )
              ask(false);
          }}
        >
          <Ban size={16} />
          {a.banned
            ? 'Разблокировать'
            : confirm
              ? 'Заблокировать и скрыть объявления'
              : 'Заблокировать'}
        </button>
      </div>
    );
  }
  return (
    <>
      <button
        className="rd-icon rd-dismiss"
        aria-label="Закрыть"
        onClick={hide}
      >
        <X size={19} />
      </button>
      {body()}
    </>
  );
}
