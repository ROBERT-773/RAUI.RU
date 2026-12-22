import {
  attributeLabels,
  houseOfferFieldLabel,
  listingAttributeValue,
} from '../../../lib/labels';
import {
  commercialInfrastructureLabels,
  isCommercialInfrastructureCode,
  type PublicNewBuildFacts,
} from '@raui/types/product';
import { commercialInfrastructureOptions } from '../../../lib/commercial-infrastructure';
import { listingAttributeName } from '../../../lib/listing-attribute-fields';
import {
  accessibilityFields,
  accessibilityLegend,
  isAccessibilityField,
  isKnownAccessibilityFact,
} from '../../../lib/listing-accessibility';
import { displayNewBuildFacts } from '../../../lib/new-build-facts';
import {
  readRoomDetails,
  roomLayoutLabels,
} from '../../../lib/listing-room-details';
import styles from './listing-summary.module.css';

const primaryKeys = [
  houseOfferFieldLabel('sale'),
  houseOfferFieldLabel('long_rent'),
  'rooms',
  'country_bedroom_count',
  'area',
  'floor',
  'land_area',
  'living_area',
  'kitchen_area',
];
const roomPrimaryKeys = [
  'rooms_in_apartment',
  'rooms_for_rent',
  'area',
  'room_area',
  'kitchen_area',
];

function displayFact(key: string, value: unknown) {
  const area =
    key === 'area' || key.endsWith('_area') || key === 'Площадь комнат, м²';
  if (
    (typeof value === 'number' && (area || !Number.isInteger(value))) ||
    (typeof value === 'string' && area && /^\d+(?:\.\d+)?$/u.test(value))
  )
    return Number(value).toLocaleString('ru-RU', { maximumFractionDigits: 10 });
  return listingAttributeValue(key, value);
}

function Facts({
  items,
  land,
  room,
}: {
  items: [string, unknown][];
  land: boolean;
  room: boolean;
}) {
  return (
    <dl className={`${styles.facts} ${styles.propertyFacts}`}>
      {items.map(([key, value]) => (
        <div key={key}>
          <dt>
            {listingAttributeName(
              { code: key, name: attributeLabels[key] ?? key },
              land,
              room ? 'room' : undefined,
            )}
          </dt>
          <dd>
            {displayFact(key, value)}
            {(key === 'land_area' || (land && key === 'area')) &&
              Number.isFinite(Number(value)) &&
              Number(value) > 0 &&
              ` (${(Number(value) / 100).toLocaleString('ru-RU', { maximumFractionDigits: 4 })} сот.)`}
          </dd>
        </div>
      ))}
    </dl>
  );
}

