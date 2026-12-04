import { useEffect, useRef, type RefObject } from 'react';
import type { RuralCatalogPage, SearchDefinition } from '@raui/types/product';
import {
  describeSearchFilters,
  type SearchFilterPart,
} from '../lib/saved-search-summary';
import styles from './applied-search-filters.module.css';

type FilterButton = { key: string; label: string; part: SearchFilterPart };
type Catalogue = Pick<RuralCatalogPage, 'category' | 'areaName' | 'cityName'>;

function buttonsFor(
  definition: SearchDefinition,
  regionName?: string,
  catalogue?: Catalogue,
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
          label: 'Даты поездки: ' + part.value,
          part,
        });
      continue;
    }
    const key =
      field === 'metroStations'
        ? 'metro:' + part.value
        : field === 'districts'
          ? 'district:' + part.value
          : attributes
            ? 'attribute:' + attributes[0]
            : field;
    const value =
      field === 'regionCode' ? regionName || part.value : part.value;
    buttons.set(key, { key, label: part.label + ': ' + value, part });
  }
  return [...buttons.values()];
}

function removeFilter(definition: SearchDefinition, part: SearchFilterPart) {
  const next = { ...definition };
  if (part.field === 'bounds' || part.field === 'polygon') {
    delete next.bounds;
    delete next.polygon;
  } else if (part.field === 'districts') {
    const rest = next.districts?.filter((name) => name !== part.value);
    if (rest?.length) next.districts = rest;
    else delete next.districts;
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
    for (const key of part.attributes ?? []) delete attributes[key];
    if (Object.keys(attributes).length) next.attributes = attributes;
    else delete next.attributes;
  } else {
    delete next[part.field];
  }
  return next;
}

export default function AppliedSearchFilters({
  definition,
  regionName,
  catalogue,
  onChange,
  focusIndexRef,
  queryInput,
}: {
  definition: SearchDefinition;
  regionName: string | undefined;
  catalogue: Catalogue | undefined;
  onChange: (definition: SearchDefinition) => void;
  focusIndexRef: RefObject<number | null>;
  queryInput: RefObject<HTMLInputElement | null>;
}) {
  const group = useRef<HTMLDivElement>(null);
  const buttons = buttonsFor(definition, regionName, catalogue);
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
  return (
    <div
      className={styles.filters}
      role="group"
      aria-label="Применённые фильтры"
      ref={group}
    >
      {buttons.map(({ key, label, part }, index) => (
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
          <span>{part.field === 'category' ? part.value : label}</span>
          <span aria-hidden="true">×</span>
        </button>
      ))}
      {!catalogue && (
        <button type="button" onClick={() => onChange({})}>
          Очистить
        </button>
      )}
    </div>
  );
}
