import { createContext } from 'react';
import type { ListingTerms } from './listing-terms';

import type { ListingExternalMedia } from '../lib/listing-external-media';

export type ListingForm = {
  step: number;
  category: string;
  deal: string;
  region: string;
  organizationId: string;
  locality: string;
  district?: string;
  address: string;
  longitude: string;
  latitude: string;
  addressScope?: 'manual' | 'city-cleared';
  coordinatesFromSuggestion?: boolean;
  addressSource?: 'openstreetmap';
  houseAutofill?: Record<string, string>;
  attributes: Record<string, string>;
  title: string;
  price: string;
  terms: ListingTerms;
  externalMedia?: ListingExternalMedia;
};

export type AccountListingDraft = {
  id: string;
  version: number;
  updated_at?: string;
  form: ListingForm;
};

export type ListingDraftSummary = Omit<AccountListingDraft, 'form'> & {
  locallySaved?: boolean;
  form: Pick<
    ListingForm,
    | 'step'
    | 'category'
    | 'deal'
    | 'locality'
    | 'address'
    | 'title'
    | 'price'
    | 'attributes'
  >;
};

function sameFields(
  left: Record<string, unknown>,
  right: Record<string, unknown>,
) {
  return (
    Object.keys(left).length === Object.keys(right).length &&
    Object.entries(left).every(([key, value]) => right[key] === value)
  );
}

export function sameListingForm(a: ListingForm, b: ListingForm) {
  const { attributes, terms, externalMedia, houseAutofill, ...fields } = a;
  const {
    attributes: otherAttributes,
    terms: otherTerms,
    externalMedia: otherMedia,
    houseAutofill: otherAutofill,
    ...otherFields
  } = b;
  return (
    sameFields(fields, otherFields) &&
    sameFields(attributes, otherAttributes) &&
    sameFields(terms, otherTerms) &&
    sameFields(houseAutofill ?? {}, otherAutofill ?? {}) &&
    externalMedia?.videoUrl === otherMedia?.videoUrl &&
    externalMedia?.virtualTourUrl === otherMedia?.virtualTourUrl
  );
}

export type ListingDraftResults = {
  drafts: ListingDraftSummary[];
  categories: { code: string; name: string }[];
  steps: string[];
  loading: boolean;
  failed: boolean;
  disabled: boolean;
  more: boolean;
  message: string;
  onResume: (draft: ListingDraftSummary) => void;
  onRemove: (draft: ListingDraftSummary, name: string) => void;
  onMore: () => Promise<void>;
  onRetry: () => Promise<void>;
};

export const ListingDraftContext = createContext<ListingDraftResults | null>(
  null,
);

export function draftName(
  form: ListingDraftSummary['form'],
  categories: ListingDraftResults['categories'],
  index: number,
) {
  const category = categories.find(({ code }) => code === form.category)?.name;
  return (
    form.title.trim() ||
    [category, form.address.trim() || form.locality.trim()]
      .filter(Boolean)
      .join(', ') ||
    `Объявление ${index + 1}`
  );
}

export function DraftSavedAt({
  value,
  account = false,
}: {
  value?: string | undefined;
  account?: boolean;
}) {
  if (!value || !Number.isFinite(Date.parse(value))) return null;
  return (
    <small>
      {account ? 'Сохранено в кабинете' : 'Сохранено'}{' '}
      <time dateTime={value}>
        {new Date(value).toLocaleString('ru-RU', {
          dateStyle: 'short',
          timeStyle: 'short',
        })}
      </time>
    </small>
  );
}

export function ListingFormDrafts({
  drafts,
  categories,
  steps,
  failed,
  disabled,
  onResume,
  onRemove,
  onMore,
  more,
  message,
  onRetry,
}: ListingDraftResults) {
  if (!drafts.length && !failed && !message) return null;
  return (
    <section aria-label="Черновики">
      <h3>Черновики</h3>
      {message && <p role="status">{message}</p>}
      {failed && (
        <p>
          Не удалось загрузить сохранённые формы.{' '}
          <button type="button" disabled={disabled} onClick={onRetry}>
            Обновить черновики
          </button>
        </p>
      )}
      {drafts.length > 0 && (
        <ul>
          {drafts.map((draft, i) => {
            const { id, form } = draft;
            const name = draftName(form, categories, i);
            return (
              <li key={id}>
                <button
                  type="button"
                  disabled={disabled}
                  onClick={() => onResume(draft)}
                  aria-label={`Продолжить: ${name}`}
                  aria-describedby={'form-step-' + id}
                >
                  {name} ·{' '}
                  <span id={'form-step-' + id}>
                    Продолжить с шага «{steps[form.step]}»
                  </span>
                </button>
                <DraftSavedAt value={draft.updated_at} />
                <button
                  type="button"
                  disabled={disabled}
                  aria-label={`Удалить черновик: ${name}`}
                  onClick={() => onRemove(draft, name)}
                >
                  Удалить
                </button>
              </li>
            );
          })}
        </ul>
      )}
      {more && (
        <button type="button" disabled={disabled} onClick={() => void onMore()}>
          Показать ещё черновики
        </button>
      )}
    </section>
  );
}
