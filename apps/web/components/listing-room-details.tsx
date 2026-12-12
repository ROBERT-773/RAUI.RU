import { useEffect, useRef, useState } from 'react';
import {
  readRoomDetails,
  roomLayoutLabels,
  type RoomDetail,
} from '../lib/listing-room-details';
import styles from './listing-checklist.module.css';

export default function ListingRoomDetails({
  value,
  count,
  hideArea,
  onChange,
  help,
}: {
  value: string;
  count: unknown;
  hideArea?: boolean;
  onChange?: (value: string) => void;
  help?: string;
}) {
  const [local, setLocal] = useState(value);
  const hidden = useRef<HTMLInputElement>(null);
  const current = onChange ? value : local;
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
    <details>
      <summary>
        {hideArea ? 'Планировка комнаты' : 'Площади и планировка комнат'}
      </summary>
      <input ref={hidden} type="hidden" name="room_details" value={current} />
      {visible === 0 && <p>Укажите количество комнат в характеристиках.</p>}
      {Array.from({ length: visible }, (_, index) => {
        const detail = details[index] ?? {};
        return (
          <fieldset key={index}>
            <legend>Комната {index + 1}</legend>
            <div className={styles.propertyGrid}>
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
                  <option value="isolated">{roomLayoutLabels.isolated}</option>
                  <option value="passage">{roomLayoutLabels.passage}</option>
                </select>
              </label>
            </div>
          </fieldset>
        );
      })}
      {help && <p role="alert">{help}</p>}
    </details>
  );
}
