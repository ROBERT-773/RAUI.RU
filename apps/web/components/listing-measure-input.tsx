import {
  useLayoutEffect,
  useRef,
  useState,
  type ComponentPropsWithoutRef,
} from 'react';
import { offerIssues } from '../lib/listing-form-validation';
import styles from './listing-measure-input.module.css';

const units = {
  price: '₽',
  kitchen: 'м²',
  area: 'м²',
  auxiliary: 'м²',
  sotka: 'сот.',
  distance: 'км',
  power: 'кВт',
};
type Measure = keyof typeof units;

export function propertyMeasure(
  code: string,
  inSotkas: boolean,
): Measure | undefined {
  switch (code) {
    case 'commercial_power_kw':
      return 'power';
    case 'room_area':
      return 'area';
    case 'highway_distance':
      return 'distance';
    case 'kitchen_area':
      return 'kitchen';
    case 'area':
    case 'land_area':
      return inSotkas ? 'sotka' : 'area';
    case 'living_area':
    case 'bathroom_area':
      return 'auxiliary';
  }
}

type MeasureProps = Pick<
  ComponentPropsWithoutRef<'input'>,
  | 'name'
  | 'required'
  | 'disabled'
  | 'onBlur'
  | 'onInvalid'
  | 'aria-label'
  | 'aria-required'
  | 'aria-invalid'
  | 'aria-describedby'
> & {
  kind: Measure;
  unit?: string;
  min?: number;
  max?: number;
  value: string;
  onValueChange: (value: string) => void;
};

function formatted(kind: Measure, raw: string) {
  const display = raw.replace('.', ',');
  if (kind !== 'price') return display;
  return display.replace(/^-?\d+/, (whole) =>
    whole.replace(/\B(?=(\d{3})+(?!\d))/g, ' '),
  );
}

function unformatted(text: string, kind: Measure, unit: string) {
  if (kind === 'price' && unit && text.trimEnd().endsWith(unit))
    text = text.trimEnd().slice(0, -unit.length);
  const suffix =
    kind === 'price'
      ? /\s+$/
      : kind === 'power'
        ? /кВт\s*$/i
        : kind === 'distance'
          ? /км\s*$/i
          : kind === 'sotka'
            ? /сот(?:\.|ки|ок|ка)?\s*$/i
            : /м[²2]\s*$/i;
  return text
    .replace(suffix, '')
    .replace(/[ \u00a0\u202f]/g, '')
    .replace(',', '.');
}

// Keep square metres in the draft. Shift decimal digits without rounding.
function convertPlotArea(raw: string, unit: 'm2' | 'sotka') {
  const match = /^(-?)(\d*)(?:\.(\d*))?$/.exec(raw);
  if (!match || (!match[2] && !match[3])) return raw;
  const [, sign, integer = '', fraction = ''] = match;
  const whole =
    unit === 'm2'
      ? integer + fraction.padEnd(2, '0').slice(0, 2)
      : integer.slice(0, -2);
  const part =
    unit === 'm2'
      ? fraction.slice(2)
      : integer.padStart(2, '0').slice(-2) + fraction;
  const decimals = part.replace(/0+$/, '');
  return (
    sign + (whole.replace(/^0+/, '') || '0') + (decimals && '.' + decimals)
  );
}

function measureIssue(
  kind: Measure,
  value: string,
  min?: number,
  max?: number,
) {
  if (!value) return;
  const number = Number(value);
  if (kind === 'price' && min === undefined && max === undefined)
    return offerIssues('', number).price;
  if (!Number.isFinite(number)) return 'Введите число.';
  if (kind === 'price') {
    if (min !== undefined && number < min)
      return 'Минимальное значение — ' + min.toLocaleString('ru-RU') + '.';
    if (max !== undefined && number > max)
      return 'Максимальное значение — ' + max.toLocaleString('ru-RU') + '.';
    if (Math.round(number * 100) / 100 !== number)
      return 'Укажите не больше двух знаков после запятой.';
    return;
  }
  if (kind === 'power')
    return number <= 0 ? 'Укажите мощность больше нуля.' : undefined;
  if (kind === 'distance')
    return number < 0 ? 'Укажите расстояние от нуля.' : undefined;
  if (kind === 'area' || kind === 'sotka')
    return number < 0.01 ? 'Минимальная площадь — 0,01 м².' : undefined;
  if (number < 0)
    return kind === 'kitchen'
      ? 'Укажите площадь кухни от нуля.'
      : 'Укажите площадь от нуля.';
}

