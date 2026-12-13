import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, test, vi } from 'vitest';
import ListingLocationMap, { ListingPointPicker } from './listing-location-map';
import { PublicYandexTiles } from './public-yandex-tiles';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

const point = { latitude: 55.76123456, longitude: 37.62123456 };
const buttonName = 'Показать на карте';
const externalMap = 'Открыть в Яндекс Картах';
const unavailable =
  'Фон карты недоступен. Местоположение указано координатами.';

test('opens the address map before a point is set and applies clicks and marker drags', async () => {
  vi.stubEnv('NEXT_PUBLIC_MAP_TILE_URL', '');
  const { default: L } = await import('leaflet');
  const mapPositioned = vi.spyOn(L.Map.prototype, 'setView');
  const markerAdded = vi.spyOn(L.Marker.prototype, 'onAdd');
  const onConfirm = vi.fn();
  render(<ListingPointPicker region="moscow" onConfirm={onConfirm} />);

  const canvas = screen.getByRole('group', { name: 'Выберите дом на карте' });
  await waitFor(() =>
    expect(canvas.classList.contains('leaflet-container')).toBe(true),
  );
  const map = mapPositioned.mock.instances[0];
  if (!(map instanceof L.Map)) throw new Error('Missing address map');
  expect(onConfirm).not.toHaveBeenCalled();
  const marker = markerAdded.mock.instances[0];
  if (!(marker instanceof L.Marker)) throw new Error('Missing address pin');
  expect(marker.dragging?.enabled()).toBe(true);

  act(() => map.fire('click', { latlng: L.latLng(55.76, 37.62) }));
  expect(onConfirm).toHaveBeenLastCalledWith({
    latitude: 55.76,
    longitude: 37.62,
  });
  act(() => marker.setLatLng([55.76123456, 37.62123456]).fire('dragend'));
  expect(onConfirm).toHaveBeenLastCalledWith({
    latitude: 55.761235,
    longitude: 37.621235,
  });
});

test('a selected house moves the wizard marker and flies to its coordinates', async () => {
  const { default: L } = await import('leaflet');
  const fly = vi.spyOn(L.Map.prototype, 'flyTo');
  const added = vi.spyOn(L.Marker.prototype, 'onAdd');
  const onConfirm = vi.fn();
  const view = render(
    <ListingPointPicker region="moscow" onConfirm={onConfirm} addressWizard />,
  );
  await waitFor(() => expect(added).toHaveBeenCalled());
  view.rerender(
    <ListingPointPicker
      region="moscow"
      point={point}
      onConfirm={onConfirm}
      addressWizard
    />,
  );
  await waitFor(() =>
    expect(fly).toHaveBeenCalledWith([point.latitude, point.longitude], 17, {
      duration: 0.8,
    }),
  );
  const marker = added.mock.instances[0];
  if (!(marker instanceof L.Marker)) throw new Error('Missing address pin');
  expect(marker.getLatLng()).toMatchObject({
    lat: point.latitude,
    lng: point.longitude,
  });
  expect(onConfirm).not.toHaveBeenCalled();
});

test('keeps the selected address in view when the address map narrows', async () => {
  const { default: L } = await import('leaflet');
  const positioned = vi.spyOn(L.Map.prototype, 'setView');
  const invalidateSize = vi.spyOn(L.Map.prototype, 'invalidateSize');
  let resize: () => void = () => {};
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(callback: () => void) {
        resize = callback;
      }
      observe() {}
      disconnect() {}
    },
  );

  const onConfirm = vi.fn();
  render(
    <ListingPointPicker
      region="moscow"
      point={point}
      onConfirm={onConfirm}
      addressWizard
    />,
  );
  const canvas = screen.getByRole('group', { name: 'Выберите дом на карте' });
  let width = 704;
  Object.defineProperties(canvas, {
    clientWidth: { get: () => width },
    clientHeight: { value: 352 },
  });
  await waitFor(() => expect(positioned).toHaveBeenCalled());
  const map = positioned.mock.instances[0];
  if (!(map instanceof L.Map)) throw new Error('Missing address map');
  const address = L.latLng(point.latitude, point.longitude);

  act(resize);
  expect(invalidateSize).not.toHaveBeenCalled();
  width = 288;
  act(resize);
  expect(map.latLngToContainerPoint(address).x).toBe(144);
  expect(map.latLngToContainerPoint(address).y).toBe(176);
  expect(onConfirm).not.toHaveBeenCalled();
});

