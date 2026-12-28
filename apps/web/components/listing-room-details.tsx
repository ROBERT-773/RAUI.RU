import { ChevronDown, PanelsTopLeft } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import {
  readRoomDetails,
  roomAreaSummary,
  roomLayoutLabels,
  type RoomDetail,
} from '../lib/listing-room-details';

import styles from './listing-checklist.module.css';
import roomStyles from './listing-room-details.module.css';

type Areas = {
  total: string;
  kitchen: string | undefined;

  bathroom: string | undefined;
  bathroomHelp: string | undefined;
  multipleBathrooms: boolean;
  onBathroomChange: (value: string) => void;
};

const squareMeters = new Intl.NumberFormat('ru-RU', {
  maximumFractionDigits: 2,
});

function AreaBreakdown({
  areas,
  rooms,
}: {
  areas: Areas;
  rooms: RoomDetail[];
}) {
  const hint = useId();
  const result = roomAreaSummary(
    rooms,
    areas.kitchen,
    areas.bathroom,
    areas.total,
  );
  const remainder = result.remainder;
  return (
    <>
      {areas.bathroom !== undefined && (
        <input type="hidden" name="bathroom_area" value={areas.bathroom} />
      )}
      {(areas.kitchen !== undefined || areas.bathroom !== undefined) && (
        <div className={roomStyles.row}>
          {areas.kitchen !== undefined && (
            <p>
              Кухня —{' '}
              {areas.kitchen
                ? areas.kitchen.replace('.', ',') + ' м²'
                : 'не указана'}
              . Измените площадь в основном поле кухни.
            </p>
          )}
          {areas.bathroom !== undefined && (
            <label>
              {areas.multipleBathrooms ? 'Санузлы, м²' : 'Санузел, м²'}
              <input
                type="text"
                inputMode="decimal"
                aria-describedby={
                  areas.bathroomHelp || areas.multipleBathrooms
                    ? hint
                    : undefined
                }
                aria-invalid={Boolean(areas.bathroomHelp) || undefined}
                value={areas.bathroom.replace('.', ',')}
                onChange={(event) => {
                  const raw = event.currentTarget.value.replace(',', '.');
                  if (/^\d*(?:\.\d*)?$/.test(raw)) areas.onBathroomChange(raw);
                }}
              />
            </label>
          )}
        </div>
      )}
      {areas.bathroom !== undefined &&
        (areas.multipleBathrooms || areas.bathroomHelp) && (
          <p
            id={hint}
            className={roomStyles.note}
            role={areas.bathroomHelp ? 'alert' : undefined}
          >
            {areas.bathroomHelp ?? 'Укажите суммарную площадь всех санузлов.'}
          </p>
        )}
      <p>
        Жилая площадь — сумма площадей комнат без кухни и санузлов. Сверьте её с
        полем «Жилая площадь».
      </p>
      <output
        className={roomStyles.total}
        aria-label="Сумма площадей"
        aria-live="polite"
      >
        <span>
          Комнаты <strong>{squareMeters.format(result.rooms)} м²</strong>
        </span>
        <span>
          Всего учтено <strong>{squareMeters.format(result.sum)} м²</strong>
        </span>
        {remainder !== undefined && (
          <span data-over={remainder < 0 || undefined}>
            {remainder < 0 ? 'Сверх общей площади' : 'Осталось'}{' '}
            <strong>{squareMeters.format(Math.abs(remainder))} м²</strong>
          </span>
        )}
      </output>
    </>
  );
}