// Keep the caret after the same digit when the thousands groups shift.
function displayPosition(text: string, digits: number) {
  let index = 0;
  while (digits > 0 && index < text.length) {
    if (text[index] !== ' ') digits--;
    index++;
  }
  return index;
}

export default function ListingMeasureInput({
  value,
  onValueChange,
  kind,
  unit = units[kind],
  min,
  max,
  ...props
}: MeasureProps) {
  const input = useRef<HTMLInputElement>(null);
  const numericTerm =
    kind === 'price' && (min !== undefined || max !== undefined);
  // The parent stores a number for terms and square metres for plots.
  // Keep the comma and trailing zero while typing "0,05" or "7,05".
  const [editing, setEditing] = useState<{
    kind: Measure;
    raw: string;
    stored: string;
  }>();
  const pendingZero = numericTerm && (min ?? 0) > 0 && value === '';
  const active =
    editing?.kind === kind &&
    (editing.stored === value || (pendingZero && editing.stored === '0'));
  const current = active
    ? editing.raw
    : kind === 'sotka'
      ? convertPlotArea(value, 'sotka')
      : kind === 'price' && unit === '₽'
        ? value.replace(/(\d)[.,]0{1,2}$/, '$1')
        : value;
  const display = formatted(kind, current);

  // The draft editor also calls reportValidity() when saving a partial draft.
  useLayoutEffect(() => {
    input.current?.setCustomValidity(measureIssue(kind, value, min, max) ?? '');
  }, [kind, value, min, max]);

  return (
    <span className={styles.measure} data-measure={kind}>
      <input
        {...props}
        ref={input}
        type="text"
        inputMode={kind === 'price' ? 'numeric' : 'decimal'}
        value={display}
        onBlur={(event) => {
          setEditing(undefined);
          props.onBlur?.(event);
        }}
        onChange={(event) => {
          const field = event.currentTarget;
          const cursor = field.selectionStart ?? field.value.length;
          let offset = unformatted(
            field.value.slice(0, cursor),
            kind,
            unit,
          ).length;
          let raw = unformatted(field.value, kind, unit);
          if (!/^-?\d*(?:\.\d*)?$/.test(raw)) return;
          if (numericTerm && raw && !Number.isFinite(Number(raw))) return;
          if (kind === 'power' && (raw.startsWith('-') || raw.startsWith('.')))
            return;
          // Deleting just a space would immediately put it back.
          if (
            kind === 'price' &&
            raw === current &&
            field.value.length === display.length - 1
          ) {
            const action = (event.nativeEvent as InputEvent).inputType;
            if (action === 'deleteContentBackward' && offset > 0) {
              raw = raw.slice(0, offset - 1) + raw.slice(offset);
              offset--;
            } else if (action === 'deleteContentForward') {
              raw = raw.slice(0, offset) + raw.slice(offset + 1);
            }
          }
          field.value = formatted(kind, raw);
          const next = displayPosition(field.value, offset);
          field.setSelectionRange(next, next);
          if (kind === 'sotka') {
            const m2 = convertPlotArea(raw, 'm2');
            setEditing({ kind, raw, stored: m2 });
            onValueChange(m2);
          } else {
            if (numericTerm)
              setEditing({ kind, raw, stored: raw ? String(Number(raw)) : '' });
            else if (kind === 'price') setEditing({ kind, raw, stored: raw });
            onValueChange(raw);
          }
        }}
      />
      <span aria-hidden="true" className={styles.unit} data-unit={unit} />
    </span>
  );
}
