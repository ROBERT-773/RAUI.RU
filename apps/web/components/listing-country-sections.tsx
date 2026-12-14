import { useLayoutEffect, useRef, type ReactNode } from 'react';
import {
  Armchair,
  ChevronDown,
  Fence,
  House,
  Route,
  Trees,
  Zap,
} from 'lucide-react';
import type { PropertyField } from './listing-property-fields';
import type { FieldIssues } from '../lib/listing-form-validation';
import { metroAttributeCodes } from '../lib/listing-metro-fields';
import controls from './listing-checklist.module.css';
import styles from './listing-country-sections.module.css';

export const siteTags = new Set([
  'bathhouse',
  'swimming_pool',
  'barbecue',
  'terrace',
  'gazebo',
  'garage_on_site',
  'fence',
  'security',
]);
const core = new Set([
  'area',
  'land_area',
  'land_category',
  'land_status',
  'room_area',
  'rooms_in_apartment',
  'rooms_for_rent',
  'parking_unit_type',
  'parking_facility_type',
  'parking_status',
  'commercial_property_type',
]);
const sections = [
  {
    id: 'building',
    title: 'Дом и планировка',
    icon: House,
    fields: [
      'country_house_use',
      'country_house_material',
      'building_type',
      'building_year',
      'floors',
      'floor',
      'rooms',
      'country_bedroom_count',
      'living_area',
      'kitchen_area',
      'room_details',
      'bathroom_area',
      'ceiling_height',
      'bathroom',
      'country_indoor_bathroom',
      'renovation',
      'balcony',
      'loggia',
      'window_view',
    ],
  },
  {
    id: 'utilities',
    title: 'Коммуникации',
    icon: Zap,
    fields: [
      'electricity',
      'water_supply',
      'sewerage',
      'country_gas_source',
      'gas_supply',
      'country_heating_type',
      'heating',
      'ventilation',
    ],
  },
  {
    id: 'access',
    title: 'Дорога и доступ',
    icon: Route,
    fields: [
      'land_access',
      'highway',
      'highway_distance',
      'parking',
      ...metroAttributeCodes,
    ],
  },
  {
    id: 'site',
    title: 'Постройки на участке',
    icon: Trees,
    fields: [
      'garage_on_site',
      'bathhouse',
      'swimming_pool',
      'terrace',
      'gazebo',
      'barbecue',
    ],
  },
  {
    id: 'security',
    title: 'Ограждение и безопасность',
    icon: Fence,
    fields: [
      'fence',
      'security',
      'fire_suppression',
      'access_control',
      'automatic_gates',
    ],
  },
  {
    id: 'other',
    title: 'Дополнительно',
    icon: Armchair,
    fields: [] as string[],
  },
];

function CountrySection({
  section,
  fields,
  answers,
  issues,
  children,
  extra,
}: {
  section: (typeof sections)[number];
  fields: PropertyField[];
  answers: Record<string, unknown>;
  issues: FieldIssues;
  children: (field: PropertyField) => ReactNode;
  extra?: ReactNode;
}) {
  const panel = useRef<HTMLDetailsElement>(null);
  const Icon = section.icon;
  const ids = fields.map((f) => f.code);
  if (
    ids.includes('room_details') &&
    !ids.includes('bathroom_area') &&
    'bathroom_area' in answers
  )
    ids.push('bathroom_area');
  const errors = ids.filter((code) => issues[code]).join(',');
  useLayoutEffect(() => {
    if (errors && panel.current) panel.current.open = true;
  }, [errors]);
  if (!fields.length) return null;
  const counted = ids.filter(
    (code) =>
      !code.startsWith('additional_metro') ||
      (answers[code] != null && answers[code] !== ''),
  );
  const filled = counted.filter((code) => {
    const value = String(answers[code] ?? '').trim();
    return siteTags.has(code) && code !== 'security'
      ? value === 'true'
      : value !== '' && value !== '[]';
  }).length;
  return (
    <details
      ref={panel}
      data-section={section.id}
      data-error={errors ? true : undefined}
      className={styles.card}
      onInvalidCapture={(event) => {
        event.currentTarget.open = true;
      }}
    >
      <summary>
        <Icon aria-hidden="true" size={18} />
        <span>{section.title}</span>
        <small
          aria-label={
            errors
              ? 'Проверьте поля'
              : 'Заполнено ' + filled + ' из ' + counted.length
          }
          data-filled={filled > 0}
        >
          {errors ? 'Ошибка' : filled + ' / ' + counted.length}
        </small>
        <ChevronDown size={16} aria-hidden="true" />
      </summary>
      <div className={controls.propertyGrid}>
        {fields.map(children)}
        {extra}
      </div>
    </details>
  );
}

export default function ListingCountrySections({
  grouped,
  category,
  fields,
  answers,
  issues,
  extraStation,
  children,
}: {
  grouped: boolean;
  category: string;
  fields: PropertyField[];
  answers: Record<string, unknown>;
  issues: FieldIssues;
  extraStation: ReactNode;
  children: (field: PropertyField) => ReactNode;
}) {
  if (!grouped) return <>{fields.map(children)}</>;
  const country = ['land', 'house', 'townhouse'].includes(category);
  const primary = fields.filter(
    ({ code, required }) =>
      required ||
      core.has(code) ||
      (category === 'aparthotel' && ['rooms', 'kitchen_area'].includes(code)) ||
      (category === 'commercial' &&
        ['ceiling_height', 'building_year', 'building_type'].includes(code)),
  );
  const titles: Record<string, string> = country
    ? {}
    : {
        building:
          category === 'parking'
            ? 'Здание и этаж'
            : category === 'commercial'
              ? 'Здание и помещение'
              : 'Планировка и дом',
        security: 'Безопасность',
      };
  const groups = new Map<string, PropertyField[]>();
  for (const field of fields) {
    if (primary.includes(field)) continue;
    const id =
      sections.find((section) => section.fields.includes(field.code))?.id ??
      'other';
    const items = groups.get(id) ?? [];
    items.push(field);
    groups.set(id, items);
  }
  return (
    <>
      {primary.map(children)}
      <div className={styles.sections}>
        {sections.map((section) => {
          const items = groups.get(section.id);
          if (!items?.length) return null;
          return (
            <CountrySection
              key={section.id}
              section={{
                ...section,
                title: titles[section.id] ?? section.title,
              }}
              fields={items}
              answers={answers}
              issues={issues}
              extra={section.id === 'access' ? extraStation : null}
            >
              {children}
            </CountrySection>
          );
        })}
      </div>
    </>
  );
}
