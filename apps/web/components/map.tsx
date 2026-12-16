'use client';
import { Button } from '@raui/ui';
import { useEffect, useState, useMemo, useRef } from 'react';
import type {
  MapMarker,
  SearchDefinition,
  SearchMapResult,
  TravelArea,
  TravelCoverage,
  TravelTimeFilter,
} from '@raui/types/product';
import TravelTimeTool, { type TravelPoint } from './travel-time-tool';
import MapCanvas from './map-canvas';
import { api } from '../lib/client';
import {
  type ResultMapView,
  constrainViewport,
  emptyMapBounds,
  fitResultExtent,
  searchMapBounds,
} from '../lib/map-bounds';
export default function MapPanel({
  navigation,
  definition,
  onBounds,
  onSelect,
  onShowList,
  onCanvasReady,
  highlighted,
  focusedListing,
  initialView,
  onViewChange,
  onTravelTime,
}: {
  navigation?: React.ReactNode;
  definition: SearchDefinition;
  onBounds: (
    bounds: [number, number, number, number],
    polygon?: [number, number][],
  ) => void;
  onSelect: (ids: string[]) => void;
  onShowList?: () => void;
  highlighted?: TravelPoint | undefined;
  focusedListing?: (TravelPoint & { title: string }) | undefined;
  initialView?: ResultMapView | undefined;
  onViewChange?: ((view: ResultMapView) => void) | undefined;
  onCanvasReady?: (canvas: HTMLElement) => void;
  onTravelTime?: (filter: TravelTimeFilter) => void;
}) {
  const panel = useRef<HTMLElement>(null);
  const [keyboardControlsShown, setKeyboardControlsShown] = useState(false);
  const [infrastructureAvailable, setInfrastructureAvailable] = useState(false);
  const [travelAvailable, setTravelAvailable] = useState(false);
  const [availableScope, setAvailableScope] = useState('');
  const [coverage, setCoverage] = useState<TravelCoverage | null>(null);
  const [travelView, setTravelView] = useState<{
    key: string;
    area: TravelArea;
  } | null>(null);
  const [picking, setPicking] = useState(false);
  const [picked, setPicked] = useState<TravelPoint | null>(null);
  const travelKey = JSON.stringify(definition.travelTime) ?? '';
  const travelArea =
    travelView?.key === travelKey ? travelView.area : undefined;
  const [markers, setMarkers] = useState<MapMarker[]>([]),
    [error, setError] = useState(''),
    [requestError, setRequestError] = useState(''),
    [attempt, setAttempt] = useState(0),
    [loading, setLoading] = useState(true),
    [truncated, setTruncated] = useState(false),
    [polygon, setPolygon] = useState(''),
    [drawing, setDrawing] = useState(false);
  // Keep pan and zoom on the newly applied ring while the router acknowledges it.
  const urlPolygon = JSON.stringify([
    definition.polygon,
    definition.travelTime,
  ]);
  const [previousPolygon, setPreviousPolygon] = useState(urlPolygon);
  const [activePolygon, setActivePolygon] = useState(definition.polygon);
  if (previousPolygon !== urlPolygon) {
    setPreviousPolygon(urlPolygon);
    setActivePolygon(definition.polygon);
  }
  const [camera, setCamera] = useState<{
    ring: string;
    bounds: NonNullable<SearchDefinition['bounds']>;
  } | null>(() =>
    initialView ? { ring: urlPolygon, bounds: initialView.bounds } : null,
  );
  function changeViewport(b: NonNullable<SearchDefinition['bounds']>) {
    if (activePolygon || (definition.travelTime && !definition.bounds))
      setCamera({
        ring: JSON.stringify([activePolygon, definition.travelTime]),
        bounds: b,
      });
    else onBounds(b, undefined);
  }
  function applyPolygon(
    b: NonNullable<SearchDefinition['bounds']>,
    next?: SearchDefinition['polygon'],
  ) {
    setActivePolygon(next);
    setCamera(
      next
        ? { ring: JSON.stringify([next, definition.travelTime]), bounds: b }
        : null,
    );
    onBounds(b, next);
  }
  const requestBounds = useMemo(
    () =>
      camera && camera.ring === urlPolygon
        ? camera.bounds
        : searchMapBounds(definition),
    [definition, camera, urlPolygon],
  );
  const [fitted, setFitted] = useState<{
    definition: SearchDefinition;
    bounds: NonNullable<SearchDefinition['bounds']>;
  } | null>(null);
  const hasCamera = camera?.ring === urlPolygon;
  const routingScope = JSON.stringify([
    definition.regionCode,
    definition.locality,
    requestBounds,
  ]);
  const showTravel =
    travelAvailable && Boolean(coverage) && availableScope === routingScope;
  const bounds =
    fitted?.definition === definition
      ? fitted.bounds
      : !definition.bounds &&
          !definition.polygon &&
          !hasCamera &&
          (!markers.length || Boolean(definition.regionCode))
        ? emptyMapBounds(definition.regionCode)
        : requestBounds;
  useEffect(() => {
    let active = true;
    const fetchMarkers = (bounds: NonNullable<SearchDefinition['bounds']>) =>
      api<SearchMapResult>('v1/search/map', 'POST', {
        ...definition,
        bounds,
        cursor: undefined,
      });
    async function loadMarkers() {
      let result = await fetchMarkers(requestBounds);
      if (!active) return;
      if (
        !definition.bounds &&
        !definition.polygon &&
        !hasCamera &&
        (result.travelArea || (result.extent && !result.truncated))
      ) {
        // Fit the view to the results without adding a geographic condition to the search.
        let extent = result.extent;
        if (result.travelArea) {
          const areaBounds: NonNullable<SearchDefinition['bounds']> = [
            180, 90, -180, -90,
          ];
          for (const polygon of result.travelArea.geometry.coordinates)
            for (const [x, y] of polygon[0] ?? []) {
              areaBounds[0] = Math.min(areaBounds[0], x);
              areaBounds[1] = Math.min(areaBounds[1], y);
              areaBounds[2] = Math.max(areaBounds[2], x);
              areaBounds[3] = Math.max(areaBounds[3], y);
            }
          extent = areaBounds;
        }
        const bounds = fitResultExtent(
          extent!,
          panel.current?.clientWidth ?? 0,
        );
        setFitted({ definition, bounds });
        setMarkers([]);
        setLoading(true);
        result = await fetchMarkers(bounds);
        if (!active) return;
      } else {
        setFitted(null);
      }
      setMarkers(result.markers);
      setInfrastructureAvailable(result.infrastructureAvailable === true);
      setTravelAvailable(result.travelTimeAvailable === true);
      setAvailableScope(routingScope);
      setCoverage(result.travelCoverage ?? result.travelArea?.coverage ?? null);
      setTravelView(
        result.travelArea ? { key: travelKey, area: result.travelArea } : null,
      );
      setTruncated(result.truncated);
      setRequestError('');
      setLoading(false);
    }
    void loadMarkers().catch((e) => {
      if (active) {
        setMarkers([]);
        setInfrastructureAvailable(false);
        setTravelAvailable(false);
        setCoverage(null);
        setTravelView(null);
        setTruncated(false);
        setRequestError((e as Error).message);
        setLoading(false);
      }
    });
    return () => {
      active = false;
    };
  }, [definition, requestBounds, attempt, hasCamera, travelKey, routingScope]);
  function move(dx: number, dy: number, scale = 1) {
    const [w, s, e, n] = bounds,
      cx = (w + e) / 2 + dx,
      cy = (s + n) / 2 + dy,
      hw = ((e - w) * scale) / 2,
      hh = ((n - s) * scale) / 2;
    changeViewport(constrainViewport([cx - hw, cy - hh, cx + hw, cy + hh]));
  }
  useEffect(() => {
    if (loading || !onCanvasReady) return;
    const frame = requestAnimationFrame(() => {
      const canvas = panel.current?.querySelector<HTMLElement>('.leaflet-map');
      if (canvas) onCanvasReady(canvas);
    });
    return () => cancelAnimationFrame(frame);
  }, [loading, onCanvasReady]);

  return (
    <section ref={panel} aria-label="Карта результатов">
      {/* Keep the map still if focus moves on pointerdown, before the click. */}
      <div
        className="map-controls map-keyboard-navigation"
        data-revealed={keyboardControlsShown || undefined}
        onFocus={() => setKeyboardControlsShown(true)}
        inert={drawing}
      >
        <Button
          onClick={() => move(-(bounds[2] - bounds[0]) / 3, 0)}
          aria-label="На запад"
        >
          ←
        </Button>
        <Button
          onClick={() => move(0, (bounds[3] - bounds[1]) / 3)}
          aria-label="На север"
        >
          ↑
        </Button>
        <Button
          onClick={() => move(0, -(bounds[3] - bounds[1]) / 3)}
          aria-label="На юг"
        >
          ↓
        </Button>
        <Button
          onClick={() => move((bounds[2] - bounds[0]) / 3, 0)}
          aria-label="На восток"
        >
          →
        </Button>
        <Button onClick={() => move(0, 0, 0.5)} aria-label="Приблизить">
          +
        </Button>
        <Button onClick={() => move(0, 0, 2)} aria-label="Отдалить">
          −
        </Button>
      </div>
      <MapCanvas
        navigation={navigation}
        travelTool={
          showTravel &&
          onTravelTime && (
            <TravelTimeTool
              key={travelKey}
              initial={definition.travelTime}
              selectedPoint={picked ?? definition.travelTime ?? null}
              picking={picking}
              onPick={(active) => {
                setPicking(active);
                if (!active) setPicked(null);
              }}
              regionCode={definition.regionCode}
              locality={definition.locality}
              onApply={(filter) => {
                setPicked(null);
                setPicking(false);
                onTravelTime(filter);
              }}
            />
          )
        }
        highlighted={highlighted}
        focusedListing={focusedListing}
        initialView={initialView}
        onViewChange={onViewChange}
        bounds={bounds}
        infrastructureAvailable={infrastructureAvailable}
        markers={markers}
        onBounds={changeViewport}
        onShowList={onShowList}
        onSelect={onSelect}
        polygon={activePolygon}
        travelArea={travelArea}
        travelPoint={picked ?? definition.travelTime}
        pickingTravelPoint={picking && showTravel}
        onCancelTravelPoint={() => {
          setPicking(false);
          setPicked(null);
        }}
        onTravelPoint={(point) => {
          setPicked(point);
          setPicking(false);
        }}
        drawing={drawing}
        onDrawingChange={setDrawing}
        onPolygon={applyPolygon}
        ready={!loading}
      />
      {(showTravel || travelArea) && coverage && (
        <details>
          <summary>Источники данных</summary>
          <p>
            Дорожная сеть —{' '}
            <a
              href={coverage.sourceUrl}
              target="_blank"
              rel="noopener noreferrer"
            >
              {coverage.label}
            </a>
            .{' '}
            <a
              href={coverage.attributionUrl}
              target="_blank"
              rel="noopener noreferrer"
            >
              {coverage.attribution}
            </a>
            . У границы доступны маршруты по загруженной сети.
          </p>
        </details>
      )}
      {loading && <p role="status">Загрузка карты…</p>}
      {!loading && !requestError && !markers.length && (
        <p role="status">В выбранной области нет подходящих объявлений.</p>
      )}
      {error && <p role="alert">{error}</p>}
      {requestError && (
        <>
          <p role="alert">{requestError}</p>
          <Button
            onClick={() => {
              setRequestError('');
              setLoading(true);
              setAttempt((value) => value + 1);
            }}
          >
            Повторить загрузку карты
          </Button>
        </>
      )}
      {truncated && (
        <p role="status">Приблизьте карту: показана часть результатов.</p>
      )}

      <details inert={drawing}>
        <summary>Область поиска</summary>
        <label>
          Полигон: пары долгота,широта через пробел
          <input
            value={polygon}
            onChange={(e) => setPolygon(e.target.value)}
            placeholder="37.4,55.6 37.8,55.6 37.8,55.9 37.4,55.6"
          />
        </label>
        <Button
          onClick={() => {
            try {
              const points = polygon
                .trim()
                .split(/\s+/)
                .map((v) => v.split(',').map(Number) as [number, number]);
              if (
                points.length < 4 ||
                points.some((p) => p.length !== 2 || !p.every(Number.isFinite))
              )
                throw Error();
              applyPolygon(bounds, points);
              setError('');
            } catch {
              setError(
                'Укажите минимум четыре пары координат, замкнув контур.',
              );
            }
          }}
        >
          Применить координаты
        </Button>
      </details>
    </section>
  );
}