export function PropertyFacts({
  items,
  land = false,
  room = false,
  newBuild,
  expanded = false,
}: {
  items: [string, unknown][];
  land?: boolean;
  room?: boolean;
  newBuild?: PublicNewBuildFacts | undefined;
  expanded?: boolean;
}) {
  const { completion, finish, saleContract } = displayNewBuildFacts(newBuild);
  const byKey = new Map(items);
  const details = readRoomDetails(byKey.get('room_details'));
  const singleRoom = room && details.length <= 1 && byKey.has('room_area');
  const rooms = details.map((detail) =>
    singleRoom ? { layout: detail.layout, area: undefined } : detail,
  );
  const metrics = room ? roomPrimaryKeys : primaryKeys;
  const exactCount = (code: string) => {
    const value = byKey.get(code);
    return (
      typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
    );
  };
  const ordered: [string, unknown][] = [];
  if (completion) ordered.push(['Срок сдачи ЖК', completion]);
  if (finish) ordered.push(['Отделка новостройки', finish]);
  if (saleContract) ordered.push(['Вид договора', saleContract]);
  ordered.push(
    ...metrics
      .filter((key) => byKey.has(key))
      .map((key): [string, unknown] => [
        room && details.length > 1 && key === 'room_area'
          ? 'Площадь комнат, м²'
          : key,
        byKey.get(key),
      ]),
    ...items.filter(
      ([key]) =>
        key !== 'room_details' &&
        !isAccessibilityField(key) &&
        !isCommercialInfrastructureCode(key) &&
        !metrics.includes(key) &&
        !(room && key === 'rooms') &&
        !(key === 'balcony' && exactCount('balcony_count')) &&
        !(key === 'loggia' && exactCount('loggia_count')),
    ),
  );
  const hasRoomDetails = rooms.some(({ area, layout }) => area || layout);
  const roomLabel = singleRoom
    ? 'Планировка комнаты'
    : 'Площади и планировка комнат';
  const roomFacts = hasRoomDetails && (
    <dl className={`${styles.facts} ${styles.propertyFacts}`}>
      {rooms.map(({ area, layout }, index) =>
        area || layout ? (
          <div key={index}>
            <dt>Комната {index + 1}</dt>
            <dd>
              {[
                area && `${area.toLocaleString('ru-RU')} м²`,
                layout && roomLayoutLabels[layout],
              ]
                .filter(Boolean)
                .join(' · ')}
            </dd>
          </div>
        ) : null,
      )}
    </dl>
  );
  const accessibility = accessibilityFields(
    items
      .filter(([code, value]) => isKnownAccessibilityFact(code, value))
      .map(([code, value]) => ({ code, value })),
  ).map(({ code, value }): [string, unknown] => [code, value]);
  const infrastructure = commercialInfrastructureOptions.filter(
    (code) => byKey.get(code) === true,
  );
  if (
    !ordered.length &&
    !hasRoomDetails &&
    !accessibility.length &&
    !infrastructure.length
  )
    return null;
  return (
    <>
      {(ordered.length > 0 || hasRoomDetails) && (
        <section className={styles.section}>
          <h2>Характеристики</h2>
          {ordered.length > 0 && (
            <Facts
              items={expanded ? ordered : ordered.slice(0, 5)}
              land={land}
              room={room}
            />
          )}
          {roomFacts &&
            (expanded ? (
              <>
                <h3>{roomLabel}</h3>
                {roomFacts}
              </>
            ) : (
              <details className={styles.disclosure}>
                <summary>{roomLabel}</summary>
                {roomFacts}
              </details>
            ))}
          {!expanded && ordered.length > 5 && (
            <details className={styles.disclosure}>
              <summary>
                <span className={styles.whenClosed}>Все характеристики</span>
                <span className={styles.whenOpen}>Свернуть характеристики</span>
              </summary>
              <Facts items={ordered.slice(5)} land={land} room={room} />
            </details>
          )}
        </section>
      )}
      {accessibility.length > 0 && (
        <section className={styles.section}>
          <h2>{accessibilityLegend}</h2>
          <Facts items={accessibility} land={false} room={room} />
        </section>
      )}
      {infrastructure.length > 0 && (
        <section className={styles.section}>
          <h2>Инфраструктура</h2>
          <p>
            {infrastructure
              .map((code) => commercialInfrastructureLabels[code])
              .join(' · ')}
          </p>
        </section>
      )}
    </>
  );
}

function previewEnd(value: string) {
  if (value.length <= 360) return value.length;
  const start = value.slice(0, 361);
  const sentences = Array.from(start.matchAll(/[.!?…][»”")]*?(?=\s)/gu));
  const last = sentences.at(-1);
  if (last) return last.index + last[0].length;
  const boundary = start.search(/\s\S*$/u);
  // Keep an unusually long first word intact, including any surrogate pairs.
  const next = boundary < 0 ? value.search(/\s/u) : boundary;
  return next < 0 ? value.length : next;
}

export function PropertyDescription({ text }: { text: string }) {
  const value = text.trim();
  if (!value) return null;
  const cut = previewEnd(value);
  return (
    <section className={`${styles.section} ${styles.descriptionSection}`}>
      <h2>Описание</h2>
      <p className={styles.description}>
        {value.slice(0, cut)}
        {cut < value.length && (
          <span className={styles.remainder} id="description-remainder">
            {value.slice(cut)}
          </span>
        )}
      </p>
      {cut < value.length && (
        <details className={styles.disclosure}>
          <summary aria-controls="description-remainder">
            <span className={styles.whenClosed}>Читать далее</span>
            <span className={styles.whenOpen}>Свернуть описание</span>
          </summary>
        </details>
      )}
    </section>
  );
}
