import { ReplacePhoto } from './draft-photo-refusals';
import Image from 'next/image';
import { GripVertical, ImageIcon } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import LocalThumbnail from './listing-upload-thumbnail';
import ListingUploadControl from './listing-upload-controls';
import ListingPhotoChoice from './listing-photo-choice';
import styles from './listing-author-media.module.css';
import {
  hasReadyPreview,
  readyListingPhotos,
  type ListingFile as Media,
  type PhotoScene,
} from '../lib/listing-photo-order';

const photoScenes = [
  ['room', 'Комната', 'Добавить фото комнаты'],
  ['kitchen', 'Кухня', 'Добавить фото кухни'],
  ['bathroom', 'Санузел', 'Добавить фото санузла'],
  ['hallway', 'Прихожая', 'Добавить фото прихожей'],
  ['balcony', 'Балкон', 'Добавить фото балкона'],
  ['window_view', 'Вид из окна', 'Добавить фото вида из окна'],
  ['facade', 'Фасад дома', 'Добавить фото фасада дома'],
  ['entrance', 'Подъезд', 'Добавить фото подъезда'],
  ['elevator', 'Лифт', 'Добавить фото лифта'],
  ['surroundings', 'Окрестности', 'Добавить фото окрестностей'],
] as const satisfies readonly (readonly [PhotoScene, string, string])[];

const residentialCategories = new Set([
  'apartment',
  'room',
  'aparthotel',
  'new_build',
  'secondary',
  'house',
  'townhouse',
]);

function isProcessing(item: Media) {
  return ['accepted', 'queued', 'pending', 'processing'].includes(item.state);
}

function ActionIcon({
  kind,
}: {
  kind:
    | 'chevron'
    | 'close'
    | 'cover'
    | 'edit'
    | 'plan'
    | 'photo'
    | 'remove'
    | 'left'
    | 'right'
    | 'zoom';
}) {
  const paths = {
    chevron: 'm7 10 5 5 5-5',
    close: 'M6 6l12 12M18 6 6 18',
    cover:
      'm12 3 2.8 5.7 6.3.9-4.6 4.5 1.1 6.3-5.6-3-5.6 3 1.1-6.3L3 9.6l6.2-.9Z',
    edit: 'm14 6 4 4M4 20l5-1 11-11a1.4 1.4 0 0 0 0-2l-2-2a1.4 1.4 0 0 0-2 0L5 15z',
    plan: 'M3 3h18v18H3zM11 3v7m0 4v7M3 10h8m3 4h7',
    photo: 'M3 4h18v16H3zM3 16l5-5 5 5 3-3 5 5M16 8h.01',
    remove: 'M4 7h16M9 7V4h6v3m3 0-1 13H7L6 7m4 4v5m4-5v5',
    left: 'M3 11a8 8 0 1 1 2.4 6.7M3 5v6h6',
    right: 'M21 11a8 8 0 1 0-2.4 6.7M21 5v6h-6',
    zoom: 'M8 3H3v5m13-5h5v5M3 16v5h5m8 0h5v-5',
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
      <path className={styles.iconEdge} d={paths[kind]} />
      <path d={paths[kind]} />
    </svg>
  );
}

