'use client';

import type { PointerEvent, ReactNode } from 'react';
function clearPress(event: PointerEvent<HTMLDivElement>) {
  event.currentTarget
    .querySelector('a[data-pressed]')
    ?.removeAttribute('data-pressed');
}
export default function HomePropertySearch({
  regionCode,
  children,
}: {
  regionCode?: string | undefined;
  children?: ReactNode;
}) {
  const formId = 'home-location-search';
  return (
    <div className="home-search-panel">
      <form
        id={formId}
        action="/search"
        method="get"
        className="home-search"
        role="search"
        aria-label="Поиск недвижимости"
      >
        {regionCode && <input name="region" type="hidden" value={regionCode} />}
        <span className="home-search-icon" aria-hidden="true" />
        <input
          name="q"
          type="search"
          aria-label="Город, ЖК, район, метро или адрес"
          placeholder="Город, ЖК, район, метро или адрес"
          maxLength={200}
        />
        <button
          type="submit"
          className="primary home-search-submit"
          aria-label="Найти"
        >
          Найти
        </button>
      </form>
      <nav className="home-shortcuts" aria-label="Быстрый поиск недвижимости">
        <div
          className="home-deal-links"
          onPointerDown={(event) => {
            if (
              event.pointerType === 'touch' &&
              event.target instanceof HTMLAnchorElement
            )
              event.target.dataset.pressed = 'true';
          }}
          onPointerUp={clearPress}
          onPointerCancel={clearPress}
          onPointerLeave={clearPress}
        >
          {children}
        </div>
        <button
          className="home-map-action"
          form={formId}
          type="submit"
          name="mode"
          value="map"
        >
          <span className="home-map-pin" aria-hidden="true" />
          На карте
        </button>
      </nav>
    </div>
  );
}
