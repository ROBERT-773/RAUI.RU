'use client';

import { Button } from '@raui/ui';
import type { LatLng, Map as LeafletMap, Marker } from 'leaflet';
import { useEffect, useEffectEvent, useId, useRef, useState } from 'react';
import { mapZoomTitles } from '../lib/labels';
import MapIcon from './map-icon';
import actionStyles from './listing-icon-actions.module.css';
import styles from './listing-location-map.module.css';
import { usePublicYandexTiles } from './public-yandex-tiles';
import { addYandexMapAttribution } from './yandex-map-attribution';

type Point = { latitude: number; longitude: number };
const initialViews: Record<string, { center: [number, number]; zoom: number }> =
  {
    moscow: { center: [55.75, 37.61], zoom: 10 },
    moscow_oblast: { center: [55.75, 37.61], zoom: 7 },
    saint_petersburg: { center: [59.94, 30.31], zoom: 10 },
  };

export function ListingPointPicker({
  region,
  point,
  onConfirm,
  disabled = false,
  addressWizard = false,
}: {
  region: string;
  point?: Point;
  onConfirm: (point: Point) => void;
  disabled?: boolean;
  addressWizard?: boolean;
}) {
  const [failed, setFailed] = useState(false);
  const [canvas, setCanvas] = useState<{ map: LeafletMap; marker: Marker }>();
  const element = useRef<HTMLDivElement>(null);
  const lastRegion = useRef(region);
  const instructions = useId();
  const yandexTileUrl = usePublicYandexTiles();
  const tileUrl = addressWizard
    ? 'https://tile.openstreetmap.org/{z}/{x}/{y}.png'
    : (yandexTileUrl ?? process.env.NEXT_PUBLIC_MAP_TILE_URL);
  const latitude = point?.latitude;
  const longitude = point?.longitude;

  function choose(position: LatLng, marker: Marker) {
    if (disabled) return;
    const wrapped = position.wrap();
    const next = {
      latitude: Number(wrapped.lat.toFixed(6)),
      longitude: Number(wrapped.lng.toFixed(6)),
    };
    marker.setLatLng([next.latitude, next.longitude]).setOpacity(1);
    onConfirm(next);
  }
  const applyPoint = useEffectEvent(choose);
  const getInitialPoint = useEffectEvent(() => point);
  const getInitialRegion = useEffectEvent(() => region);

  useEffect(() => {
    const container = element.current;
    if (!container) return;
    let active = true;
    let map: LeafletMap | undefined;
    let resize: ResizeObserver | undefined;
    async function initialize() {
      const { default: L } = await import('leaflet');
      if (!active || !container) return;
      const currentRegion = getInitialRegion();
      lastRegion.current = currentRegion;
      const view = initialViews[currentRegion] ?? {
        center: [61, 90] as [number, number],
        zoom: 3,
      };
      const instance = L.map(container, {
        zoomControl: false,
        scrollWheelZoom: false,
        minZoom: 2,
        maxZoom: 19,
        ...(addressWizard && {
          trackResize: false,
          zoomAnimation: false,
          fadeAnimation: false,
          markerZoomAnimation: false,
        }),
      });
      map = instance;
      L.control.zoom(mapZoomTitles).addTo(instance);
      const current = getInitialPoint();
      const center: [number, number] = current
        ? [current.latitude, current.longitude]
        : view.center;
      instance.setView(center, current ? 16 : view.zoom);
      const marker = L.marker(center, {
        draggable: true,
        keyboard: false,
        opacity: current ? 1 : 0.65,
        title: 'Метка объекта',
        icon: L.divIcon({
          className: `${styles.pin} ${styles.pickerPin}`,
          iconSize: [26, 26],
          iconAnchor: [13, 13],
        }),
      }).addTo(instance);
      marker.on('dragend', () => applyPoint(marker.getLatLng(), marker));
      instance.on('click', (event) => applyPoint(event.latlng, marker));
      if (tileUrl) {
        const tiles = L.tileLayer(tileUrl, {
          attribution: addressWizard
            ? '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
            : yandexTileUrl
              ? ''
              : (process.env.NEXT_PUBLIC_MAP_ATTRIBUTION ?? ''),
          maxZoom: 19,
          ...(addressWizard && { updateWhenIdle: true, keepBuffer: 1 }),
        });
        tiles.on('tileerror', () => {
          if (active) setFailed(true);
        });
        tiles.on('tileload', () => {
          if (active) setFailed(false);
        });
        tiles.addTo(instance);
        if (yandexTileUrl && !addressWizard)
          addYandexMapAttribution(L, instance);
      }
      if (addressWizard && typeof ResizeObserver !== 'undefined') {
        let { clientWidth: width, clientHeight: height } = container;
        resize = new ResizeObserver(() => {
          if (!active) return;
          const { clientWidth, clientHeight } = container;
          if (
            !clientWidth ||
            !clientHeight ||
            (width === clientWidth && height === clientHeight)
          )
            return;
          width = clientWidth;
          height = clientHeight;
          // Keep the selected area in view when the layout changes without animating the map.
          instance.invalidateSize({
            animate: false,
            pan: true,
            debounceMoveend: true,
          });
        });
        resize.observe(container);
      }
      setCanvas({ map: instance, marker });
    }
    void initialize().catch(() => {
      if (active) setFailed(true);
    });
    return () => {
      active = false;
      resize?.disconnect();
      map?.remove();
    };
  }, [addressWizard, tileUrl, yandexTileUrl]);

  useEffect(() => {
    if (!canvas) return;
    const { map, marker } = canvas;
    const regionChanged = lastRegion.current !== region;
    lastRegion.current = region;
    if (latitude === undefined || longitude === undefined) {
      if (regionChanged) {
        const view = initialViews[region] ?? {
          center: [61, 90] as [number, number],
          zoom: 3,
        };
        map.setView(view.center, view.zoom, { animate: false });
      }
      marker.setLatLng(map.getCenter()).setOpacity(0.65);
      return;
    }
    const position: [number, number] = [latitude, longitude];
    const wasProvisional = marker.options.opacity !== 1;
    marker.setOpacity(1);
    if (marker.getLatLng().equals(position) && !wasProvisional) return;
    marker.setLatLng(position);
    if (
      addressWizard &&
      !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    )
      map.flyTo(position, 17, { duration: 0.8 });
    else map.setView(position, 16, { animate: false });
  }, [addressWizard, canvas, latitude, longitude, region]);

  useEffect(() => {
    if (!canvas) return;
    if (disabled) canvas.marker.dragging?.disable();
    else canvas.marker.dragging?.enable();
  }, [canvas, disabled]);

  return (
    <div
      className={styles.picker}
      data-address-map={addressWizard ? 'osm' : undefined}
    >
      <p id={instructions}>
        Нажмите на дом на карте или перетащите метку, чтобы уточнить место. С
        клавиатуры передвиньте карту стрелками и нажмите Enter.
      </p>
      <div
        ref={element}
        className={addressWizard ? `${styles.map} ym-hide-content` : styles.map}
        role="group"
        aria-label="Выберите дом на карте"
        aria-describedby={instructions}
        onKeyDown={(event) => {
          if (
            event.key !== 'Enter' ||
            event.target !== event.currentTarget ||
            !canvas
          )
            return;
          event.preventDefault();
          choose(canvas.map.getCenter(), canvas.marker);
        }}
      />
      {(!tileUrl || failed) && (
        <p role="status">
          Подложка карты недоступна.{' '}
          {addressWizard
            ? 'Воспользуйтесь поиском адреса.'
            : 'Координаты можно ввести под картой.'}
        </p>
      )}
    </div>
  );
}

