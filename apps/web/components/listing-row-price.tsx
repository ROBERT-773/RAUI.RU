import { useRef, useState } from 'react';
import { pricePeriod } from '../lib/labels';

export default function ListingRowPrice({
  name,
  price,
  version,
  deal,
  disabled,
  onSave,
  onClose,
}: {
  name: string;
  price?: string | null | undefined;
  version: number;
  deal?: string | undefined;
  disabled: boolean;
  onSave: (version: number, price: number) => Promise<boolean>;
  onClose?: () => void;
}) {
  const [editingVersion, setEditingVersion] = useState<number | null>(
    onClose ? version : null,
  );
  const edit = useRef<HTMLButtonElement>(null);
  function close() {
    if (onClose) return onClose();
    setEditingVersion(null);
    window.requestAnimationFrame(() => edit.current?.focus());
  }
  if (editingVersion == null)
    return (
      <button
        type="button"
        ref={edit}
        disabled={disabled}
        data-listing-price-trigger=""
        aria-label={'Изменить цену: ' + name}
        onClick={() => setEditingVersion(version)}
      >
        Изменить цену
      </button>
    );
  return (
    <form
      aria-label={'Цена объявления: ' + name}
      onKeyDown={(event) => {
        if (event.key === 'Escape' && !disabled) {
          event.preventDefault();
          event.stopPropagation();
          close();
        }
      }}
      onSubmit={async (event) => {
        event.preventDefault();
        const form = event.currentTarget;
        if (disabled || version !== editingVersion || !form.reportValidity())
          return;
        const value = Number(new FormData(form).get('price'));
        if (await onSave(editingVersion, value)) close();
      }}
    >
      <label>
        Новая цена, ₽{pricePeriod(deal ?? '')}
        <input
          autoFocus
          required
          type="number"
          name="price"
          inputMode="decimal"
          min="0.01"
          max="99999999999999"
          step="0.01"
          defaultValue={price ?? ''}
          disabled={disabled}
        />
      </label>
      <button type="submit" disabled={disabled || version !== editingVersion}>
        Сохранить цену
      </button>
      <button type="button" disabled={disabled} onClick={close}>
        Отмена
      </button>
    </form>
  );
}
