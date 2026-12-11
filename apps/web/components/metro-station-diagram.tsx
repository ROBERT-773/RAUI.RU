'use client';

import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { PointerEvent, ReactNode } from 'react';
import catalogue from '../lib/metro-stations.json';
import geometry from '../lib/metro-diagram-points.json';
import styles from './metro-station-diagram.module.css';

type RegionCode = keyof typeof geometry;
type Props = {
  regionCode: RegionCode;
  selected: readonly string[];
  onToggle: (name: string, color?: string) => void;
  sidebar?: ReactNode;
  searchControls?: ReactNode;
};
type Point = { x: number; y: number };
type ViewportSize = Point & { aspect: number };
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

function schematicProjection(
  coords: Record<string, Record<string, number[]>>,
  aspect: number,
) {
  const points = Object.values(coords).flatMap((line) => Object.values(line));
  const xExtent = Math.max(1, ...points.map(([x]) => Math.abs(x ?? 0)));
  const yExtent = Math.max(1, ...points.map(([, y]) => Math.abs(y ?? 0)));
  const horizontalScale = Math.min(
    1.28,
    Math.max(0.92, (aspect * (2 * yExtent + 210)) / (2 * xExtent + 480)),
  );
  const density = 1.1;
  const spread = (value: number, extent: number) =>
    (extent * Math.asinh((density * value) / extent)) / Math.asinh(density);
  const project = ({ x, y }: Point): Point => ({
    x: Math.round(spread(x, xExtent) * horizontalScale * 100) / 100,
    y: Math.round(spread(y, yExtent) * 100) / 100,
  });
  return { project, horizontalScale };
}

function routeSegment(from: Point, to: Point): string {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const x = Math.abs(dx);
  const y = Math.abs(dy);
  const length = Math.max(x, y);
  const surplus = Math.abs(x - y);
  const diagonal = Math.min(x, y);
  if (length < 25 || surplus < length * 0.13 || diagonal < length * 0.13)
    return `L${to.x} ${to.y}`;

  const lead = surplus / 2;
  const offsetX = x > y ? Math.sign(dx) * lead : 0;
  const offsetY = y > x ? Math.sign(dy) * lead : 0;
  return `L${from.x + offsetX} ${from.y + offsetY} L${to.x - offsetX} ${to.y - offsetY} L${to.x} ${to.y}`;
}

