import { ArrowDownToLine, ArrowUpToLine, Minus, Plus } from 'lucide-react';
import { useId, useState, type ClipboardEvent } from 'react';
import type { FieldIssues } from '../lib/listing-form-validation';
import type { PropertyField } from './listing-property-fields';
import ListingRequiredMark from './listing-required-mark';
import styles from './listing-floor-fields.module.css';

type FloorPair = { floor: string; floors: string };

export default function ListingFloorFields({
  fields,
  attributes,
  autofilledFloors,
  showEmptyLabel = false,
  issues,
  onChange,
}: {
  fields: PropertyField[];
  attributes: Record<string, unknown>;
  autofilledFloors?: string | undefined;
  showEmptyLabel?: boolean;
  issues: FieldIssues;
  onChange: (code: string, value: string) => void;
}) {
  const id = useId();
  const [pending, setPending] = useState<FloorPair>();
  const [pasteError, setPasteError] = useState('');
  const floor = fields.find(({ code }) => code === 'floor');
  const floors = fields.find(({ code }) => code === 'floors');
  const level = floor ? String(attributes.floor ?? '') : '';
  const count = floors ? String(attributes.floors ?? '') : '';
  const fromAddress = !!count && count === autofilledFloors;
  const knownCount = Number.isSafeInteger(Number(count)) && Number(count) > 0;
  const levelIssue =
    level && !Number.isSafeInteger(Number(level))
      ? 'Введите целый этаж.'
      : knownCount && Number(level) > Number(count)
        ? 'Этаж не может быть больше количества этажей в доме.'
        : issues.floor;
  const countIssue =
    count && !knownCount
      ? 'Этажность должна быть положительным целым числом.'
      : issues.floors;

  function change(code: string, value: string) {
    setPending(undefined);
    setPasteError('');
    onChange(code, value);
  }

  function applyPair(pair: FloorPair) {
    change('floor', pair.floor);
    // Keep an unchanged address hint linked to its source.
    if (Number(count) !== Number(pair.floors)) change('floors', pair.floors);
  }

  function pastePair(event: ClipboardEvent<HTMLInputElement>) {
    const text = event.clipboardData.getData('text/plain');
    if (!text.includes('/')) return;
    event.preventDefault();
    setPending(undefined);
    const match = /^\s*([-−]?\d+)\s*\/\s*(\d+)\s*$/.exec(text);
    const a = Number(match?.[1]?.replace('−', '-'));
    const b = Number(match?.[2]);
    if (
      !Number.isSafeInteger(a) ||
      !Number.isSafeInteger(b) ||
      b < 1 ||
      a > b
    ) {
      setPasteError(
        'Проверьте этаж и этажность. Вставьте два целых числа через косую черту.',
      );
      return;
    }
    setPasteError('');
    const pair = { floor: String(a), floors: String(b) };
    if (count && !fromAddress && Number(count) !== b) setPending(pair);
    else applyPair(pair);
  }

  function control(field: PropertyField, value: string, error?: string) {
    const isLevel = field.code === 'floor';
    const current = Number(value);
    const valid = Number.isSafeInteger(current);
    const canLower = valid && current > (isLevel ? Number.MIN_SAFE_INTEGER : 1);
    const canRaise =
      valid &&
      current <
        (isLevel && knownCount ? Number(count) : Number.MAX_SAFE_INTEGER);
    const inputId = id + field.code;
    const describedBy = [
      error && inputId + '-error',
      !isLevel && fromAddress && id + '-source',
      isLevel && pasteError && id + '-paste',
      isLevel && pending && id + '-question',
    ]
      .filter(Boolean)
      .join(' ');

    function step(direction: number) {
      if (direction > 0 ? canRaise : canLower) {
        const next = current + direction;
        change(field.code, String(isLevel ? next : Math.max(1, next)));
      }
    }
    return (
      <div className={styles.field}>
        <label htmlFor={inputId}>
          {field.name}
          {field.required && <ListingRequiredMark />}
        </label>
        <div className={styles.step}>
          <button
            type="button"
            aria-label={isLevel ? 'Этаж ниже' : 'Уменьшить этажность'}
            disabled={!canLower}
            onClick={() => step(-1)}
          >
            <Minus size={20} aria-hidden="true" />
          </button>
          <input
            id={inputId}
            name={field.code}
            type="number"
            inputMode="numeric"
            autoComplete="off"
            step={1}
            min={isLevel ? undefined : 1}
            max={isLevel && knownCount ? Number(count) : undefined}
            required={field.required}
            placeholder={showEmptyLabel ? 'Не указано' : '—'}
            value={value}
            aria-invalid={error ? true : undefined}
            aria-describedby={describedBy || undefined}
            onChange={(event) => change(field.code, event.currentTarget.value)}
            onFocus={(event) => event.currentTarget.select()}
            onPaste={isLevel && floors ? pastePair : undefined}
            onKeyDown={(event) => {
              if (event.key === 'Escape') setPending(undefined);
              if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;
              event.preventDefault();
              step(event.key === 'ArrowUp' ? 1 : -1);
            }}
          />
          <button
            type="button"
            aria-label={isLevel ? 'Этаж выше' : 'Увеличить этажность'}
            disabled={!canRaise}
            onClick={() => step(1)}
          >
            <Plus size={20} aria-hidden="true" />
          </button>
        </div>
      </div>
    );
  }

  return (
    <div
      className={styles.group}
      data-empty-label={showEmptyLabel || undefined}
    >
      <div className={styles.pair}>
        {floor && control(floor, level, levelIssue)}
        {floors && control(floors, count, countIssue)}
      </div>
      {floor && (
        <div className={styles.presets} role="group" aria-label="Выбрать этаж">
          <button
            type="button"
            aria-controls={id + 'floor'}
            aria-pressed={Number(level) === 1}
            onClick={() => change('floor', '1')}
          >
            <ArrowDownToLine size={16} aria-hidden="true" />
            Первый
          </button>
          {floors && (
            <button
              type="button"
              aria-controls={id + 'floor'}
              aria-pressed={knownCount && Number(level) === Number(count)}
              disabled={!knownCount}
              title={knownCount ? undefined : 'Сначала укажите этажность дома'}
              onClick={() => change('floor', String(Number(count)))}
            >
              <ArrowUpToLine size={16} aria-hidden="true" />
              Последний
            </button>
          )}
        </div>
      )}
      {floor && levelIssue && (
        <small role="alert" id={id + 'floor-error'}>
          {levelIssue}
        </small>
      )}
      {floors && countIssue && (
        <small role="alert" id={id + 'floors-error'}>
          {countIssue}
        </small>
      )}
      {pasteError && (
        <small role="alert" id={id + '-paste'}>
          {pasteError}
        </small>
      )}
      {fromAddress && (
        <small id={id + '-source'}>Этажность из адреса. Можно изменить.</small>
      )}
      {pending && (
        <div className={styles.confirm}>
          <div id={id + '-question'} role="status">
            Заменить указанную вручную этажность {count} на {pending.floors}?
          </div>
          <button type="button" onClick={() => applyPair(pending)}>
            Заменить
          </button>
          <button type="button" onClick={() => setPending(undefined)}>
            Оставить
          </button>
        </div>
      )}
    </div>
  );
}
