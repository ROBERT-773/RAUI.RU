'use client';
import { useEffect, useId, useRef, useState } from 'react';
import {
  accessibilitySearchCodes,
  commercialInfrastructureLabels,
  supportsHouseOffer,
  type SearchDefinition,
} from '@raui/types/product';
import { api } from '../lib/client';
import LocationInput from './location-input';
import ProjectSearchFilters, {
  supportsProjectFilters,
} from './project-search-filters';
import {
  attributeLabels,
  commercialLeaseTypeLabels,
  houseOfferFieldLabel,
  houseOfferLabels,
  listingAttributeValue,
  readCommercialLeaseTypes,
  readHouseOffer,
  saleTypeOption,
  saleTypeOptions,
} from '../lib/labels';
import { isPositiveCountField } from '../lib/listing-attribute-fields';
import {
  commercialInfrastructureOptions,
  readCommercialInfrastructure,
} from '../lib/commercial-infrastructure';
import {
  accessibilityFieldLabels,
  accessibilityLegend,
} from '../lib/listing-accessibility';
import choices from './listing-checklist.module.css';
import {
  longRentDurationLabels,
  prepaymentOptions,
  readLongRentDuration,
  supportsGuestTerms,
  supportsLongRentDurationFilter,
} from '../lib/rental-facts';
import {
  annualCommercialRentLabel,
  annualCommercialRentRange,
  isSaleOnlySearchAttribute,
  isCountryHouse,
  isSearchEnumAttribute,
  isSearchAttribute,
  numericSearchSelection,
  officeFloorPreset,
  officeFloorPresets,
  searchEnumOptions,
  searchEnumSelection,
  searchEnumValue,
  rangeInputs,
  roomSearchAttributes,
  searchAreaInputs,
  searchAreaLabels,
  sotkasToSquareMeters,
  supportsAnnualCommercialRent,
  supportsCommercialOfficeSearchAttribute,
  supportsCountryGasSearch,
  supportsCountrySearchAttribute,
  supportsParkingSearchAttribute,
  supportsRoomSearchAttribute,
  type RangeInputs,
} from '../lib/search-filter-capabilities';
import {
  newBuildCompletion,
  newBuildFinishLabels,
  newBuildFinishSelection,
  newBuildSaleContractLabels,
  newBuildSaleContractSelection,
} from '../lib/new-build-facts';

export const guestPolicyFilters = {
  allows_children: 'Можно с детьми',
  allows_pets: 'Можно с животными',
  allows_smoking: 'Можно курить',
};

interface Definition {
  code: string;
  name: string;
  kind: 'string' | 'number' | 'enum' | 'boolean';
  options: string[];
}
type SearchAttribute = NonNullable<SearchDefinition['attributes']>[string];
type NumericFilter = Extract<SearchAttribute, object>;

function NumberRange({
  code,
  value,
  inputs,
  onInputChange,
  readOnly,
}: {
  code: string;
  value?: NumericFilter | undefined;
  inputs?: RangeInputs | undefined;
  onInputChange?: ((end: keyof RangeInputs, value: string) => void) | undefined;
  readOnly?: boolean | undefined;
}) {
  const name = 'attribute:' + code;
  const positiveCount = isPositiveCountField(code);
  return (
    <>
      <label>
        От
        <input
          name={name + ':min'}
          type="number"
          min={positiveCount ? 1 : code === 'room_area' ? 0 : undefined}
          step={positiveCount ? 1 : 'any'}
          readOnly={readOnly}
          {...(onInputChange
            ? {
                value: inputs?.min ?? '',
                onChange: (event) =>
                  onInputChange('min', event.currentTarget.value),
              }
            : { defaultValue: value?.min })}
        />
      </label>
      <label>
        До
        <input
          name={name + ':max'}
          data-range-start={name + ':min'}
          type="number"
          min={positiveCount ? 1 : code === 'room_area' ? 0 : undefined}
          step={positiveCount ? 1 : 'any'}
          readOnly={readOnly}
          {...(onInputChange
            ? {
                value: inputs?.max ?? '',
                onChange: (event) =>
                  onInputChange('max', event.currentTarget.value),
              }
            : { defaultValue: value?.max })}
        />
      </label>
    </>
  );
}

