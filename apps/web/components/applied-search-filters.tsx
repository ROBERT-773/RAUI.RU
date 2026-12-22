import { useEffect, useRef, type RefObject } from 'react';
import type { RuralCatalogPage, SearchDefinition } from '@raui/types/product';
import {
  describeSearchFilters,
  type SearchFilterPart,
} from '../lib/saved-search-summary';
import styles from './applied-search-filters.module.css';
import { normalizeSearchDefinition } from '../lib/search-url-definition';
import { supportsGuestTerms } from '../lib/rental-facts';
import {
  searchEnumSelection,
  searchEnumValue,
} from '../lib/search-filter-capabilities';

type FilterButton = { key: string; label: string; part: SearchFilterPart };
type Catalogue = Pick<RuralCatalogPage, 'category' | 'areaName' | 'cityName'>;

export function appliedFilterButtons(
  definition: SearchDefinition,
  regionName?: string,
  catalogue?: Catalogue,
  regions: ReadonlyArray<{ code: string; name: string }> = [],
) {
  const buttons = new Map<string, FilterButton>();
  for (const part of describeSearchFilters(definition)) {
    const { field, attributes } = part;
    if (field === 'sort') continue;
    if (
      catalogue &&
      (field === 'dealType' ||
        (field === 'regionCode' && definition.ruralPath !== '/') ||
        (field === 'category' && catalogue.category) ||
        (field === 'district' && catalogue.areaName) ||
        (field === 'locality' && catalogue.cityName))
    )
      continue;

    if (field === 'bounds' || field === 'polygon') {
      buttons.set('map', {
        key: 'map',
        label: field === 'polygon' ? 'Нарисованный контур' : 'Область на карте',
        part,
      });
      continue;
    }
    if (attributes && attributes.length > 1) {
      const dates = buttons.get('stay');
      if (dates) dates.label += ' — ' + part.value;
      else
        buttons.set('stay', {
          key: 'stay',
          label:
            (supportsGuestTerms(definition.category)
              ? 'Даты поездки'
              : part.label) +
            ': ' +
            part.value,
          part,
        });
      continue;
    }
    if (part.geo) {
      const { regionCode, district } = part.geo;
      const key = JSON.stringify([
        'geo',
        regionCode,
        district?.locality,
        district?.district,
      ]);
      const name =
        regions.find((region) => region.code === regionCode)?.name ??
        'название недоступно';
      const value = district ? `${part.value} (${name})` : name;
      buttons.set(key, { key, label: `${part.label}: ${value}`, part });
      continue;
    }
    const key =
      field === 'metroStations'
        ? 'metro:' + part.value
        : field === 'districts'
          ? 'district:' + part.value
          : part.contract
            ? 'newBuildSaleContract:' + part.contract
            : part.commercialLeaseType
              ? 'commercialLeaseType:' + part.commercialLeaseType
              : attributes
                ? ['attribute', ...attributes, part.enumValue]
                    .filter(Boolean)
                    .join(':')
                : part.commercialInfrastructure
                  ? `commercialInfrastructure:${part.commercialInfrastructure}`
                  : field;
    const value =
      field === 'regionCode' ? regionName || 'название недоступно' : part.value;
    const label =
      field === 'hasPhotos' || field === 'noCommission'
        ? value
        : field === 'sellerType' && definition.sellerType === 'owner'
          ? 'От собственника'
          : part.label + ': ' + value;
    buttons.set(key, { key, label, part });
  }
  return [...buttons.values()];
}

