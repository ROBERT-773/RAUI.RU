'use client';
import { useEffect, useRef, useEffectEvent, useState } from 'react';
import L from 'leaflet';
import type {
  MapMarker,
  SearchDefinition,
  TravelArea,
} from '@raui/types/product';
import type { TravelPoint } from './travel-time-tool';
import MapIcon from './map-icon';
import MapAreaTool from './map-area-tool';
import MapInfrastructure from './map-infrastructure';
import styles from './map-area-tool.module.css';
import { money } from '../lib/client';
import { mapZoomTitles } from '../lib/labels';
import {
  type ResultMapView,
  constrainViewport,
  priceMarkerWidth,
} from '../lib/map-bounds';
import { usePublicYandexTiles } from './public-yandex-tiles';
import { addYandexMapAttribution } from './yandex-map-attribution';

// Draw behind the price icons so a highlighted result keeps its full label.
const listingHalo = {
  radius: priceMarkerWidth / 2 + 3,
  color: '#155eab',
  weight: 4,
  fillOpacity: 0.12,
  pane: 'overlayPane',
  interactive: false,
};
const compactPrice = new Intl.NumberFormat('ru-RU', {
  style: 'currency',
  currency: 'RUB',
  notation: 'compact',
  maximumFractionDigits: 1,
});
const locationErrors: Record<number, string> = {
  0: 'Этот браузер не поддерживает определение местоположения.',
  1: 'Разрешите доступ к местоположению для сайта в настройках браузера.',
  2: 'Местоположение устройства недоступно. Проверьте, включена ли геолокация на устройстве.',
  3: 'Не успели определить местоположение. Попробуйте ещё раз.',
};

