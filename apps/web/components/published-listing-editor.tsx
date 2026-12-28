import Link from 'next/link';
import {
  Accessibility,
  FileText,
  MapPin,
  RussianRuble,
  TrainFront,
} from 'lucide-react';
import { ExtraCard, RequiredCard } from './listing-field-card';
import {
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useRef,
  useState,
  type FormEvent,
} from 'react';
import type { DealType } from '@raui/types/core';
import {
  cleanListingAttributes,
  cleanListingTerms,
  isListingScenario,
  listingModes,
} from '@raui/types/product';
import {
  api,
  ApiError,
  ListingContentError,
  ListingImageError,
} from '../lib/client';
import {
  ListingContentAlert,
  useListingContentWarning,
} from './listing-content-alert';
import { dealLabel } from '../lib/labels';
import { isApartmentCategory } from './listing-creation-progress';
import {
  accessibilityFields,
  accessibilityLegend,
  isAccessibilityField,
} from '../lib/listing-accessibility';
import {
  commercialLand,
  dealAttributeFields,
  listingAttributeFields,
} from '../lib/listing-attribute-fields';
import {
  mediaChanges,
  type ListingExternalMedia,
} from '../lib/listing-external-media';
import {
  attributeIssues,
  offerIssues,
  termsIssues,
  usesApartmentSteps,
} from '../lib/listing-form-validation';
import { hasReadyPreview, type ListingFile } from '../lib/listing-photo-order';
import { listingUploadAttempt } from '../lib/listing-upload-attempt';
import {
  InvalidListingFile,
  listingUploadSelection,
  prepareListingFile,
  readListingFile,
} from '../lib/listing-upload-files';
import ListingUploadProgress, {
  type UploadProgress,
  type UploadFile,
} from './listing-upload-progress';
import ListingAccessibilityFields from './listing-accessibility-fields';
import PublishedListingAddress, {
  type PublishedAddress,
  type PublishedAddressEdit,
} from './published-listing-address';
import { listingStatusLabel } from './listing-editor-status';
import ListingExternalMediaFields from './listing-external-media-fields';
import ListingMediaGallery from './listing-media-gallery';
import PublicationLivePreview from './publication-live-preview';
import { descriptionError } from '@raui/config/listing-text';
import ListingMeasureInput from './listing-measure-input';
import ListingDescriptionField from './listing-description-field';
import ListingPropertyFields, {
  metroAttributeCodes,
  type PropertyField,
} from './listing-property-fields';
import ListingStationChoices from './listing-station-choices';
import ListingTermsFields, { type ListingTerms } from './listing-terms';
import styles from './listing-checklist.module.css';
import {
  ContactPreferences,
  EditorBar,
  EditorSection,
  revealField,
  useEditorValidation,
} from './listing-editor-shell';
import shell from './listing-editor-shell.module.css';
import {
  contactModes,
  type ListingContactSettings,
} from '../lib/contact-settings';
import previewStyles from './publication-live-preview.module.css';

type ActiveMedia = {
  photoIds: string[];
  floorPlanIds?: string[];
  rotations?: Record<string, number>;
};

type ActiveFields = {
  title?: string;
  description?: string;
  price?: number;
  dealType?: DealType;
  terms?: ListingTerms;
  externalMedia?: Partial<Record<keyof ListingExternalMedia, string | null>>;
  attributes?: Record<string, unknown>;
  media?: ActiveMedia;
  address?: PublishedAddress;
};

type Revision = {
  id: string;
  version: number;
  status: 'draft' | 'pending';
  listingVersion: number;
  propertyVersion: number;
  fields: ActiveFields;
};

type SaveResult<T> = {
  state: 'draft' | 'applied' | 'pending';
  listing: T;
  revision: Revision | null;
};
type EditorSession = {
  revision: Revision | null;
  staged: ListingFile[];
  addressChangeAllowed: boolean;
};

type Listing = {
  id: string;
  version: number;
  title: string;
  description: string;
  price: string | null;
  deal_type: string;
  address?: string;
  terms?: ListingTerms;
  externalMedia?: ListingExternalMedia;
};

type Property = {
  version: number;
  category_code: string;
  attributes: Record<string, unknown>;
  address?: {
    formatted: string;
    latitude?: number;
    longitude?: number;
    regionCode?: string;
  };
};

export type PublishedListingSection =
  'photos' | 'description' | 'property' | 'accessibility';
export type PublishedListingField =
  | 'photo'
  | 'floor_plan'
  | 'description'
  | 'living_area'
  | 'window_view'
  | 'renovation';

type Props<T extends Listing> = {
  listing: T;
  property: Property;
  fields: PropertyField[];
  media: ListingFile[];
  contacts?: ListingContactSettings | null;
  sellerRole?: string | undefined;
  initialSection?: PublishedListingSection | undefined;
  initialField?: PublishedListingField | undefined;
  onCancel: () => void;
  onSaved: (result: SaveResult<T>) => void;
  onDirtyChange: (dirty: boolean) => void;
  onBusyChange: (busy: boolean) => void;
  onSignInRequired: () => void;
};

const mediaPath = (editId: string) => 'v1/media/active-edit/' + editId;

function mediaIds(files: ListingFile[], kind: string) {
  return files.filter((file) => file.kind === kind).map((file) => file.id);
}

// A draft records the edited order before a batch starts. Files accepted by
// the server after that checkpoint are private, but already belong in the UI.
function restoreMedia(
  original: ListingFile[],
  staged: ListingFile[],
  saved?: ActiveMedia,
) {
  const known = new Set([...original, ...staged].map((file) => file.id));
  const photos = (saved?.photoIds ?? mediaIds(original, 'photo')).filter((id) =>
    known.has(id),
  );
  const plans = (
    saved?.floorPlanIds ?? mediaIds(original, 'floor_plan')
  ).filter((id) => known.has(id));
  const selected = new Set([...photos, ...plans]);
  for (const file of staged) {
    if (selected.has(file.id)) continue;
    (file.kind === 'photo' ? photos : plans).push(file.id);
    selected.add(file.id);
  }
  const rotations = Object.fromEntries(
    Object.entries(saved?.rotations ?? {}).filter(([id]) => selected.has(id)),
  );
  return { photoIds: photos, floorPlanIds: plans, rotations };
}

