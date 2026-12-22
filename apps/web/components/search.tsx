'use client';
import { Button } from '@raui/ui';
import {
  maxRentalMoveInBudget,
  supportsAccessibilitySearch,
  supportsRentalBudgetSearch,
} from '@raui/types/product';
import { useAnimate } from 'motion/react-mini';
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  useTransition,
  type ReactNode,
} from 'react';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import { useAccountAction } from './use-account-action';
import { useRouter } from 'next/navigation';
import type {
  ListingCard,
  SearchDefinition,
  SearchPage,
  RuralCatalogPage,
} from '@raui/types/product';
import { searchCategories } from '../lib/labels';
import {
  apartmentSaleGroup,
  apartmentSaleGroupLabel,
} from '../lib/search-category';
import {
  encodeSearchDefinition,
  normalizeSearchDefinition,
} from '../lib/search-url-definition';
import { searchHeading } from '../lib/search-heading';
import { catalogHref } from '../lib/catalog-links';
import { type ResultMapView, searchAreaDefinition } from '../lib/map-bounds';
import { ApiError, api, track } from '../lib/client';
import { createRegionDirectory } from '../lib/search-region-directory';
import { replaceRegion, type RegionChoice } from '../lib/region-route';
import AdvancedFilters, {
  advancedDefinition,
  guestPolicyFilters,
} from './advanced-filters';
import { supportsGuestTerms } from '../lib/rental-facts';
import { supportsProjectFilters } from './project-search-filters';
import DistrictSearch from './district-search';
import { ListingRowNote } from './listing-note';
import { Card } from './card';
import LocationInput from './location-input';
import AppliedSearchFilters, {
  appliedFilterButtons,
  removeFilter,
} from './applied-search-filters';
import SearchGeoAreas from './search-geo-areas';
import { readSearchGeoAreas } from '../lib/search-geo-definition';
import {
  annualCommercialRentLabel,
  isCountryHouse,
  isSaleOnlySearchAttribute,
  parseMoveInBudget,
  searchAreaInputs,
  searchAreaLabels,
  rangeInputs,
  sotkasToSquareMeters,
  supportsAnnualCommercialRent,
  supportsRoomFilter,
  type RangeInputs,
} from '../lib/search-filter-capabilities';
import HomeMetroSearch from './home-metro-search';
import MapIcon from './map-icon';
import SearchAddress from './search-address';
import iconStyles from './listing-icon-actions.module.css';
import resultStyles from './search-map-results.module.css';
const MapPanel = dynamic(() => import('./map'), {
  loading: () => <p role="status">Загрузка карты…</p>,
  ssr: false,
});

type LocatedListing = ListingCard & { latitude: number; longitude: number };

function hasPoint(item: ListingCard): item is LocatedListing {
  return Number.isFinite(item.latitude) && Number.isFinite(item.longitude);
}

function searchError(cause: unknown) {
  if (cause instanceof TypeError)
    return 'Не удалось загрузить объявления. Проверьте подключение к интернету.';
  return cause instanceof ApiError
    ? cause.message
    : 'Не удалось загрузить объявления. Попробуйте ещё раз.';
}

function isSearchPage(page: unknown): page is SearchPage {
  return (
    typeof page === 'object' &&
    page !== null &&
    'items' in page &&
    Array.isArray(page.items) &&
    'total' in page &&
    typeof page.total === 'number' &&
    Number.isFinite(page.total)
  );
}

async function fetchSearchPage(
  path: 'v1/search' | 'v1/search/selection',
  body: SearchDefinition | { ids: string[]; definition: SearchDefinition },
) {
  const page = await api<unknown>(path, 'POST', body);
  if (!isSearchPage(page)) throw new Error('Invalid search page');
  return page;
}

const listingNumber = new Intl.NumberFormat('ru-RU');
function budgetInputs(definition?: SearchDefinition) {
  return {
    amount: definition?.moveInMax
      ? listingNumber.format(definition.moveInMax)
      : '',
    noCommission: definition?.noCommission === true,
  };
}

const listingPlural = new Intl.PluralRules('ru-RU');
const mobileFilterViewport = '(max-width: 719px)';
function listenForFilterLayout(onChange: () => void) {
  const media = window.matchMedia?.(mobileFilterViewport);
  media?.addEventListener?.('change', onChange);
  return () => media?.removeEventListener?.('change', onChange);
}
function mobileFilterLayout() {
  return window.matchMedia?.(mobileFilterViewport).matches ?? false;
}
const mobileFilterMotion = `${mobileFilterViewport} and (prefers-reduced-motion: no-preference)`;
const sortOptions = {
  relevance: 'По умолчанию',
  price_asc: 'По цене (сначала дешевле)',
  price_desc: 'По цене (сначала дороже)',
  price_m2_asc: 'По цене за м² (сначала дешевле)',
  price_m2_desc: 'По цене за м² (сначала дороже)',
  area_desc: 'По общей площади',
  metro_walk_asc: 'По времени пешком до метро',
  street_asc: 'По улице',
  newest: 'По дате добавления (сначала новые)',
  oldest: 'По дате добавления (сначала старые)',
} satisfies Record<NonNullable<SearchDefinition['sort']>, string>;

function resultCount(page: SearchPage) {
  const form = listingPlural.select(page.total);
  const noun =
    form === 'one'
      ? 'объявление'
      : form === 'few'
        ? 'объявления'
        : 'объявлений';
  return (
    (page.total === 0 || page.totalIsEstimate === false ? '' : 'Примерно ') +
    listingNumber.format(page.total) +
    ' ' +
    noun
  );
}

function revealInvalidField(field: HTMLInputElement) {
  for (
    let parent = field.parentElement;
    parent;
    parent = parent.parentElement
  ) {
    if (parent instanceof HTMLDetailsElement) parent.open = true;
  }
  field.focus();
  field.scrollIntoView?.({ block: 'center' });
}

function reversedRange(form: HTMLFormElement) {
  for (const upper of form.querySelectorAll<HTMLInputElement>(
    'input[data-range-start]',
  )) {
    const lower = form.elements.namedItem(upper.dataset.rangeStart!);
    if (
      lower instanceof HTMLInputElement &&
      lower.valueAsNumber > upper.valueAsNumber
    )
      return upper;
  }
}

function dateField(value: number | undefined) {
  const date = String(value ?? '');
  return /^\d{8}$/.test(date)
    ? `${date.slice(0, 4)}-${date.slice(4, 6)}-${date.slice(6)}`
    : '';
}

function QuickRangeFilter({
  name,
  label,
  range,
  onChange,
}: {
  name: string;
  label: ReturnType<typeof searchAreaLabels>;
  range: RangeInputs;
  onChange: (end: keyof RangeInputs, value: string) => void;
}) {
  return (
    <details className={resultStyles.quickOption} name="quick-search-filter">
      <summary>
        {label.name}, {label.unit}
      </summary>
      <div
        className={resultStyles.quickPanel}
        role="group"
        aria-label={`${label.name}, быстрый фильтр`}
      >
        <label>
          От, {label.unit}
          <input
            name={name + 'Min'}
            type="number"
            min={0}
            step="any"
            value={range.min}
            onChange={(event) => onChange('min', event.currentTarget.value)}
          />
        </label>
        <label>
          До, {label.unit}
          <input
            name={name + 'Max'}
            data-range-start={name + 'Min'}
            type="number"
            min={0}
            step="any"
            value={range.max}
            onChange={(event) => onChange('max', event.currentTarget.value)}
          />
        </label>
        <Button type="submit" className="primary">
          Применить
        </Button>
      </div>
    </details>
  );
}

// Compare submitted values, independent of lazy controls or DOM order.
// Empty ranges and the default sort are omitted from some search URLs.
function filterSnapshot(definition: SearchDefinition) {
  return JSON.stringify(
    { ...definition, sort: definition.sort ?? 'relevance' },
    (_, value) => {
      if (value === '') return undefined;
      if (!value || typeof value !== 'object' || Array.isArray(value))
        return value;
      const entries = Object.entries(value)
        .filter(([, item]) => item !== undefined && item !== '')
        .sort(([a], [b]) => a.localeCompare(b));
      return entries.length ? Object.fromEntries(entries) : undefined;
    },
  );
}

