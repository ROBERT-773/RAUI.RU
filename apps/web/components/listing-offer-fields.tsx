import { EditorSection, useEditorValidation } from './listing-editor-shell';
import type { FieldIssues } from '../lib/listing-form-validation';
import styles from './listing-checklist.module.css';
import { useId, useState, type ReactNode } from 'react';
import { descriptionError } from '@raui/config/listing-text';
import ListingDescriptionField from './listing-description-field';
import ListingMeasureInput from './listing-measure-input';
import {
  ListingContentAlert,
  useListingContentWarning,
} from './listing-content-alert';
import ListingTermsFields, { type ListingTerms } from './listing-terms';

export default function ListingOfferFields({
  listingId,
  deal,
  category,
  address = '',
  attributes = {},
  generating = false,
  onGenerating,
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
  attempted = false,
  ownerEditor = false,
  sapphire = false,
  section = 'both',
  children,
}: {
  listingId?: string;
  children?: ReactNode;
  deal: string;
  category?: string | undefined;
  address?: string | undefined;
  attributes?: Record<string, unknown> | undefined;
  generating?: boolean;
  onGenerating?: (pending: boolean) => void;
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
  attempted?: boolean;
  ownerEditor?: boolean;
  sapphire?: boolean;
  section?: 'both' | 'description' | 'price';
}) {
  const hintId = useId();
  const textIssue = descriptionError(description);
  const invalid = Boolean(textIssue || descriptionError(title));
  const warning = useListingContentWarning(
    title,
    description,
    Boolean(listingId) &&
      section !== 'price' &&
      dirty &&
      !disabled &&
      !invalid &&
      !generating,
  );
  const warningId = warning ? hintId + '-content-warning' : undefined;
  const [titleVisited, setTitleVisited] = useState(false);
  const titleIssue =
    section === 'description' && !titleVisited && !title
      ? undefined
      : issues.title;
  const [priceVisited, setPriceVisited] = useState(false);
  const priceIssue =
    section === 'price' && !attempted && !priceVisited && !price.trim()
      ? undefined
      : issues.price;
  const termValidation = useEditorValidation();
  const termIssues = { ...issues };
  if (section === 'price' && !attempted) {
    for (const key of [
      'commercialLeaseType',
      'saleType',
      'minimumNights',
      'guestCapacity',
      'checkInTime',
      'checkOutTime',
      'utilitiesIncluded',
      'commission',
      'commissionFixed',
    ]) {
      if (
        !termValidation.show(key) &&
        (terms[key] == null || terms[key] === '')
      )
        delete termIssues[key];
    }
  }
  const pricePeriod =
    deal === 'long_rent'
      ? ' в месяц'
      : deal === 'short_rent'
        ? ' за сутки'
        : '';
  const priceName = 'Цена, ₽' + pricePeriod;
  const priceProps = {
    name: 'price',
    'aria-invalid': priceIssue ? (true as const) : undefined,
    'aria-describedby': priceIssue ? hintId + '-price' : undefined,
    onBlur: () => setPriceVisited(true),
    onInvalid: () => setPriceVisited(true),
    required: true,
    value: price,
  };
  return (
    <fieldset
      disabled={disabled}
      className={section === 'both' ? undefined : styles.stageFields}
    >
      <legend hidden={ownerEditor}>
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
          <h3
            id={hintId + '-description-heading'}
            hidden={sapphire && section === 'description'}
          >
            Название и описание
          </h3>
          <label>
            Название
            <input
              name="title"
              placeholder="Тип объекта и его главная особенность"
              aria-invalid={titleIssue ? true : undefined}
              onBlur={() => setTitleVisited(true)}
              onInvalid={() => setTitleVisited(true)}
              aria-describedby={
                [titleIssue && hintId + '-title', warningId]
                  .filter(Boolean)
                  .join(' ') || undefined
              }
              required
              minLength={3}
              maxLength={200}
              value={title}
              onChange={(e) => onTitleChange(e.target.value)}
            />
          </label>
          {titleIssue && (
            <small id={hintId + '-title'} className={styles.help}>
              {titleIssue}
            </small>
          )}
          <ListingDescriptionField
            listingId={listingId}
            facts={{
              title,
              deal,
              price,
              category: category ?? '',
              address,
              attributes,
            }}
            value={description}
            issue={ownerEditor ? (issues.description ?? null) : textIssue}
            warningId={warningId}
            disabled={disabled}
            onChange={onDescriptionChange}
            onTitleChange={onTitleChange}
            onGenerating={onGenerating}
          />
          {warning && <ListingContentAlert id={warningId} issue={warning} />}
        </section>
      )}
      {section !== 'description' && (
        <section
          aria-labelledby={hintId + '-price-heading'}
          data-listing-section="price"
          onBlurCapture={
            section === 'price' ? termValidation.onBlurCapture : undefined
          }
          tabIndex={-1}
          className={`${styles.target} ${styles.editorSection}`}
        >
          <h3 id={hintId + '-price-heading'}>Цена и условия</h3>
          <label>
            {sapphire || ownerEditor ? 'Цена' + pricePeriod : priceName}
            {sapphire || ownerEditor ? (
              <ListingMeasureInput
                {...priceProps}
                aria-label={priceName}
                kind="price"
                onValueChange={onPriceChange}
              />
            ) : (
              <input
                {...priceProps}
                type="number"
                min="0.01"
                max="99999999999999"
                step="0.01"
                onChange={(e) => onPriceChange(e.target.value)}
              />
            )}
          </label>
          {priceIssue && (
            <small id={hintId + '-price'} className={styles.help}>
              {priceIssue}
            </small>
          )}
          <EditorSection enabled={ownerEditor} label="Условия сделки">
            <ListingTermsFields
              sapphire={sapphire}
              area={attributes.area}
              roomArea={attributes.room_area}
              category={category}
              sellerRole={sellerRole}
              price={Number(price)}
              onPriceChange={onPriceChange}
              deal={deal}
              terms={terms}
              issues={termIssues}
              onChange={onTermsChange}
            />
          </EditorSection>
          {children}
        </section>
      )}
      {showActions && (
        <button
          type="submit"
          disabled={invalid || generating}
          onClick={(event) => {
            if (section === 'price')
              termValidation.check(event.currentTarget.form);
          }}
        >
          Сохранить изменения
        </button>
      )}
      {(showActions || ownerEditor) && dirty && onReset && (
        <button type="button" onClick={onReset}>
          Отменить несохранённые изменения
        </button>
      )}
    </fieldset>
  );
}
