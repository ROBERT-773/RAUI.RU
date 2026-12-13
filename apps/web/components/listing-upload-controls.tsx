import { CloudUpload } from 'lucide-react';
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
      <label
        className={
          dropzone
            ? styles.dropzoneLabel
            : suggestion
              ? styles.addSuggestion
              : photos
                ? styles.addTile
                : undefined
        }
      >
        {dropzone ? (
          <>
            <CloudUpload size={23} strokeWidth={1.6} aria-hidden="true" />
            <strong>Перетащите фото сюда</strong>
            <span>Или выберите файлы · JPEG, PNG, WebP</span>
          </>
        ) : suggestion ? (
          <>
            <span>{suggestion.title}</span>
            <span aria-hidden="true">+</span>
          </>
        ) : (
          photos && (
            <svg
              width="22"
              height="22"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.7"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
              focusable="false"
            >
              <path d="M3 8h4l2-3h6l2 3h4v11H3z" />
              <circle cx="12" cy="13" r="3" />
            </svg>
          )
        )}
        {!dropzone &&
          !suggestion &&
          (photos ? 'Добавить фото' : 'Добавить планировку')}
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