function readFilterDraft(
  data: FormData,
  definition: SearchDefinition,
  defaultCategory: string,
): SearchDefinition | undefined {
  const choice = String(data.get('category') || '');
  const categoryGroup =
    choice === apartmentSaleGroup ? apartmentSaleGroup : undefined;
  const category = categoryGroup ? undefined : choice || undefined;
  const filterCategory = categoryGroup
    ? 'apartment'
    : (category ?? defaultCategory);
  const dealType = (String(data.get('dealType') || '') ||
    undefined) as SearchDefinition['dealType'];
  const advanced = advancedDefinition(
    data,
    filterCategory === (definition.category ?? defaultCategory)
      ? definition.attributes
      : undefined,
  );
  const attributes = advanced.attributes ?? {};
  const rental = dealType === 'long_rent' || dealType === 'short_rent';

  if (dealType !== 'long_rent') {
    delete attributes.rent_commission;
    delete attributes.utilities_included;
  }
  if (!rental) delete attributes.rent_deposit;
  if (rental) {
    for (const code of Object.keys(attributes)) {
      if (isSaleOnlySearchAttribute(code)) delete attributes[code];
    }
  }
  if (!rental || !supportsGuestTerms(filterCategory)) {
    for (const code of Object.keys(guestPolicyFilters)) delete attributes[code];
  }
  if (dealType !== 'short_rent' || !supportsGuestTerms(filterCategory))
    delete attributes.guest_capacity;
  delete attributes.rental_available_from;
  delete attributes.rental_available_until;
  delete attributes.rental_minimum_nights;
  const arrival = String(data.get('arrival') ?? '');
  const departure = String(data.get('departure') ?? '');
  if (dealType === 'short_rent' && (arrival || departure)) {
    const nights = (Date.parse(departure) - Date.parse(arrival)) / 86400000;
    if (!arrival || !departure || !Number.isInteger(nights) || nights < 1)
      return;
    attributes.rental_available_from = {
      max: Number(arrival.replaceAll('-', '')),
    };
    attributes.rental_available_until = {
      min: Number(departure.replaceAll('-', '')),
    };
    attributes.rental_minimum_nights = { max: nights };
  }

  const groupedAreas = readSearchGeoAreas(definition.geoAreas);
  const locality = groupedAreas
    ? undefined
    : String(data.get('locality') ?? '').trim() || undefined;
  const next = { ...definition };
  delete next.moveInMax;
  delete next.noCommission;
  const amount = String(data.get('moveInMax') ?? '').trim();
  if (amount) {
    const limit = parseMoveInBudget(amount);
    if (limit === undefined) return;
    next.moveInMax = limit;
  }
  if (data.has('noCommission')) next.noCommission = true;
  if (supportsProjectFilters(dealType, filterCategory)) {
    const developerId = data.get('developerId');
    const complexId = data.get('complexId');
    if (typeof developerId === 'string')
      next.developerId = developerId || undefined;
    if (typeof complexId === 'string') next.complexId = complexId || undefined;
  } else {
    delete next.developerId;
    delete next.complexId;
  }
  if (advanced.district && advanced.district !== definition.district)
    delete next.districts;
  if (locality !== definition.locality) {
    delete next.districts;
    if (!definition.polygon) delete next.bounds;
    delete next.metroStations;
    delete attributes.metro;
    delete attributes.metro_walk_minutes;
    delete attributes.metro_transit_minutes;
  }

  for (const code of ['rooms', 'area']) {
    const min = data.get(code + 'Min');
    const max = data.get(code + 'Max');
    const convert = (value: FormDataEntryValue) =>
      code === 'area' && filterCategory === 'land'
        ? sotkasToSquareMeters(Number(value))
        : Number(value);
    if (min || max) {
      attributes[code] = {
        ...(min ? { min: convert(min) } : {}),
        ...(max ? { max: convert(max) } : {}),
      };
    }
  }
  return normalizeSearchDefinition({
    ...next,
    ...advanced,
    q: String(data.get('q') ?? ''),
    category,
    categoryGroup,
    dealType,
    hasPhotos: data.get('hasPhotos') === 'true' ? true : undefined,
    price: {
      ...(data.get('min') ? { min: Number(data.get('min')) } : {}),
      ...(data.get('max') ? { max: Number(data.get('max')) } : {}),
    },
    locality,
    attributes,
    sort: definition.sort ?? 'relevance',
  });
}

// On a curated selection, show the current results first. Mount the full
// editor on demand, then keep its draft when the visitor collapses it.
function RegionalFilters({ children }: { children: ReactNode }) {
  const [state, setState] = useState<'initial' | 'open' | 'closed'>('initial');
  return (
    <div>
      <Button
        type="button"
        aria-expanded={state === 'open'}
        onClick={() => setState(state === 'open' ? 'closed' : 'open')}
      >
        {state === 'open' ? 'Свернуть фильтры' : 'Фильтры и сохранение поиска'}
      </Button>{' '}
      <a href="#region-guide">Цены и ориентиры</a>
      {state !== 'initial' && <div hidden={state === 'closed'}>{children}</div>}
    </div>
  );
}

type FilterUndo = { before: SearchDefinition; target: string };

export default function SearchProduct({
  compactCatalog = false,
  initialDefinition = { limit: 20 },
  selectedRegions = [],
  initialMode = 'list',
  initialFiltersOpen = false,
  initialPage = null,
  title,
  children,
  rural,
}: {
  compactCatalog?: boolean;
  initialDefinition?: SearchDefinition;
  selectedRegions?: { code: string; name: string }[];
  initialMode?: 'list' | 'map';
  initialFiltersOpen?: boolean;
  initialPage?: SearchPage | null;
  title?: string;
  children?: ReactNode;
  rural?:
    Pick<RuralCatalogPage, 'category' | 'areaName' | 'cityName'> | undefined;
}) {
  const scrollToMapRequested = useRef(false);
  const filterFocus = useRef<number | null>(null);
  const geographyFocus = useRef(false);
  const [regionDirectory] = useState(createRegionDirectory);
  // The keyed view remounts after URL changes. Keep one undo in this search only.
  const [undo, setUndo] = useState<FilterUndo>();
  const definition = useMemo(
    () => normalizeSearchDefinition(initialDefinition),
    [initialDefinition],
  );
  // A camera or polygon update changes the results while the same Leaflet map stays mounted.
  const viewKey =
    initialMode === 'map'
      ? { ...definition, bounds: undefined, polygon: undefined }
      : definition;
  return (
    <SearchView
      compactCatalog={compactCatalog}
      key={JSON.stringify([
        viewKey,
        initialMode,
        initialMode === 'list' && initialFiltersOpen,
      ])}
      initialFiltersOpen={initialFiltersOpen}
      regionDirectory={regionDirectory}
      selectedRegions={selectedRegions}
      scrollToMapRequested={scrollToMapRequested}
      filterFocus={filterFocus}
      undo={undo}
      setUndo={setUndo}
      geographyFocus={geographyFocus}
      definition={definition}
      mode={initialMode}
      initialPage={isSearchPage(initialPage) ? initialPage : null}
      title={title ?? searchHeading(definition)}
      rural={rural}
    >
      {children}
    </SearchView>
  );
}
type MapSelection = { ids: string[]; page?: SearchPage; error?: string };

// Only navigation hints are kept. Result rows and media are revalidated by the public API.
let lastResult: {
  key: string;
  listingId: string;
  photoId: string | undefined;
  visibleCount: number;
  top: number;
  selectionIds: string[];
  camera?: ResultMapView | undefined;
  filtersOpen: boolean;
} | null = null;

