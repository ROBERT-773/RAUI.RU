'use client';

import type { TileLayerOptions } from 'leaflet';
import { createContext, useContext, type ReactNode } from 'react';
import styles from './osm-tiles.module.css';

const OsmTilesEnabled = createContext(true);

export function OsmTilesProvider({
  enabled,
  children,
}: {
  enabled: boolean;
  children: ReactNode;
}) {
  return (
    <OsmTilesEnabled.Provider value={enabled}>
      {children}
    </OsmTilesEnabled.Provider>
  );
}

export function useOsmTileUrl() {
  return useContext(OsmTilesEnabled)
    ? 'https://tile.openstreetmap.org/{z}/{x}/{y}.png'
    : undefined;
}

// Use the browser's HTTP cache and send the page origin, without search or account details.
export const osmTileOptions: TileLayerOptions = {
  maxZoom: 19,
  updateWhenIdle: true,
  keepBuffer: 1,
  referrerPolicy: 'strict-origin-when-cross-origin',
};

export function OsmAttribution() {
  return (
    <a
      className={styles.credit}
      href="https://www.openstreetmap.org/copyright"
      target="_blank"
      rel="noopener noreferrer"
    >
      © OpenStreetMap contributors
    </a>
  );
}
