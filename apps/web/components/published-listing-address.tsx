import { useEffect, useRef, useState } from 'react';
import { api, ApiError } from '../lib/client';
import type { ListingAddressSuggestion } from './listing-current-location';
import ListingLocationMap from './listing-location-map';
import styles from './listing-checklist.module.css';

export type PublishedAddress = {
  formatted: string;
  locality: string;
  regionCode: string;
  latitude: number;
  longitude: number;
  district?: string;
};

export type PublishedAddressEdit = {
  address?: PublishedAddress;
  needsSelection?: true;
};

type Suggestion = ListingAddressSuggestion & { district?: string };

function checkedAddress({
  formatted,
  locality,
  regionCode,
  latitude,
  longitude,
  district,
}: Suggestion): PublishedAddress | undefined {
  if (
    !formatted?.trim() ||
    !locality?.trim() ||
    !regionCode?.trim() ||
    !Number.isFinite(latitude) ||
    Math.abs(latitude) > 90 ||
    !Number.isFinite(longitude) ||
    Math.abs(longitude) > 180
  )
    return;
  return {
    formatted,
    locality,
    regionCode,
    latitude,
    longitude,
    ...(district && { district }),
  };
}

export default function PublishedListingAddress({
  currentAddress,
  value,
  onChange,
  onSignInRequired,
}: {
  currentAddress?: string | undefined;
  value: PublishedAddressEdit;
  onChange: (value: PublishedAddressEdit) => void;
  onSignInRequired: () => void;
}) {
  const [open, setOpen] = useState(Boolean(value.address));
  const [query, setQuery] = useState(value.address?.formatted ?? '');
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState('');
  const [suggestions, setSuggestions] = useState<Suggestion[]>([]);
  const request = useRef(0);
  const mounted = useRef(false);
  const input = useRef<HTMLInputElement>(null);
  const toggle = useRef<HTMLButtonElement>(null);
  const selected = useRef<HTMLParagraphElement>(null);
  const submittedQuery = query.trim();
  const canLookUp =
    submittedQuery.length >= 3 && submittedQuery.length <= 300 && !pending;
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  async function lookup() {
    if (!canLookUp) return;
    const sequence = ++request.current;
    setPending(true);
    setMessage('');
    setSuggestions([]);
    try {
      const params = new URLSearchParams({ q: submittedQuery });
      const matches = await api<Suggestion[]>('v1/geo/geocode?' + params);
      if (!mounted.current || sequence !== request.current) return;
      const verified = matches.filter(checkedAddress);
      setSuggestions(verified);
      if (!verified.length)
        setMessage('Адрес дома не найден. Уточните город, улицу и номер дома.');
    } catch (error) {
      if (!mounted.current || sequence !== request.current) return;
      if (error instanceof ApiError && error.status === 401) onSignInRequired();
      setMessage('Не удалось найти адрес. Проверьте подключение и повторите.');
    } finally {
      if (mounted.current && sequence === request.current) setPending(false);
    }
  }

  return (
    <div className={styles.addressCorrection}>
      <p>Адрес объекта: {currentAddress || 'Не указан'}</p>
      {!open ? (
        <button
          ref={toggle}
          type="button"
          onClick={() => {
            setOpen(true);
            requestAnimationFrame(() => input.current?.focus());
          }}
        >
          Исправить адрес
        </button>
      ) : (
        <>
          <label>
            Новый адрес
            <input
              ref={input}
              value={query}
              maxLength={300}
              onChange={(event) => {
                const text = event.target.value;
                request.current++;
                setQuery(text);
                setPending(false);
                setSuggestions([]);
                setMessage('');
                onChange(text.trim() ? { needsSelection: true } : {});
              }}
              onKeyDown={(event) => {
                if (event.key !== 'Enter') return;
                event.preventDefault();
                void lookup();
              }}
            />
          </label>
          <button
            type="button"
            disabled={!canLookUp}
            onClick={() => void lookup()}
          >
            Найти адрес
          </button>
          {(pending || message) && (
            <p role="status">{pending ? 'Ищем адрес…' : message}</p>
          )}
          {suggestions.length > 0 && (
            <ul aria-label="Найденные адреса">
              {suggestions.map((match, index) => (
                <li key={index}>
                  <button
                    type="button"
                    onClick={() => {
                      const address = checkedAddress(match);
                      if (!address) return;
                      setQuery(address.formatted);
                      setSuggestions([]);
                      onChange({ address });
                      requestAnimationFrame(() => selected.current?.focus());
                    }}
                  >
                    {match.formatted}
                  </button>
                  {match.source === 'openstreetmap' &&
                    match.attributionUrl ===
                      'https://www.openstreetmap.org/copyright' && (
                      <small>
                        {' '}
                        <a href={match.attributionUrl}>
                          © OpenStreetMap contributors
                        </a>
                      </small>
                    )}
                </li>
              ))}
            </ul>
          )}
          {value.address ? (
            <>
              <p ref={selected} tabIndex={-1}>
                Адрес для проверки: {value.address.formatted}
              </p>
              <ListingLocationMap
                latitude={value.address.latitude}
                longitude={value.address.longitude}
              />
              <p>В каталоге адрес изменится после одобрения правки.</p>
            </>
          ) : value.needsSelection ? (
            <p>Выберите адрес из списка, чтобы отправить изменение.</p>
          ) : null}
          <button
            type="button"
            onClick={() => {
              request.current++;
              setOpen(false);
              setQuery('');
              setPending(false);
              setSuggestions([]);
              setMessage('');
              onChange({});
              requestAnimationFrame(() => toggle.current?.focus());
            }}
          >
            Оставить текущий адрес
          </button>
        </>
      )}
    </div>
  );
}