export default function MapCanvas({
  navigation,
  travelTool,
  bounds,
  markers,
  highlighted,
  focusedListing,
  initialView,
  onViewChange,
  infrastructureAvailable = false,
  onBounds,
  onSelect,
  onShowList,
  polygon,
  travelArea,
  travelPoint,
  pickingTravelPoint = false,
  onTravelPoint,
  onCancelTravelPoint,
  onPolygon,
  drawing = false,
  onDrawingChange,
  ready = true,
  scrollWheelZoom = true,
}: {
  bounds: [number, number, number, number];
  navigation?: React.ReactNode;
  travelTool?: React.ReactNode;
  markers: MapMarker[];
  highlighted?: TravelPoint | undefined;
  focusedListing?: (TravelPoint & { title: string }) | undefined;
  initialView?: ResultMapView | undefined;
  onViewChange?: ((view: ResultMapView) => void) | undefined;
  infrastructureAvailable?: boolean;
  onBounds: (b: [number, number, number, number]) => void;
  onSelect: (ids: string[]) => void;
  onShowList?: (() => void) | undefined;
  polygon?: SearchDefinition['polygon'];
  travelArea?: TravelArea | undefined;
  travelPoint?: TravelPoint | null | undefined;
  pickingTravelPoint?: boolean;
  onTravelPoint?: (point: TravelPoint) => void;
  onCancelTravelPoint?: () => void;
  onPolygon?: (
    bounds: NonNullable<SearchDefinition['bounds']>,
    polygon?: SearchDefinition['polygon'],
  ) => void;
  drawing?: boolean;
  onDrawingChange?: (active: boolean) => void;
  ready?: boolean;
  scrollWheelZoom?: boolean;
}) {
  const element = useRef<HTMLDivElement>(null),
    map = useRef<L.Map | null>(null),
    layer = useRef<L.LayerGroup | null>(null),
    applyingBounds = useRef(false),
    resizeSearch = useRef<number>(undefined),
    pendingBounds = useRef<string[]>([]),
    toolButton = useRef<HTMLButtonElement>(null),
    rulerButton = useRef<HTMLButtonElement>(null),
    tiles = useRef<L.TileLayer | null>(null),
    retryTiles = useRef<(() => void) | null>(null);
  const pendingLocation = useRef<{ map: L.Map; recenter: boolean } | null>(
    null,
  );
  const [tileFailed, setTileFailed] = useState<false | 'partial' | 'all'>(
    false,
  );
  const [retryingTiles, setRetryingTiles] = useState(false);
  const [loadingTiles, setLoadingTiles] = useState(false);
  const [readyMap, setReadyMap] = useState<L.Map | null>(null);
  const [tool, setTool] = useState<'area' | 'ruler'>('area');
  const [locationError, setLocationError] = useState('');
  const [locatingMap, setLocatingMap] = useState<L.Map | null>(null);
  const [located, setLocated] = useState<L.LatLng | null>(null);
  const locating = readyMap !== null && locatingMap === readyMap;
  useEffect(() => {
    if (!readyMap) return;
    function finishLocationRequest() {
      const request = pendingLocation.current;
      if (request?.map !== readyMap || map.current !== readyMap) return;
      pendingLocation.current = null;
      setLocatingMap(null);
      return request;
    }
    const found = (event: L.LocationEvent) => {
      const request = finishLocationRequest();
      if (!request) return;
      setLocated(event.latlng);
      if (request.recenter)
        readyMap.setView(event.latlng, Math.max(14, readyMap.getZoom()));
    };
    const failed = ({ code }: L.ErrorEvent) => {
      if (!finishLocationRequest()) return;
      setLocationError(
        locationErrors[code] ?? 'Не удалось определить местоположение.',
      );
    };
    readyMap.on('locationfound', found).on('locationerror', failed);
    return () => {
      readyMap.off('locationfound', found).off('locationerror', failed);
      if (pendingLocation.current?.map === readyMap)
        pendingLocation.current = null;
    };
  }, [readyMap]);
  useEffect(() => {
    if (!readyMap || !located) return;
    const dot = L.circleMarker(located, {
      radius: 8,
      color: '#fff',
      fillColor: '#1466bc',
      fillOpacity: 1,
    }).addTo(readyMap);
    dot.bindTooltip('Моё местоположение');
    return () => {
      dot.remove();
    };
  }, [readyMap, located]);
  const yandexTileUrl = usePublicYandexTiles();
  const tileUrl = yandexTileUrl ?? process.env.NEXT_PUBLIC_MAP_TILE_URL;
  const [draftMap, setDraftMap] = useState<L.Map | null>(null);
  const cameraLocked = useEffectEvent(() => drawing || pickingTravelPoint);
  const chooseTravelPoint = useEffectEvent((position: L.LatLng) =>
    onTravelPoint?.({
      latitude: Number(position.lat.toFixed(6)),
      longitude: Number(position.wrap().lng.toFixed(6)),
    }),
  );
  const viewport = (instance: L.Map) => {
    const b = instance.getBounds();
    return constrainViewport([
      b.getWest(),
      b.getSouth(),
      b.getEast(),
      b.getNorth(),
    ]);
  };
  const remember = (b: NonNullable<SearchDefinition['bounds']>) => {
    pendingBounds.current = [...pendingBounds.current.slice(-15), b.join(',')];
  };
  const reportBounds = useEffectEvent((instance: L.Map) => {
    const b = viewport(instance);
    remember(b);
    onBounds(b);
  });
  const firstView = useRef(initialView);
  const reportView = useEffectEvent((instance: L.Map) => {
    const center = instance.getCenter();
    onViewChange?.({
      center: [center.lat, center.lng],
      zoom: instance.getZoom(),
      bounds: viewport(instance),
    });
  });
  const selected = useEffectEvent((ids: string[]) => {
    if (pendingLocation.current) pendingLocation.current.recenter = false;
    onSelect(ids);
  });

  useEffect(() => {
    if (!element.current) return;
    const instance = L.map(element.current, {
      zoomControl: false,
      trackResize: false,
      scrollWheelZoom,
      worldCopyJump: false,
      minZoom: 0,
      maxZoom: 19,
    });
    L.control
      .zoom({ ...mapZoomTitles, position: 'bottomright' })
      .addTo(instance);
    map.current = instance;
    instance.whenReady(() => setReadyMap(instance));
    if (tileUrl) {
      const failed = new Set<HTMLElement>();
      const overlay = L.tileLayer(tileUrl, {
        attribution: yandexTileUrl
          ? ''
          : (process.env.NEXT_PUBLIC_MAP_ATTRIBUTION ?? ''),
        maxZoom: 19,
      });
      tiles.current = overlay;
      overlay.on('loading', () => setLoadingTiles(true));
      const loaded = new Set<HTMLElement>();
      const pending = new Set<HTMLElement>();
      const update = () => {
        setTileFailed(!failed.size ? false : loaded.size ? 'partial' : 'all');
        setRetryingTiles(pending.size > 0);
      };
      overlay.on('tileerror', ({ tile }) => {
        loaded.delete(tile);
        pending.delete(tile);
        failed.add(tile);
        update();
      });
      overlay.on('tileload', ({ tile }) => {
        failed.delete(tile);
        pending.delete(tile);
        loaded.add(tile);
        update();
      });
      const forget = ({ tile }: L.TileEvent) => {
        loaded.delete(tile);
        pending.delete(tile);
        failed.delete(tile);
        update();
      };
      // Zooming can abort a pending image without firing tileunload.
      overlay.on('tileunload', forget);
      overlay.on('tileabort', forget);
      overlay.on('load', () => setLoadingTiles(false));
      retryTiles.current = () => {
        if (!yandexTileUrl) {
          overlay.redraw();
          return;
        }
        if (pending.size) return;
        // Leaflet keeps its load/error listeners on the original image.
        // Reuse only failed tiles after a user action, without cache-busting.
        for (const tile of failed) {
          if (!(tile instanceof HTMLImageElement) || !tile.isConnected)
            continue;
          pending.add(tile);
          tile.setAttribute('src', tile.src);
        }
        update();
      };
      overlay.addTo(instance);
    }
    const attribution = yandexTileUrl
      ? addYandexMapAttribution(L, instance)
      : undefined;
    layer.current = L.layerGroup().addTo(instance);
    function handleMoveEnd() {
      reportView(instance);
      if (applyingBounds.current || cameraLocked()) return;
      window.clearTimeout(resizeSearch.current);
      reportBounds(instance);
    }
    instance.on('moveend', handleMoveEnd);
    return () => {
      instance.off('moveend', handleMoveEnd);
      attribution?.remove();
      tiles.current?.off();
      tiles.current = null;
      retryTiles.current = null;
      instance.remove();
      map.current = null;
      layer.current = null;
    };
  }, [scrollWheelZoom, tileUrl, yandexTileUrl]);
  useEffect(() => {
    const instance = map.current;
    if (!instance || !pickingTravelPoint) return;
    window.clearTimeout(resizeSearch.current);
    const choose = (event: L.LeafletMouseEvent) =>
      chooseTravelPoint(event.latlng);
    instance.on('click', choose);
    return () => {
      instance.off('click', choose);
    };
  }, [pickingTravelPoint, scrollWheelZoom, tileUrl]);
  useEffect(() => {
    const instance = map.current;
    if (!instance || !travelArea) return;
    const overlay = L.geoJSON(travelArea.geometry, {
      interactive: false,
      style: {
        color: '#007865',
        fillOpacity: 0.18,
        weight: 2,
        fillRule: 'evenodd',
      },
    }).addTo(instance);
    return () => {
      overlay.remove();
    };
  }, [travelArea, scrollWheelZoom, tileUrl]);
  useEffect(() => {
    const instance = map.current;
    if (!instance || !travelPoint) return;
    const origin = L.circleMarker(
      [travelPoint.latitude, travelPoint.longitude],
      {
        radius: 7,
        color: '#063b31',
        fillColor: '#fff',
        fillOpacity: 1,
        interactive: false,
      },
    ).addTo(instance);
    return () => {
      origin.remove();
    };
  }, [travelPoint, scrollWheelZoom, tileUrl]);
  useEffect(() => {
    if (
      !readyMap ||
      !highlighted ||
      !Number.isFinite(highlighted.latitude) ||
      !Number.isFinite(highlighted.longitude)
    )
      return;
    const pin = L.circleMarker(
      [highlighted.latitude, highlighted.longitude],
      listingHalo,
    ).addTo(readyMap);
    return () => {
      pin.remove();
    };
  }, [readyMap, highlighted]);
  useEffect(() => {
    if (!readyMap || !element.current) return;
    const resize = () => {
      const previousSize = readyMap.getSize();
      // Update the drawing surface now. A delayed Leaflet moveend could run
      // after the tool closes and treat this resize as a new search area.
      applyingBounds.current = true;
      try {
        // Keep the geographic center when the layout changes between columns
        // and a full-width map. Without pan Leaflet anchors the top-left pixel.
        readyMap.invalidateSize({ pan: true, animate: false });
      } finally {
        applyingBounds.current = false;
      }
      if (previousSize.equals(readyMap.getSize())) return;
      window.clearTimeout(resizeSearch.current);
      if (cameraLocked()) return;
      resizeSearch.current = window.setTimeout(() => {
        if (map.current === readyMap && !cameraLocked()) reportBounds(readyMap);
      }, 200);
    };
    const observer =
      typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(resize);
    if (observer) observer.observe(element.current);
    else window.addEventListener('resize', resize);
    return () => {
      observer?.disconnect();
      window.removeEventListener('resize', resize);
      window.clearTimeout(resizeSearch.current);
    };
  }, [readyMap]);
  const [west, south, east, north] = bounds;
  useEffect(() => {
    const instance = map.current;
    if (!instance) return;
    if (cameraLocked() && Number.isFinite(instance.getZoom())) return;
    const acknowledged = pendingBounds.current.indexOf(
      [west, south, east, north].join(','),
    );
    if (acknowledged >= 0) {
      pendingBounds.current.splice(0, acknowledged + 1);
      return;
    }
    pendingBounds.current = [];
    applyingBounds.current = true;
    try {
      if (firstView.current) {
        const view = firstView.current;
        firstView.current = undefined;
        instance.setView(view.center, view.zoom, { animate: false });
      } else
        instance.fitBounds(
          [
            [south, west],
            [north, east],
          ],
          { animate: false },
        );
    } finally {
      applyingBounds.current = false;
    }
  }, [west, south, east, north, scrollWheelZoom]);
  useEffect(() => {
    if (!readyMap || !focusedListing) return;
    if (pendingLocation.current) pendingLocation.current.recenter = false;
    const position: [number, number] = [
      focusedListing.latitude,
      focusedListing.longitude,
    ];
    const label = document.createElement('span');
    label.textContent = focusedListing.title;
    const pin = L.circleMarker(position, listingHalo).addTo(readyMap);
    pin.bindTooltip(label, {
      permanent: true,
      direction: 'top',
      offset: [0, -listingHalo.radius - 3],
    });
    // This click inspects a sidebar result within its original search.
    applyingBounds.current = true;
    try {
      readyMap.setView(position, Math.max(15, readyMap.getZoom()), {
        animate: false,
      });
    } finally {
      applyingBounds.current = false;
    }
    const canvas = readyMap.getContainer();
    canvas.focus({ preventScroll: true });
    canvas.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
    return () => {
      pin.remove();
    };
  }, [readyMap, focusedListing]);
  useEffect(() => {
    const group = layer.current;
    if (!group) return;
    group.clearLayers();
    for (const marker of markers) {
      const fullPrice = money(marker.minPrice);
      const cluster = marker.count > 1;
      const label = cluster
        ? 'Объектов: ' + marker.count + '. Цена от ' + fullPrice
        : fullPrice;
      const shortenPrice = marker.minPrice >= 100_000;
      const amount = document.createElement('span');
      amount.className = [
        styles.priceLabel,
        shortenPrice && styles.priceLabelCompact,
      ]
        .filter(Boolean)
        .join(' ');
      if (shortenPrice) {
        const parts = compactPrice.formatToParts(marker.minPrice);
        const unit = parts.findIndex(({ type }) => type === 'compact');
        const value = document.createElement('span');
        value.textContent = parts
          .slice(0, unit)
          .map(({ value }) => value)
          .join('')
          .trim();
        const suffix = document.createElement('span');
        suffix.textContent = parts
          .slice(unit)
          .map(({ value }) => value)
          .join('');
        amount.append(value, suffix);
      } else {
        amount.textContent = fullPrice;
      }
      if (cluster) {
        const count = document.createElement('span');
        count.className = styles.priceCount ?? '';
        count.textContent = String(marker.count);
        amount.append(count);
      }
      const icon = L.divIcon({
        className: 'price-marker ' + styles.priceMarker,
        html: amount,
        iconSize: [priceMarkerWidth, priceMarkerWidth],
        iconAnchor: [priceMarkerWidth / 2, priceMarkerWidth / 2],
      });
      const item = L.marker([marker.latitude, marker.longitude], {
        icon,
        keyboard: true,
        // Focusing a price is a selection action; an automatic pan would replace the search.
        autoPanOnFocus: false,
        title: label,
      }).addTo(group);
      const element = item.getElement();
      if (element) {
        element.setAttribute('aria-label', label);
        element.dataset.count = String(marker.count);
      }
      function activate() {
        const instance = map.current;
        if (instance && marker.count > 1 && instance.getZoom() < 15) {
          instance.setView(
            item.getLatLng(),
            Math.min(15, instance.getZoom() + 3),
            { animate: false },
          );
        } else selected(marker.listingIds);
      }
      item.on('click', activate);
      item.on('keydown', (event: L.LeafletKeyboardEvent) => {
        const key = event.originalEvent;
        if (key.key === 'Enter' || key.key === ' ') {
          L.DomEvent.stop(key);
          if (!key.repeat) activate();
        }
      });
    }
  }, [markers]);
  useEffect(() => {
    const instance = map.current;
    if (!instance || !polygon?.length) return;
    const shape = L.polygon(
      polygon.map(([lng, lat]) => [lat, lng]),
      {
        color: '#07537b',
        fillOpacity: 0.14,
        interactive: false,
        className: 'search-area-polygon',
      },
    ).addTo(instance);
    return () => {
      shape.remove();
    };
  }, [polygon, scrollWheelZoom]);
  function finish() {
    // Apply a size change the observer has not delivered while the camera is still locked.
    if (drawing) map.current?.invalidateSize({ pan: false });
    onDrawingChange?.(false);
    setDraftMap(null);
    (tool === 'area' ? toolButton : rulerButton).current?.focus({
      preventScroll: true,
    });
  }
  function startTool(next: 'area' | 'ruler') {
    const instance = map.current;
    if (!instance) return;
    if (drawing) {
      finish();
      return;
    }
    window.clearTimeout(resizeSearch.current);
    // Leaflet emits moveend from stop(), even without an active animation.
    applyingBounds.current = true;
    try {
      instance.stop();
    } finally {
      applyingBounds.current = false;
    }
    setTool(next);
    setDraftMap(instance);
    onDrawingChange?.(true);
  }
  function apply(next?: SearchDefinition['polygon']) {
    const instance = map.current;
    if (!instance) return;
    finish();
    const b = viewport(instance);
    remember(b);
    onPolygon?.(b, next);
  }
  return (
    <>
      <div
        className={styles.frame}
        onKeyDown={(e) => {
          if (pickingTravelPoint && e.key === 'Escape') {
            e.preventDefault();
            onCancelTravelPoint?.();
          }
        }}
      >
        <div
          ref={element}
          className={'leaflet-map ' + styles.canvas}
          data-unavailable={!tileUrl || undefined}
          style={pickingTravelPoint ? { cursor: 'crosshair' } : undefined}
          inert={drawing}
          aria-label="Карта недвижимости"
        />
        {tileUrl && loadingTiles && !tileFailed && (
          <div className={styles.tileProgress} role="status">
            Загружаем подложку карты…
          </div>
        )}
        {onPolygon && !drawing && !pickingTravelPoint && (
          <button
            type="button"
            className={styles.locate}
            aria-label="Моё местоположение"
            title="Моё местоположение"
            disabled={!readyMap || locating}
            onClick={() => {
              if (
                !readyMap ||
                map.current !== readyMap ||
                pendingLocation.current
              )
                return;
              pendingLocation.current = { map: readyMap, recenter: true };
              setLocatingMap(readyMap);
              setLocationError('');
              readyMap.locate({ setView: false, timeout: 10000 });
            }}
          >
            <MapIcon name="locate" />
            <span>Я здесь</span>
          </button>
        )}
        {(locating || locationError) && (
          <p className={styles.locationError} role="status">
            {locating ? 'Определяем местоположение…' : locationError}
          </p>
        )}
        {pickingTravelPoint && (
          <div className={styles.controls}>
            <button
              type="button"
              onClick={() => {
                const instance = map.current;
                if (!instance || !Number.isFinite(instance.getZoom())) return;
                const center = instance.getCenter();
                if (center)
                  onTravelPoint?.({
                    latitude: Number(center.lat.toFixed(6)),
                    longitude: Number(center.wrap().lng.toFixed(6)),
                  });
              }}
            >
              Выбрать центр карты
            </button>
          </div>
        )}
        {(navigation || onPolygon || infrastructureAvailable || travelTool) && (
          <div className={styles.toolbar}>
            {navigation}
            {(onPolygon || infrastructureAvailable || travelTool) && (
              <div className={styles.controls}>
                {travelTool}
                {infrastructureAvailable && readyMap && (
                  <MapInfrastructure
                    map={readyMap}
                    disabled={drawing || pickingTravelPoint}
                  />
                )}
                {onPolygon && !pickingTravelPoint && (
                  <>
                    <button
                      title="Выделить область"
                      aria-label="Выделить область"
                      data-map-tool="area"
                      type="button"
                      ref={toolButton}
                      aria-pressed={drawing && tool === 'area'}
                      disabled={drawing ? tool !== 'area' : !ready}
                      onClick={() => startTool('area')}
                    >
                      <MapIcon name="area" />
                      <span>Область</span>
                    </button>
                    <button
                      type="button"
                      title="Линейка"
                      aria-label="Линейка"
                      data-map-tool="ruler"
                      ref={rulerButton}
                      aria-pressed={drawing && tool === 'ruler'}
                      disabled={drawing && tool !== 'ruler'}
                      onClick={() => startTool('ruler')}
                    >
                      <MapIcon name="ruler" />
                      <span>Линейка</span>
                    </button>
                    {!drawing && polygon && (
                      <button type="button" onClick={() => apply()}>
                        Сбросить область
                      </button>
                    )}
                  </>
                )}
              </div>
            )}
          </div>
        )}
        {drawing && draftMap && (
          <MapAreaTool
            map={draftMap}
            mode={tool}
            onApply={apply}
            onCancel={finish}
          />
        )}
        {onShowList &&
          !tileUrl &&
          !markers.length &&
          !drawing &&
          !pickingTravelPoint &&
          !polygon &&
          !travelArea &&
          !focusedListing && (
            <div className={styles.noLayer} role="status">
              Карта временно недоступна.
              {navigation && <span>Перейдите в «Список» вверху карты.</span>}
            </div>
          )}
      </div>
      {onShowList &&
        (tileUrl ? tileFailed : !navigation || markers.length > 0) && (
          <div className={styles.fallback}>
            {(tileUrl || markers.length > 0) && (
              <p role="status">
                {tileUrl
                  ? tileFailed === 'partial'
                    ? 'Часть карты не загрузилась.'
                    : 'Не удалось загрузить карту.'
                  : 'Карта временно недоступна.'}
              </p>
            )}
            {tileUrl && (
              <button
                type="button"
                disabled={retryingTiles}
                onClick={() => retryTiles.current?.()}
              >
                Загрузить карту ещё раз
              </button>
            )}
            {!navigation && (
              <button type="button" onClick={onShowList}>
                Показать объявления списком
              </button>
            )}
          </div>
        )}
    </>
  );
}
