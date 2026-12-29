import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { useState } from 'react';
import L from 'leaflet';
import MapCanvas from './map-canvas';
import { money } from '../lib/client';
import { constrainViewport, priceMarkerWidth } from '../lib/map-bounds';
import { PublicYandexTiles } from './public-yandex-tiles';
import { OsmTilesProvider } from './osm-tiles';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const locationMapProps = {
  bounds: [37.598, 55.742, 37.712, 55.808] as [number, number, number, number],
  markers: [],
  onBounds: () => {},
  onSelect: () => {},
  onPolygon: () => {},
};

test.each(['observer', 'window'] as const)(
  '%s resize inside the ruler does not report bounds after Escape',
  (resizeSource) => {
    vi.useFakeTimers();
    const fit = vi.spyOn(L.Map.prototype, 'fitBounds');
    const onBounds = vi.fn();
    const onPolygon = vi.fn();
    const onViewChange = vi.fn();
    let notifyObserver: (() => void) | undefined;
    class ObservedResize {
      constructor(notify: () => void) {
        notifyObserver = notify;
      }
      observe() {}
      disconnect() {}
    }
    vi.stubGlobal(
      'ResizeObserver',
      resizeSource === 'observer' ? ObservedResize : undefined,
    );
    function MapWithRuler() {
      const [drawing, setDrawing] = useState(false);
      return (
        <MapCanvas
          {...locationMapProps}
          drawing={drawing}
          onDrawingChange={setDrawing}
          onBounds={onBounds}
          onPolygon={onPolygon}
          onViewChange={onViewChange}
        />
      );
    }

    try {
      render(<MapWithRuler />);
      const instance = fit.mock.contexts[0] as L.Map;
      let width = 640;
      Object.defineProperty(instance.getContainer(), 'clientWidth', {
        get: () => width,
      });
      Object.defineProperty(instance.getContainer(), 'clientHeight', {
        value: 500,
      });
      const signalResize = () => {
        if (resizeSource === 'observer') {
          expect(notifyObserver).toBeDefined();
          notifyObserver!();
        } else {
          window.dispatchEvent(new Event('resize'));
        }
      };
      onBounds.mockClear();
      act(() => {
        signalResize();
        vi.advanceTimersByTime(250);
      });
      expect(onBounds).toHaveBeenCalledOnce();
      act(() => instance.setView([55.77, 37.65], 10, { animate: false }));
      const center = instance.getCenter();
      for (const size of [1100, 360]) {
        width = size;
        act(() => {
          signalResize();
          vi.advanceTimersByTime(250);
        });
        expect(instance.getBounds().contains(center)).toBe(true);
        const point = instance.latLngToContainerPoint(center);
        expect(Math.abs(point.x - size / 2)).toBeLessThanOrEqual(1);
        expect(Math.abs(point.y - 250)).toBeLessThanOrEqual(1);
      }

      fireEvent.click(screen.getByRole('button', { name: 'Выделить область' }));
      const area = screen.getByRole('group', { name: 'Рисование области' });
      fireEvent.keyDown(area, { key: 'Enter' });
      fireEvent.keyDown(area, { key: 'ArrowRight', shiftKey: true });
      fireEvent.keyDown(area, { key: 'Enter' });
      fireEvent.keyDown(area, { key: 'ArrowDown', shiftKey: true });
      fireEvent.keyDown(area, { key: 'Enter' });
      width = 460;
      fireEvent.click(
        screen.getByRole('button', { name: 'Применить область' }),
      );
      const bounds = instance.getBounds();
      expect(instance.getSize().x).toBe(460);
      expect(onPolygon).toHaveBeenCalledExactlyOnceWith(
        constrainViewport([
          bounds.getWest(),
          bounds.getSouth(),
          bounds.getEast(),
          bounds.getNorth(),
        ]),
        expect.any(Array),
      );
      onBounds.mockClear();
      onViewChange.mockClear();

      const ruler = screen.getByRole('button', { name: 'Линейка' });
      fireEvent.click(ruler);
      const surface = screen.getByRole('group', {
        name: 'Измерение расстояния',
      });
      width = 400;
      act(() => {
        signalResize();
        vi.advanceTimersByTime(30);
      });
      expect(instance.getSize().x).toBe(400);
      fireEvent.keyDown(surface, { key: 'Escape' });
      expect(document.activeElement).toBe(ruler);
      act(() => vi.advanceTimersByTime(250));
      expect(onViewChange).toHaveBeenCalled();
      expect(onBounds).not.toHaveBeenCalled();

      width = 410;
      act(() => signalResize());
      fireEvent.click(ruler);
      fireEvent.keyDown(
        screen.getByRole('group', {
          name: 'Измерение расстояния',
        }),
        { key: 'Escape' },
      );
      act(() => vi.advanceTimersByTime(250));
      expect(onBounds).not.toHaveBeenCalled();

      width = 420;
      act(() => {
        signalResize();
        instance.panBy([24, 0], { animate: false });
        vi.advanceTimersByTime(250);
      });
      expect(onBounds).toHaveBeenCalledOnce();
    } finally {
      fit.mockRestore();
      vi.useRealTimers();
    }
  },
);

