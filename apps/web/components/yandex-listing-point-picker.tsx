'use client';

import { useEffect, useEffectEvent, useId, useRef, useState } from 'react';
import {
  loadYandexAddressMaps,
  type AddressMap,
  type AddressPlacemark,
  type MapCoordinates,
} from '../lib/yandex-address-maps';
import styles from './yandex-listing-point-picker.module.css';

type Point = { latitude: number; longitude: number };
type View = { center: MapCoordinates; zoom: number };
const views: Record<string, View> = {
  moscow: { center: [55.75, 37.61], zoom: 10 },
  moscow_oblast: { center: [55.75, 37.61], zoom: 8 },
  saint_petersburg: { center: [59.94, 30.31], zoom: 10 },
};
const country: View = { center: [61, 90], zoom: 3 };
const asCoordinates = ({ latitude, longitude }: Point): MapCoordinates => [
  latitude,
  longitude,
];

export default function YandexListingPointPicker({
  apiKey,
  region,
  point,
  onConfirm,
  disabled = false,
}: {
  apiKey: string;
  region: string;
  point?: Point;
  onConfirm: (point: Point) => void;
  disabled?: boolean;
}) {
  const [canvas, setCanvas] = useState<{
    map: AddressMap;
    marker: AddressPlacemark;
  }>();
  const [failed, setFailed] = useState(false);
  const element = useRef<HTMLDivElement>(null);
  const lastRegion = useRef(region);
  const instructions = useId();
  const initialPosition = useEffectEvent(() => ({ region, point, disabled }));

  function choose(coords: MapCoordinates, marker: AddressPlacemark) {
    if (disabled) return;
    const latitude = Number(coords[0].toFixed(6));
    const longitude = Number(coords[1].toFixed(6));
    marker.geometry.setCoordinates([latitude, longitude]);
    marker.options.set('opacity', 1);
    onConfirm({ latitude, longitude });
  }
  const applyPoint = useEffectEvent(choose);

  useEffect(() => {
    const container = element.current;
    if (!container || !apiKey) return;
    let active = true;
    let map: AddressMap | undefined;
    let resize: ResizeObserver | undefined;
    let windowFrame = 0;
    void loadYandexAddressMaps(apiKey)
      .then((sdk) => {
        if (!active) return;
        const current = initialPosition();
        const view = views[current.region] ?? country;
        const center = current.point
          ? asCoordinates(current.point)
          : view.center;
        const instance = new sdk.Map(
          container,
          {
            center,
            zoom: current.point ? 16 : view.zoom,
            controls: ['zoomControl'],
            behaviors: ['drag', 'dblClickZoom', 'multiTouch', 'keyboard'],
          },
          { autoFitToViewport: 'none' },
        );
        map = instance;
        lastRegion.current = current.region;
        const marker = new sdk.Placemark(
          center,
          {},
          {
            preset: 'islands#blueDotIcon',
            draggable: !current.disabled,
            opacity: current.point ? 1 : 0.6,
          },
        );
        marker.events.add('dragend', () =>
          applyPoint(marker.geometry.getCoordinates(), marker),
        );
        instance.events.add('click', (event) =>
          applyPoint(event.get('coords'), marker),
        );
        instance.geoObjects.add(marker);
        const initialRect = container.getBoundingClientRect();
        let width = initialRect.width;
        let height = initialRect.height;
        resize = new ResizeObserver(([entry]) => {
          if (!entry || !active) return;
          const { width: nextWidth, height: nextHeight } = entry.contentRect;
          if (
            !nextWidth ||
            !nextHeight ||
            (width === nextWidth && height === nextHeight)
          )
            return;
          width = nextWidth;
          height = nextHeight;
          cancelAnimationFrame(windowFrame);
          windowFrame = requestAnimationFrame(() =>
            instance.container.fitToViewport(),
          );
        });
        resize.observe(container);
        setCanvas({ map: instance, marker });
      })
      .catch(() => {
        if (!active) return;
        map?.destroy();
        map = undefined;
        setFailed(true);
      });
    return () => {
      active = false;
      resize?.disconnect();
      cancelAnimationFrame(windowFrame);
      map?.destroy();
    };
  }, [apiKey]);

  const latitude = point?.latitude;
  const longitude = point?.longitude;
  useEffect(() => {
    if (!canvas) return;
    const { map, marker } = canvas;
    const regionChanged = lastRegion.current !== region;
    lastRegion.current = region;
    if (latitude === undefined || longitude === undefined) {
      if (regionChanged) {
        const view = views[region] ?? country;
        map.setCenter(view.center, view.zoom, { duration: 0 });
      }
      marker.geometry.setCoordinates(map.getCenter());
      marker.options.set('opacity', 0.6);
      return;
    }
    marker.options.set('opacity', 1);
    const [currentLatitude, currentLongitude] =
      marker.geometry.getCoordinates();
    if (currentLatitude === latitude && currentLongitude === longitude) return;
    marker.geometry.setCoordinates([latitude, longitude]);
    map.setCenter([latitude, longitude], 16, { duration: 0 });
  }, [canvas, latitude, longitude, region]);

  useEffect(() => {
    canvas?.marker.options.set('draggable', !disabled);
  }, [canvas, disabled]);

  return (
    <div
      className={styles.picker}
      data-address-map="yandex"
      data-map-state={
        canvas ? 'ready' : !apiKey || failed ? 'unavailable' : 'loading'
      }
    >
      <p id={instructions}>
        Нажмите на дом на карте или перетащите метку, чтобы уточнить место. С
        клавиатуры передвиньте карту стрелками и нажмите Enter.
      </p>
      <div className={styles.viewport}>
        <div
          className={styles.canvas}
          ref={element}
          role="group"
          aria-label="Выберите дом на карте"
          aria-describedby={instructions}
          tabIndex={canvas && !disabled ? 0 : -1}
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
        {!canvas && (
          <p role="status" className={styles.status}>
            {!apiKey || failed
              ? 'Яндекс.Карты сейчас недоступны. Адрес и координаты можно ввести вручную.'
              : 'Загружаем Яндекс.Карты…'}
          </p>
        )}
      </div>
    </div>
  );
}
