'use client';

import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { PointerEvent } from 'react';
import catalogue from '../lib/metro-stations.json';
import geometry from '../lib/metro-diagram-points.json';
import styles from './metro-station-diagram.module.css';

type RegionCode = keyof typeof geometry;
type Props = {
  regionCode: RegionCode;
  selected: readonly string[];
  onToggle: (name: string) => void;
};
type Point = { x: number; y: number };
type Stop = Point & { name: string; color: string; line: string; id: string };
type Line = { id: string; name: string; color: string; stations: string[] };
type Box = Point & { w: number; h: number };

// The search catalogue also contains historic line memberships. Draw current
// connections separately so search aliases cannot create a spurious branch.
function sections({ id, stations }: Line): string[][] {
  const moveBefore = (name: string, following: string) =>
    stations
      .filter((s) => s !== name)
      .flatMap((s) => (s === following ? [name, s] : [s]));
  switch (id) {
    case '4':
      return [stations.slice(0, 11), ['Киевская', ...stations.slice(11)]];
    case '5':
    case '97':
      return [[...stations, ...stations.slice(0, 1)]];
    case '133':
      return [moveBefore('Пыхтино', 'Аэропорт Внуково')];
    case '98':
      return [[...stations.slice(0, 4).reverse(), ...stations.slice(4, 8)]];
    case '16':
      return [moveBefore('Зенит', 'Приморская')];
    case '18':
      return [moveBefore('Проспект Славы', 'Дунайская')];
    default:
      return [stations];
  }
}

// Projected station coordinates from api.hh.ru/metro/1 and /2, November 2026.
// Using local coordinates keeps filtering usable without a map provider.
function network(region: RegionCode, lineId: string) {
  const coords: Record<string, Record<string, number[]>> = geometry[region];
  const stops: Stop[] = [];
  const lines = catalogue[region].filter(
    (line) => !lineId || line.id === lineId,
  );
  const paths = lines.flatMap((line) => {
    const parts = sections(line);
    const used = new Set(parts.flat());
    const points = new Map<string, Point>();
    for (const name of used) {
      const [x, y] = coords[line.id]?.[name] ?? [];
      if (x === undefined || y === undefined) continue;
      points.set(name, { x, y });
      stops.push({
        x,
        y,
        name,
        line: line.name,
        color: line.color,
        id: line.id + ':' + name,
      });
    }
    return parts.map((part) => ({
      color: line.color,
      points: part
        .map((name, index) => {
          const point = points.get(name);
          if (!point) return '';
          const move = index === 0 || !points.has(part[index - 1] ?? '');
          return (move ? 'M' : 'L') + point.x + ' ' + point.y;
        })
        .join(' '),
    }));
  });
  const xs = stops.map((s) => s.x);
  const ys = stops.map((s) => s.y);
  const left = Math.min(...xs) - 220;
  const top = Math.min(...ys) - 105;
  return {
    paths,
    stops,
    left,
    top,
    width: Math.max(...xs) + 260 - left,
    height: Math.max(...ys) + 105 - top,
  };
}

function placeLabels(
  stops: Stop[],
  selected: readonly string[],
  active: string,
) {
  const chosen = new Set(selected);
  const rank = (s: Stop) => (s.id === active ? 0 : chosen.has(s.name) ? 1 : 2);
  const occupied: Box[] = stops.map(({ x, y }) => ({
    x: x - 5,
    y: y - 5,
    w: 10,
    h: 10,
  }));
  const seen = new Map<string, Point>();
  const labels = [];
  for (const stop of [...stops].sort((a, b) => rank(a) - rank(b))) {
    const other = seen.get(stop.name);
    if (other && Math.hypot(other.x - stop.x, other.y - stop.y) < 60) continue;
    const w = 7.5 * stop.name.length + 5;
    const choices = [
      [10, -14],
      [-w - 10, -14],
      [10, 3],
      [-w - 10, 3],
      [-w / 2, -25],
      [-w / 2, 12],
    ] as const;
    const free = choices.find(([dx, dy]) => {
      const x = stop.x + dx,
        y = stop.y + dy;
      return occupied.every(
        (b) =>
          x >= b.x + b.w || x + w <= b.x || y >= b.y + b.h || y + 17 <= b.y,
      );
    });
    if (!free && rank(stop) === 2) continue;
    const [dx, dy] = free ?? choices[0];
    const x = stop.x + dx,
      y = stop.y + dy;
    occupied.push({ x, y, w, h: 17 });
    seen.set(stop.name, stop);
    labels.push({ stop, x, y: y + 13 });
  }
  return labels.reverse();
}

