import Image from 'next/image';
import { useRef, useState } from 'react';
import LocalThumbnail from './listing-upload-thumbnail';
import ListingUploadControl from './listing-upload-controls';
import styles from './listing-author-media.module.css';
import {
  hasReadyPreview,
  readyListingPhotos,
  type ListingFile as Media,
} from '../lib/listing-photo-order';

function ActionIcon({ kind }: { kind: 'cover' | 'remove' | 'left' | 'right' }) {
  const paths = {
    cover:
      'm12 3 2.8 5.7 6.3.9-4.6 4.5 1.1 6.3-5.6-3-5.6 3 1.1-6.3L3 9.6l6.2-.9Z',
    remove: 'M6 6l12 12M18 6 6 18',
    left: 'M4 5v6h6M4 11a8 8 0 1 1 1.5 7',
    right: 'M20 5v6h-6m6 0a8 8 0 1 0-1.5 7',
  };
  return (
    <svg
      aria-hidden="true"
      focusable="false"
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d={paths[kind]} />
    </svg>
  );
}

function ReadyThumbnail({
  item,
  name,
  privatePreview,
  previewRotation,
}: {
  item: Media;
  name: string;
  privatePreview?: string | undefined;
  previewRotation?: number | undefined;
}) {
  const [failed, setFailed] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const viewer = useRef<HTMLDialogElement>(null);
  const orientation = item.rotation ? '?rotation=' + item.rotation : '';
  const src = privatePreview ?? '/api/v1/media/' + item.id + '/';
  const rotation =
    (previewRotation ?? item.rotation ?? 0) - (item.rotation ?? 0);
  const style = rotation ? { transform: `rotate(${rotation}deg)` } : undefined;
  if (failed)
    return <span className={styles.status}>Миниатюра недоступна</span>;
  return (
    <>
      <button
        type="button"
        className={styles.openPreview}
        aria-label={'Увеличить «' + name + '»'}
        aria-haspopup="dialog"
        onClick={() => {
          setExpanded(true);
          viewer.current?.showModal();
        }}
      >
        <Image
          unoptimized
          className={styles.preview}
          src={src + 'small' + orientation}
          width={96}
          height={72}
          style={style}
          onError={() => setFailed(true)}
          alt={
            item.kind === 'floor_plan'
              ? 'Планировка объекта'
              : 'Фотография объекта'
          }
        />
      </button>
      <dialog
        ref={viewer}
        className={styles.viewer}
        aria-label={name}
        onClose={() => setExpanded(false)}
        onClick={(event) => {
          if (event.target === event.currentTarget) viewer.current?.close();
        }}
      >
        <div className={styles.viewerBody}>
          <button
            type="button"
            className={styles.viewerClose}
            onClick={() => viewer.current?.close()}
          >
            <ActionIcon kind="remove" />
            Закрыть
          </button>
          {expanded && (
            <Image
              unoptimized
              width={1200}
              height={900}
              style={style}
              alt={name}
              src={
                src +
                (item.variants && !item.variants.large ? 'small' : 'large') +
                orientation
              }
            />
          )}
        </div>
      </dialog>
    </>
  );
}
export default function ListingMediaGallery({
  media,
  photoCount,
  refreshNeeded,
  editable,
  removalDisabled,
  onRemove,
  onAddPhotos,
  onOrder,
  onRotate,
  localFiles = {},
  privatePreviews,
  previewRotations,
}: {
  media: Media[];
  localFiles?: Record<string, File>;
  photoCount: number;
  refreshNeeded: boolean;
  editable: boolean;
  removalDisabled: boolean;
  onAddPhotos?: (files: File[]) => void;
  onRemove: (item: Media) => void;
  onOrder?: (ids: string[]) => void;
  onRotate?: (item: Media, rotation: number) => void;
  privatePreviews?: Record<string, string> | undefined;
  previewRotations?: Record<string, number> | undefined;
}) {
  const start = useRef<{
    id: string;
    pointer: number;
    x: number;
    y: number;
  } | null>(null);
  const moved = useRef(false);
  const [targetId, setTargetId] = useState<string | null>(null);
  const photographs = media.filter((item) => item.kind === 'photo');
  const photoIds = readyListingPhotos(media).map((item) => item.id);
  const readyCount = photoIds.length;
  function move(from: number, to: number) {
    const ids = [...photoIds];
    const [moved] = ids.splice(from, 1);
    if (!moved || to < 0 || to > ids.length || from === to) return;
    ids.splice(to, 0, moved);
    onOrder?.(ids);
  }
  const failedCount = photographs.filter(
    (item) => item.state === 'failed',
  ).length;
  const processingCount = photographs.filter((item) =>
    ['queued', 'pending', 'processing'].includes(item.state),
  ).length;
  let photos = 0;
  let plans = 0;
  return (
    <section aria-label="Файлы объявления">
      <h3>Фотографии</h3>
      <p>Загружено фотографий: {photoCount} из 21.</p>
      <p>
        Планировок: {media.filter((item) => item.kind === 'floor_plan').length}.
      </p>
      <p aria-live="polite">
        Готовые фото: {readyCount}.
        {readyCount < 5 && (
          <> До пяти готовых фото для модерации осталось: {5 - readyCount}.</>
        )}
        {processingCount > 0 && (
          <> В очереди или обработке: {processingCount}.</>
        )}
        {failedCount > 0 && <> С ошибкой: {failedCount}.</>}
      </p>
      {refreshNeeded && (
        <p role="status">Список файлов не обновился. Проверяем его повторно.</p>
      )}
      {(media.length > 0 || (editable && onAddPhotos)) && (
        <ul className={styles.gallery}>
          {media.map((item) => {
            const plan = item.kind === 'floor_plan';
            const ready = item.state === 'ready';
            const preview = hasReadyPreview(item);
            const position = photoIds.indexOf(item.id);
            const failed = item.state === 'failed';
            const number = plan ? ++plans : ++photos;
            const removeLabel = plan
              ? 'Удалить планировку'
              : failed
                ? 'Удалить фото с ошибкой'
                : 'Удалить фото';
            const name =
              localFiles[item.id]?.name ??
              (plan ? 'Планировка ' : 'Фотография ') + number;
            const status = ready
              ? 'Готово'
              : failed
                ? plan
                  ? 'Ошибка обработки планировки'
                  : 'Ошибка обработки фотографии'
                : item.state === 'processing'
                  ? plan
                    ? 'Планировка обрабатывается'
                    : 'Фотография обрабатывается'
                  : item.state === 'queued' || item.state === 'pending'
                    ? 'Принято сервером · В очереди на обработку'
                    : 'Принято сервером · Уточняем состояние';
            return (
              <li
                key={item.id}
                className={styles.tile}
                data-pos={position >= 0 ? position : undefined}
                data-drop-target={targetId === item.id || undefined}
              >
                <div
                  className={styles.imageBox}
                  data-movable={
                    (editable &&
                      !!onOrder &&
                      !removalDisabled &&
                      position >= 0 &&
                      readyCount > 1) ||
                    undefined
                  }
                  onDragStart={(e) => {
                    if (e.currentTarget.dataset.movable) e.preventDefault();
                  }}
                  onPointerDown={(e) => {
                    if (!e.isPrimary || e.button !== 0) return;
                    moved.current = false;
                    if (
                      !e.currentTarget.dataset.movable ||
                      (e.target as Element).closest(
                        'select,dialog,button:not([aria-haspopup=dialog])',
                      )
                    )
                      return;
                    start.current = {
                      id: item.id,
                      pointer: e.pointerId,
                      x: e.clientX,
                      y: e.clientY,
                    };
                    (e.target as Element).setPointerCapture(e.pointerId);
                  }}
                  onPointerMove={(e) => {
                    const s = start.current;
                    if (!s || s.pointer !== e.pointerId) return;
                    if (Math.hypot(e.clientX - s.x, e.clientY - s.y) > 5)
                      moved.current = true;
                    if (moved.current) {
                      const tile = document
                        .elementFromPoint(e.clientX, e.clientY)
                        ?.closest<HTMLElement>('[data-pos]');
                      setTargetId(
                        tile &&
                          tile.closest('ul') === e.currentTarget.closest('ul')
                          ? (photoIds[Number(tile.dataset.pos)] ?? null)
                          : null,
                      );
                    }
                  }}
                  onPointerUp={(e) => {
                    const s = start.current;
                    if (!s || s.pointer !== e.pointerId) return;
                    start.current = null;
                    setTargetId(null);
                    const tile = document
                      .elementFromPoint(e.clientX, e.clientY)
                      ?.closest<HTMLElement>('[data-pos]');
                    const from = photoIds.indexOf(s.id);
                    if (
                      moved.current &&
                      editable &&
                      !removalDisabled &&
                      from >= 0 &&
                      tile &&
                      tile.closest('ul') === e.currentTarget.closest('ul')
                    )
                      move(from, Number(tile.dataset.pos));
                  }}
                  onLostPointerCapture={() => {
                    start.current = null;
                    setTargetId(null);
                  }}
                  onClickCapture={(e) => {
                    if (moved.current) {
                      moved.current = false;
                      e.preventDefault();
                      e.stopPropagation();
                    }
                  }}
                >
                  {preview ? (
                    <ReadyThumbnail
                      item={item}
                      name={name}
                      privatePreview={privatePreviews?.[item.id]}
                      previewRotation={previewRotations?.[item.id]}
                    />
                  ) : (
                    <LocalThumbnail file={localFiles[item.id]} />
                  )}
                  {position >= 0 &&
                    (editable && onOrder && readyCount > 1 ? (
                      <select
                        className={styles.rank}
                        aria-label={'Позиция — ' + name}
                        value={position + 1}
                        disabled={removalDisabled}
                        onChange={(event) =>
                          move(position, Number(event.target.value) - 1)
                        }
                      >
                        {photoIds.map((id, index) => (
                          <option key={id} value={index + 1}>
                            {index + 1}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <span className={styles.rank}>{position + 1}</span>
                    ))}
                  {position === 0 && (
                    <span className={styles.mainPhoto}>Обложка</span>
                  )}
                  {editable &&
                    position >= 0 &&
                    onRotate &&
                    [-90, 90].map((step) => {
                      const label =
                        step < 0 ? 'Повернуть влево' : 'Повернуть вправо';
                      return (
                        <button
                          key={step}
                          type="button"
                          className={
                            step < 0 ? styles.rotateLeft : styles.rotateRight
                          }
                          aria-label={label}
                          title={label}
                          disabled={removalDisabled}
                          onClick={() =>
                            onRotate(
                              item,
                              ((previewRotations?.[item.id] ??
                                item.rotation ??
                                0) +
                                step +
                                360) %
                                360,
                            )
                          }
                        >
                          <ActionIcon kind={step < 0 ? 'left' : 'right'} />
                        </button>
                      );
                    })}
                  {editable && onOrder && position > 0 && (
                    <button
                      type="button"
                      className={styles.coverAction}
                      aria-label="Сделать обложкой"
                      title="Сделать обложкой"
                      disabled={removalDisabled}
                      onClick={() => move(position, 0)}
                    >
                      <ActionIcon kind="cover" />
                    </button>
                  )}
                  {editable &&
                    (plan || item.kind === 'photo') &&
                    (ready || failed || privatePreviews?.[item.id]) && (
                      <button
                        type="button"
                        className={styles.removeAction}
                        aria-label={removeLabel}
                        title={removeLabel}
                        disabled={removalDisabled}
                        onClick={() => {
                          if (
                            window.confirm(
                              localFiles[item.id]
                                ? `Удалить ${plan ? 'планировку' : 'фото'} ${number} «${name}» из объявления?`
                                : `Удалить «${name}» из объявления?`,
                            )
                          )
                            onRemove(item);
                        }}
                      >
                        <ActionIcon kind="remove" />
                      </button>
                    )}
                </div>
                {localFiles[item.id] && <small>{name}</small>}
                <span className={styles.status}>
                  {ready && !preview ? 'Изображение недоступно' : status}
                </span>
              </li>
            );
          })}
          {editable && onAddPhotos && (
            <li>
              <ListingUploadControl
                kind="photo"
                disabled={removalDisabled || photoCount >= 21}
                onFiles={onAddPhotos}
              />
            </li>
          )}
        </ul>
      )}
    </section>
  );
}