export function removeFilter(
  definition: SearchDefinition,
  part: SearchFilterPart,
) {
  const next = { ...definition };
  if (part.field === 'bounds' || part.field === 'polygon') {
    delete next.bounds;
    delete next.polygon;
  } else if (part.field === 'districts') {
    const rest = next.districts?.filter((name) => name !== part.value);
    if (rest?.length) next.districts = rest;
    else delete next.districts;
  } else if (part.geo) {
    const { regionCode, district } = part.geo;
    const remaining = next.geoAreas?.flatMap((area) => {
      if (area.regionCode !== regionCode) return [area];
      if (!district) return [];
      const districts = area.districts?.filter(
        (item) =>
          item.locality !== district.locality ||
          item.district !== district.district,
      );
      return districts?.length ? [{ regionCode, districts }] : [];
    });
    if (remaining?.length) next.geoAreas = remaining;
    else delete next.geoAreas;
  } else if (part.field === 'metroStations') {
    const remaining = next.metroStations?.filter((name) => name !== part.value);
    if (remaining?.length) next.metroStations = remaining;
    else delete next.metroStations;
    if (next.attributes?.metro !== undefined) {
      next.attributes = { ...next.attributes };
      delete next.attributes.metro;
    }
  } else if (part.field === 'attributes') {
    const attributes = { ...next.attributes };
    for (const key of part.attributes ?? []) {
      const selected =
        part.enumValue &&
        searchEnumValue(
          key,
          searchEnumSelection(key, attributes[key]).filter(
            (value) => value !== part.enumValue,
          ),
        );
      if (selected) attributes[key] = selected;
      else delete attributes[key];
    }
    if (Object.keys(attributes).length) next.attributes = attributes;
    else delete next.attributes;
  } else if (part.field === 'newBuildSaleContracts' && part.contract) {
    const remaining = next.newBuildSaleContracts?.filter(
      (contract) => contract !== part.contract,
    );
    if (remaining?.length) next.newBuildSaleContracts = remaining;
    else delete next.newBuildSaleContracts;
  } else if (
    part.field === 'commercialLeaseTypes' &&
    part.commercialLeaseType
  ) {
    const remaining = next.commercialLeaseTypes?.filter(
      (type) => type !== part.commercialLeaseType,
    );
    if (remaining?.length) next.commercialLeaseTypes = remaining;
    else delete next.commercialLeaseTypes;
  } else if (part.commercialInfrastructure) {
    const remaining = next.commercialInfrastructure?.filter(
      (code) => code !== part.commercialInfrastructure,
    );
    if (remaining?.length) next.commercialInfrastructure = remaining;
    else delete next.commercialInfrastructure;
  } else {
    delete next[part.field];
  }
  return normalizeSearchDefinition(next);
}

export default function AppliedSearchFilters({
  definition,
  buttons,
  mapMode,
  allowClear,
  onChange,
  focusIndexRef,
  queryInput,
}: {
  definition: SearchDefinition;
  buttons: FilterButton[];
  mapMode: boolean;
  allowClear: boolean;
  onChange: (definition: SearchDefinition) => void;
  focusIndexRef: RefObject<number | null>;
  queryInput: RefObject<HTMLInputElement | null>;
}) {
  const group = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const index = focusIndexRef.current;
    if (index === null) return;
    focusIndexRef.current = null;
    if (document.activeElement !== document.body) return;
    const remaining = group.current?.querySelectorAll('button');
    const next =
      remaining?.[Math.min(index, remaining.length - 1)] ?? queryInput.current;
    next?.focus({ preventScroll: true });
  }, [definition, focusIndexRef, queryInput]);
  if (!buttons.length) return null;
  const area = mapMode ? buttons.find(({ key }) => key === 'map') : undefined;
  // Match keyboard focus order to the visual order, including after a removal.
  const ordered = area
    ? [...buttons.filter((button) => button !== area), area]
    : buttons;
  const filters = ordered.map(({ key, label, part }, index) => (
    <button
      type="button"
      key={key}
      aria-label={'Снять фильтр «' + label + '»'}
      onClick={(event) => {
        if (document.activeElement === event.currentTarget)
          focusIndexRef.current = index;
        onChange(removeFilter(definition, part));
      }}
    >
      <span>
        {part.field === 'category' || part.field === 'categoryGroup'
          ? part.value
          : label}
      </span>
      <span aria-hidden="true">×</span>
    </button>
  ));
  const areaFilter = area ? filters.pop() : null;
  const onlyDeal =
    buttons.length === 1 && buttons[0]?.part.field === 'dealType';
  const clear = allowClear && !onlyDeal && (
    <button
      type="button"
      onClick={(event) => {
        if (document.activeElement === event.currentTarget)
          focusIndexRef.current = 0;
        onChange({});
      }}
    >
      {buttons.length > 1 ? 'Очистить всё' : 'Очистить'}
    </button>
  );
  return (
    <div
      className={styles.filters}
      role="group"
      aria-label="Применённые фильтры"
      ref={group}
    >
      {filters}
      {mapMode ? (
        /* Reserve room for the area filter so the first pan doesn't move the map. */
        <div className={styles.mapActions}>
          {areaFilter}
          {clear}
        </div>
      ) : (
        clear
      )}
    </div>
  );
}