function SearchView({
  compactCatalog,
  undo,
  setUndo,
  initialFiltersOpen,
  filterFocus,
  geographyFocus,
  scrollToMapRequested,
  regionDirectory,
  selectedRegions,
  definition: routeDefinition,
  mode,
  initialPage,
  title,
  children,
  rural,
}: {
  compactCatalog: boolean;
  undo: FilterUndo | undefined;
  setUndo: (value: FilterUndo | undefined) => void;
  initialFiltersOpen: boolean;
  scrollToMapRequested: { current: boolean };
  filterFocus: React.RefObject<number | null>;
  geographyFocus: React.RefObject<boolean>;
  regionDirectory: ReturnType<typeof createRegionDirectory>;
  selectedRegions: { code: string; name: string }[];
  definition: SearchDefinition;
  mode: 'list' | 'map';
  initialPage: SearchPage | null;
  title: string;
  children?: ReactNode;
  rural?:
    Pick<RuralCatalogPage, 'category' | 'areaName' | 'cityName'> | undefined;
}) {
  const router = useRouter();
  const definition = useMemo(
    () => searchAreaDefinition(routeDefinition),
    [routeDefinition],
  );
  const searchKey = JSON.stringify([definition, mode]);
  const camera = useRef<ResultMapView | undefined>(undefined);
  const [returnView] = useState(() => {
    if (mode !== 'map' || typeof window === 'undefined') return undefined;
    const target =
      window.location.hash.slice(1) || window.history.state?.rauiResult;
    if (
      lastResult?.key !== searchKey ||
      (target !== lastResult.listingId &&
        target !== 'result-' + lastResult.listingId)
    )
      return undefined;
    return lastResult.camera;
  });
  const restoreMapPosition = useRef(Boolean(returnView));
  const defaultCategory = rural ? 'house' : 'apartment';
  const hasSavedAttributes =
    Object.keys(definition.attributes ?? {}).length > 0;
  const queryInput = useRef<HTMLInputElement>(null);
  const revealMap = useCallback(
    (canvas: HTMLElement) => {
      if (!scrollToMapRequested.current && !restoreMapPosition.current) return;
      restoreMapPosition.current = false;
      scrollToMapRequested.current = false;
      canvas.scrollIntoView({ block: 'center', behavior: 'instant' });
    },
    [scrollToMapRequested],
  );
  const filterPanel = useRef<HTMLDetailsElement>(null);
  const filterTrigger = useRef<HTMLElement>(null);
  const filterForm = useRef<HTMLFormElement>(null);
  const mobileFilters = useSyncExternalStore(
    listenForFilterLayout,
    mobileFilterLayout,
    () => false,
  );
  const [filtersOpen, setFiltersOpen] = useState(initialFiltersOpen);
  const [filterContent, animateFilterContent] = useAnimate<HTMLDivElement>();
  const [showBackToTop, setShowBackToTop] = useState(false);
  useEffect(() => {
    if (mode !== 'list') return;
    const updateVisibility = () =>
      setShowBackToTop(window.scrollY > window.innerHeight);
    updateVisibility();
    window.addEventListener('scroll', updateVisibility, { passive: true });
    window.addEventListener('resize', updateVisibility);
    return () => {
      window.removeEventListener('scroll', updateVisibility);
      window.removeEventListener('resize', updateVisibility);
    };
  }, [mode]);
  const [navigationPending, startNavigation] = useTransition();
  const [rangeError, setRangeError] = useState<{
    field: HTMLInputElement;
    message: string;
  } | null>(null);
  const [requestRevision, setRequestRevision] = useState(0);
  const [advancedCategory, setAdvancedCategory] = useState<string | null>(null);
  const [pagination, setPagination] = useState<{
    page: SearchPage;
    error: string;
  } | null>(null);
  const [page, setPage] = useState<(SearchPage & { starts?: number[] }) | null>(
      initialPage,
    ),
    [error, setError] = useState(''),
    [loading, setLoading] = useState(!initialPage),
    [selection, setSelection] = useState<MapSelection | null>(null),
    [notice, setNotice] = useState(''),
    [categoryDraft, setCategoryDraft] = useState(
      definition.categoryGroup ?? definition.category ?? '',
    );
  const filterCategory =
    categoryDraft === apartmentSaleGroup
      ? 'apartment'
      : categoryDraft || defaultCategory;
  const [areaDraft, setAreaDraft] = useState(() => ({
    land: searchAreaInputs(definition, 'land'),
    building: searchAreaInputs(definition, 'house'),
    plot: searchAreaInputs(definition, 'land', 'land_area'),
  }));
  const areaScope = filterCategory === 'land' ? 'land' : 'building';
  const area = areaDraft[areaScope];
  const areaLabel = searchAreaLabels(filterCategory);
  const countryHouseScope = isCountryHouse(categoryDraft);
  const acceptsGuests = supportsGuestTerms(filterCategory);
  function changeArea(
    scope: keyof typeof areaDraft,
    end: keyof RangeInputs,
    value: string,
  ) {
    setAreaDraft((current) => ({
      ...current,
      [scope]: { ...current[scope], [end]: value },
    }));
  }
  const [sidebarHidden, setSidebarHidden] = useState(false);
  const [filterRevision, setFilterRevision] = useState(0);
  const [filterPreview, setFilterPreview] = useState<{
    revision: number;
    searchKey: string;
    page: SearchPage;
  }>();
  const filterDraftChanged = filterRevision > 0;
  useEffect(() => {
    if (!filterRevision || advancedCategory !== filterCategory) return;
    let active = true;
    const timer = window.setTimeout(() => {
      const form = filterForm.current;
      if (!form || reversedRange(form) || !form.checkValidity()) return;
      const draft = readFilterDraft(
        new FormData(form),
        definition,
        defaultCategory,
      );
      if (!draft) return;
      if (filterSnapshot(definition) === filterSnapshot(draft)) {
        setFilterRevision(0);
        setFilterPreview(undefined);
        return;
      }
      if (!filterPanel.current?.open) return;
      void fetchSearchPage('v1/search', {
        ...draft,
        cursor: undefined,
        limit: 1,
      })
        .then((result) => {
          if (active)
            setFilterPreview({
              revision: filterRevision,
              searchKey,
              page: result,
            });
        })
        .catch(() => {
          // Applying filters still reports search errors through the regular results.
        });
    }, 350);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [
    advancedCategory,
    defaultCategory,
    definition,
    filterCategory,
    filterRevision,
    filtersOpen,
    searchKey,
  ]);
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const [focusedListing, setFocusedListing] =
    useState<Pick<LocatedListing, 'id' | 'title' | 'latitude' | 'longitude'>>();
  const areaKey = JSON.stringify([definition.bounds, definition.polygon]);
  const [previousArea, setPreviousArea] = useState(areaKey);
  if (areaKey !== previousArea) {
    setPreviousArea(areaKey);
    setFocusedListing(undefined);
    setPage(initialPage);
    setLoading(!initialPage);
    setError('');
    setSelection(null);
    setPagination(null);
  }
  const { run, dialog } = useAccountAction(setNotice);
  const [regions, setRegions] = useState<{ code: string; name: string }[]>([]);
  const [regionalCounts, setRegionalCounts] = useState<Record<string, number>>(
    {},
  );
  const [regionStatus, setRegionStatus] = useState<
    'loading' | 'ready' | 'error'
  >('loading');
  const [regionAttempt, setRegionAttempt] = useState(0);
  const [localityDraft, setLocalityDraft] = useState(definition.locality ?? '');
  const [dealDraft, setDealDraft] = useState(definition.dealType ?? '');
  const [sellerDraft, setSellerDraft] = useState<string>(
    definition.sellerType ?? '',
  );
  const [budget, setBudget] = useState(() => budgetInputs(definition));
  const budgetScope = supportsRentalBudgetSearch(
    dealDraft,
    categoryDraft || undefined,
  );
  const [annualRent, setAnnualRent] = useState(() =>
    rangeInputs(definition.commercialRentPricePerM2Year),
  );
  const annualRentScope = supportsAnnualCommercialRent(
    dealDraft,
    categoryDraft,
  );
  function changeAnnualRent(end: keyof RangeInputs, value: string) {
    setAnnualRent((current) => ({ ...current, [end]: value }));
  }
  useEffect(() => {
    let active = true;
    regionDirectory
      .regions()
      .then((result) => {
        if (active) {
          setRegions(result.items);
          setRegionStatus('ready');
        }
      })
      .catch(() => {
        if (active) setRegionStatus('error');
      });
    return () => {
      active = false;
    };
  }, [regionDirectory, regionAttempt]);
  useEffect(() => {
    let active = true;
    regionDirectory
      .counts()
      .then(({ items }) => {
        if (active)
          setRegionalCounts(
            Object.fromEntries(items.map(({ code, count }) => [code, count])),
          );
      })
      .catch(() => {
        // Region selection remains available when totals cannot load.
      });
    return () => {
      active = false;
    };
  }, [regionDirectory]);
  useEffect(() => {
    if (initialPage && requestRevision === 0) {
      track({ type: 'search_performed', resultCount: initialPage.total });
      return;
    }
    let active = true;
    fetchSearchPage('v1/search', definition)
      .then((r) => {
        if (active) {
          setPage(r);
          setError('');
          track({ type: 'search_performed', resultCount: r.total });
        }
      })
      .catch((e) => {
        if (active) setError(searchError(e));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [definition, initialPage, requestRevision]);
  function update(d: SearchDefinition, nextMode = mode, rememberReset = false) {
    const next = normalizeSearchDefinition({ ...d, cursor: undefined });
    setUndo(
      rememberReset && filterSnapshot(next) !== filterSnapshot(definition)
        ? { before: definition, target: filterSnapshot(next) }
        : undefined,
    );
    const query = new URLSearchParams({
      definition: encodeSearchDefinition(next),
      mode: nextMode,
    });
    if (filterPanel.current?.open) query.set('filters', '1');
    const target = '/search?' + query.toString();
    if (window.location.pathname + window.location.search !== target)
      startNavigation(() => router.replace(target, { scroll: false }));
    // A retry or selection reset can reuse the current URL definition.
    if (
      JSON.stringify(next) === JSON.stringify(definition) &&
      nextMode === mode
    )
      setRequestRevision((revision) => revision + 1);
    setLoading(true);
    setSelection(null);
    track({ type: 'filter_changed', fields: Object.keys(d) });
  }
  const selectMarkers = useCallback(
    async (ids: string[]) => {
      const pending = { ids };
      setSelection(pending);
      try {
        const result = await fetchSearchPage('v1/search/selection', {
          ids,
          definition,
        });
        setSelection((current) =>
          current === pending ? { ids, page: result } : current,
        );
      } catch (cause) {
        setSelection((current) =>
          current === pending ? { ids, error: searchError(cause) } : current,
        );
      }
    },
    [definition],
  );
  const [chosenPage, setChosenPage] = useState<number | null>(null);
  const starts = page?.starts ?? [0];
  const currentPage = Math.min(
    chosenPage ?? starts.length - 1,
    starts.length - 1,
  );
  const visiblePage = selection ? selection.page : page;
  const displayedItems =
    mode === 'list' && page
      ? page.items.slice(starts[currentPage], starts[currentPage + 1])
      : (visiblePage?.items ?? []);
  const pageHeading = useRef<HTMLParagraphElement>(null);
  const revealPage = useRef(false);
  useEffect(() => {
    if (revealPage.current) {
      revealPage.current = false;
      pageHeading.current?.focus({ preventScroll: true });
      pageHeading.current?.scrollIntoView?.({ block: 'start' });
    }
  }, [currentPage]);
  const visibleError = selection ? selection.error : error;
  const isLoading = selection ? !selection.page && !selection.error : loading;
  const loadingMore =
    pagination !== null && pagination.page === page && !pagination.error;
  const loadMore = useCallback(
    async (current: SearchPage) => {
      if (!current.cursor) return;
      const request = { page: current, error: '' };
      setPagination(request);
      try {
        const next = await fetchSearchPage('v1/search', {
          ...definition,
          cursor: current.cursor,
        });
        setPage((latest) =>
          latest === current
            ? {
                ...next,
                items: [...current.items, ...next.items],
                starts: next.items.length
                  ? [...(latest.starts ?? [0]), current.items.length]
                  : (latest.starts ?? [0]),
              }
            : latest,
        );
        setPagination((latest) => (latest === request ? null : latest));
      } catch (cause) {
        const error = searchError(cause);
        setPagination((latest) =>
          latest === request ? { page: current, error } : latest,
        );
      }
    },
    [definition],
  );

  const resumedSelection = useRef(false);
  const resumedCursor = useRef<string | null>(null);
  const [restoredPhoto, setRestoredPhoto] = useState<{
    listingId: string;
    photoId: string | undefined;
  } | null>(null);
  function rememberResult(listingId: string, photoId: string | undefined) {
    const element = document.getElementById('result-' + listingId);
    if (!element || !visiblePage) return;
    lastResult = {
      key: searchKey,
      listingId,
      photoId,
      top: element.getBoundingClientRect().top,
      visibleCount:
        mode === 'list'
          ? starts[currentPage]! + displayedItems.length
          : visiblePage.items.length,
      selectionIds: selection?.ids ?? [],
      camera: mode === 'map' ? camera.current : undefined,
      filtersOpen: filterPanel.current?.open ?? false,
    };
    // Next keeps its own routing state here; preserve it for browser Back/Forward.
    window.history.replaceState(
      { ...window.history.state, rauiResult: listingId },
      '',
    );
  }
  useEffect(() => {
    const target = window.location.hash.startsWith('#result-')
      ? window.location.hash.slice(8)
      : window.history.state?.rauiResult;
    if (typeof target !== 'string' || !target || !visiblePage || isLoading)
      return;
    const snapshot =
      lastResult?.key === searchKey && lastResult.listingId === target
        ? lastResult
        : null;
    if (
      snapshot?.selectionIds.length &&
      !selection &&
      !resumedSelection.current
    ) {
      resumedSelection.current = true;
      void selectMarkers(snapshot.selectionIds);
      return;
    }
    if (snapshot && filterPanel.current)
      filterPanel.current.open = snapshot.filtersOpen;
    const element = document.getElementById('result-' + target);
    if (
      !element &&
      snapshot &&
      !selection &&
      page?.cursor &&
      page.items.length < snapshot.visibleCount &&
      !pagination &&
      resumedCursor.current !== page.cursor
    ) {
      resumedCursor.current = page.cursor;
      void loadMore(page);
      return;
    }
    if (!element) return;
    if (snapshot)
      setRestoredPhoto({ listingId: target, photoId: snapshot.photoId });
    const y =
      window.scrollY +
      element.getBoundingClientRect().top -
      (snapshot?.top ?? 0);
    if (!snapshot?.camera)
      window.scrollTo({ top: Math.max(0, y), behavior: 'instant' });
    const state = { ...window.history.state };
    delete state.rauiResult;
    const url = new URL(window.location.href);
    if (url.hash === '#result-' + target) url.hash = '';
    window.history.replaceState(state, '', url);
    lastResult = null;
    resumedCursor.current = null;
    resumedSelection.current = false;
  }, [
    visiblePage,
    isLoading,
    searchKey,
    selection,
    page,
    pagination,
    selectMarkers,
    loadMore,
  ]);
  const [savedSearch, setSavedSearch] = useState<{
    id: string;
    key: string;
  } | null>(null);
  const urlDefinition = encodeSearchDefinition(definition);
  const isSaved = savedSearch?.key === urlDefinition;
  const saveLabel = isSaved ? 'Убрать из сохранённых' : 'Сохранить поиск';
  async function save() {
    if (isSaved) {
      await api('v1/account/saved-searches/' + savedSearch.id, 'DELETE');
      setSavedSearch(null);
      setNotice('Поиск удалён из сохранённых.');
      return;
    }
    const saved = await api<{ id: string }>(
      'v1/account/saved-searches',
      'POST',
      {
        name: (definition.q || (rural ? title : 'Мой поиск')).slice(0, 100),
        definition,
      },
    );
    if (saved?.id) setSavedSearch({ id: saved.id, key: urlDefinition });
    setNotice('Поиск сохранён в аккаунте.');
  }
  const filterCount = filterDraftChanged
    ? filterPreview?.revision === filterRevision &&
      filterPreview.searchKey === searchKey
      ? filterPreview.page
      : undefined
    : !loading && !navigationPending && !error
      ? page
      : undefined;
  const approximateFilterCount =
    filterCount &&
    filterCount.total > 0 &&
    filterCount.totalIsEstimate !== false;
  const retainedRooms = Object.fromEntries(
    Object.entries(definition.attributes ?? {}).filter(([key]) =>
      ['rooms', 'rooms_for_rent', 'rooms_in_apartment'].includes(key),
    ),
  );
  const broaderSearch: SearchDefinition = {
    // Cities and addresses can be entered as free text as well as a locality.
    q: definition.q,
    ...(Object.keys(retainedRooms).length && { attributes: retainedRooms }),
    regionCode: definition.regionCode,
    geoAreas: definition.geoAreas,
    locality: definition.locality,
    category: definition.category,
    categoryGroup: definition.categoryGroup,
    dealType: definition.dealType,
    ruralPath: definition.ruralPath,
    polygon: definition.polygon,
    ...(definition.sort !== undefined && { sort: definition.sort }),
    ...(definition.limit !== undefined && { limit: definition.limit }),
    ...(definition.bounds !== undefined && { bounds: definition.bounds }),
    ...(rural?.areaName && { district: definition.district }),
  };
  function resetFilters(next: SearchDefinition) {
    filterForm.current?.reset();
    setCategoryDraft(next.categoryGroup ?? next.category ?? '');
    setDealDraft(next.dealType ?? '');
    setSellerDraft(next.sellerType ?? '');
    setBudget(budgetInputs(next));
    setAnnualRent(rangeInputs(next.commercialRentPricePerM2Year));
    setAreaDraft({
      land: searchAreaInputs(next, 'land'),
      building: searchAreaInputs(next, 'house'),
      plot: searchAreaInputs(next, 'land', 'land_area'),
    });
    setLocalityDraft(rural?.cityName ?? next.locality ?? '');
    setFilterPreview(undefined);
    setFilterRevision(0);
    if (rangeError) rangeError.field.setCustomValidity('');
    setRangeError(null);
    setNotice('');
    update(next, mode, true);
  }

  function changeFilterDraft() {
    setFilterRevision((revision) => revision + 1);
    if (rangeError) {
      rangeError.field.setCustomValidity('');
      setRangeError(null);
    }
  }
  const regionLabels = [...regions, ...selectedRegions];
  const selectedRegionName = regionLabels.find(
    (region) => region.code === definition.regionCode,
  )?.name;
  const filterButtons = appliedFilterButtons(
    definition,
    selectedRegionName,
    rural,
    regionLabels,
  );
  function removedBy(next: SearchDefinition) {
    const retained = new Set(
      appliedFilterButtons(next, selectedRegionName, rural, regionLabels).map(
        ({ key }) => key,
      ),
    );
    return filterButtons.filter(({ key }) => !retained.has(key));
  }
  // Explicit panel reset can also leave a category. Keep it when it defines
  // the meaning of a room filter or is fixed by the countryside catalogue.
  const panelReset =
    broaderSearch.attributes || rural
      ? broaderSearch
      : { ...broaderSearch, category: undefined, categoryGroup: undefined };
  const panelRemoved = removedBy(panelReset);
  const removed = removedBy(broaderSearch);
  const canBroadenSearch = !selection && removed.length > 0;
  const appliedFilters = (
    <AppliedSearchFilters
      definition={definition}
      buttons={filterButtons}
      mapMode={mode === 'map'}
      allowClear={!rural}
      onChange={(next) => update(next, mode, true)}
      focusIndexRef={filterFocus}
      queryInput={queryInput}
    />
  );
  const geoAreas = readSearchGeoAreas(definition.geoAreas);
  function applyGeoAreas(areas: SearchDefinition['geoAreas']) {
    if (!areas?.length && definition.geoAreas === undefined) return;
    const next = { ...definition };
    delete next.regionCode;
    delete next.locality;
    delete next.district;
    delete next.districts;
    if (areas?.length) next.geoAreas = areas;
    else delete next.geoAreas;
    update(next);
  }
  function submitFilters(
    form: HTMLFormElement,
    sort?: SearchDefinition['sort'],
    city?: RegionChoice,
  ) {
    const data = new FormData(form);
    const submittedChoice = data.get('category');
    const submittedCategory =
      submittedChoice === apartmentSaleGroup
        ? 'apartment'
        : submittedChoice || defaultCategory;
    if (
      data.get('advancedCategory') !== submittedCategory &&
      hasSavedAttributes
    ) {
      setNotice('Дождитесь загрузки фильтров или повторите загрузку.');
      return;
    }
    const moveIn = form.elements.namedItem('moveInMax');
    if (
      moveIn instanceof HTMLInputElement &&
      moveIn.value.trim() &&
      parseMoveInBudget(moveIn.value) === undefined
    ) {
      const message =
        'Укажите целую сумму от 1 до ' +
        listingNumber.format(maxRentalMoveInBudget) +
        ' ₽.';
      moveIn.setCustomValidity(message);
      setRangeError({ field: moveIn, message });
      revealInvalidField(moveIn);
      return;
    }
    const upper = reversedRange(form);
    if (upper) {
      const group = upper
        .closest('fieldset')
        ?.querySelector('legend')?.textContent;
      const label = [group, upper.labels?.[0]?.textContent?.trim()]
        .filter(Boolean)
        .join(', ');
      const lower = form.elements.namedItem('min');
      const message =
        upper.name === 'max' && lower instanceof HTMLInputElement
          ? 'В поле «' +
            label +
            '» укажите сумму от ' +
            listingNumber.format(lower.valueAsNumber) +
            ' ₽.'
          : '«' + label + '» не может быть меньше нижней границы.';
      upper.setCustomValidity(message);
      setRangeError({ field: upper, message });
      revealInvalidField(upper);
      return;
    }
    const draft = readFilterDraft(data, definition, defaultCategory);
    if (!draft) {
      setNotice(
        acceptsGuests
          ? 'Укажите даты заезда и выезда. Выезд должен быть позже заезда.'
          : 'Укажите даты доступности. Конец периода должен быть позже начала.',
      );
      return;
    }
    setNotice('');
    setFilterPreview(undefined);
    setFilterRevision(0);
    if (city) {
      delete draft.q;
      update(replaceRegion(draft, city));
    } else update(sort ? { ...draft, sort } : draft);
  }

  const priceError =
    rangeError?.field.name === 'max' ? rangeError.message : null;
  const budgetError =
    rangeError?.field.name === 'moveInMax' ? rangeError.message : null;
  const sameDeal = dealDraft === (definition.dealType ?? '');
  const geography = (
    <div className={resultStyles.geography}>
      {!geoAreas && (
        <label className={resultStyles.quickSelect}>
          <span className={resultStyles.visuallyHidden}>Регион</span>
          <select
            name="regionCode"
            value={definition.regionCode ?? ''}
            disabled={regionStatus !== 'ready' || regions.length === 0}
            onChange={(event) => {
              const attributes = { ...definition.attributes };
              for (const code of [
                'metro',
                'metro_walk_minutes',
                'metro_transit_minutes',
                'okrug',
                'highway',
                'highway_distance',
              ])
                delete attributes[code];
              const next = { ...definition };
              delete next.bounds;
              delete next.polygon;
              delete next.metroStations;
              delete next.developerId;
              delete next.complexId;
              update({
                ...next,
                ruralPath: undefined,
                regionCode: event.target.value || undefined,
                locality: undefined,
                district: undefined,
                districts: undefined,
                attributes,
              });
            }}
          >
            <option value="">Вся Россия</option>
            {definition.regionCode &&
              !regions.some(
                (region) => region.code === definition.regionCode,
              ) && (
                <option value={definition.regionCode}>
                  {selectedRegionName || 'Выбранный регион'}
                </option>
              )}
            {regions
              .filter(
                ({ code }) =>
                  code === definition.regionCode || regionalCounts[code] !== 0,
              )
              .map((region) => (
                <option key={region.code} value={region.code}>
                  {region.name}
                  {regionalCounts[region.code] !== undefined &&
                    ` (${regionalCounts[region.code]!.toLocaleString('ru-RU')})`}
                </option>
              ))}
          </select>
        </label>
      )}
      {!rural && !geoAreas && (
        <DistrictSearch
          definition={definition}
          onApply={update}
          fallback={
            <details
              className={resultStyles.quickOption}
              name="quick-search-filter"
            >
              <summary>Район</summary>
              <div className={resultStyles.quickPanel}>
                <label>
                  Название района
                  <input name="district" defaultValue={definition.district} />
                </label>
                <Button type="submit" className="primary">
                  Применить
                </Button>
              </div>
            </details>
          }
        />
      )}
      {!rural && regions.length > 0 && (
        <SearchGeoAreas
          regions={regions}
          geoAreas={geoAreas}
          onApply={applyGeoAreas}
          restoreFocusRef={geographyFocus}
        />
      )}
      <HomeMetroSearch
        regionCode={definition.regionCode}
        definition={definition}
        onApply={update}
      />
      {(regionStatus === 'error' ||
        (regionStatus === 'ready' && !regions.length)) && (
        <div
          className={resultStyles.regionNotice}
          role={regionStatus === 'error' ? 'alert' : 'status'}
        >
          <span>
            {regionStatus === 'error'
              ? 'Не удалось загрузить регионы.'
              : 'В справочнике пока нет регионов.'}
          </span>
          <Button
            type="button"
            onClick={() => {
              setRegionStatus('loading');
              setRegionAttempt((attempt) => attempt + 1);
            }}
          >
            Повторить загрузку регионов
          </Button>
        </div>
      )}
      {regionAttempt > 0 && regionStatus === 'loading' && (
        <span className={resultStyles.regionNotice} role="status">
          Загрузка регионов…
        </span>
      )}
    </div>
  );
  function renderSearchForm() {
    return (
      <form
        className={`filters search-filters ${resultStyles.searchFilters}`}
        ref={filterForm}
        key={definition.regionCode ?? 'all'}
        onChange={changeFilterDraft}
        onInvalid={(event) => {
          if (rangeError?.field === event.target) {
            event.preventDefault();
            revealInvalidField(rangeError.field);
          }
        }}
        onSubmit={(event) => {
          event.preventDefault();
          submitFilters(event.currentTarget);
        }}
      >
        <SearchAddress
          queryInput={queryInput}
          definition={{
            ...definition,
            locality: rural?.cityName ?? localityDraft,
          }}
          regions={rural || geoAreas ? undefined : regions}
          onSelect={(city) => {
            changeFilterDraft();
            const form = filterForm.current;
            if (city && form?.reportValidity())
              submitFilters(form, undefined, city);
          }}
        />
        <Button
          className="primary"
          type="submit"
          disabled={advancedCategory !== filterCategory && hasSavedAttributes}
        >
          Найти
        </Button>
        <button
          type="button"
          className={resultStyles.saveSearch}
          aria-pressed={isSaved}
          disabled={isLoading || navigationPending}
          onClick={(event) =>
            run(event, 'Войдите, чтобы сохранить поиск', save)
          }
        >
          <MapIcon name="heart" />
          {saveLabel}
        </button>
        <div
          className={resultStyles.quickFilters}
          role="group"
          aria-label="Быстрые фильтры"
        >
          <details
            className={resultStyles.quickOption}
            name="quick-search-filter"
          >
            <summary>Сделка</summary>
            <div className={resultStyles.quickPanel}>
              <fieldset className="search-deal-choices">
                <legend>Сделка</legend>
                {(rural
                  ? [['sale', 'Купить']]
                  : [
                      ['', 'Все сделки'],
                      ['sale', 'Купить'],
                      ['long_rent', 'Снять надолго'],
                      ['short_rent', 'Посуточно'],
                    ]
                ).map(([value, label]) => (
                  <label key={value}>
                    <input
                      type="radio"
                      name="dealType"
                      value={value}
                      checked={dealDraft === value}
                      onChange={(event) => {
                        const nextDeal = event.currentTarget.value;
                        setDealDraft(nextDeal);
                        setBudget(budgetInputs());
                        setAnnualRent(rangeInputs(undefined));
                        if (
                          categoryDraft === apartmentSaleGroup &&
                          nextDeal !== 'sale'
                        )
                          setCategoryDraft(nextDeal ? 'apartment' : '');
                      }}
                    />
                    <span>{label}</span>
                  </label>
                ))}
              </fieldset>
              <Button type="submit" className="primary">
                Применить
              </Button>
            </div>
          </details>
          <label className={resultStyles.quickSelect}>
            <span className={resultStyles.visuallyHidden}>Объект</span>
            <select
              name="category"
              value={categoryDraft}
              onChange={(event) => {
                const next = event.currentTarget.value;
                setCategoryDraft(next);
                if (!supportsRentalBudgetSearch(dealDraft, next || undefined))
                  setBudget(budgetInputs());
              }}
            >
              {rural ? (
                <>
                  {!rural.category && <option value="">Все объекты</option>}
                  {Object.entries({
                    house: 'Дома',
                    townhouse: 'Таунхаусы',
                    land: 'Участки',
                  })
                    .filter(
                      ([code]) => !rural.category || code === rural.category,
                    )
                    .map(([code, label]) => (
                      <option value={code} key={code}>
                        {label}
                      </option>
                    ))}
                </>
              ) : (
                <>
                  <option value="">Все объекты</option>
                  {dealDraft === 'sale' && (
                    <option value={apartmentSaleGroup}>
                      {apartmentSaleGroupLabel}
                    </option>
                  )}
                  {searchCategories.map(({ code, label }) => (
                    <option value={code} key={code}>
                      {label}
                    </option>
                  ))}
                </>
              )}
            </select>
          </label>
          {supportsRoomFilter(filterCategory) &&
            (filterCategory !== 'room' ||
              definition.attributes?.rooms !== undefined) && (
              <details
                className={resultStyles.quickOption}
                name="quick-search-filter"
              >
                <summary>
                  {filterCategory === 'room'
                    ? 'Комнаты (старый фильтр)'
                    : 'Комнаты'}
                </summary>
                <div className={resultStyles.quickPanel}>
                  <div
                    className={resultStyles.roomPresets}
                    role="group"
                    aria-label="Быстрый выбор комнат"
                  >
                    {[1, 2, 3, 4].map((rooms) => (
                      <button
                        key={rooms}
                        type="submit"
                        onClick={(event) => {
                          const fields = event.currentTarget.form?.elements;
                          const min = fields?.namedItem('roomsMin');
                          const max = fields?.namedItem('roomsMax');
                          if (
                            min instanceof HTMLInputElement &&
                            max instanceof HTMLInputElement
                          ) {
                            min.value = String(rooms);
                            max.value = rooms === 4 ? '' : String(rooms);
                            changeFilterDraft();
                          }
                        }}
                      >
                        {rooms === 4 ? '4+' : rooms}
                      </button>
                    ))}
                  </div>
                  <label>
                    Комнат от
                    <input
                      name="roomsMin"
                      defaultValue={
                        typeof definition.attributes?.rooms === 'object'
                          ? definition.attributes.rooms.min
                          : undefined
                      }
                      type="number"
                      min="0"
                      max="50"
                    />
                  </label>
                  <label>
                    Комнат до
                    <input
                      name="roomsMax"
                      data-range-start="roomsMin"
                      defaultValue={
                        typeof definition.attributes?.rooms === 'object'
                          ? definition.attributes.rooms.max
                          : undefined
                      }
                      type="number"
                      min="0"
                      max="50"
                    />
                  </label>
                  <Button type="submit" className="primary">
                    Применить
                  </Button>
                </div>
              </details>
            )}
          {(countryHouseScope || categoryDraft === 'land') && (
            <QuickRangeFilter
              name="quickArea"
              label={areaLabel}
              range={area}
              onChange={(end, value) => changeArea(areaScope, end, value)}
            />
          )}
          {countryHouseScope && (
            <QuickRangeFilter
              name="quickPlotArea"
              label={searchAreaLabels('land')}
              range={areaDraft.plot}
              onChange={(end, value) => changeArea('plot', end, value)}
            />
          )}
          <details
            className={resultStyles.quickOption}
            name="quick-search-filter"
          >
            <summary>
              {annualRentScope
                ? 'Цена помещения, ₽/мес.'
                : budgetScope
                  ? 'Цена и заселение'
                  : 'Цена'}
            </summary>
            <div
              className={
                budgetScope
                  ? resultStyles.quickPanel + ' ' + resultStyles.budgetPanel
                  : resultStyles.quickPanel
              }
              key={dealDraft}
            >
              {budgetScope && <strong>Аренда за месяц, ₽</strong>}
              <label>
                {annualRentScope
                  ? 'Цена помещения от, ₽/мес.'
                  : dealDraft === 'short_rent'
                    ? 'Цена за сутки от'
                    : 'Цена от'}
                <input
                  name="min"
                  defaultValue={sameDeal ? definition.price?.min : undefined}
                  type="number"
                  min="0"
                />
              </label>
              <label>
                {annualRentScope
                  ? 'Цена помещения до, ₽/мес.'
                  : dealDraft === 'short_rent'
                    ? 'Цена за сутки до'
                    : 'Цена до'}
                <input
                  name="max"
                  data-range-start="min"
                  aria-invalid={priceError ? true : undefined}
                  aria-describedby={
                    priceError ? 'price-range-error' : undefined
                  }
                  defaultValue={sameDeal ? definition.price?.max : undefined}
                  type="number"
                  min="0"
                />
              </label>
              {priceError && (
                <p
                  className={resultStyles.rangeError}
                  role="alert"
                  id="price-range-error"
                >
                  {priceError}
                </p>
              )}
              {budgetScope && (
                <>
                  <label className={resultStyles.moveInLimit}>
                    На заселение до, ₽
                    <input
                      name="moveInMax"
                      type="text"
                      inputMode="numeric"
                      autoComplete="off"
                      placeholder="Например, 150 000"
                      value={budget.amount}
                      aria-invalid={budgetError ? true : undefined}
                      aria-describedby={
                        budgetError
                          ? 'move-in-hint move-in-error'
                          : 'move-in-hint'
                      }
                      onChange={(event) =>
                        setBudget({
                          ...budget,
                          amount: event.currentTarget.value,
                        })
                      }
                      onBlur={(event) => {
                        const value = parseMoveInBudget(
                          event.currentTarget.value,
                        );
                        if (value !== undefined)
                          setBudget((current) => ({
                            ...current,
                            amount: listingNumber.format(value),
                          }));
                      }}
                    />
                  </label>
                  {budgetError && (
                    <p
                      className={resultStyles.rangeError}
                      id="move-in-error"
                      role="alert"
                    >
                      {budgetError}
                    </p>
                  )}
                  <p id="move-in-hint" className={resultStyles.budgetHint}>
                    В лимит входят предоплата с первым месяцем, залог и комиссия
                    жильца. Если плательщик не указан, считаем, что платит
                    жилец. Без расчёта жильё не попадёт в подборку.
                  </p>
                </>
              )}
              <Button type="submit" className="primary">
                Применить
              </Button>
            </div>
          </details>
          {annualRentScope && (
            <QuickRangeFilter
              name="quickAnnualRent"
              label={annualCommercialRentLabel}
              range={annualRent}
              onChange={changeAnnualRent}
            />
          )}
          <label className={'check-row ' + resultStyles.quickCheck}>
            <input
              type="checkbox"
              checked={sellerDraft === 'owner'}
              onChange={(event) =>
                setSellerDraft(event.currentTarget.checked ? 'owner' : '')
              }
            />
            <span>От собственника</span>
          </label>
          {budgetScope && (
            <label className={'check-row ' + resultStyles.quickCheck}>
              <input
                name="noCommission"
                type="checkbox"
                checked={budget.noCommission}
                aria-describedby={
                  budget.noCommission ? 'commission-hint' : undefined
                }
                onChange={(event) =>
                  setBudget({
                    ...budget,
                    noCommission: event.currentTarget.checked,
                  })
                }
              />
              <span>Без комиссии</span>
            </label>
          )}
          {!mobileFilters && geography}
          {budgetScope && budget.noCommission && (
            <p id="commission-hint" className={resultStyles.budgetHint}>
              Только жильё без комиссии для жильца. Если условия комиссии не
              указаны, объявление не попадёт в подборку.
            </p>
          )}
        </div>
        <details
          className="advanced-filters"
          ref={filterPanel}
          open={initialFiltersOpen}
          suppressHydrationWarning
          onToggle={(event) => {
            if (event.target === event.currentTarget)
              setFiltersOpen(event.currentTarget.open);
          }}
          onKeyDown={(event) => {
            if (
              event.key !== 'Escape' ||
              event.defaultPrevented ||
              !event.currentTarget.open ||
              !event.currentTarget.contains(event.target as Node) ||
              !window.matchMedia?.(mobileFilterViewport).matches
            )
              return;
            event.preventDefault();
            event.currentTarget.open = false;
            filterTrigger.current?.focus();
          }}
        >
          <summary
            ref={filterTrigger}
            onClick={(event) => {
              if (event.defaultPrevented || filterPanel.current?.open) return;
              if (window.matchMedia?.(mobileFilterViewport).matches) {
                // Allow the native details toggle and the mobile grid to settle.
                // Restoring an existing search must keep its saved scroll position.
                requestAnimationFrame(() => {
                  if (filterPanel.current?.open)
                    filterTrigger.current?.scrollIntoView?.({ block: 'start' });
                });
              }
              if (
                !filterContent.current ||
                !window.matchMedia?.(mobileFilterMotion).matches
              )
                return;
              animateFilterContent(
                filterContent.current,
                { opacity: [0.8, 1] },
                { duration: 0.18, ease: 'easeOut' },
              );
            }}
          >
            Ещё фильтры
            {filterButtons.length > 0 && (
              <span aria-label={`Применено фильтров: ${filterButtons.length}`}>
                {' '}
                · всего выбрано ({filterButtons.length})
              </span>
            )}
          </summary>
          <div className="filters" ref={filterContent}>
            {mobileFilters && (
              <div
                className={`${resultStyles.quickFilters} ${resultStyles.advancedLocation}`}
              >
                {geography}
              </div>
            )}
            <label className="check-row">
              <input
                type="checkbox"
                name="hasPhotos"
                value="true"
                defaultChecked={definition.hasPhotos === true}
              />
              Только с фото
            </label>
            {dealDraft === 'short_rent' && (
              <fieldset className="search-filter-section">
                <legend>
                  {acceptsGuests ? 'Даты аренды' : 'Период доступности'}
                </legend>
                <div className="section-fields">
                  <label>
                    {acceptsGuests ? 'Заезд' : 'Доступно с'}
                    <input
                      name="arrival"
                      type="date"
                      defaultValue={dateField(
                        typeof definition.attributes?.rental_available_from ===
                          'object'
                          ? definition.attributes.rental_available_from.max
                          : undefined,
                      )}
                    />
                  </label>
                  <label>
                    {acceptsGuests ? 'Выезд' : 'Доступно до'}
                    <input
                      name="departure"
                      type="date"
                      defaultValue={dateField(
                        typeof definition.attributes?.rental_available_until ===
                          'object'
                          ? definition.attributes.rental_available_until.min
                          : undefined,
                      )}
                    />
                  </label>
                  {acceptsGuests && (
                    <label>
                      Число гостей
                      <input
                        name="attribute:guest_capacity:min"
                        type="number"
                        min={1}
                        max={9999}
                        step={1}
                        defaultValue={
                          typeof definition.attributes?.guest_capacity ===
                          'object'
                            ? definition.attributes.guest_capacity.min
                            : undefined
                        }
                      />
                    </label>
                  )}
                </div>
              </fieldset>
            )}
            {!geoAreas && (
              <details className="search-filter-section">
                <summary>Расположение</summary>
                <div className="section-fields">
                  <label>
                    {rural ? 'Населённый пункт' : 'Город'}
                    {rural?.cityName ? (
                      <input readOnly value={rural.cityName} />
                    ) : (
                      <LocationInput
                        kind="city"
                        name="locality"
                        initial={definition.locality}
                        region={definition.regionCode}
                        onValueChange={setLocalityDraft}
                      />
                    )}
                  </label>
                </div>
              </details>
            )}
            <AdvancedFilters
              category={filterCategory}
              definition={definition}
              dealDraft={dealDraft}
              sellerControl={{ value: sellerDraft, onChange: setSellerDraft }}
              noCommission={budgetScope && budget.noCommission}
              areaInputs={area}
              onAreaChange={(end, value) => changeArea(areaScope, end, value)}
              plotInputs={areaDraft.plot}
              onPlotChange={(end, value) => changeArea('plot', end, value)}
              countryHouseScope={countryHouseScope}
              annualRentScope={annualRentScope}
              annualRentInputs={annualRent}
              onAnnualRentChange={changeAnnualRent}
              newBuildScope={
                dealDraft === 'sale' &&
                (categoryDraft === 'new_build' ||
                  categoryDraft === apartmentSaleGroup)
              }
              accessibilityScope={
                categoryDraft === apartmentSaleGroup ||
                supportsAccessibilitySearch(categoryDraft)
              }
              fixedDistrict={rural?.areaName ?? undefined}
              localityDraft={rural?.cityName ?? localityDraft}
              onReadyCategory={setAdvancedCategory}
              onMetroSelect={changeFilterDraft}
              onProjectSelect={changeFilterDraft}
            />
            {(panelRemoved.length > 0 || filterDraftChanged) && (
              <p className={resultStyles.resetSummary} id="reset-summary">
                {panelRemoved.length > 0 && (
                  <>
                    При сбросе снимутся условия:{' '}
                    {panelRemoved.map(({ label }) => label).join(' · ')}.{' '}
                  </>
                )}
                {filterDraftChanged && 'Неприменённые изменения сбросятся.'}
              </p>
            )}
            <div className={resultStyles.filterActions}>
              <Button
                type="button"
                aria-describedby={
                  panelRemoved.length || filterDraftChanged
                    ? 'reset-summary'
                    : undefined
                }
                onClick={() => resetFilters(panelReset)}
              >
                Сбросить фильтры
              </Button>
              <Button
                type="button"
                disabled={filterDraftChanged || isLoading || navigationPending}
                title={
                  filterDraftChanged ? 'Сначала примените фильтры' : undefined
                }
                onClick={(event) =>
                  run(event, 'Войдите, чтобы сохранить поиск', save)
                }
              >
                {isSaved ? saveLabel : 'Сохранить текущий поиск'}
              </Button>
              <Button
                type="submit"
                className="primary"
                aria-label={
                  approximateFilterCount
                    ? 'Смотреть объявления. ' + resultCount(filterCount)
                    : undefined
                }
                disabled={
                  advancedCategory !== filterCategory && hasSavedAttributes
                }
              >
                {filterCount?.total === 0
                  ? 'Применить фильтры'
                  : filterCount
                    ? approximateFilterCount
                      ? `Смотреть объявления (≈${listingNumber.format(filterCount.total)})`
                      : 'Смотреть ' + resultCount(filterCount)
                    : 'Показать результаты'}
              </Button>
            </div>
          </div>
        </details>
        {rangeError && !priceError && !budgetError && (
          <p className={resultStyles.rangeError} role="alert">
            {rangeError.message}
          </p>
        )}
      </form>
    );
  }
  return (
    <>
      {dialog}
      <h1>{title}</h1>
      {children}
      {compactCatalog ? (
        <RegionalFilters>{renderSearchForm()}</RegionalFilters>
      ) : (
        renderSearchForm()
      )}
      {undo && undo.target === filterSnapshot(definition) && (
        <div className={resultStyles.undo} role="status">
          Фильтры изменены
          <Button type="button" onClick={() => update(undo.before)}>
            Отменить сброс
          </Button>
        </div>
      )}
      {mode === 'map' ? (
        <div className={resultStyles.mapFilterStrip}>{appliedFilters}</div>
      ) : (
        appliedFilters
      )}
      {mode === 'list' && (
        <div
          className={`toolbar ${resultStyles.listToolbar}`}
          role="group"
          aria-label="Вид выдачи"
        >
          <Button
            aria-pressed={mode === 'list'}
            onClick={() => {
              update({ ...definition }, 'list');
              track({ type: 'mode_changed', mode: 'list' });
            }}
          >
            Список
          </Button>
          <Button
            aria-pressed={false}
            onClick={() => {
              scrollToMapRequested.current = true;
              update(definition, 'map');
              track({ type: 'mode_changed', mode: 'map' });
            }}
          >
            Карта
          </Button>
        </div>
      )}
      {notice && <p role="status">{notice}</p>}
      <div
        className={
          mode === 'map'
            ? [resultStyles.layout, sidebarHidden && resultStyles.expanded]
                .filter(Boolean)
                .join(' ')
            : undefined
        }
      >
        {mode === 'map' && (
          <div className={resultStyles.mapColumn}>
            <MapPanel
              navigation={
                <div className={resultStyles.toolbar}>
                  <button
                    type="button"
                    className={resultStyles.sidebarToggle}
                    title={sidebarHidden ? 'Показать панель' : 'Скрыть панель'}
                    aria-label={
                      sidebarHidden ? 'Показать панель' : 'Скрыть панель'
                    }
                    aria-controls="map-listings"
                    aria-expanded={!sidebarHidden}
                    onClick={() => {
                      setHoveredId(null);
                      setSidebarHidden(!sidebarHidden);
                    }}
                  >
                    <MapIcon name={sidebarHidden ? 'expand' : 'collapse'} />
                    <span>
                      {sidebarHidden ? 'Показать панель' : 'Скрыть панель'}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => update(definition, 'list')}
                  >
                    <MapIcon name="list" />
                    <span>Список</span>
                  </button>
                </div>
              }
              highlighted={
                sidebarHidden || hoveredId === focusedListing?.id
                  ? undefined
                  : visiblePage?.items.find(
                      (item): item is LocatedListing =>
                        item.id === hoveredId && hasPoint(item),
                    )
              }
              focusedListing={focusedListing}
              initialView={returnView}
              onViewChange={(view) => {
                camera.current = view;
              }}
              onCanvasReady={revealMap}
              definition={routeDefinition}
              onTravelTime={(travelTime) => {
                const next = { ...definition, travelTime };
                delete next.bounds;
                delete next.polygon;
                update(next);
              }}
              onBounds={(bounds, polygon) =>
                update(searchAreaDefinition({ ...definition, bounds, polygon }))
              }
              onSelect={(ids) => {
                setFocusedListing(undefined);
                setSidebarHidden(false);
                void selectMarkers(ids);
              }}
              onShowList={() => update(definition, 'list')}
            />
          </div>
        )}
        <div
          id="map-listings"
          hidden={mode === 'map' && sidebarHidden}
          className={mode === 'map' ? resultStyles.results : undefined}
        >
          {visibleError && (
            <div role="alert">
              <p>{visibleError}</p>
              <Button
                onClick={() =>
                  selection
                    ? selectMarkers(selection.ids)
                    : update({ ...definition })
                }
              >
                Повторить
              </Button>
            </div>
          )}
          {isLoading && (
            <div className="skeleton" role="status">
              Загрузка объявлений…
            </div>
          )}
          {selection && (
            <Button onClick={() => setSelection(null)}>
              Показать все в области
            </Button>
          )}
          <div className={resultStyles.resultOrder}>
            {!isLoading && !visibleError && visiblePage && (
              <p
                ref={pageHeading}
                tabIndex={-1}
                role="status"
                aria-label="Количество объявлений"
              >
                {resultCount(visiblePage)}
              </p>
            )}
            <label className={resultStyles.sortControl}>
              <span aria-hidden="true">⇅</span>
              <select
                aria-label="Сортировка"
                value={definition.sort ?? 'relevance'}
                onChange={(event) => {
                  const sort = event.target.value as NonNullable<
                    SearchDefinition['sort']
                  >;
                  const form = filterForm.current;
                  if (filterDraftChanged && form) {
                    if (form.reportValidity()) submitFilters(form, sort);
                  } else {
                    update({ ...definition, sort });
                  }
                }}
              >
                {Object.entries(sortOptions).map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
          </div>
          {!isLoading && !visibleError && visiblePage && (
            <>
              {mode === 'list' &&
                visiblePage.total > 0 &&
                definition.dealType === 'sale' &&
                (!definition.category ||
                  definition.category === 'apartment') && (
                  <nav
                    className={resultStyles.relatedSearches}
                    aria-label="Другие варианты поиска"
                  >
                    <Link
                      href={catalogHref({
                        ...definition,
                        category: 'new_build',
                        cursor: undefined,
                      })}
                    >
                      Квартиры в новостройках
                    </Link>
                    <Link
                      href={catalogHref({
                        ...definition,
                        category: 'secondary',
                        cursor: undefined,
                      })}
                    >
                      Квартиры во вторичке
                    </Link>
                  </nav>
                )}
              {visiblePage.items.length === 0 ? (
                definition.dealType === 'short_rent' &&
                definition.attributes?.rental_available_from &&
                definition.attributes?.rental_available_until ? (
                  <div>
                    <p>На выбранные даты объявления не найдены.</p>
                    <Button
                      onClick={() => {
                        const attributes = { ...definition.attributes };
                        delete attributes.rental_available_from;
                        delete attributes.rental_available_until;
                        delete attributes.rental_minimum_nights;
                        update({ ...definition, attributes }, mode, true);
                      }}
                    >
                      Искать без дат
                    </Button>
                  </div>
                ) : canBroadenSearch ? (
                  <div className={resultStyles.emptyRefinements}>
                    <p>Объявления не найдены.</p>
                    <p id="refinement-summary">
                      Снимутся условия:{' '}
                      {removed.map(({ label }) => label).join(' · ')}
                    </p>
                    {removed.length > 1 &&
                      removed.map(({ key, part, label }) => (
                        <Button
                          key={key}
                          type="button"
                          onClick={() =>
                            resetFilters(removeFilter(definition, part))
                          }
                        >
                          Снять только «{label}»
                        </Button>
                      ))}
                    <Button
                      type="button"
                      aria-describedby="refinement-summary"
                      onClick={() => resetFilters(broaderSearch)}
                    >
                      Убрать уточняющие фильтры
                    </Button>
                  </div>
                ) : (
                  <p>
                    Объявления не найдены. Измените фильтры или область поиска.
                  </p>
                )
              ) : (
                <div
                  className={
                    mode === 'list'
                      ? 'cards ' + resultStyles.listCards
                      : 'cards'
                  }
                >
                  {displayedItems.map((item) => (
                    <Card
                      key={item.id}
                      listing={item}
                      onHighlight={mode === 'map' ? setHoveredId : undefined}
                      searchContext={{
                        definition: urlDefinition,
                        mode,
                        ...(filterPanel.current?.open && { filters: '1' }),
                      }}
                      onOpenResult={(photoId) =>
                        rememberResult(item.id, photoId)
                      }
                      initialPhotoId={
                        restoredPhoto?.listingId === item.id
                          ? restoredPhoto.photoId
                          : undefined
                      }
                      actions={
                        <div className={resultStyles.objectActions}>
                          {!hasPoint(item) ? (
                            mode === 'list' && (
                              <small>Координаты не уточнены</small>
                            )
                          ) : mode === 'map' ? (
                            <button
                              type="button"
                              className={iconStyles.mapAction}
                              onClick={() =>
                                setFocusedListing({
                                  id: item.id,
                                  title: item.title,
                                  latitude: item.latitude,
                                  longitude: item.longitude,
                                })
                              }
                            >
                              <MapIcon name="pin" />
                              На карте
                            </button>
                          ) : (
                            <Link
                              className={iconStyles.mapAction}
                              prefetch={false}
                              href={{
                                pathname: '/listings/' + item.id,
                                query: {
                                  showMap: '1',
                                  definition: urlDefinition,
                                  mode,
                                  ...(filterPanel.current?.open && {
                                    filters: '1',
                                  }),
                                },
                                hash: 'object-map',
                              }}
                              onNavigate={() =>
                                rememberResult(item.id, undefined)
                              }
                            >
                              <MapIcon name="pin" />
                              На карте
                            </Link>
                          )}
                          {mode === 'map' &&
                            (item.overview?.callsAllowed ||
                              item.overview?.messagesAllowed) && (
                              <Link
                                className={resultStyles.contact}
                                prefetch={false}
                                target="_blank"
                                rel="noopener"
                                href={{
                                  pathname: '/listings/' + item.id,
                                  query: { definition: urlDefinition, mode },
                                  hash: 'seller-contact',
                                }}
                              >
                                Связаться
                              </Link>
                            )}
                          {mode === 'list' && (
                            <div className={resultStyles.rowActions}>
                              <button
                                type="button"
                                className={iconStyles.action}
                                aria-label="Сравнить"
                                data-tip="Сравнить"
                                onClick={(event) =>
                                  run(
                                    event,
                                    'Войдите, чтобы сравнить объявления',
                                    async () => {
                                      await api(
                                        'v1/account/collections/compare',
                                        'POST',
                                        { listingId: item.id },
                                      );
                                      setNotice('Добавлено в сравнение.');
                                    },
                                  )
                                }
                              >
                                <MapIcon name="compare" />
                              </button>
                              <ListingRowNote listingId={item.id} />
                            </div>
                          )}
                        </div>
                      }
                    />
                  ))}
                </div>
              )}
              {!selection &&
                page &&
                (page.cursor || (mode === 'list' && starts.length > 1)) && (
                  <>
                    {pagination?.page === page && pagination.error && (
                      <p role="alert">{pagination.error}</p>
                    )}
                    {mode === 'map' ? (
                      <Button
                        disabled={loadingMore}
                        onClick={() => void loadMore(page)}
                      >
                        {loadingMore ? 'Загружаем…' : 'Показать ещё'}
                      </Button>
                    ) : (
                      <nav
                        className={resultStyles.pages}
                        aria-label="Страницы объявлений"
                      >
                        <Button
                          disabled={loadingMore || currentPage === 0}
                          onClick={() => {
                            revealPage.current = true;
                            setChosenPage(currentPage - 1);
                          }}
                        >
                          Назад
                        </Button>
                        {starts.map(
                          (_, index) =>
                            (index === 0 ||
                              Math.abs(index - currentPage) <= 2 ||
                              index === starts.length - 1) && (
                              <Button
                                key={index}
                                aria-label={'Страница ' + (index + 1)}
                                aria-current={
                                  index === currentPage ? 'page' : undefined
                                }
                                disabled={loadingMore}
                                onClick={() => {
                                  revealPage.current = index !== currentPage;
                                  setChosenPage(index);
                                }}
                              >
                                {index + 1}
                              </Button>
                            ),
                        )}
                        <Button
                          disabled={
                            loadingMore ||
                            (currentPage === starts.length - 1 && !page.cursor)
                          }
                          onClick={() => {
                            revealPage.current = true;
                            if (currentPage < starts.length - 1)
                              setChosenPage(currentPage + 1);
                            else {
                              setChosenPage(null);
                              void loadMore(page);
                            }
                          }}
                        >
                          {loadingMore ? 'Загружаем…' : 'Далее'}
                        </Button>
                      </nav>
                    )}
                  </>
                )}
            </>
          )}
        </div>
      </div>
      {mode === 'list' && showBackToTop && (
        <a
          className={resultStyles.backToTop}
          href="#page-top"
          aria-label="Наверх, к поиску"
        >
          <span aria-hidden="true">↑</span> Наверх
        </a>
      )}
    </>
  );
}
