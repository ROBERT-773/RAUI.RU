'use client';

import { Button } from '@raui/ui';
import type { Map as LeafletMap } from 'leaflet';
import { useEffect, useId, useRef, useState } from 'react';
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
}: {
  region: string;
  point?: Point;
  onConfirm: (point: Point) => void;
}) {
  const [open, setOpen] = useState(false);
  const [selection, setSelection] = useState<Point>();
  const [failed, setFailed] = useState(false);
  const element = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const id = useId();
  const tileUrl = process.env.NEXT_PUBLIC_MAP_TILE_URL;
  const latitude = point?.latitude;
  const longitude = point?.longitude;

  useEffect(() => {
    const container = element.current;
    if (!open || !tileUrl || !container) return;
    let active = true;
    let map: LeafletMap | undefined;
    async function initialize() {
      const { default: L } = await import('leaflet');
      if (!active || !container || !tileUrl) return;
      const view = initialViews[region] ?? {
        center: [61, 90] as [number, number],
        zoom: 3,
      };
      const instance = L.map(container, {
        zoomControl: false,
        scrollWheelZoom: false,
        minZoom: 2,
        maxZoom: 19,
      });
      map = instance;
      L.control.zoom(mapZoomTitles).addTo(instance);
      if (latitude !== undefined && longitude !== undefined) {
        instance.setView([latitude, longitude], 16);
      } else {
        instance.setView(view.center, view.zoom);
      }
      function choose() {
        const position = instance.getCenter().wrap();
        setSelection({
          latitude: Number(position.lat.toFixed(6)),
          longitude: Number(position.lng.toFixed(6)),
        });
      }
      instance.on('moveend', choose);
      instance.on('click', (event) => {
        instance.panTo(event.latlng, { animate: false });
        choose();
      });
      const tile = L.tileLayer(tileUrl, {
        attribution: process.env.NEXT_PUBLIC_MAP_ATTRIBUTION ?? '',
        maxZoom: 19,
      });
      tile.on('tileerror', () => {
        if (active) setFailed(true);
      });
      tile.on('tileload', () => {
        if (active) setFailed(false);
      });
      tile.addTo(instance);
    }
    void initialize().catch(() => {
      if (active) setFailed(true);
    });
    return () => {
      active = false;
      map?.remove();
    };
  }, [open, region, latitude, longitude, tileUrl]);

  if (!tileUrl) return null;
  return (
    <div>
      <button
        type="button"
        ref={trigger}
        aria-expanded={open}
        aria-controls={id}
        onClick={() => {
          setSelection(point);
          setFailed(false);
          setOpen(!open);
        }}
      >
        {open ? 'Закрыть выбор точки' : 'Указать место на карте'}
      </button>
      <div hidden={!open} id={id}>
        {open && (
          <>
            <p>
              Нажмите на нужный дом или передвиньте карту стрелками, чтобы метка
              оказалась на доме.
            </p>
            <div className={styles.picker}>
              <div
                ref={element}
                className={styles.map}
                role="group"
                aria-label="Выберите дом на карте"
              />
              <span aria-hidden="true" className={styles.crosshair} />
            </div>
            {failed && (
              <p role="status">
                Не удалось загрузить часть карты. Координаты можно ввести под
                картой.
              </p>
            )}
            <Button
              type="button"
              disabled={!selection}
              onClick={() => {
                if (selection) {
                  onConfirm(selection);
                  setOpen(false);
                  trigger.current?.focus();
                }
              }}
            >
              Сохранить точку
            </Button>
          </>
        )}
      </div>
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
          attribution: yandexTileUrl ? '' : (process.env.NEXT_PUBLIC_MAP_ATTRIBUTION ?? ''),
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
        <MapIcon name="pin" />{open ? 'Скрыть карту' : 'Показать на карте'}
      </Button>
      <ListingLocationPanel id={id} open={open} {...point} />
    </>
  );
}

export function ListingLocationPanel({ id, open, focusable, ...point }: Point & { id: string; open: boolean; focusable?: boolean }) {
  return (
    <section id={id} aria-label="Карта объекта" hidden={!open} tabIndex={focusable ? -1 : undefined}>
      {open && <LocationView {...point} />}
    </section>
  );
}
