export type MapCoordinates = [latitude: number, longitude: number];
type Region = { code: string; name: string };
type AddressComponent = { kind: string; name: string };
type GeocodeResult = {
  geometry: { getCoordinates(): MapCoordinates } | null;
  properties: { get(key: string): unknown };
  getAddressLine(): string;
  getCountryCode(): string | null;
  getLocalities(): string[];
};
type MapEvents = {
  add(
    name: 'click' | 'dragend',
    callback: (event: { get(key: string): MapCoordinates }) => void,
  ): void;
};

export type AddressMap = {
  getCenter(): MapCoordinates;
  setCenter(
    center: MapCoordinates,
    zoom: number,
    options: { duration: number },
  ): void;
  container: { fitToViewport(): void };
  destroy(): void;
  events: MapEvents;
  geoObjects: { add(placemark: AddressPlacemark): void };
};

export type AddressPlacemark = {
  geometry: {
    getCoordinates(): MapCoordinates;
    setCoordinates(coords: MapCoordinates): void;
  };
  options: {
    set(name: 'opacity' | 'draggable', value: number | boolean): void;
  };
  events: MapEvents;
};

type AddressMaps = {
  ready(onReady: () => void, onError: (reason: unknown) => void): void;
  Map: new (
    element: HTMLElement,
    state: {
      center: MapCoordinates;
      zoom: number;
      controls: string[];
      behaviors: string[];
    },
    options: { autoFitToViewport: 'none' },
  ) => AddressMap;
  Placemark: new (
    center: MapCoordinates,
    properties: Record<string, never>,
    options: { preset: string; draggable: boolean; opacity: number },
  ) => AddressPlacemark;
  geocode(
    query: string | MapCoordinates,
    options: { results: number; kind?: 'house' },
  ): PromiseLike<{
    geoObjects: { getLength(): number; get(index: number): GeocodeResult };
  }>;
};

declare global {
  interface Window {
    rauiAddressMaps?: AddressMaps;
  }
}

let pendingSdk: Promise<AddressMaps> | undefined;

export function loadYandexAddressMaps(apiKey: string): Promise<AddressMaps> {
  if (!apiKey)
    return Promise.reject(new Error('Yandex Maps is not configured'));
  if (pendingSdk) return pendingSdk;
  const url = new URL('https://api-maps.yandex.ru/2.1/');
  url.search = new URLSearchParams({
    apikey: apiKey,
    lang: 'ru_RU',
    ns: 'rauiAddressMaps',
    csp: 'true',
  }).toString();
  const script = document.createElement('script');
  script.src = url.href;
  script.async = true;
  pendingSdk = new Promise<AddressMaps>((resolve, reject) => {
    const timer = window.setTimeout(() => fail(), 12000);
    function fail() {
      clearTimeout(timer);
      reject(new Error('Yandex Maps could not be loaded'));
    }
    script.addEventListener('error', fail, { once: true });
    script.addEventListener(
      'load',
      () => {
        const sdk = window.rauiAddressMaps;
        if (!sdk) return fail();
        sdk.ready(() => {
          clearTimeout(timer);
          resolve(sdk);
        }, fail);
      },
      { once: true },
    );
    document.head.append(script);
  }).catch((error: unknown) => {
    script.remove();
    pendingSdk = undefined;
    throw error;
  });
  return pendingSdk;
}

const normalized = (name: string) =>
  name.trim().toLocaleLowerCase('ru-RU').replaceAll('ё', 'е');

export async function geocodeYandexAddress(
  apiKey: string,
  query: string | MapCoordinates,
  regions: readonly Region[],
) {
  const sdk = await loadYandexAddressMaps(apiKey);
  const { geoObjects } = await sdk.geocode(query, {
    results: 5,
    ...(typeof query !== 'string' && { kind: 'house' as const }),
  });
  return Array.from({ length: geoObjects.getLength() }, (_, index) =>
    geoObjects.get(index),
  ).flatMap((result) => {
    const coordinates = result.geometry?.getCoordinates();
    const formatted = result.getAddressLine();
    const locality = result.getLocalities()[0];
    if (
      result.getCountryCode() !== 'RU' ||
      !coordinates ||
      !locality ||
      !formatted ||
      !coordinates.every(Number.isFinite)
    )
      return [];
    const metadata = result.properties.get(
      'metaDataProperty.GeocoderMetaData',
    ) as
      | {
          Address?: { Components?: AddressComponent[] };
        }
      | undefined;
    const areas =
      metadata?.Address?.Components?.filter(
        ({ kind }) => kind === 'province',
      ) ?? [];
    const region =
      areas
        .map(({ name }) => normalized(name))
        .map((name) =>
          regions.find((candidate) => normalized(candidate.name) === name),
        )
        .find((candidate) => candidate !== undefined) ??
      regions.find(({ name }) => normalized(name) === normalized(locality));
    if (!region) return [];
    const [latitude, longitude] = coordinates;
    return [
      { formatted, locality, regionCode: region.code, latitude, longitude },
    ];
  });
}
