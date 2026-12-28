'use client';
import { compactPhoto } from '../lib/compact-photo';
import {
  usePhotoRefusals,
  RefusedPhotos,
  type Refusal,
} from './draft-photo-refusals';
import { recordStatisticsGoal } from '../lib/metrika';
import {
  cleanListingAttributes,
  cleanListingTerms,
  listingModes,
} from '@raui/types/product';
import { dealLabel, formatListingPrice } from '../lib/labels';
import { pendingContactStep } from '../lib/pending-contact-step';
import {
  clearPublishIntent,
  listingCreationHref,
  listingCreationPath,
} from '../lib/publish-intent';
import { hasListingContacts } from '../lib/listing-permissions';
import { duplicateListingDraft } from '../lib/listing-inventory-actions';
import { feedbackIdentityEvent } from '../lib/feedback-draft';
import {
  useCallback,
  useEffect,
  useEffectEvent,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import Link from 'next/link';
import { flushSync } from 'react-dom';
import {
  listingUploadAttempt,
  listingBatchPending,
  type PhotoUploadSlot,
} from '../lib/listing-upload-attempt';
import {
  InvalidListingFile,
  listingUploadSelection,
  runListingUploads,
  prepareListingFile,
  readListingFile,
} from '../lib/listing-upload-files';
import { useBeforeUnload } from '../lib/use-before-unload';
import ListingPublicationActions from './listing-publication-actions';
import { ListingContentAlert } from './listing-content-alert';
import { descriptionError } from '@raui/config/listing-text';
import { ArrowLeft, CloudCheck, Plus, RefreshCw, Video } from 'lucide-react';
import { ExtraCard } from './listing-field-card';
import BrandLogo from './brand-logo';
import { CardActivity, listingCounters } from './cabinet-inventory-grid';
import ListingActivity from './listing-activity';
import ListingActivityDrawer from './listing-activity-drawer';
import PublishedListingEditor, {
  type PublishedListingField,
  type PublishedListingSection,
} from './published-listing-editor';
import PublicationLivePreview from './publication-live-preview';
import livePreviewStyles from './publication-live-preview.module.css';
import ListingRowPrice from './listing-row-price';
import ListingMediaGallery from './listing-media-gallery';
import ListingModerationActions from './listing-moderation-actions';
import ListingModerationHints from './listing-moderation-hints';
import ListingUploadProgress, {
  type UploadProgress,
  type UploadFile,
} from './listing-upload-progress';
import {
  api,
  ApiError,
  ListingContentError,
  ListingImageError,
  ListingContactSelectionChangedError,
} from '../lib/client';
import SavedListingPreview from './saved-listing-preview';
import ListingContacts from './listing-contacts';
import {
  getListingContactSettings,
  visiblePhones,
  type ListingContactSettings,
  hasPublicationContact,
} from '../lib/contact-settings';
import ListingEditorStatus from './listing-editor-status';
import SavedListingsList from './saved-listings-list';
import type { CabinetInventoryView } from './cabinet-listing-filters';
import type {
  ListingSelectionAction,
  ListingSelectionResult,
} from './listing-selection-toolbar';
import { useListingPromotions } from './listing-promotion';
import PartnerDesk from './partner-desk';
import {
  isWorkspaceRole,
  type WorkspaceAccess,
  type WorkspaceRole,
} from '../lib/account-workspace';
import InventoryFeeds, { type FeedIdentity } from './inventory-feeds';
import ListingQuality from './listing-quality';
import feedStyles from './inventory-feeds.module.css';
import ListingSummary from './listing-summary';
import {
  cabinetStatusFilter,
  inventoryHref,
  isListingId,
  isCorrectionSection,
} from '../lib/listings-entry';
import PublicationDeadline, {
  publicationDeadline,
} from './publication-deadline';
import {
  commercialLand,
  listingAttributeName,
  dealAttributeFields,
  listingAttributeFields,
} from '../lib/listing-attribute-fields';
import NewListing from './new-listing';
import listingStepStyles from './new-listing.module.css';
import {
  isApartmentCategory,
  ListingCreationMeter,
  ListingCreationProgress,
  propertyStepTitle,
} from './listing-creation-progress';
import creationStyles from './listing-creation-progress.module.css';
import finishStyles from './listing-creation-finish.module.css';
import {
  hasReadyPreview,
  mediaReadyForModeration,
  photoHint,
  readyListingPhotos,
  type ListingFile as Media,
} from '../lib/listing-photo-order';
import ListingChecklist, { type ListingSection } from './listing-checklist';
import {
  ContactPreferences,
  EditorBar,
  EditorSection,
  revealField,
  listingInputTarget,
  useEditorValidation,
} from './listing-editor-shell';
import shell from './listing-editor-shell.module.css';
import editorStyles from './listing-checklist.module.css';
import { DraftSavedAt } from './listing-form-drafts';
import { listingDraftHeading } from '../lib/listing-draft-heading';
import {
  attributeIssues,
  offerIssues,
  termsIssues,
  usesApartmentSteps,
} from '../lib/listing-form-validation';
import type { ListingTerms } from './listing-terms';
import ListingExternalMediaFields from './listing-external-media-fields';
import {
  externalMediaError,
  mediaChanges,
  type ListingExternalMedia,
} from '../lib/listing-external-media';
import ListingOfferFields from './listing-offer-fields';
import ListingPropertyFields, {
  metroAttributeCodes,
  type PropertyField,
} from './listing-property-fields';
import ListingStationChoices from './listing-station-choices';
interface Listing {
  id: string;
  address?: string;
  area?: string | null;
  floor?: string | null;
  floors?: string | null;
  rooms?: string | null;
  living_area?: string | null;
  cover_photo_id?: string | null;
  photo_ids?: string[];
  daily_views?: number[] | null;
  cabinet_metro?: {
    name: string;
    walk_minutes?: string | number | null;
    transit_minutes?: string | number | null;
  }[];
  cabinet_locality?: string | null;
  cabinet_latitude?: number | null;
  cabinet_longitude?: number | null;
  property_id?: string;
  organization_id?: string | null;
  seller_id?: string | null;
  title: string;
  price: string | null;
  description: string;
  status: string;
  publication_expired?: boolean;
  can_restore_archive?: boolean;
  published_at?: string | null;
  unpublished_at?: string | null;
  updated_at?: string;
  views?: number;
  favorites?: number;
  contact_reveals?: number | null;
  recorded_views?: number | null;
  lifetime_inquiries?: number | null;
  recorded_favorite_additions?: number | null;
  recorded_call_clicks?: number | null;
  version: number;
  deal_type: string;
  terms?: ListingTerms;
  externalMedia?: ListingExternalMedia;
}

type PhotoRevision = {
  listingId: string;
  baseVersion: number;
  version: number | null;
  mediaIds: string[];
  photoOrder?: string[];
};
type InventoryOrigin = { listingId: string; top: number };
const inventoryEntrySelector = '[data-listing-row], tr';

function inventoryTitle(listingId: string) {
  return document.getElementById('saved-title-' + listingId)?.closest('button');
}

function ownsListingActivity(
  listing: Listing,
  accountUserId: string | undefined,
  row?: Listing,
) {
  if (
    !listing.published_at &&
    !['published', 'paused', 'archived', 'sold', 'rented'].includes(
      listing.status,
    )
  )
    return false;
  if (listing.seller_id != null) return listing.seller_id === accountUserId;
  return (
    row?.id === listing.id &&
    row.contact_reveals != null &&
    (row.seller_id == null || row.seller_id === accountUserId)
  );
}

type DraftOfferEdits = {
  title?: string;
  price?: string;
  description?: string;
  terms?: Record<string, ListingTerms[string] | null>;
};
type DraftOfferCheckpoint = {
  key: string;
  stored: string;
  version: number;
  dealType?: string;
  edits: DraftOfferEdits;
};

function draftOfferKey(userId: string, listingId: string) {
  return `raui:listing-offer:${userId}:${listingId}`;
}

function readDraftOffer(key: string): DraftOfferCheckpoint | null {
  try {
    const stored = localStorage.getItem(key);
    if (!stored) return null;
    const { version, dealType, edits } = JSON.parse(stored) as Pick<
      DraftOfferCheckpoint,
      'version' | 'dealType' | 'edits'
    >;
    if (!Number.isInteger(version) || !edits || typeof edits !== 'object')
      return null;
    const text = ['title', 'price', 'description'] as const;
    if (
      text.some(
        (field) =>
          edits[field] !== undefined && typeof edits[field] !== 'string',
      ) ||
      (edits.terms !== undefined &&
        (!edits.terms ||
          typeof edits.terms !== 'object' ||
          Array.isArray(edits.terms) ||
          Object.values(edits.terms).some(
            (value) =>
              value !== null &&
              !['string', 'number', 'boolean'].includes(typeof value),
          )))
    )
      return null;
    return {
      key,
      stored,
      version,
      edits,
      ...(typeof dealType === 'string' && { dealType }),
    };
  } catch {
    return null;
  }
}

function removeDraftOffer(checkpoint: DraftOfferCheckpoint | null) {
  if (!checkpoint) return;
  try {
    if (localStorage.getItem(checkpoint.key) === checkpoint.stored)
      localStorage.removeItem(checkpoint.key);
  } catch {
    return;
  }
}

function changedDraftTerms(terms: ListingTerms, saved: ListingTerms) {
  return Object.fromEntries(
    [...new Set([...Object.keys(terms), ...Object.keys(saved)])]
      .filter((name) => terms[name] !== saved[name])
      .map((name) => [name, terms[name] ?? null]),
  );
}

function restoreDraftTerms(
  terms: ListingTerms,
  edits: DraftOfferEdits['terms'],
): ListingTerms {
  return Object.fromEntries(
    Object.entries({ ...terms, ...edits }).filter(
      (entry): entry is [string, ListingTerms[string]] => entry[1] !== null,
    ),
  );
}

function remainingDraftOfferEdits(
  value: Listing,
  edits: DraftOfferEdits,
): DraftOfferEdits {
  const savedTerms = value.terms ?? {};
  const nextTerms = changedDraftTerms(
    restoreDraftTerms(savedTerms, edits.terms),
    savedTerms,
  );
  const savedPrice = String(value.price ?? '');
  const priceChanged =
    edits.price !== undefined &&
    edits.price !== savedPrice &&
    (!edits.price || !savedPrice || Number(edits.price) !== Number(savedPrice));
  return {
    ...(edits.title !== undefined &&
      edits.title.trim() !== value.title && { title: edits.title }),
    ...(priceChanged && { price: edits.price }),
    ...(edits.description !== undefined &&
      edits.description !== value.description && {
        description: edits.description,
      }),
    ...(Object.keys(nextTerms).length > 0 && { terms: nextTerms }),
  };
}

interface PropertyDetails {
  id: string;
  version: number;
  category_code: string;
  attributes: Record<string, unknown>;
  address?: {
    formatted: string;
    latitude?: number;
    longitude?: number;
    regionCode?: string;
  };
}
async function propertyEditorData(id: string) {
  const details = await api<PropertyDetails>(`v1/properties/${id}`);
  const fields = await api<PropertyField[]>(
    `v1/categories/${details.category_code}/attributes`,
  );
  return { details, fields };
}
function missingRequiredFields(
  attributes: Record<string, unknown>,
  fields: PropertyField[],
) {
  return fields.filter(({ code, required }) => {
    const value = attributes[code];
    return (
      required &&
      (value == null || (typeof value === 'string' && value.trim() === ''))
    );
  });
}
interface PublicationQuota {
  applies: boolean;
  limit: number | null;
  publishedObjects: number | null;
  remaining: number | null;
  monthly?: {
    limit: number;
    used: number;
    remaining: number;
    resetsAt: string;
  } | null;
}
const quotaDate = new Intl.DateTimeFormat('ru-RU', {
  timeZone: 'Europe/Moscow',
  day: 'numeric',
  month: 'long',
  year: 'numeric',
});
function isProcessingImage(item: Media) {
  return ['accepted', 'queued', 'pending', 'processing'].includes(item.state);
}

// A photo that finishes processing after the order was saved can follow
// the manually ranked photos without invalidating the selected cover.
function matchesPhotoOrder(media: Media[], ids: string[]) {
  const ready = readyListingPhotos(media);
  return ids.every((id, index) => ready[index]?.id === id);
}
const checkingOrder =
  'Не удалось проверить порядок фотографий. Обновляем список файлов.';
const savedOrder = 'Обложка и порядок фотографий сохранены.';
const changedOrder =
  'Список готовых фотографий изменился. Проверьте обновлённый список и повторите действие.';
function offerValidationError(title: string, price: number) {
  return Object.values(offerIssues(title, price))[0];
}
function focusOfferField(form: HTMLFormElement | null, name: string) {
  const control = form?.elements.namedItem(name);
  const field = control instanceof Element ? control : control?.item(0);
  if (!(field instanceof HTMLElement)) return false;
  revealField(field);
  field.focus();
  return true;
}
function revealPriceControl(container: HTMLElement, field: Element) {
  // WebKit can focus the parent section between pointerdown and click on a
  // chip. Scrolling that entire section moves the button out from under the tap.
  if (
    !field.matches(
      'input:not([type="checkbox"], [type="radio"]), select, textarea',
    )
  )
    return;
  const viewport = window.visualViewport;
  const top = viewport?.offsetTop ?? 0;
  const bar = container
    .querySelector<HTMLElement>('[data-price-actions]')
    ?.getBoundingClientRect();
  const limit =
    Math.min(
      top + (viewport?.height ?? window.innerHeight),
      bar?.height ? bar.top : Infinity,
    ) - 12;
  const input = field.getBoundingClientRect();
  let bottom = input.bottom;
  if (field.matches('input[name="deposit"]')) {
    const presets = container
      .querySelector('[role="group"][aria-label="Размер залога"]')
      ?.getBoundingClientRect();
    // Keep the input visible even when the presets wrap on a short screen.
    if (presets && presets.bottom - input.top <= limit - top - 12)
      bottom = Math.max(bottom, presets.bottom);
  }
  if (bottom > limit)
    window.scrollBy({ top: bottom - limit, behavior: 'instant' });
}
interface History {
  event: string;
  after_data: { reason?: string };
}
const lastModerationReason = (history: History[]) =>
  history.filter(({ event }) => event === 'moderation.decided').at(-1)
    ?.after_data.reason ?? '';

const listingRepresentation = (item: Listing) =>
  item.organization_id ? 'От организации' : 'От своего имени';
function retainCreatedDraft(items: Listing[], draft?: Listing) {
  return draft && !items.some(({ id }) => id === draft.id)
    ? [draft, ...items]
    : items;
}
function tableProperty(property: PropertyDetails) {
  const { area, floor, floors, rooms, living_area } = property.attributes;
  return {
    ...(property.address && { address: property.address.formatted }),
    area: area == null ? null : String(area),
    floor: floor == null ? null : String(floor),
    rooms: rooms == null ? null : String(rooms),
    floors: floors == null ? null : String(floors),
    living_area: living_area == null ? null : String(living_area),
  };
}
type OwnerListingsProps = {
  creationOnly?: boolean;
  initialDraftId?: string;
  initialListingId?: string;
  regions?: { code: string; name: string }[];
  initialAgencyId?: string;
  initialStatus?: string;
  initialFeedTab?: boolean;
  initialQualityTab?: boolean;
};

const creationStages = {
  property: { step: 4 },
  photos: { step: 5, title: 'Фото и видео' },
  description: { step: 6, title: 'Описание' },
  price: { step: 7, title: 'Цена и условия' },
} as const;
type CreationStage = keyof typeof creationStages;

function ListingFinishLayout({
  step,
  photosReady,
  category,
  onSelect,
  facts,
  children,
}: {
  step: number | undefined;
  photosReady: boolean;
  category?: string | undefined;
  onSelect?: ((key: string) => void) | undefined;
  facts: string[];
  children: ReactNode;
}) {
  const summary = useRef<HTMLDialogElement>(null);
  const [detail, setDetail] = useState(0);
  const labels = ['Сделка', 'Тип недвижимости', 'Адрес'];
  return step ? (
    <div className={creationStyles.layout}>
      <ListingCreationProgress
        step={step}
        photosReady={photosReady}
        category={category}
        {...(onSelect && {
          onStepSelect: (number: number) => {
            if (number <= 3) {
              setDetail(number - 1);
              summary.current?.showModal();
              return;
            }
            const targets = ['property', 'photos', 'description', 'price'];
            const target = targets[number - 4];
            if (target) onSelect(target);
          },
        })}
      />
      <dialog
        ref={summary}
        aria-labelledby="listing-summary-heading"
        className={finishStyles.summary}
      >
        <small>Шаг {detail + 1}</small>
        <h2 id="listing-summary-heading">{labels[detail]}</h2>
        <p>{facts[detail]}</p>
        <small>Эти данные закреплены за объектом при создании черновика.</small>
        <button
          type="button"
          className="primary"
          onClick={() => summary.current?.close()}
        >
          Вернуться к заполнению
        </button>
      </dialog>
      <div className={finishStyles.stepContent}>{children}</div>
    </div>
  ) : (
    children
  );
}

const moderationConfirmation =
  'Объявление отправлено на модерацию. Оно появится после одобрения.';

export default function OwnerListings(props: OwnerListingsProps = {}) {
  const [sessionRevision, setSessionRevision] = useState(0);
  useEffect(() => {
    const reset = () => setSessionRevision((previous) => previous + 1);
    const onStorage = (event: StorageEvent) => {
      if (event.key === feedbackIdentityEvent) reset();
    };
    const onPageShow = (event: PageTransitionEvent) => {
      if (event.persisted) reset();
    };
    window.addEventListener('raui-session-changed', reset);
    window.addEventListener('storage', onStorage);
    window.addEventListener('pageshow', onPageShow);
    return () => {
      window.removeEventListener('raui-session-changed', reset);
      window.removeEventListener('storage', onStorage);
      window.removeEventListener('pageshow', onPageShow);
    };
  }, []);
  useEffect(() => {
    if (props.creationOnly) return;
    const openLegacyCreationLink = () => {
      if (window.location.hash === '#new-listing') {
        window.location.replace(
          listingCreationHref({ agency: props.initialAgencyId ?? '' }),
        );
      }
    };
    openLegacyCreationLink();
    window.addEventListener('hashchange', openLegacyCreationLink);
    return () =>
      window.removeEventListener('hashchange', openLegacyCreationLink);
  }, [props.creationOnly, props.initialAgencyId]);
  return <OwnerListingsWorkspace key={sessionRevision} {...props} />;
}

function OwnerListingsWorkspace({
  creationOnly = false,
  initialDraftId = '',
  initialListingId = '',
  regions = [],
  initialAgencyId = '',
  initialStatus = '',
  initialFeedTab = false,
  initialQualityTab = false,
}: OwnerListingsProps) {
  const validation = useEditorValidation();
  const [allowed, setAllowed] = useState(false),
    [checking, setChecking] = useState(true);
  const [identityAttempt, setIdentityAttempt] = useState(0);
  const [identityUnavailable, setIdentityUnavailable] = useState(false);
  const [signInHref, setSignInHref] = useState('');
  const needsSignIn = Boolean(signInHref);
  const [readOnly, setReadOnly] = useState(false);
  const [needsListingContact, setNeedsListingContact] = useState(false);
  const [needsEmail, setNeedsEmail] = useState(false);
  const [items, setItems] = useState<Listing[]>([]),
    [more, setMore] = useState(false);
  const [listLoadFailed, setListLoadFailed] = useState(false);
  const initialFilters = cabinetStatusFilter(initialStatus);
  const [listFilters, setListFilters] = useState(initialFilters);
  const selectedStatus = new URLSearchParams(listFilters).get('status');
  const [summaryRevision, setSummaryRevision] = useState(0);
  const [draftRevision, setDraftRevision] = useState(0);
  const refreshSummary = () => setSummaryRevision((value) => value + 1);
  const listGeneration = useRef(0);
  const listCursor = useRef('');
  const [listing, setListing] = useState<Listing | null>(null),
    [media, setMedia] = useState<Media[]>([]),
    [reason, setReason] = useState('');
  const [previewOpen, setPreviewOpen] = useState(false);
  const [creationStage, setCreationStage] = useState<CreationStage>('photos');
  const [submissionStatusPending, setSubmissionStatusPending] = useState(false);
  const [contacts, setContacts] = useState<ListingContactSettings | null>(null);
  const [publishedEditRejection, setPublishedEditRejection] = useState('');
  const [activityTarget, setActivityTarget] = useState<{
    id: string;
    userId: string;
    verifiedTitle?: string;
  } | null>(null);
  const inventoryOrigin = useRef<InventoryOrigin | null>(null);
  const openFromProfile = useEffectEvent((id: string, edit: boolean) => {
    inventoryOrigin.current = null;
    void open(id, edit);
  });
  const checkSubmissionAfterReconnect = useEffectEvent(() => {
    void run(checkSubmissionStatus);
  });
  useEffect(() => {
    if (!submissionStatusPending) return;
    const check = () => checkSubmissionAfterReconnect();
    window.addEventListener('online', check);
    return () => window.removeEventListener('online', check);
  }, [submissionStatusPending]);
  const explicitOpen = useRef<string | null>(null);
  const [creationListing, setCreationListing] = useState(initialListingId);
  const submissionComplete =
    creationOnly &&
    allowed &&
    !readOnly &&
    !previewOpen &&
    listing?.status === 'moderation' &&
    listing.id === creationListing;
  const [resumeFormId, setResumeFormId] = useState(initialDraftId);
  const correctionTarget = useRef<{
    listingId: string;
    section: string;
  } | null>(null);
  const focusBeforeOpen = useRef<Element | null>(null);
  const [publishedEditTarget, setPublishedEditTarget] = useState<{
    listingId: string;
    section?: PublishedListingSection;
    field?: PublishedListingField;
  } | null>(null);
  const [publishedEditDirty, setPublishedEditDirty] = useState(false);
  const [publishedEditBusy, setPublishedEditBusy] = useState(false);
  const publishedEditing =
    listing?.status === 'published' &&
    publishedEditTarget?.listingId === listing.id;
  useEffect(() => {
    if (!allowed || readOnly) return;
    const params = new URLSearchParams(window.location.search);
    const id = initialListingId || params.get('listing');
    if (id && isListingId(id)) {
      explicitOpen.current = id;
      if (creationOnly) createdDraftToFocus.current = id;
      const section = params.get('section');
      correctionTarget.current =
        section && isCorrectionSection(section)
          ? { listingId: id, section }
          : null;
      openFromProfile(id, params.get('edit') === '1');
    }
  }, [allowed, readOnly, creationOnly, initialListingId]);
  const formId = useId();
  const reviewFeedbackId = formId + '-review-feedback';
  const savedHeading = useRef<HTMLHeadingElement>(null);
  const focusSavedList = useRef<InventoryOrigin | 'heading' | null>(null);
  useLayoutEffect(() => {
    const destination = focusSavedList.current;
    if (listing || !destination) return;
    focusSavedList.current = null;
    if (document.activeElement !== document.body) return;
    if (destination !== 'heading') {
      const title = inventoryTitle(destination.listingId);
      const row = title?.closest(inventoryEntrySelector);
      if (title && row && !title.disabled) {
        title.focus({ preventScroll: true });
        if (document.activeElement === title) {
          const shift = row.getBoundingClientRect().top - destination.top;
          if (Math.abs(shift) > 1)
            window.scrollBy({ top: shift, behavior: 'instant' });
          return;
        }
      }
    }
    savedHeading.current?.focus();
  }, [listing]);
  const previewHeading = useRef<HTMLHeadingElement>(null);
  const submittedHeading = useRef<HTMLHeadingElement>(null);
  const restoreEditorFocus = useRef(false);
  const [editorSection, setEditorSection] = useState('description');
  const returnToField = useRef<HTMLElement | null>(null);
  const offerForm = useRef<HTMLFormElement>(null);
  const previewSubmit = useRef<HTMLButtonElement>(null);
  const [priceAttempted, setPriceAttempted] = useState(false);
  const pendingPriceTarget = useRef<string | null>(null);
  const contactsSection = useRef<HTMLDivElement>(null);
  const editorHeading = useRef<HTMLHeadingElement>(null);
  const focusPublishedDetails = useRef(false);
  useLayoutEffect(() => {
    if (submissionComplete) {
      restoreEditorFocus.current = false;
      returnToField.current = null;
      submittedHeading.current?.focus();
    } else if (previewOpen) {
      restoreEditorFocus.current = true;
      previewHeading.current?.focus();
      previewHeading.current?.scrollIntoView?.({ block: 'start' });
    } else if (restoreEditorFocus.current) {
      restoreEditorFocus.current = false;
      (returnToField.current ?? editorHeading.current)?.focus();
      returnToField.current = null;
    }
  }, [previewOpen, submissionComplete]);
  const createdDraftToFocus = useRef<string | null>(null);
  const [draftToReopen, setDraftToReopen] = useState<string | null>(null);
  const [property, setProperty] = useState<PropertyDetails | null>(null);
  const [propertyDefinitions, setPropertyDefinitions] = useState<
    PropertyField[]
  >([]);
  const [propertyEdits, setPropertyEdits] = useState<Record<
    string,
    string
  > | null>(null);
  const propertyDirty = propertyEdits !== null;
  // An acknowledged photo change can outlive a failed read of the new gallery.
  const [mediaRefresh, setMediaRefreshNeeded] = useState<
    boolean | PhotoRevision
  >(false);
  const mediaRefreshNeeded = Boolean(mediaRefresh);
  const unsavedAtRefresh = useRef(false);
  const [title, setTitle] = useState(''),
    [price, setPrice] = useState(''),
    [description, setDescription] = useState('');
  const [notice, setNotice] = useState(''),
    [error, setError] = useState<string | ListingContentError>(''),
    [busy, setBusy] = useState(false),
    [loading, setLoading] = useState(false);
  const [terms, setTerms] = useState<ListingTerms>({});
  const [externalMedia, setExternalMedia] = useState<ListingExternalMedia>({});
  const [owner, setOwner] = useState(false);
  const [sellerRole, setSellerRole] = useState('');
  const [accountUserId, setAccountUserId] = useState<string>();
  const [feedIdentity, setFeedIdentity] = useState<FeedIdentity | null>(null);
  const [deskUser, setDeskUser] = useState<{
    role: WorkspaceRole;
    id: string;
    name: string;
    access: WorkspaceAccess;
  } | null>(null);
  const [wizardDirty, setWizardDirty] = useState(false);
  const [inventoryView, setInventoryView] =
    useState<CabinetInventoryView>('grid');
  const [duplicate, setDuplicate] = useState<{ id: string; userId: string }>();
  const duplicateAttempts = useRef(new Map<string, string>());
  const inPartnerDesk = deskUser !== null;
  const inventoryLayout =
    deskUser?.role === 'agent' || deskUser?.role === 'agency';
  const organizationId = deskUser?.access === 'pending' ? '' : initialAgencyId;
  const showRepresentation = ['agent', 'agency', 'developer'].includes(
    sellerRole,
  );
  const [quota, setQuota] = useState<PublicationQuota | null>(null);
  const [quotaError, setQuotaError] = useState(false);
  const [quotaLoading, setQuotaLoading] = useState(false);
  const quotaGeneration = useRef(0);
  const identityGeneration = useRef(0);
  const retryIdentity = useCallback(() => {
    setChecking(true);
    setIdentityUnavailable(false);
    setError('');
    setIdentityAttempt((attempt) => attempt + 1);
  }, []);
  const retryUnavailableIdentity = useEffectEvent(() => {
    if (checking || identityUnavailable) retryIdentity();
  });
  useEffect(() => {
    const onOnline = () => retryUnavailableIdentity();
    window.addEventListener('online', onOnline);
    return () => window.removeEventListener('online', onOnline);
  }, []);
  const requireSignIn = useCallback(() => {
    quotaGeneration.current++;
    setAllowed(false);
    setSubmissionStatusPending(false);
    setSignInHref(inventoryHref(window.location.search, true));
    setOwner(false);
    setSellerRole('');
    setAccountUserId(undefined);
    setFeedIdentity(null);
    setDeskUser(null);
    setReadOnly(false);
    setNeedsListingContact(false);
    setNeedsEmail(false);
  }, []);
  const promotions = useListingPromotions(
    !creationOnly && allowed && !readOnly,
    requireSignIn,
  );
  const [creating, setCreating] = useState(false);
  const [uploadProgress, setUploadProgress] = useState<UploadProgress | null>(
    null,
  );
  const [imageBlocked, setImageBlocked] = useState(false);
  const [localMedia, setLocalMedia] = useState<Record<string, File>>({});
  const [interruptedBatch, setInterruptedBatch] = useState(false);
  const uploadPending =
    uploadProgress?.files.some(({ phase }) => phase !== 'invalid') ?? false;
  const photoBatchPending = uploadPending && uploadProgress?.kind === 'photo';
  const epoch = useRef(0),
    mounted = useRef(true),
    acting = useRef(false);
  const transitionKeys = useRef(new Map<string, string>());
  const draftOffer = useRef<DraftOfferCheckpoint | null>(null);
  const [staleDraftVersion, setStaleDraftVersion] = useState<number | null>(
    null,
  );
  const [unverifiedOffer, setUnverifiedOffer] =
    useState<DraftOfferEdits | null>(null);
  const upload = useRef<
    {
      listingId: string;
      kind: 'photo' | 'floor_plan';
      file: File;
      key: string;
      base64?: string;
      replaceNote?: string;
      uploadBatch?: PhotoUploadSlot;
    }[]
  >([]);
  const uploadedPhotoSlots = useRef(new Map<string, PhotoUploadSlot>());
  const refreshQuota = useCallback(async () => {
    const request = ++quotaGeneration.current;
    const identity = identityGeneration.current;
    setQuotaLoading(true);
    setQuotaError(false);
    setQuota(null);
    try {
      const value = await api<PublicationQuota>('v1/account/publication-quota');
      if (
        !mounted.current ||
        request !== quotaGeneration.current ||
        identity !== identityGeneration.current
      )
        return;
      setQuota(value);
    } catch (e) {
      if (
        !mounted.current ||
        request !== quotaGeneration.current ||
        identity !== identityGeneration.current
      )
        return;
      if (e instanceof Error && 'status' in e && e.status === 401) {
        requireSignIn();
        setError(e.message);
      } else setQuotaError(true);
    } finally {
      if (
        mounted.current &&
        request === quotaGeneration.current &&
        identity === identityGeneration.current
      )
        setQuotaLoading(false);
    }
  }, [requireSignIn]);
  useEffect(() => {
    mounted.current = true;
    const identity = ++identityGeneration.current;
    void (async () => {
      try {
        const user = await api<{
          id: string;
          role: string;
          display_name?: string;
          email_verified_at: string | null;
          phone_verified_at: string | null;
          listing_contact_ready?: boolean;
          documentsAccepted?: boolean;
          registration_approval_state?: 'approved' | 'pending' | 'rejected';
        }>('v1/auth/me');
        if (!mounted.current || identity !== identityGeneration.current) return;
        setSellerRole(user.role);
        if (
          user.id &&
          user.email_verified_at &&
          ['agent', 'agency', 'developer'].includes(user.role) &&
          (!user.registration_approval_state ||
            user.registration_approval_state === 'approved')
        )
          setFeedIdentity({
            id: user.id,
            role: user.role,
            verified: Boolean(user.phone_verified_at),
          });
        const canSell = [
          'owner',
          'agent',
          'agency',
          'developer',
          'admin',
        ].includes(user.role);
        const eligible =
          (!user.registration_approval_state ||
            user.registration_approval_state === 'approved') &&
          canSell &&
          hasListingContacts(user);
        setAccountUserId(eligible ? user.id : undefined);
        const missingContact = Boolean(
          user.email_verified_at && user.listing_contact_ready === false,
        );
        if (eligible && user.id) clearPublishIntent(user.id);
        setNeedsListingContact(missingContact);
        setNeedsEmail(!user.email_verified_at);
        const approved =
          !user.registration_approval_state ||
          user.registration_approval_state === 'approved';
        const sellerRole = user.role;
        const sellerWorkspace =
          isWorkspaceRole(sellerRole) && sellerRole !== 'buyer'
            ? sellerRole
            : null;
        const canReadInventory =
          sellerWorkspace !== null &&
          user.documentsAccepted !== false &&
          user.registration_approval_state !== 'rejected';
        setAllowed(eligible || canReadInventory);
        setReadOnly(canReadInventory && !eligible);
        setDeskUser(
          sellerWorkspace
            ? {
                role: sellerWorkspace,
                id: user.id,
                name: user.display_name ?? '',
                access: user.registration_approval_state ?? 'approved',
              }
            : null,
        );
        if (!eligible && !canReadInventory) {
          const contactStep = missingContact
            ? 'Для размещения объявления добавьте контактный номер в профиль.'
            : pendingContactStep(user);
          setError(
            !canSell
              ? 'Размещение доступно в кабинете продавца.'
              : user.registration_approval_state === 'rejected'
                ? 'Регистрация отклонена. Причина указана в вашем аккаунте.'
                : (contactStep ??
                  (user.registration_approval_state === 'pending'
                    ? 'Дождитесь одобрения регистрации сотрудником.'
                    : 'Для размещения объявлений подтвердите телефон.')),
          );
          return;
        }
        setOwner(user.role === 'owner' && approved);
        if (user.role === 'owner' && approved) void refreshQuota();
        if (creationOnly) return;
        try {
          const value = await api<Listing[]>(
            'v1/listings?limit=20' +
              (initialFilters ? '&' + initialFilters : ''),
          );
          if (mounted.current && identity === identityGeneration.current) {
            if (!Array.isArray(value))
              throw Error('Некорректный список объявлений.');
            setItems(value);
            listCursor.current = value.at(-1)?.id ?? '';
            setMore(value.length === 20);
          }
        } catch (failure) {
          if (failure instanceof ApiError && failure.status === 401)
            throw failure;
          if (mounted.current && identity === identityGeneration.current)
            setListLoadFailed(true);
        }
      } catch (e) {
        if (mounted.current && identity === identityGeneration.current) {
          if (e instanceof ApiError && e.status === 401) requireSignIn();
          if (!(e instanceof ApiError) || e.status >= 500) {
            setIdentityUnavailable(true);
            setError('Не удалось подключиться к кабинету.');
          } else {
            setError(e.message);
          }
        }
      } finally {
        if (mounted.current && identity === identityGeneration.current)
          setChecking(false);
      }
    })();
    const requests = epoch,
      identities = identityGeneration,
      quotaRequests = quotaGeneration;
    return () => {
      mounted.current = false;
      identities.current++;
      quotaRequests.current++;
      requests.current++;
    };
  }, [
    refreshQuota,
    requireSignIn,
    initialFilters,
    identityAttempt,
    creationOnly,
  ]);
  const assign = useCallback((value: Listing) => {
    if (!mounted.current) return;
    setListing(value);
    setTitle(value.title);
    setPrice(String(value.price ?? ''));
    setDescription(value.description);
    setTerms(value.terms ?? {});
    setContacts((current) => {
      if (current?.profileMode !== 'both') return current;
      const mode = value.terms?.contactMode;
      return {
        ...current,
        mode: mode === 'calls' || mode === 'messages' ? mode : 'both',
      };
    });
    setExternalMedia(value.externalMedia ?? {});
    setItems((current) =>
      current.map((item) =>
        item.id === value.id ? { ...item, ...value } : item,
      ),
    );
  }, []);
  // A media response must never reset unsaved title, terms or property inputs.
  // Keep the old edit baseline if someone else changed the offer concurrently.
  const syncPhotoChange = useCallback(
    (
      { value, photos }: { value: Listing; photos: Media[] },
      preserveEdits: boolean,
      expected: PhotoRevision | boolean,
    ) => {
      if (!preserveEdits && !unsavedAtRefresh.current) {
        assign(value);
        return;
      }
      setListing((previous) => {
        if (
          !previous ||
          previous.id !== value.id ||
          typeof expected !== 'object' ||
          expected.listingId !== value.id ||
          previous.version !== expected.baseVersion ||
          value.version !== expected.version ||
          photos.length !== expected.mediaIds.length ||
          !photos.every(({ id }) => expected.mediaIds.includes(id)) ||
          (expected.photoOrder &&
            (!matchesPhotoOrder(photos, expected.photoOrder) ||
              previous.status !== value.status ||
              Object.keys(
                mediaChanges(value.externalMedia ?? {}, previous.externalMedia),
              ).length > 0)) ||
          previous.title !== value.title ||
          previous.description !== value.description ||
          previous.price !== value.price ||
          previous.deal_type !== value.deal_type ||
          JSON.stringify(previous.terms ?? {}) !==
            JSON.stringify(value.terms ?? {})
        )
          return previous;
        return {
          ...previous,
          version: value.version,
          status: value.status,
          cover_photo_id: value.cover_photo_id ?? null,
          photo_ids: value.photo_ids ?? [],
        };
      });
      setItems((current) =>
        current.map((item) =>
          item.id === value.id ? { ...item, ...value } : item,
        ),
      );
    },
    [assign],
  );
  async function open(id: string, edit = false) {
    listGeneration.current++;
    if (inventoryOrigin.current?.listingId !== id)
      inventoryOrigin.current = null;
    focusBeforeOpen.current = document.activeElement;
    const request = ++epoch.current;
    setActivityTarget(null);
    setPublishedEditTarget(null);
    validation.reset();
    setEditorSection('description');
    setCreationStage('photos');
    if (creationOnly) {
      try {
        const saved = sessionStorage.getItem('raui:listing-stage:' + id);
        if (saved && Object.hasOwn(creationStages, saved))
          setCreationStage(saved as CreationStage);
      } catch {
        // A tab with storage disabled can still resume the saved listing.
      }
    }
    setPreviewOpen(false);
    setSubmissionStatusPending(false);
    setLoading(true);
    setListing(null);
    setContacts(null);
    setProperty(null);
    setPropertyEdits(null);
    setPropertyDefinitions([]);
    setMedia([]);
    setLocalMedia({});
    setMediaRefreshNeeded(false);
    setReason('');
    setPublishedEditRejection('');
    draftOffer.current = null;
    setStaleDraftVersion(null);
    setUnverifiedOffer(null);
    setError('');
    setNotice('');
    upload.current = [];
    setUploadProgress(null);
    try {
      const [value, photos, history, contactSettings] = await Promise.all([
        api<Listing>(`v1/listings/${id}`),
        api<Media[]>(`v1/media/listing/${id}`),
        api<History[]>(`v1/listings/${id}/history`).catch(() => null),
        getListingContactSettings(id).catch(() => null),
      ]);
      if (request !== epoch.current || !mounted.current) return;
      if (value.id !== id)
        throw new Error('Не удалось проверить данные этого объявления.');
      if (!listingModes.some((mode) => mode === value.deal_type))
        throw new Error(
          'Не удалось определить вид сделки. Проверьте объявление или обратитесь в поддержку.',
        );
      setInterruptedBatch(listingBatchPending(id));
      if (creationOnly) setCreationListing(id);
      if (edit && value.status === 'published') {
        const target = correctionTarget.current;
        const section = target?.listingId === id ? target.section : undefined;
        if (
          section === 'photos' ||
          section === 'description' ||
          section === 'property'
        ) {
          correctionTarget.current = null;
          setPublishedEditTarget({ listingId: id, section });
        } else setPublishedEditTarget({ listingId: id });
      }
      setDraftToReopen(null);
      assign(value);
      let restoredEdits: DraftOfferEdits | undefined;
      if (accountUserId && !readOnly && value.status === 'draft') {
        const checkpoint = readDraftOffer(draftOfferKey(accountUserId, id));
        if (checkpoint && checkpoint.dealType !== value.deal_type) {
          // Legacy copies have no deal marker. Even a generated title may
          // contain no verb and the author may have edited the description.
          const edits = remainingDraftOfferEdits(value, checkpoint.edits);
          if (Object.keys(edits).length) setUnverifiedOffer(edits);
          else removeDraftOffer(checkpoint);
        } else if (checkpoint) {
          draftOffer.current = checkpoint;
          const edits = remainingDraftOfferEdits(value, checkpoint.edits);
          restoredEdits = edits;
          if (edits.title !== undefined) setTitle(edits.title);
          if (edits.price !== undefined) setPrice(edits.price);
          if (edits.description !== undefined)
            setDescription(edits.description);
          if (edits.terms)
            setTerms(restoreDraftTerms(value.terms ?? {}, edits.terms));
          if (Object.keys(edits).length) {
            if (checkpoint.version !== value.version)
              setStaleDraftVersion(checkpoint.version);
            else
              setNotice(
                'Правки из этого браузера восстановлены. Сохраните изменения в кабинете.',
              );
          }
        }
      }
      setContacts(contactSettings);
      if (!creationOnly && createdDraftToFocus.current === id)
        setItems((current) => retainCreatedDraft(current, value));
      setMedia(photos);
      setReason(history ? lastModerationReason(history) : '');
      const lastEdit = history
        ?.filter(({ event }) => event.startsWith('listing.active_edit.'))
        .at(-1);
      if (lastEdit?.event === 'listing.active_edit.rejected')
        setPublishedEditRejection(lastEdit.after_data.reason ?? '');
      if (!history)
        setError(
          'История объявления недоступна. Попробуйте открыть его повторно.',
        );
      if (value.property_id) {
        try {
          const { details, fields } = await propertyEditorData(
            value.property_id,
          );
          if (request === epoch.current && mounted.current) {
            setProperty(details);
            setItems((current) =>
              current.map((item) =>
                item.id === id ? { ...item, ...tableProperty(details) } : item,
              ),
            );
            setPropertyDefinitions(fields);
            if (
              creationOnly &&
              restoredEdits &&
              usesApartmentSteps(value.deal_type, details.category_code)
            ) {
              if (
                restoredEdits.title !== undefined ||
                restoredEdits.description !== undefined
              )
                setCreationStage('description');
              else if (restoredEdits.price !== undefined || restoredEdits.terms)
                setCreationStage('price');
            }
          }
        } catch {
          if (request === epoch.current && mounted.current)
            setNotice(
              'Не удалось загрузить характеристики объекта. Откройте объявление повторно.',
            );
        }
      }
      return value;
    } catch (failure) {
      if (request === epoch.current && mounted.current) {
        if (failure instanceof ApiError && failure.status === 401) {
          requireSignIn();
          setError(failure.message);
          return;
        }
        if (createdDraftToFocus.current === id) {
          setDraftToReopen(id);
          setError('Черновик сохранён, но редактор не открылся.');
          return;
        }
        setError(
          'Не удалось открыть объявление. Обновите список и попробуйте ещё раз.',
        );
      }
    } finally {
      if (request === epoch.current) setLoading(false);
    }
  }
  function openFromInventory(id: string, edit = false) {
    const row = inventoryLayout
      ? inventoryTitle(id)?.closest(inventoryEntrySelector)
      : null;
    inventoryOrigin.current = row
      ? { listingId: id, top: row.getBoundingClientRect().top }
      : null;
    explicitOpen.current = id;
    void open(id, edit);
  }
  function openActivity(id: string) {
    const item = items.find((entry) => entry.id === id);
    if (
      !accountUserId ||
      readOnly ||
      !item ||
      !ownsListingActivity(item, accountUserId, item)
    )
      return;
    setError('');
    setActivityTarget({ id, userId: accountUserId });
  }
  const refresh = useCallback(async (id: string) => {
    const [value, photos] = await Promise.all([
      api<Listing>(`v1/listings/${id}`),
      api<Media[]>(`v1/media/listing/${id}`),
    ]);
    const photoIds = readyListingPhotos(photos).map((photo) => photo.id);
    return {
      value: {
        ...value,
        cover_photo_id: photoIds[0] ?? null,
        photo_ids: photoIds,
      },
      photos,
    };
  }, []);
  async function run(action: () => Promise<void>, savingEdits = false) {
    if (acting.current) return;
    listGeneration.current++;
    acting.current = true;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await action();
    } catch (e) {
      if (mounted.current) {
        if (e instanceof ListingContentError) {
          setError(e);
          return;
        }
        if (e instanceof ApiError && e.status === 401) requireSignIn();
        setError(
          savingEdits && e instanceof ApiError && e.status === 409
            ? 'Объявление изменилось. Скопируйте нужные правки, отмените несохранённые изменения и откройте объявление заново.'
            : savingEdits && e instanceof TypeError && draftOffer.current
              ? 'Нет связи с кабинетом. Правки полей сохранены в этом браузере. После восстановления связи сохраните их в кабинете.'
              : e instanceof Error
                ? e.message
                : 'Не удалось выполнить действие.',
        );
      }
    } finally {
      acting.current = false;
      if (mounted.current) setBusy(false);
    }
  }
  async function loadMore(refreshDrafts?: () => Promise<void>) {
    await run(async () => {
      const value = await api<Listing[]>(
        `v1/listings?limit=20&after=${listCursor.current}${listFilters ? '&' + listFilters : ''}`,
      );
      await refreshDrafts?.();
      if (mounted.current) {
        listCursor.current = value.at(-1)?.id ?? '';
        setItems((current) => [
          ...current,
          ...value.filter((item) => !current.some((old) => old.id === item.id)),
        ]);
        setMore(value.length === 20);
      }
    });
  }
  async function searchListings(
    filters: string,
    refreshDrafts?: () => Promise<void>,
    savedDraft?: Listing,
  ) {
    const value = await api<Listing[]>(
      'v1/listings?limit=20' + (filters ? '&' + filters : ''),
    );
    await refreshDrafts?.();
    if (!mounted.current) return;
    setListFilters(filters);
    if (!savedDraft) setDraftToReopen(null);
    listCursor.current = value.at(-1)?.id ?? '';
    setItems(retainCreatedDraft(value, savedDraft));
    setMore(value.length === 20);
    setListLoadFailed(false);
  }
  function key(value: Pick<Listing, 'id' | 'version'>, status: string) {
    const id = `${value.id}:${value.version}:${status}`;
    if (!transitionKeys.current.has(id))
      transitionKeys.current.set(id, crypto.randomUUID());
    return transitionKeys.current.get(id)!;
  }
  function sendTransition(value: Listing, status: string) {
    return api<Listing>(
      `v1/listings/${value.id}/transitions`,
      'POST',
      { version: value.version, status },
      { idempotencyKey: key(value, status) },
    );
  }
  async function transition(value: Listing, status: string) {
    const updated = await sendTransition(value, status);
    if (value.status !== 'moderation' && updated.status === 'moderation')
      recordStatisticsGoal('listing_submitted');
    if (mounted.current && listing?.id !== value.id) refreshSummary();
    if (
      mounted.current &&
      owner &&
      value.status === 'published' &&
      updated.status !== 'published'
    )
      await refreshQuota();
    return updated;
  }
  async function sendRenewal(value: Listing) {
    try {
      return await api<Listing>(
        `v1/listings/${value.id}/renew`,
        'POST',
        { version: value.version },
        { idempotencyKey: key(value, 'renew') },
      );
    } catch (failure) {
      if (failure instanceof ListingContentError)
        transitionKeys.current.delete(`${value.id}:${value.version}:renew`);
      throw failure;
    }
  }
  function sendDeletion(value: Listing) {
    return api<{ id: string; deleted: boolean }>(
      `v1/listings/${value.id}`,
      'DELETE',
      { version: value.version },
      { idempotencyKey: key(value, 'delete') },
    );
  }
  async function pauseListing(value: Listing) {
    const updated = await transition(value, 'paused');
    if (!mounted.current) return;
    assign(updated);
    setNotice('Размещение приостановлено.');
  }
  function startPublishedEdit(
    section?: PublishedListingSection,
    field?: PublishedListingField,
  ) {
    if (listing?.status !== 'published' || busy || creating || loading) return;
    listGeneration.current++;
    setError('');
    setNotice('');
    setActivityTarget(null);
    setPublishedEditTarget({
      listingId: listing.id,
      ...(section && { section }),
      ...(field && { field }),
    });
  }
  function closePublishedEditor() {
    focusPublishedDetails.current = true;
    setPublishedEditTarget(null);
    setPublishedEditDirty(false);
    setPublishedEditBusy(false);
    const url = new URL(window.location.href);
    if (url.pathname === '/account/listings' && url.searchParams.has('edit')) {
      url.searchParams.delete('edit');
      window.history.replaceState(window.history.state, '', url);
    }
  }
  function updateRow(value: Listing) {
    if (!mounted.current) return;
    if (listing?.id === value.id) assign(value);
    else
      setItems((rows) =>
        rows.map((row) => (row.id === value.id ? { ...row, ...value } : row)),
      );
  }
  function forgetRow(id: string) {
    if (!mounted.current) return;
    if (listing?.id === id) {
      inventoryOrigin.current = null;
      focusSavedList.current = 'heading';
      setListing(null);
      setPropertyEdits(null);
    }
    setItems((rows) => rows.filter((item) => item.id !== id));
  }
  async function renewListing(value: Listing) {
    try {
      updateRow(await sendRenewal(value));
      if (!mounted.current) return;
      refreshSummary();
      setNotice('Дата публикации обновлена.');
    } catch (failure) {
      if (!(failure instanceof ApiError) || failure.status !== 409)
        throw failure;
      updateRow(await api<Listing>(`v1/listings/${value.id}`));
      if (mounted.current) refreshSummary();
      throw new Error(
        'Объявление изменилось. Проверьте его статус и срок публикации.',
        {
          cause: failure,
        },
      );
    }
  }

  function changeRowStatus(id: string, status: 'paused' | 'archived') {
    const row = items.find((item) => item.id === id);
    if (!row) return;
    const name = row.title || row.address || 'Без названия';
    const restoring = row.status === 'archived';
    if (restoring && (status !== 'paused' || !row.can_restore_archive)) return;
    const confirmation = restoring
      ? `Восстановить «${name}» из архива? Объявление появится в разделе «Снятые».`
      : status === 'paused'
        ? `Снять «${name}» с публикации? Объявление исчезнет из каталога.`
        : `Перенести «${name}» в архив?`;
    if (!window.confirm(confirmation)) return;
    void run(async () => {
      const updated = await transition(row, status);
      updateRow({
        ...updated,
        ...(restoring && { can_restore_archive: false }),
      });
      if (mounted.current)
        setNotice(
          restoring
            ? 'Объявление восстановлено в разделе «Снятые». Проверьте данные перед повторной подачей.'
            : status === 'paused'
              ? 'Объявление снято с публикации.'
              : 'Объявление перенесено в архив.',
        );
    });
  }
  function duplicateRow(id: string) {
    const row = items.find((item) => item.id === id);
    if (readOnly || !accountUserId || row?.seller_id !== accountUserId) return;
    const key = accountUserId + ':' + id;
    void run(async () => {
      const draftId = duplicateAttempts.current.get(key) ?? crypto.randomUUID();
      duplicateAttempts.current.set(key, draftId);
      const result = await duplicateListingDraft({
        listingId: id,
        accountUserId,
        draftId,
      });
      duplicateAttempts.current.delete(key);
      if (!mounted.current) return;
      setDuplicate({ id: result.id, userId: accountUserId });
      setDraftRevision((current) => current + 1);
    });
  }
  function deleteRow(id: string) {
    const row = items.find((item) => item.id === id);
    if (
      !row ||
      !window.confirm(
        `Удалить объявление «${row.title || row.address || 'Без названия'}»? Оно исчезнет из кабинета и каталога. Это действие нельзя отменить.`,
      )
    )
      return;
    void run(async () => {
      await sendDeletion(row);
      if (!mounted.current) return;
      forgetRow(id);
      refreshSummary();
      setNotice('Объявление удалено.');
      if (owner && row.status === 'published') await refreshQuota();
    });
  }
  async function bulkListingAction(
    action: ListingSelectionAction,
    ids: readonly string[],
  ): Promise<ListingSelectionResult | undefined> {
    if (
      !allowed ||
      readOnly ||
      checking ||
      creating ||
      loading ||
      publishedEditing ||
      hasUnsavedChanges ||
      acting.current ||
      !ids.length
    )
      return;

    const rows = new Map(items.map((item) => [item.id, item]));
    const targets = [...new Set(ids)].map((id) => ({ id, row: rows.get(id) }));
    if (action === 'delete') {
      const count = targets.filter(({ row }) => row).length;
      if (
        count &&
        !window.confirm(
          `Удалить выбранные объявления (${count})? Они исчезнут из кабинета и каталога. Это действие нельзя отменить.`,
        )
      )
        return;
    }

    const identity = identityGeneration.current;
    const sessionCurrent = () =>
      mounted.current && identity === identityGeneration.current;
    const outcomes: ListingSelectionResult['items'][number][] = [];
    let applied = 0;
    await run(async () => {
      const rateLimited = 'Слишком много запросов. Повторите позже.';
      const unconfirmed =
        'Результат не подтверждён. Проверьте объявление или повторите действие.';
      let blocked = '';
      let sessionExpired = false;
      let summaryChanged = false;
      let quotaChanged = false;
      const requireNewSession = () => {
        sessionExpired = true;
        blocked = 'Сеанс завершился. Войдите в аккаунт и проверьте объявления.';
        if (sessionCurrent()) requireSignIn();
      };

      for (const { id, row } of targets) {
        const title = row?.title || row?.address || 'Без названия';
        const skip = (reason: string) =>
          outcomes.push({ id, title, outcome: 'skipped', reason });
        if (!row) {
          skip('Объявление отсутствует в текущем списке.');
          continue;
        }
        if (!Number.isSafeInteger(row.version) || row.version <= 0) {
          skip('Обновите список, чтобы получить текущую версию объявления.');
          continue;
        }
        if (!sessionCurrent() || blocked) {
          skip(blocked || 'Сеанс изменился. Откройте список заново.');
          continue;
        }
        if (
          action === 'renew' &&
          (row.status !== 'published' || row.publication_expired)
        ) {
          skip(
            'Для снятого объявления откройте «Продлить» в меню и пройдите модерацию повторно.',
          );
          continue;
        }
        if (
          action === 'archive' &&
          !['published', 'paused'].includes(row.status)
        ) {
          skip(
            'В архив можно перенести активное или приостановленное объявление.',
          );
          continue;
        }

        summaryChanged = true;
        quotaChanged ||= row.status === 'published' && action !== 'renew';
        try {
          if (action === 'delete') {
            const result = await sendDeletion(row);
            if (result?.id !== id || result.deleted !== true) {
              skip(unconfirmed);
              continue;
            }
            if (sessionCurrent()) forgetRow(id);
          } else {
            const updated = await (action === 'renew'
              ? sendRenewal(row)
              : sendTransition(row, 'archived'));
            if (
              updated?.id !== id ||
              !Number.isSafeInteger(updated.version) ||
              updated.version <= row.version ||
              (action === 'renew'
                ? updated.status !== 'published' ||
                  !Number.isFinite(Date.parse(updated.published_at ?? ''))
                : updated.status !== 'archived')
            ) {
              skip(unconfirmed);
              continue;
            }
            if (sessionCurrent()) updateRow(updated);
          }
          applied++;
          outcomes.push({ id, title, outcome: 'applied' });
        } catch (failure) {
          if (failure instanceof ListingContentError) {
            if (sessionCurrent()) setError(failure);
            if (failure.accountBlocked) blocked = failure.message;
            skip(failure.message);
          } else if (failure instanceof ApiError && failure.status === 401) {
            requireNewSession();
            skip(blocked);
          } else if (failure instanceof ApiError && failure.status === 429) {
            blocked = rateLimited;
            skip(blocked);
          } else if (
            failure instanceof ApiError &&
            failure.status === 409 &&
            sessionCurrent()
          ) {
            const fresh = await api<Listing>(`v1/listings/${id}`).catch(
              (error: unknown) => {
                if (error instanceof ApiError && error.status === 401)
                  requireNewSession();
                if (error instanceof ApiError && error.status === 429)
                  blocked = rateLimited;
              },
            );
            if (
              fresh?.id === id &&
              fresh.version >= row.version &&
              sessionCurrent()
            ) {
              updateRow(fresh);
              quotaChanged ||=
                fresh.status !== row.status &&
                (row.status === 'published' || fresh.status === 'published');
              skip('Объявление изменилось. Проверьте обновлённые данные.');
            } else
              skip(
                blocked ||
                  'Объявление изменилось. Обновите список перед повтором.',
              );
          } else if (
            failure instanceof ApiError &&
            [403, 404].includes(failure.status)
          ) {
            skip('Объявление недоступно для этого действия.');
          } else {
            skip(unconfirmed);
          }
        }
      }
      if (sessionCurrent() && !sessionExpired && summaryChanged) {
        refreshSummary();
        if (owner && quotaChanged) await refreshQuota();
      }
    });
    if (outcomes.length === targets.length)
      return { action, total: targets.length, applied, items: outcomes };
  }
  async function changeRowPrice(id: string, version: number, price: number) {
    let saved = false;
    await run(async () => {
      const updated = await api<Listing>(
        `v1/listings/${id}/price`,
        'PATCH',
        { version, price },
        { idempotencyKey: key({ id, version }, 'price-' + price) },
      ).catch(async (failure: unknown) => {
        if (failure instanceof ApiError && failure.status === 409) {
          updateRow(await api<Listing>(`v1/listings/${id}`));
          throw new Error(
            'Объявление изменилось. Отмените ввод цены и проверьте обновлённые данные.',
            { cause: failure },
          );
        }
        throw failure;
      });
      if (!mounted.current) return;
      updateRow(updated);
      setNotice('Цена сохранена.');
      saved = true;
    }, true);
    return saved;
  }
  function confirmSubmission() {
    setPreviewOpen(false);
    setNotice(moderationConfirmation);
  }
  async function checkSubmissionStatus() {
    if (!listing || !submissionStatusPending) return;
    const request = epoch.current;
    const current = await api<Listing>(`v1/listings/${listing.id}`).catch(
      (error: unknown) => {
        if (
          error instanceof ApiError &&
          error.status < 500 &&
          error.status !== 408
        )
          throw error;
        throw new Error(
          'Не удалось проверить статус отправки. Попробуйте после восстановления связи.',
          { cause: error },
        );
      },
    );
    if (!mounted.current || request !== epoch.current) return;
    if (current.id !== listing.id)
      throw new Error('Не удалось проверить статус этого объявления.');
    if (
      current.version !== listing.version ||
      current.status !== listing.status
    )
      assign(current);
    setSubmissionStatusPending(false);

    const nextVersion = current.version === listing.version + 1;
    if (current.status === 'moderation') {
      if (
        listing.status === 'processing' &&
        nextVersion &&
        transitionKeys.current.has(
          `${listing.id}:${listing.version}:moderation`,
        )
      ) {
        recordStatisticsGoal('listing_submitted');
      }
      confirmSubmission();
      return;
    }
    if (
      (current.version === listing.version &&
        current.status === listing.status) ||
      (current.status === 'processing' &&
        nextVersion &&
        transitionKeys.current.has(
          `${listing.id}:${listing.version}:processing`,
        ))
    ) {
      setNotice('Отправка ещё не завершена. Можно повторить отправку.');
      return;
    }
    setPreviewOpen(false);
    setNotice('Статус объявления изменился. Проверьте обновлённые данные.');
  }
  async function reviewListing(action: 'preview' | 'draft-preview' | 'submit') {
    if (!listing || (action === 'submit' && !previewOpen)) return;
    if (submissionStatusPending) {
      await checkSubmissionStatus();
      return;
    }
    const request = epoch.current;
    const [{ value, photos }, currentContacts] = await Promise.all([
      refresh(listing.id),
      action === 'draft-preview'
        ? getListingContactSettings(listing.id).catch(() => null)
        : getListingContactSettings(listing.id),
    ]);
    if (!mounted.current || request !== epoch.current) return;
    if (value.id !== listing.id)
      throw new Error('Не удалось проверить данные этого объявления.');
    const data = value.property_id
      ? await propertyEditorData(value.property_id)
      : null;
    if (!mounted.current || request !== epoch.current) return;
    setContacts(currentContacts);
    assign(value);
    setSubmissionStatusPending(false);
    setMedia(photos);
    setProperty(data?.details ?? null);
    setPropertyDefinitions(data?.fields ?? []);

    if (value.status === 'moderation') {
      // A retry can confirm that the previous submission reached the server.
      if (
        action === 'submit' &&
        listing.status === 'processing' &&
        value.version === listing.version + 1 &&
        transitionKeys.current.has(
          `${listing.id}:${listing.version}:moderation`,
        )
      ) {
        recordStatisticsGoal('listing_submitted');
      }
      confirmSubmission();
      return;
    }
    let invalid: string | undefined;
    if (!['draft', 'paused', 'rejected', 'processing'].includes(value.status))
      invalid = 'Статус объявления изменился. Проверьте его перед отправкой.';
    else if (action === 'draft-preview') {
      setPreviewOpen(true);
      return;
    } else if (!mediaReadyForModeration(photos))
      invalid =
        'Список фотографий изменился. Проверьте фотографии перед отправкой.';
    else if (value.description.trim().length < 15)
      invalid =
        'Описание изменилось. Сохраните описание длиной не менее 15 символов перед отправкой.';
    else if (
      data &&
      Object.keys(
        attributeIssues(
          listingAttributeFields(
            data.details.category_code,
            dealAttributeFields(data.fields, value.deal_type),
            data.details.attributes.commercial_property_type,
            data.details.attributes,
            value.deal_type,
          ),
          data.details.attributes,
          data.details.category_code === 'commercial' &&
            data.details.attributes.commercial_property_type === commercialLand,
          data.details.attributes.building_year,
        ),
      ).length
    )
      invalid =
        'Проверьте обязательные характеристики объекта перед отправкой.';
    else
      invalid =
        offerValidationError(value.title, Number(value.price)) ||
        Object.values(
          termsIssues(
            value.deal_type,
            value.terms ?? {},
            value.externalMedia ?? {},
            true,
            data?.details.category_code,
          ),
        )[0];
    if (invalid) {
      setPreviewOpen(false);
      throw new Error(invalid);
    }
    if (action === 'preview') {
      setPreviewOpen(true);
      return;
    }
    if (!currentContacts)
      throw new Error('Обновите контакты объявления перед отправкой.');
    if (!hasPublicationContact(currentContacts)) {
      setPreviewOpen(false);
      throw new Error(
        !currentContacts.canEdit
          ? 'Автору нужно выбрать номер в контактах объявления.'
          : currentContacts.publicationPhoneRequired
            ? 'Выберите свой номер для подачи объявления.'
            : 'Выберите телефон для звонков в контактах объявления или включите только сообщения в профиле.',
      );
    }
    const recoveredProcessing =
      value.status === 'processing' &&
      value.version === listing.version + 1 &&
      transitionKeys.current.has(`${listing.id}:${listing.version}:processing`);
    if (
      !contacts ||
      contacts.mode !== currentContacts.mode ||
      JSON.stringify(visiblePhones(contacts).map((p) => p.phone)) !==
        JSON.stringify(visiblePhones(currentContacts).map((p) => p.phone)) ||
      (value.version !== listing.version && !recoveredProcessing) ||
      data?.details.id !== property?.id ||
      data?.details.version !== property?.version ||
      photos.length !== media.length ||
      photos.some(
        (item, index) =>
          item.id !== media[index]?.id || item.kind !== media[index]?.kind,
      )
    ) {
      setPreviewOpen(false);
      throw new Error(
        'Объявление изменилось. Откройте предпросмотр ещё раз и проверьте обновлённые данные.',
      );
    }
    let current: Listing = value;
    const advance = async (
      item: Listing,
      target: 'processing' | 'moderation',
    ) => {
      try {
        const updated = await transition(item, target);
        if (updated.id !== item.id)
          throw new Error('Не удалось подтвердить статус этого объявления.');
        return updated;
      } catch (error) {
        if (
          mounted.current &&
          request === epoch.current &&
          error instanceof ListingContentError &&
          error.rejectedVersion !== undefined &&
          error.rejectedVersion > item.version
        ) {
          assign({
            ...item,
            status: 'rejected',
            version: error.rejectedVersion,
          });
          setReason(error.message);
          setSubmissionStatusPending(false);
        }
        if (
          !mounted.current ||
          request !== epoch.current ||
          (error instanceof ApiError &&
            error.status < 500 &&
            error.status !== 408)
        )
          throw error;
        setSubmissionStatusPending(true);
        throw new Error(
          'Не удалось подтвердить отправку. Проверьте статус после восстановления связи.',
          { cause: error },
        );
      }
    };
    if (current.status !== 'processing') {
      current = await advance(current, 'processing');
      if (!mounted.current || request !== epoch.current) return;
      assign(current);
    }
    if (!['processing', 'moderation'].includes(current.status)) {
      setPreviewOpen(false);
      throw new Error(
        'Статус объявления изменился. Проверьте его перед отправкой.',
      );
    }
    const submitted =
      current.status === 'moderation'
        ? current
        : await advance(current, 'moderation');
    if (!mounted.current || request !== epoch.current) return;
    assign(submitted);
    if (submitted.status !== 'moderation') {
      setPreviewOpen(false);
      throw new Error(
        'Статус объявления изменился. Проверьте его перед отправкой.',
      );
    }
    confirmSubmission();
  }
  async function savePhotoOrder(photoIds: string[], action: 'cover' | 'order') {
    if (
      !listing ||
      !editable ||
      (hasUnsavedChanges && action !== 'cover') ||
      uploadPending ||
      mediaRefreshNeeded
    )
      return;
    const request = epoch.current;
    const expected: PhotoRevision = {
      listingId: listing.id,
      baseVersion: listing.version,
      version: null,
      mediaIds: media.map(({ id }) => id),
      photoOrder: photoIds,
    };
    let failure: unknown;
    try {
      const result = await api<{ version: number }>(
        `v1/media/listing/${listing.id}/photo-order`,
        'PUT',
        {
          version: listing.version,
          photoIds,
        },
      );
      if (result.version === listing.version + 1)
        expected.version = result.version;
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) throw error;
      // If the response was lost, verify both the new revision and its order
      // on readback. A rejected request never advances a dirty edit baseline.
      if (error instanceof TypeError) expected.version = listing.version + 1;
      failure = error;
    }
    if (!mounted.current || request !== epoch.current) return;
    try {
      const fresh = await refresh(listing.id);
      if (!mounted.current || request !== epoch.current) return;
      syncPhotoChange(fresh, hasUnsavedChanges, expected);
      setMedia(fresh.photos);
      setMediaRefreshNeeded(false);
      if (
        expected.version !== null &&
        matchesPhotoOrder(fresh.photos, photoIds)
      ) {
        setNotice(savedOrder);
        return;
      }
    } catch (error) {
      if (!mounted.current || request !== epoch.current) return;
      if (error instanceof ApiError && error.status === 401) throw error;
      setMediaRefreshNeeded(expected);
      throw new Error(checkingOrder, { cause: error });
    }
    if (failure instanceof ApiError && failure.status !== 409) throw failure;
    throw new Error(changedOrder);
  }
  async function saveMediaKind(item: Media, kind: 'photo' | 'floor_plan') {
    if (
      !listing ||
      !editable ||
      hasUnsavedChanges ||
      uploadPending ||
      mediaRefreshNeeded ||
      !hasReadyPreview(item) ||
      item.kind === kind
    )
      return;
    const request = epoch.current;
    let failure: unknown;
    try {
      await api(`v1/media/listing/${listing.id}/file/${item.id}/kind`, 'PUT', {
        version: listing.version,
        kind,
      });
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) throw error;
      failure = error;
    }
    if (!mounted.current || request !== epoch.current) return;
    let fresh: Awaited<ReturnType<typeof refresh>>;
    try {
      fresh = await refresh(listing.id);
    } catch (error) {
      if (!mounted.current || request !== epoch.current) return;
      if (error instanceof ApiError && error.status === 401) throw error;
      setMediaRefreshNeeded(true);
      throw new Error(
        'Не удалось проверить тип файла. Обновите список файлов.',
        { cause: error },
      );
    }
    if (!mounted.current || request !== epoch.current) return;
    assign(fresh.value);
    setMedia(fresh.photos);
    setMediaRefreshNeeded(false);
    if (
      fresh.photos.some((file) => file.id === item.id && file.kind === kind)
    ) {
      setNotice(
        kind === 'floor_plan'
          ? 'Снимок перенесён в планировки.'
          : 'Планировка перенесена в фотографии.',
      );
      return;
    }
    if (failure instanceof ApiError) throw failure;
    throw new Error(
      'Тип файла не изменился. Проверьте список файлов и попробуйте ещё раз.',
      { cause: failure },
    );
  }
  async function closeSavedDraft(value: Listing) {
    if (!mounted.current) return;
    if (value.status !== 'draft')
      throw new Error(
        'Статус объявления изменился. Откройте его снова в кабинете.',
      );
    const checkpoint = draftOffer.current;
    if (
      checkpoint &&
      accountUserId &&
      checkpoint.key === draftOfferKey(accountUserId, value.id) &&
      !Object.keys(remainingDraftOfferEdits(value, checkpoint.edits)).length
    ) {
      removeDraftOffer(checkpoint);
      draftOffer.current = null;
    }
    if (creationOnly) {
      setPropertyEdits(null);
      setPreviewOpen(false);
      setDraftToReopen(value.id);
      setListing(null);
      setNotice(
        'Черновик сохранён. Продолжить заполнение можно в разделе «Черновики».',
      );
      return;
    }
    const saved = { ...items.find((item) => item.id === value.id), ...value };
    const filter = cabinetStatusFilter('draft');
    setItems([saved]);
    setListFilters(filter);
    setMore(false);
    listCursor.current = '';
    setPropertyEdits(null);
    setDraftToReopen(value.id);
    setPreviewOpen(false);
    inventoryOrigin.current = null;
    focusSavedList.current = 'heading';
    setListing(null);
    setNotice(
      'Черновик сохранён. Продолжить заполнение можно в разделе «Черновики».',
    );
    const url = new URL(window.location.href);
    if (url.pathname === '/account/listings') {
      url.searchParams.set('status', 'draft');
      url.searchParams.delete('listing');
      url.searchParams.delete('edit');
      url.searchParams.delete('tab');
      url.hash = '';
      window.history.replaceState(window.history.state, '', url);
    }
    try {
      await searchListings(filter, undefined, saved);
    } catch {
      if (mounted.current) setListLoadFailed(true);
    }
  }
  async function keepDraft() {
    if (!listing) return;
    const current = await api<Listing>(`v1/listings/${listing.id}`);
    if (!mounted.current) return;
    if (current.status === 'draft') {
      await closeSavedDraft(current);
    } else if (
      current.version !== listing.version ||
      current.status !== listing.status
    ) {
      throw new Error(
        'Статус объявления изменился. Откройте его снова в кабинете.',
      );
    } else if (current.status === 'paused') {
      await closeSavedDraft(
        await api<Listing>(`v1/listings/${current.id}`, 'PATCH', {
          version: current.version,
        }),
      );
    } else if (['rejected', 'processing'].includes(current.status)) {
      await closeSavedDraft(await transition(current, 'draft'));
    } else {
      throw new Error(
        'Статус объявления изменился. Откройте его снова в кабинете.',
      );
    }
  }
  const editable =
    listing &&
    (previewOpen || !submissionStatusPending) &&
    ['draft', 'paused', 'rejected'].includes(listing.status);
  const hasCreationSteps = usesApartmentSteps(
    listing?.deal_type,
    property?.category_code,
  );
  const deal = listing?.deal_type ?? '';
  const category = property?.category_code ?? '';
  const propertyInputs = cleanListingAttributes<Record<string, unknown>>(
    deal,
    category,
    {
      ...property?.attributes,
      ...propertyEdits,
    },
  );
  const commercialType = propertyInputs.commercial_property_type;
  const propertyFields = listingAttributeFields(
    category,
    dealAttributeFields(propertyDefinitions, deal),
    commercialType,
    propertyInputs,
    deal,
  );
  const transportFields = hasCreationSteps
    ? propertyFields.filter(({ code }) => metroAttributeCodes.includes(code))
    : [];
  const propertyAddress = property?.address;
  const stationPoint =
    typeof propertyAddress?.latitude === 'number' &&
    typeof propertyAddress.longitude === 'number'
      ? { lat: propertyAddress.latitude, lon: propertyAddress.longitude }
      : undefined;
  const detailsPropertyFields = propertyFields.filter(
    (field) => !transportFields.includes(field),
  );
  const stagedCreation = creationOnly && Boolean(editable);
  const changedLinks = mediaChanges(externalMedia, listing?.externalMedia);
  const linksChanged = Object.keys(changedLinks).length > 0;
  const termsChanged =
    JSON.stringify(terms) !== JSON.stringify(listing?.terms ?? {});
  const offerDirty =
    listing &&
    (title !== listing.title ||
      price !== String(listing.price ?? '') ||
      description !== listing.description ||
      termsChanged);
  const dirty = listing && (offerDirty || linksChanged);
  if (staleDraftVersion !== null && !offerDirty) setStaleDraftVersion(null);
  const hasUnsavedChanges =
    Boolean(dirty) || propertyDirty || publishedEditDirty;
  const draftWarning = listing?.status === 'draft' &&
    staleDraftVersion !== null &&
    dirty && (
      <p role="alert">
        <strong>Черновик на сервере изменился.</strong> Проверьте
        восстановленные правки перед сохранением.
      </p>
    );
  // Links can still be edited while a media request is in flight.
  useLayoutEffect(() => {
    unsavedAtRefresh.current = hasUnsavedChanges;
  }, [hasUnsavedChanges]);
  useLayoutEffect(() => {
    if (!accountUserId || readOnly || listing?.status !== 'draft') return;
    const key = draftOfferKey(accountUserId, listing.id);
    const previous =
      draftOffer.current?.key === key ? draftOffer.current : null;
    const termChanges = changedDraftTerms(terms, listing.terms ?? {});
    const edits: DraftOfferEdits = {
      ...(title !== listing.title && { title }),
      ...(price !== String(listing.price ?? '') && { price }),
      ...(description !== listing.description && { description }),
      ...(Object.keys(termChanges).length > 0 && { terms: termChanges }),
    };
    if (!Object.keys(edits).length) {
      removeDraftOffer(previous);
      draftOffer.current = null;
      return;
    }
    // Reopening older local edits is not a successful save against the new version.
    const version = staleDraftVersion ?? listing.version;
    const dealType = listing.deal_type;
    const stored = JSON.stringify({ version, dealType, edits });
    if (stored === previous?.stored) return;
    try {
      localStorage.setItem(key, stored);
      draftOffer.current = { key, stored, version, dealType, edits };
    } catch {
      draftOffer.current = null;
    }
  }, [
    accountUserId,
    description,
    listing,
    price,
    readOnly,
    staleDraftVersion,
    terms,
    title,
  ]);
  function returnToInventory() {
    if (busy || creating || loading || uploadPending) return;
    const checkpoint = draftOffer.current;
    const keepOffer =
      checkpoint !== null &&
      !!accountUserId &&
      !readOnly &&
      listing?.status === 'draft' &&
      checkpoint.key === draftOfferKey(accountUserId, listing.id) &&
      readDraftOffer(checkpoint.key)?.stored === checkpoint.stored;
    if (
      hasUnsavedChanges &&
      (!keepOffer || propertyDirty || linksChanged || publishedEditDirty)
    ) {
      if (
        !window.confirm(
          keepOffer
            ? 'Правки названия, цены, описания и условий останутся в этом браузере. Остальные несохранённые правки будут потеряны. Выйти из редактора?'
            : 'В объявлении есть несохранённые правки. Выйти без сохранения?',
        )
      )
        return;
      if (
        keepOffer &&
        readDraftOffer(checkpoint.key)?.stored !== checkpoint.stored
      ) {
        setError(
          'Не удалось подтвердить сохранение правок в этом браузере. Они ещё открыты в редакторе.',
        );
        return;
      }
    }
    epoch.current++;
    listGeneration.current++;
    const origin = inventoryOrigin.current;
    inventoryOrigin.current = null;
    setActivityTarget(null);
    focusSavedList.current = creationOnly
      ? null
      : origin && origin.listingId === listing?.id
        ? origin
        : 'heading';
    correctionTarget.current = null;
    setPublishedEditTarget(null);
    if (!keepOffer) removeDraftOffer(checkpoint);
    draftOffer.current = null;
    setPropertyEdits(null);
    setListing(null);
    setSubmissionStatusPending(false);
    setNotice(
      keepOffer
        ? 'Правки черновика остались в этом браузере. Откройте черновик, чтобы сохранить их в кабинете.'
        : '',
    );
    setError('');
    const url = new URL(window.location.href);
    if (creationOnly) {
      setCreationListing('');
      setResumeFormId('');
      setDraftToReopen(null);
      url.searchParams.delete('draft');
    }
    if (
      url.pathname === listingCreationPath ||
      url.pathname === '/account/listings'
    ) {
      url.searchParams.delete('listing');
      url.searchParams.delete('edit');
      url.searchParams.delete('section');
      url.hash = '';
      window.history.replaceState(window.history.state, '', url);
    }
  }
  const syncPublications = useEffectEvent(async () => {
    if (
      creationOnly ||
      !allowed ||
      checking ||
      creating ||
      loading ||
      acting.current ||
      publishedEditing ||
      hasUnsavedChanges
    )
      return;
    const request = ++listGeneration.current;
    const keepInventory =
      inventoryLayout &&
      listing != null &&
      inventoryOrigin.current?.listingId === listing.id;
    refreshSummary();
    try {
      const [page, current] = await Promise.all([
        keepInventory
          ? null
          : api<Listing[]>(
              'v1/listings?limit=20' + (listFilters ? '&' + listFilters : ''),
            ),
        listing?.status === 'published'
          ? api<Listing>(`v1/listings/${listing.id}`).catch(() => null)
          : null,
      ]);
      if (!mounted.current || request !== listGeneration.current) return;
      if (page) {
        setItems(page);
        setMore(page.length === 20);
        listCursor.current = page.at(-1)?.id ?? '';
        setListLoadFailed(false);
      }
      setDraftRevision((value) => value + 1);
      if (current) assign(current);
      if (owner) void refreshQuota();
    } catch (failure) {
      if (!mounted.current || request !== listGeneration.current) return;
      if (failure instanceof ApiError && failure.status === 401)
        requireSignIn();
      else setListLoadFailed(true);
    }
  });
  const nearestDeadline = Math.min(
    ...[...items, listing].flatMap((row) => {
      const deadline =
        row?.status === 'published'
          ? publicationDeadline(row.published_at)
          : NaN;
      return Number.isFinite(deadline) ? [deadline] : [];
    }),
  );
  useEffect(() => {
    if (
      creationOnly ||
      !allowed ||
      checking ||
      busy ||
      creating ||
      loading ||
      publishedEditing ||
      hasUnsavedChanges
    )
      return;
    const refresh = () => void syncPublications();
    const restore = (event: PageTransitionEvent) => {
      if (event.persisted) refresh();
    };
    window.addEventListener('focus', refresh);
    window.addEventListener('pageshow', restore);
    let timeout: number;
    if (Number.isFinite(nearestDeadline)) {
      const schedule = () => {
        const remaining = nearestDeadline - Date.now();
        timeout = window.setTimeout(
          () => {
            if (Date.now() >= nearestDeadline) refresh();
            schedule();
          },
          remaining > 0 ? Math.min(remaining, 2_000_000_000) : 15_000,
        );
      };
      schedule();
    }
    return () => {
      window.clearTimeout(timeout);
      window.removeEventListener('focus', refresh);
      window.removeEventListener('pageshow', restore);
    };
  }, [
    creationOnly,
    allowed,
    checking,
    busy,
    creating,
    loading,
    publishedEditing,
    hasUnsavedChanges,
    nearestDeadline,
  ]);
  const pendingEdits =
    hasUnsavedChanges || wizardDirty || uploadPending || publishedEditBusy;
  useBeforeUnload(pendingEdits);
  useEffect(() => {
    if (!pendingEdits) return;
    function protectListingEdits(event: MouseEvent) {
      if (
        event.defaultPrevented ||
        event.button !== 0 ||
        event.ctrlKey ||
        event.metaKey ||
        event.shiftKey ||
        event.altKey
      )
        return;
      const link =
        event.target instanceof Element
          ? event.target.closest<HTMLAnchorElement>('a[href]')
          : null;
      if (
        !link ||
        (link.target && link.target !== '_self') ||
        link.hasAttribute('download')
      )
        return;
      const destination = new URL(link.href);
      if (destination.protocol !== 'https:' && destination.protocol !== 'http:')
        return;
      if (
        destination.origin === location.origin &&
        destination.pathname === location.pathname &&
        destination.search === location.search &&
        destination.hash
      )
        return;
      if (
        !window.confirm(
          uploadPending
            ? 'Загрузка фото ещё не завершена. При выходе оставшиеся файлы придётся выбрать заново. Выйти?'
            : 'В объявлении есть несохранённые правки. Выйти без сохранения?',
        )
      ) {
        event.preventDefault();
        event.stopPropagation();
      }
    }
    document.addEventListener('click', protectListingEdits, true);
    return () =>
      document.removeEventListener('click', protectListingEdits, true);
  }, [pendingEdits, uploadPending]);
  const readyGallery = readyListingPhotos(media);
  const readyPhotos = readyGallery.length;
  const photographs = media.filter((item) => item.kind === 'photo');
  const photoCount = photographs.length;
  const failedPhotos = photographs.filter(
    (item) =>
      item.state === 'failed' ||
      (item.state === 'ready' && !hasReadyPreview(item)),
  ).length;
  const coverStatus =
    !photoCount || readyPhotos
      ? undefined
      : failedPhotos
        ? `Не удалось обработать фото: ${failedPhotos} из ${photoCount}. Проверьте раздел «Фото».`
        : 'Обрабатываем фотографии. Обложка появится автоматически.';
  const processingImages = media.some(isProcessingImage);
  const listingId = listing?.id;
  const refusals = usePhotoRefusals(editable ? listingId : undefined);
  const listingStatus = listing?.status;
  const activityRow =
    activityTarget &&
    activityTarget.userId === accountUserId &&
    allowed &&
    !readOnly &&
    !checking &&
    !busy &&
    !creating &&
    !loading &&
    !publishedEditing
      ? items.find(
          (row) =>
            row.id === activityTarget.id &&
            ownsListingActivity(row, accountUserId, row),
        )
      : undefined;
  // An old selection must not reopen when a withdrawn row later reappears.
  if (activityTarget && !activityRow) setActivityTarget(null);
  useEffect(() => {
    if (
      !activityTarget ||
      !activityRow ||
      activityTarget.verifiedTitle !== undefined
    )
      return;
    const { id, userId } = activityTarget;
    // The menu restores its own trigger. Fall back to the row on touch
    // browsers that leave focus on the document after a button press.
    if (document.activeElement === document.body)
      inventoryTitle(id)?.focus({ preventScroll: true });
    const origin = document.activeElement;
    let active = true;
    const cancel = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      active = false;
      setActivityTarget(null);
    };
    document.addEventListener('keydown', cancel);
    // Recheck the seller without opening the editor or fetching its media.
    void api<Listing>('v1/listings/' + encodeURIComponent(id)).then(
      (detail) => {
        if (!active) return;
        if (document.activeElement !== origin || !origin?.isConnected) {
          setActivityTarget(null);
          return;
        }
        if (
          detail?.id !== id ||
          !ownsListingActivity(detail, userId, activityRow)
        ) {
          if (detail?.id === id)
            setItems((rows) =>
              rows.map((row) => (row.id === id ? { ...row, ...detail } : row)),
            );
          setActivityTarget(null);
          setError('Статистика этого объявления недоступна.');
          return;
        }
        setActivityTarget({
          id,
          userId,
          verifiedTitle:
            detail.title ||
            activityRow.title ||
            activityRow.address ||
            'Без названия',
        });
      },
      (failure: unknown) => {
        if (!active) return;
        setActivityTarget(null);
        if (failure instanceof ApiError && failure.status === 401) {
          requireSignIn();
          return;
        }
        setError(
          failure instanceof ApiError && [403, 404].includes(failure.status)
            ? 'Статистика этого объявления недоступна.'
            : 'Не удалось проверить доступ к статистике. Попробуйте ещё раз.',
        );
      },
    );
    return () => {
      active = false;
      document.removeEventListener('keydown', cancel);
    };
  }, [activityTarget, activityRow, requireSignIn]);
  const showListingActivity =
    !creationOnly &&
    !readOnly &&
    !loading &&
    listing != null &&
    ownsListingActivity(
      listing,
      accountUserId,
      items.find(({ id }) => id === listing.id),
    );
  useLayoutEffect(() => {
    if (!publishedEditing && focusPublishedDetails.current) {
      focusPublishedDetails.current = false;
      editorHeading.current?.focus();
    }
    if (
      !loading &&
      listingId &&
      (createdDraftToFocus.current === listingId ||
        explicitOpen.current === listingId)
    ) {
      createdDraftToFocus.current = null;
      explicitOpen.current = null;
      if (
        document.activeElement === document.body ||
        document.activeElement === focusBeforeOpen.current
      ) {
        editorHeading.current?.focus();
      }
      focusBeforeOpen.current = null;
    }
  }, [listingId, listingStatus, loading, publishedEditing]);
  const completedPhotos =
    uploadProgress?.kind === 'photo' && !uploadProgress.files.length
      ? uploadProgress.batch
      : undefined;
  const checkedPhotos = useRef<UploadProgress['batch']>(undefined);
  useEffect(() => {
    if (
      !allowed ||
      !listingId ||
      (!processingImages && !mediaRefreshNeeded) ||
      busy ||
      creating
    )
      return;
    let active = true;
    let checkingImages = false;
    let followUp: number | undefined;
    const started = performance.now();
    const checkImages = async (afterUpload = false) => {
      if (!active || checkingImages || acting.current) return;
      checkingImages = true;
      try {
        const updated = mediaRefreshNeeded ? await refresh(listingId) : null;
        const images =
          updated?.photos ??
          (await api<Media[]>(`v1/media/listing/${listingId}`));
        if (active && !acting.current) {
          if (updated) {
            syncPhotoChange(updated, hasUnsavedChanges, mediaRefresh);
            if (typeof mediaRefresh === 'object' && mediaRefresh.photoOrder) {
              const confirmed =
                mediaRefresh.version !== null &&
                matchesPhotoOrder(images, mediaRefresh.photoOrder);
              setError((message) =>
                message === checkingOrder
                  ? confirmed
                    ? ''
                    : changedOrder
                  : message,
              );
              if (confirmed) setNotice(savedOrder);
            }
          }
          setMedia(images);
          setMediaRefreshNeeded(false);
          // One bounded follow-up only for a successful, still-pending batch.
          if (
            afterUpload &&
            performance.now() - started < 1500 &&
            images.some(isProcessingImage)
          ) {
            followUp = window.setTimeout(() => void checkImages(), 450);
          }
        }
      } catch (failure) {
        if (
          active &&
          !acting.current &&
          failure instanceof ApiError &&
          failure.status === 401
        ) {
          window.clearInterval(timer);
          requireSignIn();
          setError(failure.message);
        }
      } finally {
        checkingImages = false;
      }
    };
    const timer = window.setInterval(checkImages, 3000);
    // Keep the normal cadence and the single-request guard for slow batches.
    const early =
      completedPhotos &&
      completedPhotos.added > 0 &&
      completedPhotos !== checkedPhotos.current &&
      processingImages &&
      !mediaRefreshNeeded
        ? window.setTimeout(() => {
            checkedPhotos.current = completedPhotos;
            void checkImages(true);
          }, 200)
        : undefined;
    return () => {
      active = false;
      window.clearTimeout(early);
      window.clearTimeout(followUp);
      window.clearInterval(timer);
    };
  }, [
    allowed,
    listingId,
    processingImages,
    completedPhotos,
    mediaRefreshNeeded,
    mediaRefresh,
    busy,
    creating,
    hasUnsavedChanges,
    syncPhotoChange,
    refresh,
    requireSignIn,
  ]);
  const isCommercialLand =
    property?.category_code === 'commercial' &&
    commercialType === commercialLand;
  const missingFields = property
    ? missingRequiredFields(property.attributes, propertyFields)
    : [];
  const ready = !mediaRefreshNeeded && mediaReadyForModeration(media);
  const savedOfferError = listing
    ? offerValidationError(listing.title, Number(listing.price))
    : undefined;
  const [generating, setGenerating] = useState(false);
  const textIssue = descriptionError(description);
  const textBlocked = Boolean(
    textIssue || descriptionError(title) || generating,
  );
  const currentOfferIssues = offerIssues(title, Number(price));
  if (textIssue) currentOfferIssues.description = textIssue;
  const validateTerms = (forPublication: boolean) =>
    termsIssues(
      deal,
      terms,
      externalMedia,
      forPublication,
      property?.category_code,
    );
  const currentTermIssues = validateTerms(true);
  const currentPropertyIssues = property
    ? attributeIssues(
        propertyFields,
        propertyInputs,
        isCommercialLand,
        property.attributes.building_year,
      )
    : {};
  const propertyProblem =
    listing?.property_id && !property
      ? 'Откройте объявление повторно, чтобы загрузить характеристики.'
      : Object.values(currentPropertyIssues)[0];
  const descriptionProblem =
    currentOfferIssues.title ||
    textIssue ||
    (description.trim().length < 15
      ? 'Добавьте описание от 15 символов.'
      : undefined);
  const priceProblem =
    currentOfferIssues.price || Object.values(currentTermIssues)[0];
  const phoneMissing = contacts && !hasPublicationContact(contacts);
  const contactProblem = !contacts
    ? 'Обновите контакты объявления.'
    : phoneMissing
      ? contacts.canEdit
        ? contacts.publicationPhoneRequired
          ? 'Выберите свой номер для подачи объявления.'
          : 'Выберите телефон для звонков.'
        : 'Контакты проверяет автор объявления.'
      : undefined;
  const photoProblem = mediaRefreshNeeded
    ? 'Дождитесь обновления списка файлов.'
    : uploadPending
      ? 'Завершите загрузку выбранных файлов.'
      : processingImages
        ? `Ждём окончания проверки. Осталось файлов: ${media.filter(isProcessingImage).length}.`
        : !ready
          ? readyPhotos < 3
            ? `Нужно 3 проверенных фото. Добавьте ещё ${3 - readyPhotos}.`
            : 'Проверьте планировку и готовность файлов.'
          : undefined;
  const previewBlocked = Boolean(
    !ready ||
    textBlocked ||
    propertyProblem ||
    savedOfferError ||
    (listing?.description.trim().length ?? 0) < 15 ||
    hasUnsavedChanges ||
    uploadPending ||
    priceProblem,
  );
  const submissionBlocked =
    previewBlocked || !contacts || Boolean(phoneMissing);
  const canReview =
    listing &&
    ['draft', 'paused', 'rejected', 'processing'].includes(listing.status);
  const editorSections: ListingSection[] = [
    ...(property?.address?.formatted || listing?.address
      ? [{ key: 'address', label: 'Объект и адрес' }]
      : []),
    ...(listing?.property_id && (propertyFields.length > 0 || propertyProblem)
      ? [
          {
            key: 'property',
            label: 'Характеристики',
            hint:
              propertyProblem ||
              (propertyDirty ? 'Сохраните характеристики.' : undefined),
          },
        ]
      : []),
    {
      key: 'description',
      label: 'Название и описание',
      hint:
        descriptionProblem ||
        (listing &&
        (listing.description !== description || listing.title !== title)
          ? 'Сохраните изменения.'
          : undefined),
    },
    {
      key: 'price',
      label: 'Цена и условия',
      hint:
        priceProblem ||
        (listing &&
        (price !== (listing.price ?? '') || termsChanged || linksChanged)
          ? 'Сохраните изменения.'
          : undefined),
    },
    { key: 'contacts', label: 'Контакты', hint: contactProblem },
    { key: 'photos', label: 'Фотографии и планировка', hint: photoProblem },
    {
      key: 'preview',
      label: 'Предпросмотр и отправка',
      hint: submissionBlocked ? 'Дополните обязательные сведения.' : undefined,
    },
  ];
  if (hasCreationSteps) {
    const photos = editorSections.findIndex(({ key }) => key === 'photos');
    const description = editorSections.findIndex(
      ({ key }) => key === 'description',
    );
    const [section] = editorSections.splice(photos, 1);
    editorSections.splice(description, 0, {
      ...section!,
      label: 'Фото и видео',
    });
  }
  function clearFieldError() {
    if (
      error &&
      (typeof error !== 'string'
        ? !error.accountBlocked
        : [currentOfferIssues, currentTermIssues, currentPropertyIssues].some(
            (issues) => Object.values(issues).includes(error),
          ))
    )
      setError('');
  }
  function changePropertyField(code: string, value: string) {
    clearFieldError();
    setPropertyEdits((previous) => ({ ...previous, [code]: value }));
  }
  function focusPriceTarget(target: string) {
    if (target !== 'contacts')
      return focusOfferField(offerForm.current, target);
    const section = contactsSection.current;
    if (!section) return false;
    section.focus({ preventScroll: true });
    section.scrollIntoView?.({ block: 'start' });
    return true;
  }
  function selectEditorSection(key: string, fieldName?: string) {
    const priceField = currentOfferIssues.price
      ? 'price'
      : Object.keys(currentTermIssues)[0];
    if (stagedCreation && key !== 'preview') {
      if (hasUnsavedChanges || uploadPending) return;
      setPreviewOpen(false);
      const priceTarget = key === 'contacts' ? key : priceField;
      if ((key === 'price' || key === 'contacts') && priceTarget) {
        if (creationStage === 'price' && !previewOpen)
          focusPriceTarget(priceTarget);
        else pendingPriceTarget.current = priceTarget;
      }
      const target =
        key === 'address' ? 'property' : key === 'contacts' ? 'price' : key;
      if (Object.hasOwn(creationStages, target))
        showCreationStage(target as CreationStage);
      return;
    }
    if (previewOpen && key === 'preview') {
      previewHeading.current?.focus();
      return;
    }
    if (key === 'preview' && !hasUnsavedChanges && !uploadPending) {
      void run(() =>
        reviewListing(previewBlocked ? 'draft-preview' : 'preview'),
      );
      return;
    }
    const section = editorHeading.current
      ?.closest('article')
      ?.querySelector<HTMLElement>('[data-listing-section="' + key + '"]');
    const fields = Array.from(
      section?.querySelectorAll<
        | HTMLInputElement
        | HTMLSelectElement
        | HTMLTextAreaElement
        | HTMLButtonElement
      >(
        'input:enabled, select:enabled, textarea:enabled, button[name]:enabled',
      ) ?? [],
    );
    const names: Record<string, string | undefined> = {
      property: Object.keys(currentPropertyIssues)[0],
      description: currentOfferIssues.title ? 'title' : 'description',
      price: priceField,
    };
    const target =
      (key === 'photos' ? section : null) ??
      listingInputTarget(
        fields.find((field) => field.name === (fieldName ?? names[key])),
      ) ??
      section?.querySelector<HTMLElement>(
        '[aria-invalid="true"]:not([disabled])',
      ) ??
      fields[0] ??
      section?.querySelector<HTMLElement>('button:enabled') ??
      section ??
      editorHeading.current;
    setEditorSection(key);
    if (previewOpen) {
      returnToField.current = target;
      setPreviewOpen(false);
    } else {
      revealField(target);
      target?.focus({ preventScroll: true });
      target?.scrollIntoView?.({
        block: key === 'photos' ? 'start' : 'center',
      });
    }
  }
  const checklist = editable && (
    <ListingChecklist
      sections={editorSections}
      current={
        previewOpen ? 'preview' : stagedCreation ? creationStage : editorSection
      }
      disabled={
        busy ||
        creating ||
        loading ||
        (stagedCreation && (hasUnsavedChanges || uploadPending))
      }
      onSelect={selectEditorSection}
      compact={creationOnly || previewOpen}
      hideCount={creationOnly || previewOpen}
      {...(!creationOnly && {
        heading: 'Разделы редактирования',
        initiallyExpanded: !previewOpen,
      })}
    />
  );
  const feedTab = Boolean(initialFeedTab && feedIdentity);
  const qualityTab = initialQualityTab && allowed;
  const applyCorrectionTarget = useEffectEvent((section: string) =>
    selectEditorSection(section),
  );
  useEffect(() => {
    const target = correctionTarget.current;
    if (
      !listing ||
      !editable ||
      busy ||
      loading ||
      target?.listingId !== listing.id
    )
      return;
    correctionTarget.current = null;
    applyCorrectionTarget(target.section);
  }, [busy, editable, listing, loading]);
  const inventoryQuery = {
    ...(organizationId && { agency: organizationId }),
    ...(initialStatus && { status: initialStatus }),
  };
  function createListing(id: string) {
    setWizardDirty(false);
    void run(async () => {
      createdDraftToFocus.current = id;
      if (creationOnly) {
        setCreationListing(id);
        setResumeFormId('');
        const url = new URL(window.location.href);
        url.searchParams.delete('draft');
        url.searchParams.set('listing', id);
        window.history.replaceState(window.history.state, '', url);
      }
      const draft = await open(id);
      if (creationOnly || !mounted.current) return;
      try {
        const value = await api<Listing[]>('v1/listings?limit=20');
        if (!mounted.current) return;
        setItems(retainCreatedDraft(value, draft));
        setListFilters('');
        listCursor.current = value.at(-1)?.id ?? '';
        setMore(value.length === 20);
        setListLoadFailed(false);
      } catch {
        if (mounted.current)
          setNotice(
            'Черновик сохранён. Обновите страницу, чтобы обновить список объявлений.',
          );
      }
    });
  }
  const creationStep = creationOnly && !readOnly && (editable || previewOpen);
  const editorStep = stagedCreation ? creationStages[creationStage].step : 6;
  const photoStatus =
    !photoProblem || photoBatchPending
      ? undefined
      : readyPhotos < 3 && !mediaRefreshNeeded
        ? `Фото для модерации · ${readyPhotos} из 3`
        : 'Фото ещё не готовы к модерации';
  const previewStep = 8;
  const finishStep = creationStep
    ? previewOpen
      ? previewStep
      : editorStep
    : undefined;
  const PreviewHeading = creationStep ? 'h1' : 'h2';
  function showCreationStage(next: CreationStage) {
    setPriceAttempted(false);
    setCreationStage(next);
    setEditorSection(next);
    setError('');
    try {
      if (listing)
        sessionStorage.setItem('raui:listing-stage:' + listing.id, next);
    } catch {
      // Saving the listing itself does not depend on browser storage.
    }
  }
  useLayoutEffect(() => {
    if (!stagedCreation || previewOpen) return;
    if (creationStage === 'price' && pendingPriceTarget.current) {
      const target = pendingPriceTarget.current;
      pendingPriceTarget.current = null;
      if (focusPriceTarget(target)) return;
    }
    editorHeading.current?.focus();
  }, [stagedCreation, creationStage, previewOpen]);
  const descriptionStage = stagedCreation && creationStage === 'description';
  const priceStage = stagedCreation && creationStage === 'price';
  const rentalCards =
    priceStage && category === 'apartment' && deal === 'long_rent';
  const priceScreen = priceStage && !previewOpen;
  const pricePending =
    busy ||
    creating ||
    loading ||
    propertyDirty ||
    uploadPending ||
    mediaRefreshNeeded ||
    submissionStatusPending ||
    textBlocked;
  function previewPrice() {
    if (!priceScreen || pricePending || !listing) return;
    setPriceAttempted(true);
    const problem =
      priceProblem || descriptionProblem || propertyProblem || photoProblem;
    if (problem) {
      setError(rentalCards && priceProblem ? '' : problem);
      const field = currentOfferIssues.price
        ? 'price'
        : Object.keys(currentTermIssues)[0];
      if (field) focusOfferField(offerForm.current, field);
      return;
    }
    if (dirty) {
      if (previewSubmit.current)
        offerForm.current?.requestSubmit(previewSubmit.current);
      return;
    }
    void run(() => reviewListing('preview'));
  }
  const inlineDraft = !creationOnly && listing?.status === 'draft';
  const inventoryEditPreview = Boolean(
    listing && editable && !readOnly && !creationStep && !publishedEditing,
  );
  // Use the same target after saving and on an explicit "Далее". A successful
  // save may reveal the publication button, but must never trigger it.
  const nextMissing = [
    {
      section: 'description',
      hint: descriptionProblem,
      field: currentOfferIssues.title ? 'title' : 'description',
    },
    {
      section: 'price',
      hint: priceProblem,
      field: currentOfferIssues.price
        ? 'price'
        : Object.keys(currentTermIssues)[0],
    },
    {
      section: 'property',
      hint: propertyProblem,
      field: Object.keys(currentPropertyIssues)[0],
    },
    { section: 'photos', hint: photoProblem },
    { section: 'contacts', hint: contactProblem },
  ].find((item) => item.hint);
  function focusMissingDraftField() {
    if (!nextMissing) return;
    const { field, section } = nextMissing;
    // The error text must be linked before the field receives focus, including
    // when the user opens a clean draft and navigates to a missing value.
    if (field && !validation.show(field))
      flushSync(() => validation.touch(field));
    selectEditorSection(section, field);
  }
  const followSavedDraft = useRef<string | null>(null);
  const focusAfterSave = useEffectEvent(() => {
    const savedId = followSavedDraft.current;
    followSavedDraft.current = null;
    if (
      savedId === listing?.id &&
      inventoryEditPreview &&
      inlineDraft &&
      !hasUnsavedChanges &&
      !previewOpen
    )
      focusMissingDraftField();
  });
  useEffect(() => {
    if (busy || !followSavedDraft.current) return;
    const frame = requestAnimationFrame(focusAfterSave);
    return () => cancelAnimationFrame(frame);
  }, [busy, listing]);
  async function saveStageDescription(next: 'photos' | 'price' | 'exit') {
    if (!listing || textBlocked) return;
    if (next !== 'exit' && !dirty) {
      showCreationStage(next);
      return;
    }
    await run(async () => {
      const unsavedPrice =
        price !== String(listing.price ?? '') ? price : undefined;
      const unsavedTerms = changedDraftTerms(terms, listing.terms ?? {});
      const updated = await api<Listing>(`v1/listings/${listing.id}`, 'PATCH', {
        version: listing.version,
        title: title.trim(),
        description,
      });
      if (!mounted.current) return;
      assign(updated);
      if (unsavedPrice !== undefined || Object.keys(unsavedTerms).length) {
        if (unsavedPrice !== undefined) setPrice(unsavedPrice);
        setTerms(restoreDraftTerms(updated.terms ?? {}, unsavedTerms));
        showCreationStage('price');
        setNotice(
          'Описание сохранено. Проверьте цену и условия перед выходом.',
        );
      } else if (next === 'exit') await closeSavedDraft(updated);
      else showCreationStage(next);
    }, true);
  }
  if (submissionComplete) {
    return (
      <section
        data-creation-sapphire
        className={`${listingStepStyles.publication} ${creationStyles.workspace} ${creationStyles.panel} ${finishStyles.confirmation}`}
        aria-labelledby="listing-submitted-title"
      >
        <span className={finishStyles.checkmark} aria-hidden="true">
          ✓
        </span>
        <h1
          id="listing-submitted-title"
          ref={submittedHeading}
          tabIndex={-1}
          className={creationStyles.heading}
        >
          На модерации
        </h1>
        <Link
          className={finishStyles.submittedListing}
          href={'/account/listings?listing=' + encodeURIComponent(listing.id)}
        >
          {listing.title || listing.address || 'Открыть объявление'}
        </Link>
        <p>{moderationConfirmation}</p>
        <Link className={finishStyles.inventoryLink} href="/account/listings">
          Мои объявления
        </Link>
      </section>
    );
  }
  function preparePropertyUpdate(
    form: HTMLFormElement,
    property: PropertyDetails,
    listing: Listing,
  ) {
    const attributes = { ...propertyInputs };
    for (const field of propertyFields) {
      const raw = propertyEdits?.[field.code];
      if (raw === undefined) continue;
      const value = raw.trim();
      if (!value) {
        delete attributes[field.code];
      } else {
        attributes[field.code] =
          field.kind === 'number'
            ? Number(value.replace(/\s/gu, '').replace(',', '.'))
            : field.kind === 'boolean'
              ? value === 'true'
              : value;
      }
    }
    const issues = attributeIssues(
      propertyFields,
      attributes,
      isCommercialLand,
      property.attributes.building_year,
    );
    const first = Object.entries(issues)[0];
    if (first) {
      setError(first[1]);
      const control = form.elements.namedItem(first[0]);
      if (control instanceof HTMLElement) {
        const answer = listingInputTarget(control);
        revealField(answer);
        answer?.focus();
      }
      return;
    }
    return async (closeAfterSave: boolean) => {
      const updated = await api<PropertyDetails>(
        `v1/properties/${property.id}`,
        'PATCH',
        {
          version: property.version,
          attributes,
        },
      );
      if (!mounted.current) return;
      setProperty({ ...property, ...updated });
      setPropertyEdits(null);
      const current = await api<Listing>(`v1/listings/${listing.id}`);
      if (!mounted.current) return;
      const revised = {
        ...current,
        ...tableProperty({ ...property, ...updated }),
      };
      assign(revised);
      if (closeAfterSave) await closeSavedDraft(revised);
      else setNotice('Характеристики сохранены.');
    };
  }
  function nextDraftAction() {
    if (
      listing?.status !== 'draft' ||
      !inventoryEditPreview ||
      hasUnsavedChanges
    )
      return;
    if (nextMissing?.hint) {
      // Keep field validation next to the input. File and contact problems
      // still need an explanation when there is no corresponding input.
      if (nextMissing.section === 'description')
        return {
          label: nextMissing.field === 'title' ? 'К названию' : 'К описанию',
          target: 'description' as const,
          go: focusMissingDraftField,
        };
      if (nextMissing.section === 'price' && nextMissing.field)
        return {
          label: nextMissing.field === 'price' ? 'К цене' : 'К условиям',
          target: 'price' as const,
          go: focusMissingDraftField,
        };
      if (nextMissing.section === 'property' && nextMissing.field)
        return { label: 'К параметрам', go: focusMissingDraftField };
      return {
        label: 'Далее',
        hint: nextMissing.hint,
        go: focusMissingDraftField,
      };
    }
    if (submissionBlocked || submissionStatusPending || accountBlocked) return;
    return {
      label: 'К публикации',
      hint: 'Дальше — проверка и отправка на модерацию',
      go: () => selectEditorSection('preview'),
    };
  }
  const displayedPropertyIssues = inventoryEditPreview
    ? validation.filter(currentPropertyIssues)
    : currentPropertyIssues;
  const offerErrors = { ...currentOfferIssues, ...currentTermIssues };
  if (inventoryEditPreview && !textIssue && description.trim().length < 15)
    offerErrors.description = 'Добавьте описание от 15 символов.';

  const offerEditor = listing && editable && (
    <form
      ref={offerForm}
      noValidate={inventoryEditPreview}
      onChange={clearFieldError}
      id={formId + '-offer'}
      onSubmit={(event) => {
        event.preventDefault();
        const propertyForm = document.getElementById(formId + '-property');
        if (inventoryEditPreview) {
          if (busy || creating || uploadPending || mediaRefreshNeeded) return;
          if (propertyDirty && !(propertyForm instanceof HTMLFormElement)) {
            setError('Не удалось прочитать характеристики.');
            return;
          }
        }
        if (textBlocked) {
          event.currentTarget
            .querySelector<HTMLElement>('[aria-invalid="true"]')
            ?.focus();
          return;
        }
        const action = (
          event.nativeEvent as SubmitEvent
        ).submitter?.getAttribute('value');
        const closeAfterSave = action === 'save-draft';
        const previewAfterSave = priceStage && action === 'preview-after-save';
        const returnToDescription = action === 'back-to-description';
        const partialPrice =
          (priceStage &&
            (closeAfterSave ||
              returnToDescription ||
              action === 'save-step')) ||
          (inlineDraft && (closeAfterSave || inventoryEditPreview));
        const listingTitle = title.trim();
        const listingPrice = Number(price);
        const priceEntered = Boolean(price.trim());
        const offerError = offerValidationError(listingTitle, listingPrice);
        const priceControl = event.currentTarget.elements.namedItem('price');
        if (
          partialPrice &&
          !inventoryEditPreview &&
          priceControl instanceof HTMLInputElement &&
          (priceEntered || priceControl.validity.badInput) &&
          !priceControl.reportValidity()
        )
          return;
        const errorMessage = descriptionStage
          ? closeAfterSave
            ? undefined
            : currentOfferIssues.title ||
              (description.trim().length < 15
                ? 'Добавьте описание от 15 символов.'
                : undefined)
          : (partialPrice
              ? (inlineDraft && currentOfferIssues.title) ||
                (priceEntered && currentOfferIssues.price)
              : offerError) || Object.values(validateTerms(false))[0];
        if (errorMessage && (!inventoryEditPreview || dirty)) {
          if (priceStage) setPriceAttempted(true);
          setError(rentalCards ? '' : errorMessage);
          if (priceStage)
            focusOfferField(
              event.currentTarget,
              currentOfferIssues.price && priceEntered
                ? 'price'
                : (Object.keys(validateTerms(false))[0] ?? 'price'),
            );
          if (inventoryEditPreview) validation.check(event.currentTarget);
          event.currentTarget
            .querySelector<HTMLElement>('[aria-invalid="true"]')
            ?.focus();
          return;
        }
        if (descriptionStage) {
          void saveStageDescription(closeAfterSave ? 'exit' : 'price');
          return;
        }
        const saveProperty =
          inventoryEditPreview &&
          propertyDirty &&
          property &&
          propertyForm instanceof HTMLFormElement
            ? preparePropertyUpdate(propertyForm, property, listing)
            : undefined;
        if (inventoryEditPreview && propertyDirty && !saveProperty) {
          validation.check(propertyForm);
          return;
        }
        if (
          inventoryEditPreview &&
          !event.currentTarget.checkValidity() &&
          dirty &&
          !inlineDraft
        ) {
          event.currentTarget.reportValidity();
          return;
        }
        void run(async () => {
          if (saveProperty && !dirty) {
            await saveProperty(false);
            if (inlineDraft) followSavedDraft.current = listing.id;
            return;
          }
          const updated = await api<Listing>(
            `v1/listings/${listing.id}`,
            'PATCH',
            {
              version: listing.version,
              ...((!partialPrice || inlineDraft) && {
                title: listingTitle,
                description,
              }),
              ...((priceEntered || listing.price !== null) && {
                price: priceEntered ? listingPrice : null,
              }),
              ...(termsChanged
                ? { terms: cleanListingTerms(deal, category, terms) }
                : {}),
              ...(linksChanged && { externalMedia: changedLinks }),
            },
          );
          assign(updated);
          if (saveProperty && mounted.current) {
            setNotice('Данные объявления сохранены. Сохраняем характеристики…');
            try {
              await saveProperty(false);
            } catch (failure) {
              setNotice(
                'Объявление сохранено частично. Проверьте и сохраните характеристики повторно.',
              );
              throw failure;
            }
            return;
          }
          if (previewAfterSave && mounted.current)
            await reviewListing('preview');
          else if (closeAfterSave) await closeSavedDraft(updated);
          else if (mounted.current && returnToDescription)
            showCreationStage('description');
          else if (mounted.current) {
            setNotice('Изменения сохранены.');
            if (inventoryEditPreview && inlineDraft)
              followSavedDraft.current = listing.id;
          }
        }, true);
      }}
    >
      <ListingOfferFields
        key={listing.id}
        attempted={priceStage && priceAttempted}
        ownerEditor={inventoryEditPreview}
        sapphire={creationOnly}
        listingId={listing.id}
        category={property?.category_code}
        address={property?.address?.formatted ?? listing.address}
        attributes={propertyInputs}
        generating={generating}
        onGenerating={setGenerating}
        sellerRole={sellerRole}
        deal={listing.deal_type}
        title={title}
        price={price}
        description={description}
        terms={terms}
        dirty={Boolean(dirty)}
        issues={
          inventoryEditPreview ? validation.filter(offerErrors) : offerErrors
        }
        disabled={
          busy ||
          creating ||
          (!inventoryEditPreview && propertyDirty) ||
          mediaRefreshNeeded
        }
        onTitleChange={setTitle}
        onPriceChange={setPrice}
        onDescriptionChange={setDescription}
        onTermsChange={(next) => {
          // Choice buttons update state without firing the form's change event.
          clearFieldError();
          setTerms(next);
        }}
        onReset={() => assign(listing)}
        {...(stagedCreation && {
          section: descriptionStage
            ? ('description' as const)
            : ('price' as const),
        })}
        showActions={!descriptionStage && !inventoryEditPreview && !priceStage}
      />
      {priceStage && (
        <button
          type="submit"
          ref={previewSubmit}
          hidden
          disabled={pricePending || !!priceProblem}
          value="preview-after-save"
          tabIndex={-1}
        />
      )}
      {descriptionStage && (
        <div className={finishStyles.stepActions}>
          <button
            type="button"
            disabled={busy || creating || textBlocked}
            onClick={() => void saveStageDescription('photos')}
          >
            Назад к фото
          </button>
          <button
            type="submit"
            className="primary"
            disabled={busy || creating || textBlocked}
          >
            К цене и условиям
          </button>
        </div>
      )}
    </form>
  );
  const photoNavigation = listing && stagedCreation && (
    <form
      id={formId + '-apartment-media'}
      className={finishStyles.stepActions + ' ' + finishStyles.photoNavigation}
      onSubmit={(event) => {
        event.preventDefault();
        const action = (
          event.nativeEvent as SubmitEvent
        ).submitter?.getAttribute('value');
        const issue = externalMediaError(externalMedia);
        if (issue) {
          setError(issue);
          return;
        }
        void run(async () => {
          let current = listing;
          if (linksChanged) {
            current = await api<Listing>(`v1/listings/${listing.id}`, 'PATCH', {
              version: listing.version,
              externalMedia: changedLinks,
            });
            assign(current);
          }
          if (!mounted.current) return;
          if (action === 'save-draft') await closeSavedDraft(current);
          else
            showCreationStage(
              action === 'property' ? 'property' : 'description',
            );
        }, true);
      }}
    >
      <button
        type="submit"
        value="property"
        disabled={busy || uploadPending || mediaRefreshNeeded}
      >
        Назад к параметрам
      </button>
      <button
        type="submit"
        value="description"
        className="primary"
        disabled={busy || uploadPending || mediaRefreshNeeded}
      >
        Далее к описанию
      </button>
    </form>
  );
  const refreshAction = listing && (
    <button
      type="button"
      aria-label="Обновить состояние"
      title="Обновить состояние"
      disabled={busy || creating || hasUnsavedChanges}
      onClick={() =>
        void run(async () => {
          const result = await refresh(listing.id);
          if (owner && mounted.current) await refreshQuota();
          assign(result.value);
          if (!mounted.current) return;
          setMedia(result.photos);
          setMediaRefreshNeeded(false);
          if (result.value.status === 'rejected') {
            setReason('');
            try {
              const history = await api<History[]>(
                `v1/listings/${listing.id}/history`,
              );
              if (!mounted.current) return;
              setReason(lastModerationReason(history));
            } catch (failure) {
              if (failure instanceof ApiError && failure.status === 401)
                throw failure;
              if (mounted.current)
                setNotice(
                  'Статус обновлён. Причину отклонения загрузить не удалось. Нажмите «Обновить состояние» ещё раз.',
                );
              return;
            }
          }
          setNotice('Состояние обновлено.');
        })
      }
    >
      <RefreshCw size={16} aria-hidden="true" />
      {!inventoryEditPreview && 'Обновить состояние'}
    </button>
  );
  const returnAction = (inventoryLayout || creationOnly) && (
    <button
      type="button"
      onClick={returnToInventory}
      aria-label={creationOnly ? 'Создать ещё объявление' : undefined}
      title={creationOnly ? 'Создать ещё объявление' : undefined}
      disabled={busy || creating || loading || uploadPending}
    >
      {creationOnly ? (
        <>
          <Plus aria-hidden="true" size={18} />
          <span>Создать ещё объявление</span>
        </>
      ) : (
        '← К списку объявлений'
      )}
    </button>
  );
  const editorStatus = listing && (
    <ListingEditorStatus
      status={listing.status}
      representation={showRepresentation ? listingRepresentation(listing) : ''}
      rejectionReason={reason}
    />
  );
  const listingPhotos = listing && (
    <div
      data-listing-section="photos"
      tabIndex={-1}
      className={editorStyles.target}
    >
      {editable && (
        <div className={finishStyles.photoHelp}>
          {!mediaRefreshNeeded &&
            !photoBatchPending &&
            (processingImages ? (
              <p role="status">
                Ждём окончания проверки. Осталось файлов:{' '}
                {media.filter(isProcessingImage).length}.
              </p>
            ) : (
              readyPhotos < 5 && (
                <p role="status">
                  {photoHint(readyPhotos)}
                  {stagedCreation &&
                    readyPhotos < 3 &&
                    ' Можно перейти к описанию и добавить фото позже.'}
                </p>
              )
            ))}
          {photoCount === 0 && !photoBatchPending && (
            <p>
              Добавьте от 3 до 21 фото. JPEG, PNG, WebP или HEIC/HEIF, до 10 МБ
              и 40 мегапикселей на файл.
            </p>
          )}
          {photoCount >= 21 && !photoBatchPending && (
            <p>
              Достигнут лимит. Чтобы добавить новый снимок, сначала удалите один
              из загруженных. Поворот и удаление доступны под фото.
            </p>
          )}
          {uploadPending && uploadProgress?.kind === 'photo' ? (
            <p>Выбрать обложку можно после загрузки фотографий.</p>
          ) : photoCount > 1 && readyPhotos + failedPhotos < photoCount ? (
            <p>
              {readyPhotos < 2
                ? 'Звёзды для выбора обложки появятся, когда будут готовы хотя бы два фото.'
                : 'Нажмите звезду на готовом фото, чтобы выбрать обложку. На остальных снимках звёзды появятся после обработки.'}
            </p>
          ) : (
            readyPhotos > 1 && (
              <p>Нажмите звезду на фото, чтобы сделать его обложкой.</p>
            )
          )}
        </div>
      )}
      {editable && hasUnsavedChanges && (
        <p>Для перестановки фото и смены типа файла сохраните правки.</p>
      )}
      {interruptedBatch && editable && (
        <p role="status">
          Загрузка прервалась. Проверьте уже добавленные фото и выберите только
          недостающие файлы.
        </p>
      )}
      {uploadProgress && editable && (
        <ListingUploadProgress
          progress={uploadProgress}
          onDismiss={(key) =>
            setUploadProgress((current) => {
              if (!current) return current;
              const files = current.files.filter((item) => item.key !== key);
              return files.length
                ? { ...current, files, dismissed: (current.dismissed ?? 0) + 1 }
                : null;
            })
          }
          disabled={busy || creating}
          onRetry={() => void run(sendPhoto)}
          onCancel={() =>
            void run(async () => {
              upload.current = [];
              listingBatchPending(listing.id, false);
              setUploadProgress(null);
              setNotice('Оставшаяся загрузка отменена.');
              const result = await refresh(listing.id).catch(() => null);
              if (!mounted.current) return;
              setMediaRefreshNeeded(result ? false : mediaRefresh || true);
              if (!result) return;
              syncPhotoChange(result, hasUnsavedChanges, mediaRefresh);
              setMedia(result.photos);
            })
          }
        />
      )}
      {imageBlocked &&
        !uploadProgress?.files.some(
          (item) => item.rejection?.accountBlocked,
        ) && <p role="alert">Аккаунт заблокирован</p>}
      {editable && refusals.warning && (
        <p role="alert">
          Не удалось сверить причины отказа с черновиком. Обновите список.
        </p>
      )}
      {editable && (
        <RefusedPhotos
          items={refusals.items}
          disabled={busy || creating || uploadPending || imageBlocked}
          onRemove={(id) =>
            void run(async () => {
              await refusals.update(id);
            })
          }
          onReplace={(id, file) => queueImages(listing.id, 'photo', [file], id)}
        />
      )}
      {listing.status !== 'published' && (
        <ListingMediaGallery
          onReplaceFailed={(item, file) =>
            queueImages(listing.id, 'photo', [file], undefined, item)
          }
          key={listing.id}
          photoLayout={creationOnly ? 'creation' : 'tiles'}
          category={property?.category_code}
          onAddPhotos={(files) => queueImages(listing.id, 'photo', files)}
          onAddFloorPlan={(files) =>
            queueImages(listing.id, 'floor_plan', files)
          }
          onOrder={(ids) => void run(() => savePhotoOrder(ids, 'order'))}
          onCover={(ids) => void run(() => savePhotoOrder(ids, 'cover'))}
          onChangeKind={(item, kind) =>
            void run(() => saveMediaKind(item, kind))
          }
          onRotate={(photo, rotation) =>
            void run(async () => {
              const request = epoch.current;
              let expected: PhotoRevision | true = true;
              try {
                const result = await api<{ version: number }>(
                  `v1/media/listing/${listing.id}/photo/${photo.id}/rotation`,
                  'PUT',
                  {
                    version: listing.version,
                    rotation,
                  },
                );
                if (result.version === listing.version + 1)
                  expected = {
                    listingId: listing.id,
                    baseVersion: listing.version,
                    version: result.version,
                    mediaIds: media.map(({ id }) => id),
                  };
              } finally {
                if (mounted.current && request === epoch.current) {
                  setMediaRefreshNeeded(expected);
                  const fresh = await refresh(listing.id);
                  if (mounted.current && request === epoch.current) {
                    syncPhotoChange(fresh, hasUnsavedChanges, expected);
                    setMedia(fresh.photos);
                    setMediaRefreshNeeded(false);
                  }
                }
              }
            })
          }
          localFiles={localMedia}
          media={media}
          photoCount={photoCount}
          showPhotoStatus={!photoBatchPending}
          refreshNeeded={mediaRefreshNeeded}
          editable={Boolean(editable)}
          photoActionsDisabled={
            imageBlocked ||
            busy ||
            creating ||
            uploadPending ||
            mediaRefreshNeeded
          }
          removalDisabled={
            imageBlocked ||
            busy ||
            creating ||
            hasUnsavedChanges ||
            uploadPending ||
            mediaRefreshNeeded
          }
          onRemove={(item) =>
            void run(async () => {
              await api(`v1/media/${item.id}`, 'DELETE');
              if (!mounted.current) return;
              setLocalMedia((previous) => {
                const next = { ...previous };
                delete next[item.id];
                return next;
              });
              setMedia((items) => items.filter(({ id }) => id !== item.id));
              const expected = {
                listingId: listing.id,
                baseVersion: listing.version,
                version: listing.version + 1,
                mediaIds: media
                  .filter(({ id }) => id !== item.id)
                  .map(({ id }) => id),
              };
              const result = await refresh(listing.id).catch(() => null);
              if (!mounted.current) return;
              if (!result) {
                setMediaRefreshNeeded(expected);
                return;
              }
              syncPhotoChange(result, hasUnsavedChanges, expected);
              setMedia(result.photos);
              setNotice(
                item.kind === 'floor_plan'
                  ? 'Планировка удалена. Можно загрузить замену.'
                  : readyListingPhotos(media)[0]?.id === item.id &&
                      readyListingPhotos(result.photos).length
                    ? 'Фотография удалена. Следующий готовый снимок стал обложкой.'
                    : 'Фотография удалена. Можно загрузить замену.',
              );
            })
          }
        />
      )}
      {editable && (
        <ExtraCard
          title="Видео и 3D-тур"
          icon={Video}
          enabled={category === 'apartment' && deal === 'long_rent'}
          answers={[externalMedia.videoUrl, externalMedia.virtualTourUrl]}
          error={Boolean(externalMediaError(externalMedia))}
        >
          <ListingExternalMediaFields
            form={formId + (stagedCreation ? '-apartment-media' : '-offer')}
            value={externalMedia}
            disabled={uploadPending}
            onChange={setExternalMedia}
          />
        </ExtraCard>
      )}
      {!creationStep &&
        !inventoryEditPreview &&
        listing.status !== 'published' &&
        listing.status !== 'paused' &&
        refreshAction}
    </div>
  );
  const management = listing && (
    <>
      {showListingActivity && (
        <ListingActivity
          key={'activity:' + listing.id}
          listingId={listing.id}
          summary={
            <CardActivity
              row={{
                status: listing.status,
                cardActivity: listingCounters(
                  items.find((entry) => entry.id === listing.id) ?? listing,
                ),
              }}
            />
          }
        />
      )}
      <ListingPublicationActions
        key={'publication:' + listing.id}
        refreshAction={refreshAction}
        listingId={listing.id}
        status={listing.status}
        disabled={busy || creating}
        hasUnsavedChanges={hasUnsavedChanges}
        priceAction={(onClose) => (
          <ListingRowPrice
            onClose={onClose}
            name={listing.title}
            price={listing.price}
            deal={listing.deal_type}
            version={listing.version}
            disabled={busy || creating || loading}
            onSave={(version, price) =>
              changeRowPrice(listing.id, version, price)
            }
          />
        )}
        onRenew={() => void run(() => renewListing(listing))}
        onPause={() => void run(() => pauseListing(listing))}
        onStartEdit={() => startPublishedEdit()}
        onArchive={() => {
          if (
            !window.confirm(
              'Перенести объявление в архив? Оно исчезнет из каталога.',
            )
          )
            return;
          void run(async () => {
            assign(await transition(listing, 'archived'));
            if (mounted.current) setNotice('Объявление перенесено в архив.');
          });
        }}
      />
    </>
  );
  const showingPreview = allowed && previewOpen && listing !== null;
  const accountBlocked =
    imageBlocked || (typeof error !== 'string' && error.accountBlocked);
  const inventoryPreviewId = formId + '-inventory-preview';
  const inventoryCover = inventoryEditPreview
    ? (readyGallery[0] ??
      photographs.find(
        (item) =>
          localMedia[item.id] &&
          ['accepted', 'queued', 'pending', 'processing'].includes(item.state),
      ))
    : undefined;
  const content = (
    <section
      className={
        creationOnly
          ? `${listingStepStyles.publication} ${creationStyles.workspace}`
          : listingStepStyles.publication
      }
      data-creation-sapphire={creationOnly || undefined}
      data-owner-listings={!creationOnly || undefined}
    >
      {(!inPartnerDesk || creationOnly) &&
        (!creationOnly || checking || !allowed || readOnly) && (
          <h1>{creationOnly ? 'Новое объявление' : 'Мои объявления'}</h1>
        )}
      {needsSignIn ? (
        <Link
          className={listingStepStyles.signIn}
          href={creationOnly ? '/account?action=publish' : signInHref}
        >
          Войти или зарегистрироваться
        </Link>
      ) : priceScreen ? (
        <div className={finishStyles.priceHeader}>
          <Link
            className={creationStyles.backLink}
            href={`/account/listings${draftToReopen ? '?status=draft' : ''}`}
          >
            <ArrowLeft size={17} aria-hidden="true" />
            Мои объявления
          </Link>
          <ListingCreationMeter step={editorStep} photoStatus={photoStatus} />
          <button
            type={dirty ? 'submit' : 'button'}
            form={dirty ? formId + '-offer' : undefined}
            formNoValidate
            value="back-to-description"
            disabled={pricePending}
            aria-label="Назад к описанию"
            title="Назад к описанию"
            onClick={dirty ? undefined : () => showCreationStage('description')}
          >
            <ArrowLeft size={18} aria-hidden="true" />
            <span>К описанию</span>
          </button>
        </div>
      ) : creationOnly ? (
        <div className={creationStyles.topbar}>
          <Link href="/" className={creationStyles.brand}>
            <BrandLogo showCaption={false} />
          </Link>
          <Link
            className={creationStyles.backLink}
            href={`/account/listings${draftToReopen ? '?status=draft' : ''}`}
          >
            <ArrowLeft size={16} aria-hidden="true" />
            Мои объявления
          </Link>
        </div>
      ) : (
        !inPartnerDesk && <Link href="/account">Вернуться в аккаунт</Link>
      )}
      {!creationOnly &&
        !publishedEditing &&
        !inventoryEditPreview &&
        (allowed || feedIdentity) && (
          <nav className={feedStyles.nav} aria-label="Разделы моих объявлений">
            <Link
              href={{ pathname: '/account/listings', query: inventoryQuery }}
              aria-current={feedTab || qualityTab ? undefined : 'page'}
            >
              Объявления
            </Link>
            {feedIdentity && (
              <Link
                href={{
                  pathname: '/account/listings',
                  query: { ...inventoryQuery, tab: 'feed' },
                }}
                aria-current={feedTab ? 'page' : undefined}
                onClick={(event) => {
                  if (
                    !feedTab &&
                    (hasUnsavedChanges || wizardDirty) &&
                    !event.ctrlKey &&
                    !event.metaKey &&
                    !event.shiftKey &&
                    !event.altKey &&
                    !window.confirm(
                      'В объявлении есть несохранённые правки. Перейти к фиду?',
                    )
                  )
                    event.preventDefault();
                }}
              >
                Фид
              </Link>
            )}
            <Link
              href={{
                pathname: '/account/listings',
                query: { ...inventoryQuery, tab: 'quality' },
              }}
              aria-current={qualityTab ? 'page' : undefined}
              onClick={(event) => {
                if (
                  (hasUnsavedChanges || wizardDirty) &&
                  !event.metaKey &&
                  !event.ctrlKey &&
                  !event.altKey &&
                  !event.shiftKey &&
                  !window.confirm(
                    'В объявлении есть несохранённые правки. Перейти к качеству объявлений?',
                  )
                )
                  event.preventDefault();
              }}
            >
              Качество объявлений
            </Link>
          </nav>
        )}
      {qualityTab && allowed ? (
        <ListingQuality
          quota={quota}
          {...(organizationId && { organization: organizationId })}
        />
      ) : feedTab && feedIdentity ? (
        <InventoryFeeds key={feedIdentity.id} identity={feedIdentity} />
      ) : (
        <ListingFinishLayout
          step={finishStep}
          photosReady={!photoProblem}
          category={category}
          facts={[
            dealLabel(deal) ?? 'Вид сделки не указан',
            listingDraftHeading(
              null,
              property?.category_code,
              undefined,
              property?.attributes.rooms,
              property?.attributes.parking_unit_type,
            ),
            property?.address?.formatted ||
              listing?.address ||
              'Адрес не указан',
          ]}
          onSelect={
            editable &&
            !busy &&
            !creating &&
            !loading &&
            !hasUnsavedChanges &&
            !uploadPending
              ? selectEditorSection
              : undefined
          }
        >
          {!checking && !allowed && !needsSignIn && (
            <p>
              {sellerRole === 'buyer' ? (
                <Link href="/search">Перейти в каталог</Link>
              ) : (
                <Link
                  href={
                    needsListingContact
                      ? '/account?section=contacts#additional-contact-phone'
                      : '/account?section=contacts'
                  }
                >
                  {needsListingContact
                    ? 'Добавить контактный номер'
                    : 'Профиль и подтверждение контактов'}
                </Link>
              )}
            </p>
          )}
          {readOnly &&
          deskUser?.access === 'pending' &&
          !needsEmail &&
          !needsListingContact ? (
            <p id="new-listing">
              Редактировать и размещать объявления можно после одобрения
              регистрации.
            </p>
          ) : (
            readOnly && (
              <p id="new-listing">
                Чтобы редактировать и размещать объявления,{' '}
                <Link
                  href={
                    '/account?section=contacts#' +
                    (needsEmail
                      ? 'verify-email'
                      : needsListingContact
                        ? 'additional-contact-phone'
                        : 'verify-primary-phone')
                  }
                >
                  {needsEmail
                    ? 'подтвердите почту'
                    : needsListingContact
                      ? 'добавьте контактный номер'
                      : 'подтвердите телефон'}
                </Link>
                .
              </p>
            )
          )}
          {checking && <p>Проверяем доступ…</p>}
          {activityRow &&
            activityTarget &&
            (activityTarget.verifiedTitle === undefined ? (
              <p role="status">Проверяем доступ к статистике…</p>
            ) : (
              <ListingActivityDrawer
                key={activityTarget.id}
                listingId={activityTarget.id}
                title={activityTarget.verifiedTitle}
                onClose={() => setActivityTarget(null)}
              />
            ))}
          {error &&
            !showingPreview &&
            (typeof error === 'string' ? (
              <p role="alert">{error}</p>
            ) : (
              <ListingContentAlert issue={error} />
            ))}
          {identityUnavailable && (
            <button type="button" onClick={retryIdentity}>
              Повторить подключение
            </button>
          )}
          {notice && !showingPreview && <p role="status">{notice}</p>}
          {listing?.status === 'draft' &&
            unverifiedOffer &&
            !showingPreview && (
              <details>
                <summary>
                  Проверьте локальные правки перед изменением объявления
                </summary>
                <p>
                  Вид сделки отличается или неизвестен. Мы не подставили эти
                  правки. Скопируйте нужное, пока новые правки не заменили
                  локальную копию.
                </p>
                {unverifiedOffer.title && (
                  <p>Название — {unverifiedOffer.title}</p>
                )}
                {unverifiedOffer.description && (
                  <p>Описание — {unverifiedOffer.description}</p>
                )}
                {unverifiedOffer.price && (
                  <p>
                    Цена —{' '}
                    {/^[0-9]{1,14}(?:[.,]\d{1,2})?$/.test(unverifiedOffer.price)
                      ? formatListingPrice(
                          unverifiedOffer.price.replace(',', '.'),
                          '',
                          2,
                        )
                      : unverifiedOffer.price + ' ₽'}
                  </p>
                )}
              </details>
            )}
          {duplicate &&
            duplicate.userId === accountUserId &&
            !showingPreview && (
              <p role="status">
                Копия сохранена в черновиках.{' '}
                <Link href={listingCreationHref({ draft: duplicate.id })}>
                  Открыть копию
                </Link>
              </p>
            )}
          {allowed && listing && submissionStatusPending && !previewOpen && (
            <button
              type="button"
              disabled={busy}
              onClick={() => void run(checkSubmissionStatus)}
            >
              Проверить статус отправки
            </button>
          )}
          {allowed && (
            <div hidden={previewOpen}>
              <div hidden={Boolean(inventoryLayout && listing && !readOnly)}>
                {!creationOnly && (
                  <ListingSummary
                    revision={summaryRevision + ':' + (listing?.status ?? '')}
                    filters={listFilters}
                    disabled={
                      busy ||
                      creating ||
                      checking ||
                      loading ||
                      hasUnsavedChanges
                    }
                    onFilter={(filters) =>
                      void run(async () => {
                        await searchListings(filters);
                        if (mounted.current)
                          window.requestAnimationFrame(() =>
                            savedHeading.current?.focus(),
                          );
                      })
                    }
                  />
                )}
                {(!creationOnly || quota?.remaining === 0) &&
                  owner &&
                  quota?.applies !== false && (
                    <section
                      className="panel"
                      aria-label="Лимит публикации объектов"
                    >
                      <h2>Лимит публикации объектов</h2>
                      {quotaLoading && (
                        <p role="status">Загружаем лимит публикации…</p>
                      )}
                      {quota?.applies && (
                        <p>
                          Активных объявлений: {quota.publishedObjects} из{' '}
                          {quota.limit}. Свободных мест: {quota.remaining}.
                        </p>
                      )}
                      {quota?.applies &&
                        quota.publishedObjects! >= quota.limit! && (
                          <p>
                            Лимит новых объектов достигнут. Уже опубликованные
                            объявления сохраняются. Чтобы освободить место,
                            приостановите действующее объявление.
                          </p>
                        )}
                      {quota?.applies && quota.monthly && (
                        <>
                          <p>
                            Публикаций за месяц: {quota.monthly.used} из{' '}
                            {quota.monthly.limit}. Осталось:{' '}
                            {quota.monthly.remaining}.
                          </p>
                          <p>
                            {quota.monthly.remaining === 0
                              ? 'Для следующей публикации дождитесь обновления лимита'
                              : 'Лимит обновится'}{' '}
                            <time dateTime={quota.monthly.resetsAt}>
                              {quotaDate.format(
                                new Date(quota.monthly.resetsAt),
                              )}
                            </time>{' '}
                            в 00:00 по Москве.
                          </p>
                        </>
                      )}
                      {quotaError && (
                        <p role="alert">
                          Не удалось загрузить лимит публикации. Обновите
                          данные.
                        </p>
                      )}
                      <p>
                        Разрешено одно активное объявление и три публикации в
                        календарный месяц.
                      </p>
                      <p>
                        Приостановка не уменьшает число публикаций за месяц.
                        Повторная публикация тоже учитывается в лимите.
                        Календарный месяц считается по московскому времени.
                      </p>
                      <p>
                        Если одобрение не прошло из-за лимита, заявка остаётся
                        на модерации. Сотрудник может повторить одобрение, когда
                        оба лимита позволяют опубликовать объявление.
                      </p>
                      <p>
                        При исчерпанном лимите можно сохранить заполненную
                        форму. Чтобы создать новый объект и добавить к нему
                        фото, нужно свободное место по обоим лимитам. Уже
                        созданные объявления можно редактировать и отправлять на
                        модерацию.
                      </p>
                      <button
                        type="button"
                        disabled={quotaLoading}
                        onClick={() => void refreshQuota()}
                      >
                        Обновить лимит публикации
                      </button>
                    </section>
                  )}
                {(!creationOnly || (!readOnly && !creationListing)) && (
                  <NewListing
                    key={accountUserId}
                    accountUserId={accountUserId}
                    hideComposer={!creationOnly}
                    standalone={creationOnly}
                    initialDraftId={resumeFormId}
                    readOnly={readOnly}
                    onDirtyChange={setWizardDirty}
                    draftFilters={listFilters}
                    draftRevision={draftRevision}
                    onDraftsChanged={refreshSummary}
                    regions={regions}
                    sellerRole={sellerRole}
                    initialAgencyId={organizationId}
                    onBusyChange={(value) => {
                      if (mounted.current) setCreating(value);
                    }}
                    disabled={busy || loading || hasUnsavedChanges}
                    onCreated={createListing}
                    {...(owner && {
                      onQuotaDenied: refreshQuota,
                      capacityAvailable: (quota?.remaining ?? 0) > 0,
                    })}
                  >
                    {!creationOnly && draftToReopen && (
                      <button
                        type="button"
                        disabled={
                          busy || creating || loading || hasUnsavedChanges
                        }
                        onClick={() => {
                          createdDraftToFocus.current = draftToReopen;
                          void open(draftToReopen);
                        }}
                      >
                        Открыть сохранённый черновик
                      </button>
                    )}
                    {!creationOnly && (
                      <SavedListingsList
                        key={listFilters}
                        inventory={inventoryLayout}
                        view={inventoryLayout ? inventoryView : 'table'}
                        {...(inventoryLayout && {
                          onViewChange: setInventoryView,
                        })}
                        activeListingId={listing?.id}
                        readOnly={readOnly}
                        promotion={promotions.controls}
                        filters={listFilters}
                        filtersDisabled={
                          busy ||
                          creating ||
                          checking ||
                          loading ||
                          hasUnsavedChanges
                        }
                        onSearch={(filters, reload) =>
                          void run(() => searchListings(filters, reload))
                        }
                        headingRef={savedHeading}
                        items={items
                          .filter(
                            (item) =>
                              !selectedStatus ||
                              selectedStatus === item.status ||
                              (selectedStatus === 'needs_action' &&
                                (item.publication_expired ||
                                  item.status === 'rejected')),
                          )
                          .map((item) => ({
                            ...item,
                            canDuplicate: Boolean(
                              accountUserId && item.seller_id === accountUserId,
                            ),
                            canViewActivity: ownsListingActivity(
                              item,
                              accountUserId,
                              item,
                            ),
                            representation: showRepresentation
                              ? listingRepresentation(item)
                              : undefined,
                          }))}
                        loadFailed={listLoadFailed}
                        checking={checking}
                        more={more}
                        retryDisabled={busy || creating || loading}
                        openDisabled={
                          busy ||
                          creating ||
                          loading ||
                          publishedEditing ||
                          hasUnsavedChanges
                        }
                        draftHref={(id) => listingCreationHref({ draft: id })}
                        loadMoreDisabled={busy || creating}
                        onRetry={(reload) =>
                          void run(() => searchListings(listFilters, reload))
                        }
                        onOpen={openFromInventory}
                        onActivity={openActivity}
                        onRenew={(id) => {
                          const row = items.find((item) => item.id === id);
                          if (row?.status === 'published')
                            void run(() => renewListing(row));
                        }}
                        onChangeStatus={changeRowStatus}
                        onDuplicate={duplicateRow}
                        onDelete={deleteRow}
                        onBulkAction={bulkListingAction}
                        onPriceChange={changeRowPrice}
                        onLoadMore={(reload) => void loadMore(reload)}
                      />
                    )}
                    {promotions.dialog}
                  </NewListing>
                )}
                {creationOnly && draftToReopen && (
                  <>
                    <button
                      disabled={busy || creating || loading}
                      onClick={() => {
                        createdDraftToFocus.current = draftToReopen;
                        void open(draftToReopen);
                      }}
                    >
                      Открыть сохранённый черновик
                    </button>
                    <button
                      type="button"
                      disabled={busy || creating || loading}
                      onClick={returnToInventory}
                    >
                      Создать ещё объявление
                    </button>
                  </>
                )}
              </div>
              {loading && <p role="status">Загружаем объявление…</p>}
              {!readOnly && listing && publishedEditing && !loading && (
                <article className="panel" id="listing-editor">
                  {property ? (
                    <PublishedListingEditor
                      key={listing.id}
                      listing={listing}
                      contacts={contacts}
                      property={property}
                      fields={propertyDefinitions}
                      media={media}
                      sellerRole={sellerRole}
                      {...(publishedEditTarget?.section && {
                        initialSection: publishedEditTarget.section,
                        initialField: publishedEditTarget.field,
                      })}
                      onDirtyChange={setPublishedEditDirty}
                      onBusyChange={setPublishedEditBusy}
                      onSignInRequired={requireSignIn}
                      onCancel={closePublishedEditor}
                      onSaved={({ state, listing: updated }) => {
                        assign(updated);
                        closePublishedEditor();
                        setPublishedEditRejection('');
                        if (state === 'pending') {
                          setNotice(
                            'Правки отправлены на проверку. Опубликованная версия по-прежнему доступна.',
                          );
                          return;
                        }
                        void run(async () => {
                          const fresh = await refresh(updated.id).catch(
                            () => null,
                          );
                          if (!mounted.current) return;
                          if (fresh) {
                            assign(fresh.value);
                            setMedia(fresh.photos);
                          }
                          setNotice(
                            fresh
                              ? 'Изменения сохранены.'
                              : 'Изменения сохранены. Обновите состояние, чтобы увидеть новые данные.',
                          );
                        });
                      }}
                    />
                  ) : (
                    <>
                      <p role="alert">
                        Не удалось загрузить характеристики объявления.
                      </p>
                      <button
                        type="button"
                        onClick={() => void open(listing.id, true)}
                      >
                        Повторить загрузку
                      </button>
                      <button type="button" onClick={closePublishedEditor}>
                        Отмена
                      </button>
                    </>
                  )}
                </article>
              )}
              {!readOnly && listing && !publishedEditing && !loading && (
                <article
                  className={
                    creationStep
                      ? `panel ${creationStyles.panel} ${finishStyles.stagePanel}`
                      : inventoryEditPreview
                        ? 'panel ' + shell.editor
                        : 'panel'
                  }
                  onBlurCapture={
                    inventoryEditPreview ? validation.onBlurCapture : undefined
                  }
                  onInvalidCapture={(event) =>
                    revealField(event.target as HTMLElement)
                  }
                  id="listing-editor"
                  data-price-step={priceScreen || undefined}
                >
                  {creationStep && (
                    <>
                      {!priceStage && (
                        <ListingCreationMeter
                          step={editorStep}
                          photoStatus={photoStatus}
                        />
                      )}
                      <h1
                        className={creationStyles.heading}
                        ref={editorHeading}
                        tabIndex={-1}
                      >
                        {stagedCreation
                          ? creationStage === 'property'
                            ? propertyStepTitle(category)
                            : creationStages[creationStage].title
                          : 'Фотографии и описание'}
                      </h1>
                      {draftWarning}
                      {(listing.title || creationStage === 'price') && (
                        <h2 className={finishStyles.listingTitle}>
                          {listingDraftHeading(
                            listing.title,
                            property?.category_code,
                            property?.address?.formatted ?? listing.address,
                            property?.attributes.rooms ?? listing.rooms,
                            property?.attributes.parking_unit_type,
                          )}
                        </h2>
                      )}
                      <div className={finishStyles.draftBar}>
                        {editable && (
                          <div className={finishStyles.saved}>
                            <CloudCheck aria-hidden="true" size={17} />
                            <DraftSavedAt value={listing.updated_at} />
                          </div>
                        )}
                        {!priceStage && !inventoryEditPreview && checklist}
                        {!priceStage && returnAction}
                      </div>
                    </>
                  )}
                  {!creationStep && returnAction}
                  {!creationStep &&
                    (creationOnly ? (
                      <h1 ref={editorHeading} tabIndex={-1}>
                        {listing.title || 'Черновик объявления'}
                      </h1>
                    ) : (
                      <h2 ref={editorHeading} tabIndex={-1}>
                        {listing.title || 'Черновик объявления'}
                      </h2>
                    ))}
                  {!creationStep && draftWarning}
                  {!creationStep && editable && (
                    <div className={shell.meta}>
                      <DraftSavedAt value={listing.updated_at} />
                      {listing.status !== 'paused' && refreshAction}
                    </div>
                  )}
                  {canReview &&
                    previewBlocked &&
                    !stagedCreation &&
                    !inventoryEditPreview && (
                      <button
                        type="button"
                        disabled={
                          busy ||
                          creating ||
                          loading ||
                          hasUnsavedChanges ||
                          uploadPending
                        }
                        onClick={() =>
                          void run(() => reviewListing('draft-preview'))
                        }
                      >
                        Посмотреть черновик
                      </button>
                    )}
                  <div
                    className={
                      creationStep
                        ? finishStyles.stepDetails
                        : inventoryEditPreview
                          ? livePreviewStyles.split
                          : undefined
                    }
                  >
                    {!creationStep && !inventoryEditPreview && checklist}
                    <div
                      className={
                        inventoryEditPreview
                          ? editorStyles.fields +
                            ' ' +
                            livePreviewStyles.formColumn
                          : editorStyles.fields
                      }
                      onFocus={(event) => {
                        const key = (
                          event.target as Element
                        ).closest<HTMLElement>('[data-listing-section]')
                          ?.dataset.listingSection;
                        if (key) setEditorSection(key);
                        if (priceStage && key === 'price')
                          revealPriceControl(event.currentTarget, event.target);
                      }}
                    >
                      {inventoryEditPreview && (
                        <>
                          {offerEditor}
                          <h3>Фото</h3>
                          {listingPhotos}
                          <h3>Характеристики</h3>
                        </>
                      )}
                      {creationStep &&
                        (!stagedCreation || creationStage === 'photos') &&
                        listingPhotos}
                      {creationStep &&
                        (!stagedCreation ||
                          creationStage === 'description' ||
                          creationStage === 'price') &&
                        offerEditor}
                      {(!stagedCreation || creationStage === 'property') &&
                        (property?.address?.formatted || listing.address) && (
                          <EditorSection
                            enabled={inventoryEditPreview}
                            label="Адрес и транспорт"
                          >
                            <div
                              data-listing-section="address"
                              tabIndex={-1}
                              className={editorStyles.target}
                            >
                              <p>
                                Адрес объекта:{' '}
                                {property?.address?.formatted ||
                                  listing.address}
                              </p>
                              {editable && (
                                <p>
                                  Адрес сохранённого объявления изменить нельзя.
                                </p>
                              )}
                            </div>
                          </EditorSection>
                        )}
                      {creationStep ? (
                        <div className={finishStyles.draftInfo}>
                          <div>{editorStatus}</div>
                          {(!stagedCreation || creationStage === 'photos') &&
                            listing.status !== 'published' &&
                            listing.status !== 'paused' &&
                            refreshAction}
                        </div>
                      ) : (
                        !inventoryEditPreview && editorStatus
                      )}
                      {listing.status === 'paused' && canReview && (
                        <button
                          type="button"
                          disabled={
                            busy ||
                            creating ||
                            loading ||
                            hasUnsavedChanges ||
                            uploadPending
                          }
                          onClick={() =>
                            void run(() =>
                              reviewListing(
                                previewBlocked ? 'draft-preview' : 'preview',
                              ),
                            )
                          }
                        >
                          Проверить и опубликовать снова
                        </button>
                      )}
                      {listing.status === 'published' && (
                        <PublicationDeadline
                          publishedAt={listing.published_at}
                        />
                      )}
                      {listing.status === 'published' &&
                        publishedEditRejection && (
                          <p role="status">
                            Последние правки отклонены. {publishedEditRejection}
                          </p>
                        )}
                      {listing.status === 'published' && (
                        <SavedListingPreview
                          listing={listing}
                          property={property}
                          propertyFields={propertyFields}
                          media={media}
                          contacts={contacts}
                          management={management}
                          {...(property &&
                            !busy &&
                            !creating &&
                            !loading && { onComplete: startPublishedEdit })}
                        />
                      )}
                      {listing.status !== 'published' &&
                        !inventoryEditPreview &&
                        management}
                      {editable &&
                        property &&
                        propertyFields.length > 0 &&
                        (!stagedCreation || creationStage === 'property') && (
                          <EditorSection
                            enabled={inventoryEditPreview}
                            label="Параметры объекта"
                          >
                            <form
                              key={property.version}
                              noValidate={inventoryEditPreview}
                              data-listing-section="property"
                              tabIndex={-1}
                              className={editorStyles.target}
                              id={formId + '-property'}
                              onReset={() => {
                                setPropertyEdits(null);
                              }}
                              onSubmit={(event) => {
                                event.preventDefault();
                                if (inventoryEditPreview) {
                                  offerForm.current?.requestSubmit();
                                  return;
                                }
                                const closeAfterSave =
                                  (
                                    event.nativeEvent as SubmitEvent
                                  ).submitter?.getAttribute('value') ===
                                  'save-draft';
                                const saveProperty = preparePropertyUpdate(
                                  event.currentTarget,
                                  property,
                                  listing,
                                );
                                if (saveProperty)
                                  void run(
                                    () => saveProperty(closeAfterSave),
                                    true,
                                  );
                              }}
                            >
                              {transportFields.length > 0 && stationPoint && (
                                <>
                                  <ListingStationChoices
                                    point={stationPoint}
                                    regionCode={propertyAddress?.regionCode}
                                    attributes={{
                                      ...property.attributes,
                                      ...propertyEdits,
                                    }}
                                    disabled={
                                      busy ||
                                      creating ||
                                      (!inventoryEditPreview &&
                                        Boolean(dirty)) ||
                                      uploadPending ||
                                      mediaRefreshNeeded
                                    }
                                    onChange={(patch) => {
                                      clearFieldError();
                                      setPropertyEdits((previous) => ({
                                        ...previous,
                                        ...patch,
                                      }));
                                    }}
                                  />
                                  {transportFields.map(({ code }) => (
                                    <input
                                      key={code}
                                      type="hidden"
                                      name={code}
                                      value={String(
                                        propertyEdits?.[code] ??
                                          property.attributes[code] ??
                                          '',
                                      )}
                                    />
                                  ))}
                                </>
                              )}
                              {transportFields.length > 0 && !stationPoint && (
                                <ListingPropertyFields
                                  ownerEditor={!creationOnly}
                                  sapphire
                                  deal={deal}
                                  legend="Метро и МЦД"
                                  category={property.category_code}
                                  attributes={propertyInputs}
                                  onFieldChange={changePropertyField}
                                  propertyFields={transportFields}
                                  commercialType={commercialType}
                                  issues={displayedPropertyIssues}
                                  disabled={
                                    busy ||
                                    creating ||
                                    (!inventoryEditPreview && Boolean(dirty)) ||
                                    uploadPending ||
                                    mediaRefreshNeeded
                                  }
                                  dirty={false}
                                />
                              )}
                              <ListingPropertyFields
                                ownerEditor={!creationOnly}
                                category={property.category_code}
                                deal={listing.deal_type}
                                apartmentSteps={isApartmentCategory(category)}
                                sapphire
                                onFieldChange={changePropertyField}
                                attributes={propertyInputs}
                                roomCount={propertyEdits?.rooms}
                                propertyFields={detailsPropertyFields}
                                commercialType={commercialType}
                                dirty={propertyDirty}
                                issues={displayedPropertyIssues}
                                disabled={
                                  busy ||
                                  creating ||
                                  (!inventoryEditPreview && Boolean(dirty)) ||
                                  uploadPending ||
                                  mediaRefreshNeeded
                                }
                              />
                              {stagedCreation && (
                                <button
                                  type="submit"
                                  disabled={
                                    !propertyDirty ||
                                    busy ||
                                    creating ||
                                    Boolean(dirty) ||
                                    uploadPending ||
                                    mediaRefreshNeeded
                                  }
                                >
                                  Сохранить характеристики
                                </button>
                              )}
                            </form>
                          </EditorSection>
                        )}
                      {stagedCreation && creationStage === 'property' && (
                        <button
                          type="button"
                          className="primary"
                          disabled={busy || hasUnsavedChanges}
                          onClick={() => showCreationStage('photos')}
                        >
                          К фото и видео
                        </button>
                      )}
                      {!creationStep && !inventoryEditPreview && listingPhotos}
                      {editable && !inventoryEditPreview && !priceStage && (
                        <button
                          className={
                            creationStep ? finishStyles.exit : undefined
                          }
                          type={hasUnsavedChanges ? 'submit' : 'button'}
                          form={
                            hasUnsavedChanges
                              ? formId +
                                (propertyDirty
                                  ? '-property'
                                  : stagedCreation && creationStage === 'photos'
                                    ? '-apartment-media'
                                    : '-offer')
                              : undefined
                          }
                          formNoValidate={
                            !propertyDirty &&
                            (descriptionStage || priceStage || inlineDraft)
                          }
                          value="save-draft"
                          disabled={
                            textBlocked ||
                            busy ||
                            creating ||
                            loading ||
                            uploadPending ||
                            mediaRefreshNeeded
                          }
                          onClick={
                            hasUnsavedChanges
                              ? undefined
                              : () => void run(keepDraft)
                          }
                        >
                          Сохранить и выйти
                        </button>
                      )}
                      <div
                        ref={contactsSection}
                        data-listing-section="contacts"
                        role="group"
                        aria-label="Контакты"
                        hidden={stagedCreation && creationStage !== 'price'}
                        tabIndex={-1}
                        className={editorStyles.target}
                      >
                        <ListingContacts
                          settings={contacts}
                          disabled={busy || creating || hasUnsavedChanges}
                          onRetry={() =>
                            void run(async () => {
                              const request = epoch.current;
                              const value = await getListingContactSettings(
                                listing.id,
                              );
                              if (mounted.current && request === epoch.current)
                                setContacts(value);
                            })
                          }
                          onSelect={(ids) =>
                            void run(async () => {
                              if (!contacts || contacts.canEdit === false)
                                return;
                              const request = epoch.current;
                              let result: ListingContactSettings;
                              try {
                                result = await api<ListingContactSettings>(
                                  `v1/listings/${listing.id}/contact-settings`,
                                  'PUT',
                                  {
                                    phoneIds: ids,
                                    expectedPhoneIds: contacts.selectedPhoneIds,
                                  },
                                );
                              } catch (failure) {
                                if (
                                  !mounted.current ||
                                  request !== epoch.current
                                )
                                  return;
                                if (
                                  failure instanceof
                                  ListingContactSelectionChangedError
                                ) {
                                  const actual =
                                    await getListingContactSettings(
                                      listing.id,
                                    ).catch(() => null);
                                  if (
                                    !mounted.current ||
                                    request !== epoch.current
                                  )
                                    return;
                                  setContacts(actual);
                                }
                                throw failure;
                              }
                              if (!mounted.current || request !== epoch.current)
                                return;
                              setContacts(result);
                              const updated = await api<Listing>(
                                `v1/listings/${listing.id}`,
                              );
                              if (
                                mounted.current &&
                                request === epoch.current
                              ) {
                                assign(updated);
                                setNotice('Контакты объявления сохранены.');
                              }
                            })
                          }
                        />
                        {editable && contacts?.canEdit && (
                          <div>
                            <ContactPreferences
                              form={formId + '-offer'}
                              terms={terms}
                              onChange={setTerms}
                              disabled={
                                busy ||
                                creating ||
                                (!inventoryEditPreview && propertyDirty) ||
                                mediaRefreshNeeded
                              }
                              allowChoice={contacts.profileMode === 'both'}
                            />
                            {!inventoryEditPreview &&
                              (terms.contactName !==
                                listing.terms?.contactName ||
                                terms.contactMode !==
                                  listing.terms?.contactMode) && (
                                <button
                                  type="submit"
                                  form={formId + '-offer'}
                                  disabled={
                                    textBlocked ||
                                    busy ||
                                    creating ||
                                    propertyDirty ||
                                    mediaRefreshNeeded
                                  }
                                >
                                  Сохранить изменения объявления
                                </button>
                              )}
                          </div>
                        )}
                        {contactProblem && <p>{contactProblem}</p>}
                      </div>
                      {(!stagedCreation || priceStage) &&
                        canReview &&
                        !inventoryEditPreview &&
                        !previewOpen && (
                          <>
                            <p>
                              <strong>Размещение бесплатно.</strong> Срок в
                              каталоге — 30 дней после одобрения.
                            </p>

                            <ListingModerationHints
                              photosReady={ready}
                              readyPhotos={readyPhotos}
                              hasUnsavedChanges={
                                !priceStage && hasUnsavedChanges
                              }
                              offerError={
                                priceStage
                                  ? currentOfferIssues.title ||
                                    (price.trim()
                                      ? currentOfferIssues.price
                                      : undefined)
                                  : savedOfferError
                              }
                              descriptionTooShort={
                                listing.description.trim().length < 15
                              }
                              missingFieldNames={missingFields.map((field) =>
                                listingAttributeName(field, isCommercialLand),
                              )}
                            />
                          </>
                        )}
                      <div
                        data-listing-section="preview"
                        data-price-actions={priceStage || undefined}
                        data-draft-controls={
                          (inventoryEditPreview &&
                            listing.status === 'draft') ||
                          undefined
                        }
                        hidden={stagedCreation && creationStage !== 'price'}
                        tabIndex={-1}
                        className={
                          priceStage
                            ? finishStyles.stepActions
                            : editorStyles.target
                        }
                      >
                        {inventoryEditPreview && (
                          <EditorSection label="Статус и управление">
                            {editorStatus}
                            {management}
                          </EditorSection>
                        )}
                        <ListingModerationActions
                          status={listing.status}
                          compact={priceStage}
                          withdrawDisabled={
                            busy ||
                            creating ||
                            loading ||
                            submissionStatusPending
                          }
                          previewDisabled={
                            priceStage
                              ? pricePending
                              : textBlocked ||
                                busy ||
                                creating ||
                                loading ||
                                previewBlocked ||
                                submissionStatusPending
                          }
                          onWithdraw={() =>
                            void run(async () => {
                              const { value: current, photos } = await refresh(
                                listing.id,
                              );
                              if (!mounted.current) return;
                              assign(current);
                              setMedia(photos);
                              if (current.status === 'draft') {
                                setNotice('Объявление уже в черновиках.');
                                return;
                              }
                              if (
                                !['processing', 'moderation'].includes(
                                  current.status,
                                )
                              )
                                throw new Error('Статус объявления изменился.');
                              if (
                                current.status === 'moderation' &&
                                !window.confirm(
                                  'Отозвать объявление с модерации и вернуть в черновик?',
                                )
                              )
                                return;
                              const draft = await transition(current, 'draft');
                              if (!mounted.current) return;
                              assign(draft);
                              setNotice('Объявление возвращено в черновик.');
                            })
                          }
                          onPreview={
                            priceStage
                              ? previewPrice
                              : () => void run(() => reviewListing('preview'))
                          }
                        >
                          {priceStage && (
                            <button
                              type="submit"
                              form={formId + '-offer'}
                              formNoValidate
                              value="save-step"
                              disabled={!dirty || pricePending}
                            >
                              Сохранить
                            </button>
                          )}
                        </ListingModerationActions>
                      </div>
                      {creationStage === 'photos' && photoNavigation}
                    </div>
                    {inventoryEditPreview && (
                      <PublicationLivePreview
                        id={inventoryPreviewId}
                        coverStatus={coverStatus}
                        category={property?.category_code}
                        terms={terms}
                        coverFile={
                          inventoryCover && inventoryCover.state !== 'ready'
                            ? localMedia[inventoryCover.id]
                            : undefined
                        }
                        title={title}
                        description={description}
                        price={price}
                        deal={listing.deal_type}
                        address={
                          property?.address?.formatted ?? listing.address
                        }
                        attributes={propertyInputs}
                        localRotation={inventoryCover?.rotation}
                        cover={
                          inventoryCover?.state === 'ready'
                            ? {
                                id: inventoryCover.id,
                                url:
                                  '/api/v1/media/' +
                                  inventoryCover.id +
                                  '/small' +
                                  (inventoryCover.rotation
                                    ? '?rotation=' + inventoryCover.rotation
                                    : ''),
                              }
                            : undefined
                        }
                        edit={{
                          title(value) {
                            setTitle(value);
                            clearFieldError();
                          },
                          description(value) {
                            setDescription(value);
                            clearFieldError();
                          },
                          price(value) {
                            setPrice(value);
                            clearFieldError();
                          },
                          disabled: busy || creating || mediaRefreshNeeded,
                          titleLimit: 200,
                          descriptionLimit: 3000,
                        }}
                      />
                    )}
                  </div>
                  {inventoryEditPreview && (
                    <EditorBar
                      next={nextDraftAction()}
                      photosReady={ready}
                      onSection={(key) => selectEditorSection(key)}
                      category={property?.category_code}
                      form={formId + '-offer'}
                      previewId={inventoryPreviewId}
                      photos={photoCount}
                      deal={listing.deal_type}
                      terms={terms}
                      description={description}
                      issues={currentOfferIssues}
                      disabled={
                        busy ||
                        creating ||
                        loading ||
                        uploadPending ||
                        textBlocked ||
                        mediaRefreshNeeded ||
                        !hasUnsavedChanges
                      }
                      busy={
                        busy ||
                        creating ||
                        loading ||
                        uploadPending ||
                        generating ||
                        submissionStatusPending
                      }
                      onExit={returnToInventory}
                    />
                  )}
                </article>
              )}
            </div>
          )}
          {showingPreview && (
            <article
              className={
                creationStep
                  ? `panel ${creationStyles.panel} ${finishStyles.stagePanel}`
                  : 'panel'
              }
              aria-labelledby="listing-preview-title"
            >
              {creationStep && (
                <ListingCreationMeter
                  step={previewStep}
                  photoStatus={photoStatus}
                />
              )}
              <PreviewHeading
                id="listing-preview-title"
                tabIndex={-1}
                ref={previewHeading}
                className={creationStep ? creationStyles.heading : undefined}
              >
                Предпросмотр объявления
              </PreviewHeading>
              <button
                type="button"
                disabled={busy}
                onClick={() => setPreviewOpen(false)}
              >
                Вернуться к редактированию
              </button>
              <div
                className={
                  creationStep ? finishStyles.stepDetails : editorStyles.layout
                }
              >
                {checklist}
                <div className={editorStyles.fields}>
                  <SavedListingPreview
                    contacts={contacts}
                    listing={listing}
                    property={property}
                    propertyFields={propertyFields}
                    media={media}
                  />
                  <p>
                    <strong>Размещение бесплатно.</strong> Срок в каталоге — 30
                    дней после одобрения.
                  </p>
                  <p>
                    После отправки модератор проверит объявление. Оно появится в
                    каталоге после одобрения.
                  </p>
                  <p>
                    <Link
                      className={finishStyles.placementRules}
                      href="/support/placement-rules"
                      target="_blank"
                      rel="noopener noreferrer"
                      onFocus={(event) => {
                        const link = event.currentTarget;
                        if (!link.matches(':focus-visible')) return;
                        const bar = link
                          .closest('article')
                          ?.querySelector('[data-review-actions]');
                        if (
                          bar &&
                          link.getBoundingClientRect().bottom + 6 >
                            bar.getBoundingClientRect().top
                        )
                          link.scrollIntoView?.({ block: 'center' });
                      }}
                    >
                      Правила размещения объявлений (в новой вкладке)
                    </Link>
                  </p>
                  <div
                    className={`${listingStepStyles.navigation} ${listingStepStyles.reviewActions}`}
                    data-review-actions=""
                    role="group"
                    aria-label="Действия предпросмотра"
                  >
                    {typeof error !== 'string' ? (
                      <ListingContentAlert
                        id={reviewFeedbackId}
                        issue={error}
                      />
                    ) : (
                      (error || notice) && (
                        <p
                          id={reviewFeedbackId}
                          className={listingStepStyles.reviewFeedback}
                          role={error ? 'alert' : 'status'}
                        >
                          {error || notice}
                        </p>
                      )
                    )}
                    <button
                      type="button"
                      aria-label="Сохранить в черновики"
                      disabled={
                        busy || submissionStatusPending || accountBlocked
                      }
                      onClick={() => void run(keepDraft)}
                    >
                      <span className={listingStepStyles.keepLong}>
                        Сохранить в черновики
                      </span>
                      <span className={listingStepStyles.keepShort}>
                        В черновики
                      </span>
                    </button>
                    <button
                      type="button"
                      className={`primary ${listingStepStyles.advance}`}
                      aria-describedby={
                        error || notice ? reviewFeedbackId : undefined
                      }
                      disabled={
                        busy ||
                        accountBlocked ||
                        (!submissionStatusPending && submissionBlocked)
                      }
                      onClick={() =>
                        void run(
                          submissionStatusPending
                            ? checkSubmissionStatus
                            : () => reviewListing('submit'),
                        )
                      }
                    >
                      {submissionStatusPending
                        ? 'Проверить статус отправки'
                        : 'Отправить на модерацию'}
                    </button>
                  </div>
                </div>
              </div>
            </article>
          )}
        </ListingFinishLayout>
      )}
    </section>
  );
  return deskUser && !creationOnly ? (
    <PartnerDesk
      name={deskUser.name}
      userId={deskUser.id}
      role={deskUser.role}
      access={deskUser.access}
      canPost={allowed && !readOnly}
      page="listings"
      heading="Мои объявления"
      dirty={pendingEdits}
    >
      {content}
    </PartnerDesk>
  ) : (
    content
  );
  async function rememberRefusals(notes: Refusal[]) {
    if (!notes.length) return;
    const saved = await refusals.update(notes);
    if (!saved) return;
    setUploadProgress((progress) => {
      if (!progress) return null;
      const files = progress.files.filter(
        (f) => !saved.some((row) => row.id === f.key),
      );
      return {
        ...progress,
        files,
        dismissed:
          (progress.dismissed ?? 0) + progress.files.length - files.length,
      };
    });
  }
  function queueImages(
    listingId: string,
    kind: 'photo' | 'floor_plan',
    files: File[],
    replaceNote?: string,
    failedItem?: Media,
  ) {
    if (!files.length) return;
    void run(async () => {
      if (
        kind === 'photo' &&
        files.length > 21 - photoCount + (failedItem ? 1 : 0)
      )
        throw new Error(
          `Выбрано файлов: ${files.length}. Можно добавить ещё ${Math.max(0, 21 - photoCount)} фото.`,
        );
      if (kind === 'floor_plan' && files.length > 1)
        throw new Error(
          `Выбрано файлов: ${files.length}. Выберите один файл планировки.`,
        );
      const selection = listingUploadSelection(files);
      if (failedItem && selection[0]?.phase === 'waiting') {
        await api(`v1/media/${failedItem.id}`, 'DELETE');
        setMedia((list) => list.filter((f) => f.id !== failedItem.id));
      }
      const batchId = kind === 'photo' ? crypto.randomUUID() : undefined;
      uploadedPhotoSlots.current.clear();
      setUploadProgress({ total: files.length, kind, files: selection });
      upload.current = selection
        .filter(({ phase }) => phase === 'waiting')
        .map(({ key, file, position }) => ({
          key,
          file,
          listingId,
          kind,
          ...(replaceNote && { replaceNote }),
          ...(batchId && {
            uploadBatch: { id: batchId, position: position - 1 },
          }),
        }));
      if (kind === 'photo')
        await rememberRefusals(
          selection
            .filter((f) => f.phase === 'invalid')
            .map((f) => ({
              id: f.key,
              position: f.position,
              reason: f.message?.includes('10 МБ')
                ? 'size'
                : f.message?.includes('имя')
                  ? 'name'
                  : 'format',
            })),
        );
      if (!upload.current.length)
        throw new Error(
          'Выберите подходящие файлы. Причина указана рядом с каждым именем.',
        );
      setInterruptedBatch(false);
      listingBatchPending(listingId, true);
      await sendPhoto();
    });
  }

  function markUpload(
    key: string,
    phase: UploadFile['phase'],
    message?: string,
    rejection?: ListingImageError,
  ) {
    setUploadProgress(
      (current) =>
        current && {
          ...current,
          files: current.files.map((item) =>
            item.key === key
              ? {
                  ...item,
                  phase,
                  message: message ?? '',
                  ...(rejection && { rejection }),
                }
              : item,
          ),
        },
    );
  }

  async function sendPhoto() {
    const first = upload.current[0];
    if (!first) return;
    const request = epoch.current;
    const current = () => mounted.current && request === epoch.current;
    // Keep the original baseline on retry. A refresh can already include the
    // photo whose POST succeeded but whose response was lost on the phone.
    const resumed = uploadProgress?.files.some(({ key }) => key === first.key)
      ? uploadProgress.batch
      : undefined;
    const initial = resumed ?? {
      knownIds: media.map(({ id }) => id),
      added: 0,
      version: listing?.version,
    };
    if (!resumed)
      setUploadProgress(
        (previous) => previous && { ...previous, batch: initial },
      );
    let batch = initial;
    let sent = 0;
    let refreshFailed = false;
    // Check once while at least four more files are still outstanding.
    const longBatch = upload.current.length >= 12 && !resumed;
    const previewPath = `v1/media/listing/${first.listingId}`;
    let preview: AbortController | undefined;
    async function showProcessedPhotos(signal: AbortSignal, ids: Set<string>) {
      const images = await api<Media[]>(previewPath, 'GET', undefined, {
        signal,
      }).catch(() => null);
      // A failed or stale preview must never interrupt the upload or replace
      // the authoritative refresh, which also reconciles the draft version.
      if (!Array.isArray(images) || signal.aborted || !current()) return;
      const processed = new Map(
        images
          .filter(
            (item) =>
              ids.has(item.id) &&
              (item.state === 'ready' || item.state === 'failed'),
          )
          .map((item) => [item.id, item]),
      );
      if (processed.size)
        setMedia((previous) =>
          previous.map((item) =>
            isProcessingImage(item) ? (processed.get(item.id) ?? item) : item,
          ),
        );
    }
    try {
      while (current() && upload.current.length) {
        const outcomes = await runListingUploads(
          upload.current,
          async (pending) => {
            markUpload(pending.key, 'reading');
            let posted = false;
            let attempt:
              Awaited<ReturnType<typeof listingUploadAttempt>> | undefined;
            try {
              if (!pending.base64) {
                pending.file = await prepareListingFile(pending.file);
                if (pending.kind === 'photo')
                  pending.file = await compactPhoto(pending.file);
                if (!current()) return;
                pending.base64 = await readListingFile(pending.file);
              }
              if (!current()) return;
              attempt = await listingUploadAttempt(
                pending.listingId,
                pending.kind,
                pending.file,
                pending.base64,
                pending.key,
                pending.uploadBatch,
              );
              if (!current()) return;
              markUpload(pending.key, 'sending');
              posted = true;
              const receipt = await api<{ id: string; state?: string }>(
                'v1/media',
                'POST',
                {
                  listingId: pending.listingId,
                  ...(pending.kind === 'floor_plan'
                    ? { kind: pending.kind }
                    : {}),
                  ...(attempt.uploadBatch && {
                    uploadBatch: attempt.uploadBatch,
                  }),
                  filename: pending.file.name,
                  mime: pending.file.type,
                  base64: pending.base64,
                },
                {
                  idempotencyKey: attempt.key,
                  draftPhoto: pending.file,
                  ...(typeof AbortSignal.timeout === 'function'
                    ? {
                        signal: AbortSignal.timeout(
                          Math.max(
                            90000,
                            Math.ceil(pending.file.size / 16384) * 1000,
                          ),
                        ),
                      }
                    : {}),
                },
              );
              if (!receipt?.id)
                throw new Error('Сервер не вернул идентификатор файла.');
              attempt.clear();
              if (!current()) return;

              sent++;
              const { id } = receipt;
              if (!batch.knownIds.includes(id)) {
                batch = {
                  ...batch,
                  knownIds: [...batch.knownIds, id],
                  added: batch.added + 1,
                };
                if (attempt.uploadBatch)
                  uploadedPhotoSlots.current.set(id, attempt.uploadBatch);
              }
              const confirmed = batch;
              const slot = uploadedPhotoSlots.current.get(id);
              const positions = new Map(uploadedPhotoSlots.current);
              setLocalMedia((previous) =>
                previous[id] ? previous : { ...previous, [id]: pending.file },
              );
              setMedia((previous) => {
                if (previous.some((item) => item.id === id)) return previous;
                const photo = {
                  id,
                  kind: pending.kind,
                  state: receipt.state ?? 'accepted',
                };
                if (!slot) return [...previous, photo];
                const right = previous.findIndex((item) => {
                  const position = positions.get(item.id);
                  return (
                    position?.id === slot.id &&
                    position.position > slot.position
                  );
                });
                return right < 0
                  ? [...previous, photo]
                  : [
                      ...previous.slice(0, right),
                      photo,
                      ...previous.slice(right),
                    ];
              });
              setUploadProgress(
                (previous) =>
                  previous && {
                    ...previous,
                    batch: confirmed,
                    files: previous.files.filter(
                      ({ key }) => key !== pending.key,
                    ),
                  },
              );
              if (longBatch && sent === 8) {
                preview = new AbortController();
                void showProcessedPhotos(
                  preview.signal,
                  new Set(batch.knownIds.slice(initial.knownIds.length)),
                );
              }
              return { pending, outcome: 'accepted' as const };
            } catch (error) {
              const rejected =
                error instanceof ApiError &&
                error.status >= 400 &&
                error.status < 500 &&
                error.status !== 408;
              if (rejected) attempt?.clear();
              return {
                pending,
                error,
                uncertain: posted && !rejected,
                outcome: 'failed' as const,
              };
            }
          },
        );

        if (!current()) return;
        const notes: Refusal[] = [];
        const finished = new Set<string>();
        let stop: { error: unknown } | undefined;
        let accountBlocked = false;
        for (const result of outcomes) {
          if (!result) continue;
          const { pending } = result;
          if (result.outcome === 'accepted') {
            if (pending.replaceNote) await refusals.update(pending.replaceNote);
            finished.add(pending.key);
            continue;
          }
          const { error, uncertain } = result;
          const note = {
            id: pending.key,
            position: (pending.uploadBatch?.position ?? 0) + 1,
          };
          if (error instanceof ListingImageError) {
            finished.add(pending.key);
            markUpload(pending.key, 'invalid', error.message, error);
            accountBlocked ||= error.accountBlocked;
            if (!error.accountBlocked && pending.kind === 'photo')
              notes.push({
                ...note,
                reason:
                  error.code === 'PERSON_IN_IMAGE'
                    ? 'person'
                    : error.code === 'NOT_REAL_ESTATE'
                      ? 'unrelated'
                      : 'policy',
              });
          } else if (
            error instanceof InvalidListingFile ||
            (error instanceof ApiError &&
              [400, 413, 415, 422].includes(error.status))
          ) {
            finished.add(pending.key);
            markUpload(pending.key, 'invalid', error.message);
            if (pending.kind === 'photo')
              notes.push({
                ...note,
                reason:
                  error instanceof InvalidListingFile ? 'format' : 'invalid',
              });
          } else {
            markUpload(
              pending.key,
              uncertain ? 'uncertain' : 'error',
              !uncertain && error instanceof Error ? error.message : undefined,
            );
            stop ??= {
              error: uncertain
                ? new Error(
                    `Не удалось подтвердить передачу файла «${pending.file.name}». Повторите отправку в строке файла.`,
                    { cause: error },
                  )
                : error,
            };
          }
        }
        upload.current = upload.current.filter(({ key }) => !finished.has(key));
        if (accountBlocked) {
          setImageBlocked(true);
          for (const remaining of upload.current)
            markUpload(remaining.key, 'invalid', 'Загрузка остановлена.');
          upload.current = [];
          return;
        }
        await rememberRefusals(notes);
        if (stop) throw stop.error;
      }
    } finally {
      preview?.abort();
      if (current() && !upload.current.length)
        listingBatchPending(first.listingId, false);
      if (current() && sent > 0) {
        const result = await refresh(first.listingId).catch(() => null);
        if (current()) {
          // Only new media records advance the revision, including on retry.
          const expected =
            listing?.id === first.listingId && batch.version !== undefined
              ? {
                  listingId: listing.id,
                  baseVersion: listing.version,
                  version: batch.version + batch.added,
                  mediaIds: batch.knownIds,
                }
              : true;
          if (result) {
            syncPhotoChange(result, hasUnsavedChanges, expected);
            setMedia(result.photos);
          }
          refreshFailed = !result;
          setMediaRefreshNeeded(result ? false : expected);
        }
      }
    }
    if (current() && !sent && !upload.current.length)
      setError(
        'Выберите подходящие файлы. Причина указана рядом с каждым именем.',
      );
    if (current() && sent > 0 && !upload.current.length && !refreshFailed) {
      setNotice(
        first.kind === 'floor_plan'
          ? 'Планировка передана серверу.'
          : sent === 1
            ? 'Фотография передана серверу.'
            : 'Фотографии переданы серверу.',
      );
    }
  }
}
