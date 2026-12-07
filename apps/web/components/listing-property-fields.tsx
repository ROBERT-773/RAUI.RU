import { stationNames } from '../lib/nearby-metro';
import { useEffect, useId, useRef, useState } from 'react';
import type { FieldIssues } from '../lib/listing-form-validation';
import {
  listingMetroSlots,
  metroAttributeCodes,
} from '../lib/listing-metro-fields';
import bathroomStyles from './listing-bathroom-counts.module.css';
import styles from './listing-checklist.module.css';
import ListingRoomDetails from './listing-room-details';

export interface PropertyField {
  code: string;
  name: string;
  kind: 'string' | 'number' | 'boolean' | 'enum';
  required: boolean;
  options: string[];
}
import {
  commercialLand,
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
        {field.required && ' *'}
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
  const orderedFields = propertyFields.some(({ code }) => code === 'elevator')
    ? propertyFields
        .filter((field) => !elevatorCounts.includes(field))
        .flatMap((field) =>
          field.code === 'elevator' ? [field, ...elevatorCounts] : [field],
        )
    : propertyFields;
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
      <p>Поля со звёздочкой обязательны.</p>
      <div className={styles.propertyGrid}>
        {orderedFields
          .filter((field) => !metroAttributeCodes.includes(field.code))
          .concat(metroFields)
          .map((field) => {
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
            const show =
              listingAttributeFields(category, [field], commercialType).length >
              0;
            const help = issues[field.code];
            const valid = {
              'aria-invalid': help ? (true as const) : undefined,
              'aria-describedby': help ? hintId + field.code : undefined,
            };
            return (
              <div
                key={field.code}
                data-compact={field.kind === 'number' || undefined}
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
                      {listingAttributeName(field, isCommercialLand)}
                      {field.required ? ' *' : ''}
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
                              label: option,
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
                      : listingAttributeName(field, isCommercialLand)}
                    {field.required ? ' *' : ''}{' '}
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
                        metroAttributeCodes.includes(field.code) &&
                        field.kind === 'number'
                          ? 1
                          : field.kind === 'number'
                            ? 'any'
                            : undefined
                      }
                      min={
                        metroAttributeCodes.includes(field.code) &&
                        field.kind === 'number'
                          ? 1
                          : ['area', 'land_area'].includes(field.code)
                            ? inSotkas
                              ? 0.0001
                              : 0.01
                            : field.code === 'kitchen_area'
                              ? 0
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
                    {field.code === 'kitchen_area' && (
                      <small>Укажите 0, если отдельной кухни нет.</small>
                    )}
                  </label>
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
