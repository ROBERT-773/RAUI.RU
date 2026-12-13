'use client';

import {
  maxGeoAreas,
  maxSearchDistricts,
  normalizeGeoAreas,
  type SearchDistrict,
  type SearchGeoArea,
} from '@raui/types/product';
import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { api } from '../lib/client';
import styles from './search-geo-areas.module.css';

type Region = { code: string; name: string };
type Props = {
  regions: readonly Region[];
  geoAreas?: readonly SearchGeoArea[] | undefined;
  onApply: (geoAreas: SearchGeoArea[] | undefined) => void;
  restoreFocusRef?: React.RefObject<boolean>;
};
type DistrictSuggestion = SearchDistrict & { regionCode: string };

const fold = (text: string) =>
  text.trim().toLocaleLowerCase('ru').replaceAll('ё', 'е');
const pairKey = ({ locality, district }: SearchDistrict) =>
  JSON.stringify([locality, district]);
const districtPlural = new Intl.PluralRules('ru');

function districtCountLabel(count: number) {
  const form = districtPlural.select(count);
  return `${count} ${form === 'one' ? 'район' : form === 'few' ? 'района' : 'районов'}`;
}

function DistrictPicker({
  regionCode,
  selected,
  limitReached,
  onToggle,
}: {
  regionCode: string;
  selected: SearchDistrict[];
  limitReached: boolean;
  onToggle: (pair: SearchDistrict) => void;
}) {
  const districtInput = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [response, setResponse] = useState<{
    query: string;
    attempt: number;
    items: DistrictSuggestion[] | null;
  }>();
  const term = query.trim();
  useEffect(() => {
    if (!term) return;
    let active = true;
    const timer = window.setTimeout(() => {
      const params = new URLSearchParams({
        kind: 'district',
        regionCode,
        q: term,
      });
      void api<{ items: DistrictSuggestion[] }>('v1/search/locations?' + params)
        .then(({ items }) => {
          if (active) setResponse({ query: term, attempt, items });
        })
        .catch(() => {
          if (active) setResponse({ query: term, attempt, items: null });
        });
    }, 200);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [term, regionCode, attempt]);

  const current =
    response?.query === term && response.attempt === attempt
      ? response.items
      : undefined;
  const matches = current?.filter((item) => item.regionCode === regionCode);
  const chosen = new Set(selected.map(pairKey));

  return (
    <>
      <label className={styles.searchLabel}>
        Найти район
        <input
          ref={districtInput}
          type="search"
          value={query}
          maxLength={100}
          onChange={(event) => setQuery(event.target.value)}
        />
      </label>
      {selected.length > 0 && (
        <ul className={styles.chips} aria-label="Выбранные районы">
          {selected.map((pair) => (
            <li key={pairKey(pair)}>
              <button
                type="button"
                className={styles.chip}
                aria-label={`Убрать район ${pair.district}, ${pair.locality}`}
                onClick={() => {
                  districtInput.current?.focus({ preventScroll: true });
                  onToggle(pair);
                }}
              >
                <span>
                  {pair.district}
                  <small>{pair.locality}</small>
                </span>
                <span aria-hidden="true">×</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {limitReached && (
        <p className={styles.notice} role="status">
          Можно выбрать до {maxSearchDistricts} районов.
        </p>
      )}
      {term && current === undefined && (
        <p className={styles.notice} role="status">
          Ищем районы…
        </p>
      )}
      {term && current === null && (
        <div className={styles.lookupError}>
          <p className={styles.notice} role="status">
            Подсказки районов недоступны.
          </p>
          <button
            type="button"
            onClick={() => {
              districtInput.current?.focus({ preventScroll: true });
              setAttempt(attempt + 1);
            }}
          >
            Повторить поиск
          </button>
        </div>
      )}
      {term && matches?.length === 0 && (
        <p className={styles.notice} role="status">
          Нет подсказок по этому названию.
        </p>
      )}
      {term && !!matches?.length && (
        <>
          <span className={styles.srOnly} role="status">
            Найдено {districtCountLabel(matches.length)}.
          </span>
          <ul className={styles.suggestions} aria-label="Подсказки районов">
            {matches.map(({ locality, district }) => {
              const pair = { locality, district };
              const key = pairKey(pair);
              return (
                <li key={key}>
                  <button
                    type="button"
                    aria-label={`${district}, ${locality}`}
                    aria-pressed={chosen.has(key)}
                    disabled={limitReached && !chosen.has(key)}
                    onClick={() => onToggle(pair)}
                  >
                    <span>
                      {district}
                      <small>{locality}</small>
                    </span>
                    <span aria-hidden="true">
                      {chosen.has(key) ? '✓' : '+'}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </>
      )}
    </>
  );
}

function GeographyDialog({
  regions,
  geoAreas,
  onApply,
  onClose,
  dialogId,
}: Props & { onClose: () => void; dialogId: string }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const regionInput = useRef<HTMLInputElement>(null);
  const districtSection = useRef<HTMLElement>(null);
  const [picked, setPicked] = useState(() => [...(geoAreas ?? [])]);
  const [regionQuery, setRegionQuery] = useState('');
  const [focusedRegion, setFocusedRegion] = useState(picked[0]?.regionCode);
  const selectedRegions = new Set(picked.map((area) => area.regionCode));
  const regionNames = new Map(regions.map(({ code, name }) => [code, name]));
  const current =
    picked.find(({ regionCode }) => regionCode === focusedRegion) ?? picked[0];
  const districtCount = picked.reduce(
    (sum, area) => sum + (area.districts?.length ?? 0),
    0,
  );
  const regionFilter = fold(regionQuery);
  const shownRegions = [
    ...regions,
    ...picked
      .filter(({ regionCode }) => !regionNames.has(regionCode))
      .map(({ regionCode }) => ({ code: regionCode, name: regionCode })),
  ].filter(({ name }) => fold(name).includes(regionFilter));

  useEffect(() => {
    const node = dialog.current;
    if (!node) return;
    if (typeof node.showModal === 'function') node.showModal();
    else node.open = true;
    regionInput.current?.focus({ preventScroll: true });
    return () => {
      if (node.open && typeof node.close === 'function') node.close();
    };
  }, []);

  function close() {
    const node = dialog.current;
    if (node?.open && typeof node.close === 'function') node.close();
    onClose();
  }

  function toggleRegion(regionCode: string, checked: boolean) {
    if (!checked)
      setPicked(picked.filter((area) => area.regionCode !== regionCode));
    else if (picked.length < maxGeoAreas) {
      setPicked([...picked, { regionCode }]);
      setFocusedRegion(regionCode);
    }
  }

  function toggleDistrict(pair: SearchDistrict) {
    if (!current) return;
    const districts = current.districts ?? [];
    const otherPairs = districts.filter(
      (candidate) => pairKey(candidate) !== pairKey(pair),
    );
    const removing = districts.length !== otherPairs.length;
    if (!removing && districtCount >= maxSearchDistricts) return;
    const next = removing ? otherPairs : [...districts, pair];
    if (!next.length) regionInput.current?.focus({ preventScroll: true });
    setPicked(
      picked.flatMap((area) =>
        area.regionCode !== current.regionCode
          ? [area]
          : next.length
            ? [{ regionCode: area.regionCode, districts: next }]
            : [],
      ),
    );
  }

  return createPortal(
    <dialog
      ref={dialog}
      id={dialogId}
      className={styles.dialog}
      aria-labelledby={`${dialogId}-title`}
      onCancel={(event) => {
        event.preventDefault();
        close();
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget) close();
      }}
    >
      <div className={styles.header}>
        <h2 id={`${dialogId}-title`}>Регионы и районы</h2>
        <button
          type="button"
          className={styles.close}
          aria-label="Закрыть выбор регионов и районов"
          onClick={close}
        >
          ×
        </button>
      </div>
      <div className={styles.body}>
        <fieldset className={styles.regionField}>
          <legend>Регионы</legend>
          <label className={styles.searchLabel}>
            Найти регион
            <input
              ref={regionInput}
              type="search"
              value={regionQuery}
              onChange={(event) => setRegionQuery(event.target.value)}
            />
          </label>
          {current && (
            <button
              type="button"
              className={styles.skipToDistricts}
              onClick={() => districtSection.current?.focus()}
            >
              Перейти к районам
            </button>
          )}
          {picked.length >= maxGeoAreas && (
            <p className={styles.notice} role="status">
              Можно выбрать до {maxGeoAreas} регионов.
            </p>
          )}
          <div className={styles.regions}>
            {shownRegions.map(({ code, name }) => (
              <label key={code}>
                <input
                  type="checkbox"
                  checked={selectedRegions.has(code)}
                  disabled={
                    picked.length >= maxGeoAreas && !selectedRegions.has(code)
                  }
                  onChange={(event) => toggleRegion(code, event.target.checked)}
                />
                <span>{name}</span>
              </label>
            ))}
            {!shownRegions.length && (
              <p className={styles.notice}>
                Регион с таким названием не найден.
              </p>
            )}
          </div>
        </fieldset>
        <section
          ref={districtSection}
          tabIndex={-1}
          className={styles.districts}
          aria-label="Районы"
        >
          <h3>Районы</h3>
          {current ? (
            <>
              {picked.length > 1 ? (
                <label className={styles.searchLabel}>
                  Регион для поиска района
                  <select
                    value={current.regionCode}
                    onChange={(event) => setFocusedRegion(event.target.value)}
                  >
                    {picked.map(({ regionCode }) => (
                      <option key={regionCode} value={regionCode}>
                        {regionNames.get(regionCode) ?? regionCode}
                      </option>
                    ))}
                  </select>
                </label>
              ) : (
                <p className={styles.regionName}>
                  {regionNames.get(current.regionCode) ?? current.regionCode}
                </p>
              )}
              <button
                type="button"
                className={styles.whole}
                aria-pressed={!current.districts}
                onClick={() =>
                  setPicked(
                    picked.map((area) =>
                      area.regionCode === current.regionCode
                        ? { regionCode: area.regionCode }
                        : area,
                    ),
                  )
                }
              >
                Весь регион
              </button>
              <DistrictPicker
                key={current.regionCode}
                regionCode={current.regionCode}
                selected={current.districts ?? []}
                limitReached={districtCount >= maxSearchDistricts}
                onToggle={toggleDistrict}
              />
            </>
          ) : (
            <p className={styles.notice}>
              Выберите регион, чтобы найти районы.
            </p>
          )}
        </section>
      </div>
      <div className={styles.actions}>
        <button
          type="button"
          disabled={!picked.length}
          onClick={() => {
            regionInput.current?.focus({ preventScroll: true });
            setPicked([]);
            setRegionQuery('');
          }}
        >
          Сбросить
        </button>
        <button
          type="button"
          className={styles.apply}
          onClick={() => {
            close();
            onApply(picked.length ? normalizeGeoAreas(picked) : undefined);
          }}
        >
          Применить
        </button>
      </div>
    </dialog>,
    document.body,
  );
}

export default function SearchGeoAreas(props: Props) {
  const dialogId = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const { restoreFocusRef } = props;
  // Applying a filter remounts SearchView, then the region list loads again.
  useLayoutEffect(() => {
    const button = trigger.current;
    if (!button || !restoreFocusRef) return;
    if (restoreFocusRef.current && document.activeElement === document.body)
      button.focus({ preventScroll: true });
    restoreFocusRef.current = false;
    return () => {
      restoreFocusRef.current = document.activeElement === button;
    };
  }, [restoreFocusRef]);
  const selected = normalizeGeoAreas(
    props.geoAreas?.filter(
      ({ districts }) => !districts || districts.length > 0,
    ) ?? [],
  );
  const firstRegion = props.regions.find(
    (region) => region.code === selected[0]?.regionCode,
  );
  const count = selected.length;
  const districts = selected[0]?.districts?.length;
  const summary =
    count <= 1
      ? [
          firstRegion?.name ?? selected[0]?.regionCode,
          districts && districtCountLabel(districts),
        ]
          .filter(Boolean)
          .join(', ')
      : `${count} ${count < 5 ? 'региона' : 'регионов'}`;

  return (
    <>
      <button
        ref={trigger}
        type="button"
        className={styles.trigger}
        title={summary || undefined}
        aria-label="Регионы и районы"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-describedby={summary ? `${dialogId}-selection` : undefined}
        aria-controls={open ? dialogId : undefined}
        onClick={() => setOpen(true)}
      >
        <span id={`${dialogId}-selection`}>
          {summary || 'Регионы и районы'}
        </span>
        <span className={styles.caret} aria-hidden="true" />
      </button>
      {open && (
        <GeographyDialog
          {...props}
          geoAreas={selected}
          dialogId={dialogId}
          onClose={() => {
            setOpen(false);
            trigger.current?.focus({ preventScroll: true });
          }}
        />
      )}
    </>
  );
}