test.each([false, true])(
  'a pending resize does not report the map view after unmounting (OSM tiles: %s)',
  (tilesEnabled) => {
    vi.useFakeTimers();
    const fit = vi.spyOn(L.Map.prototype, 'fitBounds');
    const onViewChange = vi.fn();
    const onBounds = vi.fn();
    try {
      const { unmount } = render(
        <OsmTilesProvider enabled={tilesEnabled}>
          <MapCanvas
            {...locationMapProps}
            onBounds={onBounds}
            onViewChange={onViewChange}
          />
        </OsmTilesProvider>,
      );
      expect(
        screen.queryByRole('link', { name: '© OpenStreetMap contributors' }) !==
          null,
      ).toBe(tilesEnabled);
      const instance = fit.mock.contexts[0] as L.Map;
      const element = instance.getContainer();
      let width = 390;
      Object.defineProperty(element, 'clientWidth', { get: () => width });
      const resize = () =>
        instance.invalidateSize({ pan: false, debounceMoveend: true });

      onViewChange.mockClear();
      onBounds.mockClear();
      act(() => {
        resize();
        vi.advanceTimersByTime(200);
      });
      expect(onViewChange).toHaveBeenCalledOnce();
      expect(onBounds).toHaveBeenCalledOnce();

      width = 380;
      act(() => {
        resize();
        vi.advanceTimersByTime(100);
      });
      expect(onViewChange).toHaveBeenCalledOnce();
      unmount();
      vi.advanceTimersByTime(100);
      expect(onViewChange).toHaveBeenCalledOnce();
      expect(onBounds).toHaveBeenCalledOnce();
    } finally {
      fit.mockRestore();
      vi.useRealTimers();
    }
  },
);

function mockLocation() {
  const getCurrentPosition = vi.fn<Geolocation['getCurrentPosition']>();
  vi.stubGlobal('navigator', { geolocation: { getCurrentPosition } });
  return getCurrentPosition;
}

const devicePosition: GeolocationPosition = {
  coords: {
    latitude: 56.2,
    longitude: 38.2,
    accuracy: 30,
    altitude: null,
    altitudeAccuracy: null,
    heading: null,
    speed: null,
    toJSON: () => ({}),
  },
  timestamp: 0,
  toJSON: () => ({}),
};

test('sidebar hover and focus leave the price readable and only focus recenters', () => {
  const fit = vi.spyOn(L.Map.prototype, 'fitBounds');
  const hasSvg = L.Browser.svg;
  Reflect.set(L.Browser, 'svg', true);
  try {
    const listing = { latitude: 55.751, longitude: 37.612, title: 'Квартира' };
    const onBounds = vi.fn();
    const props = {
      ...locationMapProps,
      onBounds,
      markers: [
        {
          ...listing,
          id: 'flat',
          count: 1,
          minPrice: 10000000,
          listingIds: ['flat'],
        },
      ],
    };
    const { rerender } = render(<MapCanvas {...props} />);
    const map = fit.mock.contexts[0] as L.Map;
    const center = map.getCenter();
    const price = screen.getByRole('button', { name: money(10000000) });
    const checkHalo = () => {
      const halos: L.CircleMarker[] = [];
      map.eachLayer((layer) => {
        if (layer instanceof L.CircleMarker) halos.push(layer);
      });
      expect(halos).toHaveLength(1);
      expect(halos[0]?.getRadius()).toBeGreaterThan(priceMarkerWidth / 2);
      expect(halos[0]?.getPane()).toBe(map.getPanes().overlayPane);
      expect(halos[0]?.options.interactive).toBe(false);
      expect(map.getPanes().markerPane.contains(price)).toBe(true);
    };
    rerender(<MapCanvas {...props} highlighted={listing} />);
    checkHalo();
    expect(map.getCenter().equals(center)).toBe(true);
    rerender(<MapCanvas {...props} focusedListing={listing} />);
    checkHalo();
    expect(map.getCenter().equals([listing.latitude, listing.longitude])).toBe(
      true,
    );
    expect(map.getZoom()).toBeGreaterThanOrEqual(15);
    expect(onBounds).not.toHaveBeenCalled();
  } finally {
    fit.mockRestore();
    Reflect.set(L.Browser, 'svg', hasSvg);
  }
});

