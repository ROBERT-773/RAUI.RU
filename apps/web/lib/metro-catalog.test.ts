import { expect, test } from 'vitest';
import { metroStationColor, metroSuggestions } from './metro-catalog';

test('finds an MCD station from the rail data and retains its canonical search name and line color', () => {
  const expected = {
    id: 'moscow:mcd-1:Долгопрудная',
    name: 'Долгопрудная',
    line: 'МЦД-1',
    color: '#F5A528',
  };
  expect(metroSuggestions('moscow', 'Москва', 'долгопруд')).toEqual([
    { ...expected, regionCode: 'moscow' },
  ]);
  expect(
    metroSuggestions('moscow_oblast', 'Долгопрудный', 'долгопруд'),
  ).toEqual([{ ...expected, regionCode: 'moscow_oblast' }]);
  expect(metroStationColor('moscow_oblast', 'Долгопрудная')).toBe(
    expected.color,
  );
  expect(metroSuggestions('saint_petersburg', undefined, 'долгопруд')).toEqual(
    [],
  );
});

test('keeps the existing subway identifiers and line colors', () => {
  expect(metroSuggestions('moscow', undefined, 'Тверская')).toEqual([
    {
      id: 'moscow:2:Тверская',
      regionCode: 'moscow',
      name: 'Тверская',
      line: 'Замоскворецкая',
      color: '#4FB04F',
    },
  ]);
  expect(metroStationColor('moscow', 'Тверская')).toBe('#4FB04F');
});
