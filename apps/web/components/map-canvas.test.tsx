import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import L from 'leaflet';
import MapCanvas from './map-canvas';

afterEach(cleanup);

test('focusing and selecting a price never starts a map pan before the next arrow key', () => {
  const panInside = vi.spyOn(L.Map.prototype, 'panInside');
  const panBy = vi.spyOn(L.Map.prototype, 'panBy').mockReturnThis();
  try {
    const onSelect = vi.fn();
    const { container } = render(
      <MapCanvas
        bounds={[37.598, 55.742, 37.712, 55.808]}
        markers={[
          {
            id: 'flat',
            count: 1,
            latitude: 55.75,
            longitude: 37.61,
            minPrice: 10000000,
            listingIds: ['flat'],
          },
        ]}
        onBounds={vi.fn()}
        onSelect={onSelect}
      />,
    );
    const marker = container.querySelector<HTMLElement>('.price-marker')!;
    marker.focus();
    fireEvent.keyDown(marker, { key: 'Enter', keyCode: 13 });
    expect(onSelect).toHaveBeenCalledWith(['flat']);
    expect(panInside).not.toHaveBeenCalled();
    const map = container.querySelector<HTMLElement>('.leaflet-map')!;
    map.focus();
    fireEvent.keyDown(map, { key: 'ArrowRight', keyCode: 39 });
    expect(panBy).toHaveBeenCalledWith([80, 0]);
  } finally {
    panInside.mockRestore();
    panBy.mockRestore();
  }
});

test('failed tiles can be retried and the same search can be opened as a list', () => {
  vi.stubEnv('NEXT_PUBLIC_MAP_TILE_URL', '/test-tiles/{z}/{x}/{y}.png');
  const add = vi.spyOn(L.TileLayer.prototype, 'addTo');
  const redraw = vi.spyOn(L.TileLayer.prototype, 'redraw');
  const onShowList = vi.fn();
  try {
    render(
      <MapCanvas
        bounds={[37, 55, 38, 56]}
        markers={[]}
        onBounds={vi.fn()}
        onSelect={vi.fn()}
        onShowList={onShowList}
      />,
    );
    const overlay = add.mock.contexts[0] as L.TileLayer;
    const tile = document.createElement('img');
    act(() => {
      overlay.fire('tileerror', { tile });
      overlay.fire('load');
    });
    expect(
      screen.getByText('Не удалось загрузить подложку карты.'),
    ).toBeTruthy();
    fireEvent.click(
      screen.getByRole('button', { name: 'Повторить загрузку подложки' }),
    );
    expect(redraw).toHaveBeenCalled();
    fireEvent.click(
      screen.getByRole('button', { name: 'Показать объявления списком' }),
    );
    expect(onShowList).toHaveBeenCalledOnce();
    act(() => {
      overlay.fire('tileload', { tile });
      overlay.fire('load');
    });
    expect(
      screen.queryByText('Не удалось загрузить подложку карты.'),
    ).toBeNull();
  } finally {
    add.mockRestore();
    redraw.mockRestore();
    vi.unstubAllEnvs();
  }
});

test('the search map provides one pair of Russian zoom controls', () => {
  const onBounds = vi.fn();
  render(
    <MapCanvas
      bounds={[37.61, 55.75, 37.63, 55.77]}
      markers={[]}
      onBounds={onBounds}
      onSelect={vi.fn()}
    />,
  );
  for (const label of ['Увеличить масштаб', 'Уменьшить масштаб']) {
    expect(
      screen.getByRole('button', { name: label }).getAttribute('title'),
    ).toBe(label);
  }
  expect(screen.queryByRole('button', { name: /Zoom (in|out)/ })).toBeNull();
  expect(onBounds).not.toHaveBeenCalled();
});

test('the clamped search bounds from a pan do not zoom the visible map on URL acknowledgement', () => {
  const fit = vi.spyOn(L.Map.prototype, 'fitBounds');
  const onBounds = vi.fn();
  const props = { markers: [], onBounds, onSelect: vi.fn() };
  try {
    const view = render(<MapCanvas {...props} bounds={[-180, -85, 180, 85]} />);
    const instance = fit.mock.contexts[0] as L.Map;
    const getBounds = vi
      .spyOn(instance, 'getBounds')
      .mockReturnValue(L.latLngBounds([-70, -230], [70, 210]));
    instance.fire('moveend');
    expect(onBounds).toHaveBeenCalledWith([-180, -70, 180, 70]);
    view.rerender(<MapCanvas {...props} bounds={[-180, -70, 180, 70]} />);
    expect(fit).toHaveBeenCalledTimes(1);
    getBounds.mockRestore();
    view.rerender(<MapCanvas {...props} bounds={[37, 55, 38, 56]} />);
    expect(fit).toHaveBeenCalledTimes(2);
  } finally {
    fit.mockRestore();
  }
});