function different(left: unknown, right: unknown) {
  return JSON.stringify(left) !== JSON.stringify(right);
}

// Only facts about the object and seller survive a change of deal.
function retainedTerms(terms: ListingTerms): ListingTerms {
  return Object.fromEntries(
    Object.entries(terms).filter(([key]) =>
      ['houseOffer', 'contactMode', 'contactName'].includes(key),
    ),
  );
}

function recordChanged(
  left: Record<string, unknown>,
  right: Record<string, unknown>,
) {
  return (
    Object.keys(left).length !== Object.keys(right).length ||
    Object.entries(left).some(([key, value]) => different(value, right[key]))
  );
}

export default function PublishedListingEditor<T extends Listing>(
  props: Props<T>,
) {
  const { listing, onCancel, onSignInRequired } = props;
  const path = 'v1/listings/' + listing.id + '/active-edit';
  const heading = useRef<HTMLHeadingElement>(null);
  const [attempt, setAttempt] = useState(0);
  const [session, setSession] = useState<EditorSession>();
  const [loadError, setLoadError] = useState('');
  useEffect(() => {
    heading.current?.focus();
  }, []);
  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const { revision, addressChangeAllowed } = await api<{
          revision: Revision | null;
          addressChangeAllowed?: boolean;
        }>(path);
        const staged =
          revision?.status === 'draft'
            ? await api<ListingFile[]>(mediaPath(revision.id))
            : [];
        if (active)
          setSession({
            revision,
            staged,
            addressChangeAllowed: addressChangeAllowed === true,
          });
      } catch (error) {
        if (!active) return;
        if (error instanceof ApiError && error.status === 401)
          onSignInRequired();
        setLoadError('Не удалось открыть редактор. Попробуйте ещё раз.');
      }
    })();
    return () => {
      active = false;
    };
  }, [attempt, onSignInRequired, path]);

  return (
    <>
      <header className={previewStyles.editorHeader}>
        <h2 className={previewStyles.editorHeading} ref={heading} tabIndex={-1}>
          Редактирование объявления
        </h2>
        <div className={previewStyles.editorMeta}>
          <span>Статус: {listingStatusLabel('published')}</span>
          <Link href={'/listings/' + listing.id}>
            Открыть опубликованное объявление
          </Link>
        </div>
        <p>
          Пока изменения проверяются, в каталоге доступна опубликованная версия.
        </p>
      </header>
      {loadError ? (
        <>
          <p role="alert">{loadError}</p>
          <button
            type="button"
            onClick={() => {
              setLoadError('');
              setAttempt((value) => value + 1);
            }}
          >
            Повторить загрузку
          </button>
          <button type="button" onClick={onCancel}>
            Отмена
          </button>
        </>
      ) : !session ? (
        <p role="status">Загружаем редактор…</p>
      ) : session.revision?.status === 'pending' ? (
        <>
          <p role="status">Правки уже на проверке.</p>
          <button type="button" onClick={onCancel}>
            К объявлению
          </button>
        </>
      ) : !listingModes.some((mode) => mode === listing.deal_type) ||
        (session.revision?.fields.dealType !== undefined &&
          !isListingScenario(
            session.revision.fields.dealType,
            props.property.category_code,
          )) ? (
        <>
          <p role="alert">
            Не удалось определить вид сделки. Проверьте объявление или
            обратитесь в поддержку.
          </p>
          <button type="button" onClick={onCancel}>
            К объявлению
          </button>
        </>
      ) : (
        <PublishedListingForm {...props} path={path} session={session} />
      )}
    </>
  );
}

