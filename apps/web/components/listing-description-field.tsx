import {
  useId,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import { descriptionError } from '@raui/config/listing-text';
import {
  generateListingCopy,
  type CopyPlatform,
  type DescriptionFacts,
  type ListingCopy,
} from '../lib/listing-description';
import { Check, Copy, Sparkles } from 'lucide-react';
import { api } from '../lib/client';
import styles from './listing-description-field.module.css';

const subscribe = () => () => {};
const local = () =>
  ['localhost', '127.0.0.1', '[::1]'].includes(window.location.hostname);
const formats: Record<CopyPlatform, { name: string; hint: string }> = {
  raui: {
    name: 'РАУИ',
    hint: 'Характеристики, преимущества и условия сделки.',
  },
  cian: { name: 'Циан', hint: 'Деловой стиль, до 3 000 символов.' },
  avito: { name: 'Авито', hint: 'Короткие абзацы с акцентом на преимущества.' },
  social: { name: 'Соцсети', hint: 'Короткая публикация с живой подачей.' },
};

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
  const useLocalGenerator = useSyncExternalStore(subscribe, local, () => false);
  const [features, setFeatures] = useState('');
  const [platform, setPlatform] = useState<CopyPlatform>('raui');
  const [copy, setCopy] = useState<(ListingCopy & { basis: string }) | null>(
    null,
  );
  const [copied, setCopied] = useState('');
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState('');
  const [replacement, setReplacement] = useState<{
    before: string;
    after: string;
  } | null>(null);
  const request = useRef<AbortController | null>(null);
  const field = useRef<HTMLTextAreaElement>(null);
  const featureIssue = descriptionError(features);
  const showResults =
    !generating &&
    !error &&
    !featureIssue &&
    !issue &&
    !warningId &&
    !descriptionError(facts.title);
  const source = JSON.stringify(facts);
  // Picking one of the proposed titles does not change the underlying offer.
  const basis = JSON.stringify([listingId, { ...facts, title: undefined }]);
  const stale = copy && copy.basis !== basis;
  const needsReview = stale && value === copy.text;
  // Edits can also come from the live preview. Never replace newer data.
  useLayoutEffect(
    () => () => {
      request.current?.abort();
    },
    [source, listingId, value, features, disabled],
  );
  useLayoutEffect(
    () => () => {
      if (!request.current) return;
      request.current.abort();
      request.current = null;
      onGenerating?.(false);
    },
    [onGenerating],
  );

  async function copyDescription() {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(value);
    } catch {
      field.current?.select();
      setError('Текст выделен. Скопируйте его с помощью меню браузера.');
    }
  }

  async function generate() {
    if (!listingId || disabled || request.current || featureIssue) return;
    const controller = new AbortController();
    const { signal } = controller;
    request.current = controller;
    setGenerating(true);
    onGenerating?.(true);
    setError('');
    let composingLocalText = useLocalGenerator;
    try {
      let text: string;
      let result: ListingCopy | null = null;
      if (useLocalGenerator) {
        result = await generateListingCopy(
          {
            ...facts,
            features: features
              .split(/[,;\n]/)
              .map((value) => value.trim())
              .filter(Boolean),
          },
          platform,
        );
        text = result.text.trim();
      } else {
        const response = await api<{
          advice?: string;
          result?: { text?: string };
        }>(
          'v1/ai/assist',
          'POST',
          { capability: 'description', listingId },
          { requireSession: true, signal },
        );
        text = response.advice?.trim() || response.result?.text?.trim() || '';
      }
      if (signal.aborted) return;
      composingLocalText = false;
      if (
        text.length < 15 ||
        text.length > 3000 ||
        descriptionError(text) ||
        result?.titles.some(
          (title) =>
            descriptionError(title) ||
            title.length > 200 ||
            title.trim().length < 3,
        )
      ) {
        setError(
          'Не удалось подготовить подходящий текст. Уточните данные объекта и повторите попытку.',
        );
        return;
      }
      const check = await api<{ blocked: boolean; message?: string }>(
        'v1/listings/content-check',
        'POST',
        { title: facts.title, description: text },
        { requireSession: true, signal },
      );
      if (signal.aborted) return;
      if (check?.blocked !== false) {
        setError(
          'Описание не прошло проверку. Уточните данные объекта и попробуйте снова.',
        );
        return;
      }
      setReplacement(text !== value ? { before: value, after: text } : null);
      setCopy(result && { ...result, basis });
      setCopied('');
      onChange(text);
      field.current?.focus({ preventScroll: true });
    } catch (cause) {
      if (!signal.aborted)
        setError(
          composingLocalText && cause instanceof Error && cause.message
            ? cause.message
            : 'Не удалось составить описание. Повторите попытку.',
        );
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
      {listingId && useLocalGenerator && (
        <div className={styles.features}>
          <div className={styles.banner}>
            <Sparkles aria-hidden="true" size={21} />
            <strong>ИИ-копирайтер 2.0</strong>
            <span className={styles.demo}>Демо</span>
          </div>
          <small>
            Данные об инфраструктуре и похожих объявлениях приведены для
            примера.
          </small>
          <div
            className={styles.formats}
            role="group"
            aria-label="Площадка для публикации"
          >
            {(Object.keys(formats) as CopyPlatform[]).map((key) => (
              <button
                type="button"
                key={key}
                aria-pressed={key === platform}
                disabled={disabled || generating}
                onClick={() => {
                  if (key === platform) return;
                  setPlatform(key);
                  setError('');
                  setCopy(null);
                }}
              >
                {formats[key].name}
              </button>
            ))}
          </div>
          <small>{formats[platform].hint}</small>
          <label htmlFor={id + '-features'}>
            Особенности объекта <span aria-hidden="true">Необязательно</span>
          </label>
          <textarea
            rows={1}
            id={id + '-features'}
            value={features}
            maxLength={300}
            placeholder="С мебелью, рядом парк"
            autoComplete="off"
            disabled={disabled || generating}
            aria-invalid={featureIssue ? true : undefined}
            aria-describedby={featureIssue ? id + '-feature-error' : undefined}
            onKeyDown={(event) => {
              if (event.key !== 'Enter' || event.nativeEvent.isComposing)
                return;
              event.preventDefault();
              void generate();
            }}
            onChange={(event) => {
              setError('');
              setFeatures(event.target.value);
              setCopy(null);
            }}
          />
          {featureIssue && (
            <small
              className={styles.error}
              role="alert"
              id={id + '-feature-error'}
            >
              {featureIssue}
            </small>
          )}
        </div>
      )}
      <div className={styles.header}>
        <label htmlFor={id}>Описание</label>
        {listingId && (
          <button
            type="button"
            className={styles.generate}
            onClick={() => void generate()}
            disabled={disabled || generating || Boolean(featureIssue)}
            aria-busy={generating}
          >
            {generating
              ? 'Составляем описание…'
              : '✨ Сгенерировать ИИ-описание'}
          </button>
        )}
      </div>
      <div className={styles.input}>
        <textarea
          ref={field}
          id={id}
          name="description"
          rows={8}
          maxLength={3000}
          aria-invalid={issue ? true : undefined}
          aria-describedby={[id + '-length', issue && id + '-error', warningId]
            .filter(Boolean)
            .join(' ')}
          value={value}
          readOnly={generating}
          onChange={(event) => {
            setError('');
            setReplacement(null);
            onChange(event.target.value);
          }}
        />
        {generating && (
          <div
            className={styles.skeleton}
            role="status"
            aria-label="Составляем описание"
          >
            <span />
            <span />
            <span />
            <span />
            <span />
          </div>
        )}
      </div>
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
      {needsReview && showResults && (
        <small role="status" className={styles.review}>
          Данные объекта изменились. Проверьте описание или сгенерируйте его
          заново.
        </small>
      )}
      {copy && !stale && showResults && (
        <div
          className={styles.variants}
          role="group"
          aria-label="Варианты заголовка"
        >
          <div className={styles.analysis}>
            <strong>Демо</strong> {copy.analysis}
          </div>
          <strong>Выберите заголовок</strong>
          {copy.titles.map((title) => (
            <button
              type="button"
              key={title}
              aria-pressed={facts.title === title}
              disabled={disabled}
              onClick={() => onTitleChange(title)}
            >
              {facts.title === title && <Check size={17} aria-hidden="true" />}
              {title}
            </button>
          ))}
        </div>
      )}
      {showResults &&
        (copy || (replacement && value === replacement.after)) && (
          <div className={styles.result}>
            <button
              type="button"
              aria-label="Скопировать описание"
              disabled={!value || Boolean(issue) || Boolean(needsReview)}
              onClick={() => void copyDescription()}
            >
              <Copy size={16} aria-hidden="true" />
              <span role="status">
                {copied && copied === value
                  ? 'Скопировано'
                  : 'Скопировать описание'}
              </span>
            </button>
            {replacement && value === replacement.after && (
              <button
                type="button"
                disabled={disabled}
                onClick={() => {
                  onChange(replacement.before);
                  setReplacement(null);
                  setCopy(null);
                  setError('');
                  field.current?.focus();
                }}
              >
                Вернуть исходный текст
              </button>
            )}
          </div>
        )}
      <small id={id + '-length'}>
        Символов в описании: {value.trim().length}. Лимит с пробелами:{' '}
        {value.length} / 3 000. Для отправки нужно не менее 15.
      </small>
    </div>
  );
}
