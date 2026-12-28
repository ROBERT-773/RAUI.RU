import { readRoomDetails } from '../lib/listing-room-details';
import ListingOfferedRooms from './listing-offered-rooms';
import ListingRequiredMark from './listing-required-mark';
import { stationNames } from '../lib/nearby-metro';
import {
  Bath,
  Building2,
  ChevronDown,
  Check,
  Fence,
  Minus,
  PaintRoller,
  Plus,
  RotateCcw,
  Sofa,
  Wind,
  type LucideIcon,
} from 'lucide-react';
import {
  Fragment,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import {
  apartmentRentalAmenities,
  commercialInfrastructureLabels,
  listingFieldRule,
  isCommercialInfrastructureCode,
  supportsAccessibilitySearch,
} from '@raui/types/product';
import type { FieldIssues } from '../lib/listing-form-validation';
import {
  listingMetroSlots,
  metroAttributeCodes,
} from '../lib/listing-metro-fields';
import bathroomStyles from './listing-bathroom-counts.module.css';
import groupStyles from './listing-country-sections.module.css';
import styles from './listing-checklist.module.css';
import ListingFloorFields from './listing-floor-fields';
import ListingBuildingInput from './listing-building-input';
import ListingMeasureInput, { propertyMeasure } from './listing-measure-input';
import ListingCountrySections, { siteTags } from './listing-country-sections';
import ListingEditorAttributes, {
  CollapsedAccessibility,
  EditorSelect,
} from './listing-editor-attributes';
import editorStyles from './listing-editor-attributes.module.css';
import ListingRoomDetails from './listing-room-details';
import ListingAreaHint, { industrialLandName } from './listing-area-hint';
import { listingAttributeValue } from '../lib/labels';
import {
  accessibilityFields,
  isAccessibilityField,
} from '../lib/listing-accessibility';
import { EditorSection } from './listing-editor-shell';
import ListingAccessibilityFields from './listing-accessibility-fields';
import {
  newBuildAttributeCodes,
  newBuildFinishLabels,
  newBuildSaleContractLabels,
  newBuildStatusLabels,
} from '../lib/new-build-facts';

export interface PropertyField {
  code: string;
  name: string;
  kind: 'string' | 'number' | 'boolean' | 'enum';
  required: boolean;
  options: string[];
}
import {
  commercialLand,
  isPositiveCountField,
  listingAttributeName,
} from '../lib/listing-attribute-fields';

const amenityCodes = new Set([
  ...Object.keys(apartmentRentalAmenities),
  'kitchen_furniture',
  'room_furniture',
  'air_conditioning',
  'dishwasher',
]);
const featureIcons: Partial<Record<string, LucideIcon>> = {
  building_type: Building2,
  country_house_material: Building2,
  renovation: PaintRoller,
  commercial_finish: PaintRoller,
  bathroom: Bath,
  balcony: Fence,
  loggia: Fence,
  furniture: Sofa,
  room_furniture: Sofa,
  kitchen_furniture: Sofa,
  air_conditioning: Wind,
};
const outdoorPresenceByCount: Readonly<Record<string, string>> = {
  balcony_count: 'balcony',
  loggia_count: 'loggia',
};
const apartmentMetrics = [
  'rooms',
  'area',
  'living_area',
  'kitchen_area',
  'apartment_layout',
  'room_details',
  'floor',
  'floors',
];
const apartmentAreas = ['area', 'living_area', 'kitchen_area'];
const roomMetrics = [
  'rooms_in_apartment',
  'rooms_for_rent',
  'area',
  'room_area',
  'kitchen_area',
  'room_details',
];
const optionalLegacyApartmentSaleFields = new Set([
  'market',
  'okrug',
  'highway',
  'highway_distance',
]);
export { metroAttributeCodes } from '../lib/listing-metro-fields';
const stationFields: readonly string[] = listingMetroSlots;
const extraStationFields = listingMetroSlots.slice(2);

function PropertyCount({
  field,
  value,
  help,
  previouslyPresent,
  onChange,
  sapphire = false,
  editable = false,
  studio = false,
  allowZero = false,
  roomChips = false,
  showEmptyLabel = false,
}: {
  field: PropertyField;
  value: string;
  help?: string | undefined;
  previouslyPresent?: boolean;
  onChange?: ((code: string, value: string) => void) | undefined;
  sapphire?: boolean;
  editable?: boolean;
  studio?: boolean;
  allowZero?: boolean;
  roomChips?: boolean;
  showEmptyLabel?: boolean;
}) {
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const [editingExactCount, setEditingExactCount] = useState(false);
  const focusExactCount = useRef(false);
  const [local, setLocal] = useState(value);
  const current = onChange ? value : local;
  const existing = Number(current);
  const minimum = editable && !studio && !allowZero ? 1 : 0;
  const selectedStudio = studio && current !== '' && existing === 0;
  const count = Number.isFinite(existing)
    ? Math.min(Number.MAX_SAFE_INTEGER, Math.max(0, Math.floor(existing)))
    : 0;
  // Keep the input mounted while typing a multi-digit count such as 12.
  const showExactCount = roomChips && (count >= 6 || editingExactCount);
  useLayoutEffect(() => {
    if (showExactCount && focusExactCount.current) {
      focusExactCount.current = false;
      input.current?.focus();
      input.current?.select();
    }
  }, [showExactCount]);

  useEffect(() => {
    if (onChange) return;
    const form = input.current?.form;
    if (!form) return;
    const reset = () => setLocal(value);
    form.addEventListener('reset', reset);
    return () => form.removeEventListener('reset', reset);
  }, [onChange, value]);

  function change(next: string) {
    if (onChange) {
      onChange(field.code, next);
      return;
    }
    const control = input.current;
    if (!control) return;
    // Let the owner's existing form onChange observe a native input change.
    Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      'value',
    )?.set?.call(control, next);
    control.dispatchEvent(new Event('input', { bubbles: true }));
    setLocal(next);
  }

  function editCount(event: React.ChangeEvent<HTMLInputElement>) {
    const next = event.currentTarget.value;
    if (!onChange) {
      setLocal(next);
      return;
    }
    if (
      next === '' ||
      (/^\d+$/.test(next) && Number.isSafeInteger(Number(next)))
    )
      change(next === '' ? '' : String(Number(next)));
  }

  if (roomChips && onChange) {
    const firstOption = studio ? 0 : 1;
    return (
      <div
        role="group"
        data-metric="rooms"
        className={bathroomStyles.roomChips}
        data-studio={studio}
        aria-label="Быстрый выбор количества комнат"
        aria-describedby={help ? id + '-help' : undefined}
      >
        <span className={bathroomStyles.caption}>
          {field.name}
          {field.required && <ListingRequiredMark />}
        </span>
        <div>
          {['Студия', '1', '2', '3', '4', '5', '6+'].map((label, index) => {
            if (index < firstOption) return null;
            const active =
              current !== '' && (index === 6 ? count >= 6 : count === index);
            return (
              <button
                type="button"
                key={label}
                data-metric-focus={
                  !showExactCount && index === firstOption ? true : undefined
                }
                aria-invalid={
                  help && !showExactCount && index === firstOption
                    ? true
                    : undefined
                }
                aria-describedby={
                  help && !showExactCount && index === firstOption
                    ? id + '-help'
                    : undefined
                }
                aria-pressed={active}
                onClick={() => {
                  if (index === 6) {
                    if (showExactCount) {
                      input.current?.focus();
                      input.current?.select();
                    } else focusExactCount.current = true;
                    if (!active) change('6');
                    return;
                  }
                  setEditingExactCount(false);
                  change(active ? '' : String(index));
                }}
              >
                {label}
              </button>
            );
          })}
        </div>
        {showExactCount ? (
          <label>
            Точное количество комнат
            <input
              ref={input}
              name={field.code}
              value={current}
              type="number"
              min={6}
              inputMode="numeric"
              placeholder="Не указано"
              required={field.required}
              aria-invalid={help ? true : undefined}
              aria-describedby={help ? id + '-help' : undefined}
              onFocus={() => setEditingExactCount(true)}
              onBlur={() => setEditingExactCount(false)}
              onChange={editCount}
            />
          </label>
        ) : (
          <input name={field.code} value={current} type="hidden" />
        )}
        {help && (
          <small className={styles.help} id={id + '-help'}>
            {help}
          </small>
        )}
      </div>
    );
  }

  return (
    <div
      className={bathroomStyles.row}
      data-empty-label={showEmptyLabel || undefined}
      data-sapphire={sapphire || undefined}
      data-compact={editable || undefined}
      data-metric={editable ? field.code : undefined}
    >
      <label htmlFor={id}>
        {field.name}
        {field.required && <ListingRequiredMark />}
      </label>
      {studio && (
        <button
          type="button"
          className={bathroomStyles.studio}
          aria-pressed={selectedStudio}
          onClick={() => change(selectedStudio ? '' : '0')}
        >
          Студия
        </button>
      )}
      <div className={bathroomStyles.controls}>
        <button
          type="button"
          aria-label={`Уменьшить — ${field.name}`}
          disabled={current !== '' && existing <= minimum}
          onClick={() => change(String(Math.max(minimum, count - 1)))}
        >
          {sapphire ? <Minus size={18} aria-hidden="true" /> : '−'}
        </button>
        <input
          ref={input}
          id={id}
          name={field.code}
          type="number"
          placeholder={
            sapphire &&
            !showEmptyLabel &&
            field.code !== 'commercial_workplaces'
              ? '—'
              : 'Не указано'
          }
          readOnly={!editable}
          required={editable && field.required}
          inputMode={editable ? 'numeric' : undefined}
          min={editable ? minimum : undefined}
          aria-valuetext={selectedStudio ? 'Студия' : undefined}
          aria-required={field.required || undefined}
          aria-invalid={help ? true : undefined}
          aria-describedby={help ? `${id}-help` : undefined}
          {...(onChange ? { value } : { defaultValue: value })}
          {...(editable && { onChange: editCount })}
        />
        <button
          type="button"
          aria-label={`Увеличить — ${field.name}`}
          disabled={count >= Number.MAX_SAFE_INTEGER}
          onClick={() => change(String(count + 1))}
        >
          {sapphire ? <Plus size={18} aria-hidden="true" /> : '+'}
        </button>
        {!editable && current !== '' && (
          <button
            type="button"
            className={bathroomStyles.reset}
            aria-label={`Сбросить — ${field.name}`}
            onClick={() => {
              input.current?.focus();
              change('');
            }}
          >
            {sapphire ? <RotateCcw size={15} aria-hidden="true" /> : 'Сбросить'}
          </button>
        )}
      </div>
      {help && (
        <small className={styles.help} id={`${id}-help`}>
          {help}
        </small>
      )}
      {previouslyPresent && current === '' && (
        <small>Есть, количество не указано</small>
      )}
    </div>
  );
}

