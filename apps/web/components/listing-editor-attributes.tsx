import {
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { Armchair, Building2, ChevronDown, PaintRoller } from 'lucide-react';
import type { FieldIssues } from '../lib/listing-form-validation';
import type { PropertyField } from './listing-property-fields';
import controls from './listing-checklist.module.css';
import cards from './listing-country-sections.module.css';
import styles from './listing-editor-attributes.module.css';

const groups = [
  {
    id: 'building',
    title: 'Дом и парковка',
    icon: Building2,
    codes: [
      'building_type',
      'building_year',
      'okrug',
      'parking',
      'elevator',
      'passenger_elevators',
      'freight_elevators',
      'intercom',
      'concierge',
      'security',
    ],
  },
  {
    id: 'layout',
    title: 'Планировка и отделка',
    icon: PaintRoller,
    codes: [
      'ceiling_height',
      'renovation',
      'window_view',
      'balcony',
      'balcony_count',
      'loggia',
      'loggia_count',
      'bathroom',
      'combined_bathrooms',
      'separate_bathrooms',
      'bathroom_area',
    ],
  },
  {
    id: 'amenities',
    title: 'Мебель и техника',
    icon: Armchair,
    codes: [
      'furniture',
      'room_furniture',
      'kitchen_furniture',
      'equipment',
      'air_conditioning',
      'refrigerator',
      'washing_machine',
      'dishwasher',
      'television',
      'internet',
    ],
  },
];

type AttributeProps = {
  fields: PropertyField[];
  issues: FieldIssues;
  children: (field: PropertyField) => ReactNode;
};

function EditorSection({
  group,
  fields,
  children,
  issues,
}: AttributeProps & { group: (typeof groups)[number] }) {
  const ref = useRef<HTMLDetailsElement>(null);
  const errors = fields
    .filter(({ code }) => issues[code])
    .map(({ code }) => code)
    .join(',');
  function reveal(panel: HTMLDetailsElement) {
    for (
      let node: HTMLDetailsElement | null = panel;
      node;
      node = node.parentElement?.closest('details') ?? null
    ) {
      node.open = true;
    }
  }
  useLayoutEffect(() => {
    if (errors && ref.current) reveal(ref.current);
  }, [errors]);
  const Icon = group.icon;
  return (
    <details
      ref={ref}
      data-section={group.id}
      data-error={errors ? true : undefined}
      className={cards.card}
      onInvalidCapture={(event) => reveal(event.currentTarget)}
    >
      <summary>
        <Icon size={18} aria-hidden="true" />
        <span>{group.title}</span>
        {errors && <small>Ошибка</small>}
        <ChevronDown size={16} aria-hidden="true" />
      </summary>
      <div className={controls.propertyGrid}>{fields.map(children)}</div>
    </details>
  );
}

export default function ListingEditorAttributes({
  fields,
  issues,
  children,
}: AttributeProps) {
  const secondary = groups
    .map((group) => ({
      group,
      fields: group.codes.flatMap((code) =>
        fields.filter((field) => !field.required && field.code === code),
      ),
    }))
    .filter((section) => section.fields.length);
  return (
    <>
      {fields
        .filter(
          (field) =>
            !secondary.some((section) => section.fields.includes(field)),
        )
        .map(children)}
      {secondary.length > 0 && (
        <div className={cards.sections + ' ' + styles.sections}>
          {secondary.map(({ group, fields }) => (
            <EditorSection
              key={group.id}
              group={group}
              fields={fields}
              issues={issues}
            >
              {children}
            </EditorSection>
          ))}
        </div>
      )}
    </>
  );
}

const options: Record<string, string[]> = {
  okrug: [
    'ЦАО',
    'САО',
    'СВАО',
    'ВАО',
    'ЮВАО',
    'ЮАО',
    'ЮЗАО',
    'ЗАО',
    'СЗАО',
    'ЗелАО',
    'НАО',
    'ТАО',
  ],
  parking: [
    'Наземная',
    'Подземная',
    'Многоуровневая',
    'Во дворе',
    'За шлагбаумом',
    'Нет парковки',
  ],
};

export function EditorSelect({
  field,
  value,
  help,
  onChange,
}: {
  field: PropertyField;
  value: string;
  help?: string | undefined;
  onChange?: ((code: string, value: string) => void) | undefined;
}) {
  const id = useId();
  const [initial] = useState(value);
  const choices =
    field.kind === 'boolean'
      ? ['true', 'false']
      : field.options.length
        ? field.options
        : (options[field.code] ?? []);
  // Keep old free-form values selectable even after a temporary edit.
  const values = new Set([...choices, initial, value].filter(Boolean));
  return (
    <div data-compact className={styles.select}>
      <label htmlFor={id}>
        {field.name}
        {field.required && ' *'}
      </label>
      <select
        name={field.code}
        id={id}
        required={field.required}
        aria-invalid={help ? true : undefined}
        aria-describedby={help ? id + '-error' : undefined}
        {...(onChange
          ? {
              value,
              onChange: (event: React.ChangeEvent<HTMLSelectElement>) =>
                onChange(field.code, event.currentTarget.value),
            }
          : { defaultValue: value })}
      >
        <option value="" disabled={field.required}>
          Не указано
        </option>
        {Array.from(values, (item) => (
          <option key={item} value={item}>
            {item === 'true' ? 'Да' : item === 'false' ? 'Нет' : item}
          </option>
        ))}
      </select>
      <ChevronDown size={16} aria-hidden="true" />
      {help && (
        <small className={controls.help} id={id + '-error'}>
          {help}
        </small>
      )}
    </div>
  );
}
