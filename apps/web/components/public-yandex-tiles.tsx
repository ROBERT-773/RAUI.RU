'use client';

import { createContext, useContext, type ReactNode } from 'react';
import { publicYandexTilePath } from '../lib/public-yandex-map';

const YandexTiles = createContext(false);

export function PublicYandexTiles({
  enabled,
  children,
}: {
  enabled: boolean;
  children: ReactNode;
}) {
  return (
    <YandexTiles.Provider value={enabled}>{children}</YandexTiles.Provider>
  );
}

export function usePublicYandexTiles() {
  return useContext(YandexTiles) ? publicYandexTilePath : undefined;
}
