import { listingMetrics } from '../analytics/listing-metrics';
import { listingPhotoOrder } from '../media/photo-order';
import {
  bonusHighlightUntil,
  bonusShowcaseSlots,
} from '../commerce/bonus-signals';
import { readRoomDetails } from '../catalog/catalog';
import { publicRentalTerms } from '../listings/listings';
import { nearbyPredicate, publicOfferSource } from './nearby';
import {
  isCommercialInfrastructureCode,
  isLongRentHousing,
  longRentDurationCategories,
  rentalMoveInAmount,
  rentalNoCommission,
  supportsHouseOffer,
  type SearchMapResult,
  type TravelArea,
} from '@raui/types/product';
import {
  hasLongRentDurationScope,
  longRentDurationSchema,
} from '../../common/long-rent-duration';
import {
  newBuildFactsOf,
  newBuildFactsSelect,
  publicNewBuildAttributes,
  type NewBuildFactsRow,
} from '../../common/new-build-facts';
import {
  isRoomAttribute,
  publicRoomAttributes,
} from '../../common/room-attributes';
import {
  availableCountryGasSources,
  countryGasSource,
  validCountryPropertyAttribute,
} from '../../common/country-property-attributes';
import { validCommercialOfficeAttribute } from '../../common/commercial-office-attributes';
import { validAccessibilityAttribute } from '../../common/accessibility-attributes';
import { readCommercialLeaseType } from '../../common/commercial-lease-type';
import { TravelAreas } from '../geo/travel-time';
import {
  EmptyGeoLayers,
  GeoLayersModule,
  GeoLayersProvider,
} from '../geo/layers';
import {
  paidPlacementProjection,
  PaidPlacementSignal,
} from '../commerce/placements';
import {
  Body,
  Controller,
  Get,
  Query,
  Injectable,
  Module,
  Post,
  BadRequestException,
  ServiceUnavailableException,
  ConflictException,
  NotFoundException,
  ForbiddenException,
  Patch,
  Param,
} from '@nestjs/common';
import { z } from 'zod';
import { GeoModule } from '../geo/geo';
import { RegionCatalogue, regionCodeSchema } from '../geo/regions';
import {
  assertSearchRegions,
  districtLookupItem,
  geoAreaSql,
  localityAlternatives,
  locationLookupQuery,
} from './geography';
import {
  CurrentActor,
  type Actor,
  Public,
  parse,
  hash,
  uuid,
} from '../../common/security';
import { Database, Sql } from '../database/database';
import {
  PaidPlacementModule,
  PaidPlacementService,
} from '../commerce/placements';
import {
  Organizations,
  OrganizationsModule,
} from '../organizations/organizations';
import {
  professionalDetails,
  professionalDisplayName,
  professionalProfileInput,
  professionalPublicationInput,
  professionalService,
  professionalSpecialization,
  type ProfessionalFacts,
  type ProfessionalCard,
  type ProfessionalNameParts,
} from '../professional/directory';
import { Audit, AuditModule } from '../audit/audit';
import {
  ProfessionalReviewsController,
  ProfessionalReviews,
  professionalRating,
  publicProfessionalRating,
  recentProfessionalReviewExcerpt,
} from '../professional/reviews';
import { effectiveMode, selectedPhones } from '../listings/public-contact-sql';
import {
  visibleProfessionals,
  canManagePersonalCard,
  ownerPublished,
  profileRegistrationMonth,
  publicAffiliatedAgencies,
  professionalListingOwner,
  publicProfessionalListingCount,
} from '../professional/public-profile-visibility';
import {
  ProfessionalProfileImageController,
  ProfessionalProfileImages,
} from '../professional/profile-image';
import { StorageModule } from '../media/storage';
import {
  ruralNode,
  ruralNodes,
  ruralPage,
  ruralSql,
  ruralIndexFilters,
  ruralIds,
  partTest,
} from './rural-catalog';
import { SearchIndex, listingMapping } from './index';
import {
  apartmentsForSaleCategories,
  commercialCoworkingType,
  districtSelection,
  searchSchema,
  effectiveSort,
  indexQuery,
  sortSpec,
  SearchInput,
  attributeFilters,
  isConfirmedAttributeFilter,
  isEnumSearchAttribute,
  indexedMetroCodes,
  metroSlotFilters,
  primaryMetroCodes,
  projectLookupQuery,
  selectedDealTerms,
  searchPriceRanges,
} from './contracts';
export interface PublicRow {
  id: string;
  title: string;
  description: string;
  price: number;
  price_per_m2: number | null;
  deal_type: string;
  category: string;
  address: string;
  locality: string;
  district: string;
  longitude: number | null;
  latitude: number | null;
  attributes: Record<string, unknown>;
  published_at: Date;
  seller_type: string;
  developer_id?: string | null;
  complex_id?: string | null;
  source_type: string;
  bonus_bumped_at?: Date | null;
  [key: string]: unknown;
}

function profileChanged() {
  return new ConflictException({
    code: 'professional_profile_changed',
    message: 'Карточка уже изменилась. Обновите её и сверьте данные.',
  });
}

const professionalPageInput = z
  .string()
  .regex(/^[1-9][0-9]{0,8}$/)
  .transform(Number)
  .default(1);
const professionalNameSearch = z
  .string()
  .trim()
  .max(120)
  .refine((value) => !value.includes('\0'))
  .default('');
interface RentalPaymentRow {
  rental_payment?: Record<string, unknown> | null;
}
interface IndexedRow extends PublicRow, NewBuildFactsRow, RentalPaymentRow {
  availability_confirmed_at?: Date | null;
  organization_kind?: string | null;
  sale_type?: string | null;
  house_offer?: string | null;
  commercial_lease_type?: string | null;
  prepayment?: string | null;
  long_rent_duration?: string | null;
  has_photos?: boolean;
}
const sitemapScope = z.enum(['listings', 'professionals']).default('listings');
const sitemapSources = {
  listings:
    'SELECT id,published_at,deal_type,category FROM public_search_listings',
  professionals: `SELECT DISTINCT p.id,p.published_at ${visibleProfessionals}`,
};
const countrysideSale =
  "v.deal_type='sale' AND v.category IN ('house','land','townhouse')";
const smallSearchPhoto = 'public_search_photo(m.kind,m.state,m.variants)';
const hasPublicSearchPhoto = (listingId: string) =>
  `EXISTS(SELECT 1 FROM media m WHERE m.listing_id=${listingId} AND ${smallSearchPhoto})`;
// Keep private seller terms (including partner rewards) out of the search pipeline.
const rentalPaymentSelect = (alias: 'l' | 'terms') =>
  `CASE WHEN ${alias}.deal_type='long_rent' THEN jsonb_strip_nulls(jsonb_build_object(
    'deposit',${alias}.terms->'deposit',
    'prepayment',${alias}.terms->'prepayment',
    'commission',${alias}.terms->'commission',
    'commissionFixed',${alias}.terms->'commissionFixed',
    'commissionPayer',${alias}.terms->'commissionPayer',
    'utilitiesIncluded',${alias}.terms->'utilitiesIncluded',
    'utilitiesByMeter',${alias}.terms->'utilitiesByMeter',
    'utilitiesFullBill',${alias}.terms->'utilitiesFullBill',
    'vacantFrom',${alias}.terms->'vacantFrom'
  )) END`;

type RentalOffer = Pick<PublicRow, 'category' | 'deal_type' | 'price'>;
// Match the public detail page. Keep the internal role for legacy search filters only.
function publicSellerType(role: string) {
  return ['owner', 'agent', 'agency', 'developer'].includes(role)
    ? role
    : 'other';
}
function rentalBudgetOf(row: RentalOffer, payment: RentalPaymentRow) {
  if (
    !isLongRentHousing(row.deal_type, row.category) ||
    !payment.rental_payment
  )
    return {};
  const rentalTerms = publicRentalTerms(
    'long_rent',
    payment.rental_payment,
    row.category,
  );
  const moveInAmount = rentalMoveInAmount(row.price, rentalTerms);
  const noCommission = rentalNoCommission(rentalTerms);
  return {
    ...(Object.keys(rentalTerms).length && { rentalTerms }),
    ...(moveInAmount !== null && { moveInAmount }),
    ...(noCommission !== undefined && { noCommission }),
  };
}

function matchesRentalBudget(
  row: RentalOffer & RentalPaymentRow,
  input: SearchInput,
) {
  const { moveInAmount, noCommission } = rentalBudgetOf(row, row);
  return (
    (input.moveInMax === undefined ||
      (moveInAmount !== undefined && moveInAmount <= input.moveInMax)) &&
    (!input.noCommission || noCommission === true)
  );
}
const indexedListings = (
  includeFilters = false,
) => `SELECT visible.*, project.developer_id, project.complex_id,
    (SELECT bump.started_at FROM bonus_promotion_activations bump
     WHERE bump.listing_id=visible.id AND bump.kind='bump'
       AND bump.started_at>=visible.published_at
     ORDER BY bump.started_at DESC LIMIT 1) AS bonus_bumped_at
    ${
      includeFilters
        ? `,
      CASE WHEN visible.deal_type='sale' THEN terms.terms->>'saleType' END AS sale_type,
      CASE WHEN visible.category='house' AND visible.deal_type IN ('sale', 'long_rent')
        AND terms.terms->>'houseOffer' IN ('whole', 'part') THEN terms.terms->>'houseOffer' END AS house_offer,
      terms.terms->>'commercialLeaseType' AS commercial_lease_type,
      CASE WHEN visible.deal_type='long_rent' THEN terms.terms->>'prepayment' END AS prepayment,
      CASE WHEN visible.deal_type='long_rent' THEN terms.terms->>'longRentDuration' END AS long_rent_duration,
      ${rentalPaymentSelect('terms')} AS rental_payment,
      terms.availability_confirmed_at,
      org.kind AS organization_kind,
      ${newBuildFactsSelect},
      ${hasPublicSearchPhoto('visible.id')} AS has_photos`
        : ''
    }
  FROM public_search_listings visible
  LEFT JOIN listing_project_search_links project ON project.listing_id=visible.id
  ${
    includeFilters
      ? `JOIN listings terms ON terms.id=visible.id
    LEFT JOIN organizations org ON org.id=terms.organization_id
    LEFT JOIN listing_new_build_facts new_build ON new_build.listing_id=visible.id`
      : ''
  }`;

const contactActionFields = `'callsAllowed',(${effectiveMode}<>'messages' AND EXISTS(SELECT 1 ${selectedPhones})),
  'messagesAllowed',(${effectiveMode}<>'calls' AND NOT EXISTS(SELECT 1 FROM public_professional_profiles pref
    WHERE (pref.agent_id=l.seller_id OR pref.agency_id=l.organization_id) AND NOT pref.allow_chat))`;

const mapLimit = 2000;
// SearchIndex.write keeps the keyword sort key equal to the document ID.
// Skip stored fields but reject an incomplete or ambiguous result before SQL.
const mapResponse = z.object({
  timed_out: z.literal(false),
  terminated_early: z.literal(false).optional(),
  _shards: z.object({
    total: z.int().positive(),
    successful: z.int().nonnegative(),
    failed: z.literal(0),
  }),
  hits: z.object({
    total: z.object({
      relation: z.literal('eq'),
      value: z.int().nonnegative(),
    }),
    hits: z.array(z.object({ sort: z.tuple([uuid]) })).max(mapLimit),
  }),
});

