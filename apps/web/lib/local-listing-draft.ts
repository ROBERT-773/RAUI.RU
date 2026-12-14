import type { ListingForm } from '../components/listing-form-drafts';

export type LocalListingDraft = {
  id: string;
  updatedAt: number;
  version: number;
  form: ListingForm;
  inFlight?: { version: number; form: ListingForm };
  mediaOmitted?: true;
  unconfirmedMediaWrite?: true;
  conflict?: true;
};

export function listingFormWithoutMedia({ ...form }: ListingForm): ListingForm {
  delete form.externalMedia;
  return form;
}

function legacyKey(accountUserId: string) {
  return `raui:listing-draft:1:${accountUserId}`;
}

function storagePrefix(accountUserId: string) {
  return `raui:listing-draft:2:${encodeURIComponent(accountUserId)}:`;
}

function storageKey(accountUserId: string, draft: LocalListingDraft) {
  return `${storagePrefix(accountUserId)}${encodeURIComponent(draft.form.organizationId)}:${draft.id}`;
}

function isLocalForm(form: ListingForm | undefined) {
  return Boolean(
    form &&
    Number.isInteger(form.step) &&
    form.step >= 0 &&
    form.step <= 3 &&
    ['sale', 'long_rent', 'short_rent'].includes(form.deal) &&
    typeof form.organizationId === 'string' &&
    typeof form.address === 'string' &&
    (form.district === undefined ||
      (typeof form.district === 'string' && form.district.length <= 100)) &&
    typeof form.category === 'string' &&
    typeof form.region === 'string' &&
    typeof form.locality === 'string' &&
    typeof form.longitude === 'string' &&
    typeof form.latitude === 'string' &&
    typeof form.title === 'string' &&
    typeof form.price === 'string' &&
    form.terms &&
    form.attributes &&
    !form.externalMedia,
  );
}

function readRecord(key: string): LocalListingDraft | null {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    const saved = JSON.parse(raw) as LocalListingDraft | null;
    if (
      !saved ||
      typeof saved.id !== 'string' ||
      !/^[\da-f-]{36}$/i.test(saved.id) ||
      !Number.isFinite(saved.updatedAt) ||
      !Number.isInteger(saved.version) ||
      saved.version < 0 ||
      !isLocalForm(saved.form) ||
      (saved.unconfirmedMediaWrite && saved.inFlight) ||
      (saved.inFlight &&
        (saved.inFlight.version !== saved.version ||
          !isLocalForm(saved.inFlight.form) ||
          saved.inFlight.form.organizationId !== saved.form.organizationId))
    )
      return null;
    return saved;
  } catch {
    return null;
  }
}

export function readLocalListingDrafts(accountUserId: string) {
  try {
    const current = new Map<string, LocalListingDraft>();
    const prefix = storagePrefix(accountUserId);
    const legacy = readRecord(legacyKey(accountUserId));
    if (legacy) current.set(legacy.id, legacy);
    for (let index = 0; index < localStorage.length; index++) {
      const key = localStorage.key(index);
      if (!key?.startsWith(prefix)) continue;
      const draft = readRecord(key);
      if (draft && storageKey(accountUserId, draft) === key)
        current.set(draft.id, draft);
    }
    return [...current.values()].sort(
      (left, right) => right.updatedAt - left.updatedAt,
    );
  } catch {
    return [];
  }
}

export function saveLocalListingDraft(
  accountUserId: string,
  draft: LocalListingDraft,
) {
  try {
    if (
      !isLocalForm(draft.form) ||
      (draft.inFlight && !isLocalForm(draft.inFlight.form))
    )
      return false;
    const existing = readLocalListingDrafts(accountUserId).find(
      ({ id }) => draft.id === id,
    );
    if (existing && existing.updatedAt > draft.updatedAt) return false;
    const key = storageKey(accountUserId, draft);
    localStorage.setItem(key, JSON.stringify(draft));
    if (existing && storageKey(accountUserId, existing) !== key)
      localStorage.removeItem(storageKey(accountUserId, existing));
    if (readRecord(legacyKey(accountUserId))?.id === draft.id)
      localStorage.removeItem(legacyKey(accountUserId));
    return true;
  } catch {
    return false;
  }
}

export function clearLocalListingDraft(
  accountUserId: string,
  draftId: string,
  updatedAt?: number,
) {
  try {
    const existing = readLocalListingDrafts(accountUserId).find(
      ({ id }) => id === draftId,
    );
    if (
      existing?.id !== draftId ||
      (updatedAt !== undefined && existing.updatedAt !== updatedAt)
    )
      return;
    localStorage.removeItem(storageKey(accountUserId, existing));
    if (readRecord(legacyKey(accountUserId))?.id === draftId)
      localStorage.removeItem(legacyKey(accountUserId));
  } catch {
    // Keep the storage exception from interrupting server-side draft operations.
  }
}
