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
import { OsmTilesProvider } from './osm-tiles';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

const point = { latitude: 55.76123456, longitude: 37.62123456 };
const buttonName = 'Показать на карте';
const externalMap = 'Открыть в OpenStreetMap';
const unavailable =
  'Фон карты недоступен. Местоположение указано координатами.';

test('opens the address map before a point is set and applies clicks and marker drags', async () => {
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
  expect(marker.options.opacity).toBe(0);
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
  const { default: L } = await import('leaflet');
  const markerAdded = vi.spyOn(L.Marker.prototype, 'onAdd');
  const user = userEvent.setup();
  const { container } = render(
    <OsmTilesProvider enabled={false}>
      <ListingLocationMap {...point} />
    </OsmTilesProvider>,
  );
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
  expect(url.origin).toBe('https://www.openstreetmap.org');
  expect(url.searchParams.get('mlat')).toBe('55.76123456');
  expect(url.searchParams.get('mlon')).toBe('37.62123456');
  expect(link.target).toBe('_blank');
  expect(link.relList.contains('noopener')).toBe(true);
  expect(link.relList.contains('noreferrer')).toBe(true);
  await user.click(toggle);
  expect(screen.queryByRole('region', { name: 'Карта объекта' })).toBeNull();
});

test('requests configured tiles only after opening and keeps the marker and coordinates when tiles fail', async () => {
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
  expect(new URL(link.href).searchParams.get('mlat')).toBe('55.76123456');
  expect(new URL(link.href).searchParams.get('mlon')).toBe('-179.125');
  expect(
    screen.getByRole('link', { name: '© OpenStreetMap contributors' }),
  ).toBeTruthy();
});

test('public listing opens OSM tiles on demand even with the old provider configuration', async () => {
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
    name: '© OpenStreetMap contributors',
  });
  expect(link.href).toBe('https://www.openstreetmap.org/copyright');
  await waitFor(() =>
    expect(
      container.querySelector<HTMLImageElement>('.leaflet-tile')?.src,
    ).toMatch(/^https:\/\/tile\.openstreetmap\.org\/\d+\/\d+\/\d+\.png$/),
  );
  expect(container.querySelector('img[src*="/api/maps/yandex/"]')).toBeNull();
});

test.each([true, false])(
  'point picker keeps attribution and selection when a tile fails (wizard=%s)',
  async (addressWizard) => {
    const onConfirm = vi.fn();
    const { container } = render(
      <ListingPointPicker
        region="moscow"
        point={point}
        onConfirm={onConfirm}
        addressWizard={addressWizard}
      />,
    );
    const credit = screen.getByRole('link', {
      name: '© OpenStreetMap contributors',
    });
    expect(credit.getAttribute('href')).toBe(
      'https://www.openstreetmap.org/copyright',
    );
    await waitFor(() =>
      expect(container.querySelector('img.leaflet-tile')).toBeTruthy(),
    );
    const tile = container.querySelector<HTMLImageElement>('img.leaflet-tile')!;
    expect(tile.src).toMatch(
      /^https:\/\/tile\.openstreetmap\.org\/\d+\/\d+\/\d+\.png$/,
    );
    fireEvent.error(tile);
    expect(await screen.findByText(/Выбранная точка сохранена/)).toBeTruthy();
    expect(credit.isConnected).toBe(true);
    expect(onConfirm).not.toHaveBeenCalled();
    fireEvent.load(tile);
    await waitFor(() =>
      expect(screen.queryByText(/Выбранная точка сохранена/)).toBeNull(),
    );
  },
);
