import { useEffect, useRef, useState } from 'react';
import {
  CarFront,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Clock3,
  FileText,
  Image as ImageIcon,
  MapPin,
  ShieldCheck,
  Sparkles,
  X,
  ListChecks,
  CheckCircle2,
} from 'lucide-react';
import { api, ApiError } from '../../lib/client';
import { cabinetDate } from '../../lib/cabinet-format';
import { Button } from '../ui/button';
import { Gallery } from './review';
import { Empty } from './common';
import { allowedReasons, reasons } from './model';
import { reviewTitle, type StaffCase } from './staff-sections';
import ListingExternalMediaLinks from '../listing-external-media-links';
import type { ListingExternalMedia } from '../../lib/listing-external-media';
const flags = {
  person: 'Человек на фото',
  person_in_photo: 'Человек на фото',
  person_detected: 'Человек на фото',
  face_detected: 'Лицо на фото',
  contacts_in_description: 'Контакты в описании',
  contact_details: 'Контакты в описании',
  duplicate_candidate: 'Возможный дубль',
  invalid_listing_text: 'Текст нарушает правила размещения',
  prohibited_content: 'Запрещённое содержание',
  missing_title: 'Проверьте заголовок',
  invalid_price: 'Проверьте цену',
  advance_payment_before_viewing: 'Запрос предоплаты до просмотра',
  external_identity_collection: 'Запрос документов на стороннем сайте',
};
type Finding = {
  code: keyof typeof flags;
  confidence: number;
  severity: 'review' | 'block';
};
function Verdict({ findings }: { findings: Finding[] }) {
  return (
    <section
      className="rd-card rd-verdict rd-ai-verdict"
      aria-label="Вердикт ИИ"
    >
      <div className="rd-row">
        <div className="rd-square rd-violet">
          <Sparkles size={20} />
        </div>
        <h2>Вердикт ИИ</h2>
      </div>
      {findings.map(({ code, confidence, severity }, index) => {
        const percent = Math.round(confidence * 100);
        const rule = [
          'invalid_listing_text',
          'prohibited_content',
          'missing_title',
          'invalid_price',
          'advance_payment_before_viewing',
          'external_identity_collection',
        ].includes(code);
        return (
          <div key={code + index} className="rd-finding">
            <div className="rd-caution">
              <div className="rd-row">
                {[
                  'person',
                  'person_detected',
                  'person_in_photo',
                  'face_detected',
                ].includes(code) ? (
                  <ImageIcon size={18} />
                ) : (
                  <ListChecks size={18} />
                )}
                <b>{flags[code]}</b>
              </div>
              <p>
                {severity === 'block'
                  ? 'Нарушение правил размещения'
                  : 'Требуется проверка модератора'}
              </p>
            </div>
            <div className="rd-line rd-muted">
              <span>{rule ? 'Оценка правила' : 'Уверенность модели'}</span>
              <b>{percent}%</b>
            </div>
            <div className="rd-meter" aria-hidden="true">
              <div style={{ width: percent + '%' }} />
            </div>
          </div>
        );
      })}
    </section>
  );
}
type Materials = {
  findings?: Finding[];
  caseId: string;
  listingVersion: number;
  canDecide: boolean;
  complaints?: string[] | null;
  activeEdit?: boolean;
  reviewScope?: StaffCase['reviewScope'];
  listing: {
    id: string;
    title: string;
    description: string;
    price?: number;
    deal_type?: string;
    version: number;
    externalMedia?: ListingExternalMedia;
  };
  property: { address: string };
  media: {
    id: string;
    state: string;
    kind: string;
    vehicleConfidence?: number;
  }[];
};
const time = new Intl.DateTimeFormat('ru-RU', {
  hour: '2-digit',
  minute: '2-digit',
  timeZone: 'Europe/Moscow',
});
const price = new Intl.NumberFormat('ru-RU');
const endpoint = 'v1/admin/moderation/';
export function StaffReview({
  initial,
  rows,
  admin,
  refresh,
  restricted,
}: {
  initial: string;
  rows: StaffCase[];
  admin: boolean;
  refresh: (note?: string) => Promise<void>;
  restricted: () => void;
}) {
  const [id, select] = useState(initial);
  const index = Math.max(
    0,
    rows.findIndex((x) => x.id === id),
  );
  const row = rows[index];
  const [busy, working] = useState(false);
  const prev = () => {
    if (index) select(rows[index - 1]!.id);
  };
  const next = () => {
    if (index + 1 < rows.length) select(rows[index + 1]!.id);
  };
  return (
    <>
      <div className="rd-heading rd-staff-heading">
        <div className="rd-row">
          <h1>{admin ? 'Модерация' : 'Рабочий стол модератора'}</h1>
        </div>
        {row && (
          <div className="rd-row rd-pager">
            <span>
              {index + 1} из {rows.length}
            </span>
            <button
              className="rd-icon"
              aria-label="Предыдущее объявление"
              onClick={prev}
              disabled={!index || busy}
            >
              <ChevronLeft size={17} />
            </button>
            <button
              className="rd-icon"
              aria-label="Следующее объявление"
              onClick={next}
              disabled={index >= rows.length - 1 || busy}
            >
              <ChevronRight size={17} />
            </button>
          </div>
        )}
      </div>
      {!row ? (
        <div className="rd-card">
          <Empty>
            <CheckCircle2 size={32} />В очереди пока нет объявлений
          </Empty>
        </div>
      ) : (
        <Material
          key={[row.id, row.listing_version, row.reviewScope].join('-')}
          row={row}
          refresh={refresh}
          restricted={restricted}
          busy={busy}
          working={working}
        />
      )}
      {rows.length > 1 && (
        <section className="rd-card rd-staff-queue">
          <div className="rd-row">
            <ListChecks size={19} />
            <h2>Очередь проверки</h2>
            <span className="rd-badge rd-blue">{rows.length}</span>
          </div>
          <div className="rd-scroll">
            {rows.map((entry, i) => (
              <button
                type="button"
                className="rd-item"
                key={entry.id}
                data-case-id={entry.id}
                disabled={busy}
                aria-current={row?.id === entry.id ? 'true' : undefined}
                onClick={() => {
                  select(entry.id);
                  window.scrollTo(0, 0);
                }}
              >
                <span>№ {i + 1}</span>
                <b>
                  {reviewTitle(entry.reviewScope, entry.title, entry.address)}
                </b>
                <span className="rd-spacer" />
                <small>
                  <time
                    dateTime={entry.created_at}
                    title={cabinetDate(entry.created_at)}
                  >
                    {time.format(new Date(entry.created_at))} МСК
                  </time>
                </small>
                <ChevronRight size={16} />
              </button>
            ))}
          </div>
        </section>
      )}
    </>
  );
}
function Material({
  row,
  busy,
  working,
  refresh,
  restricted,
}: {
  row: StaffCase;
  busy: boolean;
  working: (value: boolean) => void;
  refresh: (note?: string) => Promise<void>;
  restricted: () => void;
}) {
  const [data, setData] = useState<Materials>();
  const [reject, setReject] = useState(false);
  const [error, setError] = useState('');
  const [attempt, retry] = useState(0);
  const key = useRef<{ reason: string; id: string } | null>(null);
  const { id, listing_version: version } = row;
  useEffect(() => {
    let active = true;
    api<Materials>(endpoint + id + '/materials')
      .then((m) => {
        if (!active) return;
        if (
          m.caseId !== id ||
          m.listingVersion !== version ||
          m.listing.version !== version
        ) {
          void refresh();
          return;
        }
        setData(m);
      })
      .catch((e: unknown) => {
        if (!active) return;
        if (e instanceof ApiError && [401, 403].includes(e.status)) {
          restricted();
          return;
        }
        setError('Не удалось открыть материалы. Обновите очередь.');
      });
    return () => {
      active = false;
    };
  }, [row, id, version, attempt, refresh, restricted]);
  const decide = async (reason: string) => {
    if (busy || !data?.canDecide) return;
    working(true);
    setError('');
    if (key.current?.reason !== reason)
      key.current = { reason, id: crypto.randomUUID() };
    try {
      const result = await api<{ waitingFor?: string }>(
        endpoint + id + '/decision',
        'POST',
        {
          decision: reason ? 'reject' : 'approve',
          reason: reason || 'Материалы соответствуют правилам размещения.',
        },
        { idempotencyKey: key.current.id, requireSession: true },
      );
      await refresh(
        reason
          ? 'Объявление отклонено'
          : result.waitingFor
            ? 'Проверка завершена. Осталась вторая часть.'
            : 'Проверка завершена',
      );
    } catch (e) {
      if (e instanceof ApiError && [401, 403].includes(e.status)) restricted();
      else if (e instanceof ApiError && [404, 409].includes(e.status))
        await refresh('Материалы изменились. Очередь обновлена.');
      else setError('Не удалось сохранить решение. Повторите попытку.');
    } finally {
      working(false);
    }
  };
  if (!data)
    return (
      <div className="rd-card">
        {error ? (
          <>
            <p role="alert">{error}</p>
            <button
              className="rd-link"
              onClick={() => {
                setError('');
                retry((n) => n + 1);
              }}
            >
              Повторить
            </button>
          </>
        ) : (
          <p role="status">Загружаем материалы…</p>
        )}
      </div>
    );
  const { listing, property, media } = data;
  const reviewScope = data.reviewScope ?? row.reviewScope;
  const allowText = reviewScope !== 'photo';
  const readyPhotos = media.filter(
    (m) => m.kind === 'photo' && m.state === 'ready',
  );
  const photos = readyPhotos.map((m) => m.id);
  const vehicleHints = readyPhotos.flatMap(({ vehicleConfidence: score }, i) =>
    typeof score === 'number' && score >= 0.5 && score <= 1
      ? [`№${i + 1} (${Math.round(score * 100)}%)`]
      : [],
  );
  const title = reviewTitle(reviewScope, listing.title);
  const scope =
    reviewScope === 'text'
      ? 'Текст объявления'
      : reviewScope === 'photo'
        ? 'Фотографии'
        : 'Фото и описание';
  const choices =
    reviewScope === 'text' || reviewScope === 'photo'
      ? allowedReasons(reviewScope)
      : reasons;
  const suffix =
    listing.deal_type === 'long_rent'
      ? ' / мес.'
      : listing.deal_type === 'short_rent'
        ? ' / сутки'
        : '';
  return (
    <div className="rd-review" data-case-id={data.caseId}>
      <div className="rd-card rd-property">
        <div className="rd-row rd-proptitle">
          <h2>{title}</h2>
          {allowText && listing.price != null && (
            <strong>
              {price.format(listing.price)} ₽{suffix}
            </strong>
          )}
        </div>
        {allowText && property.address && (
          <div className="rd-row rd-muted rd-address">
            <MapPin size={15} />
            {property.address}
          </div>
        )}
        {reviewScope !== 'text' && photos.length > 0 && (
          <Gallery
            listing={{ title, photos }}
            url={(photo) =>
              '/api/' + endpoint + id + '/media/' + photo + '/small'
            }
          />
        )}
        {reviewScope !== 'text' && vehicleHints.length > 0 && (
          <div
            className="rd-row rd-muted"
            role="note"
            aria-label="Подсказка к фотографиям"
          >
            <CarFront size={18} aria-hidden="true" />
            <span>
              Возможен автомобиль на фото {vehicleHints.join(', ')}. Автомобили
              в кадре разрешены.
            </span>
          </div>
        )}
        {allowText && listing.description && (
          <div className="rd-description">
            <h3>Описание</h3>
            <p>{listing.description}</p>
          </div>
        )}
        {allowText && listing.externalMedia && (
          <ListingExternalMediaLinks media={listing.externalMedia} />
        )}
        {allowText &&
          data.complaints?.map((message, i) => (
            <div className="rd-caution" key={i}>
              <b>Жалоба</b>
              <p>{message}</p>
            </div>
          ))}
      </div>
      <div className="rd-stack rd-verdicts">
        {!!data.findings?.length && <Verdict findings={data.findings} />}
        <section className="rd-card rd-verdict">
          <div className="rd-row">
            <div className="rd-square rd-blue">
              <ShieldCheck size={20} />
            </div>
            <h2>Проверка объявления</h2>
          </div>
          <div className="rd-staff-scope">
            <span className="rd-badge rd-blue">{scope}</span>
            <div className="rd-row rd-muted">
              <Clock3 size={15} />
              <time dateTime={row.created_at}>
                {cabinetDate(row.created_at)}
              </time>
            </div>
          </div>
          {reviewScope !== 'text' && (
            <div className="rd-line rd-list-check">
              <ImageIcon size={17} />
              <span>Фотографии</span>
              <b>{photos.length}</b>
            </div>
          )}
          {reviewScope !== 'photo' && (
            <div className="rd-line rd-list-check">
              <FileText size={17} />
              <span>Описание</span>
              <b>{listing.description?.length ?? 0} симв.</b>
            </div>
          )}
          {((allowText && row.reason) ||
            data.activeEdit ||
            row.complaint_review) && (
            <div className="rd-caution">
              <b>
                {row.complaint_review
                  ? 'Жалоба на публикацию'
                  : data.activeEdit
                    ? 'Изменение объявления'
                    : 'Причина проверки'}
              </b>
              {allowText && row.reason && <p>{row.reason}</p>}
            </div>
          )}
          {media.some((m) => m.state !== 'ready') && (
            <p role="status">Часть фотографий ещё обрабатывается.</p>
          )}
          <div className="rd-rule" />
          {data.canDecide ? (
            <>
              <Button
                className="rd-primary"
                disabled={busy || media.some((m) => m.state !== 'ready')}
                onClick={() => decide('')}
              >
                <Check size={18} />
                {reviewScope === 'photo'
                  ? 'Одобрить фото'
                  : reviewScope === 'text'
                    ? 'Одобрить текст'
                    : 'Одобрить'}
              </Button>
              <Button
                variant="outline"
                className="rd-outline rd-neg"
                disabled={busy}
                aria-expanded={reject}
                onClick={() => setReject(!reject)}
              >
                <X size={17} />
                Отклонить с причиной
                <ChevronDown size={16} />
              </Button>
              {reject && (
                <div
                  className="rd-reasons"
                  role="group"
                  aria-label="Причина отклонения"
                >
                  {choices.map((reason) => (
                    <button
                      type="button"
                      key={reason}
                      onClick={() => decide(reason)}
                      disabled={busy}
                    >
                      {reason}
                    </button>
                  ))}
                </div>
              )}
            </>
          ) : (
            <small>
              Вы можете просматривать материалы без принятия решений.
            </small>
          )}
          {error && <p role="alert">{error}</p>}
          <a
            className="rd-link"
            href="/support/placement-rules"
            target="_blank"
            rel="noreferrer"
          >
            Правила размещения
          </a>
        </section>
        <div className="rd-card rd-line">
          <b>Объявление</b>
          <span className="rd-badge">Версия {version}</span>
        </div>
      </div>
    </div>
  );
}
