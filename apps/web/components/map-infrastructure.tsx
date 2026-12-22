'use client';
import { useEffect, useId, useState } from 'react';
import L from 'leaflet';
import type {
  InfrastructureCategory,
  InfrastructureLayers,
  InfrastructurePoint,
} from '@raui/types/product';
import MapIcon from './map-icon';
import styles from './map-infrastructure.module.css';

const kinds = {
  school: { label: 'Школы', single: 'Школа', symbol: 'Ш' },
  kindergarten: { label: 'Детские сады', single: 'Детский сад', symbol: 'ДС' },
  pharmacy: { label: 'Аптеки', single: 'Аптека', symbol: 'А' },
  clinic: { label: 'Клиники', single: 'Клиника', symbol: '+' },
  shop: { label: 'Магазины', single: 'Магазин', symbol: 'М' },
  parking: { label: 'Парковки', single: 'Парковка', symbol: 'P' },
} satisfies Record<
  InfrastructureCategory,
  { label: string; single: string; symbol: string }
>;

function addPoint(group: L.LayerGroup, feature: InfrastructurePoint) {
  const { category, name } = feature.properties;
  const kind = kinds[category];
  const [lng, lat] = feature.geometry.coordinates;
  const title = name ? kind.single + ' — ' + name : kind.single;
  const iconText = document.createElement('span');
  iconText.textContent = kind.symbol;
  iconText.setAttribute('aria-hidden', 'true');
  const content = document.createElement('span');
  content.textContent = title;
  const marker = L.marker([lat, lng], {
    icon: L.divIcon({
      html: iconText,
      className: styles.point,
      iconSize: [28, 28],
      iconAnchor: [14, 14],
    }),
    title,
    alt: title,
    keyboard: true,
    autoPanOnFocus: false,
    zIndexOffset: -500,
  })
    .addTo(group)
    .bindPopup(content, { autoPan: false });
  marker.getElement()?.setAttribute('aria-label', title);
  marker.on('keydown', (event: L.LeafletKeyboardEvent) => {
    if (event.originalEvent.key !== ' ' && event.originalEvent.key !== 'Enter')
      return;
    L.DomEvent.stop(event.originalEvent);
    if (!event.originalEvent.repeat) marker.openPopup();
  });
}

export default function MapInfrastructure({
  map,
  disabled = false,
}: {
  map: L.Map;
  disabled?: boolean;
}) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [selected, setSelected] = useState<InfrastructureCategory[]>([]);
  const [view, setView] = useState<{
    layers: InfrastructureLayers;
    selection: InfrastructureCategory[];
  } | null>(null);
  const [failed, setFailed] = useState(false);
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    const group = L.layerGroup().addTo(map);
    let request: AbortController | undefined;
    function clear() {
      request?.abort();
      group.clearLayers();
    }
    function moving() {
      clear();
      setView(null);
      setFailed(false);
    }
    async function load() {
      clear();
      const controller = new AbortController();
      request = controller;
      const box = map.getBounds();
      const west = Math.max(-180, box.getWest()),
        south = Math.max(-90, box.getSouth()),
        east = Math.min(180, box.getEast()),
        north = Math.min(90, box.getNorth());
      if (west >= east || south >= north) {
        moving();
        return;
      }
      const bounds = [west, south, east, north];
      try {
        const result = await fetch('/api/v1/geo/layers', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ bounds, categories: selected }),
          credentials: 'omit',
          cache: 'no-store',
          signal: controller.signal,
        });
        if (!result.ok) throw new Error();
        const layers: InfrastructureLayers = await result.json();
        if (controller.signal.aborted) return;
        if (layers.configured)
          for (const point of layers.pois) addPoint(group, point);
        setView({ layers, selection: selected });
        setFailed(false);
      } catch {
        if (controller.signal.aborted) return;
        group.clearLayers();
        setFailed(true);
      }
    }
    map.on('movestart', moving);
    map.on('moveend', load);
    void load();
    return () => {
      clear();
      group.remove();
      map.off('movestart', moving);
      map.off('moveend', load);
    };
  }, [map, selected, retry]);
  if (
    (!view?.layers.configured || !view.layers.categories.length) &&
    !(failed && selected.length)
  )
    return null;
  const visible = view?.selection === selected && !failed ? view.layers : null;
  return (
    <div className={styles.tool} inert={disabled}>
      <button
        type="button"
        title="Инфраструктура рядом"
        aria-label="Слои инфраструктуры"
        data-map-tool="infrastructure"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen(!open)}
      >
        <MapIcon name="layers" />
        <span>Рядом</span>
      </button>
      {open && (
        <fieldset id={id} className={styles.choices}>
          <legend>Объекты в видимой области</legend>
          {view?.layers.categories.map((category) => (
            <label key={category}>
              <input
                type="checkbox"
                checked={selected.includes(category)}
                onChange={(event) => {
                  const checked = event.currentTarget.checked;
                  setSelected((current) =>
                    checked
                      ? [...current, category]
                      : current.filter((item) => item !== category),
                  );
                }}
              />
              {kinds[category].label}
            </label>
          ))}
        </fieldset>
      )}
      {failed && (
        <p role="status">
          Не удалось загрузить объекты инфраструктуры.{' '}
          <button
            type="button"
            onClick={() => setRetry((attempt) => attempt + 1)}
          >
            Повторить загрузку слоёв
          </button>
        </p>
      )}
      {!failed && selected.length > 0 && (
        <p role="status" className={styles.status}>
          {visible ? (
            <>
              Объектов инфраструктуры на карте — {visible.pois.length}.
              {visible.truncated &&
                ' Приблизьте карту, чтобы увидеть остальные объекты.'}
            </>
          ) : (
            'Загрузка инфраструктуры…'
          )}
        </p>
      )}
      {(open || Boolean(visible?.pois.length)) && view?.layers.attribution && (
        <p className={styles.credit}>
          <a
            href={view.layers.attribution.url}
            target="_blank"
            rel="noopener noreferrer"
          >
            {view.layers.attribution.text}
          </a>
          {view.layers.attribution.sourceUrl && (
            <>
              {' '}
              ·{' '}
              <a
                href={view.layers.attribution.sourceUrl}
                target="_blank"
                rel="noopener noreferrer"
              >
                Источник выборки
              </a>
            </>
          )}
        </p>
      )}
    </div>
  );
}
