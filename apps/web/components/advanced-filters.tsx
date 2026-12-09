'use client';
import { useEffect, useState } from 'react';
import type { SearchDefinition } from '@raui/types/product';
import { api } from '../lib/client';
import LocationInput from './location-input';
import ProjectSearchFilters, {
  supportsProjectFilters,
} from './project-search-filters';
import { saleTypeOption, saleTypeOptions } from '../lib/labels';
import { prepaymentOptions, supportsGuestTerms } from '../lib/rental-facts';
import {
  isSaleOnlySearchAttribute,
  isSearchAttribute,
  sotkasToSquareMeters,
  squareMetersToSotkas,
} from '../lib/search-filter-capabilities';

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
export function advancedDefinition(
  data: FormData,
  savedAttributes: NonNullable<SearchDefinition['attributes']> = {},
): Pick<
  SearchDefinition,
  | 'attributes'
  | 'pricePerM2'
  | 'district'
  | 'sellerType'
  | 'publishedAfter'
  | 'saleType'
  | 'prepayment'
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
    } else
      attributes.set(
        code,
        part === 'boolean' ? value === 'true' : String(value),
      );
  }
  return {
    attributes: Object.fromEntries(attributes),
    pricePerM2: {
      ...(data.get('m2min') ? { min: Number(data.get('m2min')) } : {}),
      ...(data.get('m2max') ? { max: Number(data.get('m2max')) } : {}),
    },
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
    publishedAfter: data.get('publishedAfter')
      ? new Date(String(data.get('publishedAfter'))).toISOString()
      : undefined,
  };
}
export default function AdvancedFilters({
  fixedDistrict,
  category,
  definition,
  dealDraft,
  localityDraft,
  onReadyCategory,
  onMetroSelect,
  onProjectSelect,
}: {
  fixedDistrict?: string | undefined;
  category: string;
  definition: SearchDefinition;
  dealDraft?: string;
  localityDraft?: string;
  onReadyCategory?: (category: string | null) => void;
  onMetroSelect?: () => void;
  onProjectSelect?: () => void;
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
  const plot = category === 'land';
  const house = category === 'house' || category === 'townhouse';
  const areaLabel = plot
    ? 'Площадь участка'
    : house
      ? 'Площадь дома'
      : 'Площадь';
  const areaUnit = plot ? 'сот.' : 'м²';
  const area =
    plot === (definition.category === 'land') &&
    typeof definition.attributes?.area === 'object'
      ? definition.attributes.area
      : undefined;
  const landArea = sameCategory ? definition.attributes?.land_area : undefined;
  const showLandArea =
    house &&
    fields.some(({ code, kind }) => code === 'land_area' && kind === 'number');
  function displayArea(value: number | undefined) {
    return plot ? displaySotkas(value) : value;
  }
  function displaySotkas(value: number | undefined) {
    return value === undefined ? undefined : squareMetersToSotkas(value);
  }
  const showGuestPolicies =
    (dealDraft === 'long_rent' || dealDraft === 'short_rent') &&
    supportsGuestTerms(category);
  useEffect(() => {
    onReadyCategory?.(ready ? category : null);
  }, [ready, category, onReadyCategory]);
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
              .filter((f) => !['area', 'rooms'].includes(f.code))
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
      <>
        <label key={plot ? 'plot-area-min' : 'area-min'}>
          {areaLabel} от, {areaUnit}
          <input
            name="areaMin"
            defaultValue={displayArea(area?.min)}
            type="number"
            step="any"
            min="0"
          />
        </label>
        <label key={plot ? 'plot-area-max' : 'area-max'}>
          {areaLabel} до, {areaUnit}
          <input
            name="areaMax"
            data-range-start="areaMin"
            defaultValue={displayArea(area?.max)}
            type="number"
            step="any"
            min="0"
          />
        </label>
        {showLandArea && (
          <fieldset key={category + ':land_area'}>
            <legend>Площадь участка, сот.</legend>
            <label>
              От
              <input
                name="attribute:land_area:min"
                type="number"
                min="0"
                step="any"
                defaultValue={displaySotkas(
                  typeof landArea === 'object' ? landArea.min : undefined,
                )}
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
                defaultValue={displaySotkas(
                  typeof landArea === 'object' ? landArea.max : undefined,
                )}
              />
            </label>
          </fieldset>
        )}
        <details className="search-filter-section">
          <summary>Цена за метр и условия объявления</summary>
          <div className="section-fields">
            <label>
              Цена за м² от
              <input
                name="m2min"
                type="number"
                min="0"
                defaultValue={definition.pricePerM2?.min}
              />
            </label>
            <label>
              Цена за м² до
              <input
                name="m2max"
                data-range-start="m2min"
                type="number"
                min="0"
                defaultValue={definition.pricePerM2?.max}
              />
            </label>
            {fixedDistrict && (
              <label>
                Район
                <input readOnly value={fixedDistrict} />
              </label>
            )}
            <label>
              Продавец
              <select
                name="sellerType"
                defaultValue={definition.sellerType ?? ''}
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
                  ((dealDraft !== 'long_rent' && dealDraft !== 'short_rent') ||
                    !isSaleOnlySearchAttribute(code)),
              ),
              ...rentalFields.filter(
                ({ code }) =>
                  dealDraft === 'long_rent' ||
                  (dealDraft === 'short_rent' && code === 'rent_deposit'),
              ),
            ].map((f) => {
              if (f.code === 'metro' && definition.metroStations?.length)
                return null;
              const v = sameCategory
                ? definition.attributes?.[f.code]
                : undefined;
              return f.kind === 'number' ? (
                <fieldset key={category + ':' + f.code}>
                  <legend>{f.name}</legend>
                  <label>
                    От
                    <input
                      name={'attribute:' + f.code + ':min'}
                      type="number"
                      step="any"
                      defaultValue={typeof v === 'object' ? v.min : undefined}
                    />
                  </label>
                  <label>
                    До
                    <input
                      name={'attribute:' + f.code + ':max'}
                      data-range-start={'attribute:' + f.code + ':min'}
                      type="number"
                      step="any"
                      defaultValue={typeof v === 'object' ? v.max : undefined}
                    />
                  </label>
                </fieldset>
              ) : (
                <label key={category + ':' + f.code}>
                  {f.name}
                  {f.kind === 'boolean' || f.kind === 'enum' ? (
                    <select
                      name={'attribute:' + f.code + ':' + f.kind}
                      defaultValue={v === undefined ? '' : String(v)}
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
                              : option}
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
          </div>
        </details>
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