function LocationView({ latitude, longitude }: Point) {
  const element = useRef<HTMLDivElement>(null);
  const [failed, setFailed] = useState(false);
  const yandexTileUrl = usePublicYandexTiles();
  const tileUrl = yandexTileUrl ?? process.env.NEXT_PUBLIC_MAP_TILE_URL;
  useEffect(() => {
    const container = element.current;
    if (!container) return;
    let disposed = false;
    let map: LeafletMap | undefined;
    async function open() {
      const { default: L } = await import('leaflet');
      if (disposed || !container) return;
      const position: [number, number] = [latitude, longitude];
      map = L.map(container, {
        zoomControl: false,
        scrollWheelZoom: false,
        minZoom: 2,
        maxZoom: 19,
      });
      L.control.zoom(mapZoomTitles).addTo(map);
      map.setView(position, 16);
      const marker = L.marker(position, {
        keyboard: false,
        interactive: false,
        icon: L.divIcon({
          className: styles.pin,
          iconSize: [24, 24],
          iconAnchor: [12, 12],
        }),
      }).addTo(map);
      const icon = marker.getElement();
      icon?.setAttribute('role', 'img');
      icon?.setAttribute('aria-label', 'Метка объекта');
      if (tileUrl) {
        const tiles = L.tileLayer(tileUrl, {
          maxZoom: 19,
          attribution: yandexTileUrl
            ? ''
            : (process.env.NEXT_PUBLIC_MAP_ATTRIBUTION ?? ''),
        });
        tiles.on('loading', () => setFailed(false));
        tiles.on('tileerror', () => setFailed(true));
        tiles.addTo(map);
        if (yandexTileUrl)
          addYandexMapAttribution(L, map, { latitude, longitude });
      }
    }
    void open().catch(() => {
      if (!disposed) setFailed(true);
    });
    return () => {
      disposed = true;
      map?.remove();
    };
  }, [latitude, longitude, tileUrl, yandexTileUrl]);

  return (
    <>
      <div
        ref={element}
        className={styles.map}
        role="group"
        aria-label="Интерактивная карта объекта"
      />
      <p>
        Широта {latitude}, долгота {longitude}
      </p>
      {(!tileUrl || failed) && (
        <>
          <p role="status">
            Фон карты недоступен. Местоположение указано координатами.
          </p>
          {!yandexTileUrl && (
            <a
              href={`https://yandex.ru/maps/?text=${encodeURIComponent(`${latitude},${longitude}`)}`}
              target="_blank"
              rel="noopener noreferrer"
            >
              Открыть в Яндекс Картах
            </a>
          )}
        </>
      )}
    </>
  );
}

export default function ListingLocationMap({
  initiallyOpen = false,
  ...point
}: Point & { initiallyOpen?: boolean }) {
  const [open, setOpen] = useState(initiallyOpen);
  const id = useId();
  return (
    <>
      <Button
        className={actionStyles.mapAction}
        type="button"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen(!open)}
      >
        <MapIcon name="pin" />
        {open ? 'Скрыть карту' : 'Показать на карте'}
      </Button>
      <ListingLocationPanel id={id} open={open} {...point} />
    </>
  );
}

export function ListingLocationPanel({
  id,
  open,
  focusable,
  ...point
}: Point & { id: string; open: boolean; focusable?: boolean }) {
  return (
    <section
      id={id}
      aria-label="Карта объекта"
      hidden={!open}
      tabIndex={focusable ? -1 : undefined}
    >
      {open && <LocationView {...point} />}
    </section>
  );
}
