'use client';

import { useId, useState, type ComponentPropsWithoutRef } from 'react';
import styles from './new-listing.module.css';

export type HouseAddress = {
  formatted: string;
  locality: string;
  regionCode: string;
  street: string | null;
  house: string;
  latitude: number;
  longitude: number;
};

export function AddressInput({
  value,
  suggestions,
  pending,
  onChange,
  onSelect,
  ...inputProps
}: Pick<
  ComponentPropsWithoutRef<'input'>,
  'name' | 'aria-invalid' | 'aria-describedby'
> & {
  value: string;
  suggestions: HouseAddress[];
  pending?: boolean | undefined;
  onChange: (value: string) => void;
  onSelect: (address: HouseAddress) => void;
}) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const expanded = open && suggestions.length > 0;
  const optionId = (index: number) => id + '-option-' + index;
  function select(address: HouseAddress) {
    setOpen(false);
    setActive(-1);
    onSelect(address);
  }

  return (
    <div className={styles.addressSearch}>
      <label htmlFor={id}>Адрес</label>
      <input
        {...inputProps}
        className="ym-hide-content ym-disable-keys"
        id={id}
        required
        placeholder="Введите адрес..."
        maxLength={500}
        value={value}
        autoComplete="off"
        role="combobox"
        aria-autocomplete="list"
        aria-controls={id + '-suggestions'}
        aria-expanded={expanded}
        aria-activedescendant={
          expanded && suggestions[active] ? optionId(active) : undefined
        }
        onFocus={() => setOpen(true)}
        onBlur={() => {
          setOpen(false);
          setActive(-1);
        }}
        onChange={(event) => {
          setOpen(true);
          setActive(-1);
          onChange(event.target.value);
        }}
        onKeyDown={(event) => {
          if (event.nativeEvent.isComposing) return;
          if (event.key === 'Escape' && expanded) {
            event.preventDefault();
            setOpen(false);
            setActive(-1);
          }
          if (
            suggestions.length &&
            (event.key === 'ArrowDown' || event.key === 'ArrowUp')
          ) {
            event.preventDefault();
            setOpen(true);
            const next =
              event.key === 'ArrowDown'
                ? (active + 1) % suggestions.length
                : active <= 0
                  ? suggestions.length - 1
                  : active - 1;
            setActive(next);
            requestAnimationFrame(() =>
              document
                .getElementById(optionId(next))
                ?.scrollIntoView?.({ block: 'nearest' }),
            );
          }
          if (event.key === 'Enter' && expanded) {
            event.preventDefault();
            const match = suggestions[active < 0 ? 0 : active];
            if (match) select(match);
          }
        }}
      />
      <ul
        id={id + '-suggestions'}
        className={styles.addressSuggestions}
        role="listbox"
        aria-label="Подсказки адреса"
        hidden={!expanded}
      >
        {suggestions.map((match, index) => (
          <li
            id={optionId(index)}
            key={optionId(index)}
            role="option"
            aria-selected={index === active}
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => select(match)}
          >
            <span className="ym-hide-content">{match.formatted}</span>
          </li>
        ))}
      </ul>
      {pending && <p role="status">Ищем адрес…</p>}
    </div>
  );
}
