import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import MapPanel from './map';
import { fitResultExtent, priceMarkerWidth } from '../lib/map-bounds';

const api = vi.hoisted(() => vi.fn());
vi.mock('../lib/client', () => ({ api }));
vi.mock('./map-canvas', () => ({
  default: ({ markers, bounds }: { markers: unknown[]; bounds: number[] }) => (
    <p data-bounds={bounds.join(',')}>Меток: {markers.length}</p>
  ),
}));

afterEach(() => {
  cleanup();
  api.mockReset();
});

test('the initial narrow map leaves room for both price markers and their focus outlines', () => {
  const extent: [number, number, number, number] = [37.61, 55.75, 37.7, 55.8];
  const markerEdge = priceMarkerWidth / 2 + 3;
  for (const width of [298, 348, 370]) {
    const [west, , east] = fitResultExtent(extent, width);
    const pixelsPerDegree = width / (east - west);
    expect((extent[0] - west) * pixelsPerDegree).toBeGreaterThan(markerEdge);
    expect((east - extent[2]) * pixelsPerDegree).toBeGreaterThan(markerEdge);
  }
});

test('keeps keyboard navigation in flow after focus leaves until the map closes', async () => {
  api.mockResolvedValue({ markers: [], truncated: false });
  const map = () =>
    render(<MapPanel definition={{}} onBounds={vi.fn()} onSelect={vi.fn()} />);
  const first = map();
  await waitFor(() => expect(api).toHaveBeenCalled());
  const east = screen.getByRole('button', { name: 'На восток' });
  const toolbar = east.closest('.map-keyboard-navigation');
  expect(toolbar?.hasAttribute('data-revealed')).toBe(false);
  fireEvent.focus(east);
  fireEvent.blur(east);
  expect(toolbar?.getAttribute('data-revealed')).toBe('true');
  first.unmount();
  map();
  await waitFor(() => expect(api).toHaveBeenCalledTimes(2));
  expect(
    screen
      .getByRole('button', { name: 'На восток' })
      .closest('.map-keyboard-navigation')
      ?.hasAttribute('data-revealed'),
  ).toBe(false);
});

test('fits the complete filtered extent before zooming into a selected city', async () => {
  const onBounds = vi.fn();
  api.mockResolvedValue({
    markers: [{ count: 2, longitude: 49.6, latitude: 55.7 }],
    truncated: false,
    extent: [49.12, 55.7, 50.08, 55.79],
  });
  render(
    <MapPanel
      definition={{ regionCode: 'tatarstan', locality: 'Казань', limit: 1 }}
      onBounds={onBounds}
      onSelect={vi.fn()}
    />,
  );
  await screen.findByText('Меток: 1');
  expect(onBounds).not.toHaveBeenCalled();
  expect(api).toHaveBeenCalledTimes(2);
  const body = api.mock.calls[0]![2];
  expect(body).toMatchObject({
    regionCode: 'tatarstan',
    locality: 'Казань',
    bounds: [-180, -90, 180, 90],
  });
  const [west, south, east, north] = api.mock.calls[1]![2].bounds;
  expect(screen.getByText('Меток: 1').getAttribute('data-bounds')).toBe(
    [west, south, east, north].join(','),
  );
  expect(west).toBeLessThan(49.12);
  expect(east).toBeGreaterThan(50.08);
  expect(south).toBeLessThan(55.7);
  expect(north).toBeGreaterThan(55.79);
});

test('keeps a saved viewport and its polygon when the user moves the map', async () => {
  const onBounds = vi.fn();
  const polygon: [number, number][] = [
    [49, 55],
    [50, 55],
    [50, 56],
    [49, 55],
  ];
  api.mockResolvedValue({ markers: [], truncated: false, extent: null });
  render(
    <MapPanel
      definition={{
        regionCode: 'tatarstan',
        bounds: [48, 54, 51, 57],
        polygon,
      }}
      onBounds={onBounds}
      onSelect={vi.fn()}
    />,
  );
  await waitFor(() => expect(api).toHaveBeenCalled());
  expect(api.mock.calls[0]![2]).toMatchObject({
    bounds: [48, 54, 51, 57],
    polygon,
  });
  fireEvent.click(screen.getByRole('button', { name: 'На восток' }));
  await waitFor(() =>
    expect(api.mock.calls.at(-1)?.[2]).toMatchObject({
      bounds: [49, 54, 52, 57],
      polygon,
    }),
  );
  expect(onBounds).not.toHaveBeenCalled();
});

test('keeps a polygon-only search in its original area', async () => {
  const onBounds = vi.fn();
  const polygon: [number, number][] = [
    [49, 55],
    [50, 55],
    [50, 56],
    [49, 55],
  ];
  api.mockResolvedValue({
    markers: [],
    truncated: false,
    extent: [49.5, 55.5, 49.5, 55.5],
  });
  render(
    <MapPanel
      definition={{ polygon }}
      onBounds={onBounds}
      onSelect={vi.fn()}
    />,
  );
  await screen.findByText('Меток: 0');
  expect(api.mock.calls[0]![2]).toMatchObject({
    bounds: [49, 55, 50, 56],
    polygon,
  });
  expect(onBounds).not.toHaveBeenCalled();
});

