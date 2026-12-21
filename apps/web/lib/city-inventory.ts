import 'server-only';
import type { SearchPage } from '@raui/types/product';
import {
  dolgoprudnyCatalogDefinition,
  isDolgoprudnyRental,
} from './region-catalog';
import { searchCatalog } from './server';

// Reuse the current search where possible. Only check another page when the
// current results are incomplete or no search was requested (the two sitemaps).
export async function hasDolgoprudnyRentals(
  page?: SearchPage | null,
  signal = AbortSignal.timeout(1500),
) {
  if (page !== undefined) {
    if (!Array.isArray(page?.items)) return false;
    if (page.items.some(isDolgoprudnyRental)) return true;
    if (!page.cursor) return false;
  }
  const inventory = await searchCatalog(
    dolgoprudnyCatalogDefinition(1, 'long_rent'),
    false,
    signal,
  );
  return (
    Array.isArray(inventory?.items) && inventory.items.some(isDolgoprudnyRental)
  );
}