function PublishedListingForm<T extends Listing>({
  listing,
  property,
  fields,
  media,
  contacts,
  sellerRole,
  initialSection,
  initialField,
  onCancel,
  onSaved,
  onDirtyChange,
  onBusyChange,
  onSignInRequired,
  path,
  session,
}: Props<T> & {
  path: string;
  session: EditorSession;
}) {
  const validation = useEditorValidation();
  const [localFiles, setLocalFiles] = useState<Record<string, File>>({});
  const originalDeal = listing.deal_type;
  const category = property.category_code;
  const availableDeals = listingModes.filter((mode) =>
    isListingScenario(mode, category),
  );
  const originalPhotos = mediaIds(media, 'photo');
  const originalPlans = mediaIds(media, 'floor_plan');
  const initial = session.revision?.fields;
  const form = useRef<HTMLFormElement>(null);
  const openingSection = useRef(initialSection);
  const request = useRef<{ payload: string; key: string }>(null);
  const working = useRef(false);
  const [revision, setRevision] = useState(session.revision);
  const [deal, setDeal] = useState(initial?.dealType ?? originalDeal);
  const apartmentRent = category === 'apartment' && deal === 'long_rent';
  const dealChanged = originalDeal !== deal;
  const [title, setTitle] = useState(
    initial?.title ?? (dealChanged ? '' : listing.title),
  );
  const [description, setDescription] = useState(
    initial?.description ?? (dealChanged ? '' : listing.description),
  );
  const [price, setPrice] = useState(
    initial?.price?.toString() ?? (dealChanged ? '' : (listing.price ?? '')),
  );
  const [terms, setTerms] = useState(() => {
    const original = listing.terms ?? {};
    return cleanListingTerms(
      deal,
      category,
      initial?.terms ?? (dealChanged ? retainedTerms(original) : original),
    );
  });
  const [attributeEdits, setAttributeEdits] = useState<Record<string, string>>(
    {},
  );
  const [addressEdit, setAddressEdit] = useState<PublishedAddressEdit>(() =>
    session.addressChangeAllowed && initial?.address
      ? { address: initial.address }
      : {},
  );
  const currentAddress = property.address;
  const selectedAddress = addressEdit.address;
  const addressChanged = Boolean(
    selectedAddress &&
    (selectedAddress.formatted !==
      (currentAddress?.formatted ?? listing.address) ||
      selectedAddress.regionCode !== currentAddress?.regionCode ||
      selectedAddress.latitude !== currentAddress?.latitude ||
      selectedAddress.longitude !== currentAddress?.longitude),
  );
  const [externalMedia, setExternalMedia] = useState<ListingExternalMedia>(
    () => {
      const saved = { ...listing.externalMedia };
      if (initial?.externalMedia)
        for (const key of ['videoUrl', 'virtualTourUrl'] as const) {
          const value = initial.externalMedia[key];
          if (value === null) delete saved[key];
          else if (value !== undefined) saved[key] = value;
        }
      return saved;
    },
  );
  const [staged, setStaged] = useState(session.staged);
  const [restored] = useState(() =>
    restoreMedia(media, session.staged, initial?.media),
  );
  const [photos, setPhotos] = useState(restored.photoIds);
  const [plans, setPlans] = useState(restored.floorPlanIds);
  const [rotations, setRotations] = useState(restored.rotations);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | ListingContentError>('');
  const [progress, setProgress] = useState<UploadProgress | null>(null);
  const uploadPending =
    progress?.files.some((item) => item.phase !== 'invalid') ?? false;
  const [imageBlocked, setImageBlocked] = useState(false);
  const [mediaError, setMediaError] = useState(false);
  const [conflict, setConflict] = useState(false);
  const stale = Boolean(
    revision &&
    (revision.listingVersion !== listing.version ||
      revision.propertyVersion !== property.version),
  );
  const accountBlocked =
    imageBlocked || (typeof error !== 'string' && error.accountBlocked);
  const locked = busy || stale || conflict || accountBlocked || uploadPending;
  const available = new Map(
    [...media, ...staged].map((file) => [file.id, file]),
  );
  const selectedFiles = (ids: string[], kind: 'photo' | 'floor_plan') =>
    ids.flatMap((id) => {
      const file = available.get(id);
      return file ? [{ ...file, kind }] : [];
    });
  const gallery = [
    ...selectedFiles(photos, 'photo'),
    ...selectedFiles(plans, 'floor_plan'),
  ];
  const editId = revision?.id;
  const privatePreviews = Object.fromEntries(
    staged.map(({ id }) => [id, '/api/' + mediaPath(editId!) + '/' + id + '/']),
  );
  const mediaChanged =
    different(originalPhotos, photos) ||
    different(originalPlans, plans) ||
    Object.keys(rotations).length > 0;
  const mediaProcessing = Boolean(
    mediaChanged &&
    gallery.some(({ state }) => state !== 'ready' && state !== 'failed'),
  );
  const mediaProblem =
    mediaChanged &&
    (mediaError
      ? 'Обновите состояние файлов.'
      : mediaProcessing
        ? 'Дождитесь обработки фотографий и планировки.'
        : photos.length < 3
          ? `Оставьте минимум три фотографии, прошедшие проверку. Не хватает: ${3 - photos.length}.`
          : photos.length > 21
            ? 'Оставьте до 21 фотографии. Уберите лишние снимки перед сохранением.'
            : plans.length > 100
              ? 'Оставьте не больше 100 планировок.'
              : gallery.length !== photos.length + plans.length ||
                  gallery.some((file) => !hasReadyPreview(file))
                ? 'Удалите файлы с ошибкой обработки или загрузите замену.'
                : undefined);
  const visibleFields = dealAttributeFields(fields, deal);
  const savedAttributes = initial?.attributes ?? property.attributes;
  const attributeInputs = cleanListingAttributes<Record<string, unknown>>(
    deal,
    category,
    { ...savedAttributes, ...attributeEdits },
  );
  const commercialType = attributeInputs.commercial_property_type;
  const visibleAttributes = listingAttributeFields(
    property.category_code,
    visibleFields,
    commercialType,
    attributeInputs,
    deal,
  );
  const attributes = { ...attributeInputs };
  for (const field of visibleAttributes) {
    const raw = attributeEdits[field.code];
    if (raw === undefined) continue;
    const value = raw.trim();
    if (!value) delete attributes[field.code];
    else
      attributes[field.code] =
        field.kind === 'number'
          ? Number(value.replace(/\s/gu, '').replace(',', '.'))
          : field.kind === 'boolean'
            ? value === 'true'
            : value;
  }
  const changedAttributes = recordChanged(
    attributes,
    dealChanged
      ? property.attributes
      : cleanListingAttributes(deal, category, property.attributes),
  );
  const fieldIssues = attributeIssues(
    visibleAttributes,
    attributeInputs,
    property.category_code === 'commercial' &&
      commercialType === commercialLand,
    savedAttributes.building_year,
  );
  const priceValue = Number(price);
  const offer = offerIssues(title, priceValue);
  const shownOffer = validation.filter(offer);
  const conditions = termsIssues(
    deal,
    terms,
    externalMedia,
    dealChanged,
    property.category_code,
  );
  const links = mediaChanges(externalMedia, listing.externalMedia);
  const cleanTerms = cleanListingTerms(deal, category, terms);
  const termsChanged =
    dealChanged ||
    recordChanged(
      cleanTerms,
      cleanListingTerms(deal, category, listing.terms ?? {}),
    );
  const selectedDeal = availableDeals.find((mode) => mode === deal);
  const updates: ActiveFields = {
    // A changed deal has no implicit title, description or price on reopen.
    ...((dealChanged || title.trim() !== listing.title) && {
      title: title.trim(),
    }),
    ...((dealChanged || description !== listing.description) && {
      description,
    }),
    ...((dealChanged || priceValue !== Number(listing.price)) && {
      price: priceValue,
    }),
    ...(dealChanged && selectedDeal && { dealType: selectedDeal }),
    ...(termsChanged && { terms: cleanTerms }),
    ...(Object.keys(links).length > 0 && { externalMedia: links }),
    ...(changedAttributes && { attributes }),
    ...(addressChanged && selectedAddress && { address: selectedAddress }),
    ...(mediaChanged && {
      media: { photoIds: photos, floorPlanIds: plans, rotations },
    }),
  };
  const resetDraftAddress = Boolean(
    session.addressChangeAllowed &&
    initial?.address &&
    !addressChanged &&
    !addressEdit.needsSelection,
  );
  const dirty = Object.keys(updates).length > 0 || resetDraftAddress;
  const [generating, setGenerating] = useState(false);
  const textIssue = descriptionError(description);
  const textBlocked = Boolean(
    textIssue || descriptionError(title) || generating,
  );
  const warning = useListingContentWarning(
    title,
    description,
    !locked &&
      !textBlocked &&
      typeof error === 'string' &&
      (updates.title !== undefined || updates.description !== undefined),
  );
  function clearContentError() {
    if (typeof error !== 'string' && !accountBlocked) setError('');
  }
  function syncStaged(files: ListingFile[]) {
    const detectedPlans = files
      .filter(
        ({ id, kind, state }) =>
          state === 'ready' &&
          kind === 'floor_plan' &&
          photos.includes(id) &&
          staged.some((file) => file.id === id && file.state !== 'ready'),
      )
      .map(({ id }) => id);
    if (detectedPlans.length > 0) {
      setPhotos((ids) => ids.filter((id) => !detectedPlans.includes(id)));
      setPlans((ids) => [
        ...ids,
        ...detectedPlans.filter((id) => !ids.includes(id)),
      ]);
    }
    setStaged(files);
  }
  const syncStagedAfterPoll = useEffectEvent(syncStaged);

  useEffect(() => {
    onDirtyChange(
      dirty || Boolean(editId) || Boolean(addressEdit.needsSelection),
    );
    return () => onDirtyChange(false);
  }, [dirty, editId, addressEdit.needsSelection, onDirtyChange]);

  useEffect(() => {
    if (!editId || !mediaProcessing || mediaError || busy) return;
    let current = true;
    const timeout = window.setTimeout(() => {
      void api<ListingFile[]>(mediaPath(editId))
        .then((files) => {
          if (current) syncStagedAfterPoll(files);
        })
        .catch(() => {
          if (current) setMediaError(true);
        });
    }, 2000);
    return () => {
      current = false;
      window.clearTimeout(timeout);
    };
  }, [busy, editId, mediaError, mediaProcessing, staged]);

  async function run(action: () => Promise<void>) {
    if (working.current) return;
    working.current = true;
    setBusy(true);
    onBusyChange(true);
    setError('');
    try {
      await action();
    } catch (failure) {
      if (failure instanceof ListingContentError) {
        request.current = null;
        setError(failure);
        return;
      }
      if (failure instanceof ApiError) {
        if (failure.status === 401) onSignInRequired();
        if (failure.status === 409) {
          setConflict(true);
          setError(
            'Объявление или черновик изменились. Скопируйте нужные правки и откройте объявление заново.',
          );
          return;
        }
      }
      setError(
        failure instanceof Error
          ? failure.message
          : 'Не удалось сохранить правки.',
      );
    } finally {
      working.current = false;
      setBusy(false);
      onBusyChange(false);
    }
  }

  async function write(mode: 'draft' | 'submit', changes: ActiveFields = {}) {
    const payload = {
      version: listing.version,
      propertyVersion: property.version,
      mode,
      ...(revision && {
        revision: { id: revision.id, version: revision.version },
      }),
      ...changes,
    };
    const fingerprint = JSON.stringify(payload);
    if (request.current?.payload !== fingerprint)
      request.current = { payload: fingerprint, key: crypto.randomUUID() };
    return api<SaveResult<T>>(path, 'PATCH', payload, {
      idempotencyKey: request.current.key,
    });
  }

  async function addFiles(files: File[], kind: 'photo' | 'floor_plan') {
    if (!files.length || locked) return;
    await run(async () => {
      if (kind === 'photo' && files.length > 21 - photos.length)
        throw new Error('Можно добавить до 21 фотографии.');
      if (kind === 'floor_plan' && (files.length > 1 || plans.length >= 100))
        throw new Error(
          'Выберите один файл планировки. Всего можно добавить до 100 файлов.',
        );
      const batch = {
        total: files.length,
        files: listingUploadSelection(files),
        kind,
      };
      setProgress(batch);
      await sendBatch(batch);
    });
  }

  async function sendBatch(batch: UploadProgress) {
    const { kind } = batch;
    let current = revision;
    const selection = { photoIds: photos, floorPlanIds: plans, rotations };
    let checkpoint = different(
      selection,
      restoreMedia(media, staged, current?.fields.media),
    );
    for (const item of batch.files) {
      if (item.phase === 'invalid') continue;
      function mark(update: Partial<UploadFile>) {
        setProgress(
          (previous) =>
            previous && {
              ...previous,
              files: previous.files.map((entry) =>
                entry.key === item.key ? { ...entry, ...update } : entry,
              ),
            },
        );
      }
      mark({ phase: 'reading', message: '' });
      let file: File;
      let base64: string;
      try {
        file = await prepareListingFile(item.file);
        base64 = await readListingFile(file);
      } catch (issue) {
        if (issue instanceof InvalidListingFile) {
          mark({ phase: 'invalid', message: issue.message });
          continue;
        }
        mark({ phase: 'error' });
        throw issue;
      }
      let attempt: Awaited<ReturnType<typeof listingUploadAttempt>> | undefined;
      try {
        if (!current || checkpoint) {
          current = (
            await write('draft', {
              ...current?.fields,
              ...(!current &&
                addressChanged &&
                selectedAddress && { address: selectedAddress }),
              ...(checkpoint && { media: selection }),
            })
          ).revision;
          if (!current)
            throw new Error('Не удалось создать черновик для загрузки файлов.');
          setRevision(current);
          checkpoint = false;
        }
        mark({ phase: 'sending', file });
        attempt = await listingUploadAttempt(
          current.id,
          kind,
          file,
          base64,
          item.key,
        );
        const result = await api<{
          id: string;
          state: string;
          kind?: 'photo' | 'floor_plan';
        }>(
          mediaPath(current.id),
          'POST',
          { kind, filename: file.name, mime: file.type, base64 },
          { idempotencyKey: attempt.key },
        );
        if (!result.id)
          throw new Error('Сервер не вернул идентификатор файла.');
        attempt.clear();
        const acceptedKind = result.kind ?? kind;
        setLocalFiles((previous) => ({ ...previous, [result.id]: file }));
        setStaged((previous) => [
          ...previous.filter(({ id }) => id !== result.id),
          { ...result, kind: acceptedKind },
        ]);
        (acceptedKind === 'photo' ? setPlans : setPhotos)((previous) =>
          previous.filter((id) => id !== result.id),
        );
        (acceptedKind === 'photo' ? setPhotos : setPlans)((previous) =>
          previous.includes(result.id) ? previous : [...previous, result.id],
        );
        setProgress(
          (previous) =>
            previous && {
              ...previous,
              files: previous.files.filter((entry) => entry.key !== item.key),
            },
        );
      } catch (issue) {
        if (
          attempt &&
          issue instanceof ApiError &&
          [400, 413, 415, 422].includes(issue.status)
        ) {
          attempt.clear();
          mark({
            phase: 'invalid',
            message: issue.message,
            ...(issue instanceof ListingImageError && { rejection: issue }),
          });
          if (issue instanceof ListingImageError && issue.accountBlocked) {
            setImageBlocked(true);
            setProgress(
              (previous) =>
                previous && {
                  ...previous,
                  files: previous.files.map((entry) =>
                    entry.phase === 'waiting'
                      ? {
                          ...entry,
                          phase: 'invalid',
                          message: 'Загрузка остановлена.',
                        }
                      : entry,
                  ),
                },
            );
            return;
          }
          continue;
        }
        if (attempt && issue instanceof ApiError && issue.status === 409) {
          attempt.clear();
          mark({ phase: 'error', message: issue.message });
          return;
        }
        mark({
          phase:
            attempt &&
            (!(issue instanceof ApiError) ||
              issue.status >= 500 ||
              issue.status === 408)
              ? 'uncertain'
              : 'error',
        });
        throw issue;
      }
    }
  }

  function cancelBatch(batch: UploadProgress) {
    if (!editId || !batch.files.some(({ phase }) => phase === 'uncertain')) {
      setProgress(null);
      setError('');
      return;
    }
    // A vanished response can still mean a successful upload. Reconcile
    // against staged assets without restoring a locally removed original.
    void run(async () => {
      const current = await api<ListingFile[]>(mediaPath(editId));
      const recovered = restoreMedia(media, current, {
        photoIds: photos,
        floorPlanIds: plans,
        rotations,
      });
      setPhotos(recovered.photoIds);
      setPlans(recovered.floorPlanIds);
      setRotations(recovered.rotations);
      syncStaged(current);
      setProgress(null);
    });
  }

  function selectSection(
    key: string,
    field?: PublishedListingField,
    block: ScrollLogicalPosition = 'center',
  ) {
    const target = form.current?.querySelector<HTMLElement>(
      '[data-listing-section="' + key + '"]',
    );
    if (!target) return;
    const control = field
      ? Array.from(
          target.querySelectorAll<
            HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement
          >(
            'input:not([type="hidden"]):not(:disabled), select:not(:disabled), textarea:not(:disabled)',
          ),
        ).find((candidate) => {
          if (candidate.closest('[hidden]')) return false;
          if (candidate instanceof HTMLInputElement) {
            if (candidate.type === 'radio' && !candidate.value) return false;
            if (candidate.type === 'file') {
              return field === candidate.dataset.mediaKind;
            }
          }
          return candidate.name === field;
        })
      : undefined;
    const focusTarget =
      control ??
      target.querySelector<HTMLElement>('[data-editor-heading]') ??
      target;
    revealField(focusTarget);
    focusTarget.focus({ preventScroll: true });
    focusTarget.scrollIntoView?.({ block });
  }

  const selectOpeningSection = useEffectEvent(() => {
    const key = openingSection.current;
    openingSection.current = undefined;
    if (key && !locked)
      selectSection(key, initialField, initialField ? 'center' : 'start');
  });
  useLayoutEffect(() => {
    selectOpeningSection();
  }, []);

  function changeAttribute(code: string, value: string) {
    setAttributeEdits((previous) => ({ ...previous, [code]: value }));
  }

  function changeDeal(value: string) {
    const next = availableDeals.find((mode) => mode === value);
    if (!next || next === deal) return;
    setError('');
    validation.reset();
    setDeal(next);
    setPrice('');
    setTitle('');
    setDescription('');
    setGenerating(false);
    setTerms(cleanListingTerms(next, category, retainedTerms(terms)));
  }

  function removeFile(item: ListingFile) {
    function detach() {
      (item.kind === 'photo' ? setPhotos : setPlans)((ids) =>
        ids.filter((id) => id !== item.id),
      );
      setRotations((previous) => {
        const next = { ...previous };
        delete next[item.id];
        return next;
      });
    }
    if (editId && privatePreviews[item.id]) {
      void run(async () => {
        await api(mediaPath(editId) + '/' + item.id, 'DELETE');
        setLocalFiles((previous) => {
          const next = { ...previous };
          delete next[item.id];
          return next;
        });
        setStaged((previous) => previous.filter(({ id }) => id !== item.id));
        detach();
      });
    } else {
      detach();
    }
  }

  function changeFileKind(item: ListingFile, kind: 'photo' | 'floor_plan') {
    if (
      locked ||
      working.current ||
      !hasReadyPreview(item) ||
      item.kind === kind
    )
      return;
    if (kind === 'photo' && photos.length >= 21) {
      setError('Можно добавить до 21 фотографии.');
      return;
    }
    if (kind === 'floor_plan' && plans.length >= 100) {
      setError('Можно добавить до 100 планировок.');
      return;
    }
    setError('');
    if (kind === 'photo') {
      setPlans((ids) => ids.filter((id) => id !== item.id));
      setPhotos((ids) => [...ids, item.id]);
    } else {
      setPhotos((ids) => ids.filter((id) => id !== item.id));
      setPlans((ids) => [...ids, item.id]);
    }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (locked || !dirty || addressEdit.needsSelection || textBlocked) return;
    const problem =
      ((dealChanged || updates.title !== undefined) && offer.title) ||
      ((dealChanged || updates.price !== undefined) && offer.price) ||
      ((updates.terms || updates.dealType || updates.externalMedia) &&
        Object.values(conditions)[0]) ||
      ((changedAttributes || dealChanged) && Object.values(fieldIssues)[0]) ||
      ((dealChanged || updates.description !== undefined) &&
        description.trim().length < 15 &&
        'Добавьте описание от 15 символов.') ||
      mediaProblem;
    if (problem) {
      setError(problem);
      validation.check(form.current);
      return;
    }
    void run(async () => {
      const result = await write('submit', updates);
      if (result.state === 'draft')
        throw new Error('Правки остались в черновике. Повторите сохранение.');
      onSaved(result);
    });
  }

  function cancel() {
    if (
      (dirty || revision || addressEdit.needsSelection) &&
      !window.confirm('Выйти из редактора и отменить несохранённые изменения?')
    )
      return;
    if (!revision) {
      onCancel();
      return;
    }
    void run(async () => {
      await api(path, 'DELETE', { id: revision.id, version: revision.version });
      onCancel();
    });
  }

  const transportFields = usesApartmentSteps(deal, category)
    ? visibleAttributes.filter(({ code }) => metroAttributeCodes.includes(code))
    : [];
  const foldTransport =
    apartmentRent && !transportFields.some((field) => field.required);
  const editorAddress = selectedAddress ?? currentAddress;
  const coverPhoto = photos[0] ? available.get(photos[0]) : undefined;
  const cover =
    coverPhoto && hasReadyPreview(coverPhoto)
      ? {
          id: coverPhoto.id,
          url:
            (privatePreviews[coverPhoto.id] ??
              '/api/v1/media/' + coverPhoto.id + '/') +
            'small' +
            (coverPhoto.rotation ? '?rotation=' + coverPhoto.rotation : ''),
          rotation:
            (rotations[coverPhoto.id] ?? coverPhoto.rotation ?? 0) -
            (coverPhoto.rotation ?? 0),
        }
      : undefined;
  const stationPoint =
    typeof editorAddress?.latitude === 'number' &&
    typeof editorAddress.longitude === 'number'
      ? { lat: editorAddress.latitude, lon: editorAddress.longitude }
      : undefined;
  const detailsFields = visibleAttributes.filter(
    (field) =>
      !transportFields.includes(field) && !isAccessibilityField(field.code),
  );
  const accessible = accessibilityFields(visibleAttributes);
  const previewId = 'published-listing-preview-' + listing.id;
  const headingId = 'published-edit-' + listing.id;
  const warningId = warning ? headingId + '-content-warning' : undefined;
  const propertyLabel = isApartmentCategory(category)
    ? 'Параметры квартиры'
    : 'Характеристики';
  const photosEditor = (
    <section
      aria-labelledby={headingId + '-photos'}
      data-listing-section="photos"
      className={previewStyles.editorBlock}
    >
      <h3 id={headingId + '-photos'} data-editor-heading tabIndex={-1}>
        Фото
      </h3>
      {progress && (
        <ListingUploadProgress
          progress={progress}
          disabled={busy || conflict || stale || accountBlocked}
          onDismiss={(key) =>
            setProgress((batch) => {
              if (!batch) return null;
              const files = batch.files.filter((item) => item.key !== key);
              return files.length
                ? { ...batch, files, dismissed: (batch.dismissed ?? 0) + 1 }
                : null;
            })
          }
          onRetry={() => void run(() => sendBatch(progress))}
          onCancel={() => cancelBatch(progress)}
        />
      )}
      {imageBlocked &&
        !progress?.files.some((item) => item.rejection?.accountBlocked) && (
          <p role="alert">Аккаунт заблокирован</p>
        )}
      <ListingMediaGallery
        category={property.category_code}
        photoLayout="dropzone"
        media={gallery}
        photoCount={photos.length}
        refreshNeeded={false}
        editable
        removalDisabled={locked}
        privatePreviews={privatePreviews}
        localFiles={localFiles}
        previewRotations={rotations}
        onAddPhotos={(files) => void addFiles(files, 'photo')}
        onAddFloorPlan={(files) => void addFiles(files, 'floor_plan')}
        onOrder={(order) =>
          setPhotos([...order, ...photos.filter((id) => !order.includes(id))])
        }
        onChangeKind={changeFileKind}
        onRotate={(item, rotation) => {
          const next = { ...rotations };
          if (rotation === (item.rotation ?? 0)) delete next[item.id];
          else next[item.id] = rotation;
          setRotations(next);
        }}
        onRemove={removeFile}
      />
      <ListingExternalMediaFields
        value={externalMedia}
        onChange={setExternalMedia}
      />
    </section>
  );

  return (
    <div className={shell.editor}>
      <div className={previewStyles.split}>
        <form
          id={headingId + '-form'}
          onBlurCapture={validation.onBlurCapture}
          ref={form}
          className={styles.fields + ' ' + previewStyles.formColumn}
          noValidate
          onSubmit={submit}
          onChange={clearContentError}
        >
          <fieldset className={previewStyles.editorSections} disabled={busy}>
            <section
              aria-labelledby={headingId + '-title'}
              data-listing-section="title"
              className={previewStyles.editorBlock}
            >
              <h3 id={headingId + '-title'}>Заголовок</h3>
              <label>
                Название
                <input
                  name="title"
                  minLength={title.trim() ? 3 : undefined}
                  maxLength={200}
                  value={title}
                  aria-invalid={shownOffer.title ? true : undefined}
                  aria-describedby={
                    [headingId + '-title-note', warningId]
                      .filter(Boolean)
                      .join(' ') || undefined
                  }
                  onChange={(event) => setTitle(event.target.value)}
                />
              </label>
              <small
                id={headingId + '-title-note'}
                className={shownOffer.title ? styles.help : undefined}
              >
                {shownOffer.title || 'Необязательно'}
              </small>
            </section>
            <section
              aria-labelledby={headingId + '-description'}
              data-listing-section="description"
              className={previewStyles.editorBlock}
            >
              <h3
                id={headingId + '-description'}
                data-editor-heading
                tabIndex={-1}
              >
                Описание
              </h3>
              <RequiredCard
                title="Об объекте"
                icon={FileText}
                enabled={apartmentRent}
              >
                <ListingDescriptionField
                  key={deal}
                  listingId={listing.id}
                  facts={{
                    title,
                    deal,
                    price,
                    category: property.category_code,
                    address: editorAddress?.formatted ?? listing.address ?? '',
                    attributes: attributeInputs,
                  }}
                  value={description}
                  issue={
                    validation.show('description')
                      ? textIssue ||
                        (description.trim().length < 15
                          ? 'Добавьте описание от 15 символов.'
                          : null)
                      : null
                  }
                  warningId={warningId}
                  disabled={locked}
                  onChange={(value) => {
                    clearContentError();
                    setDescription(value);
                  }}
                  onGenerating={setGenerating}
                />
              </RequiredCard>
              {warning && (
                <ListingContentAlert id={warningId} issue={warning} />
              )}
            </section>
            <section
              aria-labelledby={headingId + '-price'}
              data-listing-section="price"
              className={previewStyles.editorBlock}
            >
              <h3 id={headingId + '-price'}>Цена и условия</h3>
              <RequiredCard
                title="Цена в месяц"
                icon={RussianRuble}
                enabled={apartmentRent}
              >
                <label>
                  {!apartmentRent &&
                    (deal === 'long_rent'
                      ? 'Цена, ₽ в месяц'
                      : deal === 'short_rent'
                        ? 'Цена, ₽ за сутки'
                        : 'Цена, ₽')}
                  <ListingMeasureInput
                    kind="price"
                    name="price"
                    aria-label={apartmentRent ? 'Цена, ₽ в месяц' : undefined}
                    required
                    value={price}
                    aria-invalid={shownOffer.price ? true : undefined}
                    aria-describedby={
                      shownOffer.price ? headingId + '-price-error' : undefined
                    }
                    onValueChange={setPrice}
                  />
                </label>
                {shownOffer.price && (
                  <small
                    id={headingId + '-price-error'}
                    className={styles.help}
                  >
                    {shownOffer.price}
                  </small>
                )}
              </RequiredCard>
              <EditorSection enabled={!apartmentRent} label="Условия сделки">
                <ListingTermsFields
                  sapphire
                  category={property.category_code}
                  area={attributeInputs.area}
                  roomArea={attributeInputs.room_area}
                  onPriceChange={setPrice}
                  sellerRole={sellerRole}
                  price={priceValue}
                  deal={deal}
                  terms={terms}
                  issues={validation.filter(conditions)}
                  onChange={setTerms}
                />
              </EditorSection>
            </section>
            {photosEditor}
            <section
              aria-label="Характеристики"
              data-listing-section="property"
              className={previewStyles.editorBlock}
            >
              <h3 data-editor-heading tabIndex={-1}>
                Характеристики
              </h3>
              <EditorSection enabled={!apartmentRent} label="Адрес и транспорт">
                <section data-listing-section="deal" className={styles.target}>
                  <RequiredCard
                    enabled={apartmentRent}
                    title="Сделка и адрес"
                    icon={MapPin}
                  >
                    <label>
                      Вид сделки
                      <select
                        value={deal}
                        onChange={(event) => changeDeal(event.target.value)}
                      >
                        {!selectedDeal && (
                          <option value={originalDeal} disabled>
                            {dealLabel(originalDeal)}
                          </option>
                        )}
                        {availableDeals.map((option) => (
                          <option key={option} value={option}>
                            {dealLabel(option)}
                          </option>
                        ))}
                      </select>
                    </label>
                    {dealChanged && (!price || !description) && (
                      <p>Укажите описание и цену для новой сделки.</p>
                    )}
                    {session.addressChangeAllowed ? (
                      <PublishedListingAddress
                        currentAddress={
                          currentAddress?.formatted ?? listing.address
                        }
                        value={addressEdit}
                        onChange={setAddressEdit}
                        onSignInRequired={onSignInRequired}
                      />
                    ) : (
                      <>
                        <p>
                          Адрес объекта:{' '}
                          {currentAddress?.formatted ?? listing.address}
                        </p>
                        <p>Адрес сохранённого объявления изменить нельзя.</p>
                      </>
                    )}
                  </RequiredCard>
                  {transportFields.length > 0 && stationPoint && (
                    <>
                      {addressChanged && (
                        <p>
                          Проверьте выбранные станции и время в пути от нового
                          адреса.
                        </p>
                      )}
                      <ListingStationChoices
                        collapsible={foldTransport}
                        point={stationPoint}
                        regionCode={editorAddress?.regionCode}
                        attributes={attributeInputs}
                        disabled={busy}
                        onChange={(patch) =>
                          setAttributeEdits((previous) => ({
                            ...previous,
                            ...patch,
                          }))
                        }
                      />
                    </>
                  )}
                  {transportFields.length > 0 && !stationPoint && (
                    <ExtraCard
                      title="Метро и МЦД"
                      icon={TrainFront}
                      enabled={foldTransport}
                      answers={transportFields.map(
                        ({ code }) => attributeInputs[code],
                      )}
                      error={transportFields.some(
                        ({ code }) =>
                          !!fieldIssues[code] && validation.show(code),
                      )}
                    >
                      <ListingPropertyFields
                        ownerEditor
                        sapphire
                        deal={deal}
                        legend="Метро и МЦД"
                        category={property.category_code}
                        attributes={attributeInputs}
                        propertyFields={transportFields}
                        commercialType={commercialType}
                        issues={validation.filter(fieldIssues)}
                        disabled={busy}
                        dirty={false}
                        onFieldChange={changeAttribute}
                      />
                    </ExtraCard>
                  )}
                </section>
              </EditorSection>
              {detailsFields.length > 0 && (
                <EditorSection
                  enabled={!apartmentRent}
                  label="Параметры объекта"
                >
                  <ListingPropertyFields
                    ownerEditor
                    sapphire
                    apartmentSteps={isApartmentCategory(category)}
                    category={property.category_code}
                    deal={deal}
                    legend={propertyLabel}
                    attributes={attributeInputs}
                    propertyFields={detailsFields}
                    commercialType={commercialType}
                    issues={validation.filter(fieldIssues)}
                    disabled={busy}
                    dirty={false}
                    onFieldChange={changeAttribute}
                  />
                </EditorSection>
              )}
              {accessible.length > 0 && (
                <EditorSection enabled={!apartmentRent} label="Доступная среда">
                  <ExtraCard
                    title={accessibilityLegend}
                    icon={Accessibility}
                    enabled={
                      apartmentRent &&
                      !accessible.some((field) => field.required)
                    }
                    answers={accessible.map(
                      ({ code }) => attributeInputs[code],
                    )}
                    error={accessible.some(
                      ({ code }) =>
                        !!fieldIssues[code] && validation.show(code),
                    )}
                  >
                    <section
                      data-listing-section="accessibility"
                      className={styles.target}
                    >
                      <h4 data-editor-heading tabIndex={-1}>
                        {accessibilityLegend}
                      </h4>
                      <ListingAccessibilityFields
                        fields={accessible}
                        attributes={attributeInputs}
                        issues={validation.filter(fieldIssues)}
                        onFieldChange={changeAttribute}
                      />
                    </section>
                  </ExtraCard>
                </EditorSection>
              )}
            </section>
            <section
              className={previewStyles.editorBlock}
              data-listing-section="contacts"
            >
              <h3>Контакты</h3>
              {contacts?.canEdit ? (
                <ContactPreferences
                  allowChoice={contacts.profileMode === 'both'}
                  disabled={locked}
                  terms={terms}
                  onChange={setTerms}
                />
              ) : contacts ? (
                <p>{contactModes[contacts.mode]}</p>
              ) : null}
              <Link
                href="/account?section=contacts"
                target="_blank"
                rel="noopener noreferrer"
              >
                Настройки связи в профиле
              </Link>
            </section>
          </fieldset>
          {mediaError && editId && (
            <button
              type="button"
              disabled={busy}
              onClick={() =>
                void run(async () => {
                  syncStaged(await api<ListingFile[]>(mediaPath(editId)));
                  setMediaError(false);
                })
              }
            >
              Обновить состояние файлов
            </button>
          )}
          {mediaProblem && <p role="status">{mediaProblem}</p>}
          {stale && (
            <p role="alert">
              Опубликованное объявление изменилось. Отмените этот черновик,
              чтобы начать с актуальных данных.
            </p>
          )}
          {typeof error !== 'string' ? (
            <ListingContentAlert issue={error} />
          ) : (
            error && <p role="alert">{error}</p>
          )}
          {conflict && (
            <button type="button" onClick={onCancel}>
              К объявлению
            </button>
          )}
          {busy && <p role="status">Выполняем действие…</p>}
        </form>
        <PublicationLivePreview
          id={previewId}
          category={category}
          terms={terms}
          title={title}
          deal={deal}
          address={editorAddress?.formatted ?? listing.address}
          price={price}
          attributes={attributeInputs}
          localRotation={
            coverPhoto && (rotations[coverPhoto.id] ?? coverPhoto.rotation)
          }
          coverFile={
            coverPhoto &&
            coverPhoto.state !== 'ready' &&
            coverPhoto.state !== 'rejected' &&
            coverPhoto.state !== 'failed'
              ? localFiles[coverPhoto.id]
              : undefined
          }
          cover={cover}
          description={description}
          edit={{
            title: (value) => {
              clearContentError();
              setTitle(value);
            },
            price: setPrice,
            description: (value) => {
              clearContentError();
              setDescription(value);
            },
            disabled: locked,
            titleLimit: 200,
            descriptionLimit: 3000,
          }}
        />
      </div>
      <EditorBar
        category={category}
        form={headingId + '-form'}
        previewId={previewId}
        photos={photos.length}
        deal={deal}
        terms={terms}
        description={description}
        issues={offer}
        busy={busy}
        onExit={cancel}
        disabled={
          locked ||
          textBlocked ||
          !dirty ||
          Boolean(mediaProblem) ||
          Boolean(addressEdit.needsSelection)
        }
      />
    </div>
  );
}
