import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react';
import type { SearchDefinition } from '@raui/types/product';
import type { ReactNode } from 'react';
import HomeMetroSearch from './home-metro-search';

vi.mock('./metro-station-diagram', () => ({
  default: ({
    sidebar,
    searchControls,
  }: {
    sidebar: ReactNode;
    searchControls: ReactNode;
  }) => (
    <>
      {searchControls}
      {sidebar}
    </>
  ),
}));

beforeEach(() => {
  Object.defineProperties(HTMLDialogElement.prototype, {
    showModal: {
      configurable: true,
      value(this: HTMLDialogElement) {
        this.open = true;
      },
    },
    close: {
      configurable: true,
      value(this: HTMLDialogElement) {
        this.open = false;
      },
    },
  });
});

afterEach(() => {
  cleanup();
  Reflect.deleteProperty(HTMLDialogElement.prototype, 'showModal');
  Reflect.deleteProperty(HTMLDialogElement.prototype, 'close');
});

function open(definition: SearchDefinition) {
  const onApply = vi.fn<(definition: SearchDefinition) => void>();
  render(
    <HomeMetroSearch
      definition={definition}
      regionCode={definition.regionCode}
      onApply={onApply}
    />,
  );
  fireEvent.click(screen.getByRole('button', { name: 'По метро' }));
  return {
    dialog: within(screen.getByRole('dialog', { name: 'Поиск по метро' })),
    onApply,
  };
}

test('selects a real MCD station and subway station without changing their URL names', () => {
  const { dialog, onApply } = open({ regionCode: 'moscow' });
  const input = dialog.getByRole('searchbox', { name: 'Найти станцию' });
  fireEvent.change(input, { target: { value: 'Долгопрудная' } });
  fireEvent.click(dialog.getByRole('button', { name: 'Долгопрудная · МЦД-1' }));
  const railChip = dialog.getByRole('button', {
    name: 'Убрать станцию «Долгопрудная»',
  });
  expect(railChip.style.getPropertyValue('--chip-line')).toBe('#F5A528');
  fireEvent.change(input, { target: { value: 'Тверская' } });
  fireEvent.click(
    dialog.getByRole('button', { name: 'Тверская · Замоскворецкая' }),
  );
  fireEvent.click(dialog.getByRole('button', { name: 'Применить' }));
  expect(onApply).toHaveBeenCalledWith(
    expect.objectContaining({
      regionCode: 'moscow',
      metroStations: ['Долгопрудная', 'Тверская'],
    }),
  );
});

const walking = { min: 2, max: 10 };
const transit = { min: 3, max: 15 };
const saved = {
  regionCode: 'moscow_oblast',
  metroStations: ['Долгопрудная'],
  attributes: {
    metro_walk_minutes: walking,
    metro_transit_minutes: transit,
    rooms: { min: 2 },
  },
};

test('restores a colored MCD chip and preserves both URL ranges unless the route choice changes', () => {
  const { dialog, onApply } = open(saved);
  expect(
    dialog
      .getByRole('button', { name: 'Убрать станцию «Долгопрудная»' })
      .style.getPropertyValue('--chip-line'),
  ).toBe('#F5A528');
  expect(
    dialog.getByRole('spinbutton', { name: 'Пешком до метро, не более (мин)' }),
  ).toHaveProperty('value', '10');
  fireEvent.click(dialog.getByRole('button', { name: 'Применить' }));
  expect(onApply).toHaveBeenCalledWith(expect.objectContaining(saved));
});

test('switches to one empty transit field and submits only the newly entered time', () => {
  const { dialog, onApply } = open(saved);
  fireEvent.change(
    dialog.getByRole('combobox', { name: 'Как добраться до метро' }),
    { target: { value: 'transit' } },
  );
  const minutes = dialog.getByRole('spinbutton', {
    name: 'До метро на транспорте, не более (мин)',
  });
  expect(minutes).toHaveProperty('value', '');
  expect(dialog.getAllByRole('spinbutton')).toHaveLength(1);
  fireEvent.change(minutes, { target: { value: '18' } });
  fireEvent.click(dialog.getByRole('button', { name: 'Применить' }));
  expect(onApply.mock.calls[0]?.[0]).toMatchObject({
    regionCode: 'moscow_oblast',
    metroStations: ['Долгопрудная'],
  });
  expect(onApply.mock.calls[0]?.[0].attributes).toEqual({
    metro_transit_minutes: { max: 18 },
    rooms: { min: 2 },
  });
});
