import { Minus, Plus } from 'lucide-react';
import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { buildingMetricIssue } from '../lib/listing-form-validation';
import type { PropertyField } from './listing-property-fields';
import styles from './listing-building-input.module.css';

// Move only the tenths digit, keeping the rest of a saved measurement intact.
function steppedHeight(value: string, direction: -1 | 1) {
  const [whole, fraction = ''] = value.split('.');
  const tenths = Number(whole) * 10 + Number(fraction[0] ?? 0) + direction;
  if (!Number.isSafeInteger(tenths) || tenths < 0) return;
  const next =
    Math.floor(tenths / 10) + '.' + (tenths % 10) + fraction.slice(1);
  return Number(next) > 0 ? next : undefined;
}

export default function ListingBuildingInput({
  field,
  value,
  hidden,
  help,
  onChange,
}: {
  field: PropertyField;
  value: string;
  hidden: boolean;
  help?: string | undefined;
  onChange?: ((code: string, value: string) => void) | undefined;
}) {
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const height = field.code === 'ceiling_height';
  const initial = height ? value.replace(',', '.') : value;
  const [local, setLocal] = useState(initial);
  const [visited, setVisited] = useState(false);
  const current = onChange ? initial : local;
  const issue = buildingMetricIssue(field.code, current);
  const error = help || (visited && issue);
  const down = height && !issue ? steppedHeight(current, -1) : undefined;
  const up = height && !issue ? steppedHeight(current, 1) : undefined;

  useLayoutEffect(() => {
    input.current?.setCustomValidity(issue ?? '');
  }, [issue]);

  useEffect(() => {
    const form = input.current?.form;
    if (!form) return;
    function reset() {
      setLocal(initial);
      setVisited(false);
    }
    form.addEventListener('reset', reset);
    return () => form.removeEventListener('reset', reset);
  }, [initial]);

  function step(next: string | undefined) {
    if (next === undefined) return;
    if (onChange) return onChange(field.code, next);
    const control = input.current;
    if (!control) return;
    // The owner editor tracks native input events and reads FormData on save.
    Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      'value',
    )?.set?.call(control, next);
    control.dispatchEvent(new Event('input', { bubbles: true }));
  }

  return (
    <div
      data-compact
      data-metric={field.code}
      className={styles.metric}
      hidden={hidden}
      style={hidden ? { display: 'none' } : undefined}
    >
      <label htmlFor={id}>
        {height && field.name === 'Высота потолков'
          ? 'Высота потолков, м'
          : field.name}
        {field.required && <span> *</span>}
      </label>
      <div className={height ? styles.step : undefined}>
        {height && (
          <button
            type="button"
            aria-label="Уменьшить высоту потолков на 0,1 м"
            disabled={hidden || !down}
            onClick={() => step(down)}
          >
            <Minus size={18} aria-hidden="true" />
          </button>
        )}
        <input
          ref={input}
          id={id}
          name={field.code}
          disabled={hidden}
          required={field.required}
          type="text"
          inputMode={height ? 'decimal' : 'numeric'}
          autoComplete="off"
          placeholder={height ? '—' : 'ГГГГ'}
          maxLength={height ? undefined : 4}
          pattern={height ? undefined : '[1-9][0-9]{3}'}
          role={height ? 'spinbutton' : undefined}
          aria-valuenow={
            height && current && !issue ? Number(current) : undefined
          }
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? id + '-error' : undefined}
          {...(onChange ? { value: current } : { defaultValue: initial })}
          onChange={(event) => {
            const control = event.currentTarget;
            if (height && control.value.includes(',')) {
              const cursor = control.selectionStart;
              control.value = control.value.replace(',', '.');
              if (cursor !== null) control.setSelectionRange(cursor, cursor);
            }
            if (onChange) onChange(field.code, control.value);
            else setLocal(control.value);
          }}
          onBlur={() => setVisited(true)}
          onInvalid={() => setVisited(true)}
          onKeyDown={(event) => {
            if (!height || !['ArrowUp', 'ArrowDown'].includes(event.key))
              return;
            event.preventDefault();
            step(event.key === 'ArrowUp' ? up : down);
          }}
        />
        {height && (
          <button
            type="button"
            aria-label="Увеличить высоту потолков на 0,1 м"
            disabled={hidden || !up}
            onClick={() => step(up)}
          >
            <Plus size={18} aria-hidden="true" />
          </button>
        )}
      </div>
      {error && (
        <small role="alert" id={id + '-error'}>
          {error}
        </small>
      )}
    </div>
  );
}