function mapCandidates(response: unknown) {
  const parsed = mapResponse.safeParse(response);
  if (!parsed.success)
    throw new ServiceUnavailableException('Incomplete map search');
  const { _shards, hits } = parsed.data;
  const ids = hits.hits.map((hit) => hit.sort[0]);
  const total = hits.total.value;
  if (
    _shards.successful !== _shards.total ||
    ids.length !== Math.min(total, mapLimit) ||
    ids.some((id, i) => i > 0 && id <= ids[i - 1]!)
  )
    throw new ServiceUnavailableException('Incomplete map search');
  return { ids, truncated: total > mapLimit };
}

type MarkerRow = Pick<PublicRow, 'id' | 'price'> & {
  longitude: number;
  latitude: number;
};

const streetType =
  /(?:^|\s)(?:улица|ул\.?|переулок|пер\.?|проспект|пр-кт|пр-т|шоссе|ш\.|бульвар|бул\.|б-р|набережная|наб\.|проезд|пр-д|аллея|площадь|пл\.|тупик|тракт|линия)(?=\s|$)/iu;

function streetSortKey(address: string, locality: string) {
  const parts = address.split(',').map((part) => part.trim());
  const localityIndex = parts.findIndex((part) => part === locality);
  const street =
    parts.find((part) => streetType.test(part)) ??
    (localityIndex !== -1 && parts.length > localityIndex + 2
      ? parts.at(-2)
      : undefined);
  return (
    street
      ?.replace(streetType, ' ')
      .trim()
      .toLowerCase()
      .replaceAll('ё', 'е') || null
  );
}

function roomLayoutOf(row: Pick<PublicRow, 'attributes' | 'category'>) {
  const details = readRoomDetails(row.attributes.room_details);
  const roomCount =
    row.category === 'room' ? details?.length : row.attributes.rooms;
  if (details?.some((room) => room.layout === 'passage'))
    return 'Есть проходные';
  if (
    details?.length &&
    details.length === roomCount &&
    details.every((room) => room.layout === 'isolated')
  )
    return 'Все изолированные';
}

export function documentOf(row: IndexedRow) {
  const { moveInAmount, noCommission } = rentalBudgetOf(row, row);
  const newBuild = newBuildFactsOf(row);
  const commercialLeaseType = readCommercialLeaseType(
    row.commercial_lease_type,
    row.deal_type,
    row.category,
  );
  const duration = hasLongRentDurationScope(row.deal_type, row.category)
    ? longRentDurationSchema.safeParse(row.long_rent_duration).data
    : undefined;
  return {
    id: row.id,
    title: row.title,
    description: row.description,
    address: row.address,
    street_sort: streetSortKey(row.address, row.locality),
    category: row.category,
    deal_type: row.deal_type,
    ...(row.sale_type && { sale_type: row.sale_type }),
    ...(row.house_offer && { house_offer: row.house_offer }),
    ...(commercialLeaseType && { commercial_lease_type: commercialLeaseType }),
    ...(row.prepayment && { prepayment: row.prepayment }),
    ...(duration && { long_rent_duration: duration }),
    ...(moveInAmount !== undefined && { move_in_amount: moveInAmount }),
    ...(noCommission !== undefined && { no_commission: noCommission }),
    ...(row.availability_confirmed_at && {
      availability_confirmed_at: row.availability_confirmed_at,
    }),
    ...(newBuild?.completionStatus && {
      new_build_completion_status: newBuild.completionStatus,
    }),
    ...(newBuild?.completionYear !== undefined && {
      new_build_completion_year: newBuild.completionYear,
    }),
    ...(newBuild?.finish && { new_build_finish: newBuild.finish }),
    ...(newBuild?.saleContract && {
      new_build_sale_contract: newBuild.saleContract,
    }),
    ...(row.has_photos && { has_photos: true }),
    price: row.price,
    price_per_m2: row.price_per_m2,
    area: typeof row.attributes.area === 'number' ? row.attributes.area : null,
    region_code: row.region_code ?? null,
    locality: row.locality,
    district: row.district,
    published_at: row.published_at,
    ...(row.bonus_bumped_at && { bonus_bumped_at: row.bonus_bumped_at }),
    seller_type: row.organization_kind ?? row.seller_type,
    ...(row.developer_id && { developer_id: row.developer_id }),
    ...(row.complex_id && { complex_id: row.complex_id }),
    source_type: row.source_type,
    ...(row.longitude != null &&
      row.latitude != null && {
        location: { lon: row.longitude, lat: row.latitude },
      }),
    attributes: Object.entries<unknown>({
      ...publicRoomAttributes(row.attributes, row.category, row.deal_type),
      room_layout: roomLayoutOf(row),
    })
      .filter(
        ([k, v]) =>
          ((attributeFilters as readonly string[]).includes(k) ||
            indexedMetroCodes.has(k) ||
            isCommercialInfrastructureCode(k)) &&
          validCountryPropertyAttribute(k, v, row.category) &&
          validCommercialOfficeAttribute(k, v, row.category) &&
          validAccessibilityAttribute(k, v, row.category) &&
          ['number', 'boolean', 'string'].includes(typeof v),
      )
      .map(([code, v]) => ({
        code,
        [typeof v === 'string' ? 'keyword' : typeof v]: v,
      })),
  };
}

@Injectable()
export class Search {
  private readonly requestAreas = new WeakMap<
    SearchInput,
    Promise<TravelArea>
  >();
  constructor(
    readonly db: Database,
    readonly index: SearchIndex,
    readonly paidPlacements: PaidPlacementService,
    readonly regions: RegionCatalogue,
    readonly organizations: Organizations,
    readonly travelAreas: TravelAreas = new TravelAreas(db),
    readonly geoLayers: GeoLayersProvider = new EmptyGeoLayers(),
    private readonly audit: Audit = new Audit(db),
  ) {}
  private travelArea(input: SearchInput) {
    if (!input.travelTime) return undefined;
    const existing = this.requestAreas.get(input);
    if (existing) return existing;
    const calculated = this.travelAreas.resolve(input.travelTime);
    this.requestAreas.set(input, calculated);
    return calculated;
  }
  async publicRows(ids?: string[]) {
    return this.db.rows<PublicRow>(
      indexedListings() + (ids ? ' WHERE visible.id=ANY($1::uuid[])' : ''),
      ids ? [ids] : [],
    );
  }
  async ownProfessional(actor: Actor, agencyId?: string) {
    if (agencyId) {
      const permission = await this.organizations.permission(
        actor,
        agencyId,
        true,
      );
      if (permission.kind !== 'agency') throw new ForbiddenException();
    } else if (!(await canManagePersonalCard(this.db.pool, actor))) {
      throw new ForbiddenException();
    }
    const ownerColumn = agencyId ? 'agency_id' : 'agent_id';
    return {
      profile: await this.readProfessionalProfile(
        this.db.pool,
        ownerColumn,
        agencyId ?? actor.id,
        !agencyId && actor.role === 'agency',
      ),
    };
  }