function CommercialFloorRange({
  value,
  office,
  savedAsOffice,
}: {
  value?: SearchAttribute | undefined;
  office: boolean;
  savedAsOffice: boolean;
}) {
  const initialPreset = savedAsOffice ? officeFloorPreset(value) : undefined;
  const { min: initialMin, max: initialMax } = rangeInputs(
    !initialPreset && typeof value === 'object' ? value : undefined,
  );
  const initialExact = typeof value === 'object' ? undefined : value;
  const initial = { min: initialMin, max: initialMax };
  const [manual, setManual] = useState(initial);
  const [selected, setSelected] = useState(initialPreset);
  const [exact, setExact] = useState(initialExact);
  const range = selected
    ? rangeInputs(officeFloorPresets[selected].range)
    : manual;
  const group = useRef<HTMLFieldSetElement>(null);
  const hint = useId();
  useEffect(() => {
    const form = group.current?.form;
    if (!form) return;
    const reset = () => {
      setManual({ min: initialMin, max: initialMax });
      setSelected(initialPreset);
      setExact(initialExact);
    };
    form.addEventListener('reset', reset);
    return () => form.removeEventListener('reset', reset);
  }, [initialMin, initialMax, initialPreset, initialExact]);

  return (
    <fieldset ref={group} className={office ? choices.floorFilter : undefined}>
      <legend>Этаж</legend>
      {office && (
        <>
          <div className={choices.floorPresets}>
            {(['first', 'aboveGround'] as const).map((preset) => (
              <label key={preset} className={choices.choice}>
                <input
                  type="checkbox"
                  aria-describedby={hint}
                  checked={selected === preset}
                  onChange={(event) =>
                    setSelected(event.target.checked ? preset : undefined)
                  }
                />
                <span>{officeFloorPresets[preset].label}</span>
              </label>
            ))}
          </div>
          <p id={hint}>
            Варианты применяются к объявлениям с указанным этажом. Снимите
            выбор, чтобы задать диапазон.
          </p>
        </>
      )}
      {!selected && exact !== undefined && (
        <p>Сохранённое значение: {listingAttributeValue('floor', exact)}.</p>
      )}
      <div className={choices.floorRange}>
        <NumberRange
          code="floor"
          inputs={range}
          readOnly={office && selected !== undefined}
          onInputChange={(end, text) => {
            setManual({ ...range, [end]: text });
            setSelected(undefined);
            setExact(undefined);
          }}
        />
      </div>
      {!selected && exact !== undefined && (
        <input
          type="hidden"
          name={`attribute:floor:${typeof exact}`}
          value={String(exact)}
        />
      )}
    </fieldset>
  );
}

function ApartmentRoomCount({ value }: { value?: NumericFilter | undefined }) {
  const [range, setRange] = useState(
    value?.min !== undefined || value?.max !== undefined,
  );
  const selected = numericSearchSelection(value?.in);
  const options = [...new Set([1, 2, 3, 4, 5, ...selected])].sort(
    (a, b) => a - b,
  );
  return (
    <fieldset className={choices.choices}>
      <legend>Комнат в квартире</legend>
      <input type="hidden" name="attribute:rooms_in_apartment:in" value="" />
      <label>
        Выбор комнат
        <select
          value={range ? 'range' : 'exact'}
          onChange={(event) => setRange(event.currentTarget.value === 'range')}
        >
          <option value="exact">Точное количество</option>
          <option value="range">Диапазон</option>
        </select>
      </label>
      {range ? (
        <NumberRange code="rooms_in_apartment" value={value} />
      ) : (
        <div>
          {options.map((count) => (
            <label key={count} className={choices.choice}>
              <input
                type="checkbox"
                name="attribute:rooms_in_apartment:in"
                value={count}
                defaultChecked={selected.includes(count)}
              />
              <span>{count}</span>
            </label>
          ))}
        </div>
      )}
    </fieldset>
  );
}

const parkingCommunicationCodes = new Set([
  'electricity',
  'water_supply',
  'heating',
  'fire_suppression',
]);

