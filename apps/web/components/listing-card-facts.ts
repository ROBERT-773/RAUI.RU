import type { CabinetListingRow } from './cabinet-listings-table';

function area(value: string | null | undefined) {
  const size = Number(value);
  return size > 0 && Number.isFinite(size)
    ? size.toLocaleString('ru-RU') + ' м²'
    : '';
}

export function listingFacts(row: CabinetListingRow) {
  const deal =
    row.dealType === 'sale'
      ? 'Продажа'
      : row.dealType === 'long_rent' || row.dealType === 'short_rent'
        ? 'Аренда'
        : '';
  const rooms =
    row.rooms === '0' || row.rooms === 'studio' ? 'Студия' : (row.rooms ?? '');
  const floor = row.floor
    ? 'Этаж: ' + row.floor + (Number(row.floors) > 0 ? '/' + row.floors : '')
    : '';
  return {
    deal,
    rooms,
    floor,
    total: area(row.area),
    living: area(row.living_area),
  };
}
