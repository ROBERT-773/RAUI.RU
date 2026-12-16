import { useContext, useEffect, useId, useRef, useState } from 'react';
import {
  Ban,
  CheckCheck,
  ChevronRight,
  CircleCheck,
  EyeOff,
  Flag,
  Image as ImageIcon,
  MapPin,
  X,
} from 'lucide-react';
import { Empty, StaffMode } from './common';
import { photoUrl, type Complaint, type Desk } from './model';

const filters = ['Все', 'Новые', 'Рассмотренные'] as const;
type Filter = (typeof filters)[number];
const matches = (c: Complaint, filter: Filter) =>
  filter === 'Все' ||
  (filter === 'Новые' ? c.status === 'open' : c.status !== 'open');

function Status({ report }: { report: Complaint }) {
  const active = report.status === 'open';
  const dismissed = report.status === 'dismissed';
  return (
    <span
      className={
        'rd-badge ' + (active ? 'rd-gold' : dismissed ? '' : 'rd-green')
      }
    >
      {active ? 'Новая' : dismissed ? 'Отклонена' : 'Рассмотрена'}
    </span>
  );
}

function Preview({ report }: { report: Complaint }) {
  const staff = useContext(StaffMode);
  return report.photo ? (
    <img
      className="rd-report-image"
      src={staff ? report.photo : photoUrl(report.photo)}
      alt=""
    />
  ) : (
    <span className="rd-report-image rd-noimage" aria-label="Фото недоступно">
      <ImageIcon size={20} aria-hidden />
    </span>
  );
}

export function Reports({ view, open }: Desk) {
  const [filter, select] = useState<Filter>('Все');
  const reports = view.complaints;
  const rows = reports.filter((c) => matches(c, filter));
  return (
    <>
      <div className="rd-heading">
        <h1>Жалобы</h1>
      </div>
      <div
        className="rd-tabs rd-report-tabs"
        role="group"
        aria-label="Статус жалобы"
      >
        {filters.map((key) => (
          <button
            key={key}
            aria-pressed={key === filter}
            onClick={() => select(key)}
          >
            {key}
            <span>{reports.filter((c) => matches(c, key)).length}</span>
          </button>
        ))}
      </div>
      <section className="rd-card rd-reports" aria-label="Список жалоб">
        <div className="rd-report-head" aria-hidden="true">
          <span>Жалоба и объект</span>
          <span>Заявитель</span>
          <span>Автор объявления</span>
          <span>Получена</span>
          <span>Статус</span>
        </div>
        {rows.map((report) => {
          const [date, time] = report.date.split(', ');
          return (
            <button
              key={report.id}
              className="rd-report"
              onClick={() => open('report', report.id)}
            >
              <span className="rd-report-main">
                <Preview report={report} />
                <span className="rd-column">
                  <b>{report.category}</b>
                  <small>{report.object}</small>
                </span>
              </span>
              <span className="rd-reporter">
                <small>Заявитель</small>
                {report.reporter}
              </span>
              <span className="rd-reported">
                <small>Автор</small>
                {report.author}
              </span>
              <span className="rd-report-time">
                {date}
                <small>{time}</small>
              </span>
              <Status report={report} />
              <ChevronRight className="rd-report-next" size={17} aria-hidden />
            </button>
          );
        })}
        {!rows.length && (
          <Empty>
            <CheckCheck size={24} />
            {filter === 'Новые' ? 'Новых жалоб нет' : 'Жалоб нет'}
          </Empty>
        )}
      </section>
    </>
  );
}

type Decision = 'withdraw' | 'ban' | 'dismissed' | 'resolved';
const success: Record<Decision, string> = {
  withdraw: 'Объявление снято',
  ban: 'Автор заблокирован',
  dismissed: 'Жалоба отклонена',
  resolved: 'Жалоба рассмотрена',
};

