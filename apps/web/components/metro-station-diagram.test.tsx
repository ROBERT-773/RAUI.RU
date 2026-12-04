import { afterEach, expect, test, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import MetroStationDiagram from './metro-station-diagram';
import catalogue from '../lib/metro-stations.json';
import geometry from '../lib/metro-diagram-points.json';

afterEach(cleanup);

test('every searchable station has projected coordinates on its own line', () => {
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
  expect(toggle).toHaveBeenLastCalledWith('Сокол');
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