function EnumChoices({ field, value }: { field: Definition; value: unknown }) {
  const name = `attribute:${field.code}:in`;
  const selected = searchEnumSelection(field.code, value);
  return (
    <fieldset className={choices.choices}>
      <legend>{field.name}</legend>
      <input type="hidden" name={name} value="" />
      <div>
        {(searchEnumOptions[field.code] ?? []).map((option) => (
          <label key={option} className={choices.choice}>
            <input
              type="checkbox"
              name={name}
              value={option}
              defaultChecked={selected.includes(option)}
            />
            <span>{listingAttributeValue(field.code, option)}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

function NewBuildFilters({ definition }: { definition: SearchDefinition }) {
  const completion = definition.newBuildCompletion;
  const currentYear = new Date().getFullYear();
  const years = [
    ...new Set([
      currentYear,
      currentYear + 1,
      currentYear + 2,
      currentYear + 3,
      ...(completion?.years ?? []),
    ]),
  ].sort((a, b) => a - b);
  return (
    <>
      <fieldset className={choices.choices}>
        <legend>Срок сдачи ЖК</legend>
        <div>
          <label className={choices.choice}>
            <input
              type="checkbox"
              name="newBuildCompleted"
              defaultChecked={completion?.completed}
            />
            <span>Сдан</span>
          </label>
          {years.map((year) => (
            <label key={year} className={choices.choice}>
              <input
                type="checkbox"
                name="newBuildYear"
                value={year}
                defaultChecked={completion?.years?.includes(year)}
              />
              <span>{year}</span>
            </label>
          ))}
        </div>
        <div className="section-fields">
          <label>
            Другой год сдачи
            <input
              name="newBuildExtraYear"
              type="number"
              min={1900}
              max={2200}
            />
          </label>
          <label>
            С года
            <input
              name="newBuildFromYear"
              type="number"
              min={1900}
              max={2200}
              defaultValue={completion?.fromYear}
            />
          </label>
        </div>
      </fieldset>
      <fieldset className={choices.choices}>
        <legend>Отделка новостройки</legend>
        <div>
          {Object.entries(newBuildFinishLabels).map(([value, label]) => (
            <label key={value} className={choices.choice}>
              <input
                type="checkbox"
                name="newBuildFinishes"
                value={value}
                defaultChecked={definition.newBuildFinishes?.some(
                  (finish) => finish === value,
                )}
              />
              <span>{label}</span>
            </label>
          ))}
        </div>
      </fieldset>
      <fieldset className={choices.choices}>
        <legend>Условия продажи</legend>
        <div>
          {Object.entries(newBuildSaleContractLabels).map(([value, label]) => (
            <label key={value} className={choices.choice}>
              <input
                type="checkbox"
                name="newBuildSaleContracts"
                value={value}
                defaultChecked={definition.newBuildSaleContracts?.some(
                  (contract) => contract === value,
                )}
              />
              <span>{label}</span>
            </label>
          ))}
        </div>
      </fieldset>
    </>
  );
}

export function advancedDefinition(
  data: FormData,
  savedAttributes: NonNullable<SearchDefinition['attributes']> = {},
): Pick<
  SearchDefinition,
  | 'attributes'
  | 'pricePerM2'
  | 'commercialRentPricePerM2Year'
  | 'commercialLeaseTypes'
  | 'commercialInfrastructure'
  | 'district'
  | 'sellerType'
  | 'publishedAfter'
  | 'saleType'
  | 'prepayment'
  | 'longRentDuration'
  | 'houseOffer'
  | 'newBuildCompletion'
  | 'newBuildFinishes'
  | 'newBuildSaleContracts'
  | 'countryGasAvailable'
> {
  // Unrendered saved filters survive. A rendered blank field is an explicit clear.
  const attributes = new Map(
    Object.entries(savedAttributes).filter(
      ([code]) => !['rooms', 'area'].includes(code),
    ),
  );
  const rendered = new Set<string>();
  for (const [name, value] of data.entries()) {
    if (!name.startsWith('attribute:')) continue;
    const [, code, part] = name.split(':');
    if (!code) continue;
    if (!rendered.has(code)) {
      attributes.delete(code);
      rendered.add(code);
    }
    if (value === '') continue;
    if (part === 'min' || part === 'max') {
      const prior = attributes.get(code);
      const number = Number(value);
      attributes.set(code, {
        ...(typeof prior === 'object' ? prior : {}),
        [part]: code === 'land_area' ? sotkasToSquareMeters(number) : number,
      });
    } else if (part === 'in' && code === 'rooms_in_apartment') {
      const current = attributes.get(code);
      const count = Number(value);
      if (Number.isSafeInteger(count) && count > 0)
        attributes.set(code, {
          in: [
            ...new Set([
              ...numericSearchSelection(
                typeof current === 'object' ? current.in : undefined,
              ),
              count,
            ]),
          ],
        });
    } else if (part === 'in' && isSearchEnumAttribute(code)) {
      const selected = searchEnumValue(code, [
        ...searchEnumSelection(code, attributes.get(code)),
        value,
      ]);
      if (selected) attributes.set(code, selected);
    } else
      attributes.set(
        code,
        part === 'boolean' ? value === 'true' : String(value),
      );
  }
  const annualRentMin = data.get('annualCommercialRentMin');
  const annualRentMax = data.get('annualCommercialRentMax');
  return {
    attributes: Object.fromEntries(attributes),
    pricePerM2: {
      ...(data.get('m2min') ? { min: Number(data.get('m2min')) } : {}),
      ...(data.get('m2max') ? { max: Number(data.get('m2max')) } : {}),
    },
    commercialRentPricePerM2Year: annualCommercialRentRange({
      min: annualRentMin ? Number(annualRentMin) : undefined,
      max: annualRentMax ? Number(annualRentMax) : undefined,
    }),
    commercialLeaseTypes: readCommercialLeaseTypes(
      data.getAll('commercialLeaseTypes'),
    ),
    commercialInfrastructure: readCommercialInfrastructure(
      data.getAll('commercialInfrastructure'),
    ),
    district: String(data.get('district') || '') || undefined,
    sellerType: (String(data.get('sellerType') || '') ||
      undefined) as SearchDefinition['sellerType'],
    saleType:
      data.get('dealType') === 'sale'
        ? saleTypeOption(data.get('saleType'))?.value
        : undefined,
    prepayment:
      data.get('dealType') === 'long_rent'
        ? prepaymentOptions.find((option) => option === data.get('prepayment'))
        : undefined,
    longRentDuration:
      data.get('dealType') === 'long_rent'
        ? readLongRentDuration(data.get('longRentDuration'))
        : undefined,
    houseOffer: readHouseOffer(data.get('houseOffer')),
    countryGasAvailable: data.has('countryGasAvailable') ? true : undefined,
    newBuildCompletion: newBuildCompletion({
      completed: data.has('newBuildCompleted'),
      years: [...data.getAll('newBuildYear'), data.get('newBuildExtraYear')],
      fromYear: data.get('newBuildFromYear'),
    }),
    newBuildFinishes: newBuildFinishSelection(data.getAll('newBuildFinishes')),
    newBuildSaleContracts: newBuildSaleContractSelection(
      data.getAll('newBuildSaleContracts'),
    ),
    publishedAfter: data.get('publishedAfter')
      ? new Date(String(data.get('publishedAfter'))).toISOString()
      : undefined,
  };
}
export default function AdvancedFilters({
  sellerControl,
  noCommission,
  fixedDistrict,
  category,
  definition,
  dealDraft,
  localityDraft,
  onReadyCategory,
  onMetroSelect,
  onProjectSelect,
  newBuildScope = false,
  accessibilityScope = false,
  areaInputs,
  onAreaChange,
  plotInputs,
  onPlotChange,
  countryHouseScope = isCountryHouse(category),
  annualRentScope = supportsAnnualCommercialRent(dealDraft, category),
  annualRentInputs,
  onAnnualRentChange,
}: {
  sellerControl?: { value: string; onChange: (value: string) => void };
  noCommission?: boolean;
  fixedDistrict?: string | undefined;
  category: string;
  definition: SearchDefinition;
  dealDraft?: string;
  localityDraft?: string;
  onReadyCategory?: (category: string | null) => void;
  onMetroSelect?: () => void;
  onProjectSelect?: () => void;
  newBuildScope?: boolean;
  accessibilityScope?: boolean;
  areaInputs?: RangeInputs;
  onAreaChange?: (end: keyof RangeInputs, value: string) => void;
  plotInputs?: RangeInputs;
  onPlotChange?: (end: keyof RangeInputs, value: string) => void;
  countryHouseScope?: boolean;
  annualRentScope?: boolean;
  annualRentInputs?: RangeInputs;
  onAnnualRentChange?: (end: keyof RangeInputs, value: string) => void;
}) {
  const [request, setRequest] = useState({ category, revision: 0 });
  // A category round trip must not make an earlier ready result current again.
  // Adjust before commit so stale controls never enter the next category's form.
  if (request.category !== category)
    setRequest({ category, revision: request.revision + 1 });
  const revision = request.revision;
  const [lookup, setLookup] = useState<{
    category: string;
    revision: number;
    fields: Definition[];
    status: 'ready' | 'error';
  } | null>(null);
  const current = lookup?.category === category && lookup.revision === revision;
  const ready = current && lookup.status === 'ready';
  const failed = current && lookup.status === 'error';
  const fields = ready ? lookup.fields : [];
  const sameCategory = category === (definition.category ?? 'apartment');
  const savedCommercialType = sameCategory
    ? definition.attributes?.commercial_property_type
    : undefined;
  const [commercialTypeEdit, setCommercialTypeEdit] = useState<{
    from: unknown;
    revision: number;
    value: string;
  }>();
  const commercialTypeControl = useRef<HTMLSelectElement>(null);
  const office =
    category === 'commercial' &&
    (commercialTypeEdit?.revision === revision &&
    commercialTypeEdit.from === savedCommercialType
      ? commercialTypeEdit.value
      : savedCommercialType) === 'Офис';
  const plot = category === 'land';
  const countryCategory = countryHouseScope || plot ? category : undefined;
  const countryGasScope = supportsCountryGasSearch(countryCategory);
  const areaLabel = searchAreaLabels(
    isCountryHouse(category) && !countryHouseScope ? '' : category,
  );
  const area = areaInputs ?? searchAreaInputs(definition, category);
  const landArea =
    plotInputs ?? searchAreaInputs(definition, 'land', 'land_area');
  const annualRent =
    annualRentInputs ?? rangeInputs(definition.commercialRentPricePerM2Year);
  const monthlyRate =
    (dealDraft ?? '') === (definition.dealType ?? '')
      ? definition.pricePerM2
      : undefined;
  const parkingCommunications =
    category === 'parking'
      ? fields.filter(({ code }) => parkingCommunicationCodes.has(code))
      : [];
  const showGuestPolicies =
    (dealDraft === 'long_rent' || dealDraft === 'short_rent') &&
    supportsGuestTerms(category);
  useEffect(() => {
    onReadyCategory?.(ready ? category : null);
  }, [ready, category, onReadyCategory]);
  useEffect(() => {
    const form = commercialTypeControl.current?.form;
    if (!form) return;
    const resetType = () => setCommercialTypeEdit(undefined);
    form.addEventListener('reset', resetType);
    return () => form.removeEventListener('reset', resetType);
  }, [ready, category]);
  useEffect(() => {
    let active = true;
    api<Definition[]>('v1/categories/' + category + '/attributes')
      .then((r) => {
        if (active)
          setLookup({
            category,
            revision,
            status: 'ready',
            fields: r
              .filter(
                (f) =>
                  ![
                    'area',
                    'rooms',
                    ...roomSearchAttributes,
                    ...accessibilitySearchCodes,
                  ].includes(f.code),
              )
              .map((field) =>
                field.code === 'room_details'
                  ? {
                      code: 'room_layout',
                      name: 'Планировка комнат',
                      kind: 'enum' as const,
                      options: ['Все изолированные', 'Есть проходные'],
                    }
                  : field,
              )
              .filter((field) => isSearchAttribute(field.code)),
          });
      })
      .catch(() => {
        if (active)
          setLookup({ category, revision, status: 'error', fields: [] });
      });
    return () => {
      active = false;
    };
  }, [category, revision]);
  return (
    <>
      {!ready && !failed && (
        <p role="status">
          Загрузка дополнительных фильтров… Поиск доступен после загрузки.
        </p>
      )}
      {failed && (
        <div role="alert">
          <p>
            Не удалось загрузить дополнительные фильтры. Повторите загрузку
            перед поиском.
          </p>
          <button
            type="button"
            onClick={() => setRequest({ category, revision: revision + 1 })}
          >
            Повторить загрузку фильтров
          </button>
        </div>
      )}
      {!sameCategory && (
        <p role="status">
          При смене категории фильтры предыдущей категории будут удалены.
          Проверьте новые фильтры перед поиском.
        </p>
      )}

      {ready && (
        <input type="hidden" name="advancedCategory" value={category} />
      )}
      {supportsProjectFilters(dealDraft, category) && (
        <ProjectSearchFilters
          key={JSON.stringify([
            definition.regionCode,
            definition.developerId,
            definition.complexId,
          ])}
          regionCode={definition.regionCode}
          developerId={definition.developerId}
          complexId={definition.complexId}
          onChange={onProjectSelect}
        />
      )}
      {countryHouseScope && supportsHouseOffer(dealDraft, category) && (
        <label>
          {houseOfferFieldLabel(dealDraft)}
          <select name="houseOffer" defaultValue={definition.houseOffer ?? ''}>
            <option value="">Не важно</option>
            {Object.entries(houseOfferLabels).map(([value, name]) => (
              <option key={value} value={value}>
                {name}
              </option>
            ))}
          </select>
        </label>
      )}
      {newBuildScope && <NewBuildFilters definition={definition} />}
      {accessibilityScope && (
        <details
          className="search-filter-section"
          open={accessibilitySearchCodes.some(
            (code) => definition.attributes?.[code] === true,
          )}
        >
          <summary>{accessibilityLegend}</summary>
          <div className="section-fields">
            {accessibilitySearchCodes.map((code) => {
              const name = 'attribute:' + code + ':boolean';
              return (
                <label key={code} className="check-row">
                  <input
                    type="checkbox"
                    name={name}
                    value="true"
                    defaultChecked={definition.attributes?.[code] === true}
                  />
                  {accessibilityFieldLabels[code]}
                  <input type="hidden" name={name} value="" />
                </label>
              );
            })}
          </div>
        </details>
      )}
      {annualRentScope && (
        <fieldset className={choices.choices}>
          <legend>Вид аренды</legend>
          <div>
            {Object.entries(commercialLeaseTypeLabels).map(([value, name]) => (
              <label key={value} className={choices.choice}>
                <input
                  type="checkbox"
                  name="commercialLeaseTypes"
                  value={value}
                  defaultChecked={definition.commercialLeaseTypes?.some(
                    (type) => type === value,
                  )}
                />
                <span>{name}</span>
              </label>
            ))}
          </div>
        </fieldset>
      )}
      {countryGasScope && (
        <label className="check-row">
          <input
            type="checkbox"
            name="countryGasAvailable"
            defaultChecked={definition.countryGasAvailable === true}
          />
          Газ или подключение
        </label>
      )}
      <>
        <label key={plot ? 'plot-area-min' : 'area-min'}>
          {areaLabel.name} от, {areaLabel.unit}
          <input
            name="areaMin"
            {...(onAreaChange
              ? {
                  value: area.min,
                  onChange: (event) =>
                    onAreaChange('min', event.currentTarget.value),
                }
              : { defaultValue: area.min })}
            type="number"
            step="any"
            min="0"
          />
        </label>
        <label key={plot ? 'plot-area-max' : 'area-max'}>
          {areaLabel.name} до, {areaLabel.unit}
          <input
            name="areaMax"
            data-range-start="areaMin"
            {...(onAreaChange
              ? {
                  value: area.max,
                  onChange: (event) =>
                    onAreaChange('max', event.currentTarget.value),
                }
              : { defaultValue: area.max })}
            type="number"
            step="any"
            min="0"
          />
        </label>
        {roomSearchAttributes.map((code) => {
          if (!supportsRoomSearchAttribute(code, category, dealDraft))
            return null;
          const value = sameCategory
            ? definition.attributes?.[code]
            : undefined;
          const number = typeof value === 'object' ? value : undefined;
          return code === 'rooms_in_apartment' ? (
            <ApartmentRoomCount key={code} value={number} />
          ) : (
            <fieldset key={code}>
              <legend>{attributeLabels[code]}</legend>
              <NumberRange code={code} value={number} />
            </fieldset>
          );
        })}
        {countryHouseScope && (
          <fieldset key={category + ':land_area'}>
            <legend>Площадь участка, сот.</legend>
            <label>
              От
              <input
                name="attribute:land_area:min"
                type="number"
                min="0"
                step="any"
                {...(onPlotChange
                  ? {
                      value: landArea.min,
                      onChange: (event) =>
                        onPlotChange('min', event.currentTarget.value),
                    }
                  : { defaultValue: landArea.min })}
              />
            </label>
            <label>
              До
              <input
                name="attribute:land_area:max"
                data-range-start="attribute:land_area:min"
                type="number"
                min="0"
                step="any"
                {...(onPlotChange
                  ? {
                      value: landArea.max,
                      onChange: (event) =>
                        onPlotChange('max', event.currentTarget.value),
                    }
                  : { defaultValue: landArea.max })}
              />
            </label>
          </fieldset>
        )}
        <details className="search-filter-section">
          <summary>Цена за метр и условия объявления</summary>
          <div className="section-fields">
            {(!annualRentScope ||
              monthlyRate?.min !== undefined ||
              monthlyRate?.max !== undefined) && (
              <>
                <label key={'m2min-' + dealDraft}>
                  {annualRentScope ? 'Ставка от, ₽/м²/мес.' : 'Цена за м² от'}
                  <input
                    name="m2min"
                    type="number"
                    min={0}
                    step="any"
                    defaultValue={monthlyRate?.min}
                  />
                </label>
                <label key={'m2max-' + dealDraft}>
                  {annualRentScope ? 'Ставка до, ₽/м²/мес.' : 'Цена за м² до'}
                  <input
                    name="m2max"
                    data-range-start="m2min"
                    type="number"
                    min={0}
                    step="any"
                    defaultValue={monthlyRate?.max}
                  />
                </label>
              </>
            )}
            {annualRentScope && (
              <fieldset>
                <legend>
                  {annualCommercialRentLabel.name},{' '}
                  {annualCommercialRentLabel.unit}
                </legend>
                <label>
                  От
                  <input
                    name="annualCommercialRentMin"
                    type="number"
                    min={0}
                    step="any"
                    {...(onAnnualRentChange
                      ? {
                          value: annualRent.min,
                          onChange: (event) =>
                            onAnnualRentChange(
                              'min',
                              event.currentTarget.value,
                            ),
                        }
                      : { defaultValue: annualRent.min })}
                  />
                </label>
                <label>
                  До
                  <input
                    name="annualCommercialRentMax"
                    data-range-start="annualCommercialRentMin"
                    type="number"
                    min={0}
                    step="any"
                    {...(onAnnualRentChange
                      ? {
                          value: annualRent.max,
                          onChange: (event) =>
                            onAnnualRentChange(
                              'max',
                              event.currentTarget.value,
                            ),
                        }
                      : { defaultValue: annualRent.max })}
                  />
                </label>
              </fieldset>
            )}
            {fixedDistrict && (
              <label>
                Район
                <input readOnly value={fixedDistrict} />
              </label>
            )}
            <label>
              {dealDraft === 'long_rent' ? 'Кто сдаёт' : 'Продавец'}
              <select
                name="sellerType"
                {...(sellerControl
                  ? {
                      value: sellerControl.value,
                      onChange: (event) =>
                        sellerControl.onChange(event.currentTarget.value),
                    }
                  : { defaultValue: definition.sellerType ?? '' })}
              >
                <option value="">Любой</option>
                <option value="owner">Собственник</option>
                <option value="agent">Агент</option>
                <option value="agency">Агентство</option>
                <option value="developer">Застройщик</option>
              </select>
            </label>
            {dealDraft === 'sale' && (
              <label>
                Вид продажи
                <select
                  name="saleType"
                  defaultValue={definition.saleType ?? ''}
                >
                  <option value="">Любой</option>
                  {saleTypeOptions.map(({ value, label }) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {dealDraft === 'long_rent' && (
              <label>
                Предоплата
                <select
                  name="prepayment"
                  defaultValue={definition.prepayment ?? ''}
                >
                  <option value="">Любая</option>
                  {prepaymentOptions.map((option) => (
                    <option key={option}>{option}</option>
                  ))}
                </select>
              </label>
            )}
            {supportsLongRentDurationFilter(dealDraft, category) && (
              <label>
                Срок аренды
                <select
                  name="longRentDuration"
                  defaultValue={definition.longRentDuration ?? ''}
                >
                  <option value="">Любой</option>
                  {Object.entries(longRentDurationLabels).map(
                    ([value, label]) => (
                      <option key={value} value={value}>
                        {label}
                      </option>
                    ),
                  )}
                </select>
              </label>
            )}
            <label>
              Опубликовано после
              <input
                name="publishedAfter"
                type="date"
                defaultValue={definition.publishedAfter?.slice(0, 10)}
              />
            </label>
          </div>
        </details>
        <details className="search-filter-section">
          <summary>Характеристики и удобства</summary>
          <div className="section-fields">
            {showGuestPolicies &&
              Object.entries(guestPolicyFilters).map(([code, label]) => {
                const name = 'attribute:' + code + ':boolean';
                return (
                  <label key={category + ':' + code} className="check-row">
                    <input
                      type="checkbox"
                      name={name}
                      value="true"
                      defaultChecked={
                        sameCategory && definition.attributes?.[code] === true
                      }
                    />
                    {label}
                    <input type="hidden" name={name} value="" />
                  </label>
                );
              })}
            {[
              ...fields.filter(
                ({ code }) =>
                  code !== 'land_area' &&
                  !(countryGasScope && code === 'gas_supply') &&
                  !(
                    category === 'parking' &&
                    parkingCommunicationCodes.has(code)
                  ) &&
                  supportsParkingSearchAttribute(code, category) &&
                  supportsCommercialOfficeSearchAttribute(code, category) &&
                  supportsCountrySearchAttribute(code, countryCategory) &&
                  ((dealDraft !== 'long_rent' && dealDraft !== 'short_rent') ||
                    !isSaleOnlySearchAttribute(code)),
              ),
              ...rentalFields.filter(
                ({ code }) =>
                  dealDraft === 'long_rent' ||
                  (dealDraft === 'short_rent' && code === 'rent_deposit'),
              ),
            ].map((f) => {
              if (f.code === 'rent_commission' && noCommission) return null;
              if (f.code === 'metro' && definition.metroStations?.length)
                return null;
              const v = sameCategory
                ? definition.attributes?.[f.code]
                : undefined;
              if (isSearchEnumAttribute(f.code))
                return <EnumChoices key={f.code} field={f} value={v} />;
              if (
                category === 'commercial' &&
                f.code === 'floor' &&
                f.kind === 'number'
              )
                return (
                  <CommercialFloorRange
                    key={JSON.stringify([f.code, v, savedCommercialType])}
                    value={v}
                    office={office}
                    savedAsOffice={savedCommercialType === 'Офис'}
                  />
                );
              return f.kind === 'number' ? (
                <fieldset key={category + ':' + f.code}>
                  <legend>
                    {category === 'commercial' && f.code === 'floors'
                      ? 'Этажей в здании'
                      : f.name}
                  </legend>
                  <NumberRange
                    code={f.code}
                    value={typeof v === 'object' ? v : undefined}
                  />
                </fieldset>
              ) : (
                <label key={category + ':' + f.code}>
                  {f.name}
                  {f.kind === 'boolean' || f.kind === 'enum' ? (
                    <select
                      name={'attribute:' + f.code + ':' + f.kind}
                      defaultValue={v === undefined ? '' : String(v)}
                      {...(category === 'commercial' &&
                        f.code === 'commercial_property_type' && {
                          ref: commercialTypeControl,
                          onChange: (
                            event: React.ChangeEvent<HTMLSelectElement>,
                          ) =>
                            setCommercialTypeEdit({
                              from: savedCommercialType,
                              revision,
                              value: event.currentTarget.value,
                            }),
                        })}
                    >
                      <option value="">Не важно</option>
                      {f.kind === 'enum' &&
                        v !== undefined &&
                        !f.options.includes(String(v)) && (
                          <option value={String(v)}>
                            {String(v)} — сохранённое значение
                          </option>
                        )}
                      {(f.kind === 'boolean'
                        ? ['true', 'false']
                        : f.options
                      ).map((option) => (
                        <option key={option} value={option}>
                          {option === 'true'
                            ? 'Да'
                            : option === 'false'
                              ? 'Нет'
                              : listingAttributeValue(f.code, option)}
                        </option>
                      ))}
                    </select>
                  ) : f.code === 'metro' ? (
                    <LocationInput
                      kind="metro"
                      name="attribute:metro:string"
                      initial={typeof v === 'string' ? v : ''}
                      region={definition.regionCode}
                      city={localityDraft}
                      {...(onMetroSelect && { onMetroSelect })}
                    />
                  ) : (
                    <input
                      name={'attribute:' + f.code + ':string'}
                      defaultValue={typeof v === 'string' ? v : ''}
                      maxLength={150}
                    />
                  )}
                </label>
              );
            })}
            {parkingCommunications.length > 0 && (
              <fieldset>
                <legend>Коммуникации</legend>
                {parkingCommunications.map(({ code, name }) => (
                  <label key={code}>
                    {name}
                    <select
                      name={`attribute:${code}:boolean`}
                      defaultValue={
                        sameCategory &&
                        typeof definition.attributes?.[code] === 'boolean'
                          ? String(definition.attributes[code])
                          : ''
                      }
                    >
                      <option value="">Не важно</option>
                      <option value="true">Да</option>
                      <option value="false">Нет</option>
                    </select>
                  </label>
                ))}
              </fieldset>
            )}
          </div>
        </details>
        {category === 'commercial' && (
          <details className="search-filter-section">
            <summary>Инфраструктура</summary>
            <fieldset className={choices.choices}>
              <legend>Достаточно одного из выбранных вариантов</legend>
              <div>
                {commercialInfrastructureOptions.map((code) => (
                  <label key={code} className={choices.choice}>
                    <input
                      type="checkbox"
                      name="commercialInfrastructure"
                      value={code}
                      defaultChecked={
                        sameCategory &&
                        definition.commercialInfrastructure?.includes(code)
                      }
                    />
                    <span>{commercialInfrastructureLabels[code]}</span>
                  </label>
                ))}
              </div>
            </fieldset>
          </details>
        )}
      </>
    </>
  );
}

const rentalFields: Definition[] = [
  { code: 'rent_deposit', name: 'Залог, ₽', kind: 'number', options: [] },
  { code: 'rent_commission', name: 'Комиссия, %', kind: 'number', options: [] },
  {
    code: 'utilities_included',
    name: 'Коммунальные платежи включены',
    kind: 'boolean',
    options: [],
  },
];
