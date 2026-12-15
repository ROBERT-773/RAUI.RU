import { Check, ChevronDown, DoorClosed, Plus, Trash2 } from 'lucide-react';
import { useId, useLayoutEffect, useRef, useState } from 'react';
import { offeredRoomsIssue } from '@raui/types/product';
import {
  readRoomDetails,
  roomLayoutLabels,
  type RoomDetail,
} from '../lib/listing-room-details';
import ListingMeasureInput from './listing-measure-input';
import ListingRequiredMark from './listing-required-mark';
import styles from './listing-offered-rooms.module.css';

type Change = (code: string, value: string) => void;

const squareMeters = new Intl.NumberFormat('ru-RU', {
  maximumFractionDigits: 2,
});

function incomplete(row: RoomDetail) {
  return !row.area || !row.layout;
}

function missingField(row: RoomDetail) {
  return !row.area ? 'input' : 'select';
}

function storeRooms(rows: RoomDetail[], rent: boolean, change: Change) {
  const sum = rows.reduce((total, row) => total + (row.area ?? 0), 0);
  change('room_area', sum ? String(Math.round(sum * 100) / 100) : '');
  change(
    'room_details',
    rows.length === 1
      ? rows[0]?.layout
        ? JSON.stringify([{ layout: rows[0].layout }])
        : ''
      : JSON.stringify(rows),
  );
  if (rent) change('rooms_for_rent', String(rows.length));
}