function GalleryThumbnail({
  item,
  name,
  localFile,
  privatePreview,
  currentRotation,
  showZoomIcon,
  scene,
  onTouchEdit,
}: {
  item: Media;
  name: string;
  localFile: File | undefined;
  privatePreview?: string | undefined;
  currentRotation: number;
  showZoomIcon: boolean;
  scene: string | undefined;
  onTouchEdit?: (() => void) | undefined;
}) {
  const [attempt, setAttempt] = useState<
    'initial' | 'waiting' | 'retry' | 'failed'
  >('initial');
  const [loaded, setLoaded] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const viewer = useRef<HTMLDialogElement>(null);
  const ready = hasReadyPreview(item);
  useEffect(() => {
    if (!ready || attempt !== 'waiting') return;
    const timer = window.setTimeout(() => setAttempt('retry'), 800);
    return () => window.clearTimeout(timer);
  }, [ready, attempt]);
  const orientation = item.rotation ? '?rotation=' + item.rotation : '';
  const src = privatePreview ?? '/api/v1/media/' + item.id + '/';
  const thumb = item.variants?.thumb;
  const compact =
    thumb &&
    typeof thumb === 'object' &&
    'width' in thumb &&
    thumb.width === 240;
  // Keep the same authenticated base for revisions that are not public yet.
  const thumbnail = compact
    ? src + (attempt === 'retry' ? 'small' : 'thumb') + orientation
    : attempt !== 'retry'
      ? src + 'small' + orientation
      : item.variants?.thumb
        ? src + 'thumb' + orientation
        : src + 'small' + orientation + (orientation ? '&' : '?') + 'retry=1';
  const rotation = currentRotation - (item.rotation ?? 0);
  const quarterTurn = Math.abs(rotation) % 180 === 90;
  const style = rotation ? { transform: `rotate(${rotation}deg)` } : undefined;
  const failed = attempt === 'failed';
  // A ready receipt does not mean the phone has decoded the server image.
  // Keep the existing local preview mounted until the replacement loads.
  const fallback = localFile ? (
    <div className={styles.localFrame}>
      <div
        role="img"
        aria-label={'Предпросмотр — ' + name}
        className={styles.localPreview}
        data-quarter-turn={currentRotation % 180 === 90 || undefined}
        style={{ transform: `rotate(${currentRotation}deg)` }}
      >
        <LocalThumbnail file={localFile} />
      </div>
    </div>
  ) : (
    <span className={styles.pendingPreview} aria-live="polite">
      <ImageIcon size={24} aria-hidden="true" />
      {item.kind === 'photo' &&
        isProcessing(item) &&
        currentRotation !== 0 &&
        `Поворот принят · ${currentRotation}°`}
    </span>
  );
  return (
    <>
      {(!ready || !loaded) && fallback}
      {ready &&
        (failed ? (
          <button
            type="button"
            className={styles.openPreview}
            aria-label={'Загрузить миниатюру повторно — ' + name}
            onClick={() => setAttempt('initial')}
          >
            <span className={styles.retryLabel}>Повторить</span>
          </button>
        ) : (
          <button
            type="button"
            className={styles.openPreview}
            aria-label={'Увеличить «' + name + '»'}
            aria-description={scene}
            aria-haspopup="dialog"
            onClick={(event) => {
              if (
                onTouchEdit &&
                event.detail > 0 &&
                ((event.nativeEvent as PointerEvent).pointerType === 'touch' ||
                  window.matchMedia?.('(hover: none), (pointer: coarse)')
                    .matches)
              ) {
                onTouchEdit();
                return;
              }
              setExpanded(true);
              viewer.current?.showModal();
            }}
          >
            {attempt !== 'waiting' && (
              <Image
                unoptimized
                className={styles.preview}
                data-quarter-turn={quarterTurn || undefined}
                data-loading={!loaded || undefined}
                src={thumbnail}
                width={96}
                height={72}
                style={style}
                onLoad={() => setLoaded(true)}
                onError={() => {
                  setLoaded(false);
                  setAttempt(attempt === 'initial' ? 'waiting' : 'failed');
                }}
                alt={
                  item.kind === 'floor_plan'
                    ? 'Планировка объекта'
                    : 'Фотография объекта'
                }
              />
            )}
            {showZoomIcon && (
              <span className={styles.previewIcon}>
                <ActionIcon kind="zoom" />
              </span>
            )}
          </button>
        ))}
      {ready && (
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
              <ActionIcon kind="close" />
              Закрыть
            </button>
            {expanded && (
              <div className={quarterTurn ? styles.turnedFrame : undefined}>
                <Image
                  unoptimized
                  width={1200}
                  height={900}
                  style={style}
                  alt={name}
                  src={
                    src +
                    (item.variants && !item.variants.large
                      ? 'small'
                      : 'large') +
                    orientation
                  }
                />
              </div>
            )}
          </div>
        </dialog>
      )}
    </>
  );
}
export default function ListingMediaGallery({
  media,
  category,
  photoCount,
  showPhotoStatus = true,
  refreshNeeded,
  editable,
  removalDisabled,
  photoActionsDisabled = removalDisabled,
  onRemove,
  onReplaceFailed,
  onAddPhotos,
  onAddFloorPlan,
  onOrder,
  onCover,
  onRotate,
  onChangeKind,
  localFiles = {},
  privatePreviews,
  previewRotations,
  photoLayout = 'tiles',
}: {
  media: Media[];
  category?: string | undefined;
  localFiles?: Record<string, File>;
  photoCount: number;
  showPhotoStatus?: boolean;
  refreshNeeded: boolean;
  editable: boolean;
  removalDisabled: boolean;
  photoActionsDisabled?: boolean;
  onAddPhotos?: (files: File[]) => void;
  onAddFloorPlan?: (files: File[]) => void;
  onRemove: (item: Media) => void;
  onReplaceFailed?: (item: Media, file: File) => void;
  onOrder?: (ids: string[]) => void;
  onCover?: (ids: string[]) => void;
  onRotate?: (item: Media, rotation: number) => void;
  onChangeKind?: (item: Media, kind: 'photo' | 'floor_plan') => void;
  privatePreviews?: Record<string, string> | undefined;
  previewRotations?: Record<string, number> | undefined;
  photoLayout?: 'tiles' | 'dropzone' | 'creation';
}) {
  const start = useRef<{
    id: string;
    pointer: number;
    x: number;
    y: number;
  } | null>(null);
  const moved = useRef(false);
  const [targetId, setTargetId] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [sortByOrder, setSortByOrder] = useState(photoLayout === 'creation');
  const photographs = media.filter((item) => item.kind === 'photo');
  const plans = media.filter((item) => item.kind === 'floor_plan');
  const planCount = plans.length;
  const needsFloorPlan = !plans.some((plan) => plan.state !== 'failed');
  const photoIds = readyListingPhotos(media).map((item) => item.id);
  const readyCount = photoIds.length;
  const [choice, setChoice] = useState<{ id: string; files: File[] } | null>(
    null,
  );
  const remaining = Math.max(0, 21 - photoCount);
  const uploadPhotos =
    editable && onAddPhotos
      ? (files: File[]) => {
          if (files.length > remaining) {
            setChoice({ id: crypto.randomUUID(), files });
            return;
          }
          setChoice(null);
          onAddPhotos(files);
        }
      : undefined;
  const uploadFloorPlan = editable ? onAddFloorPlan : undefined;
  const hasRecognition = photographs.some((photo) => photo.scene);
  const hasScenes = hasRecognition || planCount > 0;
  const analysing = photographs.some(
    (photo) => photo.sceneStatus === 'pending',
  );
  const analysisUsed =
    hasRecognition || photographs.some((photo) => photo.sceneStatus === 'done');
  const cleanGallery = photoLayout === 'dropzone';
  const uploadFirst = cleanGallery || photoLayout === 'creation';
  const showScenes = !cleanGallery && hasScenes && !sortByOrder;
  const residential = !category || residentialCategories.has(category);
  const privateHouse = category === 'house' || category === 'townhouse';
  const suggested = analysisUsed
    ? photoScenes.filter(
        ([scene]) =>
          (residential ||
            scene === 'surroundings' ||
            (scene === 'facade' && category !== 'land')) &&
          !(privateHouse && (scene === 'entrance' || scene === 'elevator')) &&
          !photographs.some((photo) => photo.scene === scene),
      )
    : [];
  const visiblePhotos = showScenes
    ? [
        ...photoScenes.flatMap(([scene, title]) =>
          photographs
            .filter((photo) => photo.scene === scene)
            .map((item) => ({ item, title })),
        ),
        ...photographs
          .filter((photo) => !photo.scene)
          .map((item) => ({
            item,
            title:
              hasRecognition && hasReadyPreview(item)
                ? 'Другие фото'
                : undefined,
          })),
        ...plans.map((item) => ({ item, title: undefined })),
      ]
    : media.map((item) => ({ item, title: undefined }));
  function move(from: number, to: number, save = onOrder) {
    const ids = [...photoIds];
    const [moved] = ids.splice(from, 1);
    if (!moved || to < 0 || to > ids.length || from === to) return;
    ids.splice(to, 0, moved);
    save?.(ids);
  }
  const failedCount = photographs.filter(
    (item) =>
      item.state === 'failed' ||
      (item.state === 'ready' && !hasReadyPreview(item)),
  ).length;
  const processingCount = photographs.filter(isProcessing).length;
  const pending = processingCount > 0 || failedCount > 0;
  const missing =
    readyCount < 3 && !processingCount && !uploadFirst && !failedCount;
  return (
    <section
      aria-label="Файлы объявления"
      className={styles.photoGallery}
      data-editor-gallery={cleanGallery || undefined}
      data-creation-gallery={photoLayout === 'creation' || undefined}
    >
      <div
        className={styles.galleryHeader}
        data-photos-required={(editable && !!uploadPhotos) || undefined}
      >
        {!cleanGallery && (
          <h3>
            {editable && uploadPhotos && (
              <ImageIcon size={18} aria-hidden="true" />
            )}
            Фотографии
            {editable && uploadPhotos && <span aria-hidden="true"> *</span>}
          </h3>
        )}
        {showPhotoStatus && (
          <p className={styles.photoCount} aria-live="polite">
            {cleanGallery && 'Фото · '}
            <span>{photoCount} из 21</span>
          </p>
        )}
        {!cleanGallery && photoCount === 0 && (
          <p className={styles.photoTip}>
            {residential
              ? 'Покажите комнаты, кухню, санузел и вид из окна.'
              : 'Покажите объект с разных сторон и что находится рядом.'}
          </p>
        )}
      </div>
      {((showPhotoStatus && (pending || missing)) ||
        planCount > 0 ||
        analysing) && (
        <div className={styles.gallerySummary}>
          {showPhotoStatus && (
            <p aria-live="polite">
              {pending && <>Готовые фото: {readyCount}.</>}
              {missing && (
                <> Не хватает фото для модерации: {3 - readyCount}.</>
              )}
              {processingCount > 0 && (
                <> В очереди или обработке: {processingCount}.</>
              )}
              {failedCount > 0 && (
                <>
                  {' '}
                  Не обработано фото: {failedCount}. Они не войдут в публикацию.
                </>
              )}
            </p>
          )}
          {planCount > 0 && <p>Планировок: {planCount}.</p>}
          {analysing && <p role="status">Подбираем ракурсы…</p>}
        </div>
      )}
      {refreshNeeded && (
        <p role="status">Список файлов не обновился. Проверяем его повторно.</p>
      )}
      {choice && uploadPhotos && (
        <ListingPhotoChoice
          key={choice.id}
          files={choice.files}
          remaining={remaining}
          disabled={photoActionsDisabled}
          onChoose={uploadPhotos}
          onCancel={() => setChoice(null)}
        />
      )}
      {uploadFirst && uploadPhotos && !choice && (
        <ListingUploadControl
          kind="photo"
          disabled={photoActionsDisabled || photoCount >= 21}
          onFiles={uploadPhotos}
          dropzone
          showPhotoStack={photoLayout === 'creation' && photoCount === 0}
        />
      )}
      {!cleanGallery && hasScenes && (
        <div
          className={styles.galleryModes}
          role="group"
          aria-label="Вид галереи"
        >
          <button
            type="button"
            aria-pressed={showScenes}
            onClick={() => setSortByOrder(false)}
          >
            По ракурсам
          </button>
          <button
            type="button"
            aria-pressed={!showScenes}
            onClick={() => setSortByOrder(true)}
          >
            Порядок показа
          </button>
        </div>
      )}
      {(media.length > 0 || (!uploadFirst && uploadPhotos && !choice)) && (
        <ul className={styles.gallery}>
          {visiblePhotos.map(({ item, title }) => {
            const plan = item.kind === 'floor_plan';
            const ready = item.state === 'ready';
            const preview = hasReadyPreview(item);
            const position = photoIds.indexOf(item.id);
            const failed = item.state === 'failed';
            const processingPhoto = !plan && isProcessing(item);
            const rotate =
              position >= 0 || processingPhoto ? onRotate : undefined;
            const currentRotation =
              previewRotations?.[item.id] ?? item.rotation ?? 0;
            const localFile = localFiles[item.id];
            const changeKind =
              editable && ready && preview ? onChangeKind : undefined;
            const changeKindLabel = plan
              ? 'Вернуть в фотографии'
              : 'Отметить как планировку';
            const targetKind = plan ? 'photo' : 'floor_plan';
            const canRemove =
              ready ||
              failed ||
              processingPhoto ||
              Boolean(privatePreviews?.[item.id]);
            const canEdit =
              editable &&
              Boolean(
                changeKind || (onOrder && position >= 0 && readyCount > 1),
              );
            const number =
              (plan ? plans : photographs).findIndex(
                ({ id }) => id === item.id,
              ) + 1;
            const editing = editingId === item.id;
            const positionText =
              title ?? (position === 0 ? 'Обложка' : position + 1);
            const sceneDescription =
              position === 0 && title ? 'Обложка. ' + title : title;
            const removeLabel = plan
              ? 'Удалить планировку'
              : failed
                ? 'Удалить фото с ошибкой'
                : 'Удалить фото';
            const name =
              localFile?.name ??
              (plan ? 'Планировка ' : 'Фотография ') + number;
            const status = ready
              ? plan
                ? 'Готово'
                : 'Прошло'
              : failed
                ? plan
                  ? 'Ошибка обработки планировки'
                  : 'Отклонено: не удалось обработать изображение.'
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
                data-cover={position === 0 || undefined}
              >
                <div
                  className={styles.imageBox}
                  data-editing={editing || undefined}
                  data-movable={
                    (editable &&
                      !!onOrder &&
                      !showScenes &&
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
                      (e.pointerType === 'touch' &&
                        !editing &&
                        !(e.target as Element).closest('[data-drag-handle]')) ||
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
                  <GalleryThumbnail
                    key={`${privatePreviews?.[item.id] ?? item.id}:${item.kind}:${item.rotation ?? 0}`}
                    item={item}
                    name={name}
                    localFile={localFile}
                    privatePreview={privatePreviews?.[item.id]}
                    currentRotation={currentRotation}
                    showZoomIcon={!changeKind}
                    scene={sceneDescription}
                    onTouchEdit={
                      canEdit && !editing
                        ? () => setEditingId(item.id)
                        : undefined
                    }
                  />
                  {canEdit && (
                    <button
                      type="button"
                      className={styles.editToggle}
                      aria-expanded={editing}
                      aria-label={
                        (editing ? 'Скрыть действия — ' : 'Редактировать — ') +
                        name
                      }
                      onClick={() => setEditingId(editing ? null : item.id)}
                    >
                      <ActionIcon kind={editing ? 'close' : 'edit'} />
                    </button>
                  )}
                  {!showScenes &&
                    editable &&
                    onOrder &&
                    position >= 0 &&
                    readyCount > 1 &&
                    !removalDisabled &&
                    !editing && (
                      <span
                        className={styles.dragHandle}
                        data-drag-handle
                        aria-hidden="true"
                      >
                        <GripVertical size={19} />
                      </span>
                    )}
                  {position >= 0 && (
                    <div
                      className={styles.photoPosition}
                      data-current={position === 0 || undefined}
                      data-scene={Boolean(title) || undefined}
                    >
                      {editable && onOrder && readyCount > 1 ? (
                        <label className={styles.positionField}>
                          <span aria-hidden="true">{positionText}</span>
                          <ActionIcon
                            kind={title && position === 0 ? 'cover' : 'chevron'}
                          />
                          <select
                            className={styles.rank}
                            aria-label={'Позиция — ' + name}
                            aria-description={sceneDescription}
                            title={sceneDescription}
                            value={position + 1}
                            disabled={removalDisabled}
                            onChange={(event) =>
                              move(position, Number(event.target.value) - 1)
                            }
                          >
                            {photoIds.map((id, index) => (
                              <option key={id} value={index + 1}>
                                {index === 0 ? '1 · Обложка' : index + 1}
                              </option>
                            ))}
                          </select>
                        </label>
                      ) : (
                        <span className={styles.photoNumber}>
                          {positionText}
                        </span>
                      )}
                      {editable && onOrder && position > 0 && (
                        <button
                          type="button"
                          className={styles.coverAction}
                          aria-label="Сделать обложкой"
                          aria-description={title ? name + ' · ' + title : name}
                          title="Сделать обложкой"
                          disabled={
                            onCover ? photoActionsDisabled : removalDisabled
                          }
                          onClick={() => move(position, 0, onCover)}
                        >
                          <ActionIcon kind="cover" />
                        </button>
                      )}
                    </div>
                  )}
                  {plan && preview && (
                    <span className={styles.planBadge}>Планировка</span>
                  )}
                  {changeKind && (
                    <button
                      type="button"
                      className={styles.kindAction}
                      aria-label={changeKindLabel}
                      title={changeKindLabel}
                      disabled={
                        removalDisabled ||
                        (plan ? photoCount >= 21 : planCount >= 100)
                      }
                      onClick={() => changeKind(item, targetKind)}
                    >
                      <ActionIcon
                        kind={targetKind === 'floor_plan' ? 'plan' : 'photo'}
                      />
                    </button>
                  )}
                </div>
                {editable && canRemove && (
                  <div
                    className={styles.photoActions}
                    role="group"
                    aria-label={'Действия — ' + name}
                  >
                    {rotate &&
                      [-90, 90].map((step) => {
                        const label =
                          step < 0 ? 'Повернуть влево' : 'Повернуть вправо';
                        return (
                          <button
                            key={step}
                            type="button"
                            className={styles.rotateAction}
                            aria-label={label}
                            title={label + ' на 90°'}
                            disabled={photoActionsDisabled}
                            onClick={() =>
                              rotate(item, (currentRotation + step + 360) % 360)
                            }
                          >
                            <ActionIcon kind={step < 0 ? 'left' : 'right'} />
                          </button>
                        );
                      })}
                    <button
                      type="button"
                      className={styles.removeAction}
                      aria-label={removeLabel}
                      title={removeLabel}
                      disabled={photoActionsDisabled}
                      onClick={() => onRemove(item)}
                    >
                      <ActionIcon kind="remove" />
                      {!rotate && 'Удалить'}
                    </button>
                  </div>
                )}
                {failed && !plan && editable && onReplaceFailed && (
                  <ReplacePhoto
                    disabled={photoActionsDisabled}
                    onSelect={(file) => onReplaceFailed(item, file)}
                  />
                )}
                {localFile && (!ready || !preview) && <small>{name}</small>}
                <span
                  className={
                    plan && ready && preview
                      ? styles.quietStatus
                      : styles.photoStatus
                  }
                >
                  {ready && !preview ? 'Изображение недоступно' : status}
                </span>
              </li>
            );
          })}
          {!uploadFirst && uploadPhotos && !choice && (
            <li className={styles.uploadSlot}>
              <ListingUploadControl
                kind="photo"
                disabled={photoActionsDisabled || photoCount >= 21}
                onFiles={uploadPhotos}
              />
            </li>
          )}
        </ul>
      )}
      {!choice && uploadFloorPlan && (
        <section className={styles.extraPlan} aria-label="Планировка объекта">
          <div>
            <h4>Планировка</h4>
            <p>Необязательно. Схема объекта не входит в число фотографий.</p>
          </div>
          <ListingUploadControl
            kind="floor_plan"
            suggestion={{
              title: needsFloorPlan
                ? 'Добавить планировку'
                : 'Добавить ещё планировку',
              inputLabel: 'Добавить планировку',
            }}
            disabled={photoActionsDisabled || planCount >= 100}
            onFiles={uploadFloorPlan}
          />
        </section>
      )}
      {!choice && !cleanGallery && uploadPhotos && suggested.length > 0 && (
        <section
          className={styles.photoSuggestions}
          aria-label="Что ещё показать"
        >
          <h4>Что ещё показать</h4>
          <div className={styles.suggestionGrid}>
            {suggested.map(([scene, title, inputLabel]) => (
              <ListingUploadControl
                key={scene}
                kind="photo"
                suggestion={{ title, inputLabel }}
                disabled={photoActionsDisabled || photoCount >= 21}
                onFiles={uploadPhotos}
              />
            ))}
          </div>
        </section>
      )}
    </section>
  );
}
