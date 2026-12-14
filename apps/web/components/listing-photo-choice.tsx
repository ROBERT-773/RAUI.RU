import { useState } from 'react';
import { Check, ChevronLeft, ChevronRight, ImageOff } from 'lucide-react';
import { selectionIssue } from '../lib/listing-upload-files';
import LocalThumbnail from './listing-upload-thumbnail';
import styles from './listing-photo-choice.module.css';

const pageSize = 12;

export default function ListingPhotoChoice({
  files,
  remaining,
  disabled,
  onChoose,
  onCancel,
}: {
  files: File[];
  remaining: number;
  disabled: boolean;
  onChoose: (files: File[]) => void;
  onCancel: () => void;
}) {
  const [picked, setPicked] = useState<File[]>([]);
  const [offset, setOffset] = useState(0);
  const selected = files.filter((file) => picked.includes(file));
  const end = Math.min(offset + pageSize, files.length);
  return (
    <fieldset className={styles.choice} disabled={disabled}>
      <legend>Выберите фото для свободных мест</legend>
      <p role="alert">
        Выбрано файлов: {files.length}. Можно добавить ещё {remaining} фото.
      </p>
      {files.length > pageSize && (
        <div className={styles.pages}>
          <button
            type="button"
            aria-label="Предыдущие фотографии"
            disabled={!offset}
            onClick={() => setOffset(offset - pageSize)}
          >
            <ChevronLeft size={18} aria-hidden />
          </button>
          <span aria-live="polite">
            {offset + 1}–{end} из {files.length}
          </span>
          <button
            type="button"
            aria-label="Следующие фотографии"
            disabled={end === files.length}
            onClick={() => setOffset(end)}
          >
            <ChevronRight size={18} aria-hidden />
          </button>
        </div>
      )}
      <div className={styles.grid} key={offset}>
        {files.slice(offset, end).map((file, index) => {
          const issue = selectionIssue(file);
          const checked = picked.includes(file);
          return (
            <label key={index} data-selected={checked || undefined}>
              <input
                type="checkbox"
                checked={checked}
                aria-label={`Выбрать фото ${offset + index + 1} · ${file.name}`}
                disabled={!!issue || (!checked && selected.length >= remaining)}
                onChange={() =>
                  setPicked(
                    checked
                      ? selected.filter((item) => item !== file)
                      : [...selected, file],
                  )
                }
              />
              {issue ? (
                <span className={styles.errorIcon}>
                  <ImageOff size={20} aria-hidden />
                </span>
              ) : (
                <LocalThumbnail file={file} />
              )}
              {!issue && (
                <span className={styles.tick}>
                  {checked && <Check size={16} aria-hidden />}
                </span>
              )}
              <span className={styles.name}>{file.name}</span>
              {issue && <span className={styles.issue}>{issue}</span>}
            </label>
          );
        })}
      </div>
      <div className={styles.actions}>
        <button
          type="button"
          className="primary"
          disabled={!selected.length || selected.length > remaining}
          onClick={() => onChoose(selected)}
        >
          Добавить выбранные ({selected.length})
        </button>
        <button type="button" onClick={onCancel}>
          Отмена
        </button>
      </div>
    </fieldset>
  );
}
