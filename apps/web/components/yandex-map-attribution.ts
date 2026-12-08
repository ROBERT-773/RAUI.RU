import type { Map } from 'leaflet';
import styles from './yandex-map-attribution.module.css';

const yandexMaps = 'https://yandex.ru/maps/';

export function addYandexMapAttribution(
  leaflet: typeof import('leaflet'),
  map: Map,
  point?: { latitude: number; longitude: number },
) {
  const control = new leaflet.Control({ position: 'bottomleft' });
  const toolbar = document.createElement('div');
  toolbar.className = styles.attribution ?? '';
  toolbar.setAttribute('role', 'group');
  toolbar.setAttribute('aria-label', 'Яндекс Карты');
  const logo = document.createElement('a');
  logo.href = yandexMaps;
  logo.target = '_blank';
  logo.rel = 'noopener noreferrer';
  const image = document.createElement('img');
  image.src = '/yandex-maps-logo.svg';
  image.alt = 'Яндекс Карты';
  image.width = 88;
  image.height = 48;
  logo.append(image);

  const links = document.createElement('div');
  links.className = styles.links ?? '';
  const open = document.createElement('a');
  open.textContent = 'Открыть в Картах';
  open.target = '_blank';
  open.rel = 'noopener noreferrer';
  const terms = document.createElement('a');
  terms.href = 'https://yandex.ru/legal/maps_termsofuse';
  terms.target = '_blank';
  terms.rel = 'noopener noreferrer';
  terms.textContent = '© Яндекс · Условия';
  terms.setAttribute('aria-label', 'Условия использования Яндекс Карт');
  links.append(open, terms);
  toolbar.append(logo, links);
  leaflet.DomEvent.disableClickPropagation(toolbar);
  leaflet.DomEvent.disableScrollPropagation(toolbar);

  const updateLink = () => {
    const url = new URL(yandexMaps);
    if (point) {
      url.searchParams.set('text', `${point.latitude},${point.longitude}`);
    } else {
      const location = map.getCenter().wrap();
      url.searchParams.set(
        'll',
        `${Number(location.lng.toFixed(6))},${Number(location.lat.toFixed(6))}`,
      );
      url.searchParams.set('z', String(Math.floor(map.getZoom())));
    }
    open.href = url.href;
  };
  control.onAdd = () => {
    map.whenReady(updateLink);
    map.on('moveend', updateLink);
    return toolbar;
  };
  control.onRemove = () => {
    map.off('load', updateLink);
    map.off('moveend', updateLink);
  };
  return control.addTo(map);
}
