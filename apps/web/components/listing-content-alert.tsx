import { useEffect, useState } from 'react';
import { ShieldAlert, X } from 'lucide-react';
import {
  api,
  type ListingContentError,
  type ListingImageError,
} from '../lib/client';
import styles from './listing-content-alert.module.css';
import LocalThumbnail from './listing-upload-thumbnail';

type CheckedText = {
  title: string;
  description: string;
  message: string;
};

export function useListingContentWarning(
  title: string,
  description: string,
  enabled: boolean,
) {
  const [warning, setWarning] = useState<CheckedText | null>(null);
  useEffect(() => {
    if (!enabled || !(title.trim() || description.trim())) return;
    const controller = new AbortController();
    const { signal } = controller;
    const timer = window.setTimeout(async () => {
      try {
        const result = await api<{ blocked: boolean; message?: string }>(
          'v1/listings/content-check',
          'POST',
          { title, description },
          { requireSession: true, signal },
        );
        if (signal.aborted) return;
        setWarning(
          result?.blocked === true &&
            typeof result.message === 'string' &&
            result.message.trim()
            ? { title, description, message: result.message }
            : null,
        );
      } catch {
        // A preview is advisory. Submission is checked independently by the API.
        if (!signal.aborted) setWarning(null);
      }
    }, 500);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [title, description, enabled]);

  return enabled &&
    warning?.title === title &&
    warning.description === description
    ? warning.message
    : '';
}

export function ListingContentAlert({
  id,
  issue,
}: {
  id?: string | undefined;
  issue: string | ListingContentError;
}) {
  const preview = typeof issue === 'string';
  return (
    <div className={styles.alert} role="alert" id={id}>
      <ShieldAlert aria-hidden="true" size={22} strokeWidth={1.8} />
      <div>
        <strong>
          {preview
            ? 'Проверьте текст объявления'
            : issue.accountBlocked
              ? 'Аккаунт заблокирован'
              : 'Публикация остановлена'}
        </strong>
        <span>{preview ? issue : issue.message}</span>
        {preview ? (
          <span>
            Черновик можно сохранить. Проверка текста не считается отправкой.
          </span>
        ) : (
          <a href="/support?write=1&amp;topic=moderation">
            Обратиться в поддержку
          </a>
        )}
      </div>
    </div>
  );
}

const rejectionTitles = {
  PROHIBITED_IMAGE: 'Загрузка отклонена',
  PERSON_IN_IMAGE: 'Нарушение: присутствие людей',
  VEHICLE_IN_IMAGE: 'На фото автомобиль',
  NOT_REAL_ESTATE: 'Фото не подходит для объявления',
};

export function RejectedPhoto({
  file,
  position,
  issue,
  onDismiss,
}: {
  file: File;
  position: number;
  issue: ListingImageError;
  onDismiss: () => void;
}) {
  const preview =
    issue.code === 'PERSON_IN_IMAGE' || issue.code === 'VEHICLE_IN_IMAGE';
  return (
    <div className={styles.alert + ' ' + styles.photo} role="alert">
      {preview ? (
        <div className={styles.thumbnail}>
          <LocalThumbnail file={file} />
        </div>
      ) : (
        <ShieldAlert aria-hidden="true" size={22} strokeWidth={1.8} />
      )}
      <strong>{rejectionTitles[issue.code]}</strong>
      <button
        className={styles.dismiss}
        type="button"
        aria-label={'Убрать «' + file.name + '»'}
        onClick={onDismiss}
      >
        <X aria-hidden="true" size={18} />
      </button>
      <div className={styles.details}>
        <span>{issue.message}</span>
        <span>
          Файл {position} отклонён · {file.name}
        </span>
        {issue.accountBlocked && <strong>Аккаунт заблокирован</strong>}
      </div>
    </div>
  );
}
