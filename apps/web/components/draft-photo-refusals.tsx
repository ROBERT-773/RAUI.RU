import { useEffect, useRef, useState } from 'react';
import styles from './listing-author-media.module.css';
import { api } from '../lib/client';

const reasons = {
  size: 'Файл пуст или больше 10 МБ.',
  name: 'Нужно короткое имя файла без специальных символов.',
  format: 'Нужен JPEG, PNG, WebP или HEIC/HEIF.',
  person: 'На фото есть люди. Выберите снимок без людей.',
  unrelated: 'На фото не распознана недвижимость.',
  policy: 'Содержимое нарушает правила портала.',
  invalid: 'Файл не прошёл проверку формата или содержимого.',
};
export type Refusal = {
  id: string;
  position: number;
  reason: keyof typeof reasons;
};

export function usePhotoRefusals(listingId?: string) {
  const [rows, setRows] = useState<{
    listingId: string;
    items: Refusal[];
  } | null>(null);
  const [warning, warn] = useState(false);
  const sequence = useRef(0);
  const [currentListing, setCurrentListing] = useState(listingId);
  if (currentListing !== listingId) {
    setCurrentListing(listingId);
    warn(false);
    setRows(null);
  }
  useEffect(() => {
    const request = ++sequence.current;
    if (!listingId) return;
    let cancelled = false;
    api<Refusal[]>('v1/media/refusals/' + listingId)
      .then((items) => {
        if (!cancelled && request === sequence.current && Array.isArray(items))
          setRows({ listingId, items });
      })
      .catch(() => {
        if (!cancelled && request === sequence.current) warn(true);
      });
    return () => {
      cancelled = true;
    };
  }, [listingId]);
  async function update(change: Refusal[] | string) {
    if (!listingId) return;
    const request = ++sequence.current;
    const remove = typeof change === 'string';
    try {
      const items = await api<Refusal[]>(
        'v1/media/refusals/' + listingId + (remove ? '/' + change : ''),
        remove ? 'DELETE' : 'POST',
        remove ? undefined : change,
      );
      if (request !== sequence.current || !Array.isArray(items)) return;
      setRows({ listingId, items });
      warn(false);
      return items;
    } catch {
      if (request === sequence.current) warn(true);
    }
  }
  return {
    items: rows?.listingId === listingId ? (rows?.items ?? []) : [],
    update,
    warning,
  };
}
export function ReplacePhoto({
  disabled,
  onSelect,
}: {
  disabled: boolean;
  onSelect: (file: File) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <>
      <button
        className={styles.replacePhoto}
        type="button"
        disabled={disabled}
        onClick={() => input.current?.click()}
      >
        Заменить
      </button>
      <input
        ref={input}
        hidden
        type="file"
        accept="image/jpeg,image/png,image/webp,image/heic,image/heif"
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = '';
          if (file) onSelect(file);
        }}
      />
    </>
  );
}
export function RefusedPhotos({
  items,
  disabled,
  onReplace,
  onRemove,
}: {
  items: Refusal[];
  disabled: boolean;
  onReplace: (id: string, file: File) => void;
  onRemove: (id: string) => void;
}) {
  if (!items.length) return null;
  return (
    <section className={styles.refusals} aria-label="Отклонённые фотографии">
      <h3>Не войдут в публикацию</h3>
      {items.map((item) => (
        <div key={item.id}>
          <p>
            Фото №{item.position} · Отклонено: {reasons[item.reason]}
          </p>
          <ReplacePhoto
            disabled={disabled}
            onSelect={(file) => onReplace(item.id, file)}
          />
          <button
            type="button"
            disabled={disabled}
            onClick={() => onRemove(item.id)}
          >
            Удалить
          </button>
        </div>
      ))}
    </section>
  );
}