function suggestedValues(category: string, code: string): string[] {
  if (
    code === 'building_type' &&
    (category === 'commercial' || category === 'parking')
  ) {
    if (category === 'commercial')
      return [
        'Бизнес-центр',
        'Склад',
        'Торговый центр',
        'Отдельно стоящее здание',
        'Стрит-ритейл',
      ];
    return [
      'Кирпичный',
      'Монолитный',
      'Панельный',
      'Блочный',
      'Металлический',
      'Деревянный',
      'Другой',
    ];
  }
  const house = category === 'house' || category === 'townhouse';
  if (
    !house &&
    !['apartment', 'room', 'aparthotel', 'new_build', 'secondary'].includes(
      category,
    )
  )
    return [];
  if (code === 'building_type')
    return house
      ? [
          'Кирпичный',
          'Монолитно-кирпичный',
          'Деревянный',
          'Монолитный',
          'Пеноблоки',
          'Газоблоки',
          'Металл',
          'Другой',
        ]
      : [
          'Кирпичный',
          'Сталинский',
          'Монолитно-кирпичный',
          'Монолитный',
          'Панельный',
          'Блочный',
          'Деревянный',
          'Другой',
        ];
  if (code === 'bathroom')
    return house
      ? ['В доме', 'На улице']
      : ['Совмещённый', 'Раздельный', 'Более одного'];
  if (code === 'renovation')
    return ['Без ремонта', 'Косметический', 'Евроремонт', 'Дизайнерский'];
  return [];
}

