import { fireEvent, render, screen } from '@testing-library/react';
import L from 'leaflet';
import { expect, test, vi } from 'vitest';
import MapAreaTool from './map-area-tool';

test.each(['ruler', 'area'] as const)(
  'rejects a point outside the projected map in %s and accepts the next valid point',
  (mode) => {
    const node = document.createElement('div');
    Object.defineProperties(node, {
      clientHeight: { value: 320 },
      clientWidth: { value: 320 },
    });
    const map = L.map(node, {
      zoomControl: false,
      attributionControl: false,
    }).setView([80, 0], 1);
    const onApply = vi.fn();
    const view = render(
      <MapAreaTool
        map={map}
        mode={mode}
        onCancel={vi.fn()}
        onApply={onApply}
      />,
    );
    try {
      const surface = screen.getByRole('group');
      const key = (key: string) =>
        fireEvent.keyDown(surface, { key, shiftKey: true });
      const count = (n: number) => {
        if (mode === 'ruler')
          expect(screen.getByRole('status').textContent).toContain(
            'Точек: ' + n,
          );
        else
          expect(surface.querySelectorAll('circle:not([class])')).toHaveLength(
            n,
          );
      };
      for (let i = 0; i < 4; i++) key('ArrowUp');
      key('Enter');
      expect(screen.getByRole('alert').textContent).toContain(
        'за границей карты',
      );
      const instruction = document.getElementById(
        surface.getAttribute('aria-describedby')!,
      );
      expect(instruction?.textContent).toBe(
        screen.getByRole('alert').textContent,
      );
      count(0);
      for (let i = 0; i < 4; i++) key('ArrowDown');
      key('Enter');
      expect(screen.queryByRole('alert')).toBeNull();
      expect(instruction?.textContent).toContain('Enter — точка');
      count(1);
      expect(onApply).not.toHaveBeenCalled();
    } finally {
      view.unmount();
      map.remove();
    }
  },
);
