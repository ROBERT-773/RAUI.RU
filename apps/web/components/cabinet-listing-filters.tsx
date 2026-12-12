import { searchCategories } from '../lib/labels';
import styles from './cabinet-listings-table.module.css';
import filterStyles from './cabinet-listing-filters.module.css';
import { listingStates } from './listing-editor-status';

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
