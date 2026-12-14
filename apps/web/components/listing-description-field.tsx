import { useId, useLayoutEffect, useRef, useState } from 'react';
import { Sparkles } from 'lucide-react';
import { LISTING_DESCRIPTION_LIMIT } from '@raui/types/product';
import {
  composeCopy,
  generationHint,
  type DescriptionFacts,
} from '../lib/listing-description';
import { api } from '../lib/client';
import styles from './listing-description-field.module.css';

type Draft = ReturnType<typeof composeCopy>;

// Older WebKit has no field-sizing. Keep the user's position in long drafts
// while the browser clamps the measured height to the CSS maximum.
function fitDescription(area: HTMLTextAreaElement) {
  const top = area.scrollTop;
  area.style.height = 'auto';
  const border = area.offsetHeight - area.clientHeight;
  area.style.height = area.scrollHeight + border + 'px';
  area.scrollTop = top;
}

export default function ListingDescriptionField({
  listingId,
  facts,
  value,
  issue,
  warningId,
  disabled,
  onChange,
  onTitleChange,
  onGenerating,
}: {
  listingId: string | undefined;
  facts: DescriptionFacts;
  value: string;
  issue: string | null;
  warningId: string | undefined;
  disabled: boolean;
  onChange: (value: string) => void;
  onTitleChange: (value: string) => void;
  onGenerating?: ((pending: boolean) => void) | undefined;
}) {
  const id = useId();
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState('');
  const [replacement, setReplacement] = useState<{
    listingId: string;
    basis: string;
    before: Draft;
    after: Draft;
  } | null>(null);
  const request = useRef<AbortController | null>(null);
  const field = useRef<HTMLTextAreaElement>(null);
  const footer = useRef<HTMLDivElement>(null);
  const basis = JSON.stringify({ ...facts, title: undefined });
  const applied = replacement?.listingId === listingId ? replacement : null;
  const titleUnchanged = applied && facts.title === applied.after.title;
  const textUnchanged = applied && value === applied.after.text;
  const restoreTitle = titleUnchanged && facts.title !== applied.before.title;
  const restoreText = textUnchanged && value !== applied.before.text;
  const hint = listingId && generationHint(facts);

  useLayoutEffect(() => {
    const area = field.current;
    if (!area || window.CSS?.supports?.('field-sizing', 'content')) return;
    fitDescription(area);
    if (typeof ResizeObserver === 'undefined') return;
    let width = area.clientWidth;
    const observer = new ResizeObserver(() => {
      if (width === area.clientWidth) return;
      width = area.clientWidth;
      fitDescription(area);
    });
    observer.observe(area);
    return () => observer.disconnect();
  }, [value]);

  // Reveal the generated result only once. Typing must not move the page
  // or summon the software keyboard on a touch device.
  useLayoutEffect(() => {
    const area = field.current;
    if (!applied || !area) return;
    if (window.matchMedia?.('(pointer: fine)').matches)
      area.focus({ preventScroll: true });
    area.setSelectionRange(0, 0);
    area.scrollTop = 0;
    footer.current?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
  }, [applied]);

  // A later edit (including one in the preview) always wins over a pending request.
  useLayoutEffect(
    () => () => {
      if (!request.current) return;
      request.current.abort();
      request.current = null;
      setGenerating(false);
      onGenerating?.(false);
    },
    [basis, facts.title, listingId, value, disabled, onGenerating],
  );

  async function generate() {
    if (!listingId || disabled || hint || request.current) return;
    setError('');
    let copy: Draft;
    try {
      copy = composeCopy(facts);
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : 'Уточните данные объекта.',
      );
      return;
    }
    const controller = new AbortController();
    const { signal } = controller;
    request.current = controller;
    setGenerating(true);
    onGenerating?.(true);
    try {
      const check = await api<{ blocked: boolean }>(
        'v1/listings/content-check',
        'POST',
        { title: copy.title, description: copy.text },
        { requireSession: true, signal },
      );
      if (signal.aborted) return;
      if (check?.blocked !== false) {
        setError(
          'Текст не прошёл проверку. Уточните данные объекта и попробуйте снова.',
        );
        return;
      }
      setReplacement({
        listingId,
        basis,
        after: copy,
        before: {
          title: titleUnchanged ? applied.before.title : facts.title,
          text: textUnchanged ? applied.before.text : value,
        },
      });
      onTitleChange(copy.title);
      onChange(copy.text);
    } catch {
      if (!signal.aborted)
        setError('Не удалось проверить текст. Попробуйте ещё раз.');
    } finally {
      if (request.current === controller) {
        request.current = null;
        setGenerating(false);
        onGenerating?.(false);
      }
    }
  }

  return (
    <div className={styles.field}>
      <label htmlFor={id}>Описание</label>
      <textarea
        ref={field}
        id={id}
        name="description"
        rows={1}
        maxLength={LISTING_DESCRIPTION_LIMIT}
        placeholder="Расскажите об объекте и условиях сделки"
        disabled={disabled}
        aria-invalid={issue ? true : undefined}
        aria-describedby={[id + '-length', issue && id + '-error', warningId]
          .filter(Boolean)
          .join(' ')}
        value={value}
        onChange={(event) => {
          setError('');
          onChange(event.target.value);
        }}
      />
      {issue && (
        <small role="alert" id={id + '-error'} className={styles.error}>
          {issue}
        </small>
      )}
      {error && (
        <small role="alert" className={styles.error}>
          {error}
        </small>
      )}
      {applied &&
        textUnchanged &&
        applied.basis !== basis &&
        !issue &&
        !error &&
        !generating && (
          <small role="status">
            Данные объекта изменились. Проверьте описание.
          </small>
        )}
      <div ref={footer} className={styles.footer}>
        {listingId && (
          <button
            type="button"
            className={styles.generate}
            onClick={() => void generate()}
            disabled={disabled || generating || Boolean(hint)}
            aria-describedby={hint ? id + '-generation' : undefined}
            aria-busy={generating}
          >
            <Sparkles size={16} aria-hidden="true" />
            {generating ? 'Составляем описание…' : 'Сгенерировать описание'}
          </button>
        )}
        <span
          className={styles.visuallyHidden}
          role="status"
          aria-label={generating ? 'Составляем описание' : undefined}
        >
          {generating
            ? 'Составляем описание'
            : textUnchanged
              ? 'Название и описание готовы.'
              : ''}
        </span>
        {applied && (restoreTitle || restoreText) && (
          <button
            className={styles.undo}
            type="button"
            disabled={disabled || generating}
            onClick={() => {
              if (restoreTitle) onTitleChange(applied.before.title);
              if (restoreText) onChange(applied.before.text);
              setReplacement(null);
              setError('');
              field.current?.focus({ preventScroll: true });
            }}
          >
            {restoreTitle && restoreText
              ? 'Отменить генерацию'
              : restoreTitle
                ? 'Вернуть название'
                : 'Вернуть описание'}
          </button>
        )}
        <small id={id + '-length'} className={styles.length}>
          <span className={styles.visuallyHidden}>
            Символов в описании: {value.trim().length}. Для публикации нужно не
            менее 15.
          </span>
          {value.length} / {LISTING_DESCRIPTION_LIMIT.toLocaleString('ru-RU')}
        </small>
        {hint && (
          <small id={id + '-generation'} className={styles.hint}>
            {hint}
          </small>
        )}
      </div>
    </div>
  );
}
