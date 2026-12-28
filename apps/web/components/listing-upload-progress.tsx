import LocalThumbnail from './listing-upload-thumbnail';
import { RejectedPhoto } from './listing-content-alert';
import type { ListingImageError } from '../lib/client';
import styles from './listing-author-media.module.css';
import { ImageOff } from 'lucide-react';
import feedback from './listing-photo-choice.module.css';

export type UploadFile = {
  key: string;
  position: number;
  file: File;
  phase: 'waiting' | 'reading' | 'sending' | 'uncertain' | 'error' | 'invalid';
  message?: string;
  rejection?: ListingImageError;
};
export type UploadProgress = {
  kind: 'photo' | 'floor_plan';
  total: number;
  files: UploadFile[];
  dismissed?: number;
  batch?: {
    knownIds: string[];
    added: number;
    version: number | undefined;
  };
};

const descriptions = {
  waiting: 'В очереди на отправку',
  reading: 'Подготавливаем файл',
  sending: 'Отправляем файл',
  uncertain: 'Сервер не подтвердил приём. Повтор безопасен.',
  error: 'Файл не передан',
  invalid: 'Файл не подходит',
};

export default function ListingUploadProgress({
  progress,
  disabled,
  onRetry,
  onCancel,
  onDismiss,
}: {
  progress: UploadProgress;
  disabled: boolean;
  onRetry: () => void;
  onCancel: () => void;
  onDismiss?: (key: string) => void;
}) {
  const stopped = progress.files.find(
    (item) => item.phase === 'uncertain' || item.phase === 'error',
  );
  const received =
    progress.total - progress.files.length - (progress.dismissed ?? 0);
  const duplicates =
    progress.kind === 'photo' && progress.batch
      ? received - progress.batch.added
      : 0;
  const sending = progress.files.find((item) => item.phase === 'sending');
  const waiting = progress.files.filter(({ phase }) => phase === 'waiting');
  const visible = progress.files.filter(({ phase }) => phase !== 'waiting');
  // Keep the completion announcement for screen readers. Once the files
  // are in the gallery, its counter is the single visible receipt.
  const completed =
    !progress.files.length && !duplicates && !progress.dismissed;
  return (
    <section
      aria-label="Выбранные файлы"
      className={completed ? styles.quietStatus : styles.queue}
    >
      <p role="status">
        Получили подтверждение для {received} из {progress.total} файлов.
        {duplicates > 0 && (
          <>
            {' '}
            Добавлено фото: {received - duplicates}. Пропущено повторов:{' '}
            {duplicates}.
          </>
        )}
        {sending && <> Отправляем «{sending.file.name}».</>}
        {stopped && <> Загрузка приостановлена.</>}
      </p>
      {visible.length > 0 && (
        <ul className={styles.files}>
          {visible.map((item) =>
            item.rejection ? (
              <li key={item.key}>
                <RejectedPhoto
                  position={item.position}
                  file={item.file}
                  issue={item.rejection}
                  onDismiss={() => onDismiss?.(item.key)}
                />
              </li>
            ) : (
              <li
                key={item.key}
                className={styles.file}
                data-issue={
                  item.phase === 'invalid' || item === stopped
                    ? true
                    : undefined
                }
              >
                {item.phase === 'invalid' ? (
                  <span className={feedback.errorIcon} aria-hidden="true">
                    <ImageOff size={20} />
                  </span>
                ) : (
                  <LocalThumbnail file={item.file} />
                )}
                <div>
                  <strong>{item.file.name}</strong>
                  <span className={styles.position}>
                    Файл {item.position} из {progress.total}
                  </span>
                  <span
                    className={
                      item.phase === 'invalid' || item === stopped
                        ? feedback.issue
                        : styles.status
                    }
                  >
                    {descriptions[item.phase]}
                    {item.message && ' · ' + item.message}
                  </span>
                  {item === stopped && (
                    <button type="button" disabled={disabled} onClick={onRetry}>
                      Повторить отправку «{item.file.name}»
                    </button>
                  )}
                </div>
              </li>
            ),
          )}
        </ul>
      )}
      {waiting.length > 0 && (
        <details>
          <summary>Ожидают отправки · {waiting.length}</summary>
          <ul>
            {waiting.map((item) => (
              <li key={item.key}>{item.file.name}</li>
            ))}
          </ul>
        </details>
      )}
      {stopped && (
        <button type="button" disabled={disabled} onClick={onCancel}>
          Отменить загрузку оставшихся файлов
        </button>
      )}
    </section>
  );
}
