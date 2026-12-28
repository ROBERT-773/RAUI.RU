import {
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import {
  Accessibility,
  Armchair,
  Building2,
  ChevronDown,
  House,
  PanelsTopLeft,
  PaintRoller,
} from 'lucide-react';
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
      'ramp',
      'garbage_chute',
      'barrier',
      'car_free_yard',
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
      'bathtub',
      'shower',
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
      'landline',
    ],
  },
];

const areas = {
  id: 'areas',
  title: 'Площади и планировка',
  icon: PanelsTopLeft,
  codes: ['living_area', 'kitchen_area', 'apartment_layout', 'room_details'],
};

const access = {
  id: 'accessibility',
  title: 'Доступная среда',
  icon: Accessibility,
  codes: [],
};

// Presence flags and the legacy bathroom type are hidden when counts are available.
// Count answers to the visible controls once, including explicit zero and "Нет".
function fieldProgress(codes: string[], answers: Record<string, unknown>) {
  const visible = codes.filter((code) => {
    if (code === 'bathroom')
      return (
        !codes.includes('combined_bathrooms') &&
        !codes.includes('separate_bathrooms')
      );
    return !codes.includes(code + '_count');
  });
  const filled = visible.filter((code) => {
    const value = String(answers[code] ?? '').trim();
    return value !== '' && value !== '[]';
  }).length;
  return { filled, total: visible.length };
}

type AttributeProps = {
  fields: PropertyField[];
  issues: FieldIssues;
  answers: Record<string, unknown>;
  rentalApartment?: boolean;
  collapseOptionalAreas?: boolean;
  bathroomInPlan?: boolean;
  children: (field: PropertyField) => ReactNode;
};

function EditorSection({
  group,
  fields,
  children,
  issues,
  answers,
  bathroomInPlan,
}: Omit<AttributeProps, 'children'> & {
  group: (typeof groups)[number];
  children: ReactNode;
}) {
  const ref = useRef<HTMLDetailsElement>(null);
  const codes = fields.map(({ code }) => code);
  if (bathroomInPlan && codes.includes('room_details'))
    codes.push('bathroom_area');
  const errors = codes.filter((code) => issues[code]).join(',');
  const { filled, total } = fieldProgress(codes, answers);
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
        {errors ? (
          <small>Ошибка</small>
        ) : (
          <small
            data-filled={filled > 0}
            aria-label={'Заполнено ' + filled + ' из ' + total}
          >
            {filled}/{total}
          </small>
        )}
        <ChevronDown size={16} aria-hidden="true" />
      </summary>
      <div className={controls.propertyGrid}>{children}</div>
    </details>
  );
}

export function MainAttributes({ children }: { children: ReactNode }) {
  return (
    <section
      className={styles.mainCard}
      data-required-card="characteristics"
      aria-label="Основные характеристики"
    >
      <h4>
        <House size={18} aria-hidden="true" />
        Основные характеристики
        <span aria-label="Обязательно">*</span>
      </h4>
      <div className={controls.propertyGrid}>{children}</div>
    </section>
  );
}

export default function ListingEditorAttributes({
  fields,
  issues,
  children,
  answers,
  rentalApartment = false,
  collapseOptionalAreas = false,
  bathroomInPlan = false,
}: AttributeProps) {
  const secondary = (
    rentalApartment || collapseOptionalAreas ? [areas, ...groups] : groups
  )
    .map((group) => ({
      group,
      fields: group.codes.flatMap((code) =>
        fields.filter((field) => !field.required && field.code === code),
      ),
    }))
    .filter((section) => section.fields.length);
  const primary = fields.filter(
    (field) => !secondary.some((section) => section.fields.includes(field)),
  );
  const core = primary.filter(
    (field) =>
      field.required ||
      ['rooms', 'area', 'floor', 'floors'].includes(field.code),
  );
  return (
    <>
      {core.length > 0 && <MainAttributes>{core.map(children)}</MainAttributes>}
      {primary.filter((field) => !core.includes(field)).map(children)}
      {secondary.length > 0 && (
        <div className={cards.sections + ' ' + styles.sections}>
          {secondary.map(({ group, fields }) => (
            <EditorSection
              key={group.id}
              group={group}
              fields={fields}
              issues={issues}
              answers={answers}
              bathroomInPlan={bathroomInPlan}
            >
              {fields.map(children)}
            </EditorSection>
          ))}
        </div>
      )}
    </>
  );
}

export function CollapsedAccessibility({
  fields,
  answers,
  issues,
  children,
}: Omit<AttributeProps, 'children'> & { children: ReactNode }) {
  return (
    <div className={cards.sections + ' ' + styles.sections}>
      <EditorSection
        group={access}
        fields={fields}
        issues={issues}
        answers={answers}
      >
        {children}
      </EditorSection>
    </div>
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