export function ReportDetails({
  view,
  id,
  run,
  busy,
  hide,
}: Desk & { id: string; hide: () => void }) {
  const [confirm, ask] = useState<'withdraw' | 'ban'>();
  const staff = useContext(StaffMode);
  const [reply, setReply] = useState('');
  const [failure, setFailure] = useState('');
  const hint = useId();
  const submit = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (failure) submit.current?.scrollIntoView?.({ block: 'nearest' });
  }, [failure]);
  const report = view.complaints.find((c) => c.id === id);
  if (!report) return <Empty>Жалоба недоступна</Empty>;
  const admin = Boolean(view.owner);
  const close = async (status: Decision) => {
    if (await run({ op: 'report', id, status }, success[status])) hide();
  };
  const ban = confirm === 'ban';
  const done = report.status !== 'open';
  return (
    <div className="rd-report-detail">
      <div className="rd-line rd-report-meta">
        <span>
          {!staff && '№ ' + report.id + ' · '}
          {report.date}
        </span>
        <Status report={report} />
      </div>
      <div className="rd-report-title">
        <Flag size={17} aria-hidden />
        <h2>{report.category}</h2>
      </div>
      <div className="rd-report-quote">
        <div className="rd-line">
          <b>{report.reporter}</b>
          <small>Заявитель</small>
        </div>
        <p>{report.body}</p>
      </div>
      <div className="rd-line rd-report-object">
        <h3>{staff && report.listingId ? 'Объявление' : report.object}</h3>
        {(report.removed || report.banned) && (
          <span className="rd-badge rd-red">
            {report.removed ? 'Снято' : 'Скрыто'}
          </span>
        )}
      </div>
      <div className="rd-object-preview">
        {report.photo && <Preview report={report} />}
        <div className="rd-object-data">
          <div className="rd-line">
            <b>{report.title}</b>
            <strong>{report.price}</strong>
          </div>
          {report.address && (
            <span>
              <MapPin size={14} aria-hidden />
              {report.address}
            </span>
          )}
          <div className="rd-line">
            <small>Автор объявления</small>
            <b>{report.author}</b>
          </div>
        </div>
      </div>
      {staff && !done ? (
        <form
          className="rd-staff-answer"
          onSubmit={async (e) => {
            e.preventDefault();
            const text = reply.trim();
            if (!text || busy) return;
            setFailure('');
            const result = await run(
              { op: 'reply', id, text },
              'Ответ сохранён. Жалоба закрыта.',
            );
            if (result && !result.error) hide();
            else
              setFailure(
                result?.error ||
                  'Не удалось отправить ответ. Попробуйте ещё раз.',
              );
          }}
        >
          <label>
            <span>
              Ответ заявителю{' '}
              <span className="rd-required" aria-hidden="true">
                *
              </span>
            </span>
            <textarea
              value={reply}
              placeholder="Объясните решение по жалобе"
              aria-describedby={hint}
              onChange={(e) => {
                setReply(e.target.value);
                setFailure('');
              }}
              maxLength={2000}
              readOnly={busy}
              required
            />
          </label>
          <p id={hint}>
            После отправки жалоба закроется. Объявление останется без изменений.
          </p>
          {failure && <p role="alert">{failure}</p>}
          <button
            ref={submit}
            type="submit"
            className="rd-primary"
            disabled={busy || !reply.trim()}
            aria-busy={busy}
          >
            {busy ? 'Отправляем…' : 'Ответить и закрыть жалобу'}
          </button>
        </form>
      ) : done ? (
        <>
          {staff && report.reply && (
            <div className="rd-report-quote">
              {failure && <p role="alert">{failure}</p>}
              <b>Ответ заявителю</b>
              <p>{report.reply}</p>
            </div>
          )}
          <div className="rd-report-outcome">
            <CircleCheck size={18} />
            {
              success[
                report.resolution ??
                  (report.status === 'dismissed' ? 'dismissed' : 'resolved')
              ]
            }
          </div>
        </>
      ) : admin && confirm ? (
        <div
          className="rd-stack rd-confirm-report"
          role="group"
          aria-label="Подтверждение решения"
        >
          <b>
            {ban ? 'Заблокировать автора?' : 'Снять объявление с публикации?'}
          </b>
          <p>
            {ban
              ? 'Все объявления автора «' +
                report.author +
                '» будут скрыты. Доступ можно вернуть в разделе «Пользователи».'
              : 'Из каталога исчезнет только объявление №' +
                report.listingId +
                '. Другие публикации автора останутся доступны.'}
          </p>
          <div className="rd-row">
            <button
              type="button"
              className="rd-outline"
              disabled={busy}
              onClick={() => ask(undefined)}
            >
              Отмена
            </button>
            <button
              type="button"
              className="rd-primary"
              disabled={busy}
              onClick={() => close(confirm)}
            >
              {ban ? 'Подтвердить блокировку' : 'Подтвердить снятие'}
            </button>
          </div>
        </div>
      ) : (
        <div className="rd-report-decisions">
          <button
            className="rd-outline"
            disabled={busy}
            onClick={() => close('dismissed')}
          >
            <X size={17} />
            Отклонить жалобу
          </button>
          {admin && (
            <>
              <button
                className="rd-outline rd-withdraw"
                disabled={busy || report.removed}
                onClick={() => ask('withdraw')}
              >
                <EyeOff size={17} />
                Снять объявление
              </button>
              <button
                className="rd-outline rd-neg"
                disabled={busy || report.banned}
                onClick={() => ask('ban')}
              >
                <Ban size={17} />
                Заблокировать автора
              </button>
            </>
          )}
          <button
            className={admin ? 'rd-link rd-report-resolve' : 'rd-primary'}
            disabled={busy}
            onClick={() => close('resolved')}
          >
            <CheckCheck size={17} />
            Отметить рассмотренной
          </button>
        </div>
      )}
    </div>
  );
}
