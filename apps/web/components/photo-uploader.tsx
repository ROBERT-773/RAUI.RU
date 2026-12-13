'use client';

import { AlertCircle, ImagePlus, Images, Upload, X } from 'lucide-react';
import {
  AnimatePresence,
  motion,
  useIsPresent,
  useReducedMotion,
} from 'motion/react';
import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { useDropzone, type FileRejection } from 'react-dropzone';

const maxFileSize = 10 * 1024 * 1024;
const formats = {
  'image/jpeg': ['.jpg', '.jpeg'],
  'image/png': ['.png'],
  'image/webp': ['.webp'],
};

type Photo = { id: number; file: File; url: string };
export type StoredUploaderPhoto = { id: string; name: string; url: string };
type PhotoTileItem =
  | (StoredUploaderPhoto & { source: 'stored'; key: string })
  | { id: number; name: string; url: string; source: 'local'; key: string };

export type PhotoUploaderProps = {
  maxPhotos?: number;
  disabled?: boolean;
  onChange?: (files: File[]) => void;
  existingPhotos?: readonly StoredUploaderPhoto[];
  onRemoveExisting?: (id: string) => void;
};

function rejectionMessages(rejected: FileRejection[]) {
  const codes = new Set(
    rejected.flatMap(({ errors }) => errors.map(({ code }) => code)),
  );
  return [
    codes.has('file-invalid-type') &&
      'Добавляйте фотографии в JPEG, PNG или WebP.',
    codes.has('file-too-large') &&
      'Размер фотографии должен быть не больше 10 МБ.',
    codes.has('file-too-small') && 'Пустой файл нельзя добавить.',
  ].filter((message): message is string => typeof message === 'string');
}

