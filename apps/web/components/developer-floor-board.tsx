import { useState } from 'react';
import { dealLabel, formatListingPrice } from '../lib/labels';
import type { DeveloperHierarchy } from './developer-projects';
import { listingStatusLabel } from './listing-editor-status';
import styles from './developer-floor-board.module.css';

type Option = { id: string; name: string };

function parentOptions(
  known: Option[],
  references: (string | null)[],
  unbound: string,
  outside: string,
) {
  const options = new Map(known.map((item) => [item.id, item.name]));
  for (const reference of references) {
    const key = reference ?? '';
    if (!options.has(key))
      options.set(key, reference ? outside + ' · ' + reference : unbound);
  }
  return Array.from(options, ([id, name]) => ({ id, name }));
}

export default function DeveloperFloorBoard({
  complexes,
  buildings,
  sections,
  floors,
  units,
}: DeveloperHierarchy) {
  const [buildingChoice, setBuildingChoice] = useState<string | null>(null);
  const [floorChoice, setFloorChoice] = useState<string | null>(null);
  if (!units.length && !buildings.length) return null;

  const complexNames = new Map(complexes.map((item) => [item.id, item.name]));
  const buildingOptions = parentOptions(
    buildings.map((building) => ({
      id: building.id,
      name:
        building.name +
        ' · ' +
        (building.complex_id
          ? (complexNames.get(building.complex_id) ?? 'ЖК за пределами выборки')
          : 'без ЖК'),
    })),
    units.map((unit) => unit.building_id),
    'Без привязки к корпусу',
    'Корпус за пределами выборки',
  );
  const buildingId =
    buildingChoice ??
    (units.length ? (units[0]!.building_id ?? '') : buildingOptions[0]!.id);
  const buildingUnits = units.filter(
    (unit) => (unit.building_id ?? '') === buildingId,
  );
  const sectionNames = new Map(
    sections
      .filter((section) => section.building_id === buildingId)
      .map((section) => [section.id, section.name]),
  );
  const floorIds = buildingUnits.map((unit) => unit.floor_id);
  const referencedFloors = new Set(floorIds);
  const floorOptions = parentOptions(
    floors
      .filter(
        (floor) =>
          sectionNames.has(floor.section_id) || referencedFloors.has(floor.id),
      )
      .sort(
        (a, b) =>
          a.number - b.number || a.section_id.localeCompare(b.section_id),
      )
      .map((floor) => ({
        id: floor.id,
        name:
          'Этаж ' +
          floor.number +
          ' · ' +
          (sectionNames.get(floor.section_id) ?? 'секция за пределами выборки'),
      })),
    floorIds,
    'Без привязки к этажу',
    'Этаж за пределами выборки',
  );
  const floorId =
    floorChoice ??
    (buildingUnits.length
      ? (buildingUnits[0]!.floor_id ?? '')
      : (floorOptions[0]?.id ?? ''));
  const visible = buildingUnits
    .filter((unit) => (unit.floor_id ?? '') === floorId)
    .sort((a, b) =>
      (a.unit_number ?? '').localeCompare(b.unit_number ?? '', 'ru', {
        numeric: true,
      }),
    );
  const offers = visible.reduce((count, unit) => count + unit.offers.length, 0);
  return (
    <section aria-label="Шахматка помещений" className={styles.board}>
      <h4>Шахматка помещений</h4>
      {units.length === 100 && (
        <p>
          Показаны первые 100 помещений организации. В корпусах и на этажах
          могут быть другие помещения.
        </p>
      )}
      <div className={styles.filters}>
        <label>
          Корпус
          <select
            value={buildingId}
            onChange={(event) => {
              setBuildingChoice(event.target.value);
              setFloorChoice(null);
            }}
          >
            {buildingOptions.map((option) => (
              <option key={option.id} value={option.id}>
                {option.name}
              </option>
            ))}
          </select>
        </label>
        {floorOptions.length > 0 && (
          <label>
            Этаж и секция
            <select
              value={floorId}
              onChange={(event) => setFloorChoice(event.target.value)}
            >
              {floorOptions.map((option) => (
                <option key={option.id} value={option.id}>
                  {option.name}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>
      <p role="status">
        Помещений в выборке — {visible.length}. Объявлений — {offers}.
      </p>
      {visible.length > 0 && (
        <ul className={styles.units} aria-label="Помещения выбранного этажа">
          {visible.map((unit) => (
            <li key={unit.id}>
              <strong>
                {unit.unit_number?.trim()
                  ? 'Помещение № ' + unit.unit_number
                  : 'Помещение без номера'}
              </strong>
              {!unit.unit_number?.trim() && <small>ID {unit.id}</small>}
              {unit.offers.length ? (
                <ul aria-label="Объявления помещения">
                  {unit.offers.map((offer) => (
                    <li key={offer.id}>
                      <span>{dealLabel(offer.dealType)} · </span>
                      <span>{listingStatusLabel(offer.status)}</span>
                      <strong>
                        {offer.price == null
                          ? 'Цена не указана'
                          : formatListingPrice(offer.price, offer.dealType)}
                      </strong>
                    </li>
                  ))}
                </ul>
              ) : (
                <p>Объявлений нет.</p>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