test('an empty regional search explains the absence of map results', async () => {
  const onBounds = vi.fn();
  api.mockResolvedValue({ markers: [], truncated: false, extent: null });
  render(
    <MapPanel
      definition={{ regionCode: 'samara' }}
      onBounds={onBounds}
      onSelect={vi.fn()}
    />,
  );
  await screen.findByText('В выбранной области нет подходящих объявлений.');
  expect(onBounds).not.toHaveBeenCalled();
});

test.each([
  ['adygea', '38.6,43.7,40.9,45.4'],
  ['tatarstan', '46.9,53.8,54.5,56.8'],
  ['chukotka', '156.9,61.5,180,70.5'],
  ['moscow', '37.3,55.5,37.9,56'],
  ['saint_petersburg', '29.4,59.6,31,60.3'],
])(
  'an empty %s catalogue opens its regional view without narrowing the query',
  async (regionCode, expected) => {
    api.mockResolvedValue({ markers: [], truncated: false, extent: null });
    render(
      <MapPanel
        definition={{ regionCode }}
        onBounds={vi.fn()}
        onSelect={vi.fn()}
      />,
    );
    await screen.findByText('В выбранной области нет подходящих объявлений.');
    expect(screen.getByText('Меток: 0').getAttribute('data-bounds')).toBe(
      expected,
    );
    expect(api.mock.calls[0]![2].bounds).toEqual([-180, -90, 180, 90]);
  },
);

test('a truncated result never narrows the viewport to the returned subset', async () => {
  const onBounds = vi.fn();
  api.mockResolvedValue({
    markers: [{}],
    truncated: true,
    extent: [49.5, 55.5, 49.5, 55.5],
  });
  render(
    <MapPanel
      definition={{ regionCode: 'tatarstan' }}
      onBounds={onBounds}
      onSelect={vi.fn()}
    />,
  );
  await screen.findByText('Приблизьте карту: показана часть результатов.');
  expect(onBounds).not.toHaveBeenCalled();
});

test('an older regional response cannot move a newly selected region', async () => {
  const onBounds = vi.fn();
  let resolvePrevious!: (result: unknown) => void;
  api
    .mockReturnValueOnce(
      new Promise((done) => {
        resolvePrevious = done;
      }),
    )
    .mockResolvedValueOnce({ markers: [], truncated: false, extent: null });
  const view = render(
    <MapPanel
      definition={{ regionCode: 'tatarstan' }}
      onBounds={onBounds}
      onSelect={vi.fn()}
    />,
  );
  view.rerender(
    <MapPanel
      definition={{ regionCode: 'samara' }}
      onBounds={onBounds}
      onSelect={vi.fn()}
    />,
  );
  await screen.findByText('В выбранной области нет подходящих объявлений.');
  await act(async () => {
    resolvePrevious({
      markers: [{}],
      extent: [49, 55, 49, 55],
      truncated: false,
    });
  });
  expect(onBounds).not.toHaveBeenCalled();
});

test('panning or zooming out from the world view keeps a valid search area', async () => {
  const onBounds = vi.fn();
  api.mockResolvedValue({ markers: [{}], truncated: true, extent: null });
  render(<MapPanel definition={{}} onBounds={onBounds} onSelect={vi.fn()} />);
  await screen.findByText('Приблизьте карту: показана часть результатов.');
  for (const name of ['На восток', 'На юг', 'Отдалить']) {
    fireEvent.click(screen.getByRole('button', { name }));
    expect(onBounds).toHaveBeenLastCalledWith([-180, -90, 180, 90], undefined);
  }
});

test('clears stale map markers and retries with the current filter', async () => {
  api
    .mockResolvedValueOnce({ markers: [{}], truncated: false })
    .mockRejectedValueOnce(new Error('Метки недоступны'))
    .mockResolvedValueOnce({ markers: [{}], truncated: false });
  const onBounds = vi.fn();
  const onSelect = vi.fn();
  const view = render(
    <MapPanel definition={{}} onBounds={onBounds} onSelect={onSelect} />,
  );
  await screen.findByText('Меток: 1');
  view.rerender(
    <MapPanel
      definition={{ regionCode: 'novosibirsk' }}
      onBounds={onBounds}
      onSelect={onSelect}
    />,
  );
  expect((await screen.findByRole('alert')).textContent).toBe(
    'Метки недоступны',
  );
  await screen.findByText('Меток: 0');
  fireEvent.click(
    screen.getByRole('button', { name: 'Повторить загрузку карты' }),
  );
  await screen.findByText('Меток: 1');
  expect(api.mock.calls[2]?.[2]).toMatchObject({ regionCode: 'novosibirsk' });
});

test('panning immediately after applying an area preserves it before URL navigation finishes', async () => {
  const onBounds = vi.fn();
  api.mockResolvedValue({ markers: [], truncated: false, extent: null });
  render(
    <MapPanel
      definition={{ bounds: [37, 55, 39, 57] }}
      onBounds={onBounds}
      onSelect={vi.fn()}
    />,
  );
  await screen.findByText('В выбранной области нет подходящих объявлений.');
  fireEvent.click(screen.getByText('Область поиска'));
  fireEvent.change(screen.getByLabelText(/Полигон/), {
    target: { value: '37,55 38,55 38,56 37,55' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Применить координаты' }));
  fireEvent.click(screen.getByRole('button', { name: 'На восток' }));
  expect(onBounds).toHaveBeenCalledTimes(1);
  expect(onBounds.mock.calls[0]![1]).toEqual([
    [37, 55],
    [38, 55],
    [38, 56],
    [37, 55],
  ]);
});