test('a late device position keeps a newer listing focus and an explicit retry can recenter', () => {
  const locate = mockLocation();
  const fit = vi.spyOn(L.Map.prototype, 'fitBounds');
  const hasSvg = L.Browser.svg;
  Reflect.set(L.Browser, 'svg', true);
  try {
    const onBounds = vi.fn();
    const props = { ...locationMapProps, onBounds };
    const { rerender } = render(<MapCanvas {...props} />);
    const instance = fit.mock.contexts[0] as L.Map;
    const button = screen.getByRole<HTMLButtonElement>('button', {
      name: 'Моё местоположение',
    });
    fireEvent.click(button);
    const listing = {
      title: 'Выбранное объявление',
      latitude: 55.751,
      longitude: 37.612,
    };
    rerender(<MapCanvas {...props} focusedListing={listing} />);
    const listingPoint = L.latLng(listing.latitude, listing.longitude);
    expect(instance.getCenter().equals(listingPoint)).toBe(true);

    act(() => locate.mock.calls[0]![0](devicePosition));
    expect(instance.getCenter().equals(listingPoint)).toBe(true);
    expect(onBounds).not.toHaveBeenCalled();
    const devicePoint = L.latLng(56.2, 38.2);
    const deviceMarkers: L.CircleMarker[] = [];
    instance.eachLayer((layer) => {
      if (
        layer instanceof L.CircleMarker &&
        layer.getLatLng().equals(devicePoint)
      )
        deviceMarkers.push(layer);
    });
    expect(deviceMarkers).toHaveLength(1);

    fireEvent.click(button);
    act(() => locate.mock.calls[1]![0](devicePosition));
    expect(instance.getCenter().equals(devicePoint)).toBe(true);
  } finally {
    fit.mockRestore();
    Reflect.set(L.Browser, 'svg', hasSvg);
  }
});

test('selecting a price marker protects the results from a late device position', () => {
  const locate = mockLocation();
  const onBounds = vi.fn();
  const onSelect = vi.fn();
  const hasSvg = L.Browser.svg;
  Reflect.set(L.Browser, 'svg', true);
  try {
    render(
      <MapCanvas
        {...locationMapProps}
        markers={[
          {
            id: 'flat',
            count: 1,
            latitude: 55.75,
            longitude: 37.61,
            minPrice: 50000,
            listingIds: ['flat'],
          },
        ]}
        onBounds={onBounds}
        onSelect={onSelect}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Моё местоположение' }));
    fireEvent.click(screen.getByRole('button', { name: money(50000) }));
    expect(onSelect).toHaveBeenCalledExactlyOnceWith(['flat']);
    act(() => locate.mock.calls[0]![0](devicePosition));
    expect(onBounds).not.toHaveBeenCalled();
  } finally {
    Reflect.set(L.Browser, 'svg', hasSvg);
  }
});

test.each([
  [1, /разрешите доступ к местоположению/i],
  [2, /местоположение устройства недоступно/i],
  [3, /не успели определить местоположение/i],
])(
  'geolocation error %i displays its own message and allows a retry',
  (code, message) => {
    const locate = mockLocation();
    render(<MapCanvas {...locationMapProps} />);
    const button = screen.getByRole<HTMLButtonElement>('button', {
      name: 'Моё местоположение',
    });
    fireEvent.click(button);
    act(() =>
      locate.mock.calls[0]![1]?.({
        code,
        message: '',
        PERMISSION_DENIED: 1,
        POSITION_UNAVAILABLE: 2,
        TIMEOUT: 3,
      }),
    );
    expect(screen.getByText(message).getAttribute('role')).toBe('status');
    expect(button.disabled).toBe(false);
    fireEvent.click(button);
    expect(locate).toHaveBeenCalledTimes(2);
  },
);

test('a request in progress shows status and ignores duplicate clicks', () => {
  const locate = mockLocation();
  render(<MapCanvas {...locationMapProps} />);
  const button = screen.getByRole<HTMLButtonElement>('button', {
    name: 'Моё местоположение',
  });
  fireEvent.click(button);
  expect(button.disabled).toBe(true);
  expect(
    screen.getByText(/определяем местоположение/i).getAttribute('role'),
  ).toBe('status');
  fireEvent.click(button);
  expect(locate).toHaveBeenCalledTimes(1);
});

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
            minPrice: 50000,
            listingIds: ['flat'],
          },
        ]}
        onBounds={vi.fn()}
        onSelect={onSelect}
      />,
    );
    const marker = screen.getByRole('button', { name: money(50000) });
    expect(marker.getAttribute('data-count')).toBe('1');
    expect(marker.querySelector('span')?.textContent).toBe(money(50000));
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

