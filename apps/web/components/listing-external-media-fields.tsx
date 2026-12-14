import { useId } from 'react';
import {
  listingMediaFields,
  externalMediaError,
  type ListingExternalMedia,
} from '../lib/listing-external-media';
import styles from './listing-external-media.module.css';

export default function ListingExternalMediaFields({
  value,
  onChange,
  form,
  disabled = false,
}: {
  value: ListingExternalMedia;
  onChange: (media: ListingExternalMedia) => void;
  form?: string;
  disabled?: boolean;
}) {
  const hint = useId();
  return (
    <div role="group" aria-label="Видео и 3D-тур" className={styles.fields}>
      <p id={hint}>
        {disabled &&
          'Завершите или отмените загрузку файлов, чтобы изменить ссылки. '}
        Для видео подойдёт ссылка на ролик в RUTUBE или VK Видео. Для 3D-тура
        укажите ссылку на просмотр.
      </p>
      {listingMediaFields.map(({ key, label }) => {
        const error = value[key]?.trim()
          ? externalMediaError({ [key]: value[key] })
          : undefined;
        return (
          <div key={key}>
            <label>
              {label}
              <input
                type="text"
                disabled={disabled}
                name={key}
                form={form}
                inputMode="url"
                aria-invalid={error ? true : undefined}
                dir="ltr"
                spellCheck={false}
                autoCapitalize="none"
                maxLength={2000}
                aria-describedby={error ? hint + '-' + key : hint}
                value={value[key] ?? ''}
                placeholder="https://…"
                onChange={(event) => {
                  const next = { ...value };
                  if (event.target.value) next[key] = event.target.value;
                  else delete next[key];
                  onChange(next);
                }}
              />
            </label>
            {error && (
              <small className={styles.error} id={hint + '-' + key}>
                {error}
              </small>
            )}
          </div>
        );
      })}
    </div>
  );
}