export default function PhotoUploader({
  maxPhotos = 21,
  disabled = false,
  onChange,
  existingPhotos = [],
  onRemoveExisting,
}: PhotoUploaderProps) {
  const limit =
    Number.isSafeInteger(maxPhotos) && maxPhotos > 0 ? maxPhotos : 21;
  const [photos, setPhotos] = useState<Photo[]>([]);
  const [issues, setIssues] = useState<string[]>([]);
  const items = useRef<Photo[]>([]);
  const nextId = useRef(0);
  const previewUrls = useRef(new Set<string>());
  const picker = useRef<HTMLButtonElement>(null);
  const removeButtons = useRef(new Map<string, HTMLButtonElement>());
  const titleId = useId();
  const dropLabelId = useId();
  const formatId = useId();
  const reduceMotion = useReducedMotion();
  const photoCount = existingPhotos.length + photos.length;
  const isFull = photoCount >= limit;
  const uploadSettings = useRef({
    disabled,
    limit,
    storedCount: existingPhotos.length,
  });
  const photoTiles: PhotoTileItem[] = [
    ...existingPhotos.map((photo) => ({
      ...photo,
      source: 'stored' as const,
      key: 'stored-' + photo.id,
    })),
    ...photos.map(({ id, file, url }) => ({
      id,
      name: file.name,
      url,
      source: 'local' as const,
      key: 'local-' + id,
    })),
  ];

  useLayoutEffect(() => {
    uploadSettings.current = {
      disabled,
      limit,
      storedCount: existingPhotos.length,
    };
  }, [disabled, existingPhotos.length, limit]);

  useEffect(() => {
    const urls = previewUrls.current;
    return () => urls.forEach((url) => URL.revokeObjectURL(url));
  }, []);

  function update(next: Photo[]) {
    items.current = next;
    setPhotos(next);
    onChange?.(next.map(({ file }) => file));
  }

  // Keep the accepted entries in arrival order, even when two drops finish close together.
  function add(files: File[], rejected: FileRejection[]) {
    const { disabled, limit, storedCount } = uploadSettings.current;
    if (disabled) return;
    const messages = rejectionMessages(rejected);
    const remaining = Math.max(0, limit - storedCount - items.current.length);
    const added = files.slice(0, remaining).map((file) => {
      const url = URL.createObjectURL(file);
      previewUrls.current.add(url);
      return { id: nextId.current++, file, url };
    });
    if (files.length > remaining) messages.push(`Лимит фотографий: ${limit}.`);
    setIssues(messages);
    if (added.length) update([...items.current, ...added]);
  }

  function remove(photo: PhotoTileItem, index: number) {
    if (disabled) return;
    const restoreFocus =
      document.activeElement === removeButtons.current.get(photo.key);
    setIssues([]);
    if (photo.source === 'stored') onRemoveExisting?.(photo.id);
    else update(items.current.filter(({ id }) => id !== photo.id));
    if (restoreFocus) {
      const candidates = [
        ...photoTiles.slice(index + 1),
        ...photoTiles.slice(0, index).reverse(),
      ];
      requestAnimationFrame(() => {
        const target = candidates
          .map(({ key }) => removeButtons.current.get(key))
          .find((button) => button?.isConnected && !button.disabled);
        (target ?? picker.current)?.focus();
      });
    }
  }

  // Don't revoke a thumbnail until its exit animation is complete.
  function releaseRemovedPreviews() {
    const current = new Set(items.current.map(({ url }) => url));
    for (const url of previewUrls.current) {
      if (current.has(url)) continue;
      URL.revokeObjectURL(url);
      previewUrls.current.delete(url);
    }
  }

  const { getRootProps, getInputProps, open, isDragActive, isDragReject } =
    useDropzone({
      accept: formats,
      minSize: 1,
      maxSize: maxFileSize,
      multiple: true,
      disabled: disabled || isFull,
      noClick: true,
      noKeyboard: true,
      onDrop: add,
    });
  const dropTone = isDragReject
    ? 'tw:border-premium-danger tw:bg-premium-danger-tint'
    : isDragActive
      ? 'tw:border-premium-accent tw:bg-premium-tint tw:ring-4 tw:ring-premium-tint'
      : 'tw:border-premium-border tw:bg-premium-canvas';

  return (
    <section
      aria-labelledby={titleId}
      className="tw:mx-auto tw:w-full tw:max-w-5xl tw:rounded-premium-panel tw:border tw:border-premium-border tw:bg-premium-surface tw:p-4 tw:font-sans tw:text-premium-ink tw:shadow-soft tw:sm:p-7 tw:lg:p-8"
    >
      <div className="tw:mb-5 tw:flex tw:flex-wrap tw:items-start tw:justify-between tw:gap-3 tw:sm:mb-6">
        <div>
          <h2
            id={titleId}
            className="tw:m-0 tw:text-[clamp(1.45rem,3vw,2rem)] tw:leading-tight tw:font-semibold tw:tracking-[-0.045em]"
          >
            Фотографии объекта
          </h2>
          <p className="tw:mt-1.5 tw:mb-0 tw:text-sm tw:leading-relaxed tw:text-premium-muted">
            Первый снимок станет обложкой объявления.
          </p>
        </div>
        <span
          aria-live="polite"
          className="tw:inline-flex tw:shrink-0 tw:items-center tw:gap-2 tw:rounded-full tw:bg-premium-tint tw:px-3 tw:py-1.5 tw:text-xs tw:font-semibold tw:text-premium-indigo tw:tabular-nums"
        >
          <Images size={15} aria-hidden="true" />
          {photoCount} из {limit}
        </span>
      </div>

      <div
        {...getRootProps({
          role: 'group',
          'aria-label': 'Загрузка фотографий',
          'aria-describedby': formatId,
          'data-drop-state': isDragReject
            ? 'reject'
            : isDragActive
              ? 'active'
              : 'idle',
          className: `tw:relative tw:grid tw:min-h-56 tw:justify-items-center tw:content-center tw:gap-3 tw:rounded-premium-card tw:border-2 tw:border-dashed tw:px-4 tw:py-7 tw:text-center tw:transition-[background-color,border-color,box-shadow] tw:duration-200 tw:motion-reduce:transition-none ${dropTone}`,
        })}
      >
        <input {...getInputProps({ 'aria-label': 'Файлы фотографий' })} />
        <div className="tw:grid tw:size-12 tw:place-items-center tw:rounded-premium-control tw:bg-premium-surface tw:text-premium-accent tw:shadow-soft">
          <ImagePlus size={23} strokeWidth={1.7} aria-hidden="true" />
        </div>
        <div className="tw:grid tw:gap-1">
          <p
            id={dropLabelId}
            aria-live="polite"
            className="tw:m-0 tw:text-base tw:font-semibold tw:tracking-tight"
          >
            {isDragReject
              ? 'Проверьте форматы и размер файлов'
              : isDragActive
                ? 'Отпустите фото, чтобы добавить'
                : isFull
                  ? 'Лимит фотографий достигнут'
                  : 'Перетащите фотографии сюда'}
          </p>
          <p
            id={formatId}
            className="tw:m-0 tw:text-xs tw:leading-relaxed tw:text-premium-muted"
          >
            JPEG, PNG или WebP · до 10 МБ на файл
          </p>
        </div>
        <button
          ref={picker}
          type="button"
          disabled={disabled || isFull}
          onClick={open}
          aria-describedby={dropLabelId}
          className="tw:inline-flex tw:min-h-11 tw:items-center tw:justify-center tw:gap-2 tw:rounded-premium-control tw:border tw:border-transparent tw:bg-premium-accent tw:px-4 tw:py-2 tw:text-sm tw:font-semibold tw:text-white tw:shadow-soft tw:transition-[background-color,scale] tw:hover:bg-premium-indigo tw:focus-visible:outline-2 tw:focus-visible:outline-offset-3 tw:focus-visible:outline-premium-accent tw:active:scale-[0.97] tw:disabled:cursor-not-allowed tw:disabled:opacity-55 tw:motion-reduce:transition-none tw:motion-reduce:active:scale-100"
        >
          <Upload size={16} aria-hidden="true" />
          Выбрать фотографии
        </button>
      </div>

      {issues.length > 0 && (
        <p
          role="alert"
          className="tw:mt-3 tw:mb-0 tw:flex tw:items-start tw:gap-2 tw:text-sm tw:text-premium-danger"
        >
          <AlertCircle
            size={17}
            className="tw:mt-0.5 tw:shrink-0"
            aria-hidden="true"
          />
          {issues.join(' ')}
        </p>
      )}

      <ul
        aria-label="Добавленные фотографии"
        className={`tw:mb-0 tw:grid tw:list-none tw:grid-cols-2 tw:gap-2.5 tw:p-0 tw:sm:grid-cols-3 tw:sm:gap-4 ${photoCount ? 'tw:mt-5' : 'tw:mt-0'}`}
      >
        <AnimatePresence
          initial={false}
          onExitComplete={releaseRemovedPreviews}
        >
          {photoTiles.map((photo, index) => (
            <PhotoTile
              key={photo.key}
              photo={photo}
              cover={index === 0}
              disabled={disabled}
              reduceMotion={Boolean(reduceMotion)}
              onRemove={
                photo.source === 'local' || onRemoveExisting
                  ? () => remove(photo, index)
                  : undefined
              }
              removeRef={(node) => {
                if (node) removeButtons.current.set(photo.key, node);
                else removeButtons.current.delete(photo.key);
              }}
            />
          ))}
        </AnimatePresence>
      </ul>
    </section>
  );
}

