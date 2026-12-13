import { Plus } from 'lucide-react';
import { useState } from 'react';
import styles from './listing-author-media.module.css';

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
  const title =
    suggestion?.title ?? (photos ? 'Добавить фото' : 'Добавить планировку');
  const [dragging, setDragging] = useState(false);
  return (
    <div
      className={
        dropzone
          ? styles.dropzone
          : photos || suggestion
            ? undefined
            : 'listing-upload'
      }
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
        <span className={styles.uploadPill}>
          <Plus size={18} aria-hidden="true" />
          <span>{title}</span>
        </span>
        {dropzone && (
          <>
            <strong>Перетащите фото сюда</strong>
            <small>JPEG, PNG, WebP</small>
          </>
        )}
        <input
          aria-label={
            suggestion?.inputLabel ??
            (photos ? 'Добавить фотографию' : 'Добавить планировку')
          }
          type="file"
          multiple={photos}
          accept="image/jpeg,image/png,image/webp"
          disabled={disabled}
          onChange={(event) => {
            const files = Array.from(event.target.files ?? []);
            event.target.value = '';
            if (files.length && !disabled) onFiles(files);
          }}
        />
      </label>
      {!photos && !suggestion && (
        <small>Или перетащите сюда файл планировки</small>
      )}
    </div>
  );
}
