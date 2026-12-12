import { stationNames } from '../lib/nearby-metro';
import { useEffect, useId, useRef, useState } from 'react';
import {
  commercialInfrastructureLabels,
  isCommercialInfrastructureCode,
} from '@raui/types/product';
import type { FieldIssues } from '../lib/listing-form-validation';
import {
  listingMetroSlots,
  metroAttributeCodes,
} from '../lib/listing-metro-fields';
import bathroomStyles from './listing-bathroom-counts.module.css';
import styles from './listing-checklist.module.css';
import ListingRoomDetails from './listing-room-details';
import { listingAttributeValue } from '../lib/labels';
import {
  accessibilityFields,
  isAccessibilityField,
} from '../lib/listing-accessibility';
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
  listingAttributeFields,
  listingAttributeName,
} from '../lib/listing-attribute-fields';

const amenityCodes = new Set([
  'kitchen_furniture',
  'room_furniture',
  'air_conditioning',
  'dishwasher',
]);
const outdoorPresenceByCount: Readonly<Record<string, string>> = {
  balcony_count: 'balcony',
  loggia_count: 'loggia',
};
const apartmentMetrics = [
  'rooms',
  'area',
  'living_area',
  'kitchen_area',
  'room_details',
  'floor',
  'floors',
];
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
}: {
  field: PropertyField;
  value: string;
  help?: string | undefined;
  previouslyPresent?: boolean;
  onChange?: ((code: string, value: string) => void) | undefined;
}) {
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const [local, setLocal] = useState(value);
  const current = onChange ? value : local;
  const existing = Number(current);
  const count = Number.isFinite(existing)
    ? Math.min(Number.MAX_SAFE_INTEGER, Math.max(0, Math.floor(existing)))
    : 0;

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

  return (
    <div className={bathroomStyles.row}>
      <label htmlFor={id}>
        {field.name}
        {field.required && <span className={styles.requiredMark}> *</span>}
      </label>
      <div className={bathroomStyles.controls}>
        <button
          type="button"
          aria-label={`Уменьшить — ${field.name}`}
          disabled={current !== '' && existing === 0}
          onClick={() => change(String(Math.max(0, count - 1)))}
        >
          −
        </button>
        <input
          ref={input}
          id={id}
          name={field.code}
          type="number"
          placeholder="Не указано"
          readOnly
          aria-required={field.required || undefined}
          aria-invalid={help ? true : undefined}
          aria-describedby={help ? `${id}-help` : undefined}
          {...(onChange ? { value } : { defaultValue: value })}
        />
        <button
          type="button"
          aria-label={`Увеличить — ${field.name}`}
          disabled={count >= Number.MAX_SAFE_INTEGER}
          onClick={() => change(String(count + 1))}
        >
          +
        </button>
        {current !== '' && (
          <button
            type="button"
            className={bathroomStyles.reset}
            aria-label={`Сбросить — ${field.name}`}
            onClick={() => {
              input.current?.focus();
              change('');
            }}
          >
            Сбросить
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
          'Деревянный',
          'Монолитный',
          'Пеноблоки',
          'Газоблоки',
          'Металл',
          'Другой',
        ]
      : [
          'Кирпичный',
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
  attributes,
  propertyFields,
  commercialType,
  dirty,
  issues = {},
  disabled,
  onCommercialTypeChange,
  onFieldChange,
  onLandAreaChange,
  roomCount,
  onRoomDetailsChange,
  hidden,
  apartmentSteps = false,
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
  onLandAreaChange?: (code: string, value: string) => void;
  roomCount?: unknown;
  onRoomDetailsChange?: (value: string) => void;
  hidden?: boolean;
  apartmentSteps?: boolean;
  legend?: string;
}) {
  const hintId = useId();
  const [extraStationOpen, setExtraStationOpen] = useState(false);
  const showExtraStation =
    extraStationOpen || Boolean(attributes.additional_metro);
  const metroFields = metroAttributeCodes.flatMap((code) =>
    propertyFields.filter((field) => field.code === code),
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
        : apartmentSteps
          ? apartmentMetrics
          : [];
  const hasRoomArea =
    category === 'room' &&
    propertyFields.some(({ code }) => code === 'room_area');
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
  const accessible = accessibilityFields(propertyFields);
  const infrastructureFields =
    category === 'commercial'
      ? propertyFields.flatMap(({ code, kind }) =>
          kind === 'boolean' && isCommercialInfrastructureCode(code)
            ? [code]
            : [],
        )
      : [];
  const bathroomCounts = apartmentSteps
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
  return (
    <fieldset disabled={disabled} hidden={hidden}>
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
        <p>Поля со звёздочкой обязательны.</p>
      )}
      <div
        className={`${styles.propertyGrid}${apartmentSteps ? ' ' + styles.apartmentGrid : ''}`}
      >
        {orderedFields
          .filter(
            ({ code }) =>
              !metroAttributeCodes.includes(code) &&
              !isAccessibilityField(code) &&
              !isCommercialInfrastructureCode(code),
          )
          .concat(metroFields)
          .map((field) => {
            if (
              apartmentSteps &&
              deal === 'sale' &&
              !field.required &&
              optionalLegacyApartmentSaleFields.has(field.code)
            ) {
              const storedValue = attributes[field.code];
              return !onFieldChange && storedValue != null ? (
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
                  <legend>Балконы и лоджии</legend>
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
                  <legend>Санузел</legend>
                  {propertyFields.some(({ code }) => code === 'bathroom') && (
                    <input
                      type="hidden"
                      name="bathroom"
                      value={String(attributes.bathroom ?? '')}
                    />
                  )}
                  {bathroomCounts.map((countField) => (
                    <PropertyCount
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
              const change = onFieldChange
                ? (next: string) => onFieldChange(field.code, next)
                : onRoomDetailsChange;
              return (
                <ListingRoomDetails
                  key={field.code}
                  value={value}
                  hideArea={hasRoomArea}
                  count={
                    category === 'room' ? 1 : (roomCount ?? attributes.rooms)
                  }
                  {...(change && { onChange: change })}
                  {...(issues[field.code] && { help: issues[field.code] })}
                />
              );
            }
            const landArea =
              field.code === 'land_area' ||
              (field.code === 'area' &&
                (category === 'land' || isCommercialLand));
            const changeArea = onFieldChange ?? onLandAreaChange;
            const inSotkas = landArea && landUnit === 'sotka' && !!changeArea;
            const suggestions =
              field.kind === 'string'
                ? suggestedValues(category, field.code)
                : [];
            const options = suggestions.length
              ? [...new Set([...suggestions, ...(value ? [value] : [])])]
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
            const show =
              listingAttributeFields(category, [field], commercialType).length >
              0;
            const help = issues[field.code];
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
                data-metric={
                  apartmentMetrics.includes(field.code) ? field.code : undefined
                }
                hidden={!show}
                style={show ? undefined : { display: 'none' }}
              >
                {field.kind === 'boolean' &&
                !field.required &&
                amenityCodes.has(field.code) ? (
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
                    <span>{field.name}</span>
                    {!onFieldChange && (
                      <input
                        type="hidden"
                        name={field.code}
                        disabled={!show}
                        value={value === 'false' ? 'false' : ''}
                      />
                    )}
                  </label>
                ) : field.kind === 'enum' ||
                  field.kind === 'boolean' ||
                  suggestions.length > 0 ? (
                  <fieldset
                    className={styles.choices}
                    disabled={!show}
                    {...valid}
                  >
                    <legend>
                      {listingAttributeName(field, isCommercialLand, category)}
                      {field.required && (
                        <span className={styles.requiredMark}> *</span>
                      )}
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
                                optionLabels?.[option] ??
                                listingAttributeValue(field.code, option),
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
                    {inSotkas
                      ? 'Площадь участка, сотки'
                      : listingAttributeName(field, isCommercialLand, category)}
                    {field.required && (
                      <span className={styles.requiredMark}> *</span>
                    )}{' '}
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
                                ? Number((Number(value) / 100).toPrecision(15))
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
                  </label>
                )}
                {kitchenHintId && (
                  <small id={kitchenHintId}>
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
          })}
      </div>
      <ListingAccessibilityFields
        fields={accessible}
        attributes={attributes}
        issues={issues}
        onFieldChange={onFieldChange}
      />
      {infrastructureFields.length > 0 && (
        <details className={styles.infrastructureFields}>
          <summary>Инфраструктура</summary>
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
      )}
      {!onFieldChange && <button>Сохранить характеристики</button>}
      {dirty && <button type="reset">Отменить правки характеристик</button>}
      {!showExtraStation &&
        metroFields.some((field) => field.code === 'additional_metro') && (
          <button type="button" onClick={() => setExtraStationOpen(true)}>
            Добавить станцию метро
          </button>
        )}
    </fieldset>
  );
}
