'use client';
import { trackInteraction } from '../lib/analytics';

import type { SearchDefinition } from '@raui/types/product';
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { api } from '../lib/client';
import catalogue from '../lib/moscow-district-groups.json';
import { encodeSearchDefinition } from '../lib/search-url-definition';
import styles from './district-search.module.css';

// Moscow administrative districts, including the 256-РМ reassignment of Внуково.
// https://www.mos.ru/upload/documents/docs/8217/256-RM-bngh4.pdf
const fold = (text: string) =>
  text.trim().toLocaleLowerCase('ru').replaceAll('ё', 'е');
const districtNames = new Map(
  Object.values(catalogue)
    .flat()
    .map((name) => [fold(name), name]),
);
type Props = {
  definition: SearchDefinition;
  onApply?: (next: SearchDefinition) => void;
  fallback?: ReactNode;
};

function DistrictDialog({
  definition,
  onApply,
  onClose,
}: Props & { onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const id = useId();
  const [filter, setFilter] = useState('');
  const [picked, setPicked] = useState(() => [
    ...new Set(
      [
        ...(definition.districts ?? []),
        ...(definition.district ? [definition.district] : []),
      ].map((name) => districtNames.get(fold(name)) ?? name),
    ),
  ]);
  const [count, setCount] = useState<{
    key: string;
    value: number;
    estimate: boolean;
  }>();
  const next: SearchDefinition = { ...definition, regionCode: 'moscow' };
  delete next.district;
  delete next.districts;
  delete next.cursor;
  if (picked.length) next.districts = picked;
  // A selection in an existing map keeps its bounds, polygon and other conditions.
  const request = JSON.stringify(next);
  useEffect(() => {
    const el = dialog.current;
    if (el && !el.open) el.showModal();
    return () => {
      if (el?.open) el.close();
    };
  }, []);
  useEffect(() => {
    let current = true;
    const timer = setTimeout(() => {
      api<{ total: number; totalIsEstimate?: boolean }>('v1/search', 'POST', {
        ...JSON.parse(request),
        limit: 1,
      })
        .then((result) => {
          if (current && Number.isFinite(result.total))
            setCount({
              key: request,
              value: result.total,
              estimate: result.totalIsEstimate === true,
            });
        })
        .catch(() => {
          /* Applying the conditions remains available when the count is delayed. */
        });
    }, 240);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [request]);
  const query = fold(filter);
  const groups = Object.entries(catalogue)
    .map(([name, all]) => ({
      name,
      all,
      shown: all.filter(
        (n) => fold(n).includes(query) || fold(name).includes(query),
      ),
    }))
    .filter((g) => g.shown.length);
  function toggle(names: string[]) {
    setPicked((prev) =>
      names.every((n) => prev.includes(n))
        ? prev.filter((n) => !names.includes(n))
        : [...new Set([...prev, ...names])],
    );
  }
  function apply() {
    dialog.current?.close();
    if (onApply) onApply(next);
    else {
      trackInteraction('search', 'filter_apply');
      window.location.assign(
        '/search?' +
          new URLSearchParams({ definition: encodeSearchDefinition(next) }),
      );
    }
  }
  return createPortal(
    <dialog
      ref={dialog}
      className={styles.dialog}
      aria-labelledby={id}
      onClose={(e) => {
        if (!e.currentTarget.open) onClose();
      }}
    >
      <div className={styles.head}>
        <h2 id={id}>Районы Москвы</h2>
        <button
          type="button"
          aria-label="Закрыть районный поиск"
          onClick={() => dialog.current?.close()}
        >
          ×
        </button>
      </div>
      <label className={styles.search}>
        Найти район или округ
        <input
          type="search"
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
        />
      </label>
      <div className={styles.list}>
        {groups.map(({ name, all, shown }) => (
          <fieldset key={name}>
            <legend>
              <label>
                <input
                  type="checkbox"
                  checked={all.every((n) => picked.includes(n))}
                  ref={(node) => {
                    if (node)
                      node.indeterminate =
                        all.some((n) => picked.includes(n)) &&
                        !all.every((n) => picked.includes(n));
                  }}
                  onChange={() => toggle(all)}
                />
                {name}
              </label>
            </legend>
            <div>
              {shown.map((n) => (
                <label key={n}>
                  <input
                    type="checkbox"
                    checked={picked.includes(n)}
                    onChange={() => toggle([n])}
                  />
                  {n}
                </label>
              ))}
            </div>
          </fieldset>
        ))}
        {!groups.length && <p>По этому названию районы не найдены.</p>}
        {picked.some((n) => !districtNames.has(fold(n))) && (
          <fieldset>
            <legend>Ранее выбранные районы</legend>
            {picked
              .filter((n) => !districtNames.has(fold(n)))
              .map((n) => (
                <label key={n}>
                  <input type="checkbox" checked onChange={() => toggle([n])} />
                  {n}
                </label>
              ))}
          </fieldset>
        )}
      </div>
      <div className={styles.actions}>
        <button
          type="button"
          onClick={() => setPicked([])}
          disabled={!picked.length}
        >
          Очистить всё
        </button>
        <button type="button" className="primary" onClick={apply}>
          Показать предложения
          {count?.key === request
            ? ' (' +
              (count.estimate ? '≈ ' : '') +
              count.value.toLocaleString('ru-RU') +
              ')'
            : ''}
        </button>
      </div>
    </dialog>,
    document.body,
  );
}
export default function DistrictSearch(props: Props) {
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  if (
    props.definition.ruralPath ||
    (props.definition.regionCode && props.definition.regionCode !== 'moscow') ||
    (props.definition.locality && fold(props.definition.locality) !== 'москва')
  )
    return props.fallback ?? null;
  return (
    <>
      <input
        type="hidden"
        name="district"
        value={props.definition.district ?? ''}
        readOnly
      />
      <button
        type="button"
        ref={trigger}
        aria-label="Районы Москвы"
        aria-haspopup="dialog"
        onClick={() => setOpen(true)}
      >
        Район
      </button>
      {open && (
        <DistrictDialog
          {...props}
          onClose={() => {
            setOpen(false);
            trigger.current?.focus();
          }}
        />
      )}
    </>
  );
}
