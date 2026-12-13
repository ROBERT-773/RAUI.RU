import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, expect, test, vi } from 'vitest';
import { PublicYandexTiles, usePublicYandexTiles } from './public-yandex-tiles';

afterEach(() => {
  vi.unstubAllEnvs();
});

function TileTemplate() {
  return <output>{usePublicYandexTiles()}</output>;
}

test('the public map renders only a same-origin template, regardless of the runtime tile key', () => {
  vi.stubEnv('YANDEX_MAPS_TILE_KEY', 'private-runtime-tile-key');
  const markup = renderToStaticMarkup(
    <PublicYandexTiles enabled>
      <TileTemplate />
    </PublicYandexTiles>,
  );
  expect(markup).toContain('/api/maps/yandex/{z}/{x}/{y}');
  expect(markup).not.toContain('private-runtime-tile-key');
  expect(markup).not.toContain('tiles.api-maps.yandex.ru');
});
