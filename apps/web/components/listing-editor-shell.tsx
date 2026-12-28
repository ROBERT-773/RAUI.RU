import {
  useEffect,
  useRef,
  useState,
  type FocusEvent,
  type ReactNode,
} from 'react';
import {
  ArrowRight,
  Check,
  ChevronDown,
  Circle,
  Eye,
  LogOut,
  Save,
} from 'lucide-react';
import { descriptionError } from '@raui/config/listing-text';
import { termsIssues, type FieldIssues } from '../lib/listing-form-validation';
import { LISTING_DESCRIPTION_LIMIT } from '@raui/types/product';
import { contactModes } from '../lib/contact-settings';
import type { ListingTerms } from './listing-terms';
import fields from './listing-checklist.module.css';
import styles from './listing-editor-shell.module.css';

export function revealField(field: HTMLElement | null | undefined) {
  let parent = field?.closest('details');
  while (parent) {
    parent.open = true;
    parent = parent.parentElement?.closest('details') ?? null;
  }
  // The navigation target may belong to a room the user put aside. Its
  // toggle restores focus to the missing field after React reveals the panel.
  field
    ?.closest('[data-room-fields][hidden]')
    ?.parentElement?.querySelector<HTMLButtonElement>(
      ':scope > button[aria-expanded="false"]',
    )
    ?.click();
}

// A compound field stores its answer in a hidden input. Focus the missing
// answer inside the visible field, not the serialized form value.
export function listingInputTarget<T extends HTMLElement>(
  field: T | null | undefined,
) {
  if (!(field instanceof HTMLInputElement) || field.type !== 'hidden')
    return field;
  const group = field.closest('[data-metric]');
  return (
    group?.querySelector<HTMLElement>('[data-metric-focus]') ??
    group?.querySelector<HTMLElement>(
      'input:not([type="hidden"])[aria-invalid="true"],select[aria-invalid="true"]',
    ) ??
    group?.querySelector<HTMLElement>(
      'input:not([type="hidden"]),select,textarea',
    ) ??
    field
  );
}

export function useEditorValidation() {
  const [submitted, setSubmitted] = useState(false);
  const [visited, setVisited] = useState<Set<string>>(() => new Set());
  function touch(name: string) {
    if (name && !visited.has(name)) setVisited((old) => new Set(old).add(name));
  }
  function show(name: string) {
    return submitted || visited.has(name);
  }
  function onBlurCapture(event: FocusEvent<HTMLElement>) {
    touch(event.target.getAttribute('name') ?? '');
  }
  function check(root: HTMLElement | null) {
    setSubmitted(true);
    requestAnimationFrame(() => {
      const field = root?.querySelector<HTMLElement>(
        '[aria-invalid="true"]:not([disabled])',
      );
      revealField(field);
      field?.focus();
    });
  }
  function filter(issues: FieldIssues) {
    return submitted
      ? issues
      : Object.fromEntries(Object.entries(issues).filter(([key]) => show(key)));
  }
  function reset() {
    setVisited(new Set());
    setSubmitted(false);
  }
  return { onBlurCapture, show, touch, check, filter, reset };
}

export function EditorSection({
  label,
  children,
  enabled = true,
}: {
  label: string;
  children: ReactNode;
  enabled?: boolean;
}) {
  if (!enabled) return <>{children}</>;
  return (
    <details className={styles.fold}>
      <summary>
        {label}
        <ChevronDown size={18} aria-hidden="true" />
      </summary>
      <div>{children}</div>
    </details>
  );
}

export function ContactPreferences({
  allowChoice,
  disabled,
  form,
  terms,
  onChange,
}: {
  allowChoice: boolean;
  disabled: boolean;
  form?: string;
  terms: ListingTerms;
  onChange: (terms: ListingTerms) => void;
}) {
  return (
    <div className={styles.contacts}>
      <label>
        Имя для связи в объявлении
        <input
          type="text"
          maxLength={100}
          form={form}
          disabled={disabled}
          value={String(terms.contactName ?? '')}
          onChange={(event) => {
            const next = { ...terms };
            if (event.target.value.trim())
              next.contactName = event.target.value;
            else delete next.contactName;
            onChange(next);
          }}
        />
      </label>
      {allowChoice && (
        <fieldset className={fields.choices} disabled={disabled}>
          <legend>Как связаться по этому объявлению</legend>
          <div>
            {(['both', 'calls', 'messages'] as const).map((mode) => (
              <button
                type="button"
                key={mode}
                className={fields.termChoice}
                aria-pressed={(terms.contactMode ?? 'both') === mode}
                onClick={() => {
                  const next = { ...terms };
                  if (mode === 'both') delete next.contactMode;
                  else next.contactMode = mode;
                  onChange(next);
                }}
              >
                {contactModes[mode]}
              </button>
            ))}
          </div>
        </fieldset>
      )}
    </div>
  );
}

