'use client';
import { listingInputTarget, revealField } from './listing-editor-shell';
import { RequiredCard } from './listing-field-card';
import cardStyles from './listing-field-card.module.css';
import {
  cleanListingAttributes,
  cleanListingTerms,
  isListingScenario,
} from '@raui/types/product';
import { nearestMetro } from '../lib/nearby-metro';
import { recordStatisticsGoal } from '../lib/metrika';
import { ListingPointPicker } from './listing-location-map';
import {
  ListingCurrentLocation,
  type ListingAddressSuggestion as AddressSuggestion,
} from './listing-current-location';
import {
  useCallback,
  useEffect,
  useEffectEvent,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from 'react';
import Link from 'next/link';
import {
  ArrowLeft,
  ArrowRight,
  Building,
  Building2,
  CalendarDays,
  CarFront,
  Check,
  ChevronDown,
  CloudCheck,
  DoorOpen,
  Fence,
  Hotel,
  House,
  KeyRound,
  LandPlot,
  MapPin,
  MoonStar,
  PencilLine,
  Store,
  Tag,
  type LucideIcon,
} from 'lucide-react';
import { mayPublishForAgency } from '../lib/listing-permissions';
import AuthSkyline from './auth-skyline';
import { useBeforeUnload } from '../lib/use-before-unload';
import {
  api,
  ApiError,
  ListingDraftLimitError,
  PublicationQuotaError,
} from '../lib/client';
import {
  clearLocalListingDraft,
  listingFormWithoutMedia,
  readLocalListingDrafts,
  saveLocalListingDraft,
  type LocalListingDraft,
} from '../lib/local-listing-draft';
import {
  commercialLand,
  dealAttributeFields,
  listingAttributeFields,
} from '../lib/listing-attribute-fields';
import ListingExternalMediaFields from './listing-external-media-fields';
import {
  mediaChanges,
  listingMediaFields,
  mediaHref,
  type ListingExternalMedia,
} from '../lib/listing-external-media';
import {
  attributeIssues,
  locationIssues,
  privateAddressField,
  offerIssues,
  termsIssues,
  usesApartmentSteps,
  type FieldIssues,
} from '../lib/listing-form-validation';
import ListingChecklist from './listing-checklist';
import ListingPropertyFields, {
  metroAttributeCodes,
} from './listing-property-fields';
import ListingMeasureInput from './listing-measure-input';
import { motion, useReducedMotion } from 'motion/react';
import ListingStationChoices from './listing-station-choices';
import {
  isApartmentCategory,
  ListingCreationMeter,
  ListingCreationProgress,
  propertyStepTitle,
} from './listing-creation-progress';
import creationStyles from './listing-creation-progress.module.css';
import styles from './listing-checklist.module.css';
import wizardStyles from './new-listing.module.css';
import ListingTermsFields, { type ListingTerms } from './listing-terms';
import {
  ListingFormDrafts,
  DraftSavedAt,
  ListingDraftContext,
  sameListingForm,
  type AccountListingDraft,
  type ListingDraftSummary,
  type ListingForm,
  type ListingDraftResults,
} from './listing-form-drafts';

function formForDraftWrite(
  form: ListingForm,
  savedMedia?: ListingExternalMedia,
) {
  if (!form.externalMedia) return form;
  const media = { ...form.externalMedia };
  for (const { key } of listingMediaFields) {
    const value = media[key];
    if (
      !value ||
      !/^[a-z][a-z\d+.-]*:\/\//i.test(value.trim()) ||
      mediaHref(value)
    )
      continue;
    const saved = mediaHref(savedMedia?.[key]);
    if (saved) media[key] = saved;
    else delete media[key];
  }
  return {
    ...listingFormWithoutMedia(form),
    ...(Object.keys(media).length && { externalMedia: media }),
  };
}
interface Category {
  code: string;
  name: string;
}
interface Attribute {
  code: string;
  name: string;
  kind: 'number' | 'string' | 'boolean' | 'enum';
  required: boolean;
  options: string[];
}
interface Attempt {
  property: unknown;
  listing: Record<string, unknown>;
  draft?: Pick<AccountListingDraft, 'id' | 'version'>;
}
interface Organization {
  id: string;
  name: string;
  kind: string;
  active: boolean;
  membership_active: boolean;
}
const osmAddressCredit = {
  attribution: '© OpenStreetMap contributors',
  attributionUrl: 'https://www.openstreetmap.org/copyright',
};
function hasOsmAddressCredit(match: AddressSuggestion) {
  return (
    match.source === 'nominatim' ||
    (match.source === 'openstreetmap' &&
      match.attribution === '© OpenStreetMap contributors · Geofabrik' &&
      match.attributionUrl === osmAddressCredit.attributionUrl)
  );
}
// Group only for display. Ambiguous responses must never auto-select a house.
function addressChoices(matches: AddressSuggestion[]) {
  const key = (value: string) =>
    value.trim().toLocaleLowerCase('ru').replace(/\s+/gu, ' ');
  const unique = new Map<string, AddressSuggestion>();
  const counts = new Map<string, number>();
  for (const match of matches) {
    const label = key(match.formatted);
    const id = JSON.stringify([
      label,
      match.regionCode,
      key(match.locality),
      key(match.district ?? ''),
      match.latitude,
      match.longitude,
    ]);
    const previous = unique.get(id);
    if (!previous) counts.set(label, (counts.get(label) ?? 0) + 1);
    if (!previous || (!previous.houseHints && match.houseHints))
      unique.set(id, match);
  }
  return Array.from(unique, ([id, match]) => ({
    id,
    match,
    ambiguous: counts.get(key(match.formatted)) !== 1,
  }));
}

const privateAddressHint = 'Укажите адрес до номера дома, без номера квартиры.';
const steps = ['Сделка', 'Расположение', 'Характеристики', 'Цена и условия'];
const deals = [
  { code: 'sale', name: 'Продать' },
  { code: 'long_rent', name: 'Сдать надолго' },
  { code: 'short_rent', name: 'Сдать посуточно' },
];
const dealKinds = [deals[0]!, { code: 'rent', name: 'Сдать' }];
const apartmentTypes = ['secondary', 'new_build'];
const firstPropertyTypes = ['apartment', 'room'];
const choiceDetails = new Map<string, { icon: LucideIcon; hint?: string }>([
  ['sale', { icon: Tag, hint: 'Цена за весь объект' }],
  ['rent', { icon: KeyRound, hint: 'Надолго или посуточно' }],
  ['long_rent', { icon: CalendarDays, hint: 'Арендная плата за месяц' }],
  ['short_rent', { icon: MoonStar, hint: 'Стоимость за сутки' }],
  ['apartment', { icon: Building2 }],
  ['aparthotel', { icon: Hotel }],
  ['secondary', { icon: Building }],
  ['new_build', { icon: Building2 }],
  ['room', { icon: DoorOpen }],
  ['house', { icon: House }],
  ['townhouse', { icon: Fence }],
  ['land', { icon: LandPlot }],
  ['commercial', { icon: Store }],
  ['parking', { icon: CarFront }],
]);

function ChoiceIcon({ code }: { code: string }) {
  const Icon = choiceDetails.get(code)?.icon ?? Building;
  return (
    <span className={wizardStyles.choiceIcon} aria-hidden="true">
      <Icon size={22} strokeWidth={1.75} />
    </span>
  );
}

function ListingChoices({
  name,
  options,
  value,
  onChoose,
  cardTitle,
}: {
  name: string;
  options: Category[];
  value: string;
  onChoose: (value: string) => void;
  cardTitle?: string | undefined;
}) {
  const reduced = useReducedMotion();
  const choices = (
    <div
      className={wizardStyles.choices}
      data-pair={options.length === 2 || undefined}
    >
      {options.map((option) => {
        const selected = option.code === value;
        const hint = choiceDetails.get(option.code)?.hint;
        const Indicator = selected ? Check : ArrowRight;
        return (
          <motion.button
            key={option.code}
            initial={false}
            {...(!reduced && { whileTap: { scale: 0.98 } })}
            transition={{ type: 'spring', stiffness: 520, damping: 34 }}
            name={name}
            type="button"
            value={option.code}
            className={wizardStyles.choice}
            aria-pressed={selected}
            aria-label={option.name}
            aria-description={hint}
            onClick={() => onChoose(option.code)}
          >
            <ChoiceIcon code={option.code} />
            <span className={wizardStyles.choiceText}>
              <span>{option.name}</span>
              {hint && <small>{hint}</small>}
            </span>
            <span className={wizardStyles.choiceIndicator} aria-hidden="true">
              <Indicator size={17} strokeWidth={2} />
            </span>
          </motion.button>
        );
      })}
    </div>
  );
  return cardTitle ? (
    <RequiredCard title={cardTitle} icon={name === 'category' ? House : Tag}>
      {choices}
    </RequiredCard>
  ) : (
    choices
  );
}
const defaultRegions = [
  { code: 'moscow', name: 'Москва' },
  { code: 'moscow_oblast', name: 'Московская область' },
];

function draftTimestamp(previous = 0) {
  return Math.max(Date.now(), previous + 1);
}

export default function NewListing({
  onCreated,
  onQuotaDenied,
  capacityAvailable,
  children,
  inventory = false,
  hideComposer = false,
  standalone = false,
  readOnly = false,
  onDirtyChange,
  draftFilters = '',
  draftRevision = 0,
  onBusyChange,
  onDraftsChanged,
  sellerRole,
  accountUserId,
  initialAgencyId = '',
  initialDraftId = '',
  regions = defaultRegions,
  disabled = false,
}: {
  onCreated: (id: string) => void;
  onQuotaDenied?: () => void;
  capacityAvailable?: boolean;
  children?: ReactNode;
  inventory?: boolean;
  hideComposer?: boolean;
  standalone?: boolean;
  readOnly?: boolean;
  onDirtyChange?: (dirty: boolean) => void;
  draftFilters?: string;
  draftRevision?: number;
  disabled?: boolean;
  onBusyChange?: (busy: boolean) => void;
  onDraftsChanged?: () => void;
  sellerRole?: string;
  accountUserId?: string | undefined;
  initialAgencyId?: string;
  initialDraftId?: string;
  regions?: { code: string; name: string }[];
}) {
  const isDeveloper = sellerRole === 'developer';
  const organizationKind = isDeveloper ? 'developer' : 'agency';
  const canRepresentAgency =
    !readOnly && (mayPublishForAgency(sellerRole) || isDeveloper);
  const composer = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    if (!inventory || readOnly) return;
    const show = () => {
      if (composer.current && window.location.hash === '#new-listing') {
        composer.current.open = true;
        composer.current.scrollIntoView?.({ block: 'start' });
      }
    };
    const activate = (event: MouseEvent) => {
      if (
        event.defaultPrevented ||
        event.metaKey ||
        event.ctrlKey ||
        event.shiftKey ||
        event.altKey ||
        event.button !== 0 ||
        !(event.target instanceof Element)
      )
        return;
      const link = event.target.closest('a');
      if (
        composer.current &&
        link?.origin === location.origin &&
        link.pathname === location.pathname &&
        link.hash === '#new-listing'
      )
        composer.current.open = true;
    };
    show();
    window.addEventListener('hashchange', show);
    document.addEventListener('click', activate, true);
    return () => {
      window.removeEventListener('hashchange', show);
      document.removeEventListener('click', activate, true);
    };
  }, [inventory, readOnly]);
  const requiresAgency = sellerRole === 'agency';
  const [agencies, setAgencies] = useState<Organization[]>([]);
  const [organizationId, setOrganizationId] = useState(initialAgencyId);
  const [restoredPersonalDraft, setRestoredPersonalDraft] = useState(false);
  const [agencyStatus, setAgencyStatus] = useState<
    'loading' | 'ready' | 'error'
  >('loading');
  const [agencyRequest, setAgencyRequest] = useState(0);
  useEffect(() => {
    if (!canRepresentAgency) return;
    let active = true;
    api<Organization[]>('v1/organizations')
      .then((items) => {
        if (!active) return;
        setAgencies(
          items.filter(
            (item) =>
              item.kind === organizationKind &&
              item.active &&
              item.membership_active,
          ),
        );
        setAgencyStatus('ready');
      })
      .catch(() => {
        if (active) setAgencyStatus('error');
      });
    return () => {
      active = false;
    };
  }, [canRepresentAgency, agencyRequest, organizationKind]);
  const selectedAgency =
    canRepresentAgency && agencyStatus === 'ready'
      ? organizationId
        ? agencies.find(({ id }) => id === organizationId)
        : requiresAgency && !restoredPersonalDraft && agencies.length === 1
          ? agencies[0]
          : undefined
      : undefined;
  const needsAgencyChoice =
    (requiresAgency || Boolean(organizationId)) && !selectedAgency;
  const lostAgency =
    agencyStatus === 'ready' && Boolean(organizationId) && !selectedAgency;
  const [categories, setCategories] = useState<Category[]>([]);
  const [category, setCategory] = useState('');
  const [definitions, setDefinitions] = useState<Attribute[] | null>(null);
  const [definitionsFailed, setDefinitionsFailed] = useState(false);
  const [attributes, setAttributes] = useState<Record<string, string>>({});
  const isCommercialLand =
    category === 'commercial' &&
    attributes.commercial_property_type === commercialLand;
  const [deal, setDeal] = useState('');
  const [restoredDealOnly, setRestoredDealOnly] = useState(false);
  const [choosingDeal, setChoosingDeal] = useState(false);
  const [choosingRentTerm, setChoosingRentTerm] = useState(false);
  const [choosingCategory, setChoosingCategory] = useState(false);
  const [choosingApartment, setChoosingApartment] = useState(false);
  const selectedDeal = deals.find(({ code }) => code === deal);
  const eligibleCategories = categories.filter(({ code }) =>
    isListingScenario(deal, code),
  );
  const selectedCategory = eligibleCategories.find(
    ({ code }) => code === category,
  );
  const apartmentOptions = eligibleCategories.filter(({ code }) =>
    apartmentTypes.includes(code),
  );
  const splitApartment =
    deal === 'sale' && apartmentOptions.length === apartmentTypes.length;
  const showDealOptions = !selectedDeal || choosingDeal;
  const showApartmentTypes = splitApartment && choosingApartment;
  const showCategoryOptions = !selectedCategory || choosingCategory;
  const allowedCategoryChoices = eligibleCategories.filter(
    ({ code }) => !splitApartment || !apartmentTypes.includes(code),
  );
  const categoryChoices = [
    ...firstPropertyTypes.flatMap((first) =>
      allowedCategoryChoices.filter(({ code }) => code === first),
    ),
    ...allowedCategoryChoices.filter(
      ({ code }) => !firstPropertyTypes.includes(code),
    ),
  ];
  const visibleDefinitions = listingAttributeFields(
    category,
    dealAttributeFields(definitions ?? [], deal),
    attributes.commercial_property_type,
    attributes,
    deal,
  );
  const commercialTypeField =
    category === 'commercial'
      ? visibleDefinitions.find(
          (field) =>
            field.code === 'commercial_property_type' && field.kind === 'enum',
        )
      : undefined;
  const stagedFlow = standalone && usesApartmentSteps(deal, category);
  const addressTransportFields = stagedFlow
    ? visibleDefinitions.filter(({ code }) =>
        metroAttributeCodes.includes(code),
      )
    : [];
  const objectFields = visibleDefinitions.filter(
    (field) =>
      field !== commercialTypeField && !addressTransportFields.includes(field),
  );
  const regionOptions = regions.length ? regions : defaultRegions;
  const [region, setRegion] = useState(
    regionOptions.find(({ code }) => code === 'moscow')?.code ??
      regionOptions[0]!.code,
  );
  const regionName = regionOptions.find(({ code }) => code === region)?.name;

  const [terms, setTerms] = useState<ListingTerms>({});
  const [externalMedia, setExternalMedia] = useState<ListingExternalMedia>({});
  const [address, setAddress] = useState('');
  const [locality, setLocality] = useState('');
  const [district, setDistrict] = useState('');
  const [addressChecked, setAddressChecked] = useState(false);
  const privateField = privateAddressField(address, locality, district);
  const [locationRevision, setLocationRevision] = useState(0);
  const [addressScope, setAddressScope] =
    useState<ListingForm['addressScope']>();
  const [pointLookup, setPointLookup] = useState<'pending' | 'missing'>();
  const [addressLookup, setAddressLookup] = useState<{
    query: string;
    pending: boolean;
    suggestions?: AddressSuggestion[];
    message?: string;
  }>();
  const [longitude, setLongitude] = useState('');
  const [latitude, setLatitude] = useState('');
  const listingPoint =
    /^[-+]?\d+(?:\.\d+)?$/.test(longitude.trim()) &&
    /^[-+]?\d+(?:\.\d+)?$/.test(latitude.trim()) &&
    Math.abs(Number(latitude)) <= 90 &&
    Math.abs(Number(longitude)) <= 180
      ? { longitude: Number(longitude), latitude: Number(latitude) }
      : undefined;
  const [title, setTitle] = useState('');
  const [price, setPrice] = useState('');
  const [busy, setBusy] = useState(false);
  const [locked, setLocked] = useState(false);
  const [sessionExpired, setSessionExpired] = useState(false);
  const [completed, setCompleted] = useState(false);
  const [step, setStep] = useState(0);
  const [recoveringOffer, setRecoveringOffer] = useState(false);
  const selectionTitle = showDealOptions
    ? choosingRentTerm
      ? 'На какой срок сдаёте?'
      : 'Что хотите сделать?'
    : showApartmentTypes
      ? 'Какую квартиру продаёте?'
      : 'Тип недвижимости';
  const screenTitle =
    step === 0
      ? selectionTitle
      : step === 2 && stagedFlow
        ? propertyStepTitle(category)
        : steps[step]!;
  const creationStep =
    step === 0 && showDealOptions ? 1 : step === 3 ? 7 : step + 2;
  const choiceMade =
    step === 0 &&
    !showDealOptions &&
    !showCategoryOptions &&
    !showApartmentTypes;
  const showChecklist =
    !completed && Boolean(category) && (step > 0 || choiceMade);
  const screenKey = choiceMade ? screenTitle + '/' + category : screenTitle;
  const form = useRef<HTMLFormElement>(null);
  const wizardFields = useRef<HTMLDivElement>(null);
  const creationHeading = useRef<HTMLHeadingElement>(null);
  const manualLocation = useRef<HTMLDetailsElement>(null);
  const [draftOpening, setDraftOpening] = useState(Boolean(initialDraftId));
  const hintId = useId();
  const [attemptedStep, setAttemptedStep] = useState<number | null>(null);
  const focusAfterStep = useRef<string | undefined>(undefined);
  function focusField(name?: string) {
    if (
      name &&
      [
        'region',
        'locality',
        'district',
        'longitude',
        'latitude',
        ...metroAttributeCodes,
      ].includes(name) &&
      manualLocation.current
    )
      manualLocation.current.open = true;
    const agencyField =
      name === 'organizationId'
        ? form.current?.querySelector<HTMLSelectElement>(
            'select[name="organizationId"]:enabled',
          )
        : undefined;
    const group = wizardFields.current?.querySelector<HTMLElement>(
      ':scope > fieldset:not([hidden])',
    );
    const field = Array.from(
      group?.querySelectorAll<
        HTMLElement & { name: string; disabled: boolean }
      >('input,select,textarea,button[name]') ?? [],
    ).find((item) => item.name === name && !item.disabled);
    const target = listingInputTarget(field);
    revealField(target);
    // Firefox does not focus a legend directly, even with a tabindex.
    (
      agencyField ??
      target ??
      creationHeading.current ??
      group?.querySelector<HTMLElement>(':scope > legend > [tabindex="-1"]')
    )?.focus();
  }
  const previousScreen = useRef(screenKey);
  // Focus the new step before its inputs can receive the first keystroke.
  useLayoutEffect(() => {
    if (
      busy ||
      (previousScreen.current === screenKey && !focusAfterStep.current)
    )
      return;
    previousScreen.current = screenKey;
    focusField(focusAfterStep.current);
    focusAfterStep.current = undefined;
  }, [screenKey, busy]);
  useLayoutEffect(() => {
    if (standalone && !draftOpening) focusField();
  }, [standalone, draftOpening]);
  const mounted = useRef(false);
  const allowed = useRef(!disabled && !readOnly);
  useEffect(() => {
    allowed.current = !disabled && !readOnly;
  }, [disabled, readOnly]);
  const [formFailure, setError] = useState<string | PublicationQuotaError>('');
  const error =
    formFailure instanceof PublicationQuotaError
      ? capacityAvailable
        ? ''
        : formFailure.message
      : formFailure;
  const attempt = useRef<Attempt | undefined>(undefined);
  const saving = useRef(false);
  const backgroundDraftSave =
    useRef<Promise<AccountListingDraft | null> | null>(null);
  const stepAdvancePending = useRef(false);
  const definitionRequest = useRef(0);
  const addressRequest = useRef(0);
  const [coordinateSource, setCoordinateSource] = useState<
    'manual' | 'suggestion' | 'openstreetmap'
  >('manual');
  const enteringFirstLocation = useRef<'address' | 'locality' | null>(null);
  const coordinatesFromSuggestion = coordinateSource !== 'manual';
  const latestMetroRoute = useRef(0);
  const routeAttributes = useRef(attributes);
  useLayoutEffect(() => {
    routeAttributes.current = attributes;
  }, [attributes]);
  const [houseAutofill, setHouseAutofill] = useState<Record<string, string>>(
    {},
  );
  function clearHouseAutofill() {
    latestMetroRoute.current++;
    if (!Object.keys(houseAutofill).length) return;
    setAttributes((current) => {
      const next = { ...current };
      for (const [key, value] of Object.entries(houseAutofill))
        if (next[key] === value) delete next[key];
      return next;
    });
    setHouseAutofill({});
  }
  const [drafts, setDrafts] = useState<ListingDraftSummary[]>([]);
  const [draftCursor, setDraftCursor] = useState<string | null>(null);
  const [loadedDraftFilters, setLoadedDraftFilters] = useState<string | null>(
    null,
  );
  const [draftListMessage, setDraftListMessage] = useState('');
  const [activeDraft, setActiveDraft] = useState<AccountListingDraft | null>(
    null,
  );
  const [draftListLoading, setDraftListLoading] = useState(true);
  const [draftListFailed, setDraftListFailed] = useState(false);
  const [draftNotice, setDraftNotice] = useState('');
  const [conflictId, setConflictId] = useState('');
  const draftConflict = Boolean(conflictId);
  const draftListRequest = useRef(0);
  const pendingDraftId = useRef('');
  const knownDraftVersion = useRef(0);
  const pendingWrite = useRef<LocalListingDraft['inFlight']>(undefined);
  const localCheckpoint = useRef<LocalListingDraft | null>(null);
  const latestEditorForm = useRef<ListingForm | null>(null);
  const mediaRecovery = useRef<LocalListingDraft | null>(null);
  const inspectedLocalDraft = useRef(false);
  const [locallySaved, setLocallySaved] = useState<LocalListingDraft | null>(
    null,
  );
  const [recoverableDrafts, setRecoverableDrafts] = useState<
    LocalListingDraft[]
  >([]);
  const [mediaNeedsInput, setMediaNeedsInput] = useState(false);
  const [autoSavePaused, setAutoSavePaused] = useState(false);
  const [autoSaving, setAutoSaving] = useState(false);
  const [touched, setTouched] = useState(false);
  const formData: ListingForm = {
    step,
    category,
    deal,
    region,
    organizationId: selectedAgency?.id ?? organizationId,
    locality,
    ...(district && { district }),
    address,
    longitude,
    latitude,
    ...(addressScope && { addressScope }),
    ...(coordinatesFromSuggestion ? { coordinatesFromSuggestion: true } : {}),
    ...(coordinateSource === 'openstreetmap' && {
      addressSource: coordinateSource,
    }),
    ...(Object.keys(houseAutofill).length > 0 && { houseAutofill }),
    attributes: cleanListingAttributes(deal, category, attributes),
    title,
    price,
    terms: cleanListingTerms(deal, category, terms),
    ...(Object.values(externalMedia).some((value) => value.trim()) && {
      externalMedia,
    }),
  };
  const hasUnsavedChanges =
    !completed &&
    (activeDraft ? !sameListingForm(formData, activeDraft.form) : touched);
  useBeforeUnload(
    hasUnsavedChanges &&
      !(
        locallySaved &&
        !locallySaved.mediaOmitted &&
        sameListingForm(formData, locallySaved.form)
      ),
  );
  useEffect(() => {
    onDirtyChange?.(hasUnsavedChanges);
  }, [hasUnsavedChanges, onDirtyChange]);
  const readDraftPage = useCallback((filters: string, after?: string) => {
    const request = ++draftListRequest.current;
    const params = new URLSearchParams(filters);
    if (params.has('status') && params.get('status') !== 'draft')
      return Promise.resolve();
    params.set('limit', '20');
    if (after) params.set('after', after);
    return api<{
      items: ListingDraftSummary[];
      next: string | null;
    }>('v1/account/listing-drafts/page?' + params)
      .then((page) => {
        if (!mounted.current || request !== draftListRequest.current) return;
        setDrafts((old) =>
          after
            ? [
                ...old,
                ...page.items.filter(
                  (item) => !old.some((row) => row.id === item.id),
                ),
              ]
            : page.items,
        );
        setLoadedDraftFilters(filters);
        setDraftCursor(page.next);
        setDraftListFailed(false);
      })
      .catch(() => {
        if (mounted.current && request === draftListRequest.current) {
          setLoadedDraftFilters(filters);
          if (!after) {
            setDrafts([]);
            setDraftCursor(null);
          }
          setDraftListFailed(true);
        }
      })
      .finally(() => {
        if (mounted.current && request === draftListRequest.current)
          setDraftListLoading(false);
      });
  }, []);
  const reloadDrafts = useCallback(
    () => (standalone ? Promise.resolve() : readDraftPage(draftFilters)),
    [draftFilters, readDraftPage, standalone],
  );
  function loadMoreDrafts() {
    if (!draftCursor || draftFilters !== loadedDraftFilters)
      return Promise.resolve();
    setDraftListLoading(true);
    return readDraftPage(draftFilters, draftCursor);
  }
  function rememberForm(
    latest: ListingForm,
    inFlight = pendingWrite.current,
    conflict = draftConflict,
  ) {
    if (
      !accountUserId ||
      readOnly ||
      !latest.deal ||
      (latest.organizationId && latest.organizationId !== selectedAgency?.id) ||
      (requiresAgency && !latest.organizationId) ||
      (inFlight && inFlight.form.organizationId !== latest.organizationId)
    )
      return false;
    latestEditorForm.current = latest;
    if (!pendingDraftId.current) pendingDraftId.current = crypto.randomUUID();
    const previous = localCheckpoint.current;
    const form = listingFormWithoutMedia(latest);
    const mediaOmitted = Boolean(
      latest.externalMedia ||
      mediaRecovery.current?.mediaOmitted ||
      mediaNeedsInput,
    );
    const unconfirmedMediaWrite = Boolean(
      inFlight?.form.externalMedia ||
      mediaRecovery.current?.unconfirmedMediaWrite,
    );
    const replayable = unconfirmedMediaWrite ? undefined : inFlight;
    if (
      previous?.id === pendingDraftId.current &&
      previous.version === knownDraftVersion.current &&
      previous.inFlight === replayable &&
      Boolean(previous.mediaOmitted) === mediaOmitted &&
      Boolean(previous.unconfirmedMediaWrite) === unconfirmedMediaWrite &&
      Boolean(previous.conflict) === conflict &&
      sameListingForm(previous.form, form)
    )
      return true;
    const checkpoint: LocalListingDraft = {
      id: pendingDraftId.current,
      updatedAt: draftTimestamp(previous?.updatedAt),
      version: knownDraftVersion.current,
      form,
      ...(replayable && { inFlight: replayable }),
      ...(mediaOmitted && { mediaOmitted: true }),
      ...(unconfirmedMediaWrite && { unconfirmedMediaWrite: true }),
      ...(conflict && { conflict: true }),
    };
    if (!saveLocalListingDraft(accountUserId, checkpoint)) return false;
    localCheckpoint.current = checkpoint;
    setLocallySaved(checkpoint);
    setRecoverableDrafts(readLocalListingDrafts(accountUserId));
    return true;
  }
  function forgetForm(id: string, updatedAt?: number) {
    if (accountUserId && id) {
      clearLocalListingDraft(accountUserId, id, updatedAt);
      setRecoverableDrafts(readLocalListingDrafts(accountUserId));
    }
    if (localCheckpoint.current?.id === id) {
      localCheckpoint.current = null;
      setLocallySaved(null);
    }
  }
  async function persistDraft(base = activeDraft, form = formData) {
    if (!pendingDraftId.current) pendingDraftId.current = crypto.randomUUID();
    const id = base?.id ?? pendingDraftId.current;
    const path = `v1/account/listing-drafts/${id}`;
    let savedMedia = base?.form.externalMedia;
    if (
      pendingWrite.current &&
      pendingWrite.current.form.organizationId !== form.organizationId
    )
      throw new ApiError('Черновик изменился.', 409);
    const recovery = mediaRecovery.current;
    if (recovery?.id === id) {
      let existing: AccountListingDraft | null = null;
      try {
        existing = await api<AccountListingDraft>(path);
      } catch (failure) {
        if (!(
          recovery.version === 0 &&
          failure instanceof ApiError &&
          failure.status === 404
        ))
          throw failure;
      }
      if (
        existing &&
        (existing.version !== recovery.version ||
          existing.form.organizationId !== form.organizationId)
      )
        throw new ApiError('Черновик изменился.', 409);
      if (!mounted.current) throw new Error('Редактор закрыт.');
      savedMedia = existing?.form.externalMedia;
      const current = latestEditorForm.current;
      if (
        current?.step === form.step &&
        current.organizationId === form.organizationId
      )
        form = current;
      if (!form.externalMedia && existing?.form.externalMedia) {
        form = { ...form, externalMedia: existing.form.externalMedia };
        setExternalMedia(existing.form.externalMedia);
      }
      mediaRecovery.current = null;
      pendingWrite.current = undefined;
    }
    async function send(
      write: NonNullable<LocalListingDraft['inFlight']>,
      latest: ListingForm,
    ) {
      pendingWrite.current = write;
      rememberForm(latest, write);
      let record: AccountListingDraft;
      try {
        record = await api<AccountListingDraft>(path, 'PUT', {
          ...write,
          ...(accountUserId && { accountUserId }),
        });
      } catch (failure) {
        if (
          failure instanceof ApiError &&
          failure.status < 500 &&
          ![408, 429].includes(failure.status)
        ) {
          pendingWrite.current = undefined;
          if (mounted.current) rememberForm(latestEditorForm.current ?? latest);
        }
        throw failure;
      }
      knownDraftVersion.current = record.version;
      pendingWrite.current = undefined;
      if (mounted.current) {
        const checkpoint = localCheckpoint.current;
        if (checkpoint?.id === id) {
          if (sameListingForm(latestEditorForm.current ?? latest, write.form)) {
            forgetForm(id, checkpoint.updatedAt);
          } else {
            rememberForm(latestEditorForm.current ?? latest);
          }
        }
        setActiveDraft(record);
      }
      return record;
    }
    const first = pendingWrite.current ?? {
      version: Math.max(base?.version ?? 0, knownDraftVersion.current),
      form: formForDraftWrite(form, savedMedia),
    };
    // The server can recognize a saved request after a lost response only with its original version and form.
    let record = await send(first, form);
    const checkpoint = localCheckpoint.current;
    const latest =
      checkpoint?.id === id &&
      checkpoint.form.organizationId === form.organizationId
        ? (latestEditorForm.current ?? form)
        : form;
    const next = formForDraftWrite(latest, record.form.externalMedia);
    if (mounted.current && !sameListingForm(first.form, next))
      record = await send({ version: record.version, form: next }, latest);
    if (mounted.current) {
      draftListRequest.current++;
      if (!base) onDraftsChanged?.();
      setConflictId('');
      if (!draftFilters)
        setDrafts((previous) => [
          record,
          ...previous.filter((item) => item.id !== record.id),
        ]);
      setTouched(false);
    }
    return record;
  }
  function handleDraftError(failure: unknown) {
    setAutoSavePaused(true);
    if (failure instanceof ApiError && failure.status === 401) {
      setSessionExpired(true);
      setError(
        'Сессия завершилась. Скопируйте нужные данные перед повторным входом.',
      );
    } else if (failure instanceof ListingDraftLimitError) {
      setError(failure.message);
      void reloadDrafts();
    } else if (
      failure instanceof ApiError &&
      failure.status === 403 &&
      selectedAgency
    ) {
      setAgencyStatus('loading');
      setAgencyRequest((value) => value + 1);
      setError(
        'Проверьте доступ к выбранному агентству перед сохранением черновика.',
      );
    } else if (
      failure instanceof ApiError &&
      (failure.status === 404 || failure.status === 409)
    ) {
      setLocked(false);
      attempt.current = undefined;
      rememberForm(latestEditorForm.current ?? formData, undefined, true);
      setConflictId(pendingDraftId.current);
      setError(
        'Черновик изменился или уже завершён. Проверьте раздел «Черновики». Введённые данные остались в форме.',
      );
      void reloadDrafts();
    } else {
      setError(
        localCheckpoint.current
          ? 'Не удалось сохранить форму в кабинете. Она осталась в этом браузере.'
          : 'Не удалось сохранить форму в кабинете. Введённые данные остались здесь. Повторите сохранение.',
      );
    }
  }
  async function saveIncomplete(asCopy = false, nextStep = step) {
    const advancing = nextStep > step;
    const background =
      !asCopy && advancing ? backgroundDraftSave.current : null;
    if (
      stepAdvancePending.current ||
      (saving.current && !background) ||
      disabled ||
      readOnly ||
      locked ||
      completed ||
      needsAgencyChoice ||
      sessionExpired
    )
      return;
    if (asCopy) {
      const current = localCheckpoint.current;
      const copy = current ? archiveBrowserDraft(current) : null;
      if (current && !copy) {
        setError(
          'Не удалось сохранить отдельную версию в браузере. Текущие правки остались в форме.',
        );
        return;
      }
      pendingDraftId.current = copy?.id ?? crypto.randomUUID();
      knownDraftVersion.current = 0;
      pendingWrite.current = undefined;
      mediaRecovery.current = null;
      setActiveDraft(null);
      setConflictId('');
    }
    let draft = { ...formData, step: nextStep };
    if (!background && !navigator.onLine && rememberForm(draft)) {
      setStep(nextStep);
      if (!advancing && Object.keys(stepIssues[step]!).length) visitStep(step);
      return;
    }
    if (advancing) stepAdvancePending.current = true;
    if (background) rememberForm(formData);
    else saving.current = true;
    setBusy(true);
    onBusyChange?.(true);
    setError('');
    setDraftNotice('');
    try {
      let base = asCopy ? null : activeDraft;
      if (background) {
        const saved = await background;
        const latest = latestEditorForm.current ?? formData;
        if (
          !saved ||
          !mounted.current ||
          !allowed.current ||
          saved.id !== pendingDraftId.current ||
          latest.step !== step ||
          latest.organizationId !== saved.form.organizationId
        )
          return;
        base = saved;
        draft = { ...latest, step: nextStep };
        // The address is durable. Checkpoint the cursor locally and let the
        // normal autosave combine it with the first edits on the next step.
        if (
          step === 1 &&
          nextStep === 2 &&
          addressChecked &&
          !pendingWrite.current &&
          !mediaRecovery.current &&
          !latest.externalMedia &&
          sameListingForm(latest, saved.form) &&
          rememberForm(draft)
        ) {
          setStep(nextStep);
          return;
        }
        if (!navigator.onLine && rememberForm(draft)) {
          setStep(nextStep);
          return;
        }
        saving.current = true;
      }
      await persistDraft(base, draft);
      if (mounted.current) {
        setAutoSavePaused(false);
        void reloadDrafts();
        if (nextStep !== step) setStep(nextStep);
        else {
          // A manual save never blocks an incomplete draft. Wait for the
          // fieldset to be enabled again before focusing its first gap.
          const field = Object.keys(stepIssues[step]!)[0];
          if (field) {
            setAttemptedStep(step);
            focusAfterStep.current = field;
          }
          setDraftNotice(
            'Черновик сохранён в кабинете. Можно продолжить сейчас или вернуться позже.',
          );
        }
      }
    } catch (failure) {
      if (mounted.current) {
        handleDraftError(failure);
        if (
          localCheckpoint.current?.form.step === nextStep &&
          (!(failure instanceof ApiError) || failure.status >= 500)
        )
          setStep(nextStep);
      }
    } finally {
      stepAdvancePending.current = false;
      saving.current = false;
      if (mounted.current) {
        setBusy(false);
        onBusyChange?.(false);
      }
    }
  }
  function markFormChanged() {
    setTouched(true);
    setDraftNotice('');
    setAutoSavePaused(false);
  }
  function clearAddressAutofill() {
    clearHouseAutofill();
    if (addressTransportFields.length) {
      setAttributes((current) => {
        if (!metroAttributeCodes.some((code) => code in current))
          return current;
        const next = { ...current };
        for (const code of metroAttributeCodes) delete next[code];
        return next;
      });
    }
  }
  function clearAddressLookup() {
    enteringFirstLocation.current = null;
    setLocationRevision((previous) => previous + 1);
    addressRequest.current++;
    setAddressLookup(undefined);
    setPointLookup(undefined);
  }
  function clearAddressSuggestion() {
    clearAddressLookup();
    clearAddressAutofill();
    setCoordinateSource('manual');
  }
  function sameHouse(match: AddressSuggestion) {
    return (
      address.trim() === match.formatted.trim() &&
      (!locality.trim() || locality.trim() === match.locality.trim()) &&
      (!match.regionCode || region === match.regionCode)
    );
  }
  function samePoint(point: Pick<AddressSuggestion, 'latitude' | 'longitude'>) {
    return (
      latitude.trim() !== '' &&
      longitude.trim() !== '' &&
      Number(latitude) === point.latitude &&
      Number(longitude) === point.longitude
    );
  }
  function setSelectedAddress(
    match: AddressSuggestion,
    point: Pick<AddressSuggestion, 'latitude' | 'longitude'> = match,
  ) {
    enteringFirstLocation.current = null;
    addressRequest.current++;
    setAddressLookup(undefined);
    setPointLookup(undefined);
    setAddressScope(undefined);
    if (manualLocation.current) manualLocation.current.open = false;
    if (match.regionCode) setRegion(match.regionCode);
    setAddress(match.formatted);
    setLocality(match.locality);
    if (standalone) {
      setDistrict(
        match.district?.trim().slice(0, 100) ||
          (sameHouse(match) ? district : ''),
      );
    }
    setLongitude(String(point.longitude));
    setLatitude(String(point.latitude));
    setCoordinateSource(
      hasOsmAddressCredit(match) ? 'openstreetmap' : 'suggestion',
    );
  }
  function applyLocatedAddress(
    match: AddressSuggestion,
    point: Pick<AddressSuggestion, 'latitude' | 'longitude'> = match,
  ) {
    const changed = !sameHouse(match) || !samePoint(point);
    if (changed) clearAddressAutofill();
    const hints: Record<string, string> = {};
    for (const field of visibleDefinitions) {
      if (!['building_year', 'building_type', 'floors'].includes(field.code))
        continue;
      if (category === 'townhouse' && field.code === 'floors') continue;
      const current = attributes[field.code]?.trim();
      if (current && !(changed && houseAutofill[field.code] === current))
        continue;
      const text = String(match.houseHints?.[field.code] ?? '').trim();
      if (
        !text ||
        text.length > 150 ||
        (field.kind === 'number' && !Number.isFinite(Number(text))) ||
        (field.kind === 'enum' && !field.options.includes(text))
      )
        continue;
      hints[field.code] = text;
    }
    if (Object.keys(hints).length) {
      setAttributes((current) => ({ ...current, ...hints }));
      setHouseAutofill((current) => ({ ...current, ...hints }));
    }
    setSelectedAddress(match, point);
    markFormChanged();
  }
  async function setMapAddress(
    point: Pick<AddressSuggestion, 'latitude' | 'longitude'>,
  ) {
    if (samePoint(point)) clearAddressLookup();
    else clearAddressSuggestion();
    setLatitude(String(point.latitude));
    setLongitude(String(point.longitude));
    markFormChanged();
    // A pin refines the user’s landmark. Never replace it with a neighbouring house.
    if (!coordinatesFromSuggestion && address.trim() && locality.trim()) return;
    setPointLookup('pending');
    const request = ++addressRequest.current;
    try {
      const candidates = await api<AddressSuggestion[]>(
        'v1/geo/reverse-geocode',
        'POST',
        point,
        { requireSession: true },
      );
      if (!mounted.current || request !== addressRequest.current) return;
      const match = candidates.find(({ regionCode }) =>
        regionOptions.some(({ code }) => code === regionCode),
      );
      if (match && (coordinatesFromSuggestion || !address.trim())) {
        applyLocatedAddress(match, point);
      } else if (match && !locality.trim()) {
        setLocality(match.locality);
        if (match.regionCode) setRegion(match.regionCode);
        setPointLookup(undefined);
      } else setPointLookup('missing');
    } catch {
      if (mounted.current && request === addressRequest.current)
        setPointLookup('missing');
    }
  }
  function finishLocationEntry() {
    enteringFirstLocation.current = null;
  }
  function invalidateAddressLookup(field?: 'address' | 'locality') {
    // A pin can precede the first street or city. Preserve it only while
    // typing into that empty field, never when replacing a known location.
    const previous = field === 'address' ? address : locality;
    const firstEntry =
      field &&
      !coordinatesFromSuggestion &&
      (longitude || latitude) &&
      (!previous.trim() || enteringFirstLocation.current === field);
    clearAddressSuggestion();
    setDistrict('');
    if (firstEntry) {
      enteringFirstLocation.current = field;
      return;
    }
    setLongitude('');
    setLatitude('');
  }
  const scopedAddressLookup = !standalone || Boolean(addressScope);
  const addressQuery = scopedAddressLookup
    ? [
        regionOptions.find(({ code }) => code === region)?.name,
        locality.trim(),
        address.trim(),
      ]
        .filter(Boolean)
        .join(', ')
    : address.trim();
  const currentLookup =
    !privateField && addressLookup?.query === addressQuery
      ? addressLookup
      : undefined;
  const creditedSuggestion =
    currentLookup?.suggestions?.find(hasOsmAddressCredit);
  const mixedAddressSources =
    creditedSuggestion &&
    currentLookup?.suggestions?.some((match) => !hasOsmAddressCredit(match));
  const addressCredit =
    creditedSuggestion?.source === 'nominatim'
      ? osmAddressCredit
      : (creditedSuggestion ??
        (coordinateSource === 'openstreetmap' ? osmAddressCredit : undefined));
  async function lookupAddress(explicit = false) {
    if (privateField) {
      if (explicit) {
        setAddressChecked(true);
        focusField(privateField);
      }
      return;
    }
    if (
      currentLookup?.pending ||
      address.trim().length < 3 ||
      addressQuery.length > 300
    )
      return;
    const request = ++addressRequest.current;
    setAddressLookup({ query: addressQuery, pending: true });
    const lookupLocally = () =>
      api<AddressSuggestion[]>(
        'v1/geo/geocode?' +
          new URLSearchParams({
            q: addressQuery,
            address: address.trim(),
            ...(scopedAddressLookup && {
              locality: locality.trim(),
              ...(region && { regionCode: region }),
            }),
          }),
      );
    try {
      let matches: AddressSuggestion[];
      let message: string | undefined;
      if (standalone && explicit) {
        const result = await api<{
          candidates: AddressSuggestion[];
          status: 'ok' | 'busy' | 'unavailable' | 'invalid';
        }>(
          'v1/geo/nominatim',
          'POST',
          { q: addressQuery },
          { requireSession: true },
        );
        if (!mounted.current || request !== addressRequest.current) return;
        if (result.status === 'invalid') {
          matches = [];
          message =
            'Укажите адрес дома без номера квартиры, офиса или телефона.';
        } else if (result.status === 'ok') {
          matches = result.candidates;
        } else {
          matches = await lookupLocally();
          message =
            'Поиск OpenStreetMap временно недоступен. Показаны локальные подсказки, если они есть.';
        }
      } else matches = await lookupLocally();
      if (!mounted.current || request !== addressRequest.current) return;
      const suggestions = matches.filter(
        (match) =>
          !match.regionCode ||
          (scopedAddressLookup
            ? match.regionCode === region
            : regionOptions.some(({ code }) => code === match.regionCode)),
      );
      const normal = (text: string) =>
        text
          .toLocaleLowerCase('ru')
          .replaceAll('ё', 'е')
          .replace(/[^а-яa-z0-9]+/gu, ' ')
          .trim();
      const exact = suggestions.filter(
        (m) =>
          (m.exactHouse ?? normal(m.formatted) === normal(address)) &&
          (!locality.trim() || normal(m.locality) === normal(locality)) &&
          ((!scopedAddressLookup && !locality.trim()) ||
            !region ||
            region === m.regionCode),
      );
      if (
        (explicit || addressScope !== 'city-cleared') &&
        (!explicit || exact[0]?.source === 'nominatim') &&
        !longitude &&
        !latitude &&
        exact.length === 1 &&
        exact[0] &&
        /\d/.test(address)
      ) {
        applyLocatedAddress(exact[0]);
        return;
      }
      setAddressLookup({
        query: addressQuery,
        pending: false,
        suggestions,
        ...(message
          ? { message }
          : !suggestions.length
            ? {
                message:
                  'Адрес не найден. Уточните его или отметьте дом на карте.',
              }
            : {}),
      });
    } catch {
      if (mounted.current && request === addressRequest.current)
        setAddressLookup({
          query: addressQuery,
          pending: false,
          message: 'Поиск адресов недоступен. Адрес можно уточнить вручную.',
        });
    }
  }
  const lookupWhileTyping = useEffectEvent(() => void lookupAddress());
  useEffect(() => {
    if (
      step !== 1 ||
      privateField ||
      address.trim().length < 4 ||
      addressQuery.length > 300 ||
      currentLookup ||
      longitude ||
      latitude ||
      coordinatesFromSuggestion ||
      busy ||
      disabled ||
      completed
    )
      return;
    const timer = setTimeout(
      lookupWhileTyping,
      address.trim().length >= 7 ? 300 : 650,
    );
    return () => clearTimeout(timer);
  }, [
    step,
    address,
    addressQuery,
    privateField,
    currentLookup,
    longitude,
    latitude,
    coordinatesFromSuggestion,
    busy,
    disabled,
    completed,
  ]);
  useEffect(() => {
    let active = true;
    mounted.current = true;
    const requests = definitionRequest;
    const formRequests = draftListRequest;
    function loadCategories() {
      void api<Category[]>('v1/categories')
        .then((value) => {
          if (active) setCategories(value);
        })
        .catch(() => {
          if (active)
            setError('Не удалось загрузить категории. Обновите страницу.');
        });
    }
    loadCategories();
    window.addEventListener('online', loadCategories);
    return () => {
      active = false;
      mounted.current = false;
      requests.current++;
      formRequests.current++;
      window.removeEventListener('online', loadCategories);
    };
  }, []);
  useEffect(() => {
    void reloadDrafts();
  }, [reloadDrafts, draftRevision]);
  async function chooseCategory(
    value: string,
    initialAttributes: Record<string, string> = {},
  ) {
    const request = ++definitionRequest.current;
    setCategory(value);
    setAttributes(initialAttributes);
    setDefinitions(null);
    setDefinitionsFailed(false);
    setError('');
    if (!value) return;
    try {
      const result = await api<Attribute[]>(
        `v1/categories/${value}/attributes`,
      );
      if (request === definitionRequest.current) setDefinitions(result);
    } catch {
      if (request === definitionRequest.current) {
        setDefinitionsFailed(true);
        setError(
          'Не удалось загрузить характеристики. Выберите категорию ещё раз.',
        );
      }
    }
  }
  function choosePropertyType(value: string) {
    if (!isListingScenario(deal, value)) return;
    setChoosingCategory(false);
    setChoosingApartment(false);
    if (value === category) return;
    markFormChanged();
    clearHouseAutofill();
    setRecoveringOffer(false);
    setPrice('');
    setTitle('');
    setTerms((current) => cleanListingTerms(deal, value, current));
    void chooseCategory(value);
  }
  function chooseDeal(value: string) {
    setRestoredDealOnly(false);
    setChoosingDeal(false);
    setChoosingRentTerm(false);
    if (value === deal) return;
    markFormChanged();
    clearHouseAutofill();
    setRecoveringOffer(false);
    setPrice('');
    setTitle('');
    setDeal(value);
    setTerms({});
    setChoosingCategory(false);
    setChoosingApartment(false);
    if (category) void chooseCategory('');
  }
  const choiceIssues: FieldIssues = {};
  if (!selectedDeal) choiceIssues.deal = 'Выберите сделку.';
  if (!selectedCategory) choiceIssues.category = 'Выберите тип недвижимости.';
  else if (!definitions)
    choiceIssues.category = definitionsFailed
      ? 'Повторите загрузку характеристик.'
      : 'Загружаем характеристики…';
  if (needsAgencyChoice)
    choiceIssues.organizationId =
      'Выберите, от чьего имени разместить объявление.';
  if (
    commercialTypeField?.required &&
    !commercialTypeField.options.includes(
      attributes.commercial_property_type ?? '',
    )
  )
    choiceIssues.commercial_property_type =
      'Выберите тип коммерческого объекта.';
  const objectIssues = attributeIssues(
    objectFields,
    attributes,
    isCommercialLand,
  );
  if (!definitions)
    objectIssues.category = 'Сначала выберите тип недвижимости.';
  const privateIssue: FieldIssues = privateField
    ? { [privateField]: privateAddressHint }
    : {};
  const addressIssues: FieldIssues = {
    ...privateIssue,
    ...locationIssues(address, locality),
  };
  if (!regionName) addressIssues.region = 'Выберите регион.';
  Object.assign(
    addressIssues,
    attributeIssues(addressTransportFields, attributes, false),
  );
  for (const { code, kind } of addressTransportFields) {
    const entered = attributes[code]?.trim();
    const minutes = Number(entered);
    if (
      kind === 'number' &&
      entered &&
      !addressIssues[code] &&
      (!Number.isInteger(minutes) || minutes < 1)
    )
      addressIssues[code] = 'Укажите целое число минут от 1.';
  }
  const listingPrice = Number(price);
  const offerFieldIssues = offerIssues(title, listingPrice);
  const offerTermsIssues = termsIssues(
    deal,
    terms,
    externalMedia,
    false,
    category,
  );
  // Keep the offer screen reachable when repairing a draft saved before the
  // eight-step flow. A fresh listing always goes straight from details to media.
  const deferOffer =
    stagedFlow &&
    step !== 3 &&
    !recoveringOffer &&
    !(title && offerFieldIssues.title) &&
    !(price && offerFieldIssues.price) &&
    Object.keys(offerTermsIssues).length === 0;
  const finalFormStep = deferOffer ? 2 : steps.length - 1;
  const stepIssues = [
    choiceIssues,
    addressIssues,
    objectIssues,
    { ...offerFieldIssues, ...offerTermsIssues },
  ];
  const activeIssues: FieldIssues =
    attemptedStep === step
      ? stepIssues[step]!
      : step === 1 && addressChecked
        ? privateIssue
        : {};
  const firstIssue = Object.values(activeIssues)[0];
  const stepError = error || (firstIssue !== privateAddressHint && firstIssue);
  const firstStepHint =
    step === 0 && !locked && !sessionExpired
      ? Object.values(choiceIssues)[0]
      : undefined;
  const canAdvanceWhileSaving = !locked;
  const advanceDisabled =
    busy ||
    (autoSaving && !canAdvanceWhileSaving) ||
    (Boolean(category) && !definitions) ||
    disabled ||
    sessionExpired ||
    (!locked && (needsAgencyChoice || (step === 0 && Boolean(firstStepHint))));
  function fieldAttrs(name: string) {
    return {
      name,
      'aria-invalid': activeIssues[name] ? (true as const) : undefined,
      'aria-describedby': activeIssues[name] ? hintId + '-' + name : undefined,
    };
  }
  function fieldHint(name: string) {
    return (
      activeIssues[name] && (
        <small
          id={hintId + '-' + name}
          className={styles.help}
          role={activeIssues[name] === privateAddressHint ? 'alert' : undefined}
        >
          {activeIssues[name]}
        </small>
      )
    );
  }
  function changePropertyField(code: string, value: string) {
    // Clicks on a stepper and a paired paste do not dispatch a form change.
    markFormChanged();
    setAttributes((current) =>
      cleanListingAttributes(deal, category, { ...current, [code]: value }),
    );
    setHouseAutofill((current) => {
      if (!Object.hasOwn(current, code)) return current;
      const remaining = { ...current };
      delete remaining[code];
      return remaining;
    });
  }
  function visitStep(next: number) {
    if (stepAdvancePending.current) return;
    const field = Object.keys(stepIssues[next]!)[0];
    if (field) setAttemptedStep(next);
    setError('');
    if (next === step) focusField(field);
    else {
      focusAfterStep.current = field;
      setStep(next);
    }
  }
  function visitCreationStep(next: number) {
    if (busy || disabled || locked || sessionExpired) return;
    if (next <= 2) {
      setChoosingDeal(next === 1);
      setChoosingRentTerm(false);
    }
    visitStep(Math.max(0, next - 2));
  }
  async function save(event: FormEvent) {
    event.preventDefault();
    if (
      stepAdvancePending.current ||
      (saving.current &&
        !(canAdvanceWhileSaving && backgroundDraftSave.current)) ||
      disabled ||
      completed ||
      sessionExpired
    )
      return;
    if (
      step === 0 &&
      (showDealOptions || showCategoryOptions || showApartmentTypes)
    )
      return;
    if (!locked) {
      const invalid =
        step === finalFormStep
          ? stepIssues
              .slice(0, finalFormStep + 1)
              .findIndex((issues) => Object.keys(issues).length > 0)
          : Object.keys(stepIssues[step]!).length > 0
            ? step
            : -1;
      if (invalid !== -1) {
        visitStep(invalid);
        return;
      }
      if (!form.current?.reportValidity()) return;
      if (step < finalFormStep) {
        await saveIncomplete(false, step + 1);
        return;
      }
    }
    if (!definitions) return;
    if (!attempt.current) {
      const values: Record<string, string | number | boolean> = {};
      for (const field of visibleDefinitions) {
        const value = attributes[field.code] ?? '';
        if (!value.trim()) continue;
        values[field.code] =
          field.kind === 'number'
            ? Number(value)
            : field.kind === 'boolean'
              ? value === 'true'
              : value;
      }
      const listingTitle = title.trim();
      attempt.current = {
        property: {
          category,
          ...(selectedAgency ? { organizationId: selectedAgency.id } : {}),
          address: {
            formatted: address.trim(),
            locality: locality.trim(),
            ...(district.trim() && { district: district.trim() }),
            regionCode: region,
            ...(listingPoint ?? {}),
          },
          attributes: cleanListingAttributes(deal, category, values),
        },
        listing: {
          dealType: deal,
          ...(listingTitle ? { title: listingTitle } : {}),
          ...(!deferOffer || price ? { price: listingPrice } : {}),
          ...(Object.keys(externalMedia).length > 0 && {
            externalMedia: mediaChanges(externalMedia),
          }),
          ...(Object.keys(formData.terms).length
            ? {
                terms: Object.fromEntries(
                  Object.entries(formData.terms).sort(([a], [b]) =>
                    a.localeCompare(b),
                  ),
                ),
              }
            : {}),
        },
      };
      setLocked(true);
    }
    saving.current = true;
    onBusyChange?.(true);
    setBusy(true);
    setError('');
    try {
      const current = attempt.current;
      if (!current.draft) {
        try {
          // A background PUT may start between pointer-down and submit. Keep
          // this transition pending, and use the version it acknowledges.
          const background = backgroundDraftSave.current;
          let base = activeDraft;
          if (background) {
            stepAdvancePending.current = true;
            const saved = await background;
            if (
              !saved ||
              !mounted.current ||
              !allowed.current ||
              saved.id !== pendingDraftId.current ||
              saved.form.organizationId !== formData.organizationId
            ) {
              attempt.current = undefined;
              if (mounted.current) setLocked(false);
              return;
            }
            saving.current = true;
            base = saved;
          }
          // Only the acknowledgement awaited by this click can replace its PUT.
          // Edits, unresolved writes and recovery still use the normal save path.
          const confirmed =
            background &&
            base &&
            base.id === pendingDraftId.current &&
            base.version > 0 &&
            base.version === knownDraftVersion.current &&
            !pendingWrite.current &&
            !mediaRecovery.current &&
            !draftConflict &&
            !autoSavePaused &&
            sameListingForm(base.form, formData);
          const { id, version } =
            base && confirmed ? base : await persistDraft(base);
          current.draft = { id, version };
        } catch (failure) {
          if (mounted.current) {
            attempt.current = undefined;
            setLocked(false);
            handleDraftError(failure);
          }
          return;
        }
      }
      if (!mounted.current) return;
      if (!allowed.current) {
        void reloadDrafts();
        return;
      }
      const { draft } = current;
      const listing = await api<{ id: string }>(
        'v1/listings',
        'POST',
        {
          ...current.listing,
          property: current.property,
          formDraft: draft,
          ...(accountUserId && { accountUserId }),
        },
        { idempotencyKey: `draft-listing-${draft.id}-${draft.version}` },
      );
      recordStatisticsGoal('listing_created');
      if (mounted.current) {
        setDrafts((previous) => previous.filter(({ id }) => id !== draft.id));
        setActiveDraft(null);
        forgetForm(draft.id);
        pendingDraftId.current = '';
        setDraftNotice('');
        setCompleted(true);
        onDraftsChanged?.();
        void reloadDrafts();
        onCreated(listing.id);
      }
    } catch (error) {
      if (!mounted.current) return;
      if (error instanceof PublicationQuotaError) {
        // This denial did not consume the saved form or its version.
        attempt.current = undefined;
        setLocked(false);
        setError(error);
        onQuotaDenied?.();
        return;
      }
      if (error instanceof ApiError && [404, 409].includes(error.status)) {
        handleDraftError(error);
        return;
      }
      if (error instanceof ApiError && error.status === 401) {
        setSessionExpired(true);
        setError(
          'Сессия завершилась. Войдите снова и откройте сохранённый черновик в кабинете.',
        );
        return;
      }
      void reloadDrafts();
      if (selectedAgency && error instanceof ApiError && error.status === 403) {
        attempt.current = undefined;
        setLocked(false);
        setAgencyStatus('loading');
        setAgencyRequest((value) => value + 1);
        setStep(0);
        setError(
          'Не удалось подать объявление от выбранного агентства. Проверьте доступ или выберите другое. Введённые данные сохранены в форме.',
        );
      } else if (
        error instanceof ApiError &&
        [400, 422].includes(error.status)
      ) {
        attempt.current = undefined;
        setLocked(false);
        setError(
          'Не удалось создать объявление с этими данными. Проверьте заполненные поля и попробуйте снова. Черновик сохранён в кабинете.',
        );
      } else {
        setError(
          'Не удалось перейти к фотографиям. Нажмите «Повторить сохранение» или заново откройте «Мои объявления», чтобы найти черновик.',
        );
      }
    } finally {
      stepAdvancePending.current = false;
      saving.current = false;
      if (mounted.current) {
        setBusy(false);
        onBusyChange?.(false);
      }
    }
  }
  function reset() {
    if (stepAdvancePending.current || saving.current || disabled) return;
    resetFields();
  }
  function resetFields() {
    detachBrowserDraft();
    pendingWrite.current = undefined;
    knownDraftVersion.current = 0;
    setAutoSavePaused(false);
    setAttemptedStep(null);
    setAddressChecked(false);
    attempt.current = undefined;
    setLocked(false);
    setSessionExpired(false);
    setCompleted(false);
    setActiveDraft(null);
    setConflictId('');
    pendingDraftId.current = '';
    setTouched(false);
    setDraftNotice('');
    setStep(0);
    setRecoveringOffer(false);
    setError('');
    void chooseCategory('');
    setDeal('');
    setRestoredDealOnly(false);
    setChoosingDeal(false);
    setChoosingRentTerm(false);
    setChoosingCategory(false);
    setChoosingApartment(false);
    setRegion(
      regionOptions.find(({ code }) => code === 'moscow')?.code ??
        regionOptions[0]!.code,
    );
    setAddress('');
    invalidateAddressLookup();
    setAddressScope(undefined);
    setLocality('');
    setLongitude('');
    setLatitude('');
    setTitle('');
    setPrice('');
    setTerms({});
    setExternalMedia({});
    setOrganizationId(initialAgencyId);
    setRestoredPersonalDraft(false);
  }
  function mayLeaveForm() {
    return (
      !hasUnsavedChanges ||
      (locallySaved &&
        !locallySaved.mediaOmitted &&
        sameListingForm(formData, locallySaved.form)) ||
      window.confirm(
        'В форме есть несохранённые изменения. Перейти без их сохранения?',
      )
    );
  }
  async function runDraftAction(action: () => Promise<void>, failure: string) {
    saving.current = true;
    setBusy(true);
    onBusyChange?.(true);
    setDraftListMessage('');
    try {
      await action();
    } catch (err) {
      if (mounted.current) {
        if (err instanceof ApiError && [404, 409].includes(err.status)) {
          setDraftListMessage(
            'Черновик изменился или уже завершён. Проверьте актуальный список.',
          );
          await reloadDrafts();
        } else {
          setDraftListMessage(failure);
        }
      }
    } finally {
      saving.current = false;
      if (mounted.current) {
        setBusy(false);
        onBusyChange?.(false);
      }
    }
  }
  function detachBrowserDraft() {
    localCheckpoint.current = null;
    latestEditorForm.current = null;
    mediaRecovery.current = null;
    setLocallySaved(null);
    setMediaNeedsInput(false);
  }
  function chooseOrganization(next: string) {
    if (stepAdvancePending.current || saving.current) return;
    if (
      localCheckpoint.current &&
      localCheckpoint.current.form.organizationId !== next
    ) {
      detachBrowserDraft();
      pendingDraftId.current = '';
      knownDraftVersion.current = 0;
      pendingWrite.current = undefined;
      setActiveDraft(null);
      setConflictId('');
    }
    setOrganizationId(next);
  }
  function archiveBrowserDraft(draft: LocalListingDraft) {
    if (!accountUserId) return null;
    const copy: LocalListingDraft = {
      id: crypto.randomUUID(),
      version: 0,
      updatedAt: draftTimestamp(),
      form: draft.form,
      ...(draft.mediaOmitted && { mediaOmitted: true }),
    };
    if (!saveLocalListingDraft(accountUserId, copy)) return null;
    forgetForm(draft.id, draft.updatedAt);
    return copy;
  }
  function canRecoverBrowserDraft(draft: LocalListingDraft) {
    const organization = draft.form.organizationId;
    return (
      !readOnly &&
      (!organization
        ? !requiresAgency
        : canRepresentAgency &&
          agencyStatus === 'ready' &&
          agencies.some(({ id }) => id === organization))
    );
  }
  function browserDraftFor(summary: ListingDraftSummary) {
    return summary.locallySaved
      ? recoverableDrafts.find(
          (draft) =>
            (draft.conflict ? 'browser-' + draft.id : draft.id) ===
              summary.id && canRecoverBrowserDraft(draft),
        )
      : undefined;
  }
  function showComposer() {
    if (composer.current) {
      composer.current.open = true;
      composer.current.scrollIntoView?.({ block: 'start' });
    } else {
      form.current?.scrollIntoView?.({ block: 'start' });
    }
    focusField();
  }
  function restoreBrowserDraft(saved: LocalListingDraft) {
    localCheckpoint.current = saved;
    latestEditorForm.current = saved.form;
    pendingWrite.current = saved.inFlight;
    mediaRecovery.current =
      saved.unconfirmedMediaWrite ||
      (saved.mediaOmitted && saved.version > 0 && !saved.inFlight)
        ? saved
        : null;
    setLocallySaved(saved);
    setMediaNeedsInput(Boolean(saved.mediaOmitted));
    restoreForm(saved, true);
    setConflictId(saved.conflict ? saved.id : '');
  }
  function resumeDraft(summary: ListingDraftSummary) {
    if (
      stepAdvancePending.current ||
      saving.current ||
      disabled ||
      (locked && !completed)
    )
      return;
    const browser = browserDraftFor(summary);
    if (browser) {
      if (browser.id !== localCheckpoint.current?.id) {
        if (!mayLeaveForm()) return;
        restoreBrowserDraft(browser);
      }
      showComposer();
      return;
    }
    if (!summary.locallySaved) openServerDraft(summary);
  }
  function openServerDraft(
    summary: Pick<ListingDraftSummary, 'id' | 'updated_at'>,
    localDrafts = recoverableDrafts,
  ) {
    if (
      stepAdvancePending.current ||
      saving.current ||
      disabled ||
      (locked && !completed) ||
      !mayLeaveForm()
    )
      return;
    return runDraftAction(async () => {
      const record = await api<AccountListingDraft>(
        'v1/account/listing-drafts/' + summary.id,
      );
      if (mounted.current) {
        const conflicting = localDrafts.find(
          (draft) =>
            draft.id === summary.id &&
            draft.conflict &&
            canRecoverBrowserDraft(draft),
        );
        if (conflicting && !archiveBrowserDraft(conflicting)) {
          setDraftListMessage(
            'Не удалось сохранить правки отдельным черновиком в браузере. Версия из кабинета ещё не открыта.',
          );
          return;
        }
        detachBrowserDraft();
        showComposer();
        restoreForm(
          record.updated_at || !summary.updated_at
            ? record
            : { ...record, updated_at: summary.updated_at },
        );
      }
    }, 'Не удалось открыть черновик. Повторите попытку.');
  }
  function removeDraft(summary: ListingDraftSummary, name: string) {
    if (
      stepAdvancePending.current ||
      saving.current ||
      disabled ||
      (locked && !completed)
    )
      return;
    const warns =
      activeDraft?.id === summary.id &&
      !sameListingForm(formData, activeDraft.form)
        ? ' Несохранённые изменения этой формы также будут удалены.'
        : '';
    if (!window.confirm('Удалить черновик «' + name + '»?' + warns)) return;
    const pending = browserDraftFor(summary);
    if (
      pending &&
      (pending.conflict ||
        (summary.version === 0 &&
          !pending.inFlight &&
          !pending.unconfirmedMediaWrite))
    ) {
      forgetForm(pending.id);
      if (pendingDraftId.current === pending.id) resetFields();
      setDraftListMessage('Черновик удалён.');
      return;
    }
    void runDraftAction(async () => {
      const path = 'v1/account/listing-drafts/' + summary.id;
      try {
        let version = summary.version;
        if (pending?.inFlight || pending?.unconfirmedMediaWrite) {
          const current = await api<AccountListingDraft>(path);
          if (
            current.version !== version &&
            (current.version !== version + 1 ||
              !pending.inFlight ||
              !sameListingForm(current.form, pending.inFlight.form))
          )
            throw new ApiError('Черновик изменился.', 409);
          version = current.version;
        }
        await api(path, 'DELETE', { version });
      } catch (failure) {
        if (!(
          pending?.version === 0 &&
          failure instanceof ApiError &&
          failure.status === 404
        ))
          throw failure;
      }
      if (!mounted.current) return;
      if (pending) forgetForm(pending.id);
      if (pendingDraftId.current === summary.id) resetFields();
      setDraftListMessage('Черновик удалён.');
      onDraftsChanged?.();
      await reloadDrafts();
    }, 'Не удалось удалить черновик. Обновите список и повторите попытку.');
  }
  function restoreForm(record: AccountListingDraft, fromBrowser = false) {
    const saved = record.form;
    attempt.current = undefined;
    setLocked(false);
    setCompleted(false);
    setSessionExpired(false);
    setDraftNotice('');
    setAttemptedStep(null);
    setAddressChecked(false);
    setActiveDraft(fromBrowser ? null : record);
    setConflictId('');
    pendingDraftId.current = record.id;
    knownDraftVersion.current = record.version;
    if (!fromBrowser) pendingWrite.current = undefined;
    setAutoSavePaused(false);
    setTouched(fromBrowser);
    invalidateAddressLookup();
    const savedDeal = deals.find(({ code }) => code === saved.deal)?.code ?? '';
    const supported = isListingScenario(savedDeal, saved.category);
    void chooseCategory(
      saved.category,
      supported
        ? cleanListingAttributes(savedDeal, saved.category, saved.attributes)
        : saved.attributes,
    );
    setDeal(savedDeal);
    setRestoredDealOnly(fromBrowser && !saved.category && !!savedDeal);
    setChoosingDeal(false);
    setChoosingRentTerm(false);
    setChoosingCategory(false);
    setChoosingApartment(false);
    setOrganizationId(saved.organizationId);
    setRestoredPersonalDraft(!saved.organizationId);
    setRegion(saved.region);
    setAddress(saved.address);
    setLocality(saved.locality);
    setDistrict(saved.district ?? '');
    setAddressScope(saved.addressScope);
    setLongitude(saved.longitude);
    setLatitude(saved.latitude);
    setCoordinateSource(
      saved.coordinatesFromSuggestion !== true
        ? 'manual'
        : saved.addressSource === 'openstreetmap'
          ? 'openstreetmap'
          : 'suggestion',
    );
    setHouseAutofill(saved.houseAutofill ?? {});
    setPrice(saved.price);
    setTitle(saved.title);
    setTerms(
      supported
        ? cleanListingTerms(savedDeal, saved.category, saved.terms)
        : saved.terms,
    );
    setExternalMedia(saved.externalMedia ?? {});
    setRecoveringOffer(supported && saved.step === 3);
    const restoredStep = supported ? saved.step : 0;
    setStep(restoredStep);
    if (step === restoredStep) focusField();
  }
  const restoreLocalDraft = useEffectEvent(() => {
    if (!accountUserId || readOnly || inspectedLocalDraft.current) return;
    const records = readLocalListingDrafts(accountUserId);
    if (
      (Boolean(initialDraftId) ||
        records.some((draft) => draft.form.organizationId)) &&
      canRepresentAgency &&
      agencyStatus === 'loading'
    )
      return;
    inspectedLocalDraft.current = true;
    setRecoverableDrafts(records);
    if (hideComposer) return;
    if (initialDraftId) {
      const local = records.find(
        (draft) =>
          (draft.conflict ? 'browser-' + draft.id : draft.id) ===
            initialDraftId && canRecoverBrowserDraft(draft),
      );
      if (local) {
        restoreBrowserDraft(local);
      } else if (initialDraftId.startsWith('browser-')) {
        setDraftListMessage(
          'Черновик недоступен в этом браузере. Проверьте раздел «Мои объявления».',
        );
      } else {
        void Promise.resolve(
          openServerDraft({ id: initialDraftId }, records),
        ).finally(() => {
          if (mounted.current) setDraftOpening(false);
        });
        return;
      }
      setDraftOpening(false);
      return;
    }
    const saved = records.find(
      (draft) =>
        canRecoverBrowserDraft(draft) &&
        (!initialAgencyId || draft.form.organizationId === initialAgencyId),
    );
    if (saved && !touched) restoreBrowserDraft(saved);
  });
  useEffect(() => {
    let active = true;
    queueMicrotask(() => {
      if (active) restoreLocalDraft();
    });
    return () => {
      active = false;
    };
  }, [
    accountUserId,
    readOnly,
    agencyStatus,
    initialAgencyId,
    initialDraftId,
    hideComposer,
  ]);

  const saveInBackground = useEffectEvent(async (reconnected = false) => {
    if (reconnected && canRepresentAgency && agencyStatus === 'error') {
      setAgencyStatus('loading');
      setAgencyRequest((value) => value + 1);
    }
    if (hideComposer || draftOpening) return;
    if (reconnected && definitionsFailed && category)
      void chooseCategory(category, attributes);
    if (
      !accountUserId ||
      disabled ||
      readOnly ||
      locked ||
      completed ||
      sessionExpired ||
      draftConflict ||
      (autoSavePaused && !reconnected) ||
      !navigator.onLine ||
      stepAdvancePending.current ||
      saving.current ||
      !category ||
      needsAgencyChoice ||
      !hasUnsavedChanges ||
      (activeDraft &&
        sameListingForm(
          formForDraftWrite(formData, activeDraft.form.externalMedia),
          activeDraft.form,
        ))
    )
      return;
    saving.current = true;
    setAutoSaving(true);
    const write = persistDraft()
      .then((saved) => {
        if (mounted.current) {
          setAutoSavePaused(false);
          setError('');
        }
        return saved;
      })
      .catch((failure) => {
        if (mounted.current) handleDraftError(failure);
        return null;
      })
      .finally(() => {
        backgroundDraftSave.current = null;
        saving.current = false;
        if (mounted.current) setAutoSaving(false);
      });
    backgroundDraftSave.current = write;
    await write;
  });
  const writeLocalDraft = useEffectEvent(() => {
    // The pending transition owns the checkpoint until its target step is saved.
    if (stepAdvancePending.current) return false;
    if (hasUnsavedChanges && !completed) return rememberForm(formData);
    if (
      !pendingWrite.current &&
      !saving.current &&
      activeDraft?.id === localCheckpoint.current?.id
    )
      forgetForm(activeDraft?.id ?? '');
    return false;
  });
  const localFormSignature = JSON.stringify(formData);
  useEffect(() => {
    if (!accountUserId || hideComposer || draftOpening) return;
    writeLocalDraft();
    if (!hasUnsavedChanges || autoSavePaused || autoSaving) return;
    const timer = window.setTimeout(() => void saveInBackground(), 700);
    return () => window.clearTimeout(timer);
  }, [
    accountUserId,
    localFormSignature,
    hasUnsavedChanges,
    autoSavePaused,
    autoSaving,
    disabled,
    readOnly,
    hideComposer,
    draftOpening,
  ]);
  useEffect(() => {
    if (!accountUserId) return;
    const reconnect = () => void saveInBackground(true);
    window.addEventListener('online', reconnect);
    return () => window.removeEventListener('online', reconnect);
  }, [accountUserId]);

  const filters = new URLSearchParams(draftFilters);
  const pendingQuery = filters.get('q')?.toLowerCase();
  const pendingDeal = filters.get('deal');
  const pendingCategory = filters.get('category');
  const localSummaries: ListingDraftSummary[] = recoverableDrafts
    .filter(
      ({ form, id, ...draft }) =>
        canRecoverBrowserDraft({ ...draft, form, id }) &&
        (!filters.has('status') || filters.get('status') === 'draft') &&
        (!pendingCategory || pendingCategory === form.category) &&
        (!pendingDeal ||
          (pendingDeal === 'sale'
            ? form.deal === 'sale'
            : form.deal.endsWith('_rent'))) &&
        (!pendingQuery ||
          [
            id,
            form.title,
            form.address,
            form.locality,
            form.attributes.metro,
          ].some((value) => value?.toLowerCase().includes(pendingQuery))),
    )
    .map((draft) => ({
      id: draft.conflict ? 'browser-' + draft.id : draft.id,
      version: draft.version,
      updated_at: new Date(draft.updatedAt).toISOString(),
      form: draft.form,
      locallySaved: true,
    }));
  const visibleDrafts = draftFilters === loadedDraftFilters ? drafts : [];
  const draftResults: ListingDraftResults = {
    drafts: [
      ...localSummaries,
      ...visibleDrafts.filter(
        ({ id }) => !localSummaries.some((draft) => draft.id === id),
      ),
    ],
    categories,
    steps,
    loading: draftListLoading || draftFilters !== loadedDraftFilters,
    failed: draftFilters === loadedDraftFilters && draftListFailed,
    disabled:
      disabled ||
      busy ||
      autoSaving ||
      sessionExpired ||
      (locked && !completed),
    more: draftFilters === loadedDraftFilters && Boolean(draftCursor),
    message: draftListMessage,
    onResume: resumeDraft,
    onRemove: removeDraft,
    onMore: loadMoreDrafts,
    onRetry: reloadDrafts,
  };
  const organizationsLabel = isDeveloper ? 'организации' : 'агентства';
  const agencyLoadFeedback =
    agencyStatus === 'loading' ? (
      <p role="status">Загружаем {organizationsLabel}…</p>
    ) : agencyStatus === 'error' ? (
      <>
        <p role="alert">Не удалось загрузить {organizationsLabel}.</p>
        <button
          type="button"
          disabled={busy || disabled || sessionExpired}
          onClick={() => {
            setAgencyStatus('loading');
            setAgencyRequest((value) => value + 1);
          }}
        >
          {isDeveloper
            ? 'Повторить загрузку организаций'
            : 'Повторить загрузку агентств'}
        </button>
      </>
    ) : null;
  const useCreationLayout = standalone && !completed;
  const showDistrict =
    Boolean(district) || (useCreationLayout && address.trim().length >= 3);
  const districtField = showDistrict && (
    <>
      <label className={wizardStyles.district}>
        Район
        <input
          {...fieldAttrs('district')}
          autoComplete="off"
          maxLength={100}
          placeholder="Уточните при необходимости"
          value={district}
          onChange={(event) => setDistrict(event.target.value)}
        />
      </label>
      {fieldHint('district')}
    </>
  );
  const manualAnswers = [
    region,
    locality,
    longitude,
    latitude,
    ...(showDistrict ? [district] : []),
  ];
  const filledManual = manualAnswers.filter((value) => value.trim()).length;
  const locationFields = (
    <>
      <div>
        <label>
          Регион
          <select
            {...fieldAttrs('region')}
            value={region}
            onChange={(event) => {
              invalidateAddressLookup();
              setAddressScope(
                addressScope === 'city-cleared' ? addressScope : 'manual',
              );
              setRegion(event.target.value);
            }}
          >
            {regionOptions.map(({ code, name }) => (
              <option key={code} value={code}>
                {name}
              </option>
            ))}
          </select>
        </label>
        {fieldHint('region')}
      </div>
      <div>
        <label>
          Населённый пункт
          <input
            required
            maxLength={100}
            {...fieldAttrs('locality')}
            value={locality}
            onBlur={finishLocationEntry}
            onChange={(event) => {
              invalidateAddressLookup('locality');
              setAddressScope(
                event.target.value.trim() ? 'manual' : 'city-cleared',
              );
              setLocality(event.target.value);
            }}
          />
        </label>
        {fieldHint('locality')}
      </div>
    </>
  );
  const coordinateInputs = (
    <>
      <div>
        <label>
          Долгота (необязательно)
          <input
            aria-label="Долгота"
            type="text"
            inputMode="decimal"
            {...fieldAttrs('longitude')}
            value={longitude}
            onChange={(event) => {
              clearAddressSuggestion();
              setLongitude(event.target.value.replace(',', '.'));
            }}
          />
        </label>
        {fieldHint('longitude')}
      </div>
      <div>
        <label>
          Широта (необязательно)
          <input
            aria-label="Широта"
            type="text"
            inputMode="decimal"
            {...fieldAttrs('latitude')}
            value={latitude}
            onChange={(event) => {
              clearAddressSuggestion();
              setLatitude(event.target.value.replace(',', '.'));
            }}
          />
        </label>
        {fieldHint('latitude')}
      </div>
    </>
  );
  const propertyStep = useCreationLayout && step === 2;
  const stepNavigation = (
    <div
      className={wizardStyles.navigation}
      data-property-navigation={propertyStep || undefined}
      role="group"
      aria-label="Действия на шаге"
    >
      {step > 0 && !locked && (
        <button
          type="button"
          disabled={busy || disabled}
          onClick={() => {
            if (stepAdvancePending.current) return;
            setError('');
            setStep(step - 1);
          }}
        >
          Назад
        </button>
      )}
      <button
        className={`primary ${wizardStyles.advance}`}
        disabled={advanceDisabled}
        aria-describedby={firstStepHint ? hintId + '-continue' : undefined}
        type="submit"
      >
        {busy
          ? 'Сохраняем…'
          : locked
            ? 'Повторить сохранение'
            : step === 0
              ? 'Указать адрес'
              : step === finalFormStep
                ? 'Перейти к фотографиям'
                : useCreationLayout
                  ? step === 1
                    ? 'К характеристикам'
                    : 'К цене и условиям'
                  : 'Далее'}
      </button>
    </div>
  );
  const wizardContent = (
    <>
      {useCreationLayout ? (
        <div className={creationStep === 1 ? creationStyles.intro : undefined}>
          {creationStep === 1 && (
            <AuthSkyline className={creationStyles.introArt} />
          )}
          <ListingCreationMeter step={creationStep} />
          <h1
            ref={creationHeading}
            className={creationStyles.heading}
            tabIndex={-1}
          >
            {step === 1 ? 'Где находится объект?' : screenTitle}
          </h1>
        </div>
      ) : (
        <h2>Новое объявление</h2>
      )}
      {standalone && draftListMessage && (
        <p role="status">{draftListMessage}</p>
      )}
      {useCreationLayout && selectedAgency?.kind === 'agency' && (
        <p className={wizardStyles.selectionSummary} aria-live="polite">
          <strong>От имени агентства «{selectedAgency.name}»</strong>
        </p>
      )}
      {!completed && !locked && !canRepresentAgency && organizationId && (
        <div>
          <p>
            С этой учётной записью объявление можно разместить только от своего
            имени.
          </p>
          <button
            type="button"
            disabled={disabled || busy}
            onClick={() => {
              chooseOrganization('');
              setTouched(true);
              setError('');
            }}
          >
            Продолжить от своего имени
          </button>
        </div>
      )}
      {step > 0 &&
        !completed &&
        !locked &&
        needsAgencyChoice &&
        canRepresentAgency && (
          <div>
            {agencyLoadFeedback ?? (
              <p role="status">
                Проверьте, от чьего имени размещается это объявление.
              </p>
            )}
            {agencyStatus !== 'loading' && (
              <button
                type="button"
                disabled={busy || disabled}
                onClick={() => {
                  focusAfterStep.current = 'organizationId';
                  setStep(0);
                  setError('');
                }}
              >
                Изменить выбор на первом шаге
              </button>
            )}
          </div>
        )}
      {useCreationLayout &&
        creationStep === 2 &&
        restoredDealOnly &&
        !category && (
          <p role="status" className={wizardStyles.saveStatus}>
            Выбор сделки восстановлен из этого браузера. Чтобы вернуться к
            выбору, нажмите «Изменить сделку».
          </p>
        )}
      {locallySaved && category ? (
        <p
          role="status"
          className={useCreationLayout ? wizardStyles.saveStatus : undefined}
        >
          {autoSaving
            ? 'Сохраняем черновик в кабинете…'
            : locallySaved.mediaOmitted
              ? 'Данные формы сохранены в этом браузере без ссылок на видео и 3D-тур.'
              : 'Сохранено в этом браузере. Ожидается синхронизация с кабинетом.'}
        </p>
      ) : (
        activeDraft &&
        (useCreationLayout ? (
          <div className={wizardStyles.saveStatus} role="status">
            <CloudCheck aria-hidden="true" size={17} />
            <DraftSavedAt account value={activeDraft.updated_at} />
          </div>
        ) : (
          <DraftSavedAt value={activeDraft.updated_at} />
        ))
      )}
      {mediaNeedsInput && (
        <p>
          Если вы меняли ссылки на видео или 3D-тур без связи, введите их снова.
        </p>
      )}
      {conflictId && (
        <p>
          <button
            type="button"
            disabled={disabled || busy || autoSaving}
            onClick={() => openServerDraft({ id: conflictId })}
          >
            Открыть версию из кабинета
          </button>{' '}
          {locallySaved &&
            'Ваши правки останутся отдельным черновиком в этом браузере.'}
        </p>
      )}
      {!completed && !useCreationLayout && (
        <p className={wizardStyles.progress}>
          Шаг {step === 0 && showDealOptions ? 1 : step + 2} из{' '}
          {steps.length + 1}
        </p>
      )}
      {step === 0 &&
        !completed &&
        !locked &&
        !sessionExpired &&
        canRepresentAgency &&
        !selectedAgency && (
          <div>
            {agencyLoadFeedback}
            {choiceMade &&
              agencyStatus === 'ready' &&
              (needsAgencyChoice || agencies.length > 0) && (
                <label>
                  От чьего имени
                  <select
                    {...fieldAttrs('organizationId')}
                    value={needsAgencyChoice ? '' : 'personal'}
                    required={needsAgencyChoice}
                    disabled={autoSaving || busy || disabled}
                    onChange={(event) => {
                      const next = event.target.value;
                      chooseOrganization(next === 'personal' ? '' : next);
                      if (next !== 'personal') focusField();
                    }}
                  >
                    {needsAgencyChoice && (
                      <option value="" disabled>
                        {isDeveloper
                          ? 'Ранее выбранная организация недоступна'
                          : lostAgency
                            ? 'Ранее выбранное агентство недоступно'
                            : 'Выберите агентство'}
                      </option>
                    )}
                    {!requiresAgency && (
                      <option value="personal">От своего имени</option>
                    )}
                    {agencies.map(({ id, name }) => (
                      <option key={id} value={id}>
                        {name}
                      </option>
                    ))}
                  </select>
                  {fieldHint('organizationId')}
                </label>
              )}
            {requiresAgency && agencyStatus === 'ready' && !agencies.length && (
              <p>
                Чтобы подать объявление,{' '}
                <Link href="/account#agencies">
                  создайте агентство в кабинете
                </Link>{' '}
                или получите доступ к существующему.
              </p>
            )}
          </div>
        )}
      <div
        className={
          !useCreationLayout && showChecklist ? styles.layout : undefined
        }
      >
        {!useCreationLayout && showChecklist && (
          <ListingChecklist
            current={String(step)}
            disabled={disabled || busy || locked || sessionExpired}
            sections={[
              ...['Сделка и объект', ...steps.slice(1)].map((label, index) => ({
                key: String(index),
                label,
                hint:
                  index === 1 && privateField
                    ? 'Проверьте адрес дома'
                    : Object.values(stepIssues[index]!)[0],
              })),
              {
                key: 'photos',
                label: 'Фотографии и описание',
                hint: 'После сохранения объекта',
                disabled: true,
              },
              {
                key: 'preview',
                label: 'Предпросмотр и отправка',
                hint: 'После сохранения объекта',
                disabled: true,
              },
            ]}
            onSelect={(key) => visitStep(Number(key))}
          />
        )}
        <div
          className={
            useCreationLayout
              ? styles.fields + ' ' + wizardStyles.creationFields
              : styles.fields
          }
          ref={wizardFields}
          data-selection-step={(useCreationLayout && step === 0) || undefined}
          data-address-step={(useCreationLayout && step === 1) || undefined}
          data-property-step={propertyStep || undefined}
        >
          <fieldset
            className={wizardStyles.selection}
            hidden={step !== 0 || completed}
            disabled={
              step !== 0 ||
              locked ||
              busy ||
              disabled ||
              completed ||
              sessionExpired
            }
          >
            <legend>
              <span tabIndex={-1}>{selectionTitle}</span>
            </legend>
            {showDealOptions ? (
              <>
                <ListingChoices
                  name="deal"
                  cardTitle={
                    useCreationLayout
                      ? choosingRentTerm
                        ? 'Срок аренды'
                        : 'Вид сделки'
                      : undefined
                  }
                  options={choosingRentTerm ? deals.slice(1) : dealKinds}
                  value={
                    !choosingRentTerm && deal.endsWith('_rent') ? 'rent' : deal
                  }
                  onChoose={(value) => {
                    if (value === 'rent') setChoosingRentTerm(true);
                    else chooseDeal(value);
                  }}
                />
                {choosingRentTerm && (
                  <div className={wizardStyles.selectionSummary}>
                    <button
                      type="button"
                      onClick={() => setChoosingRentTerm(false)}
                    >
                      <ArrowLeft size={16} aria-hidden />
                      Назад к выбору сделки
                    </button>
                  </div>
                )}
              </>
            ) : (
              <RequiredCard
                enabled={
                  useCreationLayout &&
                  choiceMade &&
                  !showApartmentTypes &&
                  !showCategoryOptions
                }
                title="Сделка и объект"
                icon={House}
              >
                <div className={wizardStyles.selectionSummary}>
                  <strong>
                    <ChoiceIcon code={deal} />
                    {selectedDeal?.name}
                  </strong>
                  <button type="button" onClick={() => setChoosingDeal(true)}>
                    <PencilLine size={16} aria-hidden />
                    Изменить сделку
                  </button>
                </div>
                {showApartmentTypes ? (
                  <>
                    <ListingChoices
                      name="category"
                      cardTitle={useCreationLayout ? 'Рынок жилья' : undefined}
                      options={apartmentOptions}
                      value={category}
                      onChoose={choosePropertyType}
                    />
                    <div className={wizardStyles.selectionSummary}>
                      <button
                        type="button"
                        onClick={() => {
                          setChoosingApartment(false);
                          setChoosingCategory(true);
                        }}
                      >
                        <ArrowLeft size={16} aria-hidden />
                        Изменить тип недвижимости
                      </button>
                    </div>
                  </>
                ) : showCategoryOptions ? (
                  <ListingChoices
                    name="category"
                    cardTitle={
                      useCreationLayout
                        ? deal === 'sale'
                          ? 'Объект продажи'
                          : 'Объект аренды'
                        : undefined
                    }
                    options={categoryChoices}
                    value={category}
                    onChoose={(value) => {
                      if (splitApartment && value === 'apartment') {
                        setChoosingApartment(true);
                      } else {
                        choosePropertyType(value);
                      }
                    }}
                  />
                ) : (
                  <div className={wizardStyles.selectionSummary}>
                    <strong>
                      <ChoiceIcon code={category} />
                      {selectedCategory?.name}
                    </strong>
                    <button
                      type="button"
                      onClick={() => setChoosingCategory(true)}
                    >
                      <PencilLine size={16} aria-hidden />
                      Изменить тип недвижимости
                    </button>
                  </div>
                )}
              </RequiredCard>
            )}
            {choiceMade && definitionsFailed && (
              <button
                type="button"
                onClick={() => void chooseCategory(category, attributes)}
              >
                Повторить загрузку характеристик
              </button>
            )}
            {choiceMade && commercialTypeField && (
              <RequiredCard
                enabled={useCreationLayout && commercialTypeField.required}
                title="Коммерческая недвижимость"
                icon={House}
              >
                <label>
                  {commercialTypeField.name}
                  {commercialTypeField.required && !useCreationLayout
                    ? ' *'
                    : ''}
                  <select
                    {...fieldAttrs('commercial_property_type')}
                    required={commercialTypeField.required}
                    value={attributes.commercial_property_type ?? ''}
                    onChange={(event) =>
                      changePropertyField(
                        'commercial_property_type',
                        event.target.value,
                      )
                    }
                  >
                    <option value="">Выберите тип объекта</option>
                    {commercialTypeField.options.map((option) => (
                      <option key={option} value={option}>
                        {option}
                      </option>
                    ))}
                  </select>
                </label>
                {fieldHint('commercial_property_type')}
              </RequiredCard>
            )}
          </fieldset>
          <fieldset
            hidden={step !== 1 || completed}
            disabled={
              step !== 1 ||
              locked ||
              busy ||
              disabled ||
              completed ||
              sessionExpired
            }
          >
            <legend>
              <span tabIndex={-1}>Расположение</span>
            </legend>
            <p>Адрес закрепится за объявлением при переходе к фотографиям.</p>
            {!useCreationLayout && locationFields}
            <RequiredCard
              enabled={useCreationLayout}
              title={
                ['land', 'commercial', 'parking'].includes(category)
                  ? 'Адрес объекта'
                  : 'Адрес дома'
              }
              icon={MapPin}
            >
              <div
                className={
                  useCreationLayout ? wizardStyles.addressField : undefined
                }
              >
                <div className={wizardStyles.addressSearch}>
                  <label>
                    <span
                      className={
                        useCreationLayout ? wizardStyles.fieldLabel : undefined
                      }
                    >
                      Адрес
                    </span>
                    <input
                      required
                      minLength={3}
                      maxLength={500}
                      {...fieldAttrs('address')}
                      value={address}
                      onBlur={finishLocationEntry}
                      onChange={(event) => {
                        invalidateAddressLookup('address');
                        if (addressScope === 'city-cleared')
                          setAddressScope('manual');
                        setAddress(event.target.value);
                      }}
                      onKeyDown={(event) => {
                        if (
                          standalone &&
                          event.key === 'Enter' &&
                          !event.nativeEvent.isComposing
                        ) {
                          event.preventDefault();
                          void lookupAddress(true);
                        }
                      }}
                    />
                  </label>
                  <button
                    type="button"
                    className={wizardStyles.addressSearchButton}
                    disabled={
                      address.trim().length < 3 ||
                      addressQuery.length > 300 ||
                      currentLookup?.pending
                    }
                    onClick={() => void lookupAddress(true)}
                  >
                    {currentLookup?.pending ? 'Ищем адрес…' : 'Найти адрес'}
                  </button>
                </div>
                {fieldHint('address')}
                {standalone && (
                  <small className={wizardStyles.addressProviderHint}>
                    Для поиска передаётся только адрес дома в OpenStreetMap.
                  </small>
                )}
                {currentLookup?.message && (
                  <p role="status">{currentLookup.message}</p>
                )}
                {!!currentLookup?.suggestions?.length && (
                  <ul
                    aria-label="Найденные адреса"
                    className={
                      standalone ? wizardStyles.addressSuggestions : undefined
                    }
                  >
                    {addressChoices(currentLookup.suggestions).map(
                      ({ id, match, ambiguous }) => (
                        <li key={id}>
                          <button
                            type="button"
                            aria-describedby={
                              hasOsmAddressCredit(match)
                                ? hintId + '-address-credit'
                                : undefined
                            }
                            onClick={(event) => {
                              setLocationRevision((previous) => previous + 1);
                              if (addressTransportFields.length) {
                                applyLocatedAddress(match);
                                if (event.detail === 0) focusField('address');
                                return;
                              }
                              setSelectedAddress(match);
                              const suggested: Record<string, string> = {};
                              for (const field of definitions ?? []) {
                                if (
                                  category === 'townhouse' &&
                                  field.code === 'floors'
                                )
                                  continue;
                                const value = match.houseHints?.[field.code];
                                if (
                                  value == null ||
                                  attributes[field.code]?.trim() ||
                                  ![
                                    'building_year',
                                    'building_type',
                                    'floors',
                                    'metro',
                                    'metro_walk_minutes',
                                  ].includes(field.code)
                                )
                                  continue;
                                const text = String(value).trim();
                                if (
                                  !text ||
                                  text.length > 150 ||
                                  (field.kind === 'number' &&
                                    !Number.isFinite(Number(text))) ||
                                  (field.kind === 'enum' &&
                                    !field.options.includes(text))
                                )
                                  continue;
                                if (
                                  field.code === 'metro_walk_minutes' &&
                                  (!match.houseHints?.metro ||
                                    (attributes.metro?.trim() &&
                                      attributes.metro.trim() !==
                                        String(match.houseHints.metro).trim()))
                                )
                                  continue;
                                suggested[field.code] = text;
                              }
                              if (
                                !attributes.metro?.trim() &&
                                !suggested.metro &&
                                definitions?.some(
                                  (field) => field.code === 'metro',
                                )
                              ) {
                                const nearby = nearestMetro(
                                  match.latitude,
                                  match.longitude,
                                );
                                if (nearby) suggested.metro = nearby.name;
                              }
                              const routeRequest = ++latestMetroRoute.current;
                              const station = nearestMetro(
                                match.latitude,
                                match.longitude,
                              );
                              if (
                                station &&
                                suggested.metro === station.name &&
                                !suggested.metro_walk_minutes &&
                                !attributes.metro_walk_minutes
                              ) {
                                void api<{ minutes: number }>(
                                  'v1/geo/travel-time/walk-to-station',
                                  'POST',
                                  {
                                    from: {
                                      lat: match.latitude,
                                      lon: match.longitude,
                                    },
                                    to: { lat: station.lat, lon: station.lng },
                                  },
                                )
                                  .then(({ minutes }) => {
                                    if (
                                      !mounted.current ||
                                      routeRequest !==
                                        latestMetroRoute.current ||
                                      routeAttributes.current.metro !==
                                        station.name ||
                                      routeAttributes.current
                                        .metro_walk_minutes ||
                                      !Number.isSafeInteger(minutes) ||
                                      minutes < 1
                                    )
                                      return;
                                    setAttributes((previous) => ({
                                      ...previous,
                                      metro_walk_minutes: String(minutes),
                                    }));
                                    setHouseAutofill((previous) => ({
                                      ...previous,
                                      metro_walk_minutes: String(minutes),
                                    }));
                                  })
                                  .catch(() => {});
                              }
                              setHouseAutofill(suggested);
                              setAttributes((previous) => ({
                                ...previous,
                                ...suggested,
                              }));
                              markFormChanged();
                              if (event.detail === 0) focusField('address');
                            }}
                          >
                            {match.formatted}
                            {ambiguous && (
                              <small>
                                {' · '}
                                {[
                                  regionOptions.find(
                                    ({ code }) => code === match.regionCode,
                                  )?.name,
                                  match.formatted.includes(match.locality)
                                    ? null
                                    : match.locality,
                                  match.district,
                                  `Широта ${String(match.latitude).replace('.', ',')}°, долгота ${String(match.longitude).replace('.', ',')}°`,
                                ]
                                  .filter(Boolean)
                                  .join(', ')}
                              </small>
                            )}
                          </button>
                          {match.source === 'catalogue' && (
                            <small> Из опубликованных объявлений РАУИ</small>
                          )}
                          {mixedAddressSources &&
                            hasOsmAddressCredit(match) && (
                              <small> OpenStreetMap</small>
                            )}
                        </li>
                      ),
                    )}
                  </ul>
                )}
                {addressCredit && (
                  <p>
                    <a
                      id={hintId + '-address-credit'}
                      href={addressCredit.attributionUrl}
                      target="_blank"
                      rel="noreferrer"
                    >
                      {addressCredit.attribution}
                    </a>
                  </p>
                )}
              </div>
            </RequiredCard>
            {step === 1 && !locked && !busy && !disabled && !sessionExpired && (
              <ListingCurrentLocation
                key={locationRevision}
                hasAddress={Boolean(
                  address.trim() || locality.trim() || longitude || latitude,
                )}
                regionOptions={regionOptions}
                onSelect={applyLocatedAddress}
                onSelectPoint={({ latitude, longitude }) => {
                  clearAddressSuggestion();
                  setLatitude(String(Number(latitude.toFixed(6))));
                  setLongitude(String(Number(longitude.toFixed(6))));
                  markFormChanged();
                }}
              />
            )}
            {step === 1 && !completed && (
              <ListingPointPicker
                region={region}
                addressWizard={standalone}
                disabled={locked || busy || disabled || sessionExpired}
                {...(listingPoint && { point: listingPoint })}
                onConfirm={(point) => void setMapAddress(point)}
              />
            )}
            <p className={creationStyles.pointHint} role="status">
              {listingPoint
                ? 'Точка выбрана. Чтобы уточнить её, переместите метку.'
                : longitude || latitude
                  ? 'Координаты не уточнены. Можно продолжить без точки.'
                  : 'Можно продолжить без точки. Если адрес неточный, нажмите на карту или перетащите метку.'}
            </p>
            {pointLookup && (
              <p role="status">
                {pointLookup === 'pending'
                  ? 'Определяем адрес по точке…'
                  : 'Рядом с точкой не найден адрес дома. Уточните адрес вручную.'}
              </p>
            )}
            {step === 1 && addressTransportFields.length > 0 && (
              <ListingStationChoices
                collapsible={
                  useCreationLayout &&
                  !addressTransportFields.some((field) => field.required)
                }
                point={
                  listingPoint &&
                  address.trim() &&
                  locality.trim() &&
                  pointLookup !== 'pending'
                    ? {
                        lat: listingPoint.latitude,
                        lon: listingPoint.longitude,
                      }
                    : undefined
                }
                regionCode={region}
                attributes={attributes}
                disabled={locked || busy || disabled || sessionExpired}
                onChange={(patch) => {
                  setAttributes((previous) => ({ ...previous, ...patch }));
                  markFormChanged();
                }}
              />
            )}
            {!useCreationLayout && districtField}
            {Object.keys(houseAutofill).length > 0 && (
              <p role="status">
                Из адресной подсказки заполнены характеристики (
                {Object.entries(houseAutofill)
                  .map(
                    ([key, value]) =>
                      (definitions?.find((f) => f.code === key)?.name ?? key) +
                      ' — ' +
                      value,
                  )
                  .join(', ')}
                ). Проверьте значения.
              </p>
            )}
            {useCreationLayout ? (
              <details ref={manualLocation} className={cardStyles.extra}>
                <summary>
                  <PencilLine size={18} aria-hidden="true" />
                  <span>Уточнить адрес вручную</span>
                  <small
                    aria-label={
                      'Заполнено ' +
                      filledManual +
                      ' из ' +
                      manualAnswers.length
                    }
                    data-filled={filledManual > 0}
                  >
                    {filledManual}/{manualAnswers.length}
                  </small>
                  <ChevronDown size={16} aria-hidden="true" />
                </summary>
                <div className={cardStyles.body}>
                  {locationFields}
                  {coordinateInputs}
                  {districtField}
                </div>
              </details>
            ) : (
              coordinateInputs
            )}
          </fieldset>
          <ListingPropertyFields
            sapphire={standalone}
            autofilledFloors={houseAutofill.floors}
            category={category}
            deal={deal}
            apartmentSteps={isApartmentCategory(category)}
            commercialType={attributes.commercial_property_type}
            attributes={attributes}
            propertyFields={objectFields}
            dirty={false}
            issues={activeIssues}
            hidden={step !== 2 || completed}
            disabled={
              step !== 2 ||
              locked ||
              busy ||
              disabled ||
              completed ||
              sessionExpired
            }
            onFieldChange={changePropertyField}
          />
          <fieldset
            hidden={step !== 3 || completed}
            disabled={
              step !== 3 ||
              locked ||
              busy ||
              disabled ||
              completed ||
              sessionExpired
            }
          >
            <legend>
              <span tabIndex={-1}>Цена и условия</span>
            </legend>
            {regionName && <p>Регион: {regionName}</p>}
            <p>Адрес объекта: {address.trim()}</p>
            <button
              type="button"
              onClick={() => {
                setError('');
                setStep(1);
              }}
            >
              Исправить адрес
            </button>
            <div>
              <label>
                Заголовок
                <input
                  minLength={title.trim() ? 3 : undefined}
                  maxLength={200}
                  {...fieldAttrs('title')}
                  aria-describedby={hintId + '-title'}
                  value={title}
                  onChange={(event) => setTitle(event.target.value)}
                />
              </label>
              {fieldHint('title') || (
                <small id={hintId + '-title'}>Необязательно</small>
              )}
            </div>
            <div>
              <label>
                {deal === 'long_rent'
                  ? 'Цена, ₽ в месяц'
                  : deal === 'short_rent'
                    ? 'Цена, ₽ за сутки'
                    : 'Цена, ₽'}
                {standalone ? (
                  <ListingMeasureInput
                    kind="price"
                    required
                    {...fieldAttrs('price')}
                    value={price}
                    onValueChange={setPrice}
                  />
                ) : (
                  <input
                    required
                    type="number"
                    min={0.01}
                    max={99999999999999}
                    step="0.01"
                    {...fieldAttrs('price')}
                    value={price}
                    onChange={(event) => setPrice(event.target.value)}
                  />
                )}
              </label>
              {fieldHint('price')}
            </div>
            <ListingTermsFields
              sapphire={standalone}
              area={attributes.area}
              roomArea={attributes.room_area}
              onPriceChange={(value) => {
                markFormChanged();
                setPrice(value);
              }}
              category={category}
              sellerRole={sellerRole}
              price={Number(price)}
              deal={deal}
              terms={terms}
              onChange={setTerms}
              issues={activeIssues}
            />
            <ListingExternalMediaFields
              value={externalMedia}
              onChange={(next) => {
                setExternalMedia(next);
                setMediaNeedsInput(false);
              }}
            />
          </fieldset>
          {stepError && <p role="alert">{stepError}</p>}
          {draftNotice && <p role="status">{draftNotice}</p>}
          {sessionExpired && (
            <Link href="/account?action=publish">Войти снова</Link>
          )}
          {locked && !completed && !sessionExpired && (
            <p>
              Сохранение начато. Поля зафиксированы до завершения; после
              сохранения их можно изменить в черновике.
            </p>
          )}
          {!completed && (step > 0 || choiceMade) && (
            <div className={wizardStyles.footer}>
              {!propertyStep && stepNavigation}
              {firstStepHint && (
                <p
                  id={hintId + '-continue'}
                  className={wizardStyles.actionHint}
                  role="status"
                >
                  {firstStepHint}
                </p>
              )}
              {!locked && !sessionExpired && (
                <div
                  className={wizardStyles.draftActions}
                  role="group"
                  aria-label="Действия с черновиком"
                >
                  <button
                    type="button"
                    disabled={
                      busy || autoSaving || disabled || needsAgencyChoice
                    }
                    onClick={() => void saveIncomplete(draftConflict)}
                  >
                    {draftConflict
                      ? 'Сохранить отдельным черновиком'
                      : 'Сохранить в черновики'}
                  </button>
                  {!standalone && (activeDraft || locallySaved) && (
                    <button
                      type="button"
                      disabled={busy || autoSaving || disabled}
                      onClick={() => {
                        if (mayLeaveForm()) reset();
                      }}
                    >
                      Начать другое объявление
                    </button>
                  )}
                </div>
              )}
            </div>
          )}
          {propertyStep && stepNavigation}
          {completed && (
            <>
              <p role="status">
                Черновик сохранён. Добавьте фотографии и описание в редакторе
                объявления.
              </p>
              <button type="button" disabled={busy || disabled} onClick={reset}>
                Создать ещё объявление
              </button>
            </>
          )}
        </div>
      </div>
    </>
  );
  const wizard = (
    <form
      ref={form}
      id={inventory ? undefined : 'new-listing'}
      className={
        useCreationLayout
          ? `listing-wizard ${wizardStyles.publication} ${creationStyles.layout}`
          : `listing-wizard ${wizardStyles.publication}`
      }
      onSubmit={save}
      noValidate
      onChange={() => {
        if (step === 1) setAddressChecked(true);
        markFormChanged();
      }}
    >
      {useCreationLayout ? (
        <>
          <ListingCreationProgress
            step={creationStep}
            category={category}
            {...(step === 3 && { completedThrough: 4 })}
            {...(!busy &&
              !disabled &&
              !locked &&
              !sessionExpired && {
                onStepSelect: visitCreationStep,
              })}
            deal={selectedDeal?.name}
            property={selectedCategory?.name}
          />
          <div className={creationStyles.panel}>{wizardContent}</div>
        </>
      ) : (
        wizardContent
      )}
    </form>
  );
  return (
    <>
      <ListingDraftContext value={draftResults}>
        {children ?? <ListingFormDrafts {...draftResults} />}
      </ListingDraftContext>
      {standalone && draftOpening && <p role="status">Открываем черновик…</p>}
      {!hideComposer && !inventory && !readOnly && !draftOpening && wizard}
      {!hideComposer && inventory && !readOnly && (
        <details id="new-listing" ref={composer}>
          <summary>Новое объявление</summary>
          {wizard}
        </details>
      )}
    </>
  );
}
