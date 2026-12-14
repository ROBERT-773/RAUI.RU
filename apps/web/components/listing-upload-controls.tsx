import { Camera, FolderOpen, Images, Plus } from 'lucide-react';
import { useState, type ChangeEvent } from 'react';
import styles from './listing-author-media.module.css';

const formats = 'JPEG, PNG, WebP';

export default function ListingUploadControl({
  kind,
  disabled,
  onFiles,
  suggestion,
  dropzone = false,
}: {
  kind: 'photo' | 'floor_plan';
  disabled: boolean;
  onFiles: (files: File[]) => void;
  suggestion?: { title: string; inputLabel: string };
  dropzone?: boolean;
}) {
  const photos = kind === 'photo';
  const photoSources = photos && !suggestion;
  const title =
    suggestion?.title ?? (photos ? 'Добавить фото' : 'Добавить планировку');
  const [dragging, setDragging] = useState(false);

  function chooseFiles(event: ChangeEvent<HTMLInputElement>) {
    const files = Array.from(event.currentTarget.files ?? []);
    event.currentTarget.value = '';
    if (files.length && !disabled) onFiles(files);
  }

  return (
    <div
      className={
        photoSources
          ? styles.photoSources
          : suggestion
            ? undefined
            : 'listing-upload'
      }
      data-dropzone={dropzone || undefined}
      data-dragging={dropzone && dragging && !disabled ? true : undefined}
      role="group"
      aria-label={
        suggestion?.title ??
        (photos ? 'Загрузка фотографий' : 'Загрузка планировки')
      }
      onDragOver={(event) => {
        if (!event.dataTransfer.types.includes('Files')) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = disabled ? 'none' : 'copy';
        if (dropzone && !disabled) setDragging(true);
      }}
      onDragLeave={(event) => {
        if (
          dropzone &&
          (!(event.relatedTarget instanceof Node) ||
            !event.currentTarget.contains(event.relatedTarget))
        )
          setDragging(false);
      }}
      onDrop={(event) => {
        if (!event.dataTransfer.files.length) return;
        event.preventDefault();
        if (dropzone) setDragging(false);
        if (!disabled) onFiles(Array.from(event.dataTransfer.files));
      }}
    >
      <label className={dropzone ? styles.dropzoneLabel : styles.uploadLabel}>
        <span className={`${styles.uploadPill} ${styles.addPill}`}>
          <Plus size={18} aria-hidden="true" />
          <span>{title}</span>
        </span>
        {photoSources && (
          <span className={`${styles.uploadPill} ${styles.galleryPill}`}>
            <Images size={18} aria-hidden="true" />
            <span>Из галереи</span>
          </span>
        )}
        {dropzone && (
          <>
            <strong>Перетащите фото сюда</strong>
            <small>{formats}</small>
          </>
        )}
        <input
          aria-label={
            suggestion?.inputLabel ??
            (photos ? 'Добавить фотографию' : 'Добавить планировку')
          }
          aria-description={
            photoSources
              ? 'Можно выбрать несколько фотографий из галереи.'
              : undefined
          }
          type="file"
          data-media-kind={kind}
          multiple={photos}
          accept={photos ? 'image/*' : 'image/jpeg,image/png,image/webp'}
          disabled={disabled}
          onChange={chooseFiles}
        />
      </label>
      {photoSources && (
        <label className={`${styles.uploadLabel} ${styles.cameraLabel}`}>
          <span className={styles.uploadPill}>
            <Camera size={18} aria-hidden="true" />
            <span>Снять фото</span>
          </span>
          <input
            aria-label="Снять фото"
            type="file"
            data-media-kind={kind}
            accept="image/*"
            capture="environment"
            disabled={disabled}
            onChange={chooseFiles}
          />
        </label>
      )}
      {dropzone && <small className={styles.mobileFormats}>{formats}</small>}
      {photoSources && (
        <details className={styles.sourceHelp}>
          <summary>Открылось облако?</summary>
          <p>
            Выберите «Фото», «Альбомы» или «На устройстве». Если вы перешли из
            мессенджера, сохраните черновик и откройте его в Chrome или Safari.
          </p>
          <label className={styles.uploadLabel}>
            <span className={styles.uploadPill}>
              <FolderOpen size={18} aria-hidden="true" />
              <span>Выбрать файлы на устройстве</span>
            </span>
            <input
              aria-label="Выбрать файлы на устройстве"
              type="file"
              data-media-kind={kind}
              multiple
              disabled={disabled}
              onChange={chooseFiles}
            />
          </label>
        </details>
      )}
      {!photos && !suggestion && (
        <small>Или перетащите сюда файл планировки</small>
      )}
    </div>
  );
}