const scales = [0.75, 1, 1.4, 2, 2.8];

function CityDiagram({ regionCode, selected, onToggle }: Props) {
  const viewport = useRef<HTMLDivElement>(null);
  const [lineId, setLineId] = useState('');
  const [zoom, setZoom] = useState(1);
  const [active, setActive] = useState('');
  const [tabStop, setTabStop] = useState('');
  const diagram = useMemo(
    () => network(regionCode, lineId),
    [regionCode, lineId],
  );
  const labels = useMemo(
    () => placeLabels(diagram.stops, selected, active),
    [diagram, selected, active],
  );
  const center = useRef<Point | null>(null);
  const drag = useRef<{
    x: number;
    y: number;
    left: number;
    top: number;
  } | null>(null);
  const dragged = useRef(false);
  const initialSelected = useRef(selected);
  const scale = scales[zoom] ?? 1;
  const entry =
    diagram.stops.find((s) => s.id === tabStop) ??
    diagram.stops.find((s) => selected.includes(s.name)) ??
    diagram.stops.reduce<Stop | undefined>(
      (nearest, s) =>
        !nearest || s.x ** 2 + s.y ** 2 < nearest.x ** 2 + nearest.y ** 2
          ? s
          : nearest,
      undefined,
    );

  function focusNeighbour(from: Stop, key: string) {
    const directions: Record<string, Point> = {
      ArrowLeft: { x: -1, y: 0 },
      ArrowRight: { x: 1, y: 0 },
      ArrowUp: { x: 0, y: -1 },
      ArrowDown: { x: 0, y: 1 },
    };
    const axis = directions[key];
    if (!axis) return false;
    let next: Stop | undefined,
      best = Infinity;
    for (const stop of diagram.stops) {
      const dx = stop.x - from.x,
        dy = stop.y - from.y;
      const ahead = dx * axis.x + dy * axis.y;
      if (ahead <= 0) continue;
      const score = ahead + 3 * Math.abs(dx * axis.y - dy * axis.x);
      if (score < best) {
        next = stop;
        best = score;
      }
    }
    if (next) {
      const stationNodes =
        viewport.current?.querySelectorAll<SVGElement>('[data-stop]');
      stationNodes?.item(diagram.stops.indexOf(next))?.focus();
    }
    return true;
  }

  useLayoutEffect(() => {
    const el = viewport.current;
    if (!el) return;
    const near = diagram.stops.find((s) =>
      initialSelected.current.includes(s.name),
    );
    const middle = lineId
      ? diagram.stops[Math.floor(diagram.stops.length / 2)]
      : { x: 0, y: 0 };
    const target = center.current ?? near ?? middle ?? { x: 0, y: 0 };
    function position() {
      if (!el || !el.clientWidth || !el.clientHeight) return false;
      el.scrollLeft = (target.x - diagram.left) * scale - el.clientWidth / 2;
      el.scrollTop = (target.y - diagram.top) * scale - el.clientHeight / 2;
      return true;
    }
    // The parent dialog calls showModal after mounting its children.
    if (position() || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => {
      if (position()) observer.disconnect();
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [diagram, scale, lineId]);

  function changeZoom(value: number) {
    const el = viewport.current;
    if (!el) return;
    center.current = {
      x: (el.scrollLeft + el.clientWidth / 2) / scale + diagram.left,
      y: (el.scrollTop + el.clientHeight / 2) / scale + diagram.top,
    };
    setZoom(value);
  }

  function startDrag(e: PointerEvent<HTMLDivElement>) {
    dragged.current = false;
    if (e.pointerType !== 'mouse' || e.button !== 0) return;
    drag.current = {
      x: e.clientX,
      y: e.clientY,
      left: e.currentTarget.scrollLeft,
      top: e.currentTarget.scrollTop,
    };
  }

  function moveDrag(e: PointerEvent<HTMLDivElement>) {
    const start = drag.current;
    if (!start || !e.buttons) return;
    const dx = e.clientX - start.x,
      dy = e.clientY - start.y;
    if (!dragged.current && Math.hypot(dx, dy) < 5) return;
    dragged.current = true;
    e.currentTarget.setPointerCapture(e.pointerId);
    e.currentTarget.scrollLeft = start.left - dx;
    e.currentTarget.scrollTop = start.top - dy;
  }

  return (
    <div className={styles.panel}>
      <div className={styles.toolbar}>
        <select
          aria-label="Линия метро"
          value={lineId}
          onChange={(e) => {
            initialSelected.current = selected;
            center.current = null;
            setActive('');
            setLineId(e.target.value);
          }}
        >
          <option value="">Все линии</option>
          {catalogue[regionCode].map((l) => (
            <option key={l.id} value={l.id}>
              {l.name}
            </option>
          ))}
        </select>
        <button
          type="button"
          aria-label="Уменьшить схему"
          disabled={zoom === 0}
          onClick={() => changeZoom(zoom - 1)}
        >
          −
        </button>
        <button
          type="button"
          aria-label="Увеличить схему"
          disabled={zoom === scales.length - 1}
          onClick={() => changeZoom(zoom + 1)}
        >
          +
        </button>
      </div>
      <div
        ref={viewport}
        className={styles.viewport}
        onPointerDown={startDrag}
        onPointerMove={moveDrag}
        onPointerUp={() => {
          drag.current = null;
        }}
        onPointerCancel={() => {
          drag.current = null;
        }}
        onClickCapture={(e) => {
          if (dragged.current && e.detail) e.stopPropagation();
        }}
      >
        <svg
          role="group"
          aria-label={
            regionCode === 'moscow'
              ? 'Схема метро Москвы'
              : 'Схема метро Санкт-Петербурга'
          }
          width={diagram.width * scale}
          height={diagram.height * scale}
          viewBox={[
            diagram.left,
            diagram.top,
            diagram.width,
            diagram.height,
          ].join(' ')}
        >
          {diagram.paths.map((path, i) => (
            <path
              key={i}
              d={path.points}
              stroke={path.color}
              fill="none"
              strokeWidth="4"
              strokeLinejoin="round"
              strokeLinecap="round"
            />
          ))}
          {diagram.stops.map((s) => {
            const checked = selected.includes(s.name);
            return (
              <g
                key={s.id}
                role="button"
                data-stop={s.id}
                tabIndex={s.id === entry?.id ? 0 : -1}
                aria-label={s.name + ', ' + s.line}
                aria-pressed={checked}
                className={styles.stop}
                transform={`translate(${s.x} ${s.y})`}
                onPointerEnter={(e) => {
                  if (e.pointerType === 'mouse' && !e.buttons) setActive(s.id);
                }}
                onPointerLeave={() => setActive('')}
                onFocus={() => {
                  setActive(s.id);
                  setTabStop(s.id);
                }}
                onBlur={() => setActive('')}
                onClick={() => onToggle(s.name)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    if (!e.repeat) onToggle(s.name);
                  } else if (focusNeighbour(s, e.key)) e.preventDefault();
                }}
              >
                <title>
                  {s.name} · {s.line}
                </title>
                <circle r="18" fill="transparent" />
                <circle
                  className={styles.ring}
                  r={checked ? 9 : 5.5}
                  fill={checked ? '#00685b' : 'white'}
                  stroke={checked ? '#fff' : s.color}
                  strokeWidth="3"
                />
                {checked && (
                  <path
                    d="m-4 0 2.6 2.6 5.8-6"
                    fill="none"
                    stroke="white"
                    strokeWidth="1.8"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                )}
              </g>
            );
          })}
          {labels.map(({ stop, x, y }) => (
            <text
              key={stop.id}
              x={x}
              y={y}
              className={styles.label}
              data-selected={selected.includes(stop.name)}
              onClick={() => onToggle(stop.name)}
              aria-hidden="true"
            >
              {stop.name}
            </text>
          ))}
        </svg>
      </div>
    </div>
  );
}

export default function MetroStationDiagram(props: Props) {
  return <CityDiagram key={props.regionCode} {...props} />;
}
