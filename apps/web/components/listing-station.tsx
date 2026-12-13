import type { CSSProperties } from 'react';
import styles from './listing-station.module.css';

export default function ListingStation({
  name,
  lines,
  times,
  compact = false,
}: {
  name: string;
  lines: readonly { line: string; color: string }[];
  times: readonly string[];
  compact?: boolean;
}) {
  const primary =
    lines.find(({ line }) => !line.startsWith('МЦД-')) ?? lines[0];
  const names = [...new Set(lines.map(({ line }) => line))];
  const mcd = names.filter((line) => line.startsWith('МЦД-'));
  const otherLines = names.filter((line) => !line.startsWith('МЦД-'));
  return (
    <span className={styles.station} data-compact={compact || undefined}>
      <span
        className={styles.mark}
        aria-hidden="true"
        title={names.length ? names.join(', ') : undefined}
        style={
          primary
            ? ({ '--metro-line-color': primary.color } as CSSProperties)
            : undefined
        }
      >
        М
      </span>
      <span
        className={styles.name}
        title={compact ? [name, ...mcd, ...times].join(' · ') : undefined}
      >
        {name}
      </span>
      {mcd.length > 0 && (
        <span className={styles.diameters}>
          {mcd.map((line) => (
            <span key={line}>{line}</span>
          ))}
        </span>
      )}
      {times.length > 0 && (
        <span className={styles.time}>{times.join(' · ')}</span>
      )}
      {otherLines.length > 0 && (
        <span className={styles.lineNames}>{otherLines.join(', ')}</span>
      )}
    </span>
  );
}