function PhotoTile({
  photo,
  cover,
  disabled,
  reduceMotion,
  onRemove,
  removeRef,
}: {
  photo: PhotoTileItem;
  cover: boolean;
  disabled: boolean;
  reduceMotion: boolean;
  onRemove: (() => void) | undefined;
  removeRef: (node: HTMLButtonElement | null) => void;
}) {
  const isPresent = useIsPresent();

  return (
    <motion.li
      aria-hidden={!isPresent || undefined}
      layout={!reduceMotion}
      initial={reduceMotion ? false : { opacity: 0, y: 8, scale: 0.97 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={reduceMotion ? { opacity: 0 } : { opacity: 0, y: -4, scale: 0.96 }}
      transition={{ duration: reduceMotion ? 0 : 0.2 }}
      className="tw:relative tw:min-w-0 tw:overflow-hidden tw:rounded-premium-card tw:border tw:border-premium-border tw:bg-premium-surface"
    >
      <div className="tw:relative tw:aspect-4/3 tw:bg-premium-canvas">
        <img
          src={photo.url}
          alt=""
          className="tw:block tw:size-full tw:object-cover"
        />
        {cover && isPresent && (
          <span className="tw:absolute tw:bottom-2 tw:left-2 tw:rounded-full tw:bg-premium-ink/80 tw:px-2 tw:py-1 tw:text-[0.6875rem] tw:font-medium tw:text-white tw:backdrop-blur-md">
            Обложка
          </span>
        )}
        {onRemove && isPresent && (
          <button
            ref={removeRef}
            type="button"
            disabled={disabled}
            onClick={onRemove}
            aria-label={`Удалить фото ${photo.name}`}
            className="tw:absolute tw:top-1.5 tw:right-1.5 tw:grid tw:size-11 tw:place-items-center tw:rounded-full tw:border tw:border-white/70 tw:bg-white/95 tw:p-0 tw:text-premium-ink tw:shadow-soft tw:transition-colors tw:hover:bg-premium-danger-tint tw:hover:text-premium-danger tw:focus-visible:outline-2 tw:focus-visible:outline-offset-[-3px] tw:focus-visible:outline-premium-accent tw:disabled:opacity-55 tw:motion-reduce:transition-none"
          >
            <X size={17} strokeWidth={2} aria-hidden="true" />
          </button>
        )}
      </div>
      <p
        title={photo.name}
        className="tw:m-0 tw:truncate tw:px-2.5 tw:py-2.5 tw:text-xs tw:font-medium tw:text-premium-ink"
      >
        {photo.name}
      </p>
    </motion.li>
  );
}