export default function ListingPropertyFields({
  category,
  deal,
  attributes: savedAttributes,
  propertyFields,
  commercialType,
  dirty,
  issues = {},
  disabled,
  onCommercialTypeChange,
  onFieldChange,
  onMetricChange,
  roomCount,
  onRoomDetailsChange,
  hidden,
  apartmentSteps = false,
  ownerEditor = false,
  sapphire = false,
  autofilledFloors,
  legend = 'Характеристики объекта',
}: {
  category: string;
  deal?: string;
  attributes: Record<string, unknown>;
  propertyFields: PropertyField[];
  commercialType: unknown;
  dirty: boolean;
  issues?: FieldIssues;
  disabled: boolean;
  onCommercialTypeChange?: (value: string) => void;
  onFieldChange?: (code: string, value: string) => void;
  onMetricChange?: (code: string, value: string) => void;
  roomCount?: unknown;
  onRoomDetailsChange?: (value: string) => void;
  hidden?: boolean;
  apartmentSteps?: boolean;
  ownerEditor?: boolean;
  sapphire?: boolean;
  autofilledFloors?: string | undefined;
  legend?: string;
}) {
  const hintId = useId();
  const studioAvailable = [
    'apartment',
    'secondary',
    'new_build',
    'aparthotel',
  ].includes(category);
  const editingApartment = ownerEditor && studioAvailable;
  const rentalApartment = category === 'apartment' && deal === 'long_rent';
  const flatLayout = studioAvailable && (sapphire || editingApartment);
  const [studioConfirmation, setStudioConfirmation] = useState<string>();
  const [localMetrics, setLocalMetrics] = useState<Record<string, string>>({});
  const [resetVersion, setResetVersion] = useState(0);
  const panel = useRef<HTMLFieldSetElement>(null);
  const attributes =
    editingApartment && !onFieldChange
      ? { ...savedAttributes, ...localMetrics }
      : savedAttributes;
  const scenarioAnswers = {
    ...attributes,
    commercial_property_type:
      commercialType ?? savedAttributes.commercial_property_type,
  };
  const ruleFor = (field: PropertyField) =>
    listingFieldRule(
      deal ?? '',
      category,
      field.code,
      scenarioAnswers,
      field.kind,
    );
  const changeMetric =
    onFieldChange ??
    (editingApartment
      ? (code: string, next: string) => {
          setLocalMetrics((previous) => ({ ...previous, [code]: next }));
          if (code === 'room_details' && onRoomDetailsChange)
            onRoomDetailsChange(next);
          else onMetricChange?.(code, next);
        }
      : undefined);
  useEffect(() => {
    const form = panel.current?.form;
    if (!editingApartment || !form) return;
    function reset() {
      setStudioConfirmation(undefined);
      setLocalMetrics({});
      setResetVersion((version) => version + 1);
    }
    // Display the local decimal separator, submit a machine-readable number.
    function normalize({ formData }: FormDataEvent) {
      for (const code of apartmentAreas) {
        const value = formData.get(code);
        if (typeof value === 'string' && value.includes(',')) {
          formData.set(code, value.replace(',', '.'));
        }
      }
    }
    form.addEventListener('reset', reset);
    form.addEventListener('formdata', normalize);
    return () => {
      form.removeEventListener('reset', reset);
      form.removeEventListener('formdata', normalize);
    };
  }, [editingApartment]);
  const [extraStationOpen, setExtraStationOpen] = useState(false);
  const showExtraStation =
    extraStationOpen || Boolean(attributes.additional_metro);
  const metroFields = metroAttributeCodes.flatMap((code) =>
    propertyFields.filter((field) => field.code === code),
  );
  const country = ['house', 'townhouse', 'land'].includes(category);
  const grouped =
    (sapphire || ownerEditor) &&
    (country ||
      ['commercial', 'room', 'parking', 'aparthotel'].includes(category));
  const extraStationButton = !showExtraStation &&
    metroFields.some((field) => field.code === 'additional_metro') && (
      <button type="button" onClick={() => setExtraStationOpen(true)}>
        Добавить станцию метро
      </button>
    );
  const [landUnit, setLandUnit] = useState<'m2' | 'sotka'>('m2');
  const isCommercialLand =
    category === 'commercial' && commercialType === commercialLand;
  const elevatorCounts = propertyFields.filter(
    ({ code }) =>
      code === 'passenger_elevators' || code === 'freight_elevators',
  );
  const metrics =
    category === 'room'
      ? roomMetrics
      : category === 'new_build'
        ? [...apartmentMetrics, ...newBuildAttributeCodes]
        : studioAvailable
          ? apartmentMetrics
          : !sapphire
            ? []
            : category === 'house' || category === 'townhouse'
              ? [
                  'area',
                  'land_area',
                  'rooms',
                  'country_bedroom_count',
                  'living_area',
                  'kitchen_area',
                  'room_details',
                  'floors',
                  'country_house_material',
                  'building_type',
                  'building_year',
                ]
              : category === 'parking'
                ? [
                    'parking_unit_type',
                    'parking_facility_type',
                    'area',
                    'floor',
                    'floors',
                    'parking_status',
                  ]
                : category === 'land' || isCommercialLand
                  ? ['area', 'land_category', 'land_status']
                  : category === 'commercial'
                    ? [
                        'area',
                        'ceiling_height',
                        'floor',
                        'floors',
                        'building_type',
                        'building_year',
                      ]
                    : [];
  const hasRoomArea =
    category === 'room' &&
    propertyFields.some(({ code }) => code === 'room_area');
  const Sections = flatLayout
    ? ListingEditorAttributes
    : ListingCountrySections;
  const layout = String(attributes.room_details ?? '');
  const hasBreakdown = hasRoomArea && readRoomDetails(layout).length > 1;
  const separateRooms =
    hasRoomArea &&
    onFieldChange &&
    (ownerEditor || sapphire) &&
    (deal !== 'short_rent' || hasBreakdown) &&
    propertyFields.some((f) => f.code === 'room_details');
  const multipleRooms = separateRooms && hasBreakdown;
  const overallLayout =
    rentalApartment &&
    propertyFields.some(
      (field) => field.code === 'apartment_layout' && ruleFor(field).visible,
    )
      ? String(attributes.apartment_layout ?? '')
      : '';
  const filledLayout = (layout !== '' && layout !== '[]') || !!overallLayout;
  const layoutSnapshot = JSON.stringify([layout, overallLayout]);
  const studio =
    (sapphire || editingApartment) &&
    studioAvailable &&
    !filledLayout &&
    String(attributes.rooms) === '0';
  const bathroomInPlan =
    sapphire &&
    onFieldChange &&
    !studio &&
    category !== 'room' &&
    propertyFields.some(({ code }) => code === 'room_details') &&
    propertyFields.some(
      ({ code, kind }) => code === 'bathroom_area' && kind === 'number',
    );
  const arrangedFields = metrics.length
    ? [
        ...metrics.flatMap((code) =>
          propertyFields.filter((field) => field.code === code),
        ),
        ...propertyFields.filter(
          ({ code }) =>
            !metrics.includes(code) && !(hasRoomArea && code === 'rooms'),
        ),
      ]
    : propertyFields;
  const orderedFields = arrangedFields.some(({ code }) => code === 'elevator')
    ? arrangedFields
        .filter((field) => !elevatorCounts.includes(field))
        .flatMap((field) =>
          field.code === 'elevator' ? [field, ...elevatorCounts] : [field],
        )
    : arrangedFields;
  const accessible = supportsAccessibilitySearch(category)
    ? accessibilityFields(propertyFields)
    : [];
  const infrastructureFields =
    category === 'commercial' && !isCommercialLand
      ? propertyFields.flatMap(({ code, kind }) =>
          kind === 'boolean' && isCommercialInfrastructureCode(code)
            ? [code]
            : [],
        )
      : [];
  const bathroomCounts =
    flatLayout || (apartmentSteps && studioAvailable)
      ? propertyFields.filter(
          ({ code, kind }) =>
            kind === 'number' &&
            (code === 'combined_bathrooms' || code === 'separate_bathrooms'),
        )
      : [];
  const bathroomAnchor = bathroomCounts.length
    ? orderedFields.find(
        (field) => field.code === 'bathroom' || bathroomCounts.includes(field),
      )
    : undefined;
  const outdoorCounts = propertyFields.filter(
    ({ code, kind }) => kind === 'number' && outdoorPresenceByCount[code],
  );
  const outdoorPresence = outdoorCounts.map(
    ({ code }) => outdoorPresenceByCount[code]!,
  );
  const isOutdoorField = (field: PropertyField) =>
    outdoorPresence.includes(field.code) || outdoorCounts.includes(field);
  const outdoorAnchor = orderedFields.find(isOutdoorField);
  const floorFields =
    (sapphire || editingApartment) && changeMetric
      ? orderedFields.filter(
          (field) =>
            field.kind === 'number' &&
            (field.code === 'floor' || field.code === 'floors') &&
            ruleFor(field).visible,
        )
      : [];
  const accessPanel = accessible.length > 0 && (
    <ListingAccessibilityFields
      fields={accessible}
      attributes={attributes}
      issues={issues}
      onFieldChange={onFieldChange}
    />
  );
  return (
    <fieldset disabled={disabled} hidden={hidden} ref={panel}>
      <legend>
        <span tabIndex={-1}>{legend}</span>
      </legend>
      {metroFields.some(({ code }) => stationFields.includes(code)) && (
        <datalist id={hintId + '-stations'}>
          {stationNames.map((name) => (
            <option key={name} value={name} />
          ))}
        </datalist>
      )}
      {propertyFields.some((field) => field.required) && (
        <p>
          <ListingRequiredMark /> Обязательные поля
        </p>
      )}
      <div
        className={`${styles.propertyGrid}${apartmentSteps ? ' ' + styles.apartmentGrid : ''}${editingApartment ? ' ' + editorStyles.metrics : ''}`}
        onChange={
          editingApartment && !onFieldChange && onMetricChange
            ? (event) => {
                // The parent also handles ordinary uncontrolled fields. A normalized
                // value (or a pending studio confirmation) takes precedence here.
                const field = event.target;
                if (
                  field instanceof HTMLInputElement &&
                  apartmentMetrics.includes(field.name)
                )
                  event.stopPropagation();
              }
            : undefined
        }
      >
        <Sections
          grouped={grouped}
          category={category}
          rentalApartment={rentalApartment}
          collapseOptionalAreas={sapphire && !ownerEditor}
          bathroomInPlan={!!bathroomInPlan}
          answers={attributes}
          issues={issues}
          extraStation={extraStationButton}
          fields={orderedFields
            .filter((field) => ruleFor(field).visible)
            .filter(
              ({ code }) =>
                !metroAttributeCodes.includes(code) &&
                !(studio && code === 'room_details') &&
                !(bathroomInPlan && code === 'bathroom_area') &&
                !isAccessibilityField(code) &&
                !isCommercialInfrastructureCode(code),
            )
            .concat(metroFields)}
        >
          {(field) => {
            if (
              multipleRooms &&
              (field.code === 'room_area' || field.code === 'rooms_for_rent')
            )
              return null;
            if (separateRooms && field.code === 'room_details') {
              return (
                <ListingOfferedRooms
                  key={field.code}
                  values={attributes}
                  deal={deal ?? 'sale'}
                  change={onFieldChange}
                  help={
                    issues.room_details ??
                    (multipleRooms
                      ? (issues.rooms_for_rent ?? issues.room_area)
                      : undefined)
                  }
                />
              );
            }
            if (
              (sapphire ||
                ((editingApartment || rentalApartment) &&
                  field.code === 'rooms') ||
                (ownerEditor &&
                  category === 'room' &&
                  isPositiveCountField(field.code))) &&
              changeMetric &&
              field.kind === 'number' &&
              (field.code === 'rooms' ||
                isPositiveCountField(field.code) ||
                (field.code.startsWith('commercial_') &&
                  ruleFor(field).control === 'stepper')) &&
              ruleFor(field).visible
            ) {
              const offersStudio = studioAvailable && field.code === 'rooms';
              return (
                <Fragment key={field.code}>
                  <PropertyCount
                    sapphire
                    editable
                    allowZero={field.code === 'commercial_water_points'}
                    studio={offersStudio}
                    roomChips={
                      field.code === 'rooms' &&
                      ruleFor(field).control === 'chips'
                    }
                    field={field}
                    value={String(attributes[field.code] ?? '')}
                    help={issues[field.code]}
                    onChange={(code, next) => {
                      if (
                        offersStudio &&
                        next !== '' &&
                        Number(next) === 0 &&
                        filledLayout
                      ) {
                        setStudioConfirmation(layoutSnapshot);
                        return;
                      }
                      setStudioConfirmation(undefined);
                      // Leave an invalid count editable. Converting it to cards
                      // would hide the counter before the user can correct it.
                      if (
                        separateRooms &&
                        !multipleRooms &&
                        deal === 'long_rent' &&
                        (code === 'rooms_for_rent' ||
                          code === 'rooms_in_apartment')
                      ) {
                        const offered = Number(
                          code === 'rooms_for_rent'
                            ? next
                            : attributes.rooms_for_rent,
                        );
                        const total = Number(
                          code === 'rooms_in_apartment'
                            ? next
                            : attributes.rooms_in_apartment,
                        );
                        if (
                          Number.isInteger(offered) &&
                          offered > 1 &&
                          offered <= 40 &&
                          offered <= total
                        ) {
                          const rows = readRoomDetails(layout);
                          if (Number(attributes.room_area) > 0)
                            rows[0] = {
                              ...rows[0],
                              area: Number(attributes.room_area),
                            };
                          while (rows.length < offered) rows.push({});
                          changeMetric('room_details', JSON.stringify(rows));
                        }
                      }
                      changeMetric(code, next);
                    }}
                  />
                  {offersStudio && studioConfirmation === layoutSnapshot && (
                    <div className={bathroomStyles.confirm}>
                      <p role="status">
                        {overallLayout
                          ? 'При выборе студии удалятся планировка квартиры и сведения об отдельных комнатах.'
                          : 'При выборе студии удалятся площади и планировка отдельных комнат.'}
                      </p>
                      <button
                        type="button"
                        onClick={() => {
                          if (overallLayout)
                            changeMetric('apartment_layout', '');
                          if (layout) changeMetric('room_details', '');
                          changeMetric('rooms', '0');
                          setStudioConfirmation(undefined);
                        }}
                      >
                        Выбрать студию
                      </button>
                      <button
                        type="button"
                        onClick={() => setStudioConfirmation(undefined)}
                      >
                        Оставить комнаты
                      </button>
                    </div>
                  )}
                </Fragment>
              );
            }
            if (changeMetric && floorFields.includes(field)) {
              if (field !== floorFields[0]) return null;
              return (
                <ListingFloorFields
                  key={'floor-fields-' + resetVersion}
                  showEmptyLabel={rentalApartment}
                  fields={floorFields}
                  attributes={attributes}
                  autofilledFloors={autofilledFloors}
                  issues={issues}
                  onChange={changeMetric}
                />
              );
            }
            if (
              editingApartment &&
              (field.code === 'okrug' ||
                field.code === 'parking' ||
                field.code === 'elevator')
            ) {
              return (
                <EditorSelect
                  key={field.code}
                  field={field}
                  value={String(attributes[field.code] ?? '')}
                  help={issues[field.code]}
                  onChange={onFieldChange}
                />
              );
            }
            if (
              (editingApartment || (rentalApartment && sapphire)) &&
              elevatorCounts.includes(field) &&
              field.kind === 'number'
            ) {
              return (
                <PropertyCount
                  key={field.code}
                  field={field}
                  sapphire
                  editable
                  allowZero
                  showEmptyLabel={rentalApartment}
                  value={String(attributes[field.code] ?? '')}
                  help={issues[field.code]}
                  onChange={onFieldChange}
                />
              );
            }
            if (
              !field.required &&
              ((apartmentSteps &&
                deal === 'sale' &&
                optionalLegacyApartmentSaleFields.has(field.code)) ||
                (editingApartment &&
                  ['highway', 'highway_distance', 'gated_territory'].includes(
                    field.code,
                  )))
            ) {
              const storedValue = attributes[field.code];
              return (editingApartment || !onFieldChange) &&
                storedValue != null ? (
                <input
                  key={field.code}
                  type="hidden"
                  name={field.code}
                  value={String(storedValue)}
                />
              ) : null;
            }
            if (outdoorAnchor && isOutdoorField(field)) {
              if (field !== outdoorAnchor) return null;
              return (
                <fieldset key="outdoor-counts" className={bathroomStyles.group}>
                  <legend>
                    {sapphire && (
                      <Fence
                        className={bathroomStyles.icon}
                        size={18}
                        aria-hidden="true"
                      />
                    )}
                    Балконы и лоджии
                  </legend>
                  {outdoorCounts.map((countField) => {
                    const presenceCode =
                      outdoorPresenceByCount[countField.code]!;
                    const presence = String(attributes[presenceCode] ?? '');
                    return (
                      <div key={countField.code}>
                        {propertyFields.some(
                          ({ code }) => code === presenceCode,
                        ) && (
                          <input
                            type="hidden"
                            name={presenceCode}
                            value={presence}
                          />
                        )}
                        <PropertyCount
                          showEmptyLabel={rentalApartment}
                          sapphire={sapphire}
                          field={countField}
                          value={String(attributes[countField.code] ?? '')}
                          help={issues[countField.code]}
                          previouslyPresent={presence === 'true'}
                          onChange={onFieldChange}
                        />
                      </div>
                    );
                  })}
                </fieldset>
              );
            }
            if (
              bathroomAnchor &&
              (field.code === 'bathroom' || bathroomCounts.includes(field))
            ) {
              if (field !== bathroomAnchor) return null;
              return (
                <fieldset
                  key="bathroom-counts"
                  className={bathroomStyles.group}
                >
                  <legend>
                    {sapphire && (
                      <Bath
                        className={bathroomStyles.icon}
                        size={18}
                        aria-hidden="true"
                      />
                    )}
                    Санузел
                  </legend>
                  {propertyFields.some(({ code }) => code === 'bathroom') && (
                    <input
                      type="hidden"
                      name="bathroom"
                      value={String(attributes.bathroom ?? '')}
                    />
                  )}
                  {bathroomCounts.map((countField) => (
                    <PropertyCount
                      showEmptyLabel={rentalApartment}
                      sapphire={sapphire}
                      key={countField.code}
                      field={countField}
                      value={String(attributes[countField.code] ?? '')}
                      help={issues[countField.code]}
                      onChange={onFieldChange}
                    />
                  ))}
                </fieldset>
              );
            }
            if (field.code.startsWith('additional_metro') && !showExtraStation)
              return null;
            const extraStation = extraStationFields.find(
              (slot) =>
                field.code === slot || field.code.startsWith(`${slot}_`),
            );
            if (extraStation && !attributes[extraStation]) return null;
            const value = String(attributes[field.code] ?? '');
            if (field.code === 'room_details') {
              const change = changeMetric
                ? (next: string) => changeMetric(field.code, next)
                : onRoomDetailsChange;
              return (
                <ListingRoomDetails
                  key={field.code}
                  value={value}
                  hideArea={hasRoomArea}
                  overallLayout={overallLayout}
                  {...(sapphire &&
                    onFieldChange &&
                    category !== 'room' && {
                      areas: {
                        total: String(attributes.area ?? ''),
                        kitchen: propertyFields.some(
                          ({ code }) => code === 'kitchen_area',
                        )
                          ? String(attributes.kitchen_area ?? '')
                          : undefined,

                        bathroom: bathroomInPlan
                          ? String(attributes.bathroom_area ?? '')
                          : undefined,
                        bathroomHelp: issues.bathroom_area,
                        multipleBathrooms:
                          Number(attributes.combined_bathrooms ?? 0) +
                            Number(attributes.separate_bathrooms ?? 0) >
                          1,
                        onBathroomChange: (value: string) =>
                          onFieldChange('bathroom_area', value),
                      },
                    })}
                  count={
                    category === 'room' ? 1 : (roomCount ?? attributes.rooms)
                  }
                  {...(change && { onChange: change })}
                  {...(issues[field.code] && { help: issues[field.code] })}
                />
              );
            }
            if (
              (field.code === 'water_source' ||
                field.code === 'sewerage_type') &&
              !ruleFor(field).visible
            )
              return null;
            const landArea =
              field.code === 'land_area' ||
              (field.code === 'area' &&
                (category === 'land' || isCommercialLand));
            const changeArea = onFieldChange ?? onMetricChange;
            const inSotkas = landArea && landUnit === 'sotka' && !!changeArea;
            const editorArea =
              editingApartment && apartmentAreas.includes(field.code);
            const measure =
              field.code === 'room_area' ||
              editorArea ||
              (sapphire && apartmentAreas.includes(field.code)) ||
              (grouped && (country || landArea)) ||
              field.code === 'highway_distance' ||
              field.code === 'commercial_power_kw'
                ? propertyMeasure(field.code, inSotkas)
                : undefined;
            const siteTag =
              grouped &&
              country &&
              siteTags.has(field.code) &&
              field.kind === 'boolean' &&
              !field.required;
            const suggestions =
              field.kind === 'string'
                ? suggestedValues(category, field.code)
                : [];
            const options = suggestions.length
              ? [...new Set([...suggestions, ...(value ? [value] : [])])]
              : field.code === 'land_status' &&
                  (category === 'land' || isCommercialLand) &&
                  value !== 'Земля промназначения'
                ? field.options.filter(
                    (option) => option !== 'Земля промназначения',
                  )
                : field.options;
            const optionLabels: Record<string, string> | undefined =
              field.code === 'new_build_completion_status'
                ? newBuildStatusLabels
                : field.code === 'new_build_finish'
                  ? newBuildFinishLabels
                  : field.code === 'new_build_sale_contract'
                    ? newBuildSaleContractLabels
                    : undefined;
            const completionYear = field.code === 'new_build_completion_year';
            const completionQuarter =
              field.code === 'new_build_completion_quarter';
            const wholeNumber =
              isPositiveCountField(field.code) ||
              completionYear ||
              completionQuarter ||
              metroAttributeCodes.includes(field.code);
            const show = ruleFor(field).visible;
            const help = issues[field.code];
            if (
              field.kind === 'number' &&
              (field.code === 'building_year' ||
                field.code === 'ceiling_height')
            ) {
              return (
                <ListingBuildingInput
                  key={field.code}
                  field={field}
                  value={value}
                  hidden={!show}
                  help={help}
                  onChange={onFieldChange}
                />
              );
            }
            const Icon = sapphire ? featureIcons[field.code] : undefined;
            const kitchenHintId =
              field.code === 'kitchen_area' ? hintId + '-kitchen' : undefined;
            const describedBy = [help && hintId + field.code, kitchenHintId]
              .filter(Boolean)
              .join(' ');
            const valid = {
              'aria-invalid': help ? (true as const) : undefined,
              'aria-describedby': describedBy || undefined,
            };
            return (
              <div
                key={field.code}
                data-compact={field.kind === 'number' || undefined}
                data-commercial-metric={
                  category === 'commercial' ? field.code : undefined
                }
                data-site-tag={siteTag || undefined}
                data-land-area={
                  sapphire && landArea && changeArea ? true : undefined
                }
                className={
                  sapphire &&
                  (field.code === 'kitchen_area' ||
                    field.code === 'living_area')
                    ? bathroomStyles.measure
                    : undefined
                }
                data-metric={
                  apartmentMetrics.includes(field.code) ? field.code : undefined
                }
                hidden={!show}
                style={show ? undefined : { display: 'none' }}
              >
                {sapphire &&
                  (field.code === 'living_area' ||
                    field.code === 'kitchen_area') && (
                    <ListingAreaHint code={field.code} />
                  )}
                {field.kind === 'boolean' &&
                !field.required &&
                (amenityCodes.has(field.code) || siteTag) ? (
                  <label className={styles.choice}>
                    <input
                      {...valid}
                      type="checkbox"
                      name={field.code}
                      value="true"
                      disabled={!show}
                      {...(onFieldChange
                        ? {
                            checked: value === 'true',
                            onChange: (event) =>
                              onFieldChange(
                                field.code,
                                event.target.checked ? 'true' : '',
                              ),
                          }
                        : { defaultChecked: value === 'true' })}
                    />
                    <span>
                      {Icon && (
                        <Icon
                          aria-hidden="true"
                          size={17}
                          className={bathroomStyles.icon}
                        />
                      )}
                      {siteTag &&
                        (value === 'true' ? (
                          <Check size={16} aria-hidden="true" />
                        ) : (
                          <Plus size={16} aria-hidden="true" />
                        ))}
                      {field.name}
                    </span>
                    {!onFieldChange && (
                      <input
                        type="hidden"
                        name={field.code}
                        disabled={!show}
                        value={value === 'false' ? 'false' : ''}
                      />
                    )}
                  </label>
                ) : grouped &&
                  ruleFor(field).control === 'select' &&
                  field.kind === 'enum' &&
                  onFieldChange ? (
                  <div className={styles.landClass}>
                    <label htmlFor={hintId + '-select-' + field.code}>
                      {listingAttributeName(field, isCommercialLand, category)}
                      {field.required && ' *'}
                    </label>
                    {value === 'industrial' && (
                      <ListingAreaHint code="industrial" />
                    )}
                    <select
                      {...valid}
                      id={hintId + '-select-' + field.code}
                      name={field.code}
                      required={field.required}
                      value={value}
                      title={
                        value === 'industrial' ? industrialLandName : undefined
                      }
                      onChange={(event) =>
                        onFieldChange(field.code, event.currentTarget.value)
                      }
                    >
                      <option value="" disabled={field.required}>
                        Не указано
                      </option>
                      {options.map((option) => (
                        <option
                          key={option}
                          value={option}
                          title={
                            option === 'industrial'
                              ? industrialLandName
                              : undefined
                          }
                        >
                          {listingAttributeValue(field.code, option)}
                        </option>
                      ))}
                    </select>
                  </div>
                ) : field.kind === 'enum' ||
                  field.kind === 'boolean' ||
                  suggestions.length > 0 ? (
                  <fieldset
                    className={styles.choices}
                    disabled={!show}
                    {...valid}
                  >
                    <legend>
                      {Icon && (
                        <Icon
                          aria-hidden="true"
                          size={18}
                          className={bathroomStyles.icon}
                        />
                      )}
                      {listingAttributeName(field, isCommercialLand, category)}
                      {field.required && <ListingRequiredMark />}
                    </legend>
                    <div>
                      {[
                        ...(!field.required
                          ? [{ value: '', label: 'Не указано' }]
                          : []),
                        ...(field.kind === 'boolean'
                          ? [
                              { value: 'true', label: 'Да' },
                              { value: 'false', label: 'Нет' },
                            ]
                          : options.map((option) => ({
                              value: option,
                              label:
                                field.code === 'apartment_layout' &&
                                option === 'Свободная'
                                  ? 'Свободная планировка'
                                  : (optionLabels?.[option] ??
                                    listingAttributeValue(field.code, option)),
                            }))),
                      ].map((option) => (
                        <label key={option.value} className={styles.choice}>
                          <input
                            type="radio"
                            name={field.code}
                            value={option.value}
                            {...(onFieldChange
                              ? { checked: value === option.value }
                              : { defaultChecked: value === option.value })}
                            required={field.required}
                            onChange={
                              onFieldChange
                                ? (event) =>
                                    onFieldChange(
                                      field.code,
                                      event.target.value,
                                    )
                                : field.code === 'commercial_property_type'
                                  ? (event) =>
                                      onCommercialTypeChange?.(
                                        event.target.value,
                                      )
                                  : undefined
                            }
                          />
                          <span>{option.label}</span>
                        </label>
                      ))}
                    </div>
                  </fieldset>
                ) : (
                  <label>
                    <span className={bathroomStyles.caption}>
                      {inSotkas
                        ? 'Площадь участка, сотки'
                        : listingAttributeName(
                            field,
                            isCommercialLand,
                            category,
                          )}
                      {field.required && <ListingRequiredMark />}
                    </span>{' '}
                    {(sapphire ||
                      editorArea ||
                      field.code === 'room_area' ||
                      field.code === 'commercial_power_kw') &&
                    measure &&
                    field.kind === 'number' &&
                    changeMetric ? (
                      <ListingMeasureInput
                        {...valid}
                        kind={measure}
                        name={inSotkas ? undefined : field.code}
                        disabled={!show}
                        required={field.required}
                        value={editorArea ? value.replace(',', '.') : value}
                        onValueChange={(raw) => changeMetric(field.code, raw)}
                      />
                    ) : (
                      <input
                        {...valid}
                        list={
                          stationFields.includes(field.code)
                            ? hintId + '-stations'
                            : undefined
                        }
                        name={inSotkas ? undefined : field.code}
                        disabled={!show}
                        required={field.required}
                        type={field.kind === 'number' ? 'number' : 'text'}
                        step={
                          field.kind === 'number'
                            ? wholeNumber
                              ? 1
                              : 'any'
                            : undefined
                        }
                        min={
                          completionYear
                            ? 1900
                            : wholeNumber && field.kind === 'number'
                              ? 1
                              : ['area', 'land_area'].includes(field.code)
                                ? inSotkas
                                  ? 0.0001
                                  : 0.01
                                : field.code === 'kitchen_area' ||
                                    field.code === 'room_area'
                                  ? 0
                                  : undefined
                        }
                        max={
                          completionYear
                            ? 2200
                            : completionQuarter
                              ? 4
                              : undefined
                        }
                        maxLength={field.kind === 'string' ? 2000 : undefined}
                        {...(landArea && changeArea
                          ? {
                              value:
                                inSotkas && value !== ''
                                  ? Number(
                                      (Number(value) / 100).toPrecision(15),
                                    )
                                  : value,
                              onChange: (
                                event: React.ChangeEvent<HTMLInputElement>,
                              ) => {
                                const raw = event.target.value;
                                changeArea(
                                  field.code,
                                  inSotkas && raw !== ''
                                    ? String(
                                        Number(
                                          (Number(raw) * 100).toPrecision(15),
                                        ),
                                      )
                                    : raw,
                                );
                              },
                            }
                          : onFieldChange
                            ? {
                                value,
                                onChange: (event) =>
                                  onFieldChange(field.code, event.target.value),
                              }
                            : { defaultValue: value })}
                      />
                    )}
                  </label>
                )}
                {kitchenHintId && (
                  <small id={kitchenHintId} hidden={sapphire}>
                    Укажите 0, если отдельной кухни нет.
                  </small>
                )}
                {landArea && changeArea && (
                  <>
                    {inSotkas && (
                      <input
                        type="hidden"
                        name={field.code}
                        disabled={!show}
                        value={value}
                      />
                    )}
                    <button
                      type="button"
                      onClick={() => setLandUnit(inSotkas ? 'm2' : 'sotka')}
                    >
                      {inSotkas ? 'Ввести в м²' : 'Ввести в сотках'}
                    </button>
                  </>
                )}
                {help && (
                  <small className={styles.help} id={hintId + field.code}>
                    {help}
                  </small>
                )}
              </div>
            );
          }}
        </Sections>
      </div>
      {accessPanel &&
        (!accessible.some((field) => field.required) ? (
          <CollapsedAccessibility
            fields={accessible}
            answers={attributes}
            issues={issues}
          >
            {accessPanel}
          </CollapsedAccessibility>
        ) : (
          <EditorSection label="Доступная среда" enabled={ownerEditor}>
            {accessPanel}
          </EditorSection>
        ))}
      {infrastructureFields.length > 0 && (
        <div className={groupStyles.sections}>
          <details className={groupStyles.card}>
            <summary>
              <Building2 size={17} aria-hidden="true" />
              Инфраструктура
              <small>
                {
                  infrastructureFields.filter(
                    (code) =>
                      attributes[code] != null && attributes[code] !== '',
                  ).length
                }{' '}
                / {infrastructureFields.length}
              </small>
              <ChevronDown size={16} aria-hidden="true" />
            </summary>
            <div className={styles.infrastructureGrid}>
              {infrastructureFields.map((code) => {
                const value = String(attributes[code] ?? '');
                const help = issues[code];
                const helpId = hintId + code;
                return (
                  <div key={code}>
                    <label>
                      {commercialInfrastructureLabels[code]}
                      <select
                        name={code}
                        aria-invalid={Boolean(help) || undefined}
                        aria-describedby={help ? helpId : undefined}
                        {...(onFieldChange
                          ? {
                              value,
                              onChange: (event) =>
                                onFieldChange(code, event.currentTarget.value),
                            }
                          : { defaultValue: value })}
                      >
                        <option value="">Не указано</option>
                        <option value="true">Да</option>
                        <option value="false">Нет</option>
                      </select>
                    </label>
                    {help && (
                      <small className={styles.help} id={helpId}>
                        {help}
                      </small>
                    )}
                  </div>
                );
              })}
            </div>
          </details>
        </div>
      )}
      {!ownerEditor && !onFieldChange && (
        <button>Сохранить характеристики</button>
      )}
      {dirty && <button type="reset">Отменить правки характеристик</button>}
      {!grouped && extraStationButton}
    </fieldset>
  );
}
