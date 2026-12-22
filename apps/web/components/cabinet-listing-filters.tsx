import { LayoutGrid, List, Search, SlidersHorizontal } from 'lucide-react';
import { useRef, useState, type FormEvent } from 'react';
import { searchCategories } from '../lib/labels';
import styles from './cabinet-listings-table.module.css';
import filterStyles from './cabinet-listing-filters.module.css';
import { listingStates } from './listing-editor-status';
import { Drawer } from './ui/drawer';

export type CabinetInventoryView = 'grid' | 'table';

export function InventoryListingFilters({
  filters,
  disabled,
  onSearch,
  view,
  onViewChange,
}: {
  filters: string;
  disabled: boolean;
  onSearch: (filters: string) => void;
  view: CabinetInventoryView;
  onViewChange: (view: CabinetInventoryView) => void;
}) {
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const params = new URLSearchParams(filters);
  const status = params.get('status');
  const category = params.get('category');
  const deal = params.get('deal');
  const activeFilters = [status, category, deal].filter(Boolean).length;
  const filterLabels = [
    status === 'needs_action'
      ? 'Ждут действий'
      : status && listingStates[status],
    searchCategories.find(({ code }) => code === category)?.label,
    deal === 'sale' ? 'Продажа' : deal === 'rent' ? 'Аренда' : null,
  ].filter(Boolean);

  function searchAddress(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const next = new URLSearchParams(filters);
    const value = new FormData(event.currentTarget).get('q');
    if (typeof value === 'string' && value.trim()) next.set('q', value.trim());
    else next.delete('q');
    onSearch(next.toString());
  }

  return (
    <div className={filterStyles.toolbar}>
      <div className={filterStyles.toolbarRow}>
        <form
          className={filterStyles.quickSearch}
          onSubmit={searchAddress}
          aria-label="Поиск по моим объявлениям"
        >
          <label>
            <Search size={18} aria-hidden="true" />
            <input
              type="search"
              name="q"
              aria-label="Адрес, название или номер объявления"
              placeholder="Адрес или ID"
              maxLength={200}
              disabled={disabled}
              defaultValue={params.get('q') ?? ''}
            />
          </label>
          <button type="submit" disabled={disabled}>
            Найти
          </button>
        </form>
        <div className={filterStyles.toolbarButtons}>
          <button
            ref={trigger}
            className={filterStyles.trigger}
            type="button"
            aria-haspopup="dialog"
            aria-expanded={open}
            disabled={disabled}
            onClick={() => setOpen(true)}
          >
            <SlidersHorizontal size={17} aria-hidden="true" />
            Фильтры {activeFilters > 0 && <span>{activeFilters}</span>}
          </button>
          <div
            className={filterStyles.view}
            role="group"
            aria-label="Вид списка"
          >
            <button
              type="button"
              aria-label="Карточки"
              title="Карточки"
              aria-pressed={view === 'grid'}
              onClick={() => onViewChange('grid')}
            >
              <LayoutGrid size={18} aria-hidden="true" />
            </button>
            <button
              type="button"
              aria-label="Таблица"
              title="Таблица"
              aria-pressed={view === 'table'}
              onClick={() => onViewChange('table')}
            >
              <List size={20} aria-hidden="true" />
            </button>
          </div>
        </div>
      </div>
      {filterLabels.length > 0 && (
        <ul
          className={filterStyles.active}
          aria-label="Применённые фильтры"
          role="list"
        >
          {filterLabels.map((label, index) => (
            <li key={index}>{label}</li>
          ))}
        </ul>
      )}
      <Drawer
        open={open}
        onOpenChange={setOpen}
        appearance="navy"
        title="Фильтры объявлений"
        closeLabel="Закрыть фильтры"
        returnFocus={trigger}
      >
        <div className={filterStyles.sheetForm}>
          <CabinetListingFilters
            filters={filters}
            disabled={disabled}
            onSearch={(value) => {
              setOpen(false);
              onSearch(value);
            }}
          />
        </div>
      </Drawer>
    </div>
  );
}

export default function CabinetListingFilters({
  filters,
  disabled,
  onSearch,
  compact = false,
}: {
  filters: string;
  disabled: boolean;
  onSearch: (filters: string) => void;
  compact?: boolean;
}) {
  const current = new URLSearchParams(filters);
  const status = current.get('status') ?? '';
  const statusSelect = (
    <label>
      Фильтр по статусу
      <select name="status" defaultValue={status}>
        <option value="">Все статусы</option>
        <option value="needs_action">Ждут действий</option>
        {Object.entries(listingStates).map(([key, label]) => (
          <option key={key} value={key}>
            {label}
          </option>
        ))}
      </select>
    </label>
  );
  return (
    <form
      className={
        compact ? styles.filters + ' ' + filterStyles.compact : styles.filters
      }
      aria-label="Фильтры моих объявлений"
      onSubmit={(event) => {
        event.preventDefault();
        const query = new URLSearchParams();
        for (const [key, value] of new FormData(event.currentTarget)) {
          if (typeof value === 'string' && value.trim())
            query.set(key, value.trim());
        }
        onSearch(query.toString());
      }}
    >
      <fieldset disabled={disabled} className="actions">
        <legend>Поиск по моим объявлениям</legend>
        <label>
          Адрес, название или номер объявления
          <input
            name="q"
            placeholder="ID, адрес, метро или описание"
            type="search"
            maxLength={200}
            defaultValue={current.get('q') ?? ''}
          />
        </label>
        {compact ? (
          <input type="hidden" name="deal" value={current.get('deal') ?? ''} />
        ) : (
          <label>
            Фильтр по сделке
            <select name="deal" defaultValue={current.get('deal') ?? ''}>
              <option value="">Все сделки</option>
              <option value="sale">Продажа</option>
              <option value="rent">Аренда</option>
            </select>
          </label>
        )}
        <label>
          Тип недвижимости
          <select name="category" defaultValue={current.get('category') ?? ''}>
            <option value="">Все объекты</option>
            {searchCategories.map((item) => (
              <option key={item.code} value={item.code}>
                {item.label}
              </option>
            ))}
          </select>
        </label>
        {compact ? (
          <details className={filterStyles.extra}>
            <summary>Точный статус</summary>
            {statusSelect}
          </details>
        ) : (
          statusSelect
        )}
        <button type="submit">Найти объявления</button>
        {filters && (
          <button type="button" onClick={() => onSearch('')}>
            Сбросить фильтры
          </button>
        )}
      </fieldset>
    </form>
  );
}
