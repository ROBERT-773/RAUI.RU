import { PencilLine } from 'lucide-react';
import { useRef, useState } from 'react';
import { pricePeriod } from '../lib/labels';

export default function ListingRowPrice({
  name,
  price,
  version,
  deal,
  disabled,
  onSave,
  compact = false,
}: {
  name: string;
  price?: string | null | undefined;
  version: number;
  deal?: string | undefined;
  disabled: boolean;
  onSave: (version: number, price: number) => Promise<boolean>;
  compact?: boolean;
}) {
  const [editingVersion, setEditingVersion] = useState<number | null>(null);
  const edit = useRef<HTMLButtonElement>(null);
  function close() {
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
        title={compact ? 'Изменить цену' : undefined}
        onClick={() => setEditingVersion(version)}
      >
        {compact ? (
          <PencilLine aria-hidden="true" size={17} />
        ) : (
          'Изменить цену'
        )}
      </button>
    );
  return (
    <form
      aria-label={'Цена объявления: ' + name}
      onSubmit={async (event) => {
        event.preventDefault();
        const form = event.currentTarget;
        if (disabled || !form.reportValidity()) return;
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
