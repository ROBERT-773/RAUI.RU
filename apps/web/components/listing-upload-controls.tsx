import { Camera, FolderOpen, Images, Plus } from 'lucide-react';
import { useState, type ChangeEvent } from 'react';
import styles from './listing-author-media.module.css';

const formats = 'JPEG, PNG, WebP, HEIC/HEIF';

function PhotoStack() {
  return (
    <svg
      className={styles.photoStack}
      viewBox="0 0 116 92"
      fill="none"
      aria-hidden="true"
      focusable="false"
    >
      <g transform="rotate(-12 56 48)">
        <rect x="10" y="12" width="84" height="62" rx="8" fill="#709DCA" />
        <path d="M16 57 42 36 62 50 86 31V68H16Z" fill="#426FA3" />
      </g>
      <g transform="rotate(6 68 48)">
        <rect x="22" y="17" width="86" height="62" rx="8" fill="#fff" />
        <rect x="27" y="22" width="76" height="52" rx="4" fill="#D9EDFF" />
        <circle cx="87" cy="35" r="7" fill="#E9B85F" />
        <path
          d="M27 58 51 46 69 55 103 45V70Q103 74 99 74H31Q27 74 27 70Z"
          fill="#88B5DA"
        />
        <path d="M37 74V42L61 31V74Z" fill="#2D5A86" />
        <path d="M61 31 76 41V74H61Z" fill="#163964" />
        <path d="M37 42 61 31 76 41" stroke="#EDC985" strokeWidth="1.5" />
        <path
          d="M42 47 56 41M42 54 56 49M42 61 56 57M42 68 56 65"
          stroke="#B5D9F9"
          strokeWidth="3"
        />
        <path d="M67 52 89 47V74H67Z" fill="#F8FBFF" />
        <path d="M72 59 84 57M72 67 84 66" stroke="#7199C0" strokeWidth="3" />
      </g>
    </svg>
  );
}

export default function ListingUploadControl({
  kind,
  disabled,
  onFiles,
  suggestion,
  dropzone = false,
  showPhotoStack = false,
}: {
  kind: 'photo' | 'floor_plan';
  disabled: boolean;
  onFiles: (files: File[]) => void;
  suggestion?: { title: string; inputLabel: string };
  dropzone?: boolean;
  showPhotoStack?: boolean;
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
        photos
          ? (suggestion?.title ?? 'Загрузка фотографий')
          : 'Загрузка планировки'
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
        {showPhotoStack && <PhotoStack />}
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
        <small className={styles.planHint}>
          Или перетащите сюда файл планировки
        </small>
      )}
    </div>
  );
}