// Draw a schematic from the local station graph. The monotone projection gives
// the central network more room without changing station order or connections.
function network(region: RegionCode, lineId: string, aspect: number) {
  const coords: Record<string, Record<string, number[]>> = geometry[region];
  const { project, horizontalScale } = schematicProjection(coords, aspect);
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
      const location = project({ x, y });
      points.set(name, location);
      stops.push({
        ...location,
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
          const previous = points.get(part[index - 1] ?? '');
          return previous
            ? routeSegment(previous, point)
            : `M${point.x} ${point.y}`;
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
    horizontalScale,
    left,
    top,
    width: Math.max(...xs) + 260 - left,
    height: Math.max(...ys) + 105 - top,
  };
}

function placeLabels(
  diagram: ReturnType<typeof network>,
  selected: readonly string[],
  active: string,
  fontSize: number,
  markerRadius: number,
) {
  const { stops, left, top, width, height } = diagram;
  const chosen = new Set(selected);
  const rank = (s: Stop) => (s.id === active ? 0 : chosen.has(s.name) ? 1 : 2);
  const lineHeight = fontSize + 4;
  const occupied: Box[] = stops.map(({ x, y }) => ({
    x: x - markerRadius,
    y: y - markerRadius,
    w: markerRadius * 2,
    h: markerRadius * 2,
  }));
  const seen = new Map<string, Point>();
  const labels = [];
  for (const stop of [...stops].sort((a, b) => rank(a) - rank(b))) {
    const other = seen.get(stop.name);
    if (other && Math.hypot(other.x - stop.x, other.y - stop.y) < 60) continue;
    const w = 0.58 * fontSize * stop.name.length + 5;
    const offset = markerRadius + 6;
    const choices = [
      [offset, -fontSize - 1],
      [-w - offset, -fontSize - 1],
      [offset, 3],
      [-w - offset, 3],
      [-w / 2, -lineHeight - offset],
      [-w / 2, offset],
    ] as const;
    const free = choices.find(([dx, dy]) => {
      const x = stop.x + dx,
        y = stop.y + dy;
      return (
        x >= left &&
        x + w <= left + width &&
        y >= top &&
        y + lineHeight <= top + height &&
        occupied.every(
          (b) =>
            x >= b.x + b.w ||
            x + w <= b.x ||
            y >= b.y + b.h ||
            y + lineHeight <= b.y,
        )
      );
    });
    if (!free && rank(stop) === 2) continue;
    const [dx, dy] = free ?? choices[0];
    const x = Math.max(left, Math.min(stop.x + dx, left + width - w));
    const y = Math.max(top, Math.min(stop.y + dy, top + height - lineHeight));
    occupied.push({ x, y, w, h: lineHeight });
    seen.set(stop.name, stop);
    labels.push({ stop, x, y: y + fontSize });
  }
  return labels.reverse();
}

const zoomSteps = 6;
const maximumScale = 2.8;

function CityDiagram({
  regionCode,
  selected,
  onToggle,
  sidebar,
  searchControls,
}: Props) {
  const viewport = useRef<HTMLDivElement>(null);
  const [lineId, setLineId] = useState('');
  const [zoom, setZoom] = useState(0);
  const [viewportSize, setViewportSize] = useState<ViewportSize | null>(null);
  const [active, setActive] = useState('');
  const [tabStop, setTabStop] = useState('');
  const aspect = viewportSize?.aspect ?? 1;
  const diagram = useMemo(
    () => network(regionCode, lineId, aspect),
    [regionCode, lineId, aspect],
  );
  const center = useRef<Point | null>(null);
  const drag = useRef<{
    x: number;
    y: number;
    left: number;
    top: number;
  } | null>(null);
  const dragged = useRef(false);
  const fitScale = viewportSize
    ? Math.min(viewportSize.x / diagram.width, viewportSize.y / diagram.height)
    : 1;
  const scale =
    fitScale * Math.pow(Math.max(maximumScale / fitScale, 2), zoom / zoomSteps);
  const labelSize = Math.max(13, Math.round(11.5 / scale));
  const stationRadius = Math.max(6, 3.8 / scale);
  const selectedRadius = Math.max(9, 7 / scale);
  const labels = useMemo(
    () => placeLabels(diagram, selected, active, labelSize, stationRadius),
    [diagram, selected, active, labelSize, stationRadius],
  );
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
    function measure() {
      if (!el?.clientWidth || !el.clientHeight) return;
      const { clientWidth: x, clientHeight: y, offsetWidth, offsetHeight } = el;
      const aspect = offsetHeight ? offsetWidth / offsetHeight : x / y;
      setViewportSize((previous) =>
        previous?.x === x && previous.y === y && previous.aspect === aspect
          ? previous
          : { x, y, aspect },
      );
    }
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  useLayoutEffect(() => {
    const el = viewport.current;
    if (!el) return;
    if (!zoom) {
      el.scrollLeft = el.scrollTop = 0;
      return;
    }
    const target = center.current
      ? {
          x: center.current.x * diagram.horizontalScale,
          y: center.current.y,
        }
      : {
          x: diagram.left + diagram.width / 2,
          y: diagram.top + diagram.height / 2,
        };
    el.scrollLeft = (target.x - diagram.left) * scale - el.clientWidth / 2;
    el.scrollTop = (target.y - diagram.top) * scale - el.clientHeight / 2;
  }, [diagram, scale, zoom, viewportSize]);

  function changeZoom(value: number) {
    const el = viewport.current;
    if (!el) return;
    if (zoom === 0) {
      const station =
        diagram.stops.find((s) => s.id === active) ??
        diagram.stops.find((s) => selected.includes(s.name));
      center.current = station
        ? { x: station.x / diagram.horizontalScale, y: station.y }
        : null;
    } else {
      center.current = {
        x:
          (el.scrollLeft +
            Math.min(el.clientWidth, diagram.width * scale) / 2) /
            scale +
          diagram.left,
        y:
          (el.scrollTop +
            Math.min(el.clientHeight, diagram.height * scale) / 2) /
            scale +
          diagram.top,
      };
      center.current.x /= diagram.horizontalScale;
    }
    setZoom(value);
  }

  function startDrag(e: PointerEvent<HTMLDivElement>) {
    dragged.current = false;
    if (!zoom || e.pointerType !== 'mouse' || e.button !== 0) return;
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
    <div className={styles.panel} data-sidebar={sidebar ? 'true' : undefined}>
      <div className={styles.tools}>
        {searchControls}
        <div className={styles.toolbar}>
          <select
            aria-label="Линия метро"
            value={lineId}
            onChange={(e) => {
              center.current = null;
              setActive('');
              setLineId(e.target.value);
              setZoom(0);
            }}
          >
            <option value="">Все линии</option>
            {catalogue[regionCode].map((l) => (
              <option key={l.id} value={l.id}>
                {l.name}
              </option>
            ))}
          </select>
        </div>
        {sidebar}
      </div>
      <div className={styles.canvas}>
        <div
          ref={viewport}
          className={styles.viewport}
          data-zoomed={zoom > 0}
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
            width={zoom ? diagram.width * scale : '100%'}
            height={zoom ? diagram.height * scale : '100%'}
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
                strokeWidth={Math.max(4, 2 / scale)}
                strokeLinejoin="round"
                strokeLinecap="round"
              />
            ))}
            {/* Station hit targets must sit above neighboring labels where they overlap. */}
            {labels.map(({ stop, x, y }) => (
              <text
                key={stop.id}
                x={x}
                y={y}
                className={styles.label}
                style={{ fontSize: labelSize }}
                data-selected={selected.includes(stop.name)}
                onClick={() => onToggle(stop.name, stop.color)}
                aria-hidden="true"
              >
                {stop.name}
              </text>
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
                    if (e.pointerType === 'mouse' && !e.buttons)
                      setActive(s.id);
                  }}
                  onPointerLeave={() => setActive('')}
                  onFocus={() => {
                    setActive(s.id);
                    setTabStop(s.id);
                  }}
                  onBlur={() => setActive('')}
                  onClick={() => onToggle(s.name, s.color)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      if (!e.repeat) onToggle(s.name, s.color);
                    } else if (focusNeighbour(s, e.key)) e.preventDefault();
                  }}
                >
                  <title>
                    {s.name} · {s.line}
                  </title>
                  <circle r="18" fill="transparent" />
                  <circle
                    className={styles.ring}
                    r={checked ? selectedRadius : stationRadius}
                    fill={checked ? '#00685b' : 'white'}
                    stroke={checked ? '#fff' : s.color}
                    strokeWidth={Math.max(3, 1.25 / scale)}
                    pointerEvents="none"
                  />
                  {checked && (
                    <path
                      d="m-4 0 2.6 2.6 5.8-6"
                      transform={`scale(${selectedRadius / 9})`}
                      fill="none"
                      stroke="white"
                      strokeWidth="2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      pointerEvents="none"
                    />
                  )}
                </g>
              );
            })}
          </svg>
        </div>
        <div
          className={styles.zoomControls}
          role="group"
          aria-label="Масштаб схемы"
        >
          <button
            type="button"
            className={styles.zoomOut}
            aria-label="Уменьшить схему"
            disabled={zoom === 0}
            onClick={() => changeZoom(zoom - 1)}
          >
            −
          </button>
          <button
            type="button"
            className={styles.zoomIn}
            aria-label="Увеличить схему"
            disabled={zoom === zoomSteps}
            onClick={() => changeZoom(zoom + 1)}
          >
            +
          </button>
          <button
            type="button"
            className={styles.fitButton}
            aria-label="Показать всю схему"
            disabled={zoom === 0}
            onClick={() => changeZoom(0)}
          >
            Целиком
          </button>
        </div>
      </div>
    </div>
  );
}

export default function MetroStationDiagram(props: Props) {
  return <CityDiagram key={props.regionCode} {...props} />;
}
