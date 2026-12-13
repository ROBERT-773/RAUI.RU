import LocalThumbnail from './listing-upload-thumbnail';
import styles from './listing-author-media.module.css';

export type UploadFile = {
  key: string;
  position: number;
  file: File;
  phase: 'waiting' | 'reading' | 'sending' | 'uncertain' | 'error' | 'invalid';
  message?: string;
};
export type UploadProgress = {
  kind: 'photo' | 'floor_plan';
  total: number;
  files: UploadFile[];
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
}: {
  progress: UploadProgress;
  disabled: boolean;
  onRetry: () => void;
  onCancel: () => void;
}) {
  const stopped = progress.files.find(
    (item) => item.phase === 'uncertain' || item.phase === 'error',
  );
  const received = progress.total - progress.files.length;
  const sending = progress.files.find((item) => item.phase === 'sending');
  return (
    <section aria-label="Выбранные файлы" className={styles.queue}>
      <p role="status">
        Выбрано файлов: {progress.total}. Принято сервером: {received} из{' '}
        {progress.total}.{sending && <> Отправляем «{sending.file.name}».</>}
        {stopped && <> Отправка остановилась на файле «{stopped.file.name}».</>}
      </p>
      {progress.files.length > 0 && (
        <ul className={styles.files}>
          {progress.files.map((item) => (
            <li key={item.key} className={styles.file}>
              <LocalThumbnail
                file={item.phase === 'invalid' ? undefined : item.file}
              />
              <div>
                <strong>{item.file.name}</strong>
                <span className={styles.position}>
                  Файл {item.position} из {progress.total}
                </span>
                <span className={styles.status}>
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
          ))}
        </ul>
      )}
      {stopped && (
        <button type="button" disabled={disabled} onClick={onCancel}>
          Отменить загрузку оставшихся файлов
        </button>
      )}
    </section>
  );
}