export default function ListingOfferedRooms({
  values,
  change,
  deal,
  help,
}: {
  values: Record<string, unknown>;
  change: Change;
  deal: string;
  help: string | undefined;
}) {
  const id = useId();
  const group = useRef<HTMLDivElement>(null);
  const focusAfterEdit = useRef<{ index: number; target: string } | null>(null);
  const details = readRoomDetails(values.room_details);
  const total = Number(values.rooms_in_apartment);
  const limit = Math.min(40, total > 0 ? total : 40);
  // Keep the area of a legacy draft with a count but no individual breakdown.
  const size = Math.max(1, details.length);
  // A pre-existing room detail may have an area independent of room_area.
  // A layout-only edit must not erase or replace that historical value.
  const legacyArea = size === 1 ? details[0]?.area : undefined;
  const first = Number(String(values.room_area ?? '').replace(',', '.'));
  const rows = Array.from({ length: size }, (_, i): RoomDetail =>
    i === 0 && details.length < 2 && first > 0
      ? { ...details[0], area: first }
      : (details[i] ?? {}),
  );
  const [entry, setEntry] = useState<{ i: number; raw: string }>();
  // A restored draft starts at its first gap. Manual navigation takes priority
  // until the user finishes the current card, even while typing a decimal.
  const [editing, setEditing] = useState<number>();
  const [attempted, setAttempted] = useState(false);
  const sum = rows.reduce((acc, r) => acc + (r.area ?? 0), 0);
  const areasComplete = rows.every((row) => row.area);
  const missing = rows.findIndex(incomplete);
  const active = editing ?? missing;
  const groupIssue =
    size > 1 && missing === -1
      ? (help ?? offeredRoomsIssue(values))
      : undefined;
  const alert = size === 1 ? help : help || attempted ? groupIssue : undefined;
  const rent = deal === 'long_rent';
  const title =
    rent || deal === 'short_rent' ? 'Комнаты в аренду' : 'Комнаты на продажу';

  useLayoutEffect(() => {
    const pending = focusAfterEdit.current;
    if (!pending) return;
    focusAfterEdit.current = null;
    const room = group.current?.querySelectorAll('section')[pending.index];
    room?.querySelector<HTMLElement>(pending.target)?.focus();
  }, [size, active]);

  function open(index: number) {
    const row = rows[index];
    if (row && incomplete(row)) {
      focusAfterEdit.current = { index, target: missingField(row) };
    }
    setAttempted(false);
    setEditing(index);
  }

  function finish(i: number) {
    const row = rows[i]!;
    if (incomplete(row) || groupIssue) {
      setAttempted(true);
      const card = group.current?.querySelectorAll('section')[i];
      card
        ?.querySelector<HTMLElement>(
          incomplete(row) ? missingField(row) : 'input',
        )
        ?.focus();
      return;
    }
    if (missing !== -1) {
      const next = rows.findIndex((r, index) => index > i && incomplete(r));
      open(next === -1 ? missing : next);
    } else {
      focusAfterEdit.current = { index: i, target: 'button[aria-expanded]' };
      open(-1);
    }
  }

  function resize(next: RoomDetail[], index: number) {
    const pending = next.length > size ? index : next.findIndex(incomplete);
    if (next.length > 1 && pending >= 0) {
      focusAfterEdit.current = {
        index: pending,
        target: missingField(next[pending]!),
      };
    } else {
      focusAfterEdit.current = {
        index: Math.min(index, next.length - 1),
        target: 'button[aria-expanded],strong[tabindex]',
      };
    }
    setAttempted(false);
    setEditing(next.length > size ? index : undefined);
    setEntry(undefined);
    storeRooms(next, rent, change);
  }

  function update(i: number, next: RoomDetail) {
    setEditing(i);
    const updated = rows.map((row, index) => (index === i ? next : row));
    storeRooms(updated, rent, change);
  }
  return (
    <div
      ref={group}
      data-metric="room_details"
      data-stacked={size > 1 ? '' : undefined}
      className={styles.rooms}
      role="group"
      aria-label={title}
    >
      <input
        type="hidden"
        name="room_details"
        value={String(values.room_details ?? '')}
      />
      {size > 1 && rent && (
        <input
          type="hidden"
          name="rooms_for_rent"
          value={String(values.rooms_for_rent ?? '')}
        />
      )}
      {size > 1 && (
        <input
          type="hidden"
          name="room_area"
          value={String(values.room_area ?? '')}
        />
      )}
      {size > 1 && (
        <div className={styles.heading}>
          <strong>{title}</strong>
          {total > 0 && (
            <span>
              {size} из {total}
            </span>
          )}
        </div>
      )}
      {rows.map((row, i) => {
        const key = id + '-' + i;
        const summary =
          size > 1 && row.area && row.layout
            ? squareMeters.format(row.area) +
              ' м² · ' +
              roomLayoutLabels[row.layout]
            : '';
        const expanded = size === 1 || active === i;
        const action = expanded
          ? summary
            ? 'Свернуть'
            : 'Позже'
          : summary
            ? 'Изменить'
            : 'Дополнить';
        const hint = !row.area
          ? row.layout
            ? 'Укажите площадь'
            : 'Площадь и планировка'
          : 'Выберите планировку';
        const problem =
          size > 1 &&
          !summary &&
          ((attempted && expanded) || (help && missing === i))
            ? !row.area
              ? 'Укажите площадь комнаты ' + (i + 1) + '.'
              : 'Выберите планировку комнаты ' + (i + 1) + '.'
            : undefined;
        const errorId = problem ? key + '-issue' : alert ? id : undefined;
        const name = size === 1 ? 'Планировка комнаты' : 'Комната ' + (i + 1);
        const text =
          entry?.i === i && Number(entry.raw) === (row.area ?? 0)
            ? entry.raw
            : String(row.area ?? '');
        return (
          <section
            key={i}
            className={styles.room}
            aria-labelledby={key}
            data-open={size > 1 && expanded}
          >
            {size > 1 ? (
              <button
                type="button"
                data-metric-focus={
                  missing === -1 && i === Math.max(0, active) ? '' : undefined
                }
                aria-invalid={
                  (!!alert && i === Math.max(0, active)) || undefined
                }
                className={styles.toggle}
                aria-controls={key + '-fields'}
                aria-expanded={expanded}
                aria-label={
                  action === 'Позже'
                    ? 'Заполнить комнату ' + (i + 1) + ' позже'
                    : action + ' комнату ' + (i + 1)
                }
                aria-describedby={
                  alert ? id : expanded ? undefined : key + '-summary'
                }
                onClick={() => open(expanded ? -1 : i)}
              >
                <span className={styles.icon}>
                  {summary && !expanded && !groupIssue ? (
                    <Check size={20} aria-hidden="true" />
                  ) : (
                    <DoorClosed size={20} aria-hidden="true" />
                  )}
                </span>
                <span className={styles.caption}>
                  <strong id={key}>{name}</strong>
                  {!expanded && (
                    <span id={key + '-summary'}>{summary || hint}</span>
                  )}
                </span>
                <span className={styles.action}>
                  {action}
                  <ChevronDown size={17} aria-hidden="true" />
                </span>
              </button>
            ) : (
              <strong className={styles.title} id={key} tabIndex={-1}>
                {name}
              </strong>
            )}
            <div
              id={key + '-fields'}
              data-room-fields=""
              hidden={!expanded}
              className={styles.fields}
              onKeyDown={(event) => {
                if (
                  size > 1 &&
                  event.key === 'Enter' &&
                  event.target instanceof HTMLInputElement &&
                  !event.nativeEvent.isComposing
                ) {
                  event.preventDefault();
                  finish(i);
                }
              }}
            >
              {legacyArea !== undefined && (
                <p className={styles.previousArea}>
                  Ранее указано {String(legacyArea).replace('.', ',')} м²
                </p>
              )}
              <div className={size > 1 ? styles.row : undefined}>
                {size > 1 && (
                  <label>
                    Площадь
                    <ListingRequiredMark />
                    <ListingMeasureInput
                      kind="area"
                      data-metric-focus={
                        missing === i && !row.area ? '' : undefined
                      }
                      aria-label={'Площадь комнаты ' + (i + 1) + ', м²'}
                      aria-required="true"
                      aria-describedby={errorId}
                      aria-invalid={!!problem && !row.area}
                      value={text}
                      onValueChange={(raw) => {
                        if (
                          !/^\d{0,4}(?:\.\d{0,2})?$/.test(raw) ||
                          Number(raw) > 1000
                        )
                          return;
                        setEntry({ i, raw });
                        update(i, {
                          ...(row.layout && { layout: row.layout }),
                          ...(Number(raw) > 0 && { area: Number(raw) }),
                        });
                      }}
                    />
                  </label>
                )}
                <label>
                  {size > 1 && (
                    <>
                      Планировка
                      <ListingRequiredMark />
                    </>
                  )}
                  <span className={styles.select}>
                    <select
                      data-metric-focus={
                        size > 1 && missing === i && row.area ? '' : undefined
                      }
                      aria-label={'Планировка комнаты ' + (i + 1)}
                      aria-required={size > 1}
                      aria-describedby={errorId}
                      aria-invalid={!!problem && !!row.area && !row.layout}
                      value={row.layout ?? ''}
                      onChange={(event) => {
                        const layout = event.currentTarget.value;
                        if (size === 1) {
                          change(
                            'room_details',
                            layout || legacyArea !== undefined
                              ? JSON.stringify([
                                  {
                                    area: legacyArea,
                                    layout: layout || undefined,
                                  },
                                ])
                              : '',
                          );
                          return;
                        }
                        update(i, {
                          ...(row.area && { area: row.area }),
                          ...((layout === 'isolated' ||
                            layout === 'passage') && {
                            layout,
                          }),
                        });
                      }}
                    >
                      <option value="">
                        {size > 1 ? 'Выберите' : 'Необязательно'}
                      </option>
                      <option value="isolated">
                        {roomLayoutLabels.isolated}
                      </option>
                      <option value="passage">
                        {roomLayoutLabels.passage}
                      </option>
                    </select>
                    <ChevronDown size={17} aria-hidden="true" />
                  </span>
                </label>
              </div>
              {problem && (
                <small role="alert" id={errorId}>
                  {problem}
                </small>
              )}
              {size > 1 && (
                <div className={styles.actions}>
                  <button
                    type="button"
                    className={styles.remove}
                    aria-label={'Убрать комнату ' + (i + 1)}
                    onClick={() =>
                      resize(
                        rows.filter((_, index) => i !== index),
                        i,
                      )
                    }
                  >
                    <Trash2 size={16} aria-hidden="true" />
                    Убрать
                  </button>
                  <button
                    type="button"
                    className={styles.done}
                    onClick={() => finish(i)}
                  >
                    <Check size={17} aria-hidden="true" />
                    Готово
                  </button>
                </div>
              )}
            </div>
          </section>
        );
      })}
      {alert && (
        <small role="alert" id={id}>
          {alert}
        </small>
      )}
      {deal !== 'short_rent' && size < limit && (
        <button
          type="button"
          className={styles.add}
          onClick={() => resize([...rows, {}], size)}
        >
          <Plus size={19} aria-hidden="true" />
          Добавить комнату
        </button>
      )}
      {size > 1 && (
        <output className={styles.total} aria-live="polite" aria-atomic="true">
          <span>
            {areasComplete && size === 2
              ? rows
                  .map((room) => squareMeters.format(room.area ?? 0) + ' м²')
                  .join(' + ')
              : 'Площадь комнат'}
          </span>
          <strong>
            {areasComplete ? 'Всего ' + squareMeters.format(sum) + ' м²' : '—'}
          </strong>
        </output>
      )}
    </div>
  );
}
