import type { FieldIssues } from '../lib/listing-form-validation';
import styles from './listing-checklist.module.css';
import { useId, useState, type ReactNode } from 'react';
import { api } from '../lib/client';
import ListingTermsFields, { type ListingTerms } from './listing-terms';

export default function ListingOfferFields({
  listingId,
  deal,
  category,
  sellerRole,
  title,
  price,
  description,
  terms,
  dirty,
  issues = {},
  disabled,
  onTitleChange,
  onPriceChange,
  onDescriptionChange,
  onTermsChange,
  onReset,
  showActions = true,
  section = 'both',
  children,
}: {
  listingId?: string;
  children?: ReactNode;
  deal: string;
  category?: string | undefined;
  sellerRole?: string | undefined;
  title: string;
  price: string;
  description: string;
  terms: ListingTerms;
  dirty: boolean;
  issues?: FieldIssues;
  disabled: boolean;
  onTitleChange: (value: string) => void;
  onPriceChange: (value: string) => void;
  onDescriptionChange: (value: string) => void;
  onTermsChange: (value: ListingTerms) => void;
  onReset?: () => void;
  showActions?: boolean;
  section?: 'both' | 'description' | 'price';
}) {
  const hintId = useId();
  const [generating, setGenerating] = useState(false);
  const [suggestion, setSuggestion] = useState('');
  const [generationError, setGenerationError] = useState('');
  const [priceVisited, setPriceVisited] = useState(false);
  const priceIssue =
    section === 'price' && !priceVisited && !price.trim()
      ? undefined
      : issues.price;
  async function generateDescription() {
    if (!listingId || generating) return;
    setGenerating(true);
    setGenerationError('');
    try {
      const response = await api<{
        advice?: string;
        result?: { text?: string };
      }>('v1/ai/assist', 'POST', { capability: 'description', listingId });
      const draft = response.advice?.trim() || response.result?.text?.trim();
      if (draft) setSuggestion(draft);
      else setGenerationError('Для описания не хватило данных об объекте.');
    } catch {
      setGenerationError(
        'Не удалось составить описание. Можно повторить попытку.',
      );
    } finally {
      setGenerating(false);
    }
  }
  return (
    <fieldset
      disabled={disabled}
      className={section === 'both' ? undefined : styles.stageFields}
    >
      <legend>
        {section === 'both'
          ? 'Данные объявления'
          : section === 'description'
            ? 'Название и описание'
            : 'Цена и условия'}
      </legend>
      {section !== 'price' && (
        <section
          aria-labelledby={hintId + '-description-heading'}
          data-listing-section="description"
          tabIndex={-1}
          className={`${styles.target} ${styles.editorSection}`}
        >
          <h3 id={hintId + '-description-heading'}>Название и описание</h3>
          <label>
            Название
            <input
              name="title"
              aria-invalid={issues.title ? true : undefined}
              aria-describedby={issues.title ? hintId + '-title' : undefined}
              required
              minLength={3}
              maxLength={200}
              value={title}
              onChange={(e) => onTitleChange(e.target.value)}
            />
          </label>
          {issues.title && (
            <small id={hintId + '-title'} className={styles.help}>
              {issues.title}
            </small>
          )}
          <label>
            Описание
            <textarea
              name="description"
              className={styles.description}
              rows={8}
              maxLength={3000}
              aria-describedby={hintId + '-description-length'}
              value={description}
              onChange={(e) => onDescriptionChange(e.target.value)}
            />
          </label>
          <small id={hintId + '-description-length'}>
            Символов в описании: {description.trim().length}. Лимит с пробелами:{' '}
            {description.length} / 3 000. Для отправки нужно не менее 15.
          </small>
          {listingId && (
            <div>
              <button
                type="button"
                disabled={generating}
                onClick={() => void generateDescription()}
              >
                {generating
                  ? 'Составляем описание…'
                  : 'Составить описание по данным объекта'}
              </button>
              {generationError && <p role="alert">{generationError}</p>}
              {suggestion && (
                <section aria-label="Предложенное описание">
                  <p>{suggestion}</p>
                  <button
                    type="button"
                    disabled={generating}
                    onClick={() => {
                      onDescriptionChange(suggestion);
                      setSuggestion('');
                    }}
                  >
                    {description.trim()
                      ? 'Заменить описание этим текстом'
                      : 'Вставить описание'}
                  </button>
                  <button type="button" onClick={() => setSuggestion('')}>
                    Закрыть вариант
                  </button>
                </section>
              )}
            </div>
          )}
        </section>
      )}
      {section !== 'description' && (
        <section
          aria-labelledby={hintId + '-price-heading'}
          data-listing-section="price"
          tabIndex={-1}
          className={`${styles.target} ${styles.editorSection}`}
        >
          <h3 id={hintId + '-price-heading'}>Цена и условия</h3>
          <label>
            {deal === 'long_rent'
              ? 'Цена, ₽ в месяц'
              : deal === 'short_rent'
                ? 'Цена, ₽ за сутки'
                : 'Цена, ₽'}
            <input
              name="price"
              aria-invalid={priceIssue ? true : undefined}
              aria-describedby={priceIssue ? hintId + '-price' : undefined}
              onBlur={() => setPriceVisited(true)}
              onInvalid={() => setPriceVisited(true)}
              required
              type="number"
              min="0.01"
              max="99999999999999"
              step="0.01"
              value={price}
              onChange={(e) => onPriceChange(e.target.value)}
            />
          </label>
          {priceIssue && (
            <small id={hintId + '-price'} className={styles.help}>
              {priceIssue}
            </small>
          )}
          <ListingTermsFields
            category={category}
            sellerRole={sellerRole}
            price={Number(price)}
            deal={deal}
            terms={terms}
            issues={issues}
            onChange={onTermsChange}
          />
          {children}
        </section>
      )}
      {showActions && <button type="submit">Сохранить изменения</button>}
      {showActions && dirty && onReset && (
        <button type="button" onClick={onReset}>
          Отменить несохранённые изменения
        </button>
      )}
    </fieldset>
  );
}