test('cluster price has a separate count and a full accessible amount', () => {
  const minPrice = 98_765_432_100;
  const onSelect = vi.fn();
  render(
    <MapCanvas
      bounds={[37.598, 55.742, 37.712, 55.808]}
      initialView={{
        center: [55.75, 37.61],
        zoom: 15,
        bounds: [37.598, 55.742, 37.712, 55.808],
      }}
      markers={[
        {
          id: 'cluster',
          count: 12,
          latitude: 55.75,
          longitude: 37.61,
          minPrice,
          listingIds: ['first', 'second'],
        },
      ]}
      onBounds={vi.fn()}
      onSelect={onSelect}
    />,
  );
  const marker = screen.getByRole('button', {
    name: 'Объектов: 12. Цена от ' + money(minPrice),
  });
  expect(marker.getAttribute('data-count')).toBe('12');
  const amount = screen.getByText(/млрд/);
  const count = screen.getByText('12');
  expect(marker.contains(amount)).toBe(true);
  expect(marker.contains(count)).toBe(true);
  expect(amount.contains(count)).toBe(false);
  fireEvent.keyDown(marker, { key: ' ', keyCode: 32 });
  expect(onSelect).toHaveBeenCalledExactlyOnceWith(['first', 'second']);
});

test('search loads standard OSM tiles even when the legacy provider is enabled', async () => {
  const { container } = render(
    <PublicYandexTiles enabled>
      <MapCanvas
        bounds={[37.598, 55.742, 37.712, 55.808]}
        initialView={{
          center: [55.751, 37.612],
          zoom: 14,
          bounds: [37.598, 55.742, 37.712, 55.808],
        }}
        markers={[]}
        onBounds={vi.fn()}
        onSelect={vi.fn()}
      />
    </PublicYandexTiles>,
  );
  const tile = await waitFor(() => {
    const image = container.querySelector<HTMLImageElement>('.leaflet-tile');
    expect(image).not.toBeNull();
    return new URL(image!.src);
  });
  expect(tile.origin).toBe('https://tile.openstreetmap.org');
  expect(tile.pathname).toMatch(/^\/\d+\/\d+\/\d+\.png$/);
  expect(tile.search).toBe('');
  expect(
    container.querySelector<HTMLImageElement>('img.leaflet-tile')
      ?.referrerPolicy,
  ).toBe('strict-origin-when-cross-origin');
  const link = screen.getByRole('link', {
    name: '© OpenStreetMap contributors',
  });
  expect(link.getAttribute('href')).toBe(
    'https://www.openstreetmap.org/copyright',
  );
  expect(link.closest('details, [inert], [hidden]')).toBeNull();
  expect(container.querySelector('img[src*="/api/maps/yandex/"]')).toBeNull();
  expect(screen.queryByRole('link', { name: 'Яндекс Карты' })).toBeNull();
});

test('the OSM licence remains accessible while drawing', () => {
  render(<MapCanvas {...locationMapProps} drawing onDrawingChange={vi.fn()} />);
  const credit = screen.getByRole('link', {
    name: '© OpenStreetMap contributors',
  });
  expect(credit.closest('[inert], [hidden], details')).toBeNull();
  expect(credit.getAttribute('href')).toBe(
    'https://www.openstreetmap.org/copyright',
  );
});

