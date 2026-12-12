import { afterEach, expect, test, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import MetroStationDiagram from './metro-station-diagram';
import catalogue from '../lib/metro-stations.json';
import geometry from '../lib/metro-diagram-points.json';

afterEach(cleanup);

test('every station shown on the schematic has projected coordinates on its own line', () => {
  for (const city of ['moscow', 'saint_petersburg'] as const) {
    const coords: Record<string, Record<string, number[]>> = geometry[city];
    for (const line of catalogue[city]) {
      for (const name of line.stations) {
        expect(coords[line.id]?.[name]).toEqual([
          expect.any(Number),
          expect.any(Number),
        ]);
      }
    }
  }
});

test('tapping and keyboard selection use canonical names, with one tab stop per diagram', () => {
  const toggle = vi.fn();
  const { container, rerender } = render(
    <MetroStationDiagram regionCode="moscow" selected={[]} onToggle={toggle} />,
  );
  const button = screen.getByRole('button', { name: 'Сокол, Замоскворецкая' });
  fireEvent.click(button);
  expect(toggle).toHaveBeenLastCalledWith('Сокол', '#4FB04F');
  rerender(
    <MetroStationDiagram
      regionCode="moscow"
      selected={['Сокол']}
      onToggle={toggle}
    />,
  );
  expect(button.getAttribute('aria-pressed')).toBe('true');
  expect(container.querySelectorAll('svg [tabindex="0"]')).toHaveLength(1);
  fireEvent.keyDown(button, { key: 'ArrowRight' });
  const next = document.activeElement;
  expect(next?.hasAttribute('data-stop')).toBe(true);
  expect(next).not.toBe(button);
  if (next) fireEvent.keyDown(next, { key: ' ' });
  expect(toggle).toHaveBeenCalledTimes(2);
});

test('prioritizes station hit targets where a neighboring label overlaps', () => {
  const toggle = vi.fn();
  render(
    <MetroStationDiagram
      regionCode="moscow"
      selected={['Маяковская']}
      onToggle={toggle}
    />,
  );
  fireEvent.change(screen.getByRole('combobox', { name: 'Линия метро' }), {
    target: { value: '2' },
  });
  const label = screen.getByText('Маяковская', { selector: 'text' });
  const stop = screen.getByRole('button', { name: 'Тверская, Замоскворецкая' });
  expect(
    label.compareDocumentPosition(stop) & Node.DOCUMENT_POSITION_FOLLOWING,
  ).toBeTruthy();
  fireEvent.click(label);
  expect(toggle).toHaveBeenLastCalledWith('Маяковская', '#4FB04F');
});

test('opens with the full diagram and restores it after zooming or switching lines', () => {
  render(
    <MetroStationDiagram
      regionCode="moscow"
      selected={['Сокол']}
      onToggle={vi.fn()}
    />,
  );
  const diagram = screen.getByRole('group', { name: 'Схема метро Москвы' });
  const zoomIn = screen.getByRole('button', { name: 'Увеличить схему' });
  const fit = screen.getByRole<HTMLButtonElement>('button', {
    name: 'Показать всю схему',
  });
  const line = screen.getByRole('combobox', { name: 'Линия метро' });

  expect(diagram.getAttribute('width')).toBe('100%');
  expect(diagram.getAttribute('height')).toBe('100%');
  expect(fit.disabled).toBe(true);

  fireEvent.click(zoomIn);
  expect(Number(diagram.getAttribute('width'))).toBeGreaterThan(0);
  expect(fit.disabled).toBe(false);
  fireEvent.click(fit);
  expect(diagram.getAttribute('width')).toBe('100%');

  fireEvent.click(zoomIn);
  fireEvent.change(line, { target: { value: '2' } });
  expect(diagram.getAttribute('height')).toBe('100%');
  expect(
    screen
      .getByRole('button', { name: 'Сокол, Замоскворецкая' })
      .getAttribute('aria-pressed'),
  ).toBe('true');
});

test('draws a wider arrangement on desktop with the same stops and lines', () => {
  const width = vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get');
  const height = vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get');
  try {
    function measure(x: number, y: number) {
      width.mockReturnValue(x);
      height.mockReturnValue(y);
      const { unmount } = render(
        <MetroStationDiagram
          regionCode="moscow"
          selected={[]}
          onToggle={vi.fn()}
        />,
      );
      const diagram = screen.getByRole('group', { name: 'Схема метро Москвы' });
      const bounds =
        diagram.getAttribute('viewBox')?.split(' ').map(Number) ?? [];
      const stops = Array.from(
        diagram.querySelectorAll('[data-stop]'),
        (stop) => stop.getAttribute('data-stop'),
      );
      const colors = Array.from(
        diagram.querySelectorAll(':scope > path'),
        (line) => line.getAttribute('stroke'),
      );
      unmount();
      return { bounds, stops, colors };
    }

    const mobile = measure(360, 600);
    const desktop = measure(1200, 550);
    expect(mobile.bounds[2]).toBeLessThan(mobile.bounds[3]!);
    expect(desktop.bounds[2]).toBeGreaterThan(mobile.bounds[2]!);
    expect(desktop.stops).toEqual(mobile.stops);
    expect(desktop.colors).toEqual(mobile.colors);
  } finally {
    width.mockRestore();
    height.mockRestore();
  }
});
