'use client';

import {
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ChangeEvent,
  type KeyboardEvent,
} from 'react';
import { cn } from './ui/cn';

type ListingInlineEditProps = {
  label: string;
  error?: string | null;
  editLabel?: string;
  value: string;
  placeholder?: string | undefined;
  maxLength?: number | undefined;
  multiline?: boolean | undefined;
  inputMode?: 'numeric' | 'decimal' | 'text' | undefined;
  displayValue?: string | undefined;
  onChange: (value: string) => void;
  normalize?: (value: string) => string;
  onTouched?: () => void;
  className?: string | undefined;
  disabled?: boolean | undefined;
};

type Session = {
  initial: string;
  expected: string;
  changedExternally: boolean;
};

const controlFocus =
  'tw:focus-visible:outline-2 tw:focus-visible:outline-offset-2 tw:focus-visible:outline-premium-accent';

export function ListingInlineEdit({
  label,
  error,
  editLabel = 'Редактировать ' + label,
  value,
  placeholder = 'Введите значение',
  maxLength,
  multiline = false,
  inputMode = 'text',
  displayValue,
  onChange,
  normalize,
  onTouched,
  className,
  disabled = false,
}: ListingInlineEditProps) {
  const [editing, setEditing] = useState(false);
  const descriptionId = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const field = useRef<HTMLInputElement | HTMLTextAreaElement>(null);
  const restoreFocus = useRef(false);
  const session = useRef<Session | null>(null);

  useLayoutEffect(() => {
    const active = session.current;
    if (active && value !== active.expected) active.changedExternally = true;
  }, [value]);

  useLayoutEffect(() => {
    if (editing) {
      const editor = field.current;
      editor?.focus({ preventScroll: true });
      if (editor)
        editor.setSelectionRange(editor.value.length, editor.value.length);
    } else if (restoreFocus.current) {
      restoreFocus.current = false;
      trigger.current?.focus({ preventScroll: true });
    }
  }, [editing]);

  function start() {
    if (disabled) return;
    session.current = {
      initial: value,
      expected: value,
      changedExternally: false,
    };
    setEditing(true);
  }

  function close(focusTrigger: boolean) {
    if (session.current) onTouched?.();
    session.current = null;
    restoreFocus.current = focusTrigger;
    setEditing(false);
  }

  function handleKeys(
    event: KeyboardEvent<HTMLInputElement | HTMLTextAreaElement>,
  ) {
    if (
      disabled ||
      event.nativeEvent.isComposing ||
      (event.key !== 'Escape' && (event.key !== 'Enter' || multiline))
    )
      return;
    event.preventDefault();
    event.stopPropagation();
    const active = session.current;
    if (
      event.key === 'Escape' &&
      active &&
      !active.changedExternally &&
      active.expected === value &&
      active.initial !== value
    )
      onChange(active.initial);
    close(true);
  }

  if (editing) {
    const props = {
      'aria-label': label,
      'aria-invalid': error ? true : undefined,
      'aria-describedby': error ? descriptionId : undefined,
      className: cn(
        'tw:block tw:min-h-11 tw:w-full tw:min-w-0 tw:rounded-premium-control tw:border tw:border-solid tw:border-premium-accent tw:bg-premium-surface tw:px-2.5 tw:py-2 tw:text-inherit tw:shadow-sm',
        controlFocus,
        multiline && 'tw:min-h-24 tw:resize-y',
        className,
      ),
      value,
      placeholder,
      maxLength,
      inputMode,
      readOnly: disabled,
      'aria-disabled': disabled || undefined,
      onBlur: () => close(false),
      onKeyDown: handleKeys,
      onChange: (
        event: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>,
      ) => {
        if (disabled) return;
        const raw = event.currentTarget.value;
        const next = normalize?.(raw) ?? raw;
        if (session.current) session.current.expected = next;
        onChange(next);
      },
    };
    const control = multiline ? (
      <textarea
        {...props}
        rows={3}
        ref={(node) => {
          field.current = node;
        }}
      />
    ) : (
      <input
        {...props}
        type="text"
        ref={(node) => {
          field.current = node;
        }}
      />
    );
    return (
      <>
        {control}
        {error && (
          <small
            id={descriptionId}
            className="tw:block tw:text-sm tw:text-red-700"
          >
            {error}
          </small>
        )}
      </>
    );
  }

  const hasValue = Boolean(value.trim());
  const caption = hasValue ? displayValue?.trim() || value : placeholder;
  return (
    <button
      type="button"
      ref={trigger}
      disabled={disabled}
      aria-label={editLabel}
      aria-describedby={descriptionId}
      onClick={start}
      className={cn(
        'tw:group tw:inline-flex tw:min-h-11 tw:min-w-0 tw:max-w-full tw:items-start tw:justify-start tw:gap-1.5 tw:rounded-premium-control tw:border tw:border-solid tw:border-transparent tw:bg-transparent tw:px-2.5 tw:py-2 tw:text-start tw:leading-snug tw:enabled:hover:border-premium-border tw:enabled:hover:bg-premium-canvas tw:disabled:cursor-not-allowed tw:disabled:opacity-65 tw:motion-safe:transition-colors',
        hasValue ? 'tw:text-inherit' : 'tw:text-premium-muted',
        controlFocus,
        className,
      )}
    >
      <span
        id={descriptionId}
        className="tw:min-w-0 tw:whitespace-pre-wrap tw:[overflow-wrap:anywhere]"
      >
        {caption}
      </span>
      <svg
        aria-hidden="true"
        width="15"
        height="15"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.7"
        strokeLinecap="round"
        strokeLinejoin="round"
        className="tw:mt-0.5 tw:shrink-0 tw:text-premium-accent tw:opacity-70 tw:group-hover:opacity-100"
      >
        <path d="m14 6 4 4M4 20l5-1 11-11a1.4 1.4 0 0 0 0-2l-2-2a1.4 1.4 0 0 0-2 0L5 15z" />
      </svg>
    </button>
  );
}