// In-place preview editors focus without scrolling. On a phone the keyboard
// can then resize just the visual viewport, leaving the field behind the bar.
function useEditorBarVisibility() {
  const barRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const bar = barRef.current;
    const editor = bar?.parentElement;
    if (!bar || !editor) return;
    const viewport = window.visualViewport;
    let frame = 0;
    const reveal = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const field = document.activeElement;
        if (
          !field ||
          !editor.contains(field) ||
          !field.matches(
            'input:not([type="checkbox"], [type="radio"], [type="file"]), textarea, select',
          )
        )
          return;
        const panel = bar.getBoundingClientRect();
        if (!panel.height) return;
        const top = viewport?.offsetTop ?? 0;
        const bottom = top + (viewport?.height ?? window.innerHeight);
        const limit = Math.min(bottom, panel.top) - 12;
        const rect = field.getBoundingClientRect();
        let bottomEdge = rect.bottom;
        if (field.getAttribute('aria-invalid') === 'true') {
          for (const id of field
            .getAttribute('aria-describedby')
            ?.split(/\s+/) ?? []) {
            const hint = document.getElementById(id);
            if (hint && editor.contains(hint) && hint.tagName === 'SMALL')
              bottomEdge = Math.max(
                bottomEdge,
                hint.getBoundingClientRect().bottom,
              );
          }
        }
        const shift = Math.min(bottomEdge - limit, rect.top - top - 8);
        if (shift > 0) window.scrollBy({ top: shift, behavior: 'instant' });
      });
    };
    editor.addEventListener('focusin', reveal);
    viewport?.addEventListener('resize', reveal);
    window.addEventListener('resize', reveal);
    return () => {
      editor.removeEventListener('focusin', reveal);
      viewport?.removeEventListener('resize', reveal);
      window.removeEventListener('resize', reveal);
      cancelAnimationFrame(frame);
    };
  }, []);
  return barRef;
}

export function EditorBar({
  form,
  previewId,
  photos,
  photosReady,
  next,
  onSection,
  deal,
  category,
  terms,
  description,
  issues,
  disabled,
  busy,
  onExit,
  children,
}: {
  form: string;
  previewId: string;
  photos: number;
  photosReady?: boolean;
  next?:
    | {
        label: string;
        hint?: string;
        target?: 'description' | 'price';
        go: () => void;
      }
    | undefined;
  onSection?: ((key: 'photos' | 'description' | 'price') => void) | undefined;
  deal: string;
  category?: string | undefined;
  terms: ListingTerms;
  description: string;
  issues: FieldIssues;
  disabled: boolean;
  busy: boolean;
  onExit: () => void;
  children?: ReactNode;
}) {
  const barRef = useEditorBarVisibility();
  const checks = [
    {
      key: 'photos',
      label: 'Фото ' + photos + '/21',
      done: photosReady ?? (photos >= 3 && photos <= 21),
    },
    {
      key: 'description',
      label: 'Описание',
      done:
        description.trim().length >= 15 &&
        description.length <= LISTING_DESCRIPTION_LIMIT &&
        !issues.description &&
        !descriptionError(description),
    },
    {
      key: 'price',
      label: 'Цена',
      done:
        !issues.price &&
        !Object.keys(termsIssues(deal, terms, {}, true, category)).length,
    },
  ] as const;
  return (
    <div ref={barRef} className={styles.bar} data-editor-bar="">
      {children}
      <ul className={styles.checks} aria-label="Готовность объявления">
        {checks.map(({ label, done, key }) => {
          const Icon = done ? Check : Circle;
          const caption = (
            <>
              <Icon aria-hidden="true" size={done ? 14 : 10} />
              {label}
            </>
          );
          return (
            <li
              key={label}
              data-done={done}
              aria-label={label + (done ? ' — готово' : ' — не заполнено')}
            >
              {onSection && next?.target !== key ? (
                <button
                  className={styles.jump}
                  type="button"
                  disabled={busy}
                  onClick={() => onSection(key)}
                >
                  {caption}
                </button>
              ) : (
                caption
              )}
            </li>
          );
        })}
      </ul>
      {next?.hint && (
        <p className={styles.nextHint} id={previewId + '-next'} role="status">
          {next.hint}
        </p>
      )}
      <div className={styles.actions}>
        {next ? (
          <button
            type="button"
            className={styles.save}
            aria-describedby={next.hint ? previewId + '-next' : undefined}
            disabled={busy}
            onClick={next.go}
          >
            {next.label} <ArrowRight size={16} aria-hidden="true" />
          </button>
        ) : (
          <button
            type="submit"
            form={form}
            className={styles.save}
            disabled={disabled}
            aria-label="Сохранить изменения"
          >
            <Save size={16} aria-hidden="true" />
            Сохранить
          </button>
        )}
        <button
          type="button"
          onClick={() => {
            const preview = document.getElementById(previewId);
            preview?.focus({ preventScroll: true });
            preview?.scrollIntoView?.({ block: 'start' });
          }}
        >
          <Eye size={16} aria-hidden="true" />
          Предпросмотр
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={onExit}
          title="Выйти из редактора"
          aria-label="Выйти из редактора"
        >
          <LogOut size={16} aria-hidden="true" />
          <span>Выйти</span>
        </button>
      </div>
    </div>
  );
}
