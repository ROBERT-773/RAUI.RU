'use client';
import L from 'leaflet';
import { Eraser, Undo2 } from 'lucide-react';
import { useEffect, useRef, useState, type PointerEvent } from 'react';
import styles from './map-area-tool.module.css';

type Ring = [number, number][];
type XY = { x: number; y: number };

function orientation(a: XY, b: XY, c: XY) {
  return (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
}

function crosses(a: XY, b: XY, c: XY, d: XY) {
  return (
    Math.max(a.x, b.x) >= Math.min(c.x, d.x) &&
    Math.max(c.x, d.x) >= Math.min(a.x, b.x) &&
    Math.max(a.y, b.y) >= Math.min(c.y, d.y) &&
    Math.max(c.y, d.y) >= Math.min(a.y, b.y) &&
    orientation(a, b, c) * orientation(a, b, d) <= 0 &&
    orientation(c, d, a) * orientation(c, d, b) <= 0
  );
}

function closeStroke(points: L.Point[], map: L.Map): Ring | string {
  const stroke = points.slice();
  if (stroke.length > 3 && stroke[0]!.distanceTo(stroke.at(-1)!) < 8)
    stroke.pop();
  // Keep the final turn and reduce long freehand strokes to the API's 100-position ring.
  let tolerance = 1;
  let vertices = L.LineUtil.simplify(stroke, tolerance);
  while (vertices.length > 99) {
    tolerance *= 2;
    vertices = L.LineUtil.simplify(stroke, tolerance);
  }
  if (vertices.length < 3) return 'Добавьте три точки, образующие область.';
  const ring: Ring = vertices.map((point) => {
    const { lng, lat } = map.containerPointToLatLng(point);
    return [lng, lat];
  });
  if (ring.some(([lng, lat]) => Math.abs(lng) > 180 || Math.abs(lat) > 90))
    return 'Контур выходит за границу карты мира. Выберите область внутри карты.';
  const geometry = ring.map(([x, y]) => ({ x, y }));
  const edges = geometry.map(
    (point, i) => [point, geometry[(i + 1) % geometry.length]!] as const,
  );
  for (const [i, [a, b]] of edges.entries()) {
    for (let j = i + 2; j < edges.length; j++) {
      if (i === 0 && j === edges.length - 1) continue;
      const [c, d] = edges[j]!;
      if (crosses(a, b, c, d))
        return 'Контур пересекает сам себя. Начните выделение заново.';
    }
  }
  if (!geometry.some((p) => orientation(geometry[0]!, geometry[1]!, p) !== 0))
    return 'Добавьте точку вне прямой линии.';
  return [...ring, ring[0]!];
}

export default function MapAreaTool({
  map,
  mode = 'area',
  onApply,
  onCancel,
}: {
  map: L.Map;
  mode?: 'area' | 'ruler';
  onApply: (polygon: Ring) => void;
  onCancel: () => void;
}) {
  const measuring = mode === 'ruler';
  const surface = useRef<HTMLDivElement>(null);
  const [points, setPoints] = useState<L.Point[]>([]);
  const [locations, setLocations] = useState<L.LatLng[]>([]);
  const [error, setError] = useState('');
  const [cursor, setCursor] = useState<L.Point | null>(null);
  const stroke = useRef<{ pointer: number; start: number } | null>(null);
  useEffect(() => {
    surface.current?.focus({ preventScroll: true });
  }, []);
  useEffect(() => {
    if (!locations.length) return;
    const layer = L.layerGroup().addTo(map);
    if (locations.length > 1)
      L.polyline(locations, {
        className: styles.measurement,
        color: '#204f82',
        weight: 3,
        interactive: false,
      }).addTo(layer);
    for (const location of locations)
      L.circleMarker(location, {
        radius: 4,
        className: styles.measurement,
        color: '#204f82',
        weight: 2,
        fill: true,
        fillColor: '#fff',
        fillOpacity: 1,
        interactive: false,
      }).addTo(layer);
    return () => {
      layer.remove();
    };
  }, [locations, map]);

  function add(point: L.Point) {
    const location = map.containerPointToLatLng(point);
    // Outside the projected world Leaflet would move a marker to its edge.
    // Reprojection rounds by up to half a pixel per axis.
    if (map.latLngToContainerPoint(location).distanceTo(point) > 1) {
      setError('Точка за границей карты. Выберите точку ближе к центру.');
      return;
    }
    setError('');
    if (measuring) {
      setLocations((list) =>
        list.at(-1)?.equals(location) ? list : [...list, location],
      );
      return;
    }
    setPoints((current) => {
      const previous = current.at(-1);
      return previous && previous.distanceTo(point) < 4
        ? current
        : [...current, point];
    });
  }
  function position(event: PointerEvent<HTMLDivElement>) {
    const box = event.currentTarget.getBoundingClientRect();
    return L.point(
      Math.min(box.width, Math.max(0, event.clientX - box.left)),
      Math.min(box.height, Math.max(0, event.clientY - box.top)),
    );
  }
  const distance = locations.reduce((sum, location, index) => {
    const previous = locations[index - 1];
    return previous ? sum + map.distance(previous, location) : sum;
  }, 0);
  const length =
    Math.round(distance) < 1000
      ? Math.round(distance).toLocaleString('ru-RU') + ' м'
      : (distance / 1000).toLocaleString('ru-RU', {
          maximumFractionDigits: 2,
        }) + ' км';
  function apply() {
    const result = closeStroke(points, map);
    if (typeof result === 'string') setError(result);
    else onApply(result);
  }
  return (
    <div
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          event.preventDefault();
          onCancel();
        }
      }}
    >
      <div
        ref={surface}
        className={styles.surface}
        role="group"
        tabIndex={0}
        aria-label={measuring ? 'Измерение расстояния' : 'Рисование области'}
        aria-describedby="map-draw-instructions"
        onPointerDown={(event) => {
          if (stroke.current || event.button !== 0 || !event.isPrimary) return;
          event.currentTarget.setPointerCapture(event.pointerId);
          stroke.current = { pointer: event.pointerId, start: points.length };
          setCursor(null);
          if (!measuring) add(position(event));
        }}
        onPointerMove={(event) => {
          if (!measuring && stroke.current?.pointer === event.pointerId)
            add(position(event));
        }}
        onPointerUp={(event) => {
          if (stroke.current?.pointer !== event.pointerId) return;
          const end = position(event);
          const freehand =
            !measuring &&
            stroke.current.start === 0 &&
            points.length >= 4 &&
            points[0]!.distanceTo(end) <= 24;
          add(end);
          stroke.current = null;
          if (freehand) {
            const result = closeStroke(points, map);
            if (typeof result === 'string') setError(result);
            else onApply(result);
          }
        }}
        onLostPointerCapture={(event) => {
          const active = stroke.current;
          if (active?.pointer === event.pointerId) {
            setPoints((current) => current.slice(0, active.start));
            stroke.current = null;
          }
        }}
        onKeyDown={(event) => {
          const moves: Record<string, [number, number]> = {
            ArrowLeft: [-1, 0],
            ArrowRight: [1, 0],
            ArrowUp: [0, -1],
            ArrowDown: [0, 1],
          };
          const size = map.getSize();
          const point = cursor ?? size.divideBy(2);
          const direction = moves[event.key];
          if (direction) {
            event.preventDefault();
            const step = event.shiftKey ? 32 : 8;
            setCursor(
              L.point(
                Math.max(0, Math.min(size.x, point.x + direction[0] * step)),
                Math.max(0, Math.min(size.y, point.y + direction[1] * step)),
              ),
            );
          } else if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            setCursor(point);
            add(point);
          }
        }}
      >
        <svg aria-hidden="true" width="100%" height="100%">
          {points.length > 1 && (
            <polygon points={points.map((p) => p.x + ',' + p.y).join(' ')} />
          )}
          {points[0] && <circle cx={points[0].x} cy={points[0].y} r="4" />}
          {cursor && (
            <circle
              className={styles.cursor}
              cx={cursor.x}
              cy={cursor.y}
              r="6"
            />
          )}
        </svg>
      </div>
      <div className={styles.editControls}>
        <p id="map-draw-instructions">
          {error ? (
            <span role="alert">{error}</span>
          ) : (
            <>
              {measuring
                ? 'Отметьте точки по порядку. '
                : 'Обведите зону или задайте 3 точки. '}
              Стрелки — курсор, Enter — точка.
            </>
          )}
        </p>
        {measuring && (
          <output aria-live="polite">
            Общая длина: {length} · Точек: {locations.length}
          </output>
        )}
        <div>
          {measuring ? (
            <>
              <button
                type="button"
                disabled={!locations.length}
                aria-label="Убрать последнюю точку"
                title="Убрать последнюю точку"
                onClick={() => {
                  setError('');
                  setLocations((list) => list.slice(0, -1));
                }}
              >
                <Undo2 aria-hidden="true" size={18} />
                <span>Убрать последнюю точку</span>
              </button>
              <button
                type="button"
                disabled={!locations.length}
                aria-label="Очистить линейку"
                title="Очистить линейку"
                onClick={() => {
                  setError('');
                  setLocations([]);
                }}
              >
                <Eraser aria-hidden="true" size={18} />
                <span>Очистить линейку</span>
              </button>
            </>
          ) : (
            <button
              type="button"
              data-apply
              disabled={points.length < 3}
              onClick={apply}
            >
              Применить область
            </button>
          )}
          <button type="button" onClick={onCancel}>
            {measuring ? 'Закрыть линейку' : 'Отмена'}
          </button>
        </div>
      </div>
    </div>
  );
}
