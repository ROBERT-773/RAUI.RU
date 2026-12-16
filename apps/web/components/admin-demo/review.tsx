import { useState, useRef, useContext } from 'react';
import {
  Check,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  X,
  Maximize2,
  Grid2X2,
  Sparkles,
  MapPin,
  Image as ImageIcon,
  FileText,
  Clock3,
  ArrowLeft,
  ScanFace,
  CheckCircle2,
} from 'lucide-react';
import * as Dialog from '@radix-ui/react-dialog';
import { Button } from '../ui/button';
import { allowedReasons, type Check as Listing, type Desk } from './model';
import { Avatar, Empty, StaffMedia } from './common';

export function Gallery({
  listing,
  url: resolvePhoto,
}: {
  listing: Pick<Listing, 'title' | 'photos'> & { id?: string };
  url?: (id: string) => string;
}) {
  const { photos } = listing;
  const media = useContext(StaffMedia);
  const url = resolvePhoto ?? media.photoUrl;
  const [current, select] = useState(0),
    [mode, show] = useState<'grid' | 'full'>();
  const move = (d: number) =>
    select((i) => (i + d + photos.length) % photos.length);
  const focus = useRef<HTMLButtonElement | null>(null);
  function launch(el: HTMLButtonElement, grid: boolean) {
    focus.current = el;
    show(grid ? 'grid' : 'full');
  }
  const controls = (
    <>
      <button aria-label="Предыдущее фото" onClick={() => move(-1)}>
        <ChevronLeft size={20} />
      </button>
      <button aria-label="Следующее фото" onClick={() => move(1)}>
        <ChevronRight size={20} />
      </button>
    </>
  );
  return (
    <>
      <div className="rd-gallery">
        <div className="rd-hero">
          <button
            className="rd-open-photo"
            aria-label="Посмотреть полный кадр"
            onClick={(e) => launch(e.currentTarget, false)}
          >
            <img
              alt={'Фото объекта ' + (current + 1)}
              src={url(photos[current]!)}
            />
            <span>
              <Maximize2 size={16} />
            </span>
          </button>
          <div className="rd-photo-nav">{controls}</div>
          <span className="rd-photocount">
            {current + 1} / {photos.length}
          </span>
        </div>
        <div className="rd-strip">
          {photos.slice(0, 5).map((src, i) => (
            <button
              key={src}
              className="rd-thumb"
              aria-pressed={i === current}
              onClick={() => select(i)}
              aria-label={'Фото ' + (i + 1)}
            >
              <img alt="" src={url(src)} />
            </button>
          ))}
          <button
            className="rd-all"
            aria-label={'Все фото · ' + photos.length}
            onClick={(e) => launch(e.currentTarget, true)}
          >
            <Grid2X2 size={18} />
            <span>Все {photos.length}</span>
          </button>
        </div>
      </div>
      <Dialog.Root
        open={!!mode}
        onOpenChange={(open) => {
          if (!open) show(undefined);
        }}
      >
        <Dialog.Portal>
          <Dialog.Overlay className="rd-cover" />
          <Dialog.Content
            className={'rd rd-album ' + (mode === 'full' ? 'rd-full' : '')}
            aria-describedby={undefined}
            onCloseAutoFocus={(e) => {
              e.preventDefault();
              focus.current?.focus();
            }}
            onKeyDown={(e) => {
              if (
                mode === 'full' &&
                (e.key === 'ArrowRight' || e.key === 'ArrowLeft')
              ) {
                e.preventDefault();
                move(e.key === 'ArrowLeft' ? -1 : 1);
              }
            }}
          >
            <div className="rd-row">
              {mode === 'full' && (
                <button
                  className="rd-icon"
                  aria-label="К сетке фото"
                  onClick={() => show('grid')}
                >
                  <ArrowLeft size={19} />
                </button>
              )}
              <div>
                <Dialog.Title>
                  {mode === 'grid'
                    ? 'Фотографии объекта'
                    : 'Фото ' + (current + 1) + ' из ' + photos.length}
                </Dialog.Title>
                <small>
                  {listing.title}
                  {listing.id && ' · № ' + listing.id}
                </small>
              </div>
              <div className="rd-spacer" />
              {mode === 'grid' && (
                <span className="rd-badge rd-blue">{photos.length} фото</span>
              )}
              <Dialog.Close className="rd-icon" aria-label="Закрыть галерею">
                <X size={21} />
              </Dialog.Close>
            </div>
            {mode === 'grid' ? (
              <div className="rd-gridphotos">
                {photos.map((src, i) => (
                  <button
                    className="rd-thumb"
                    aria-label={'Открыть фото ' + (i + 1)}
                    key={src}
                    onClick={() => {
                      select(i);
                      show('full');
                    }}
                  >
                    <img src={url(src)} alt="" />
                    <span>{i + 1}</span>
                  </button>
                ))}
              </div>
            ) : (
              <div className="rd-original">
                <img
                  src={url(photos[current]!)}
                  alt={'Полный кадр ' + (current + 1)}
                />
                <div className="rd-photo-nav">{controls}</div>
              </div>
            )}
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </>
  );
}
export function Moderation({ view, target, go, run, busy, open }: Desk) {
  const { queue, me } = view;
  const [filter, setFilter] = useState('all');
  const [rejection, reject] = useState('');
  const rows = queue.filter((row) => filter === 'all' || filter === row.kind);
  const pos = Math.max(
    0,
    rows.findIndex((r) => r.id === target),
  );
  const row = rows[pos];
  const advance = (offset: number) => {
    reject('');
    go('moderation', rows[pos + offset]?.id);
  };
  const decide = async (reason: string) => {
    if (!row) return;
    const success = await run(
      { op: 'decision', id: row.id, reason },
      'Объявление № ' + row.id + (reason ? ' отклонено' : ' одобрено'),
    );
    if (success) {
      reject('');
      go('moderation', (rows[pos + 1] ?? rows[pos - 1])?.id);
    }
  };
  const FlagIcon = row?.kind === 'photo' ? ScanFace : FileText;
  return (
    <>
      <div className="rd-heading">
        <div className="rd-row">
          <h1>{view.owner ? 'Модерация' : 'Проверка объявлений'}</h1>
          <span className="rd-badge rd-red">{queue.length}</span>
        </div>
        {rows.length > 0 && (
          <div className="rd-row rd-pager">
            <span>
              {pos + 1} из {rows.length}
            </span>
            <button
              aria-label="Предыдущее объявление"
              className="rd-icon"
              disabled={pos === 0}
              onClick={() => advance(-1)}
            >
              <ChevronLeft size={18} />
            </button>
            <button
              aria-label="Следующее объявление"
              className="rd-icon"
              disabled={pos >= rows.length - 1}
              onClick={() => advance(1)}
            >
              <ChevronRight size={18} />
            </button>
          </div>
        )}
      </div>
      {me.rights.includes('photo') && me.rights.includes('text') && (
        <div className="rd-tabs">
          {[
            ['all', 'Вся очередь'],
            ['photo', 'Фото'],
            ['text', 'Текст'],
          ].map(([key, title]) => (
            <button
              key={key}
              aria-pressed={filter === key}
              onClick={() => {
                setFilter(key!);
                reject('');
                go('moderation');
              }}
            >
              {title}
              <span>
                {key === 'all'
                  ? queue.length
                  : queue.filter((v) => v.kind === key).length}
              </span>
            </button>
          ))}
        </div>
      )}
      {!row ? (
        <div className="rd-card">
          <Empty>
            <CheckCircle2 size={32} /> Очередь пуста. Все объявления проверены.
          </Empty>
        </div>
      ) : (
        <div className="rd-review">
          <div className="rd-card rd-property">
            <div className="rd-row rd-proptitle">
              <h2>{row.title}</h2>
              <strong>{row.price}</strong>
            </div>
            <div className="rd-row rd-muted rd-address">
              <MapPin size={15} />
              {row.address}
            </div>
            {row.photos.length > 0 && <Gallery listing={row} key={row.id} />}
            {row.description && (
              <div className="rd-description">
                <h3>Описание</h3>
                <p>{row.description}</p>
              </div>
            )}
          </div>
          <div className="rd-stack rd-verdicts">
            <div className="rd-card rd-verdict">
              <div className="rd-row">
                <div className="rd-square rd-violet">
                  <Sparkles size={20} />
                </div>
                <h2>Вердикт ИИ</h2>
              </div>
              <div className="rd-caution">
                <div className="rd-row">
                  <FlagIcon size={20} />
                  <b>{row.reason}</b>
                </div>
                <p>{row.hint}</p>
              </div>
              <div className="rd-line rd-muted">
                <span>Уверенность модели</span>
                <b>{row.confidence}%</b>
              </div>
              <div className="rd-meter">
                <div style={{ width: row.confidence + '%' }} />
              </div>
              <div className="rd-rule" />
              <Button
                className="rd-primary"
                disabled={busy}
                onClick={() => decide('')}
              >
                <Check size={18} />
                Одобрить
              </Button>
              <Button
                variant="outline"
                className="rd-outline rd-neg"
                disabled={busy}
                aria-expanded={rejection === row.id}
                onClick={() => reject(rejection === row.id ? '' : row.id)}
              >
                <X size={17} />
                Отклонить с причиной
                <ChevronDown size={16} />
              </Button>
              {rejection === row.id && (
                <div
                  className="rd-reasons"
                  role="group"
                  aria-label="Причина отклонения"
                >
                  {allowedReasons(row.kind).map((reason) => (
                    <button
                      disabled={busy}
                      key={reason}
                      onClick={() => decide(reason)}
                    >
                      {reason}
                    </button>
                  ))}
                </div>
              )}
              <button className="rd-link" onClick={() => open('rules')}>
                Правила размещения
              </button>
            </div>
            <div className="rd-card rd-stack">
              <div className="rd-line">
                <b>Объявление № {row.id}</b>
                <span className="rd-muted rd-row">
                  <Clock3 size={14} />
                  {row.time}
                </span>
              </div>
              <div className="rd-row">
                <Avatar name={row.author} size={40} />
                <div className="rd-column">
                  <b>{row.author}</b>
                  <small>Риелтор</small>
                </div>
                {view.owner && (
                  <button
                    className="rd-icon"
                    onClick={() => open('account', row.owner)}
                    aria-label="Карточка автора"
                  >
                    <ChevronRight size={19} />
                  </button>
                )}
              </div>
              <div className="rd-muted rd-row">
                {row.kind === 'photo' ? (
                  <ImageIcon size={16} />
                ) : (
                  <FileText size={16} />
                )}
                Проверка {row.kind === 'photo' ? 'фотографий' : 'текста'}
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