test('failed tiles can be retried and the same search can be opened as a list', () => {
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
    tile.src = 'https://tile.openstreetmap.org/4/8/6.png';
    document.querySelector('.leaflet-container')!.append(tile);
    const retry = vi.spyOn(tile, 'setAttribute');
    act(() => {
      overlay.fire('loading');
    });
    expect(screen.getByText('Загружаем подложку карты…')).toBeTruthy();
    act(() => {
      overlay.fire('tileerror', { tile });
      overlay.fire('load');
    });
    expect(screen.getByText('Не удалось загрузить карту.')).toBeTruthy();
    expect(screen.queryByText('Загружаем подложку карты…')).toBeNull();
    fireEvent.click(
      screen.getByRole('button', { name: 'Загрузить карту ещё раз' }),
    );
    expect(retry).toHaveBeenCalledExactlyOnceWith('src', tile.src);
    expect(redraw).not.toHaveBeenCalled();
    fireEvent.click(
      screen.getByRole('button', { name: 'Показать объявления списком' }),
    );
    expect(onShowList).toHaveBeenCalledOnce();
    act(() => {
      overlay.fire('tileload', { tile });
      overlay.fire('load');
    });
    expect(screen.queryByText('Не удалось загрузить карту.')).toBeNull();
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

test('OSM partial failure keeps good tiles and retries the missing image only on click', () => {
  const add = vi.spyOn(L.TileLayer.prototype, 'addTo');
  const redraw = vi.spyOn(L.TileLayer.prototype, 'redraw');
  try {
    const { container } = render(
      <PublicYandexTiles enabled>
        <MapCanvas {...locationMapProps} onShowList={vi.fn()} />
      </PublicYandexTiles>,
    );
    const layer = add.mock.contexts[0] as L.TileLayer;
    const good = document.createElement('img'),
      bad = document.createElement('img');
    good.src = 'https://tile.openstreetmap.org/4/8/5.png';
    bad.src = 'https://tile.openstreetmap.org/4/8/6.png';
    container.append(good, bad);
    const originalUrl = bad.src;
    const clearFailed = vi.spyOn(bad, 'removeAttribute'),
      clearGood = vi.spyOn(good, 'removeAttribute'),
      loaded = vi.spyOn(good, 'setAttribute'),
      retry = vi.spyOn(bad, 'setAttribute');
    act(() => {
      layer.fire('tileerror', { tile: bad });
      layer.fire('tileload', { tile: good });
      layer.fire('load');
    });
    expect(screen.getByText('Часть карты не загрузилась.')).toBeTruthy();
    expect(retry).not.toHaveBeenCalled();
    const button = screen.getByRole('button', {
      name: 'Загрузить карту ещё раз',
    });
    fireEvent.click(button);
    fireEvent.click(button);
    expect(clearFailed).toHaveBeenCalledExactlyOnceWith('src');
    expect(clearFailed).toHaveBeenCalledBefore(retry);
    expect(clearGood).not.toHaveBeenCalled();
    expect(retry).toHaveBeenCalledExactlyOnceWith('src', originalUrl);
    expect(loaded).not.toHaveBeenCalled();
    expect(redraw).not.toHaveBeenCalled();
    act(() => {
      layer.fire('tileerror', { tile: bad });
      layer.fire('load');
    });
    expect(retry).toHaveBeenCalledTimes(1);
    fireEvent.click(button);
    expect(retry).toHaveBeenCalledTimes(2);
    act(() => {
      layer.fire('tileload', { tile: bad });
      layer.fire('load');
    });
    expect(screen.queryByText('Часть карты не загрузилась.')).toBeNull();
    act(() => {
      layer.fire('tileerror', { tile: bad });
      layer.fire('tileunload', { tile: bad });
    });
    expect(screen.queryByText('Часть карты не загрузилась.')).toBeNull();
  } finally {
    add.mockRestore();
    redraw.mockRestore();
  }
});

test('zooming away during a tile retry releases the next retry without tileunload', () => {
  const add = vi.spyOn(L.TileLayer.prototype, 'addTo');
  try {
    const { container } = render(
      <PublicYandexTiles enabled>
        <MapCanvas {...locationMapProps} onShowList={vi.fn()} />
      </PublicYandexTiles>,
    );
    const layer = add.mock.contexts[0] as L.TileLayer;
    const first = document.createElement('img'),
      next = document.createElement('img');
    first.src = 'https://tile.openstreetmap.org/4/8/6.png';
    next.src = 'https://tile.openstreetmap.org/5/16/12.png';
    container.append(first, next);
    const retry = { name: 'Загрузить карту ещё раз' };
    act(() => {
      layer.fire('tileerror', { tile: first });
    });
    const button = screen.getByRole('button', retry) as HTMLButtonElement;
    fireEvent.click(button);
    expect(button.disabled).toBe(true);
    first.remove();
    act(() => {
      layer.fire('tileabort', { tile: first });
    });
    expect(screen.queryByRole('button', retry)).toBeNull();
    act(() => {
      layer.fire('tileerror', { tile: next });
    });
    const reload = vi.spyOn(next, 'setAttribute');
    fireEvent.click(screen.getByRole('button', retry));
    expect(reload).toHaveBeenCalledExactlyOnceWith('src', next.src);
    act(() => {
      layer.fire('tileload', { tile: next });
    });
    expect(screen.queryByRole('button', retry)).toBeNull();
  } finally {
    add.mockRestore();
  }
});
