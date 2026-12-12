'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { api } from '../lib/client';
import MapIcon from './map-icon';
import styles from './new-listing.module.css';

export interface ListingAddressSuggestion {
  source?: 'catalogue' | 'openstreetmap';
  attribution?: string;
  attributionUrl?: string;
  houseHints?: Record<string, string | number>;
  formatted: string;
  locality: string;
  regionCode?: string;
  longitude: number;
  latitude: number;
}

const manualEntry = 'Адрес можно ввести вручную.';
type Point = Pick<GeolocationCoordinates, 'latitude' | 'longitude'>;

export function ListingCurrentLocation({
  hasAddress,
  regionOptions,
  onSelect,
  onSelectPoint,
  reverseGeocode,
}: {
  hasAddress: boolean;
  regionOptions: readonly { code: string }[];
  onSelect: (match: ListingAddressSuggestion) => void;
  onSelectPoint: (point: Point) => void;
  reverseGeocode?: (point: Point) => Promise<ListingAddressSuggestion[]>;
}) {
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState('');
  const [candidate, setCandidate] = useState<ListingAddressSuggestion>();
  const [unresolvedPoint, setUnresolvedPoint] = useState<Point>();
  const active = useRef(false);
  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
    };
  }, []);

  function apply(match: ListingAddressSuggestion) {
    onSelect(match);
    setCandidate(undefined);
    setMessage('Проверьте найденный адрес и точку на карте.');
  }

  async function findAddress({ coords }: GeolocationPosition) {
    // The address of a nearby house is unreliable with a coarse device fix.
    if (!active.current) return;
    if (coords.accuracy > 80) {
      setPending(false);
      setMessage('Местоположение определено приблизительно. ' + manualEntry);
      return;
    }
    const point = { latitude: coords.latitude, longitude: coords.longitude };
    try {
      const addresses = reverseGeocode
        ? await reverseGeocode(point)
        : await api<ListingAddressSuggestion[]>(
            'v1/geo/reverse-geocode',
            'POST',
            point,
            { requireSession: true },
          );
      if (!active.current) return;
      const match = addresses.find(({ regionCode }) =>
        regionOptions.some(({ code }) => code === regionCode),
      );
      if (!match) {
        setMessage('Рядом не найден адрес дома. ' + manualEntry);
        if (!hasAddress) setUnresolvedPoint(point);
      } else if (hasAddress) {
        setCandidate(match);
      } else {
        apply(match);
      }
    } catch {
      if (active.current) {
        setMessage('Не удалось найти адрес по местоположению. ' + manualEntry);
        if (!hasAddress) setUnresolvedPoint(point);
      }
    } finally {
      if (active.current) setPending(false);
    }
  }

  function locate() {
    setCandidate(undefined);
    setUnresolvedPoint(undefined);
    setMessage('');
    if (!navigator.geolocation) {
      setMessage('Местоположение недоступно в этом браузере. ' + manualEntry);
      return;
    }
    setPending(true);
    navigator.geolocation.getCurrentPosition(
      (position) => void findAddress(position),
      ({ code }) => {
        if (!active.current) return;
        setPending(false);
        setMessage(
          (code === 1
            ? 'Разрешите доступ к местоположению в настройках браузера.'
            : code === 3
              ? 'Определение местоположения заняло слишком много времени.'
              : 'Не удалось определить местоположение.') +
            ' ' +
            manualEntry,
        );
      },
      { enableHighAccuracy: true, maximumAge: 0, timeout: 8000 },
    );
  }

  return (
    <div className={styles.currentLocation}>
      <button
        className={styles.locate}
        type="button"
        disabled={pending}
        onClick={locate}
      >
        <MapIcon name="locate" />
        Определить адрес объекта
      </button>
      <p>Используйте, если вы сейчас у объекта.</p>
      {(pending || message) && (
        <p role="status">{pending ? 'Определяем адрес…' : message}</p>
      )}
      {candidate && (
        <div>
          <p role="status">Найден адрес рядом с вами: {candidate.formatted}</p>
          <button type="button" onClick={() => apply(candidate)}>
            Использовать найденный адрес
          </button>
        </div>
      )}
      {unresolvedPoint && (
        <button
          type="button"
          onClick={() => {
            onSelectPoint(unresolvedPoint);
            setUnresolvedPoint(undefined);
            setMessage('Точка установлена. Заполните адрес объекта.');
          }}
        >
          Поставить точку на карте
        </button>
      )}
      <Link
        href="/search?mode=map"
        target="_blank"
        rel="noopener noreferrer"
        aria-label="Посмотреть объявления рядом в новой вкладке"
      >
        Посмотреть объявления рядом
      </Link>
    </div>
  );
}
