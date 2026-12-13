export const listingMetroSlots = [
  'metro',
  'additional_metro',
  'metro_3',
  'metro_4',
] as const;

export type ListingMetroSlot = (typeof listingMetroSlots)[number];

export const metroAttributeCodes: readonly string[] = listingMetroSlots.flatMap(
  (slot) => [slot, `${slot}_walk_minutes`, `${slot}_transit_minutes`],
);
