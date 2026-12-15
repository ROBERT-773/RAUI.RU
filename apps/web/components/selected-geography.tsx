'use client';
import { useSyncExternalStore } from 'react';
import {
  readRegionPreference,
  readLocalityPreference,
  subscribeRegion,
} from '../lib/region-preference';
import { regionHref, type RegionOption } from '../lib/region-route';

export function SelectedGeography({
  regions,
  preferred,
}: {
  regions: RegionOption[];
  preferred: string;
}) {
  const saved = useSyncExternalStore(
    subscribeRegion,
    readRegionPreference,
    () => null,
  );
  const locality = useSyncExternalStore(
    subscribeRegion,
    readLocalityPreference,
    () => '',
  );
  const region = regions.find((item) => item.code === (saved ?? preferred));
  const label = region
    ? [locality, region.name].filter(Boolean).join(', ')
    : 'Вся Россия';
  return (
    <a href={regionHref({ code: region?.code ?? '', locality })}>
      Объявления · {label}
    </a>
  );
}