export default function ListingRoomDetails({
  value,
  count,
  hideArea,
  overallLayout,
  areas,
  onChange,
  help,
}: {
  value: string;
  count: unknown;
  hideArea?: boolean;
  overallLayout?: string;
  areas?: Areas;
  onChange?: (value: string) => void;
  help?: string;
}) {
  const [local, setLocal] = useState(value);
  const hidden = useRef<HTMLInputElement>(null);
  const current = onChange ? value : local;
  useEffect(() => {
    const plan = hidden.current?.closest('details');
    if (plan && (help || areas?.bathroomHelp)) plan.open = true;
  }, [help, areas?.bathroomHelp]);
  useEffect(() => {
    if (onChange) return;
    const form = hidden.current?.form;
    if (!form) return;
    const reset = () => setLocal(value);
    form.addEventListener('reset', reset);
    return () => form.removeEventListener('reset', reset);
  }, [onChange, value]);

  const details = readRoomDetails(current);
  const numberOfRooms = Number(count);
  const visible = Math.max(
    details.length,
    Number.isInteger(numberOfRooms) && numberOfRooms > 0
      ? Math.min(numberOfRooms, 40)
      : 0,
  );

  function update(index: number, detail: RoomDetail) {
    const rows = Array.from(
      { length: Math.max(details.length, index + 1) },
      (_, row) => (row === index ? detail : (details[row] ?? {})),
    );
    while (rows.length && Object.keys(rows.at(-1) ?? {}).length === 0)
      rows.pop();
    const next = rows.length ? JSON.stringify(rows) : '';
    if (onChange) onChange(next);
    else setLocal(next);
  }

  return (
    <details
      className={areas ? roomStyles.panel : undefined}
      data-metric={areas && 'room_details'}
    >
      <summary>
        {areas && <PanelsTopLeft size={18} aria-hidden="true" />}
        {hideArea
          ? 'Планировка комнаты'
          : overallLayout
            ? 'Площади комнат'
            : 'Площади и планировка комнат'}
        {areas && <ChevronDown size={18} aria-hidden="true" />}
      </summary>
      <input ref={hidden} type="hidden" name="room_details" value={current} />
      {overallLayout && (
        <p className={roomStyles.note}>
          Чтобы задать планировку каждой комнаты, выберите «Не указано» в поле
          «Планировка квартиры».
        </p>
      )}
      {visible === 0 && <p>Укажите количество комнат в характеристиках.</p>}
      {Array.from({ length: visible }, (_, index) => {
        const detail = details[index] ?? {};
        return (
          <fieldset key={index}>
            <legend>Комната {index + 1}</legend>
            <div className={areas ? roomStyles.row : styles.propertyGrid}>
              {hideArea ? (
                detail.area !== undefined && (
                  <p>Ранее указано: {detail.area} м²</p>
                )
              ) : (
                <label>
                  Площадь, м²
                  <input
                    aria-label={`Площадь комнаты ${index + 1}, м²`}
                    type="number"
                    min="0.01"
                    max="1000"
                    step="any"
                    value={detail.area ?? ''}
                    onChange={(event) => {
                      const { layout } = detail;
                      const area = event.currentTarget.valueAsNumber;
                      update(index, {
                        ...(Number.isFinite(area) && { area }),
                        ...(layout && { layout }),
                      });
                    }}
                  />
                </label>
              )}
              {!overallLayout && (
                <label>
                  Планировка
                  <select
                    aria-label={`Планировка комнаты ${index + 1}`}
                    value={detail.layout ?? ''}
                    onChange={(event) => {
                      const { area } = detail;
                      const layout = event.currentTarget.value;
                      update(index, {
                        ...(area !== undefined && { area }),
                        ...((layout === 'isolated' || layout === 'passage') && {
                          layout,
                        }),
                      });
                    }}
                  >
                    <option value="">Не указано</option>
                    <option value="isolated">
                      {roomLayoutLabels.isolated}
                    </option>
                    <option value="passage">{roomLayoutLabels.passage}</option>
                  </select>
                </label>
              )}
            </div>
          </fieldset>
        );
      })}
      {areas && !hideArea && <AreaBreakdown areas={areas} rooms={details} />}
      {help && <p role="alert">{help}</p>}
    </details>
  );
}