test('opens the exact listing position on demand without a tile provider', async () => {
  vi.stubEnv('NEXT_PUBLIC_MAP_TILE_URL', '');
  const { default: L } = await import('leaflet');
  const markerAdded = vi.spyOn(L.Marker.prototype, 'onAdd');
  const user = userEvent.setup();
  const { container } = render(<ListingLocationMap {...point} />);
  const toggle = screen.getByRole('button', { name: buttonName });
  expect(toggle.getAttribute('aria-expanded')).toBe('false');
  expect(screen.queryByRole('link', { name: externalMap })).toBeNull();
  expect(container.querySelector('.leaflet-container')).toBeNull();
  await user.click(toggle);
  expect(toggle.getAttribute('aria-expanded')).toBe('true');
  expect(screen.getByRole('region', { name: 'Карта объекта' })).toBeTruthy();
  expect(
    await screen.findByRole('img', { name: 'Метка объекта' }),
  ).toBeTruthy();
  const marker = markerAdded.mock.instances[0];
  if (!(marker instanceof L.Marker)) throw new Error('Missing Leaflet marker');
  expect(marker.getLatLng()).toMatchObject({
    lat: point.latitude,
    lng: point.longitude,
  });
  expect(markerAdded.mock.calls[0]?.[0].getCenter()).toMatchObject({
    lat: point.latitude,
    lng: point.longitude,
  });
  expect(
    screen.getByText('Широта 55.76123456, долгота 37.62123456'),
  ).toBeTruthy();
  expect(screen.getByText(unavailable)).toBeTruthy();
  for (const label of ['Увеличить масштаб', 'Уменьшить масштаб']) {
    expect(
      screen.getByRole('button', { name: label }).getAttribute('title'),
    ).toBe(label);
  }
  const link = screen.getByRole('link', {
    name: externalMap,
  }) as HTMLAnchorElement;
  const url = new URL(link.href);
  expect([url.origin, url.pathname, url.searchParams.get('text')]).toEqual([
    'https://yandex.ru',
    '/maps/',
    '55.76123456,37.62123456',
  ]);
  expect(link.target).toBe('_blank');
  expect(link.relList.contains('noopener')).toBe(true);
  expect(link.relList.contains('noreferrer')).toBe(true);
  await user.click(toggle);
  expect(screen.queryByRole('region', { name: 'Карта объекта' })).toBeNull();
});

test('requests configured tiles only after opening and keeps the marker and coordinates when tiles fail', async () => {
  vi.stubEnv('NEXT_PUBLIC_MAP_TILE_URL', '/tiles/{z}/{x}/{y}.png');
  const user = userEvent.setup();
  const { container } = render(
    <ListingLocationMap {...point} longitude={-179.125} />,
  );
  expect(container.querySelector('img.leaflet-tile')).toBeNull();
  await user.click(screen.getByRole('button', { name: buttonName }));
  const marker = await screen.findByRole('img', { name: 'Метка объекта' });
  await waitFor(() =>
    expect(container.querySelector('img.leaflet-tile')).toBeTruthy(),
  );
  expect(screen.queryByRole('link', { name: externalMap })).toBeNull();
  fireEvent.error(container.querySelector('img.leaflet-tile')!);
  expect(await screen.findByText(unavailable)).toBeTruthy();
  expect(marker.isConnected).toBe(true);
  expect(screen.getByText('Широта 55.76123456, долгота -179.125')).toBeTruthy();
  const link = screen.getByRole('link', {
    name: externalMap,
  }) as HTMLAnchorElement;
  expect(new URL(link.href).searchParams.get('text')).toBe(
    '55.76123456,-179.125',
  );
});

test('public listing opens Yandex tiles on demand and links to the object coordinates', async () => {
  vi.stubEnv(
    'NEXT_PUBLIC_MAP_TILE_URL',
    '/existing-account-tiles/{z}/{x}/{y}.png',
  );
  const user = userEvent.setup();
  const { container } = render(
    <PublicYandexTiles enabled>
      <ListingLocationMap {...point} />
    </PublicYandexTiles>,
  );
  expect(container.querySelector('.leaflet-tile')).toBeNull();
  await user.click(screen.getByRole('button', { name: buttonName }));
  const link = await screen.findByRole<HTMLAnchorElement>('link', {
    name: 'Открыть в Картах',
  });
  expect(new URL(link.href).searchParams.get('text')).toBe(
    '55.76123456,37.62123456',
  );
  const tile = new URL(
    container.querySelector<HTMLImageElement>('.leaflet-tile')!.src,
  );
  expect(tile.origin).toBe(window.location.origin);
  expect(tile.pathname).toMatch(/^\/api\/maps\/yandex\/\d+\/\d+\/\d+$/);
  expect(tile.search).toBe('');
});
