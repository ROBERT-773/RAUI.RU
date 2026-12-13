import { expect, test } from 'vitest';
import { nearbyListingStations, nearbyMetroStations } from './nearby-metro';

test('orders nearby metro and MCD around the listing coordinates', () => {
  expect(
    nearbyListingStations(55.93738755, 37.5052363).map(({ name, line }) => [
      name,
      line,
    ]),
  ).toEqual([
    ['Долгопрудная', 'МЦД-1'],
    ['Физтех', 'Люблинско-Дмитровская'],
    ['Лианозово', 'Люблинско-Дмитровская'],
  ]);
  expect(
    nearbyListingStations(55.953419, 37.511143).map(({ name }) => name),
  ).toEqual(['Водники', 'Физтех']);
});

test('finds Lobnya at its station rather than its old location', () => {
  expect(nearbyListingStations(56.013512, 37.484861)).toEqual([
    expect.objectContaining({ name: 'Лобня', line: 'МЦД-1' }),
  ]);
  expect(nearbyListingStations(56.0048, 37.29057)).toEqual([]);
});

test('preserves both lines when the nearest metro and MCD share a name', () => {
  expect(
    nearbyListingStations(55.897316, 37.553261)
      .filter(({ name }) => name === 'Лианозово')
      .map(({ line }) => line),
  ).toEqual(['МЦД-1', 'Люблинско-Дмитровская']);
});

test('caps automatic rows without shrinking suggestions for the listing form', () => {
  expect(nearbyListingStations(55.7296, 37.5669)).toHaveLength(3);
  expect(nearbyMetroStations(55.7296, 37.5669)).toHaveLength(12);
});

test('only suggests stations when there are valid coordinates near rail', () => {
  expect(nearbyListingStations(undefined, 37.5669)).toEqual([]);
  expect(nearbyListingStations(NaN, 37.5669)).toEqual([]);
  expect(nearbyListingStations(55.74, 39.12)).toEqual([]);
  expect(nearbyListingStations(59.966389, 30.311293)[0]).toMatchObject({
    name: 'Петроградская',
    color: '#0078C9',
  });
});