  private async readProfessionalProfile(
    sql: Sql,
    ownerColumn: 'agency_id' | 'agent_id',
    id: string,
    owner: boolean,
  ) {
    const [profile] = await this.db.rows<
      ProfessionalFacts & {
        id: string;
        name: string;
        nameParts: ProfessionalNameParts | null;
        experienceYears?: number | null;
        published: boolean;
        visible: boolean;
        regionCodes: string[];
        imageId: string | null;
      }
    >(
      `SELECT p.id, p.image_id AS "imageId", p.display_name AS name, (p.published_at IS NOT NULL ${owner ? `AND ${ownerPublished}` : ''}) AS published,
              p.id IN (SELECT p.id ${visibleProfessionals}) AS visible,
              CASE WHEN p.name_first IS NOT NULL
                THEN jsonb_build_object('lastName',p.name_last,'firstName',p.name_first,'middleName',p.name_middle)
              END AS "nameParts",
              ${ownerColumn === 'agent_id' ? 'p.experience_years AS "experienceYears",' : ''}
              ${professionalDetails(true)}, rating.*,
              ARRAY(SELECT r.region_code FROM public_professional_regions r WHERE r.profile_id=p.id ORDER BY r.region_code) AS "regionCodes"
       FROM public_professional_profiles p CROSS JOIN LATERAL (${professionalRating('p.id')}) rating WHERE p.${ownerColumn}=$1`,
      [id],
      sql,
    );
    if (!profile) return null;
    // Only the editable form and visibility are versioned here. Images and
    // certificates have independent writes, and ratings can change at any time.
    const profileVersion = hash(
      JSON.stringify([
        profile.id,
        profile.name,
        profile.nameParts,
        profile.experienceYears,
        profile.regionCodes,
        profile.districts,
        profile.services,
        profile.specializations,
        profile.showRating,
        profile.allowChat,
        profile.about,
        profile.publicInn,
        profile.websiteUrl,
        profile.published,
      ]),
    );
    return { ...profile, profileVersion };
  }
  async saveProfessional(actor: Actor, body: unknown, agencyId?: string) {
    const ownerColumn = agencyId ? 'agency_id' : 'agent_id';
    const ownerId = agencyId ?? actor.id;
    const owner = !agencyId && actor.role === 'agency';
    const input = parse(professionalProfileInput, body);
    const { nameParts, experienceYears } = input;
    if (owner && input.published === true)
      throw new BadRequestException(
        'Сначала сохраните личную карточку, затем нажмите «Опубликовать».',
      );
    if (agencyId && nameParts)
      throw new BadRequestException('Укажите название агентства');
    if (agencyId && experienceYears !== undefined)
      throw new BadRequestException(
        'Стаж можно указать только в профиле агента',
      );
    const name = nameParts ? professionalDisplayName(nameParts) : input.name;
    const regions = [...new Set(input.regionCodes)];
    for (const region of regions) this.regions.assertConfigured(region);
    if (!agencyId && input.publicInn != null)
      throw new BadRequestException(
        'ИНН можно указать только в профиле агентства',
      );
    if (!agencyId && input.websiteUrl != null)
      throw new BadRequestException('Сайт можно указать в карточке агентства.');
    if (
      input.districts?.some(
        (district) => !regions.includes(district.regionCode),
      )
    )
      throw new BadRequestException(
        'Выберите регион для каждого района работы',
      );
    if (input.published && !regions.length)
      throw new BadRequestException('Select at least one work region');
    return this.db.transaction(async (sql) => {
      await this.assertProfessionalWrite(
        sql,
        actor,
        agencyId,
        input.published === true,
        input.expectedProfileVersion,
      );
      // Check visibility on the conflicting row itself, including a concurrent agency creation.
      const {
        rows: [profile],
      } = await sql.query<{ id: string }>(
        `INSERT INTO public_professional_profiles AS p
           (${ownerColumn},display_name,published_at,services,specializations,public_inn,about,show_rating,allow_chat,website_url,name_last,name_first,name_middle,experience_years)
         VALUES ($1,$2,CASE WHEN $3::boolean THEN now() END,COALESCE($4::text[],'{}'),COALESCE($5::text[],'{}'),$6,COALESCE($8::text,''),COALESCE($9::boolean,true),COALESCE($10::boolean,true),$11,$13,$14,$15,$17)
         ON CONFLICT (${ownerColumn}) DO UPDATE SET display_name=EXCLUDED.display_name,
           published_at=CASE WHEN $3::boolean IS NULL ${owner ? `AND ${ownerPublished}` : ''} THEN p.published_at ELSE EXCLUDED.published_at END,
           services=COALESCE($4,p.services),
           specializations=COALESCE($5,p.specializations),
           show_rating=COALESCE($9,p.show_rating),allow_chat=COALESCE($10,p.allow_chat),about=COALESCE($8,p.about),public_inn=CASE WHEN $7 THEN EXCLUDED.public_inn ELSE p.public_inn END,
           website_url=CASE WHEN $12 THEN EXCLUDED.website_url ELSE p.website_url END,
           name_last=CASE WHEN EXCLUDED.name_first IS NULL AND p.display_name=EXCLUDED.display_name THEN p.name_last ELSE EXCLUDED.name_last END,
           name_first=CASE WHEN EXCLUDED.name_last IS NULL AND p.display_name=EXCLUDED.display_name THEN p.name_first ELSE EXCLUDED.name_first END,
           name_middle=CASE WHEN EXCLUDED.name_first IS NULL AND p.display_name=EXCLUDED.display_name THEN p.name_middle ELSE EXCLUDED.name_middle END,
           experience_years=CASE WHEN $18::boolean THEN EXCLUDED.experience_years ELSE p.experience_years END
         WHERE $3::boolean IS NOT NULL OR p.published_at IS NULL OR $16::boolean ${owner ? `OR NOT ${ownerPublished}` : ''}
         RETURNING id`,
        [
          ownerId,
          name,
          input.published ?? null,
          input.services ? [...new Set(input.services)] : null,
          input.specializations ? [...new Set(input.specializations)] : null,
          input.publicInn ?? null,
          input.publicInn !== undefined,
          input.about ?? null,
          input.showRating ?? null,
          input.allowChat ?? null,
          input.websiteUrl ?? null,
          input.websiteUrl !== undefined,
          nameParts?.lastName ?? null,
          nameParts?.firstName ?? null,
          nameParts?.middleName ?? null,
          regions.length > 0,
          experienceYears ?? null,
          experienceYears !== undefined,
        ],
      );
      if (!profile)
        throw new BadRequestException('Select at least one work region');
      await sql.query(
        'DELETE FROM public_professional_regions WHERE profile_id=$1 AND NOT(region_code=ANY($2::text[]))',
        [profile.id, regions],
      );
      await sql.query(
        `INSERT INTO public_professional_regions AS r(profile_id,region_code,district_names)
         SELECT $1,region.code,ARRAY(SELECT DISTINCT name FROM jsonb_to_recordset($3::jsonb)
           AS d("regionCode" text,name text) WHERE d."regionCode"=region.code ORDER BY name)
         FROM unnest($2::text[]) AS region(code)
         ON CONFLICT(profile_id,region_code) DO UPDATE SET district_names=EXCLUDED.district_names
         WHERE $3::jsonb IS NOT NULL`,
        [
          profile.id,
          regions,
          input.districts === undefined
            ? null
            : JSON.stringify(input.districts),
        ],
      );
      return this.readProfessionalProfile(sql, ownerColumn, ownerId, owner);
    });
  }
  private async assertProfessionalWrite(
    sql: Sql,
    actor: Actor,
    agencyId: string | undefined,
    publish: boolean,
    expectedVersion: string | null | undefined,
  ) {
    const [user] = await this.db.rows(
      `SELECT id FROM users WHERE id=$1 AND active AND ($2::boolean OR (role=$4 AND role IN ('agent','agency')))
       AND (NOT $3::boolean OR (registration_approval_state='approved'
         AND email_verified_at IS NOT NULL AND phone_verified_at IS NOT NULL)) FOR SHARE`,
      [actor.id, Boolean(agencyId), publish, actor.role],
      sql,
    );
    if (!user || (!agencyId && !(await canManagePersonalCard(sql, actor))))
      throw new ForbiddenException();
    if (agencyId) {
      const permission = await this.organizations.permission(
        actor,
        agencyId,
        true,
        sql,
      );
      if (permission.kind !== 'agency') throw new ForbiddenException();
    }
    // Serialize even the first save, where there is no profile row to lock yet.
    // Legacy writes participate in the lock but omit the version precondition.
    const column = agencyId ? 'agency_id' : 'agent_id';
    const id = agencyId ?? actor.id;
    await sql.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))', [
      'professional-profile:' + column + ':' + id.toLowerCase(),
    ]);
    if (expectedVersion === undefined) return;
    const current = await this.readProfessionalProfile(
      sql,
      column,
      id,
      !agencyId && actor.role === 'agency',
    );
    if ((current?.profileVersion ?? null) !== expectedVersion)
      throw profileChanged();
  }
  async setProfessionalPublication(
    actor: Actor,
    body: unknown,
    agencyId?: string,
  ) {
    const { published, expectedProfileVersion, expectedImageId } = parse(
      professionalPublicationInput,
      body,
    );
    const ownerColumn = agencyId ? 'agency_id' : 'agent_id';
    const ownerId = agencyId ?? actor.id;
    const owner = !agencyId && actor.role === 'agency';
    return this.db.transaction(async (sql) => {
      await this.assertProfessionalWrite(
        sql,
        actor,
        agencyId,
        published,
        expectedProfileVersion,
      );
      const [profile] = await this.db.rows<{
        id: string;
        imageId: string | null;
        published: boolean;
      }>(
        `SELECT p.id,p.image_id AS "imageId",(p.published_at IS NOT NULL ${owner ? `AND ${ownerPublished}` : ''}) AS published
         FROM public_professional_profiles p WHERE ${ownerColumn}=$1 FOR UPDATE OF p`,
        [ownerId],
        sql,
      );
      if (!profile) throw new NotFoundException();
      if (published) {
        // The image writer locks this same row before changing image_id.
        if (
          expectedImageId !== undefined &&
          (expectedImageId?.toLowerCase() ?? null) !== profile.imageId
        )
          throw profileChanged();
        const [region] = await this.db.rows(
          'SELECT 1 FROM public_professional_regions WHERE profile_id=$1 LIMIT 1',
          [profile.id],
          sql,
        );
        if (!region)
          throw new BadRequestException('Select at least one work region');
      }
      if (profile.published !== published) {
        await sql.query(
          'UPDATE public_professional_profiles SET published_at=CASE WHEN $2::boolean THEN now() END WHERE id=$1',
          [profile.id, published],
        );
        if (owner) {
          await this.audit.record(
            sql,
            actor.id,
            published
              ? 'professional.owner.published'
              : 'professional.owner.withdrawn',
            'professional_profile',
            profile.id,
          );
        }
      }
      return this.readProfessionalProfile(sql, ownerColumn, ownerId, owner);
    });
  }
  async professionals(query: unknown) {
    const {
      regionCode,
      kind,
      page,
      q,
      service,
      specialization,
      district,
      agency,
    } = parse(
      z.object({
        regionCode: regionCodeSchema.optional(),
        kind: z.enum(['agent', 'agency']).optional(),
        agency: z.unknown().optional(),
        service: professionalService.optional(),
        specialization: professionalSpecialization.optional(),
        district: z.string().trim().max(100).default(''),
        q: professionalNameSearch,
        page: professionalPageInput,
      }),
      query,
    );
    if (regionCode) this.regions.assertConfigured(regionCode);
    const agencyId =
      kind === 'agent' ? parse(uuid.optional(), agency) : undefined;
    const offset = kind ? (page - 1) * 12 : 0;
    const [directory] = await this.db.rows<{
      items: (Partial<ProfessionalCard> & {
        id: string;
        name: string;
        kind: 'agent' | 'agency';
        reviewExcerpt?: string | null;
        experienceYears?: number | null;
        agencies?: { id: string; name: string }[];
        agencyCount?: number;
      })[];
      counts: { agent: number; agency: number };
      agencyFilter: { id: string; name: string } | null;
    }>(
      `WITH agency_filter AS (
        SELECT DISTINCT p.id,p.agency_id,p.display_name AS name
        ${visibleProfessionals} AND p.id=$9::uuid AND p.agency_id IS NOT NULL
      ), visible AS (
        SELECT DISTINCT p.id,p.agent_id,p.display_name AS name,
          CASE WHEN p.agent_id IS NOT NULL THEN 'agent' ELSE 'agency' END AS kind
        ${visibleProfessionals} AND ($1::text IS NULL OR r.region_code = $1)
          AND ($5::text='' OR strpos(professional_directory_text(p.display_name), professional_directory_text($5)) > 0
                           OR p.public_inn=$5)
          AND ($6::text IS NULL OR $6=ANY(p.services))
          AND ($7::text IS NULL OR $7=ANY(p.specializations))
          AND ($8::text='' OR EXISTS(SELECT 1 FROM unnest(r.district_names) AS district(name)
               WHERE strpos(professional_directory_text(district.name), professional_directory_text($8)) > 0))
          AND ($9::uuid IS NULL OR p.agent_id IS NULL OR EXISTS (
            SELECT 1 FROM agency_filter a JOIN memberships m ON m.organization_id=a.agency_id
            WHERE m.user_id=p.agent_id AND m.active
          ))
      ), ranked AS (
        SELECT *, row_number() OVER (PARTITION BY kind ORDER BY name, id) AS position
        FROM visible
      ), page_items AS (
        SELECT id,agent_id,name,kind,position FROM ranked
        WHERE ($2::text IS NULL OR kind = $2)
          AND position > $3::bigint AND position <= $4::bigint
      )
      SELECT (SELECT COALESCE(jsonb_agg(jsonb_build_object(
                'id', i.id, 'name', i.name, 'kind', i.kind
              ) || CASE WHEN $2::text IS NULL THEN '{}'::jsonb ELSE to_jsonb(details) END
              || CASE WHEN $2='agent' THEN (
                SELECT jsonb_build_object(
                  'experienceYears',p.experience_years,
                  'agencies',COALESCE(jsonb_agg(jsonb_build_object('id',a.id,'name',a.name) ORDER BY a.position)
                    FILTER (WHERE a.position<=2),'[]'::jsonb),
                  'agencyCount',count(*)::int
                )
                FROM (SELECT id,name,row_number() OVER (ORDER BY (id=$9::uuid) DESC,name,id) AS position
                      FROM (${publicAffiliatedAgencies('i.agent_id')}) affiliations) a
              ) ELSE '{}'::jsonb END
              ORDER BY i.kind,i.position), '[]'::jsonb)
              FROM page_items i JOIN public_professional_profiles p ON p.id=i.id
              CROSS JOIN LATERAL (SELECT p.image_id AS "imageId",${professionalDetails()},rating.*,
                CASE WHEN $2::text IS NOT NULL THEN ${recentProfessionalReviewExcerpt} END AS "reviewExcerpt",
                ${publicProfessionalListingCount} AS "listingCount"
                FROM (${publicProfessionalRating('p')}) rating) details) AS items,
             jsonb_build_object(
               'agent', count(*) FILTER (WHERE kind = 'agent'),
               'agency', count(*) FILTER (WHERE kind = 'agency')
             ) AS counts,
             (SELECT jsonb_build_object('id',id,'name',name) FROM agency_filter) AS "agencyFilter"
      FROM visible`,
      [
        regionCode ?? null,
        kind ?? null,
        offset,
        offset + 12,
        q,
        service ?? null,
        specialization ?? null,
        district,
        agencyId ?? null,
      ],
    );
    if (!directory)
      throw new Error('Professional directory query returned no result');
    const { agencyFilter, ...result } = directory;
    return {
      ...result,
      ...(agencyId && { agencyFilter }),
      hasMore: !!kind && offset + 12 < directory.counts[kind],
    };
  }
  async professionalAgencyOptions(query: unknown) {
    const { q, page } = parse(
      z.object({ q: professionalNameSearch, page: professionalPageInput }),
      query,
    );
    const pageSize = 12;
    const rows = await this.db.rows<{ id: string; name: string }>(
      `SELECT DISTINCT p.id,p.display_name AS name
       ${visibleProfessionals} AND p.agency_id IS NOT NULL
         AND ($1::text='' OR strpos(professional_directory_text(p.display_name), professional_directory_text($1)) > 0)
       ORDER BY name,id LIMIT $2::int OFFSET $3::bigint`,
      [q, pageSize + 1, (page - 1) * pageSize],
    );
    return { items: rows.slice(0, pageSize), hasMore: rows.length > pageSize };
  }
  async professionalTeam(id: string, query: unknown) {
    const { q, page } = parse(
      z.object({
        q: z
          .string()
          .trim()
          .max(100)
          .refine((value) => !value.includes('\0'))
          .default(''),
        page: professionalPageInput,
      }),
      query,
    );
    const pageSize = 12;
    const offset = (page - 1) * pageSize;
    const [team] = await this.db.rows<{
      items: (Pick<
        ProfessionalCard,
        'rating' | 'reviewCount' | 'writtenReviewCount' | 'imageId'
      > & {
        id: string;
        name: string;
        kind: 'agent';
      })[];
      total: number;
      matched: number;
    }>(
      `WITH agency AS (
         SELECT DISTINCT p.agency_id
         ${visibleProfessionals} AND p.id=$1 AND p.agency_id IS NOT NULL
       ), team AS (
         SELECT DISTINCT p.id,p.display_name AS name,p.image_id,p.show_rating,
           professional_directory_text(p.display_name) AS search_name
         ${visibleProfessionals} AND p.agent_id IS NOT NULL AND EXISTS (
           SELECT 1 FROM agency a JOIN memberships m ON m.organization_id=a.agency_id
           WHERE m.user_id=p.agent_id AND m.active
         )
       ), matched AS (
         SELECT * FROM team WHERE NOT EXISTS (
           SELECT 1 FROM unnest($2::text[]) AS query(term)
           WHERE strpos(search_name,professional_directory_text(term))=0
         )
       ), page_items AS (
         SELECT * FROM matched ORDER BY search_name,name,id LIMIT $4::int OFFSET $3::bigint
       )
       SELECT COALESCE((SELECT jsonb_agg(jsonb_build_object(
          'id',p.id,'name',p.name,'kind','agent','imageId',p.image_id,
          'rating',scores.rating,'reviewCount',scores."reviewCount",
          'writtenReviewCount',scores."writtenReviewCount"
        ) ORDER BY p.search_name,p.name,p.id)
        FROM page_items p CROSS JOIN LATERAL (${publicProfessionalRating('p')}) scores), '[]'::jsonb) AS items,
        (SELECT count(*)::int FROM team) AS total,
        (SELECT count(*)::int FROM matched) AS matched
       FROM agency`,
      [parse(uuid, id), q ? q.split(/\s+/u) : [], offset, pageSize],
    );
    if (!team) throw new NotFoundException();
    return { ...team, page, hasMore: offset + pageSize < team.matched };
  }
  async professional(
    id: string,
    region: unknown = undefined,
    page: unknown = undefined,
    requestedDeal: unknown = undefined,
  ) {
    if (!z.uuid().safeParse(id).success) throw new NotFoundException();
    const pageNumber = parse(professionalPageInput, page);
    const pageSize = 12;
    const regionCode = parse(regionCodeSchema.optional(), region);
    const deal = parse(z.enum(['sale', 'rent']).optional(), requestedDeal);
    if (regionCode) this.regions.assertConfigured(regionCode);
    const [profile] = await this.db.rows<
      ProfessionalCard & {
        id: string;
        name: string;
        kind: 'agent' | 'agency';
        experienceYears: number | null;
        agencies: { id: string; name: string }[];
        regionCodes: string[];
        listings: unknown[];
        listingDeals: ('sale' | 'rent')[];
        listingPortfolioCount: number;
        listingCount: number;
        listingPageCount: number;
        listingCountsByRegion: Record<string, number>;
      }
    >(
      `WITH profile AS (
        SELECT p.id, p.agent_id, p.agency_id, p.display_name AS name, p.image_id AS "imageId",p.show_rating,p.experience_years,
              ${professionalDetails()},
              CASE WHEN p.agent_id IS NULL THEN 'agency' ELSE 'agent' END AS kind,
              array_agg(r.region_code ORDER BY r.region_code) AS "regionCodes"
       ${visibleProfessionals} AND p.id = $1
       GROUP BY p.id, p.display_name, p.agent_id, p.agency_id
       ), scoped_listings AS (
         SELECT v.id, v.title, v.price, v.deal_type, v.address,
                v.attributes, v.published_at, v.region_code,
                CASE WHEN v.deal_type='sale' THEN 'sale' ELSE 'rent' END AS deal_group
         FROM profile
         JOIN listings l ON ${professionalListingOwner('profile')}
         JOIN public_search_listings v ON v.id = l.id
       ), inventory AS (
         SELECT count(*)::int AS "listingPortfolioCount",
                COALESCE(array_agg(DISTINCT deal_group ORDER BY deal_group DESC), '{}') AS "listingDeals"
         FROM scoped_listings
       ), filtered_listings AS (
         SELECT * FROM scoped_listings WHERE $5::text IS NULL OR deal_group=$5
       ), counts AS (
         SELECT region_code, count(*) AS total FROM filtered_listings GROUP BY region_code
       )
       SELECT profile.id, profile.name, profile.kind, profile."regionCodes", profile."imageId",
              profile.experience_years AS "experienceYears",
              profile.services,profile.specializations,profile.districts,profile.certificates,profile."certificateDocuments",profile."showRating",profile."allowChat",profile."officeAddresses",profile.about,profile."publicInn",profile."websiteUrl",rating.*,
              COALESCE((SELECT jsonb_agg(agency ORDER BY agency.name,agency.id)
                FROM (${publicAffiliatedAgencies('profile.agent_id')}) agency), '[]'::jsonb) AS agencies,
              COALESCE(listings.items, '[]'::jsonb) AS listings,
              inventory."listingDeals", inventory."listingPortfolioCount",
              (SELECT COALESCE(sum(total), 0)::int FROM counts) AS "listingCount",
              (SELECT ceil(COALESCE(sum(total), 0) / $4::int)::int
                 FROM counts WHERE $2::text IS NULL OR region_code = $2) AS "listingPageCount",
              (SELECT COALESCE(jsonb_object_agg(region_code, total)
                FILTER (WHERE region_code IS NOT NULL), '{}'::jsonb) FROM counts) AS "listingCountsByRegion"
       FROM profile CROSS JOIN inventory
       CROSS JOIN LATERAL (${publicProfessionalRating('profile')}) rating
       LEFT JOIN LATERAL (
         SELECT jsonb_agg(item ORDER BY item.published_at DESC, item.id DESC) AS items
         FROM (
           SELECT public.id, public.title, public.price, public.deal_type,
                  public.address, public.attributes, public.published_at,
                  COALESCE((
                    SELECT jsonb_build_array(jsonb_build_object(
                      'id', m.id, 'url', '/v1/media/' || m.id || '/small'
                    ))
                    FROM media m
                    WHERE m.listing_id = public.id AND m.state = 'ready'
                      AND m.kind = 'photo' AND m.variants ? 'small'
                    ORDER BY ${listingPhotoOrder} LIMIT 1
                  ), '[]'::jsonb) AS media
           FROM filtered_listings public
           WHERE ($2::text IS NULL OR public.region_code = $2)
           ORDER BY public.published_at DESC, public.id DESC LIMIT $4::int OFFSET $3::bigint
         ) item
       ) listings ON true`,
      [
        id,
        regionCode ?? null,
        (pageNumber - 1) * pageSize,
        pageSize,
        deal ?? null,
      ],
    );
    if (!profile) throw new NotFoundException();
    const { experienceYears, ...detail } = profile;
    return detail.kind === 'agent' ? { ...detail, experienceYears } : detail;
  }
  async regionCounts() {
    const rows = await this.db.rows<{
      region_code: string | null;
      overall: number;
      total: string;
      sale: string;
      rent: string;
      flat_sale: string;
      flat_rent: string;
    }>(
      `SELECT region_code, GROUPING(region_code) AS overall, count(*) AS total,
          count(*) FILTER (WHERE deal_type='sale') AS sale,
          count(*) FILTER (WHERE deal_type='long_rent') AS rent,
          count(*) FILTER (WHERE category=ANY($1::text[]) AND deal_type='sale') AS flat_sale,
          count(*) FILTER (WHERE category='apartment' AND deal_type='long_rent') AS flat_rent
       FROM public_search_listings
       GROUP BY GROUPING SETS ((region_code), ())`,
      [apartmentsForSaleCategories],
    );
    const national = rows.find((row) => row.overall === 1);
    if (!national) throw new Error('Public inventory totals unavailable');
    const regions = new Map(
      rows
        .filter((row) => row.region_code !== null)
        .map((row) => [row.region_code, row]),
    );
    return {
      items: this.regions.list().map(({ code }) => {
        const row = regions.get(code);
        return {
          code,
          count: Number(row?.total ?? 0),
          apartmentsForSale: Number(row?.flat_sale ?? 0),
          apartmentsForRent: Number(row?.flat_rent ?? 0),
        };
      }),
      totals: { sale: Number(national.sale), longRent: Number(national.rent) },
    };
  }
  countrysidePage(query: unknown) {
    const { path } = parse(
      z.object({ path: z.string().max(400).default('/') }).strict(),
      query,
    );
    const node = ruralNode(path);
    if (!node) throw new NotFoundException('Unknown countryside area');
    return ruralPage(node);
  }

  async countrysideInventory() {
    const scopes = ruralNodes.map((n) => ({
      key: n.key,
      region: n.regionCode,
      areas: n.areas,
      cities: n.cities,
      categories: n.categories,
      offer: n.offer,
      pattern: n.pattern,
    }));
    const streetCities = [
      ...new Set(ruralNodes.filter((n) => n.pattern).flatMap((n) => n.cities)),
    ];
    // Aggregate public inventory once. Retain individual addresses only for the
    // settlements with street-level archive pages.
    const rows = await this.db.rows<{ key: string }>(
      `WITH stock AS MATERIALIZED (
        SELECT DISTINCT v.region_code, translate(lower(btrim(v.district)),'АБВГДЕЁЖЗИЙКЛМНОПРСТУФХЦЧШЩЪЫЬЭЮЯё','абвгдеежзийклмнопрстуфхцчшщъыьэюяе') area,
          translate(lower(btrim(v.locality)),'АБВГДЕЁЖЗИЙКЛМНОПРСТУФХЦЧШЩЪЫЬЭЮЯё','абвгдеежзийклмнопрстуфхцчшщъыьэюяе') city, v.category,
          COALESCE(l.terms->>'houseOffer'='part',false) part,
          CASE WHEN translate(lower(btrim(v.locality)),'АБВГДЕЁЖЗИЙКЛМНОПРСТУФХЦЧШЩЪЫЬЭЮЯё','абвгдеежзийклмнопрстуфхцчшщъыьэюяе')=ANY($2::text[])
            THEN translate(lower(v.address),'АБВГДЕЁЖЗИЙКЛМНОПРСТУФХЦЧШЩЪЫЬЭЮЯё','абвгдеежзийклмнопрстуфхцчшщъыьэюяе') END address
        FROM public_search_listings v JOIN listings l ON l.id=v.id
        WHERE ${countrysideSale})
       , scopes AS (SELECT * FROM jsonb_to_recordset($1::jsonb)
         AS s(key text,region text,areas text[],cities text[],categories text[],offer text,pattern text))
       SELECT '/' AS key WHERE EXISTS (SELECT 1 FROM stock)
       UNION ALL
       SELECT DISTINCT s.key FROM scopes s JOIN stock p ON p.region_code=s.region
       WHERE p.category=ANY(s.categories)
         AND (cardinality(s.areas)=0 OR p.area=ANY(s.areas))
         AND (cardinality(s.cities)=0 OR p.city=ANY(s.cities))
         AND (s.offer IS NULL OR p.part=(s.offer='part'))
         AND (s.pattern IS NULL OR p.address ~ s.pattern)
       ORDER BY key`,
      [JSON.stringify(scopes), streetCities],
    );
    return { paths: rows.map((row) => row.key) };
  }

  private async queryFor(input: SearchInput) {
    const query = indexQuery(input);
    const travel = await this.travelArea(input);
    if (travel)
      query.bool.filter.push({
        geo_shape: {
          location: { shape: travel.geometry, relation: 'intersects' },
        },
      });
    const scope =
      input.ruralPath === undefined ? undefined : ruralNode(input.ruralPath);
    if (!scope) return query;
    let areas = scope.areas,
      cities = scope.cities;
    const exactIds = Boolean(scope.pattern || scope.offer === 'part');
    const excludeParts = scope.offer === 'whole' && !scope.pattern;
    if (scope.areas.length || scope.cities.length || exactIds || excludeParts) {
      const params: unknown[] = [];
      const clauses = ruralSql(
        scope,
        (value) => {
          params.push(value);
          return '$' + params.length;
        },
        !excludeParts,
      );
      const rows = await this.db.rows<{
        district: string | null;
        locality: string | null;
        listing_id: string | null;
      }>(
        'SELECT DISTINCT ' +
          (scope.areas.length ? 'v.district' : 'NULL::text AS district') +
          ', ' +
          (scope.cities.length ? 'v.locality' : 'NULL::text AS locality') +
          ', ' +
          (exactIds
            ? 'v.id'
            : excludeParts
              ? 'CASE WHEN ' + partTest + ' THEN v.id END'
              : 'NULL::uuid') +
          ' AS listing_id FROM public_search_listings v WHERE ' +
          clauses.join(' AND '),
        params,
      );
      areas = [
        ...new Set(rows.flatMap((r) => (r.district ? [r.district] : []))),
      ];
      cities = [
        ...new Set(rows.flatMap((r) => (r.locality ? [r.locality] : []))),
      ];
      if (exactIds || excludeParts) {
        const ids = rows.flatMap((r) => (r.listing_id ? [r.listing_id] : []));
        if (exactIds) query.bool.filter.push(ruralIds(ids));
        else if (ids.length)
          query.bool.filter.push({ bool: { must_not: [ruralIds(ids)] } });
      }
    }
    query.bool.filter.push(...ruralIndexFilters(scope, areas, cities));
    return query;
  }

  async recentWithPhotos(region?: unknown) {
    const regionCode = parse(regionCodeSchema.optional(), region);
    if (regionCode) this.regions.assertConfigured(regionCode);
    const [recentRows, showcaseRows] = await Promise.all([
      this.db.rows<
        RentalOffer &
          RentalPaymentRow & {
            seller_type: string;
            availability_confirmed_at: Date | null;
          } & Record<string, unknown>
      >(
        `SELECT published.id,published.title,published.price,published.deal_type,published.address,published.locality,published.category,published.attributes,published.longitude,published.latitude,
              flags.seller_type,flags.availability_confirmed_at,flags.rental_payment,
              flags.contact AS contact,
              flags.overview AS overview,
              ${listingMetrics('published.id')} AS metrics,
              CASE WHEN char_length(btrim(published.description)) > 160
                THEN left(btrim(published.description),157) || '…'
                ELSE btrim(published.description) END AS summary,
              jsonb_build_array(jsonb_build_object(
                'id',photo.id,'url','/v1/media/' || photo.id || '/small'
              )) AS media
       FROM public_search_listings published
       JOIN LATERAL (
         SELECT jsonb_build_object(${contactActionFields}) AS contact,
                COALESCE(org.kind,u.role) AS seller_type,
                l.availability_confirmed_at,
                ${rentalPaymentSelect('l')} AS rental_payment,
                jsonb_strip_nulls(jsonb_build_object('complexName', complex.name)) AS overview
         FROM listings l JOIN users u ON u.id=l.seller_id
         LEFT JOIN organizations org ON org.id=l.organization_id
         JOIN properties prop ON prop.id=l.property_id
         LEFT JOIN buildings building ON building.id=prop.building_id
         LEFT JOIN residential_complexes complex ON complex.id=building.complex_id
         WHERE l.id=published.id
       ) flags ON true
       JOIN LATERAL (
         SELECT m.id FROM media m
         WHERE m.listing_id=published.id AND m.state='ready' AND m.kind='photo'
           AND m.variants ? 'small'
         ORDER BY ${listingPhotoOrder} LIMIT 1
       ) photo ON true
       WHERE published.published_at >= now() - interval '14 days'
         AND published.published_at <= now()
         AND btrim(published.description) <> ''
         AND published.source_type IN ('direct', 'agency')
         AND published.seller_type <> 'developer'
         AND NOT EXISTS (
           SELECT 1 FROM listings origin JOIN listing_sources src ON src.id=origin.source_id
           JOIN organizations org ON org.id IN (origin.organization_id,src.organization_id)
           WHERE origin.id=published.id AND org.kind='developer'
         )
         AND ($1::text IS NULL OR published.region_code=$1)
       ORDER BY published.published_at DESC,published.id DESC LIMIT 6`,
        [regionCode ?? null],
      ),
      this.db.rows<PublicRow>(
        `SELECT visible.* FROM public_search_listings visible
         JOIN LATERAL (
           SELECT showcase.started_at FROM bonus_promotion_activations showcase
           WHERE showcase.listing_id=visible.id AND showcase.kind='showcase'
             AND showcase.region_code=visible.region_code
             AND showcase.started_at>=visible.published_at
             AND showcase.started_at<=statement_timestamp() AND showcase.ends_at>statement_timestamp()
           ORDER BY showcase.started_at DESC LIMIT 1
         ) active ON true
         WHERE ($1::text IS NULL OR visible.region_code=$1)
           AND EXISTS (SELECT 1 FROM media ready
             WHERE ready.listing_id=visible.id AND ready.kind='photo' AND ready.state='ready'
               AND ready.variants ? 'small')
         ORDER BY active.started_at DESC,visible.id DESC LIMIT $2`,
        [regionCode ?? null, bonusShowcaseSlots],
      ),
    ]);
    const items = recentRows.map(
      ({ rental_payment, availability_confirmed_at, ...row }) => ({
        ...row,
        seller_type: publicSellerType(row.seller_type),
        ...(availability_confirmed_at && {
          availabilityConfirmedAt: availability_confirmed_at.toISOString(),
        }),
        ...rentalBudgetOf(row, { rental_payment: rental_payment ?? null }),
      }),
    );
    const showcase = (await this.cards(showcaseRows)).filter(
      ({ media }) => media.length > 0,
    );
    return { items, ...(showcase.length && { showcase }) };
  }
  async locations(query: unknown) {
    const input = parse(locationLookupQuery, query);
    if (input.kind === 'district') {
      this.regions.assertConfigured(input.regionCode);
      const rows = await this.db.rows<z.infer<typeof districtLookupItem>>(
        `SELECT DISTINCT region_code AS "regionCode", locality, district
         FROM public_search_listings
         WHERE region_code=$1 AND char_length(locality) BETWEEN 1 AND 150
           AND char_length(district) BETWEEN 1 AND 150
           AND locality=btrim(locality) AND district=btrim(district)
           AND ($2::text IS NULL OR professional_directory_text(locality)=professional_directory_text($2))
           AND strpos(professional_directory_text(district),professional_directory_text($3))=1
         ORDER BY district,locality LIMIT 12`,
        [input.regionCode, input.locality || null, input.q],
      );
      // Only offer exact pairs that round-trip through the shared request schema.
      return {
        items: rows.filter((row) => {
          const parsed = districtLookupItem.safeParse(row);
          return (
            parsed.success &&
            parsed.data.locality === row.locality &&
            parsed.data.district === row.district
          );
        }),
      };
    }
    if (input.kind === 'city' && input.regionCode && input.q) {
      this.regions.assertConfigured(input.regionCode);
      const names = localityAlternatives({
        regionCode: input.regionCode,
        locality: input.q,
      }) ?? [input.q];
      const rows = await this.db.rows<{ name: string }>(
        `SELECT DISTINCT locality AS name FROM public_search_listings
         WHERE region_code=$1 AND ($2::text IS NULL OR lower(locality)=lower($2))
           AND EXISTS (SELECT 1 FROM unnest($3::text[]) AS q(prefix)
              WHERE strpos(professional_directory_text(locality),professional_directory_text(q.prefix))=1)
         ORDER BY name LIMIT 12`,
        [input.regionCode, input.locality || null, names],
      );
      return { items: rows.map(({ name }) => name) };
    }
    const column = input.kind === 'city' ? 'locality' : "attributes->>'metro'";
    const rows = await this.db.rows<{ name: string }>(
      `SELECT DISTINCT ${column} AS name FROM public_search_listings
       WHERE ($1::text IS NULL OR region_code=$1)
         AND ($2::text IS NULL OR lower(locality)=lower($2))
         AND ${column} <> '' AND strpos(lower(${column}),lower($3))=1
       ORDER BY name LIMIT 12`,
      [input.regionCode ?? null, input.locality || null, input.q],
    );
    return { items: rows.map(({ name }) => name) };
  }
  async projects(query: unknown) {
    const { kind, q, regionCode, developerId, id } = parse(
      projectLookupQuery,
      query,
    );
    if (regionCode) this.regions.assertConfigured(regionCode);
    if (!id && q.length === 1) return { items: [] };
    const company = kind === 'developer';
    const idColumn = company ? 'developer_id' : 'complex_id';
    const nameColumn = company ? 'developer_name' : 'complex_name';
    const items = await this.db.rows<{
      id: string;
      name: string;
      locality: string;
      regionCode: string | null;
      developerId?: string;
      developerName?: string;
    }>(
      `SELECT * FROM (
         SELECT DISTINCT ON (p.${idColumn}) p.${idColumn} AS id,
           p.${nameColumn} AS name, visible.locality, visible.region_code AS "regionCode"
           ${company ? '' : ',p.developer_id AS "developerId",p.developer_name AS "developerName"'}
         FROM public_search_listings visible
         JOIN listing_project_search_links p ON p.listing_id=visible.id
         WHERE visible.deal_type='sale'
           AND visible.category IN ('apartment','secondary','new_build')
           AND p.developer_active
           AND ($1::text IS NULL OR visible.region_code=$1)
           AND ($2::uuid IS NULL OR p.developer_id=$2)
           AND ($3::uuid IS NULL OR p.${idColumn}=$3)
           AND ($4='' OR strpos(professional_directory_text(p.${nameColumn}),professional_directory_text($4))>0)
         ORDER BY p.${idColumn},visible.region_code,visible.locality
       ) AS matches ORDER BY professional_directory_text(name),locality,id LIMIT 12`,
      [regionCode ?? null, developerId ?? null, id ?? null, q],
    );
    return { items };
  }
  // Live filter and geographic revalidation ensures stale derived documents never bypass privacy or current filters.
  async eligible(ids: string[], input: SearchInput): Promise<PublicRow[]>;
  async eligible(
    ids: string[],
    input: SearchInput,
    projection: 'marker',
  ): Promise<MarkerRow[]>;
  async eligible(
    ids: string[],
    input: SearchInput,
    projection?: 'marker',
  ): Promise<PublicRow[] | MarkerRow[]> {
    if (!ids.length) return [];
    const roomLayout = input.attributes.room_layout;
    if (roomLayout !== undefined && typeof roomLayout !== 'string') return [];
    const values: unknown[] = [ids];
    const clauses = ['id=ANY($1::uuid[])'];
    const localityNames = localityAlternatives(input);
    const param = (v: unknown) => {
      values.push(v);
      return '$' + values.length;
    };
    for (const [key, value] of Object.entries({
      category: input.category,
      deal_type: input.dealType,
      region_code: input.regionCode,
      locality: localityNames ? undefined : input.locality,
      district: input.districts ? undefined : input.district,
      source_type: input.sourceType,
    }))
      if (value !== undefined) clauses.push(key + '=' + param(value));
    if (localityNames)
      clauses.push('locality=ANY(' + param(localityNames) + '::text[])');
    // The legacy view exposes the user's role; an organization listing
    // belongs to the organization even when its publisher has an owner role.
    if (input.sellerType !== undefined)
      clauses.push(
        `EXISTS(SELECT 1 FROM listings l LEFT JOIN organizations org ON org.id=l.organization_id
          WHERE l.id=v.id AND COALESCE(org.kind,v.seller_type)=${param(input.sellerType)})`,
      );
    if (input.categoryGroup === 'apartments_for_sale')
      clauses.push(
        'category=ANY(' + param(apartmentsForSaleCategories) + '::text[])',
      );
    const { saleType, prepayment, longRentDuration } = selectedDealTerms(input);
    if (saleType !== undefined)
      clauses.push(
        `EXISTS(SELECT 1 FROM listings l WHERE l.id=v.id AND l.terms->>'saleType'=${param(saleType)})`,
      );
    if (input.houseOffer !== undefined)
      clauses.push(
        `EXISTS(SELECT 1 FROM listings l WHERE l.id=v.id AND l.terms->>'houseOffer'=${param(input.houseOffer)})`,
      );
    if (input.commercialLeaseTypes)
      clauses.push(
        `EXISTS(SELECT 1 FROM listings l WHERE l.id=v.id AND l.terms->>'commercialLeaseType'=ANY(${param(input.commercialLeaseTypes)}::text[]))`,
      );
    if (input.commercialInfrastructure)
      clauses.push(
        `EXISTS(SELECT 1 FROM unnest(${param(input.commercialInfrastructure)}::text[]) AS infrastructure(code)
          WHERE attributes->infrastructure.code='true'::jsonb)`,
      );
    if (input.countryGasAvailable) {
      const source = "attributes->>'country_gas_source'";
      const known = param(countryGasSource.options);
      const available = param(availableCountryGasSources);
      clauses.push(`CASE WHEN ${source}=ANY(${known}::text[]) THEN ${source}=ANY(${available}::text[])
        ELSE attributes->'gas_supply'='true'::jsonb END`);
    }
    if (prepayment !== undefined)
      clauses.push(
        `EXISTS(SELECT 1 FROM listings l WHERE l.id=v.id AND l.terms->>'prepayment'=${param(prepayment)})`,
      );
    if (longRentDuration !== undefined)
      clauses.push(
        `v.category=ANY(${param(longRentDurationCategories)}::text[])`,
        `EXISTS(SELECT 1 FROM listings l WHERE l.id=v.id AND l.terms->>'longRentDuration'=${param(longRentDuration)})`,
      );
    if (
      input.newBuildCompletion ||
      input.newBuildFinishes ||
      input.newBuildSaleContracts
    ) {
      const filters = ['facts.listing_id=v.id'];
      if (input.newBuildFinishes)
        filters.push(
          `facts.finish=ANY(${param(input.newBuildFinishes)}::text[])`,
        );
      if (input.newBuildSaleContracts)
        filters.push(
          `facts.sale_contract=ANY(${param(input.newBuildSaleContracts)}::text[])`,
        );
      if (input.newBuildCompletion) {
        const { completed, years, fromYear } = input.newBuildCompletion;
        const planned: string[] = [];
        if (years)
          planned.push(`facts.completion_year=ANY(${param(years)}::int[])`);
        if (fromYear !== undefined)
          planned.push(`facts.completion_year>=${param(fromYear)}`);
        const alternatives: string[] = [];
        if (completed) alternatives.push("facts.completion_status='completed'");
        if (planned.length)
          alternatives.push(
            `(facts.completion_status IS DISTINCT FROM 'completed' AND (${planned.join(' OR ')}))`,
          );
        filters.push(`(${alternatives.join(' OR ')})`);
      }
      clauses.push(
        `EXISTS(SELECT 1 FROM listing_new_build_facts facts WHERE ${filters.join(' AND ')})`,
      );
    }
    if (input.hasPhotos === true) clauses.push(hasPublicSearchPhoto('v.id'));
    if (input.developerId || input.complexId) {
      const project = ['p.listing_id=v.id', 'p.developer_active'];
      if (input.developerId)
        project.push('p.developer_id=' + param(input.developerId));
      if (input.complexId)
        project.push('p.complex_id=' + param(input.complexId));
      clauses.push(
        `EXISTS(SELECT 1 FROM listing_project_search_links p WHERE ${project.join(' AND ')})`,
      );
    }
    const selectedDistricts = districtSelection(input);
    if (selectedDistricts)
      clauses.push('district=ANY(' + param(selectedDistricts) + '::text[])');
    if (input.geoAreas) clauses.push(geoAreaSql(input.geoAreas, param));
    for (const [key, r] of searchPriceRanges(input))
      if (r) {
        if (r.min !== undefined) clauses.push(key + '>=' + param(r.min));
        if (r.max !== undefined) clauses.push(key + '<=' + param(r.max));
      }
    if (input.commercialRentPricePerM2Year)
      clauses.push(
        `(attributes->>'commercial_property_type') IS DISTINCT FROM ${param(commercialCoworkingType)}`,
      );
    if (input.publishedAfter)
      clauses.push('published_at>=' + param(input.publishedAfter));
    const attributePredicates = (
      key: string,
      value: NonNullable<
        SearchInput['attributes'][keyof SearchInput['attributes']]
      >,
    ) => {
      if (
        (isConfirmedAttributeFilter(key) ||
          (input.category === 'commercial' && key === 'furniture')) &&
        typeof value !== 'object'
      )
        return [
          `(attributes->${param(key)}::text)=${param(JSON.stringify(value))}::jsonb`,
        ];
      const property = param(key);
      const field = 'attributes->>' + property;
      const predicates: string[] = [];
      if (typeof value === 'object') {
        if (isEnumSearchAttribute(key) && 'in' in value)
          return [
            `jsonb_typeof(attributes->${property}::text)='string' AND (${field})=ANY(${param(value.in)}::text[])`,
          ];
        const strictNumeric =
          isRoomAttribute(key) || key === 'country_bedroom_count';
        const numeric = strictNumeric
          ? `CASE WHEN jsonb_typeof(attributes->${property}::text)='number' THEN (${field})::numeric END`
          : `CASE WHEN (${field}) ~ '^-?[0-9]+(\\.[0-9]+)?$' THEN (${field})::float8 END`;
        if (strictNumeric) {
          predicates.push(`${numeric}>0`);
          if (key !== 'room_area')
            predicates.push(`${numeric}=trunc(${numeric})`);
        }
        if ('in' in value) {
          predicates.push(`${numeric}=ANY(${param(value.in)}::numeric[])`);
        } else {
          if (value.min !== undefined)
            predicates.push(numeric + '>=' + param(value.min));
          if (value.max !== undefined)
            predicates.push(numeric + '<=' + param(value.max));
        }
      } else predicates.push('(' + field + ')=' + param(String(value)));
      return predicates;
    };
    if (input.metroStations) {
      const stations = param(input.metroStations);
      const matches = metroSlotFilters(input).map(
        ({ station, times }) =>
          '(' +
          [
            `(attributes->>${param(station)}::text)=ANY(${stations}::text[])`,
            ...times.flatMap(([key, value]) => attributePredicates(key, value)),
          ].join(' AND ') +
          ')',
      );
      clauses.push('(' + matches.join(' OR ') + ')');
    }
    for (const [key, value] of Object.entries(input.attributes)) {
      if (
        key === 'room_layout' ||
        (input.metroStations && primaryMetroCodes.has(key))
      )
        continue;
      clauses.push(...attributePredicates(key, value));
    }
    if (input.nearby) {
      clauses.push(
        nearbyPredicate(input.nearby, param, 'point'),
        'v.published_at<=statement_timestamp()',
        `EXISTS(SELECT 1 FROM listings nearby_listing JOIN listing_sources s ON s.id=nearby_listing.source_id WHERE nearby_listing.id=v.id AND ${publicOfferSource})`,
      );
    }
    if (input.bounds)
      clauses.push(
        'ST_Intersects(point,ST_MakeEnvelope(' +
          input.bounds.map(param).join(',') +
          ',4326))',
      );
    if (input.polygon) {
      const geo = JSON.stringify({
        type: 'Polygon',
        coordinates: [input.polygon],
      });
      clauses.push(
        'ST_Intersects(point,ST_SetSRID(ST_GeomFromGeoJSON(' +
          param(geo) +
          '),4326))',
      );
    }
    const travel = await this.travelArea(input);
    if (travel)
      clauses.push(
        'ST_Intersects(point,ST_SetSRID(ST_GeomFromGeoJSON(' +
          param(JSON.stringify(travel.geometry)) +
          '),4326))',
      );
    if (input.ruralPath !== undefined)
      clauses.push(...ruralSql(ruralNode(input.ruralPath)!, param));
    const from =
      ' FROM public_search_listings v WHERE ' + clauses.join(' AND ');
    // OpenSearch filters before pagination. Re-check derived costs and layout
    // against the live listing while a changed document awaits indexing.
    const checkBudget =
      input.moveInMax !== undefined || input.noCommission === true;
    const payment = checkBudget
      ? `,(SELECT ${rentalPaymentSelect('l')} FROM listings l WHERE l.id=v.id) AS rental_payment`
      : '';
    if (projection !== 'marker') {
      const rows = await this.db.rows<PublicRow & RentalPaymentRow>(
        'SELECT *' + payment + from,
        values,
      );
      if (checkBudget)
        return rows
          .filter(
            (row) =>
              matchesRentalBudget(row, input) &&
              (roomLayout === undefined || roomLayoutOf(row) === roomLayout),
          )
          .map((row) => {
            const result = { ...row };
            delete result.rental_payment;
            return result;
          });
      return roomLayout === undefined
        ? rows
        : rows.filter((row) => roomLayoutOf(row) === roomLayout);
    }
    const markers = 'SELECT id,price,longitude,latitude';
    const order = from + ' AND point IS NOT NULL ORDER BY id';
    if (roomLayout === undefined && !checkBudget)
      return this.db.rows<MarkerRow>(markers + order, values);
    const rows = await this.db.rows<
      MarkerRow &
        Pick<PublicRow, 'attributes' | 'category' | 'deal_type'> &
        RentalPaymentRow
    >(
      markers +
        ',category' +
        (checkBudget ? ',deal_type' + payment : '') +
        (roomLayout === undefined
          ? ''
          : ",jsonb_build_object('rooms',attributes->'rooms','room_details',attributes->'room_details') AS attributes") +
        order,
      values,
    );
    return rows
      .filter(
        (row) =>
          (!checkBudget || matchesRentalBudget(row, input)) &&
          (roomLayout === undefined || roomLayoutOf(row) === roomLayout),
      )
      .map(({ id, price, longitude, latitude }) => ({
        id,
        price,
        longitude,
        latitude,
      }));
  }
  private async rankedRows(ids: string[], input: SearchInput) {
    const rows = await this.eligible(ids, input);
    const byId = new Map(rows.map((row) => [row.id, row]));
    return ids.flatMap((id) => {
      const row = byId.get(id);
      return row ? [row] : [];
    });
  }

  async savedSearchMatches(input: SearchInput, ids: string[]) {
    const live = (await this.eligible(ids, input)).map((row) => row.id);
    if (!live.length) return { matched: [], waiting: [] };
    const pending = new Set(
      (
        await this.db.rows<{ listing_id: string }>(
          'SELECT listing_id FROM search_jobs WHERE listing_id=ANY($1::uuid[])',
          [live],
        )
      ).map(({ listing_id }) => listing_id),
    );
    const indexedCandidates = live.filter((id) => !pending.has(id));
    if (!indexedCandidates.length) return { matched: [], waiting: live };
    const { bool } = await this.queryFor(input);
    const response = await this.index.request(
      '/' + this.index.alias + '/_search',
      'POST',
      {
        size: indexedCandidates.length,
        _source: false,
        query: {
          bool: {
            filter: [{ ids: { values: indexedCandidates } }],
            should: [{ bool: { ...bool, _name: 'saved_search_match' } }],
            minimum_should_match: 0,
          },
        },
      },
    );
    const { hits } = response.hits as {
      hits: { _id: string; matched_queries?: string[] }[];
    };
    const indexed = new Set(hits.map(({ _id }) => _id));
    return {
      waiting: live.filter((id) => !indexed.has(id)),
      matched: hits
        .filter((hit) => hit.matched_queries?.includes('saved_search_match'))
        .map(({ _id }) => _id),
    };
  }
  async cards(rows: PublicRow[]) {
    // Organic ordering is resolved before paid placement metadata is attached.
    const assets = rows.length
      ? await this.db.rows<
          NewBuildFactsRow &
            RentalPaymentRow & {
              listing_id: string;
              availability_confirmed_at: Date | null;
              organization_kind: string | null;
              photo_ids: string[];
              house_offer: string | null;
              commercial_lease_type: string | null;
              overview: Record<string, unknown>;
              paidPlacement: PaidPlacementSignal | null;
              bonusHighlightUntil: Date | null;
            }
        >(
          `SELECT candidate.listing_id, ${newBuildFactsSelect}, l.terms->>'houseOffer' AS house_offer,
                  l.terms->>'commercialLeaseType' AS commercial_lease_type,
                  ${rentalPaymentSelect('l')} AS rental_payment,
                  l.availability_confirmed_at,
                  org.kind AS organization_kind,
                  jsonb_strip_nulls(jsonb_build_object(
                    'metrics',${listingMetrics('l.id')},'excerpt',left(visible.description,300),'complexName',complex.name,
                    'organizationName',org.name,'contactName',l.terms->>'contactName',
                    'videoUrl',l.terms#>>'{externalMedia,videoUrl}',
                    'previousPrice',(SELECT CASE WHEN h.event='listing.price.changed' AND h.before_data->>'status'='published'
                      AND CASE WHEN (h.after_data->'publicPriceSnapshot'->>'price') ~ '^[0-9]+([.][0-9]+)?$'
                        THEN (h.after_data->'publicPriceSnapshot'->>'price')::numeric=l.price ELSE false END
                      AND (h.before_data->>'price') ~ '^[0-9]+([.][0-9]+)?$'
                      THEN (h.before_data->>'price')::float8 END
                      FROM listing_history h WHERE h.listing_id=l.id AND h.after_data ? 'publicPriceSnapshot' ORDER BY h.id DESC LIMIT 1),
                    ${contactActionFields},
                    'profiles',(SELECT jsonb_agg(to_jsonb(profile) ORDER BY kind) FROM (
                      SELECT DISTINCT p.id,p.display_name AS name,p.image_id AS "imageId",
                        CASE WHEN p.agent_id IS NULL THEN 'agency' ELSE 'agent' END AS kind,
                        ${profileRegistrationMonth} AS "registeredMonth",
                        (SELECT count(*)::int FROM listings seller_listing JOIN public_search_listings live_listing ON live_listing.id=seller_listing.id
                          WHERE seller_listing.seller_id=p.agent_id OR seller_listing.organization_id=p.agency_id) AS "listingCount",
                        CASE WHEN p.show_rating THEN (SELECT rating FROM (${professionalRating('p.id')}) scores) END AS rating
                      ${visibleProfessionals} AND (p.agent_id=l.seller_id OR p.agency_id=l.organization_id)
                    ) profile)
                  )) AS overview,
                  ARRAY(
                    SELECT m.id FROM media m
                    WHERE m.listing_id = visible.id AND ${smallSearchPhoto}
                    ORDER BY ${listingPhotoOrder}
                    LIMIT 100
                  ) AS photo_ids,
                  ${paidPlacementProjection} AS "paidPlacement",
                  ${bonusHighlightUntil('candidate.listing_id', 'visible.published_at')} AS "bonusHighlightUntil"
           FROM unnest($1::uuid[]) AS candidate(listing_id)
           JOIN public_search_listings visible ON visible.id = candidate.listing_id
           JOIN listings l ON l.id=visible.id JOIN users u ON u.id=l.seller_id
           JOIN properties prop ON prop.id=l.property_id
           LEFT JOIN listing_new_build_facts new_build ON new_build.listing_id=l.id
           LEFT JOIN buildings building ON building.id=prop.building_id
           LEFT JOIN residential_complexes complex ON complex.id=building.complex_id
           LEFT JOIN organizations org ON org.id=l.organization_id AND org.active`,
          [rows.map((r) => r.id)],
        )
      : [];
    const byListing = new Map(assets.map((asset) => [asset.listing_id, asset]));
    const organic = rows.flatMap((source) => {
      const asset = byListing.get(source.id);
      if (!asset) return [];
      const newBuild = newBuildFactsOf(asset);
      const houseOffer = asset.house_offer;
      const commercialLeaseType = readCommercialLeaseType(
        asset.commercial_lease_type,
        source.deal_type,
        source.category,
      );
      const row: PublicRow = {
        ...source,
        attributes: publicNewBuildAttributes(
          publicRoomAttributes(
            source.attributes,
            source.category,
            source.deal_type,
          ),
        ),
      };
      delete row.point;
      delete row.bonus_bumped_at;
      const media = asset.photo_ids.map((id) => ({
        id,
        url: '/v1/media/' + id + '/small',
      }));
      return [
        {
          ...row,
          seller_type: publicSellerType(
            asset.organization_kind ?? row.seller_type,
          ),
          ...(asset.availability_confirmed_at && {
            availabilityConfirmedAt:
              asset.availability_confirmed_at.toISOString(),
          }),
          ...rentalBudgetOf(row, asset),
          ...(newBuild && { newBuild }),
          ...(supportsHouseOffer(row.deal_type, row.category) &&
            (houseOffer === 'whole' || houseOffer === 'part') && {
              houseOffer,
            }),
          ...(commercialLeaseType && { commercialLeaseType }),
          overview: asset.overview,
          media,
          photoCount: media.length,
          ...(asset.bonusHighlightUntil && {
            bonusHighlightUntil: asset.bonusHighlightUntil,
          }),
        },
      ];
    });
    return this.paidPlacements.attach(
      organic,
      assets.flatMap((asset) =>
        asset.paidPlacement ? [asset.paidPlacement] : [],
      ),
    );
  }
  async validatePolygon(input: SearchInput) {
    assertSearchRegions(this.regions, input);
    if (input.polygon) {
      const [row] = await this.db.rows<{ valid: boolean }>(
        'SELECT ST_IsValid(ST_SetSRID(ST_GeomFromGeoJSON($1),4326)) AS valid',
        [JSON.stringify({ type: 'Polygon', coordinates: [input.polygon] })],
      );
      if (!row?.valid) throw new BadRequestException('Invalid polygon');
    }
  }
  async results(body: unknown) {
    const input = parse(searchSchema, body);
    await this.validatePolygon(input);
    let sort = effectiveSort(input);
    const fingerprint = (order: SearchInput['sort']) =>
      hash(JSON.stringify({ ...input, sort: order, cursor: undefined }));
    let after: unknown[] | undefined;
    if (input.cursor) {
      try {
        const c = JSON.parse(
          Buffer.from(input.cursor, 'base64url').toString(),
        ) as { hash: string; after: unknown[]; expires: number };
        // A text search opened before relevance became the default can finish its old page sequence.
        if (
          sort === 'relevance' &&
          !Object.hasOwn(body as object, 'sort') &&
          c.hash === fingerprint('newest')
        )
          sort = 'newest';
        if (
          c.hash !== fingerprint(sort) ||
          typeof c.expires !== 'number' ||
          !Number.isSafeInteger(c.expires) ||
          c.expires <= Date.now() ||
          !Array.isArray(c.after) ||
          c.after.length !== sortSpec(sort).length
        )
          throw Error();
        after = c.after;
      } catch {
        throw new BadRequestException('Invalid or expired cursor');
      }
    }
    const { bool } = await this.queryFor(input);
    const response = await this.index.request(
      '/' + this.index.alias + '/_search',
      'POST',
      {
        size: input.limit + 1,
        query: { bool },
        sort: sortSpec(sort, sort === 'newest'),
        ...(after ? { search_after: after } : {}),
        track_total_hits: true,
        aggs: {
          category: { terms: { field: 'category', size: 20 } },
          dealType: { terms: { field: 'deal_type', size: 10 } },
        },
        _source: false,
      },
    );
    const hits = response.hits as {
      hits: { _id: string; sort: unknown[] }[];
      total: { value: number };
    };
    const pageHits = hits.hits.slice(0, input.limit);
    const ordered = await this.rankedRows(
      pageHits.map((h) => h._id),
      input,
    );
    const last = pageHits.at(-1);
    const cursor =
      last && hits.hits.length > input.limit
        ? Buffer.from(
            JSON.stringify({
              hash: fingerprint(sort),
              after: last.sort,
              expires: Date.now() + 900000,
            }),
          ).toString('base64url')
        : null;
    return {
      items: await this.cards(ordered),
      cursor,
      total: hits.total.value,
      totalIsEstimate: true,
      facets: response.aggregations,
    };
  }
  async map(body: unknown): Promise<SearchMapResult> {
    const input = parse(searchSchema, body);
    await this.validatePolygon(input);
    if (!input.bounds && !input.polygon && !input.travelTime)
      throw new BadRequestException('Map bounds required');
    // Search text/filter selection uses the same index query; all geo matching is repeated by PostGIS.
    const query = await this.queryFor(input);
    const response = await this.index.request(
      '/' + this.index.alias + '/_search',
      'POST',
      {
        size: mapLimit,
        query,
        _source: false,
        stored_fields: '_none_',
        sort: [{ id: 'asc' }],
        track_total_hits: true,
      },
    );
    const { ids, truncated } = mapCandidates(response);
    const rows = await this.eligible(ids, input, 'marker');
    const b = input.bounds ?? [-180, -90, 180, 90];
    const dx = (b[2] - b[0]) / 12,
      dy = (b[3] - b[1]) / 8;
    const groups = new Map<string, MarkerRow[]>();
    const first = rows[0];
    const extent: SearchMapResult['extent'] =
      first && !truncated
        ? [first.longitude, first.latitude, first.longitude, first.latitude]
        : null;
    for (const row of rows) {
      if (extent) {
        extent[0] = Math.min(extent[0], row.longitude);
        extent[1] = Math.min(extent[1], row.latitude);
        extent[2] = Math.max(extent[2], row.longitude);
        extent[3] = Math.max(extent[3], row.latitude);
      }
      const key =
        Math.floor((row.longitude - b[0]) / dx) +
        ':' +
        Math.floor((row.latitude - b[1]) / dy);
      const group = groups.get(key);
      if (group) group.push(row);
      else groups.set(key, [row]);
    }
    const travel = await this.travelArea(input);
    const coverage = await this.travelAreas.information(input);
    return {
      ...(this.geoLayers.infrastructureAvailable
        ? { infrastructureAvailable: true as const }
        : {}),
      ...(coverage
        ? { travelTimeAvailable: true as const, travelCoverage: coverage }
        : {}),
      ...(travel ? { travelArea: travel } : {}),
      markers: [...groups.values()].map((g) => ({
        id: g[0]!.id,
        count: g.length,
        longitude: g.reduce((n, r) => n + r.longitude, 0) / g.length,
        latitude: g.reduce((n, r) => n + r.latitude, 0) / g.length,
        minPrice: Math.min(...g.map((r) => r.price)),
        listingIds: g.map((r) => r.id),
      })),
      truncated,
      extent,
      matched: rows.length,
    };
  }
  async selection(body: unknown) {
    const input = parse(
      z
        .object({
          ids: z.array(uuid).min(1).max(2000),
          definition: searchSchema,
        })
        .strict(),
      body,
    );
    await this.validatePolygon(input.definition);
    const { bool } = await this.queryFor(input.definition);
    bool.filter.push({ ids: { values: input.ids } });
    const response = await this.index.request(
      '/' + this.index.alias + '/_search',
      'POST',
      {
        size: input.ids.length,
        query: { bool },
        sort: sortSpec(effectiveSort(input.definition)),
        _source: false,
        track_total_hits: false,
      },
    );
    const { hits } = response.hits as { hits: { _id: string }[] };
    const eligible = await this.rankedRows(
      hits.map((hit) => hit._id),
      input.definition,
    );
    return {
      items: await this.cards(eligible.slice(0, 50)),
      cursor: null,
      totalIsEstimate: false,
      total: eligible.length,
      facets: {},
    };
  }
  async sitemap(query: unknown = {}) {
    const input = parse(
      z
        .object({
          after: uuid.optional(),
          scope: sitemapScope,
          limit: z
            .string()
            .regex(/^[1-9][0-9]{0,4}$/)
            .transform(Number)
            .pipe(z.number().max(49999))
            .default(49999),
        })
        .strict(),
      query,
    );
    return this.db.rows(
      `SELECT id,published_at FROM (${sitemapSources[input.scope]}) eligible
       WHERE ($1::uuid IS NULL OR id>$1) ORDER BY id LIMIT $2`,
      [input.after ?? null, input.limit],
    );
  }
  async sitemapPartitions(query: unknown = {}) {
    const { scope } = parse(z.object({ scope: sitemapScope }).strict(), query);
    const listingScope = scope === 'listings';
    const [partitions] = await this.db.rows<{
      cursors: string[];
      has_countryside: boolean;
      has_entries: boolean;
    }>(
      `WITH numbered AS (
         SELECT id, row_number() OVER (ORDER BY id) AS rn, count(*) OVER () AS total,
           ${listingScope ? countrysideSale : 'false'} AS countryside
         FROM (${sitemapSources[scope]}) v
       )
       SELECT COALESCE(array_agg(id ORDER BY id) FILTER (WHERE rn % 49999=0 AND rn<total), ARRAY[]::uuid[]) AS cursors,
         COALESCE(bool_or(countryside), false) AS has_countryside,
         count(*) > 0 AS has_entries
       FROM numbered`,
    );
    return {
      pageSize: 49999,
      cursors: [null, ...partitions!.cursors],
      ...(listingScope ? { hasCountryside: partitions!.has_countryside } : {}),
      ...(!listingScope && !partitions!.has_entries && { hasProfiles: false }),
    };
  }
  async sync(limit = 100, target = this.index.alias) {
    const jobs = await this.db.rows<{ listing_id: string; revision: string }>(
      'SELECT listing_id,revision FROM search_jobs ORDER BY revision LIMIT $1',
      [limit],
    );
    if (!jobs.length) return 0;
    const ids = jobs.map(({ listing_id }) => listing_id);
    const rows = new Map(
      (
        await this.db.rows<IndexedRow>(
          indexedListings(true) + ' WHERE visible.id=ANY($1::uuid[])',
          [ids],
        )
      ).map((row) => [row.id, row]),
    );
    for (const job of jobs) {
      const row = rows.get(job.listing_id);
      await this.index.write(
        job.listing_id,
        job.revision,
        row ? documentOf(row) : null,
        target,
      );
    }
    const refresh = await this.index.request(
      '/' + target + '/_refresh',
      'POST',
    );
    if ((refresh._shards as { failed?: number } | null)?.failed !== 0)
      throw new Error('Search index refresh failed');
    // The saved-search matcher treats the queue as a freshness barrier.
    await this.db.rows(
      `DELETE FROM search_jobs AS job
       USING unnest($1::uuid[],$2::bigint[]) AS refreshed(listing_id,revision)
       WHERE job.listing_id=refreshed.listing_id AND job.revision=refreshed.revision`,
      [ids, jobs.map(({ revision }) => revision)],
    );
    return jobs.length;
  }
  async reindex() {
    const sql = await this.db.pool.connect();
    try {
      await sql.query('SELECT pg_advisory_lock(734302)');
      const name = this.index.alias + '-v3-' + Date.now();
      await this.index.request('/' + name, 'PUT', listingMapping);
      let after = '00000000-0000-0000-0000-000000000000';
      for (;;) {
        const rows = await this.db.rows<IndexedRow>(
          indexedListings(true) +
            ' WHERE visible.id>$1 ORDER BY visible.id LIMIT 100',
          [after],
        );
        if (!rows.length) break;
        for (const row of rows)
          await this.index.write(row.id, '1', documentOf(row), name);
        after = rows.at(-1)!.id;
      }
      await this.index.request('/' + name + '/_refresh', 'POST');
      await this.index.request('/_aliases', 'POST', {
        actions: [
          {
            remove: {
              index: this.index.alias + '-*',
              alias: this.index.alias,
              must_exist: false,
            },
          },
          {
            add: { index: name, alias: this.index.alias, is_write_index: true },
          },
        ],
      });
      await this.reconcile();
      while (await this.sync()) {
        /* Replay changes after copying. */
      }
      return name;
    } finally {
      await sql.query('SELECT pg_advisory_unlock(734302)');
      sql.release();
    }
  }
  async reconcile() {
    await this.db.rows(
      "INSERT INTO search_jobs(listing_id) SELECT id FROM listings ON CONFLICT(listing_id) DO UPDATE SET revision=nextval('search_revision'),updated_at=now()",
    );
    let after: unknown[] | undefined;
    for (;;) {
      const response = await this.index.request(
        '/' + this.index.alias + '/_search',
        'POST',
        {
          size: 500,
          // Reconcile unlocated listings too, but skip deletion tombstones.
          query: { exists: { field: 'published_at' } },
          sort: [{ id: 'asc' }],
          _source: false,
          ...(after ? { search_after: after } : {}),
        },
      );
      const hits = (
        response.hits as { hits: { _id: string; sort: unknown[] }[] }
      ).hits;
      if (!hits.length) break;
      const ids = hits
        .map((h) => h._id)
        .filter((id) => /^[0-9a-f-]{36}$/i.test(id));
      await this.db.rows(
        "INSERT INTO search_jobs(listing_id) SELECT candidate.id FROM unnest($1::uuid[]) AS candidate(id) WHERE NOT EXISTS(SELECT 1 FROM listings l WHERE l.id=candidate.id) ON CONFLICT(listing_id) DO UPDATE SET revision=nextval('search_revision'),updated_at=now()",
        [ids],
      );
      after = hits.at(-1)!.sort;
    }
  }
}
@Controller('v1/search')
export class SearchController {
  constructor(readonly search: Search) {}
  @Get('professional-profile') ownProfessional(@CurrentActor() actor: Actor) {
    return this.search.ownProfessional(actor);
  }
  @Patch('professional-profile') saveProfessional(
    @CurrentActor() actor: Actor,
    @Body() body: unknown,
  ) {
    return this.search.saveProfessional(actor, body);
  }
  @Patch('professional-profile/publication') publishProfessional(
    @CurrentActor() actor: Actor,
    @Body() body: unknown,
  ) {
    return this.search.setProfessionalPublication(actor, body);
  }
  @Get('professional-profile/agency/:id') agencyProfile(
    @CurrentActor() actor: Actor,
    @Param('id') id: string,
  ) {
    return this.search.ownProfessional(actor, id);
  }
  @Patch('professional-profile/agency/:id') saveAgencyProfile(
    @CurrentActor() actor: Actor,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    return this.search.saveProfessional(actor, body, id);
  }
  @Patch('professional-profile/agency/:id/publication') publishAgencyProfile(
    @CurrentActor() actor: Actor,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    return this.search.setProfessionalPublication(actor, body, id);
  }
  @Public() @Get('professionals') professionals(@Query() query: unknown) {
    return this.search.professionals(query);
  }
  @Public() @Get('professional-agency-options') professionalAgencyOptions(
    @Query() query: unknown,
  ) {
    return this.search.professionalAgencyOptions(query);
  }
  @Public() @Get('professionals/:id') professional(
    @Param('id') id: string,
    @Query('regionCode') region: unknown,
    @Query('page') page: unknown,
    @Query('deal') deal: unknown,
  ) {
    return this.search.professional(id, region, page, deal);
  }
  @Public() @Get('professionals/:id/team') professionalTeam(
    @Param('id') id: string,
    @Query() query: unknown,
  ) {
    return this.search.professionalTeam(id, query);
  }
  @Public() @Get('countryside') countryside(@Query() query: unknown) {
    return this.search.countrysidePage(query);
  }
  @Public() @Get('countryside/inventory') countrysideInventory() {
    return this.search.countrysideInventory();
  }
  @Public() @Get('region-counts') regionCounts() {
    return this.search.regionCounts();
  }
  @Public() @Get('recent') recent(@Query('regionCode') region?: unknown) {
    return this.search.recentWithPhotos(region);
  }
  @Public() @Get('locations') locations(@Query() query: unknown) {
    return this.search.locations(query);
  }
  @Public() @Get('projects') projects(@Query() query: unknown) {
    return this.search.projects(query);
  }
  @Public() @Get('sitemap/partitions') partitions(@Query() query: unknown) {
    return this.search.sitemapPartitions(query);
  }
  @Public() @Get('sitemap') sitemap(@Query() query: unknown) {
    return this.search.sitemap(query);
  }
  @Public() @Post() results(@Body() body: unknown) {
    return this.search.results(body);
  }
  @Public() @Post('selection') selection(@Body() body: unknown) {
    return this.search.selection(body);
  }
  @Public() @Post('map') map(@Body() body: unknown) {
    return this.search.map(body);
  }
}
@Module({
  imports: [
    PaidPlacementModule,
    GeoModule,
    GeoLayersModule,
    OrganizationsModule,
    StorageModule,
    AuditModule,
  ],
  controllers: [
    SearchController,
    ProfessionalProfileImageController,
    ProfessionalReviewsController,
  ],
  providers: [
    Search,
    SearchIndex,
    ProfessionalProfileImages,
    ProfessionalReviews,
  ],
  exports: [Search, SearchIndex],
})
export class SearchModule {}
