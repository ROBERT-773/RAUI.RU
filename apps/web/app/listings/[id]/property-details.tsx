import { attributeLabels, attributeValue } from '../../../lib/labels';
import styles from './listing-summary.module.css';

const primaryKeys = [
  'rooms',
  'area',
  'floor',
  'land_area',
  'living_area',
  'kitchen_area',
];

function Facts({ items, land }: { items: [string, unknown][]; land: boolean }) {
  return (
    <dl className={`${styles.facts} ${styles.propertyFacts}`}>
      {items.map(([key, value]) => (
        <div key={key}>
          <dt>
            {land && key === 'area'
              ? 'Площадь участка, м²'
              : (attributeLabels[key] ?? key)}
          </dt>
          <dd>
            {attributeValue(value)}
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
}: {
  items: [string, unknown][];
  land?: boolean;
}) {
  if (!items.length) return null;
  const byKey = new Map(items);
  const ordered = [
    ...primaryKeys
      .filter((key) => byKey.has(key))
      .map((key): [string, unknown] => [key, byKey.get(key)]),
    ...items.filter(([key]) => !primaryKeys.includes(key)),
  ];
  return (
    <section className={styles.section}>
      <h2>Характеристики</h2>
      <Facts items={ordered.slice(0, 5)} land={land} />
      {ordered.length > 5 && (
        <details className={styles.disclosure}>
          <summary>Все характеристики</summary>
          <Facts items={ordered.slice(5)} land={land} />
        </details>
      )}
    </section>
  );
}

export function PropertyDescription({ text }: { text: string }) {
  const value = text.trim();
  if (!value) return null;
  const boundary =
    value.length > 360 ? value.slice(220, 360).search(/\s/u) : -1;
  const cut =
    value.length <= 360 ? value.length : boundary < 0 ? 360 : 220 + boundary;
  return (
    <section className={`${styles.section} ${styles.descriptionSection}`}>
      <h2>Описание</h2>
      <p className={styles.description}>{value.slice(0, cut)}</p>
      {cut < value.length && (
        <details className={styles.disclosure}>
          <summary>
            <span className={styles.whenClosed}>Читать далее</span>
            <span className={styles.whenOpen}>Свернуть описание</span>
          </summary>
          <p className={styles.description}>{value.slice(cut).trimStart()}</p>
        </details>
      )}
    </section>
  );
}
