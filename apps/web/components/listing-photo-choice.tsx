import { useEffect, useRef, useState } from 'react';
import {
  Check,
  ChevronLeft,
  ChevronRight,
  ImageOff,
  LockKeyhole,
} from 'lucide-react';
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
  const choice = useRef<HTMLDivElement>(null);
  const [picked, setPicked] = useState(() => {
    const first: number[] = [];
    for (let i = 0; i < files.length && first.length < remaining; i++) {
      if (!selectionIssue(files[i]!)) first.push(i);
    }
    return first;
  });
  const [offset, setOffset] = useState(0);
  const end = Math.min(offset + pageSize, files.length);
  const full = picked.length >= remaining;
  useEffect(() => {
    // The chooser mounts above the picker that returned the files.
    choice.current?.focus({ preventScroll: true });
    choice.current?.scrollIntoView?.({ block: 'start' });
  }, []);
  return (
    <div
      ref={choice}
      className={styles.choice}
      data-photo-choice
      role="group"
      aria-label="Выберите фото для свободных мест"
      tabIndex={-1}
    >
      <div className={styles.header}>
        <strong aria-live="polite" aria-atomic="true">
          Выбрано {picked.length} из {files.length}
        </strong>
        <button type="button" onClick={onCancel}>
          Отмена
        </button>
      </div>
      <p role="alert">
        Лимит — 21 фото.{' '}
        {remaining === 21
          ? 'Загрузятся только отмеченные фотографии.'
          : `Можно добавить ещё ${remaining} фото.`}
      </p>
      <p className={styles.hint}>
        {picked.length > remaining
          ? 'Снимите лишние отметки или освободите место в объявлении.'
          : 'Для замены снимите галочку и отметьте другое фото.'}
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
          const position = offset + index;
          const checked = picked.includes(position);
          const locked = !checked && full;
          return (
            <label
              key={position}
              data-selected={checked || undefined}
              data-locked={locked || undefined}
            >
              {issue ? (
                <span className={styles.errorIcon}>
                  <ImageOff size={20} aria-hidden />
                </span>
              ) : (
                <span className={styles.image}>
                  <LocalThumbnail file={file} />
                </span>
              )}
              {!issue && (
                <span className={styles.tick}>
                  {checked && <Check size={16} aria-hidden />}
                  {locked && <LockKeyhole size={14} aria-hidden />}
                </span>
              )}
              <span className={styles.name} title={file.name}>
                {file.name}
              </span>
              {issue && <span className={styles.issue}>{issue}</span>}
              <input
                type="checkbox"
                checked={checked}
                aria-label={`Выбрать фото ${position + 1} · ${file.name}`}
                aria-description={issue}
                disabled={disabled || !!issue || locked}
                onChange={() =>
                  setPicked(
                    checked
                      ? picked.filter((item) => item !== position)
                      : [...picked, position].sort((a, b) => a - b),
                  )
                }
              />
            </label>
          );
        })}
      </div>
      <div className={styles.actions}>
        <button
          type="button"
          disabled={disabled || !picked.length || picked.length > remaining}
          onClick={() => onChoose(picked.map((index) => files[index]!))}
        >
          Добавить выбранные ({picked.length})
        </button>
      </div>
    </div>
  );
}
