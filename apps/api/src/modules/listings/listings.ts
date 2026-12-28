import { PublicationQuotas, PublicationQuotaModule } from './publication-quota';
import { requireFreeListingDraftSlot } from './draft-limit';
import { analyticsUtcDay, listingMetrics } from '../analytics/listing-metrics';
import { listingPhotoOrder } from '../media/photo-order';
import { bonusHighlightUntil } from '../commerce/bonus-signals';
import {
  LISTING_DESCRIPTION_LIMIT,
  cleanListingAttributes,
  isLongRentHousing,
  isRentalCommissionPayer,
  isShortRentTime,
  isVacantFrom,
  listingCardTitle,
  listingTermVisible,
  rentalPrepayments,
  shortRentTimeKeys,
  supportsHouseOffer,
  type ListingMetrics,
} from '@raui/types/product';
import {
  commercialRentalFields,
  commercialRentalProperties,
  rentalPaymentProperties,
  rentalPartnerProperties,
  shortRentTimeProperties,
  manualDeal,
  manualListingVersion,
  requireManualAttributes,
  requireManualScenario,
  requireManualTerms,
  cleanManualTerms,
} from '../../common/manual-listing';
import {
  commercialLeaseTypeOpenApi,
  optionalCommercialLeaseType,
  readCommercialLeaseType,
  requireCommercialLeaseType,
} from '../../common/commercial-lease-type';
import {
  publicRoomAttributes,
  validateManualRoomArea,
  validateOfferedRoomCount,
  validateRoomAttributes,
} from '../../common/room-attributes';
import {
  newBuildFactsOf,
  newBuildFactsSelect,
  publicNewBuildAttributes,
  validateNewBuildAttributes,
  validateNewBuildSaleContract,
} from '../../common/new-build-facts';
import { validateParkingAttributes } from '../../common/parking-attributes';
import {
  publicAccessibilityAttributes,
  validateAccessibilityAttributes,
} from '../../common/accessibility-attributes';
import {
  hasLongRentDurationScope,
  longRentDurationSchema,
  longRentDurationTermsOpenApi,
  optionalLongRentDuration,
  requireLongRentDurationScope,
} from '../../common/long-rent-duration';
import { withBalconyPresence } from '../catalog/catalog';
import { isDeepStrictEqual } from 'node:util';
import {
  Injectable,
  Module,
  Controller,
  Get,
  Post,
  Patch,
  Delete,
  Param,
  Body,
  Headers,
  Header,
  HttpCode,
  Req,
  Res,
  Query,
  ConflictException,
  BadRequestException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { z } from 'zod';
import {
  Actor,
  CurrentActor,
  trustedRequestIp,
  Idempotency,
  isApprovedAgent,
  pendingSellerInventory,
  Public,
  parse,
  listingSeller,
  listingContactReadySql,
  uuid,
} from '../../common/security';
import { Database, Sql } from '../database/database';
import {
  visibleProfessionals,
  profileRegistrationMonth,
  publicProfessionalListingCount,
} from '../professional/public-profile-visibility';
import { publicProfessionalRating } from '../professional/reviews';
import type { ProfessionalCard } from '../professional/directory';
import { Audit } from '../audit/audit';
import {
  Listing,
  ListingState,
  ListingAccess,
  ListingAccessModule,
} from './access';
import {
  canRelocatePublishedProperty,
  createSchema as propertySchema,
  propertyAttributesSchema,
  type Property,
  Properties,
  PropertiesModule,
} from '../properties/properties';
import {
  publishedEditAddressSchema,
  type PublishedEditAddress,
} from '../geo/geo';
import {
  Organizations,
  OrganizationsModule,
} from '../organizations/organizations';
import { buildPublicPriceSnapshot } from './public-price-history';
import { Media, MediaModule } from '../media/media';
import {
  activeEditMediaSchema,
  validateActiveEditMedia,
  applyActiveEditMedia,
} from './active-edit-media';
import { retireActiveEditMedia } from '../media/active-edit-storage';
import { scheduleListingMediaRetirement } from '../media/listing-deletion-media';
import {
  ListingContacts,
  ListingContactController,
  publicListingContact,
  lockContactSeller,
  requirePublicationContact,
  selectDefaultListingPhone,
} from './contact-settings';
import { enqueueImmediateListingNotifications } from '../product/subscription-outbox';
import {
  ListingFormDraftController,
  ListingFormDrafts,
  listingFormReference,
  pendingFormFilter,
  personalForm,
  requireInventoryRead,
} from './form-drafts';
import { expireListingIfDue } from './publication-expiry';
import {
  listingExternalMediaChanges,
  listingTermsForWrite,
  listingWithExternalMedia,
  readListingExternalMedia,
} from './external-media';
import {
  containsPartnerCommission,
  readPartnerCommission,
  requireValidPartnerCommission,
} from './partner-commission';
import {
  ListingQualityController,
  ListingQualityReports,
} from './listing-quality';
import { cabinetSearchClause } from './cabinet-search';
import { listingTextError, requireListingText } from '../trust/listing-text';
import {
  contentCategory,
  contentMessage,
  listingViolation,
  lockSubmitter,
  publicationResult,
  refusePublication,
} from '../trust/publication-policy';

const archiveRestoreSources = ['direct', 'agency', 'developer'];
export const transitions: Record<ListingState, ListingState[]> = {
  draft: ['processing'],
  processing: ['draft', 'moderation'],
  moderation: ['draft'],
  published: ['paused', 'archived', 'sold', 'rented'],
  paused: ['processing', 'archived', 'sold', 'rented'],
  archived: ['paused'],
  sold: [],
  rented: [],
  rejected: ['draft', 'processing'],
};
export function assertTransition(
  from: ListingState,
  to: ListingState,
  deal: string,
) {
  if (!transitions[from].includes(to))
    throw new ConflictException('Invalid listing transition');
  if (
    (to === 'sold' && deal !== 'sale') ||
    (to === 'rented' && deal === 'sale')
  )
    throw new BadRequestException('Deal/status mismatch');
}
export const fields = {
  title: z.string().trim().max(200),
  price: z.number().positive().max(99_999_999_999_999).multipleOf(0.01),
  description: z.string().max(10000),
  terms: z
    .record(
      z.string().max(50),
      z.union([z.string().max(1000), z.number(), z.boolean()]),
    )
    .refine(
      (t) =>
        t.commissionFixed === undefined ||
        (t.commission === undefined &&
          z
            .number()
            .positive()
            .max(999999999)
            .multipleOf(0.01)
            .safeParse(t.commissionFixed).success),
      { path: ['commissionFixed'], message: 'Invalid fixed commission' },
    )
    .refine((terms) => !Object.hasOwn(terms, 'externalMedia'), {
      message: 'Use the externalMedia field to update media links',
    })
    .superRefine((terms, context) => {
      if (terms.vacantFrom !== undefined && !isVacantFrom(terms.vacantFrom))
        context.addIssue({
          code: 'custom',
          path: ['vacantFrom'],
          message: 'Укажите корректную дату освобождения квартиры.',
        });
      if (
        terms.commissionPayer !== undefined &&
        !isRentalCommissionPayer(terms.commissionPayer)
      )
        context.addIssue({
          code: 'custom',
          path: ['commissionPayer'],
          message: 'Выберите, кто платит комиссию.',
        });
      for (const key of shortRentTimeKeys)
        if (terms[key] !== undefined && !isShortRentTime(terms[key]))
          context.addIssue({
            code: 'custom',
            path: [key],
            message: 'Укажите время в формате ЧЧ:ММ от 00:00 до 23:59.',
          });
      const validated = commercialRentalFields.safeParse(terms);
      if (!validated.success)
        for (const { path, message } of validated.error.issues)
          context.addIssue({ code: 'custom', path, message });
    })
    .refine(
      (terms) =>
        terms.contactName === undefined ||
        z.string().trim().min(1).max(100).safeParse(terms.contactName).success,
      { path: ['contactName'], message: 'Invalid public contact name' },
    )
    .refine(
      (terms) =>
        terms.contactMode === undefined ||
        terms.contactMode === 'calls' ||
        terms.contactMode === 'messages' ||
        terms.contactMode === 'both',
      { path: ['contactMode'], message: 'Invalid contact preference' },
    )
    .refine(
      (terms) =>
        terms.houseOffer === undefined ||
        terms.houseOffer === 'whole' ||
        terms.houseOffer === 'part',
      { path: ['houseOffer'], message: 'Invalid house offer' },
    )
    .refine(
      (terms) =>
        terms.guestCapacity === undefined ||
        z.number().int().min(1).max(9999).safeParse(terms.guestCapacity)
          .success,
      { path: ['guestCapacity'], message: 'Invalid guest capacity' },
    )
    .refine(
      (terms) =>
        optionalLongRentDuration.safeParse(terms.longRentDuration).success,
      { path: ['longRentDuration'], message: 'Invalid rental duration' },
    )
    .refine(
      (terms) =>
        optionalCommercialLeaseType.safeParse(terms.commercialLeaseType)
          .success,
      {
        path: ['commercialLeaseType'],
        message: 'Invalid commercial lease type',
      },
    )
    .refine(
      ({ availableFrom, availableUntil }) =>
        z.iso.date().optional().safeParse(availableFrom).success &&
        z.iso.date().optional().safeParse(availableUntil).success &&
        (availableFrom === undefined ||
          availableUntil === undefined ||
          String(availableFrom) < String(availableUntil)),
      { path: ['availableUntil'], message: 'Invalid availability period' },
    )
    .meta({
      properties: {
        ...longRentDurationTermsOpenApi.properties,
        ...commercialRentalProperties,
        ...rentalPaymentProperties,
        ...rentalPartnerProperties,
        ...shortRentTimeProperties,
        saleType: { type: 'string', enum: ['direct', 'alternative'] },
        guestCapacity: { type: 'integer', minimum: 1, maximum: 9999 },
        minimumNights: { type: 'integer', minimum: 1, maximum: 365 },
        availableFrom: { type: 'string', format: 'date' },
        availableUntil: { type: 'string', format: 'date' },
        commercialLeaseType: commercialLeaseTypeOpenApi,
      },
    }),
};
const manualDescriptionLimit = LISTING_DESCRIPTION_LIMIT;
export const editableDescription = fields.description.describe(
  'Up to 3000 characters when changed. A longer existing description may be sent unchanged.',
);
export const patchListingSchema = z.strictObject({
  version: z.number().int().positive(),
  title: fields.title.optional(),
  price: fields.price
    .nullable()
    .optional()
    .describe(
      'Omit to keep the current price. Only a draft accepts null to clear it.',
    ),
  description: editableDescription.optional(),
  terms: fields.terms.optional(),
  externalMedia: listingExternalMediaChanges.optional(),
});
const createFields = {
  accountUserId: uuid.optional(),
  dealType: manualDeal,
  title: fields.title.default(''),
  price: fields.price.optional(),
  description: fields.description.max(manualDescriptionLimit).default(''),
  terms: fields.terms.default({}),
  externalMedia: listingExternalMediaChanges.optional(),
};
export const createListingSchema = z.union([
  z.object({ propertyId: uuid, ...createFields }).strict(),
  z
    .object({
      property: propertySchema,
      ...createFields,
      formDraft: listingFormReference,
    })
    .strict(),
]);

export const activeEditFields = z
  .object({
    title: fields.title.optional(),
    description: editableDescription.optional(),
    price: fields.price.optional(),
    dealType: manualDeal.optional(),
    terms: fields.terms.optional(),
    externalMedia: listingExternalMediaChanges.optional(),
    attributes: propertyAttributesSchema.optional(),
    address: publishedEditAddressSchema.optional(),
    media: activeEditMediaSchema.optional(),
  })
  .strict();
export const activeEditReference = z
  .object({ id: uuid, version: z.number().int().positive() })
  .strict();
export const activeListingEditSchema = activeEditFields
  .extend({
    version: z.number().int().positive(),
    propertyVersion: z.number().int().positive(),
    mode: z.enum(['draft', 'submit']).default('submit'),
    revision: activeEditReference.optional(),
  })
  .strict();
type ActiveEditFields = z.infer<typeof activeEditFields>;
type ActiveEditRevision = {
  id: string;
  listing_id: string;
  actor_id: string;
  version: number;
  state: 'draft' | 'pending' | 'applied' | 'rejected' | 'cancelled';
  listing_version: number;
  property_version: number;
  fields: ActiveEditFields;
  case_id: string | null;
};
function clientRevision(record: ActiveEditRevision) {
  return {
    id: record.id,
    version: record.version,
    status: record.state,
    listingVersion: record.listing_version,
    propertyVersion: record.property_version,
    fields: record.fields,
    moderationCaseId: record.case_id,
  };
}

// Present the post-expiry status and version even between worker batches.
const cabinetStatus = `CASE WHEN l.status='published'
  AND listing_publication_expires_at(l.published_at) <= statement_timestamp()
  THEN 'paused'::text ELSE l.status END`;

const cabinetExpired = `(listing_publication_expires_at(l.published_at) <= statement_timestamp()
  AND (l.status='published' OR (l.status='paused' AND EXISTS (
    SELECT 1 FROM listing_history h WHERE h.listing_id=l.id
      AND h.event='listing.publication.expired' AND h.created_at >= l.published_at
  )))) IS TRUE`;
const cabinetNeedsAction = `(l.status='rejected' OR (${cabinetExpired}))`;

const personalListings =
  'l.organization_id IS NULL AND l.seller_id=$1 AND l.deleted_at IS NULL';
const personalInventory = `SELECT l.* FROM listings l WHERE ${personalListings}`;
const teamInventory = `
  UNION ALL
  SELECT l.* FROM memberships m
  JOIN organizations o ON o.id=m.organization_id
  JOIN listings l ON l.organization_id=o.id
  WHERE m.user_id=$1 AND m.active AND o.active AND l.deleted_at IS NULL`;
function cabinetListings(actor: Actor) {
  return pendingSellerInventory(actor)
    ? personalInventory
    : personalInventory + teamInventory;
}

@Injectable()
export class Listings {
  constructor(
    private readonly db: Database,
    private readonly access: ListingAccess,
    private readonly properties: Properties,
    private readonly orgs: Organizations,
    private readonly media: Media,
    private readonly audit: Audit,
    private readonly idem: Idempotency,
    private readonly quotas: PublicationQuotas,
  ) {}
  /** Internal capture at the authoritative public-policy query, in caller's transaction. */
  async publicPriceSnapshot(id: string, sql: Sql, capturedAt: Date) {
    const listing = await this.access.visible(id, sql);
    if (!listing) return null;
    if (listing.price === null)
      throw new Error('Invalid public price snapshot');
    return buildPublicPriceSnapshot({
      price: listing.price,
      currency: 'RUB',
      listingVersion: listing.version,
      capturedAt,
    });
  }
  async create(actor: Actor, body: unknown, key: unknown) {
    listingSeller(actor);
    const input = parse(createListingSchema, body);
    if (input.accountUserId !== undefined && input.accountUserId !== actor.id)
      throw new ForbiddenException(
        'Учётная запись изменилась. Откройте кабинет заново.',
      );
    requireListingText(input);
    requireValidPartnerCommission(input.terms, input.dealType, actor.role);
    if ('property' in input)
      validateOfferedRoomCount(
        input.property.attributes.rooms_for_rent,
        input.dealType,
      );
    return this.idem.run(
      actor,
      'listing.create',
      key,
      input,
      async (sql) => {
        await this.quotas.assertCanCreate(sql, actor.id);
        if ('formDraft' in input) {
          const [draft] = await this.db.rows<{
            version: number;
            listing_id: string | null;
          }>(
            'SELECT version,listing_id FROM listing_form_drafts WHERE id=$1 AND owner_id=$2 FOR UPDATE',
            [input.formDraft.id, actor.id],
            sql,
          );
          if (!draft)
            throw new NotFoundException('Listing form draft not found');
          if (draft.listing_id || draft.version !== input.formDraft.version)
            throw new ConflictException(
              'Listing form draft is stale or already completed',
            );
        }
        const property =
          'propertyId' in input
            ? await this.properties.access(actor, input.propertyId, sql, true)
            : await this.properties.createWithSql(actor, input.property, sql);
        if ('propertyId' in input)
          await this.properties.checkListingAddress(property, sql);
        validateNewBuildSaleContract(
          input.dealType,
          property.category_code,
          property.attributes.new_build_sale_contract,
        );
        requireLongRentDurationScope(
          input.terms.longRentDuration,
          input.dealType,
          property.category_code,
        );
        requireCommercialLeaseType(
          input.terms.commercialLeaseType,
          input.dealType,
          property.category_code,
        );
        if (
          input.terms.houseOffer !== undefined &&
          !supportsHouseOffer(input.dealType, property.category_code)
        )
          throw new BadRequestException(
            'House offer applies to houses for sale or long-term rent',
          );
        requireManualScenario(input.dealType, property.category_code);
        requireManualTerms(input.dealType, property.category_code, input.terms);
        requireManualAttributes(
          input.dealType,
          property.category_code,
          property.attributes,
        );
        let kind = 'direct';
        if (property.organization_id)
          kind = (
            await this.orgs.permission(
              actor,
              property.organization_id,
              false,
              sql,
            )
          ).kind;
        const [source] = await this.db.rows<{ id: string }>(
          'INSERT INTO listing_sources(kind,organization_id,metadata) VALUES($1,$2,$3) RETURNING id',
          [
            kind,
            property.organization_id,
            JSON.stringify({
              createdBy: actor.id,
              manualListingVersion,
              requiresRentalUtilities: true,
            }),
          ],
          sql,
        );
        if (!('formDraft' in input))
          await requireFreeListingDraftSlot(sql, actor.id);
        const [listing] = await this.db.rows<Listing>(
          'INSERT INTO listings(property_id,source_id,seller_id,organization_id,deal_type,title,price,description,terms) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING *',
          [
            property.id,
            source!.id,
            actor.id,
            property.organization_id,
            input.dealType,
            input.title,
            input.price ?? null,
            input.description,
            JSON.stringify(
              listingTermsForWrite(undefined, input.terms, input.externalMedia),
            ),
          ],
          sql,
        );
        await selectDefaultListingPhone(sql, listing!);
        await this.audit.history(
          sql,
          actor.id,
          listing!.id,
          'listing.created',
          {},
          listing!,
        );
        if ('formDraft' in input)
          await sql.query(
            'UPDATE listing_form_drafts SET listing_id=$2,form=NULL,updated_at=now() WHERE id=$1',
            [input.formDraft.id, listing!.id],
          );
        return listing!;
      },
      async (sql) => {
        if ('propertyId' in input)
          await this.properties.access(actor, input.propertyId, sql);
        else if (input.property.organizationId)
          await this.orgs.permission(
            actor,
            input.property.organizationId,
            false,
            sql,
          );
      },
    );
  }
  async privateGet(actor: Actor, id: string) {
    return this.db.transaction((sql) => this.currentForEditor(actor, id, sql));
  }
  private async currentForEditor(actor: Actor, id: string, sql: Sql) {
    const listing = await this.access.get(actor, id, sql, true);
    if (
      listing.status === 'published' &&
      (await expireListingIfDue(sql, id, this.audit))
    )
      return this.access.get(actor, id, sql);
    return listing;
  }
  async published(id: string) {
    const listing = await this.access.visible(id);
    if (!listing) throw new NotFoundException();
    const [propertyRow] = await this.db.rows(
      `SELECT p.id,p.category_code,
              p.attributes || jsonb_strip_nulls(jsonb_build_object(
                'floor',f.number,'building_year',EXTRACT(YEAR FROM b.completion_date)
              )) AS attributes,
              a.formatted,a.locality,a.district,a.region_code,a.coordinates_unconfirmed,ST_X(a.point) AS longitude,ST_Y(a.point) AS latitude,
              (SELECT row_to_json(facts) FROM (
                SELECT ${newBuildFactsSelect} FROM listing_new_build_facts new_build WHERE new_build.listing_id=$2
              ) facts) AS new_build_facts
       FROM properties p JOIN addresses a ON a.id=p.address_id
       LEFT JOIN floors f ON f.id=p.floor_id LEFT JOIN buildings b ON b.id=p.building_id
       WHERE p.id=$1`,
      [listing.property_id, id],
    );
    const { new_build_facts: newBuildFactsRow, ...property } =
      propertyRow ?? {};
    const newBuild = newBuildFactsRow
      ? newBuildFactsOf(newBuildFactsRow)
      : undefined;
    const [[counts], contact, media, professionals] = await Promise.all([
      this.db.rows<{
        metrics: ListingMetrics;
        bonusHighlightUntil: Date | null;
      }>(
        `SELECT ${listingMetrics('$1')} AS metrics, ${bonusHighlightUntil('$1', '$2')} AS "bonusHighlightUntil"`,
        [id, listing.published_at],
      ),
      publicListingContact(this.db.pool, id),
      this.media.publicAssets(this.db.pool, id),
      this.db.rows<
        Pick<
          ProfessionalCard,
          'imageId' | 'rating' | 'reviewCount' | 'writtenReviewCount'
        > & {
          id: string;
          name: string;
          kind: 'agent' | 'agency';
          registeredMonth: string | null;
          showRating: boolean;
          activeListings: number;
        }
      >(
        `WITH authors AS (
           SELECT DISTINCT p.id, p.display_name AS name, p.image_id, p.show_rating,
                  p.agent_id, p.agency_id, ${profileRegistrationMonth} AS "registeredMonth",
                  CASE WHEN p.agent_id IS NULL THEN 'agency' ELSE 'agent' END AS kind
           ${visibleProfessionals}
           AND (p.agent_id = $1 OR p.agency_id = $2)
         )
         SELECT p.id, p.name, p.kind, p.image_id AS "imageId", p."registeredMonth",
                p.show_rating AS "showRating", scores.*,
                ${publicProfessionalListingCount} AS "activeListings"
         FROM authors p CROSS JOIN LATERAL (${publicProfessionalRating('p')}) scores
         ORDER BY p.kind, p.id`,
        [listing.seller_id, listing.organization_id],
      ),
    ]);
    const commercialLeaseType = readCommercialLeaseType(
      listing.terms?.commercialLeaseType,
      listing.deal_type,
      property?.category_code,
    );
    return {
      id: listing.id,
      title: listing.title,
      price: listing.price,
      dealType: listing.deal_type,
      description: listing.description,
      sellerType: listing.seller_type,
      version: listing.version,
      ...(listing.availability_confirmed_at && {
        availabilityConfirmedAt:
          listing.availability_confirmed_at.toISOString(),
      }),
      metrics: counts?.metrics,
      ...(counts?.bonusHighlightUntil && {
        bonusHighlightUntil: counts.bonusHighlightUntil,
      }),
      ...(typeof listing.terms?.contactName === 'string' &&
        listing.terms.contactName.trim() && {
          contactName: listing.terms.contactName.trim(),
        }),
      ...(supportsHouseOffer(listing.deal_type, property?.category_code) &&
        (listing.terms?.houseOffer === 'whole' ||
          listing.terms?.houseOffer === 'part') && {
          houseOffer: listing.terms.houseOffer,
        }),
      ...(commercialLeaseType && { commercialLeaseType }),
      rentalTerms: publicRentalTerms(
        listing.deal_type,
        listing.terms,
        property?.category_code,
        { price: listing.price, area: property.attributes?.area },
      ),
      ...(listing.deal_type === 'sale' && {
        saleTerms: publicSaleTerms(listing.terms, property?.category_code),
      }),
      ...(listing.deal_type === 'sale' &&
        ['agent', 'agency'].includes(listing.seller_type) && {
          partnerCommission: readPartnerCommission(listing.terms),
          clientCommission: readClientCommission(listing.terms),
        }),
      externalMedia: readListingExternalMedia(listing.terms?.externalMedia),
      contact,
      professionals,
      ...(newBuild && { newBuild }),
      property: propertyRow && {
        ...property,
        attributes: publicNewBuildAttributes(
          publicAccessibilityAttributes(
            publicRoomAttributes(
              cleanListingAttributes(
                listing.deal_type,
                property.category_code,
                property.attributes,
              ),
              property.category_code,
              listing.deal_type,
            ),
            property.category_code,
          ),
        ),
      },
      media,
    };
  }
  async mine(actor: Actor, query: unknown) {
    const input = parse(
      z.object({
        after: uuid.optional(),
        limit: z.coerce.number().int().min(1).max(100).default(20),
        q: z.string().trim().max(200).optional(),
        deal: z.enum(['sale', 'rent']).optional(),
        category: z.string().max(100).optional(),
        status: z
          .enum(['needs_action', ...Object.keys(transitions)] as [
            string,
            ...string[],
          ])
          .optional(),
      }),
      query,
    );
    return this.db.rows(
      `SELECT l.*, resolved.status AS status, ${cabinetExpired} AS publication_expired,
              l.status='archived' AND s.kind=ANY($8::text[]) AS can_restore_archive,
              l.version + (resolved.status <> l.status)::int AS version, a.formatted AS address, p.attributes->>'area' AS area, p.attributes->>'floor' AS floor,
              p.category_code, p.attributes->>'room_area' AS room_area,
              p.attributes->>'rooms' AS rooms, p.attributes->>'floors' AS floors, p.attributes->>'living_area' AS living_area,
              CASE
                WHEN l.published_at IS NULL OR resolved.status='published' THEN NULL
                WHEN l.status='published' THEN listing_publication_expires_at(l.published_at)
                ELSE (
                  SELECT least(h.created_at, listing_publication_expires_at(l.published_at))
                  FROM listing_history h
                  WHERE h.listing_id=l.id AND h.created_at >= l.published_at
                    AND h.before_data->>'status'='published' AND h.after_data->>'status'<>'published'
                  ORDER BY h.id DESC LIMIT 1
                )
              END AS unpublished_at,
              a.locality AS cabinet_locality, a.coordinates_unconfirmed, ST_Y(a.point) AS cabinet_latitude, ST_X(a.point) AS cabinet_longitude,
              (SELECT COALESCE(jsonb_agg(jsonb_build_object(
                 'name', route.name,
                 'walk_minutes', CASE WHEN jsonb_typeof(route.walk) IN ('number','string') THEN route.walk END,
                 'transit_minutes', CASE WHEN jsonb_typeof(route.transit) IN ('number','string') THEN route.transit END
               ) ORDER BY station.position), '[]'::jsonb)
               FROM (VALUES (1,'metro'), (2,'additional_metro'), (3,'metro_3'), (4,'metro_4')) AS station(position, field)
               CROSS JOIN LATERAL (SELECT
                 regexp_replace(p.attributes->>station.field, '^[[:space:]]+|[[:space:]]+$', '', 'g') AS name,
                 p.attributes->(station.field || '_walk_minutes') AS walk,
                 p.attributes->(station.field || '_transit_minutes') AS transit
               ) AS route
               WHERE jsonb_typeof(p.attributes->station.field)='string' AND route.name<>'') AS cabinet_metro,
         photos.ids[1] AS cover_photo_id, photos.ids AS photo_ids,
         visits.views,
         CASE WHEN l.seller_id=$1 AND ($9::boolean OR ($10::boolean AND l.organization_id IS NULL))
              THEN visits.daily_views END AS daily_views,
         CASE WHEN l.seller_id=$1 THEN (SELECT count(*)::int FROM account_listings f WHERE f.listing_id=l.id AND f.kind='favorite') END AS favorites,
         CASE WHEN l.seller_id=$1 THEN (SELECT count(DISTINCT e.actor_hash)::int FROM analytics_events e
          WHERE e.listing_id=l.id AND e.kind='contact_reveal' AND e.day=${analyticsUtcDay}) END AS unique_contacts_today,
         CASE WHEN l.seller_id=$1 THEN (SELECT count(*)::int FROM analytics_events e
          WHERE e.listing_id=l.id AND e.kind='contact_reveal'
          AND e.day BETWEEN ${analyticsUtcDay}-13 AND ${analyticsUtcDay}) END AS contact_reveals,
         CASE WHEN l.seller_id=$1 THEN COALESCE(activity.recorded_views,0)::double precision END AS recorded_views,
         CASE WHEN l.seller_id=$1 THEN (SELECT count(*)::int FROM inquiry_threads t
          WHERE t.listing_id=l.id AND t.seller_id=l.seller_id) END AS lifetime_inquiries,
         CASE WHEN l.seller_id=$1 THEN COALESCE(activity.favorite_additions,0)::double precision END AS recorded_favorite_additions,
         CASE WHEN l.seller_id=$1 THEN COALESCE(activity.call_clicks,0)::double precision END AS recorded_call_clicks
       FROM (${cabinetListings(actor)}) AS l JOIN properties p ON p.id=l.property_id
       JOIN addresses a ON a.id=p.address_id
       JOIN listing_sources s ON s.id=l.source_id
       LEFT JOIN listing_activity_totals activity ON activity.listing_id=l.id AND l.seller_id=$1
       CROSS JOIN LATERAL (
         SELECT COALESCE(array_agg(m.id ORDER BY ${listingPhotoOrder}), '{}'::uuid[]) AS ids
         FROM media m
         WHERE m.listing_id=l.id AND m.kind='photo' AND m.state='ready' AND m.variants ? 'small'
       ) AS photos
       CROSS JOIN LATERAL (
         SELECT COALESCE(sum(d.views),0)::int AS views,
                array_agg(COALESCE(d.views,0) ORDER BY calendar.day_offset) AS daily_views
         FROM generate_series(-13,0) AS calendar(day_offset)
         LEFT JOIN (
           SELECT e.day, count(*)::int AS views
           FROM analytics_events e
           WHERE e.listing_id=l.id AND e.kind='view'
             AND e.day BETWEEN ${analyticsUtcDay}-13 AND ${analyticsUtcDay}
           GROUP BY e.day
         ) AS d ON d.day=${analyticsUtcDay}+calendar.day_offset
       ) AS visits
       CROSS JOIN LATERAL (SELECT ${cabinetStatus} AS status) AS resolved
       WHERE ($2::uuid IS NULL OR l.id>$2)
         AND ($4::text IS NULL OR resolved.status::text=$4 OR ($4='needs_action' AND ${cabinetNeedsAction}))
         AND ($5::text IS NULL OR ($5='sale' AND l.deal_type='sale') OR ($5='rent' AND l.deal_type IN ('long_rent','short_rent')))
         AND ${cabinetSearchClause('$6', 'l.id', [
           'l.title',
           'a.formatted',
           'l.description',
           "p.attributes->>'metro'",
           "p.attributes->>'additional_metro'",
           "p.attributes->>'metro_3'",
           "p.attributes->>'metro_4'",
         ])}
         AND ($7::text IS NULL OR p.category_code=$7)
       ORDER BY l.id LIMIT $3`,
      [
        actor.id,
        input.after ?? null,
        input.limit,
        input.status ?? null,
        input.deal ?? null,
        input.q || null,
        input.category || null,
        archiveRestoreSources,
        // Match Analytics.listing, including the personal-report exception for approved agents.
        actor.registration_approval_state === 'approved' &&
          Boolean(actor.email_verified_at && actor.phone_verified_at),
        isApprovedAgent(actor),
      ],
    );
  }

  async personalStats(actor: Actor) {
    if (!(
      isApprovedAgent(actor) ||
      (actor.role === 'agent' && pendingSellerInventory(actor))
    ))
      throw new ForbiddenException();
    const [stats] = await this.db.rows<{
      statuses: Partial<Record<ListingState, number>>;
      daily: {
        date: string;
        views: number;
        reveals: number;
        leads: number;
        publishedListings: number | null;
      }[];
    }>(
      `WITH personal AS MATERIALIZED (
         SELECT l.id, ${cabinetStatus} AS status FROM listings l WHERE ${personalListings}
       ), report_window AS (
         SELECT (statement_timestamp() AT TIME ZONE 'UTC')::date AS today
       ), calendar AS (
         SELECT today - days_ago AS day,
                ((today - days_ago + 1)::timestamp AT TIME ZONE 'UTC') AS closes_at,
                days_ago=0 AS is_today
         FROM report_window CROSS JOIN generate_series(0,13) AS days(days_ago)
       ), personal_publications AS MATERIALIZED (
         SELECT l.id,l.created_at,l.deleted_at,l.published_at,
                listing_publication_expires_at(l.published_at) AS latest_expiry
         FROM listings l CROSS JOIN report_window w
         WHERE l.organization_id IS NULL AND l.seller_id=$1
           AND l.created_at < (w.today::timestamp AT TIME ZONE 'UTC')
           AND listing_publication_expires_at(l.published_at) >= ((w.today-12)::timestamp AT TIME ZONE 'UTC')
           AND (l.deleted_at IS NULL OR l.deleted_at >= ((w.today-12)::timestamp AT TIME ZONE 'UTC'))
       ), publication_events AS MATERIALIZED (
         SELECT h.listing_id,h.id,p.deleted_at,
                CASE WHEN h.event='listing.publication.renewed'
                     THEN (h.after_data->>'published_at')::timestamptz
                     ELSE h.created_at END AS occurred_at,
                h.after_data->>'status'='published' AS published
         FROM personal_publications p JOIN listing_history h ON h.listing_id=p.id
         WHERE h.event='listing.publication.renewed'
            OR (h.before_data->>'status'='published') <> (h.after_data->>'status'='published')
       ), publication_periods AS MATERIALIZED (
         SELECT occurred_at,published,least(
                  lead(occurred_at) OVER (PARTITION BY listing_id ORDER BY occurred_at,id),
                  listing_publication_expires_at(occurred_at),deleted_at
                ) AS ends_at
         FROM publication_events WHERE occurred_at IS NOT NULL
       ), uncertain_publications AS (
         SELECT p.created_at,p.deleted_at,p.latest_expiry
         FROM personal_publications p
         WHERE NOT EXISTS (
           SELECT 1 FROM publication_events e
           WHERE e.listing_id=p.id AND e.published
             AND date_trunc('milliseconds',e.occurred_at)=date_trunc('milliseconds',p.published_at)
         )
       ), historical_publications AS (
         SELECT c.day, CASE WHEN EXISTS (
           SELECT 1 FROM uncertain_publications u
           WHERE u.created_at<c.closes_at AND u.latest_expiry>=c.closes_at
             AND (u.deleted_at IS NULL OR u.deleted_at>=c.closes_at)
         ) THEN NULL ELSE (
           SELECT count(*)::int FROM publication_periods p
           WHERE p.published AND p.occurred_at<c.closes_at AND p.ends_at>=c.closes_at
         ) END AS total
         FROM calendar c WHERE NOT c.is_today
       ), activity AS (
         SELECT e.day,
                (count(*) FILTER (WHERE e.kind='view'))::int AS views,
                (count(*) FILTER (WHERE e.kind='contact_reveal'))::int AS reveals
         FROM analytics_events e JOIN personal p ON p.id=e.listing_id
         CROSS JOIN report_window w
         WHERE e.kind IN ('view', 'contact_reveal') AND e.day BETWEEN w.today-13 AND w.today
         GROUP BY e.day
       ), inquiries AS (
         SELECT (t.created_at AT TIME ZONE 'UTC')::date AS day, count(*)::int AS leads
         FROM inquiry_threads t JOIN personal p ON p.id=t.listing_id
         CROSS JOIN report_window w
         WHERE t.seller_id=$1
           AND t.created_at >= ((w.today-13)::timestamp AT TIME ZONE 'UTC')
           AND t.created_at < ((w.today+1)::timestamp AT TIME ZONE 'UTC')
         GROUP BY 1
       ), inventory_counts AS (
         SELECT status, count(*)::int AS listings FROM (
           SELECT status FROM personal
           UNION ALL
           SELECT 'draft'::text FROM listing_form_drafts
           WHERE owner_id=$1 AND listing_id IS NULL AND ${personalForm}
         ) AS inventory GROUP BY status
       )
       SELECT coalesce((SELECT jsonb_object_agg(status,listings) FROM inventory_counts),'{}'::jsonb) AS statuses,
              jsonb_agg(jsonb_build_object(
                'date',to_char(c.day,'YYYY-MM-DD'),
                'views',coalesce(a.views,0),
                'reveals',coalesce(a.reveals,0),
                'leads',coalesce(i.leads,0),
                'publishedListings',CASE WHEN c.is_today
                  THEN coalesce((SELECT listings FROM inventory_counts WHERE status='published'),0)
                  ELSE h.total END
              ) ORDER BY c.day) AS daily
       FROM calendar c LEFT JOIN activity a ON a.day=c.day LEFT JOIN inquiries i ON i.day=c.day
       LEFT JOIN historical_publications h ON h.day=c.day`,
      [actor.id],
    );
    const { statuses: countedStatuses, daily } = stats!;
    const statuses = {
      draft: 0,
      processing: 0,
      moderation: 0,
      published: 0,
      paused: 0,
      archived: 0,
      sold: 0,
      rented: 0,
      rejected: 0,
      ...countedStatuses,
    } satisfies Record<ListingState, number>;
    const result = {
      windowDays: 14,
      listings: Object.values(statuses).reduce((sum, count) => sum + count, 0),
      views: 0,
      reveals: 0,
      leads: 0,
      statuses,
      daily,
    };
    for (const day of daily) {
      result.views += day.views;
      result.reveals += day.reveals;
      result.leads += day.leads;
    }
    return result;
  }

  async summary(actor: Actor, status?: string) {
    requireInventoryRead(actor);
    const [counts] = await this.db.rows<{
      total: number;
      sale: number;
      rent: number;
      active: number;
      drafts: number;
      removed: number;
      archived: number;
      needsAction: number;
    }>(
      `SELECT (count(*) FILTER (WHERE $2::text IS NULL OR status=$2 OR ($2='needs_action' AND needs_action)))::int AS total,
              (count(*) FILTER (WHERE deal='sale' AND ($2::text IS NULL OR status=$2 OR ($2='needs_action' AND needs_action))))::int AS sale,
              (count(*) FILTER (WHERE deal IN ('long_rent','short_rent') AND ($2::text IS NULL OR status=$2 OR ($2='needs_action' AND needs_action))))::int AS rent,
              (count(*) FILTER (WHERE status='published'))::int AS active,
              (count(*) FILTER (WHERE status='draft'))::int AS drafts,
              (count(*) FILTER (WHERE status='paused'))::int AS removed,
              (count(*) FILTER (WHERE status='archived'))::int AS archived,
              (count(*) FILTER (WHERE needs_action))::int AS "needsAction"
       FROM (
         SELECT l.deal_type::text AS deal, ${cabinetStatus} AS status, ${cabinetNeedsAction} AS needs_action FROM (${cabinetListings(actor)}) AS l
         UNION ALL
         SELECT form->>'deal', 'draft'::text, false FROM listing_form_drafts
         WHERE owner_id=$1 AND listing_id IS NULL ${pendingFormFilter(actor)}
       ) AS offers`,
      [actor.id, status ?? null],
    );
    return counts!;
  }
  async patch(actor: Actor, id: string, body: unknown) {
    listingSeller(actor);
    const input = parse(patchListingSchema, body);
    return this.db.transaction(async (sql) => {
      const listing = await this.currentForEditor(actor, id, sql);
      if (listing.version !== input.version)
        throw new ConflictException('Stale listing version');
      if (!['draft', 'paused', 'rejected'].includes(listing.status))
        throw new ConflictException('Pause active listing before editing');
      if (input.price === null && listing.status !== 'draft')
        throw new BadRequestException('Only a draft price can be cleared');
      requireListingText(input);
      if (
        input.description !== undefined &&
        input.description !== listing.description &&
        input.description.length > manualDescriptionLimit
      )
        throw new BadRequestException({
          message: 'Описание должно содержать не более 3 000 символов.',
          fields: [
            { path: 'description', message: 'Не более 3 000 символов.' },
          ],
        });
      if (
        input.terms &&
        listing.seller_id !== actor.id &&
        ['contactMode', 'contactName'].some(
          (key) => input.terms![key] !== listing.terms?.[key],
        )
      )
        throw new ForbiddenException(
          'Контакты объявления может изменить только автор.',
        );
      if (input.terms && containsPartnerCommission(input.terms)) {
        const [seller] = await this.db.rows<{ role: string }>(
          'SELECT role FROM users WHERE id=$1',
          [listing.seller_id],
          sql,
        );
        requireValidPartnerCommission(
          input.terms,
          listing.deal_type,
          seller?.role ?? '',
        );
      }
      if (input.terms) {
        const [property] = await this.db.rows<{ category_code: string }>(
          'SELECT category_code FROM properties WHERE id=$1',
          [listing.property_id],
          sql,
        );
        if (
          input.terms.houseOffer !== undefined &&
          !supportsHouseOffer(listing.deal_type, property?.category_code)
        )
          throw new BadRequestException(
            'House offer applies to houses for sale or long-term rent',
          );
        requireLongRentDurationScope(
          input.terms.longRentDuration,
          listing.deal_type,
          property?.category_code,
        );
        requireCommercialLeaseType(
          input.terms.commercialLeaseType,
          listing.deal_type,
          property?.category_code,
        );
        requireManualTerms(
          listing.deal_type,
          property!.category_code,
          input.terms,
          false,
          listing.terms,
        );
      }
      if (listing.status !== 'draft')
        await requireFreeListingDraftSlot(sql, listing.seller_id);
      const [updated] = await this.db.rows<Listing>(
        `UPDATE listings SET title=COALESCE($2,title),price=$3,description=COALESCE($4,description),terms=COALESCE($5,terms),status='draft',version=version+1,updated_at=now() WHERE id=$1 RETURNING *`,
        [
          id,
          input.title ?? null,
          input.price === undefined ? listing.price : input.price,
          input.description ?? null,
          input.terms || input.externalMedia
            ? JSON.stringify(
                listingTermsForWrite(
                  listing.terms,
                  input.terms,
                  input.externalMedia,
                ),
              )
            : null,
        ],
        sql,
      );
      await this.audit.history(
        sql,
        actor.id,
        id,
        'listing.fields.changed',
        listing,
        updated!,
      );
      return updated!;
    });
  }
  private async openActiveEdit(sql: Sql, listingId: string, lock = false) {
    const [revision] = await this.db.rows<ActiveEditRevision>(
      `SELECT e.*,c.id AS case_id FROM listing_active_edits e
       LEFT JOIN moderation_cases c ON c.active_edit_id=e.id
       WHERE e.listing_id=$1 AND e.state IN ('draft','pending')${lock ? ' FOR UPDATE OF e' : ''}`,
      [listingId],
      sql,
    );
    return revision;
  }
  async activeEdit(actor: Actor, id: string) {
    listingSeller(actor);
    return this.db.transaction(async (sql) => {
      const listing = await this.access.get(actor, id, sql);
      const revision = await this.openActiveEdit(sql, listing.id);
      const published = await this.access.visible(listing.id, sql);
      return {
        revision: revision ? clientRevision(revision) : null,
        addressChangeAllowed:
          !!published &&
          canRelocatePublishedProperty(
            await this.properties.access(actor, listing.property_id, sql),
          ),
      };
    });
  }
  private async activeEditListing(actor: Actor, id: string, sql: Sql) {
    const reference = await this.access.get(actor, id, sql);
    await lockContactSeller(sql, reference.id);
    const property = await this.properties.access(
      actor,
      reference.property_id,
      sql,
      true,
    );
    const listing = await this.currentForEditor(actor, id, sql);
    if (
      listing.property_id !== property.id ||
      listing.seller_id !== reference.seller_id ||
      listing.status !== 'published' ||
      !(await this.access.visible(id, sql))
    )
      throw new ConflictException(
        'Активное объявление изменилось. Откройте редактор снова.',
      );
    return { listing, property };
  }
  private async activeEditProposal(
    sql: Sql,
    actorId: string,
    listing: Listing,
    property: Property,
    fields: ActiveEditFields,
  ) {
    if (
      fields.description !== undefined &&
      fields.description !== listing.description &&
      fields.description.length > manualDescriptionLimit
    )
      throw new BadRequestException(
        'Описание должно содержать не более 3 000 символов.',
      );
    const dealType = fields.dealType ?? listing.deal_type;
    if (fields.attributes) {
      validateRoomAttributes(property.category_code, fields.attributes);
      validateNewBuildAttributes(property.category_code, fields.attributes);
      validateParkingAttributes(property.category_code, fields.attributes);
      validateAccessibilityAttributes(
        property.category_code,
        fields.attributes,
      );
      validateManualRoomArea(
        property.category_code,
        fields.attributes,
        property.attributes,
      );
      validateOfferedRoomCount(
        fields.attributes.rooms_for_rent,
        dealType,
        property.attributes.rooms_for_rent,
      );
    }
    requireLongRentDurationScope(
      fields.terms?.longRentDuration,
      dealType,
      property.category_code,
    );
    let terms =
      fields.terms || fields.externalMedia
        ? listingTermsForWrite(
            listing.terms,
            fields.terms,
            fields.externalMedia,
          )
        : { ...listing.terms };
    if (dealType !== listing.deal_type && !fields.terms)
      terms = cleanManualTerms(dealType, property.category_code, terms);
    requireCommercialLeaseType(
      terms.commercialLeaseType,
      dealType,
      property.category_code,
    );
    if (
      listing.seller_id !== actorId &&
      ['contactMode', 'contactName'].some(
        (key) => terms[key] !== listing.terms?.[key],
      )
    )
      throw new ForbiddenException(
        'Контакты объявления может изменить только автор.',
      );
    if (containsPartnerCommission(terms)) {
      const [seller] = await this.db.rows<{ role: string }>(
        'SELECT role FROM users WHERE id=$1',
        [listing.seller_id],
        sql,
      );
      requireValidPartnerCommission(terms, dealType, seller?.role ?? '');
    }
    if (
      terms.houseOffer !== undefined &&
      !supportsHouseOffer(dealType, property.category_code)
    )
      throw new BadRequestException(
        'House offer applies to houses for sale or long-term rent',
      );
    const proposed = {
      ...listing,
      title: fields.title ?? listing.title,
      description: fields.description ?? listing.description,
      price: fields.price !== undefined ? String(fields.price) : listing.price,
      deal_type: dealType,
      terms,
    };
    let attributes = fields.attributes ?? property.attributes;
    if (
      property.category_code === 'room' &&
      listing.deal_type === 'long_rent' &&
      dealType !== listing.deal_type &&
      attributes.rooms_for_rent !== undefined
    ) {
      attributes = { ...attributes };
      delete attributes.rooms_for_rent;
    }
    validateNewBuildSaleContract(
      dealType,
      property.category_code,
      attributes.new_build_sale_contract,
    );
    if (dealType !== listing.deal_type) {
      requireManualScenario(dealType, property.category_code);
      if (!fields.attributes)
        attributes = cleanListingAttributes(
          dealType,
          property.category_code,
          attributes,
        );
    }
    if (fields.terms || dealType !== listing.deal_type)
      requireManualTerms(
        dealType,
        property.category_code,
        terms,
        false,
        dealType === listing.deal_type ? listing.terms : undefined,
      );
    if (fields.attributes || dealType !== listing.deal_type)
      requireManualAttributes(
        dealType,
        property.category_code,
        attributes,
        property.attributes,
      );
    const proposedProperty = { ...property, attributes };
    const material =
      proposed.title !== listing.title ||
      proposed.description !== listing.description ||
      proposed.deal_type !== listing.deal_type ||
      fields.address !== undefined ||
      !isDeepStrictEqual(terms, listing.terms ?? {}) ||
      !isDeepStrictEqual(proposedProperty.attributes, property.attributes);
    return { proposed, proposedProperty, material };
  }
  private async sourcePolicy(sql: Sql, listing: Listing) {
    const {
      rows: [source],
    } = await sql.query<{
      kind: string;
      manual_version: string | null;
      requires_utilities: boolean;
    }>(
      `SELECT kind,metadata->>'manualListingVersion' AS manual_version,
              metadata @> '{"requiresRentalUtilities":true}'::jsonb AS requires_utilities
       FROM listing_sources WHERE id=$1`,
      [listing.source_id],
    );
    return {
      usePropertyCaption: Boolean(source && source.kind !== 'feed'),
      minimumPhotos: source?.kind === 'feed' ? (1 as const) : (3 as const),
      requireUtilities: source?.requires_utilities === true,
      strict:
        source?.kind !== 'feed' &&
        source?.manual_version === String(manualListingVersion),
    };
  }
  private async completeOffer(
    sql: Sql,
    listing: Listing,
    property: Property,
    policy?: { strict: boolean; requireUtilities: boolean },
    replacement?: ActiveEditFields['address'],
  ) {
    if (policy?.strict) {
      requireManualScenario(listing.deal_type, property.category_code);
      requireManualTerms(
        listing.deal_type,
        property.category_code,
        listing.terms ?? {},
        true,
        undefined,
        policy.requireUtilities,
      );
      if (listing.description.length > manualDescriptionLimit)
        throw new BadRequestException(
          'Описание должно содержать не более 3 000 символов.',
        );
    }
    await this.properties.complete(
      property,
      sql,
      policy?.strict ? listing.deal_type : undefined,
      replacement,
    );
  }
  private async validateActiveEdit(
    sql: Sql,
    proposed: Listing,
    property: Property,
    revision: ActiveEditRevision,
  ) {
    const policy = await this.sourcePolicy(sql, proposed);
    const { minimumPhotos } = policy;
    this.validateOfferContent(proposed);
    await this.completeOffer(
      sql,
      proposed,
      property,
      policy,
      revision.fields.address,
    );
    this.validateOfferPrice(proposed);
    await requirePublicationContact(sql, proposed);
    if (revision.fields.media)
      await validateActiveEditMedia(
        sql,
        proposed.id,
        revision.id,
        revision.fields.media,
        minimumPhotos,
      );
    else await this.media.ready(sql, proposed.id, minimumPhotos);
    return minimumPhotos;
  }
  async saveActiveEdit(
    actor: Actor,
    id: string,
    body: unknown,
    key: unknown,
    ip?: string,
  ) {
    listingSeller(actor);
    const input = parse(activeListingEditSchema, body);
    const result = await this.idem.run(
      actor,
      `listing.active_edit:${id}`,
      key,
      input,
      async (sql) => {
        if (input.mode === 'submit') await lockSubmitter(sql, actor.id);
        const { listing, property } = await this.activeEditListing(
          actor,
          id,
          sql,
        );
        if (
          listing.version !== input.version ||
          property.version !== input.propertyVersion
        )
          throw new ConflictException(
            'Объявление изменилось. Откройте редактор снова.',
          );
        const current = await this.openActiveEdit(sql, listing.id, true);
        if (current?.state === 'pending')
          throw new ConflictException('Изменения объявления уже на модерации.');
        if (current && current.actor_id !== actor.id)
          throw new ConflictException(
            'У объявления есть черновик правок другого сотрудника.',
          );
        if (
          current?.id !== input.revision?.id ||
          current?.version !== input.revision?.version ||
          (current &&
            (current.listing_version !== listing.version ||
              current.property_version !== property.version))
        )
          throw new ConflictException(
            'Черновик изменений устарел. Откройте редактор снова.',
          );

        const proposedFields = parse(activeEditFields, {
          title: input.title,
          description: input.description,
          price: input.price,
          dealType: input.dealType,
          terms: input.terms,
          externalMedia: input.externalMedia,
          address: input.address
            ? await this.properties.resolveActiveEditAddress(
                sql,
                property,
                input.address,
                current?.fields.address,
              )
            : undefined,
          attributes: input.attributes
            ? withBalconyPresence(
                property.category_code,
                input.attributes,
                current?.fields.attributes ?? property.attributes,
              )
            : undefined,
          media: input.media,
        });
        const { proposed, proposedProperty, material } =
          await this.activeEditProposal(
            sql,
            actor.id,
            listing,
            property,
            proposedFields,
          );
        if (input.mode === 'submit') {
          if (
            !proposed.title.trim() &&
            (await this.sourcePolicy(sql, listing)).usePropertyCaption
          ) {
            proposed.title = listingCardTitle(
              proposedProperty.category_code,
              proposedProperty.attributes,
            );
            proposedFields.title = proposed.title;
          }
          const violation = await listingViolation(sql, proposed, {
            id: current?.id,
            selection: proposedFields.media,
          });
          if (violation)
            return refusePublication(
              sql,
              this.audit,
              actor.id,
              ip,
              listing,
              'edit',
              violation,
            );
        }
        requireListingText(proposed);
        const [revision] = current
          ? await this.db.rows<ActiveEditRevision>(
              `UPDATE listing_active_edits SET fields=$2,version=version+1,updated_at=statement_timestamp()
             WHERE id=$1 RETURNING *,NULL::uuid AS case_id`,
              [current.id, JSON.stringify(proposedFields)],
              sql,
            )
          : await this.db.rows<ActiveEditRevision>(
              `INSERT INTO listing_active_edits(listing_id,actor_id,listing_version,property_version,fields)
             VALUES($1,$2,$3,$4,$5) RETURNING *,NULL::uuid AS case_id`,
              [
                listing.id,
                actor.id,
                listing.version,
                property.version,
                JSON.stringify(proposedFields),
              ],
              sql,
            );
        if (input.mode === 'draft')
          return {
            state: 'draft' as const,
            listing: listingWithExternalMedia(listing),
            revision: clientRevision(revision!),
          };
        const minimumPhotos = material
          ? await this.validateActiveEdit(
              sql,
              proposed,
              proposedProperty,
              revision!,
            )
          : (await this.sourcePolicy(sql, listing)).minimumPhotos;
        if (!material) {
          const updated = await this.applyActiveEdit(
            sql,
            actor,
            listing,
            property,
            proposed,
            proposedProperty,
            revision!,
            minimumPhotos,
          );
          return {
            state: 'applied' as const,
            listing: listingWithExternalMedia(updated),
            revision: null,
          };
        }
        const [moderation] = await this.db.rows<{ id: string }>(
          `INSERT INTO moderation_cases(listing_id,listing_version,active_edit_id,state,auto_checked_at)
           VALUES($1,$2,$3,'pending_edit',statement_timestamp())
           ON CONFLICT(listing_id) WHERE state='pending_edit' DO NOTHING RETURNING id`,
          [listing.id, listing.version, revision!.id],
          sql,
        );
        if (!moderation)
          throw new ConflictException(
            'Объявление уже проверяется. Дождитесь решения модератора.',
          );
        await sql.query(
          "UPDATE listing_active_edits SET state='pending' WHERE id=$1",
          [revision!.id],
        );
        await this.audit.history(
          sql,
          actor.id,
          listing.id,
          'listing.active_edit.submitted',
          { version: listing.version },
          { revisionId: revision!.id, caseId: moderation.id },
        );
        return {
          state: 'pending' as const,
          listing: listingWithExternalMedia(listing),
          revision: clientRevision({
            ...revision!,
            state: 'pending',
            case_id: moderation.id,
          }),
        };
      },
      (sql) => this.access.get(actor, id, sql),
    );
    return publicationResult(result);
  }
  async cancelActiveEdit(actor: Actor, id: string, body: unknown) {
    listingSeller(actor);
    const input = parse(activeEditReference, body);
    await this.db.transaction(async (sql) => {
      const listing = await this.access.get(actor, id, sql, true);
      const revision = await this.openActiveEdit(sql, listing.id, true);
      if (
        revision?.id !== input.id ||
        revision.version !== input.version ||
        revision.state !== 'draft'
      )
        throw new ConflictException(
          'Черновик изменений устарел. Откройте редактор снова.',
        );
      if (revision.actor_id !== actor.id) throw new ForbiddenException();
      await this.finishActiveEdit(sql, revision, 'cancelled');
    });
  }
  private async finishActiveEdit(
    sql: Sql,
    revision: ActiveEditRevision,
    state: 'applied' | 'rejected' | 'cancelled',
  ) {
    await sql.query(
      'UPDATE listing_active_edits SET state=$2,version=version+1,updated_at=statement_timestamp() WHERE id=$1',
      [revision.id, state],
    );
    await retireActiveEditMedia(sql, revision.id);
  }
  private async applyActiveProperty(
    sql: Sql,
    listing: Listing,
    before: Property,
    proposed: Property,
    address?: PublishedEditAddress,
  ) {
    if (!address && isDeepStrictEqual(before.attributes, proposed.attributes))
      return before.id;
    const [linked] = await this.db.rows<{ shared: boolean }>(
      'SELECT EXISTS(SELECT 1 FROM listings WHERE property_id=$1 AND id<>$2 AND deleted_at IS NULL) AS shared',
      [before.id, listing.id],
      sql,
    );
    const addressId = address
      ? await this.properties.createActiveEditAddress(sql, before, address)
      : before.address_id;
    const [updated] = await this.db.rows<{ id: string }>(
      linked?.shared
        ? // The other listing retains the same property and public values.
          `INSERT INTO properties(created_by,organization_id,category_code,address_id,building_id,floor_id,unit_number,attributes)
           SELECT created_by,organization_id,category_code,$3,building_id,floor_id,unit_number,$2
           FROM properties WHERE id=$1 RETURNING id`
        : 'UPDATE properties SET attributes=$2,address_id=$3,version=version+1,updated_at=statement_timestamp() WHERE id=$1 RETURNING id',
      [before.id, JSON.stringify(proposed.attributes), addressId],
      sql,
    );
    return updated!.id;
  }
  private async applyActiveEdit(
    sql: Sql,
    actor: Actor,
    listing: Listing,
    property: Property,
    proposed: Listing,
    proposedProperty: Property,
    revision: ActiveEditRevision,
    minimumPhotos: 1 | 3,
    decision?: { caseId: string; reason: string },
  ) {
    const propertyId = await this.applyActiveProperty(
      sql,
      listing,
      property,
      proposedProperty,
      revision.fields.address,
    );
    const priceChanged = Number(listing.price) !== Number(proposed.price);
    if (revision.fields.media)
      await applyActiveEditMedia(
        sql,
        listing.id,
        revision.id,
        revision.fields.media,
        minimumPhotos,
        this.media,
      );
    await this.finishActiveEdit(sql, revision, 'applied');
    if (!decision && !priceChanged && !revision.fields.media) return listing;
    const [updated] = await this.db.rows<Listing & { updated_at: Date }>(
      `UPDATE listings SET property_id=$2,title=$3,description=$4,price=$5,deal_type=$6,terms=$7,
        availability_confirmed_at=NULL,version=version+1,updated_at=statement_timestamp()
       WHERE id=$1 AND status='published' AND version=$8 RETURNING *`,
      [
        listing.id,
        propertyId,
        proposed.title,
        proposed.description,
        proposed.price,
        proposed.deal_type,
        JSON.stringify(proposed.terms),
        listing.version,
      ],
      sql,
    );
    if (!updated) throw new ConflictException('Active listing changed');
    const snapshot = await this.publicPriceSnapshot(
      listing.id,
      sql,
      updated.updated_at,
    );
    if (!snapshot)
      throw new ConflictException('Объявление больше не доступно публично.');
    if (priceChanged) {
      await enqueueImmediateListingNotifications(sql, {
        listingId: listing.id,
        version: updated.version,
        publicBefore: true,
        publicAfter: true,
        previousPrice: listing.price!,
        price: snapshot.price,
      });
      await this.audit.history(
        sql,
        actor.id,
        listing.id,
        'listing.price.changed',
        {
          status: listing.status,
          price: listing.price,
          version: listing.version,
        },
        {
          status: updated.status,
          price: updated.price,
          version: updated.version,
          publicPriceSnapshot: snapshot,
        },
      );
    }
    await this.audit.history(
      sql,
      actor.id,
      listing.id,
      'listing.active_edit.applied',
      {
        status: listing.status,
        version: listing.version,
        propertyId: property.id,
      },
      {
        status: updated.status,
        version: updated.version,
        propertyId,
        revisionId: revision.id,
        ...decision,
      },
    );
    return updated;
  }
  private async activeEditForDecision(
    sql: Sql,
    revisionId: string,
    caseId: string,
  ) {
    const [revision] = await this.db.rows<ActiveEditRevision>(
      `SELECT e.*,c.id AS case_id FROM listing_active_edits e
       JOIN moderation_cases c ON c.active_edit_id=e.id
       WHERE e.id=$1 AND c.id=$2 AND e.state='pending' AND c.state='pending_edit' FOR UPDATE OF e`,
      [revisionId, caseId],
      sql,
    );
    if (!revision) throw new ConflictException('Stale moderation case');
    return revision;
  }
  async approveActiveEdit(
    sql: Sql,
    revisionId: string,
    reviewer: Actor,
    caseId: string,
    reason: string,
  ) {
    const revision = await this.activeEditForDecision(sql, revisionId, caseId);
    if (revision.actor_id === reviewer.id)
      throw new ForbiddenException('Cannot moderate own listing edit');
    const [author] = await this.db.rows<Actor>(
      `SELECT u.id,u.role,u.email_verified_at,u.phone_verified_at,u.registration_approval_state,
        ${listingContactReadySql} AS listing_contact_ready,'' AS session_id
       FROM users u WHERE u.id=$1 AND u.active`,
      [revision.actor_id],
      sql,
    );
    if (!author || author.registration_approval_state !== 'approved')
      throw new ConflictException(
        'Автор изменений больше не может редактировать объявление.',
      );
    listingSeller(author);
    // The moderation transaction already holds the seller, property, listing and case locks.
    const listing = await this.currentForEditor(
      author,
      revision.listing_id,
      sql,
    );
    const property = await this.properties.access(
      author,
      listing.property_id,
      sql,
    );
    if (
      listing.status !== 'published' ||
      listing.version !== revision.listing_version ||
      property.version !== revision.property_version ||
      !(await this.access.visible(listing.id, sql))
    )
      throw new ConflictException('Stale moderation case');
    const { proposed, proposedProperty } = await this.activeEditProposal(
      sql,
      author.id,
      listing,
      property,
      revision.fields,
    );
    const minimumPhotos = await this.validateActiveEdit(
      sql,
      proposed,
      proposedProperty,
      revision,
    );
    return this.applyActiveEdit(
      sql,
      reviewer,
      listing,
      property,
      proposed,
      proposedProperty,
      revision,
      minimumPhotos,
      { caseId, reason },
    );
  }
  async rejectActiveEdit(
    sql: Sql,
    revisionId: string,
    reviewer: Actor,
    caseId: string,
    reason: string,
  ) {
    const revision = await this.activeEditForDecision(sql, revisionId, caseId);
    if (revision.actor_id === reviewer.id)
      throw new ForbiddenException('Cannot moderate own listing edit');
    await this.finishActiveEdit(sql, revision, 'rejected');
    await this.audit.history(
      sql,
      reviewer.id,
      revision.listing_id,
      'listing.active_edit.rejected',
      { revisionId },
      { revisionId, caseId, reason },
    );
  }
  private validateOfferContent(listing: Listing) {
    requireListingText(listing);
    if (listing.description.trim().length < 15)
      throw new BadRequestException(
        'Description must contain at least 15 characters',
      );
    if (listing.deal_type === 'sale' || listing.deal_type === 'long_rent') {
      const mode = listing.terms?.commissionMode;
      const commission = readClientCommission(listing.terms);
      if (
        ((mode === 'fixed' || mode === 'percent') &&
          commission?.type !== mode) ||
        (listing.deal_type === 'long_rent' &&
          isRentalCommissionPayer(listing.terms?.commissionPayer) &&
          !commission?.amount)
      )
        throw new BadRequestException(
          'Укажите размер комиссии или выберите «Без комиссии».',
        );
    }
  }
  private validateOfferPrice(listing: Listing) {
    if (
      listing.title.trim().length < 3 ||
      !Number.isFinite(Number(listing.price)) ||
      Number(listing.price) <= 0
    )
      throw new BadRequestException('Title and price required for publication');
  }
  async validate(
    sql: Sql,
    listing: Listing,
    actor: Actor,
    minimumPhotos: 1 | 3 = 3,
  ) {
    this.validateOfferContent(listing);
    const property = await this.properties.access(
      actor,
      listing.property_id,
      sql,
    );
    validateNewBuildSaleContract(
      listing.deal_type,
      property.category_code,
      property.attributes.new_build_sale_contract,
    );
    requireCommercialLeaseType(
      listing.terms?.commercialLeaseType,
      listing.deal_type,
      property.category_code,
    );
    await this.completeOffer(
      sql,
      listing,
      property,
      minimumPhotos !== 1 ? await this.sourcePolicy(sql, listing) : undefined,
    );
    this.validateOfferPrice(listing);
    await requirePublicationContact(sql, listing);
    await this.media.ready(sql, listing.id, minimumPhotos);
  }
  async changePrice(actor: Actor, id: string, body: unknown, key: unknown) {
    listingSeller(actor);
    const input = parse(
      z
        .object({ version: z.number().int().positive(), price: fields.price })
        .strict(),
      body,
    );
    return this.idem.run(
      actor,
      `listing.price:${id}`,
      key,
      input,
      async (sql) => {
        const listing = await this.currentForEditor(actor, id, sql);
        if (
          listing.version !== input.version ||
          !['published', 'draft', 'paused', 'rejected'].includes(listing.status)
        )
          throw new ConflictException(
            'Объявление изменилось. Обновите его перед изменением цены.',
          );
        if (Number(listing.price) === input.price) return listing;
        const [updated] = await this.db.rows<Listing & { updated_at: Date }>(
          'UPDATE listings SET price=$2, version=version+1, updated_at=statement_timestamp() WHERE id=$1 RETURNING *',
          [id, input.price],
          sql,
        );
        const snapshot =
          listing.status === 'published'
            ? await this.publicPriceSnapshot(id, sql, updated!.updated_at)
            : null;
        if (snapshot)
          await enqueueImmediateListingNotifications(sql, {
            listingId: id,
            version: updated!.version,
            publicBefore: true,
            publicAfter: true,
            previousPrice: listing.price!,
            price: snapshot.price,
          });
        await this.audit.history(
          sql,
          actor.id,
          id,
          'listing.price.changed',
          {
            status: listing.status,
            price: listing.price,
            version: listing.version,
          },
          {
            status: updated!.status,
            price: updated!.price,
            version: updated!.version,
            ...(snapshot && { publicPriceSnapshot: snapshot }),
          },
        );
        return updated!;
      },
      (sql) => this.access.get(actor, id, sql),
    );
  }
  async remove(actor: Actor, id: string, body: unknown, key: unknown) {
    listingSeller(actor);
    const input = parse(
      z.object({ version: z.number().int().positive() }).strict(),
      body,
    );
    return this.idem.run(
      actor,
      `listing.remove:${id}`,
      key,
      input,
      async (sql) => {
        const listing = await this.currentForEditor(actor, id, sql);
        if (listing.version !== input.version)
          throw new ConflictException(
            'Объявление изменилось. Обновите его перед удалением.',
          );
        const visible =
          listing.status === 'published' &&
          (await this.access.visible(id, sql));
        if (listing.status === 'moderation')
          await sql.query(
            "UPDATE moderation_cases SET state='cancelled',resolved_at=now(),reason='withdrawn' WHERE listing_id=$1 AND state='pending'",
            [id],
          );
        await sql.query(
          `UPDATE listings SET deleted_at=statement_timestamp(),updated_at=statement_timestamp(),
              status='archived',version=version+1,title='Удалённое объявление',description='',terms='{}'::jsonb
            WHERE id=$1`,
          [id],
        );
        await sql.query(
          `UPDATE listing_active_edits SET state='cancelled',version=version+1,
              updated_at=statement_timestamp() WHERE listing_id=$1 AND state='draft'`,
          [id],
        );
        await scheduleListingMediaRetirement(sql, id);
        if (visible)
          await enqueueImmediateListingNotifications(sql, {
            listingId: id,
            version: listing.version + 1,
            publicBefore: true,
            publicAfter: false,
            previousPrice: '',
            price: '',
          });
        await this.audit.history(
          sql,
          actor.id,
          id,
          'listing.removed',
          { status: listing.status, version: listing.version },
          { status: 'archived', deleted: true, version: listing.version + 1 },
        );
        return { id, deleted: true };
      },
      (sql) => this.access.get(actor, id, sql, false, true),
    );
  }
  async confirmAvailability(
    actor: Actor,
    id: string,
    body: unknown,
    key: unknown,
  ) {
    listingSeller(actor);
    const input = parse(
      z.object({ version: z.number().int().positive() }).strict(),
      body,
    );
    const authorize = async (sql: Sql) => {
      const listing = await this.access.get(actor, id, sql, true);
      if (listing.seller_id !== actor.id) throw new ForbiddenException();
      return listing;
    };
    return this.idem.run(
      actor,
      `listing.availability:${id}`,
      key,
      input,
      async (sql) => {
        const listing = await authorize(sql);
        if (
          listing.version !== input.version ||
          !(await this.access.visible(id, sql))
        )
          throw new ConflictException(
            'Проверьте текущую версию и статус объявления.',
          );
        // A confirmation must not renew publication or invalidate pending edits.
        const [saved] = await this.db.rows<{ availability_confirmed_at: Date }>(
          `UPDATE listings SET availability_confirmed_at = statement_timestamp()
         WHERE id = $1 AND seller_id = $2 AND status='published'
           AND listing_publication_expires_at(published_at)>statement_timestamp()
         RETURNING availability_confirmed_at`,
          [id, actor.id],
          sql,
        );
        if (!saved) throw new ConflictException('Срок публикации истёк.');
        const result = {
          availabilityConfirmedAt:
            saved.availability_confirmed_at.toISOString(),
        };
        await this.audit.history(
          sql,
          actor.id,
          id,
          'listing.availability.confirmed',
          {
            availabilityConfirmedAt: listing.availability_confirmed_at ?? null,
          },
          result,
        );
        return result;
      },
      authorize,
    );
  }
  async renew(
    actor: Actor,
    id: string,
    body: unknown,
    key: unknown,
    ip?: string,
  ) {
    listingSeller(actor);
    const input = parse(
      z.object({ version: z.number().int().positive() }).strict(),
      body,
    );
    const result = await this.idem.run(
      actor,
      `listing.renew:${id}`,
      key,
      input,
      async (sql) => {
        await lockSubmitter(sql, actor.id);
        const listing = await this.access.get(actor, id, sql, true);
        if (listing.version !== input.version)
          throw new ConflictException(
            'Объявление изменилось. Обновите его перед продлением.',
          );
        if (
          listing.status === 'published' &&
          (await this.access.visible(id, sql))
        ) {
          const violation = await listingViolation(sql, listing);
          if (violation)
            return refusePublication(
              sql,
              this.audit,
              actor.id,
              ip,
              listing,
              'renewal',
              violation,
            );
          requireListingText(listing);
        }
        const [renewed] = await this.db.rows<Listing & { published_at: Date }>(
          `UPDATE listings SET published_at=statement_timestamp(), updated_at=statement_timestamp(), version=version+1
           WHERE id=$1 AND status='published' AND listing_publication_expires_at(published_at)>statement_timestamp()
           RETURNING *`,
          [id],
          sql,
        );
        if (!renewed)
          throw new ConflictException(
            'Срок можно обновить только у активного объявления.',
          );
        await this.audit.history(
          sql,
          actor.id,
          id,
          'listing.publication.renewed',
          { status: listing.status, version: listing.version },
          {
            status: renewed.status,
            version: renewed.version,
            published_at: renewed.published_at,
          },
        );
        return renewed;
      },
      (sql) => this.access.get(actor, id, sql),
    );
    return publicationResult(result);
  }
  async transition(
    actor: Actor,
    id: string,
    body: unknown,
    key: unknown,
    ip?: string,
  ) {
    listingSeller(actor);
    const input = parse(
      z
        .object({
          version: z.number().int().positive(),
          status: z.enum([
            'draft',
            'processing',
            'moderation',
            'paused',
            'archived',
            'sold',
            'rented',
          ]),
        })
        .strict(),
      body,
    );
    const result = await this.idem.run(
      actor,
      `listing.transition:${id}`,
      key,
      input,
      async (sql) => {
        if (input.status === 'moderation') {
          await lockSubmitter(sql, actor.id);
          await lockContactSeller(sql, id);
        }
        const before = await this.access.get(actor, id, sql);
        const property = await this.properties.access(
          actor,
          before.property_id,
          sql,
          true,
        );
        const listing = await this.currentForEditor(actor, id, sql);
        if (listing.version !== input.version)
          throw new ConflictException('Stale listing version');
        assertTransition(listing.status, input.status, listing.deal_type);
        if (listing.status === 'archived') {
          const [source] = await this.db.rows<{ kind: string }>(
            'SELECT kind FROM listing_sources WHERE id=$1',
            [listing.source_id],
            sql,
          );
          if (!archiveRestoreSources.includes(source?.kind ?? ''))
            throw new ConflictException(
              'Восстановите объявление в источнике, из которого оно было загружено.',
            );
        }
        if (input.status === 'draft' && listing.status !== 'draft')
          await requireFreeListingDraftSlot(sql, listing.seller_id);
        if (input.status === 'moderation') {
          // Resolve the public caption under the same row locks and in the same
          // transaction as submission. No second PATCH or version race.
          if (
            !listing.title.trim() &&
            (await this.sourcePolicy(sql, listing)).usePropertyCaption
          )
            listing.title = listingCardTitle(
              property.category_code,
              property.attributes,
            );
          const violation = await listingViolation(sql, listing);
          if (violation)
            return refusePublication(
              sql,
              this.audit,
              actor.id,
              ip,
              listing,
              'submission',
              violation,
            );
          await this.validate(sql, listing, actor);
          await sql.query(
            'INSERT INTO moderation_cases(listing_id,listing_version) VALUES($1,$2)',
            [id, listing.version + 1],
          );
        }
        if (listing.status === 'moderation' && input.status === 'draft')
          await sql.query(
            "UPDATE moderation_cases SET state='cancelled',resolved_at=now(),reason='withdrawn' WHERE listing_id=$1 AND state='pending'",
            [id],
          );
        const publicBefore =
          listing.status === 'published'
            ? await this.access.visible(id, sql)
            : null;
        const [updated] = await this.db.rows<Listing>(
          'UPDATE listings SET status=$2,title=$3,version=version+1,updated_at=now() WHERE id=$1 RETURNING *',
          [id, input.status, listing.title],
          sql,
        );
        if (publicBefore) {
          await enqueueImmediateListingNotifications(sql, {
            listingId: id,
            version: updated!.version,
            publicBefore: true,
            publicAfter: false,
            previousPrice: '',
            price: '',
          });
        }
        await this.audit.history(
          sql,
          actor.id,
          id,
          'listing.status.changed',
          { status: listing.status, version: listing.version },
          { status: input.status, version: updated!.version },
        );
        return updated!;
      },
      (sql) => this.access.get(actor, id, sql),
    );
    return publicationResult(result);
  }
  async source(actor: Actor, id: string) {
    const listing = await this.access.get(actor, id);
    const [source] = await this.db.rows(
      'SELECT * FROM listing_sources WHERE id=$1',
      [listing.source_id],
    );
    return source;
  }
  async history(actor: Actor, id: string) {
    await this.access.get(actor, id);
    return this.db.rows(
      `SELECT * FROM (
        SELECT * FROM listing_history WHERE listing_id=$1 ORDER BY id DESC LIMIT 200
      ) AS recent ORDER BY id`,
      [id],
    );
  }
}

export function publicSaleTerms(terms: Listing['terms'], category?: string) {
  if (terms && category) terms = cleanManualTerms('sale', category, terms);
  const result: import('@raui/types/product').PublicSaleTerms = {};
  if (terms?.saleType === 'direct' || terms?.saleType === 'alternative')
    result.saleType = terms.saleType;
  const period = z
    .enum(['Менее 3 лет', 'От 3 до 5 лет', 'Более 5 лет'])
    .safeParse(terms?.ownershipPeriod);
  const owners = z.enum(['1', '2', '3+']).safeParse(terms?.ownerCount);
  if (period.success) result.ownershipPeriod = period.data;
  if (owners.success) result.ownerCount = owners.data;
  if (
    [
      'apartment',
      'room',
      'house',
      'townhouse',
      'secondary',
      'new_build',
    ].includes(category ?? '')
  ) {
    const residents = z
      .enum(['0', '1', '2', '3+'])
      .safeParse(terms?.registeredResidents);
    if (residents.success) result.registeredResidents = residents.data;
  }
  if (terms?.negotiable === true) result.negotiable = true;
  return result;
}
export function readClientCommission(terms: Listing['terms']) {
  const fixed = z
    .number()
    .positive()
    .max(999999999)
    .multipleOf(0.01)
    .safeParse(terms?.commissionFixed);
  if (fixed.success) return { type: 'fixed' as const, amount: fixed.data };
  const percent = z.number().min(0).max(100).safeParse(terms?.commission);
  return percent.success
    ? { type: 'percent' as const, amount: percent.data }
    : undefined;
}
export function publicRentalTerms(
  deal: Listing['deal_type'],
  terms: Listing['terms'],
  category?: string,
  offer?: { price: string | null; area: unknown },
) {
  if (!terms || (deal !== 'long_rent' && deal !== 'short_rent')) return {};
  const deposit = z.number().min(0).max(999999999).safeParse(terms.deposit);
  const residential =
    !category || !['parking', 'land', 'commercial'].includes(category);
  const result: import('@raui/types/product').PublicRentalTerms = {};
  for (const key of [
    'childrenPolicy',
    'petsPolicy',
    'smokingPolicy',
  ] as const) {
    const value = terms[key];
    if (residential && (value === 'Да' || value === 'Нет')) result[key] = value;
  }
  if (deposit.success) result.deposit = deposit.data;
  if (deal === 'long_rent') {
    if (category === 'commercial') {
      const parsed = commercialRentalFields.safeParse(terms);
      if (parsed.success) {
        const { commercialVat, commercialExpenses, commercialExpenseAmount } =
          parsed.data;
        if (commercialVat) result.commercialVat = commercialVat;
        if (commercialExpenses) result.commercialExpenses = commercialExpenses;
        if (
          commercialExpenses === 'separate' &&
          commercialExpenseAmount !== undefined
        )
          result.commercialExpenseAmount = commercialExpenseAmount;
        // A later price or area edit invalidates any originally entered rate.
        const rate = offer
          ? Math.round((Number(offer.price) / Number(offer.area)) * 100) / 100
          : parsed.data.commercialRatePerMetre;
        if (
          rate !== undefined &&
          Number.isFinite(rate) &&
          rate > 0 &&
          rate <= 99_999_999_999_999
        )
          result.commercialRatePerMetre = rate;
      }
    }
    if (hasLongRentDurationScope(deal, category)) {
      const duration = longRentDurationSchema.safeParse(terms.longRentDuration);
      if (duration.success) result.longRentDuration = duration.data;
    }
    const commission = z.number().min(0).max(100).safeParse(terms.commission);
    const fixed = z
      .number()
      .positive()
      .max(999999999)
      .multipleOf(0.01)
      .safeParse(terms.commissionFixed);
    if (fixed.success) result.commissionFixed = fixed.data;
    else if (commission.success) result.commission = commission.data;
    if (
      category &&
      isLongRentHousing(deal, category) &&
      isRentalCommissionPayer(terms.commissionPayer) &&
      (result.commissionFixed ?? result.commission ?? 0) > 0
    )
      result.commissionPayer = terms.commissionPayer;
    if (category === 'apartment' && isVacantFrom(terms.vacantFrom))
      result.vacantFrom = terms.vacantFrom;
    const prepayment = z.enum(rentalPrepayments).safeParse(terms.prepayment);
    if (prepayment.success) result.prepayment = prepayment.data;
    if (terms.utilitiesByMeter === true) result.utilitiesByMeter = true;
    else if (typeof terms.utilitiesIncluded === 'boolean') {
      result.utilitiesIncluded = terms.utilitiesIncluded;
      if (
        category === 'apartment' &&
        !terms.utilitiesIncluded &&
        terms.utilitiesFullBill === true
      )
        result.utilitiesFullBill = true;
    }
  } else {
    const guests = z
      .number()
      .int()
      .min(1)
      .max(9999)
      .safeParse(terms.guestCapacity);
    const nights = z
      .number()
      .int()
      .min(1)
      .max(365)
      .safeParse(terms.minimumNights);
    if (residential && guests.success) result.guestCapacity = guests.data;
    if (residential && nights.success) result.minimumNights = nights.data;
    for (const key of shortRentTimeKeys) {
      const time = terms[key];
      if (
        category &&
        listingTermVisible(deal, category, key) &&
        isShortRentTime(time)
      )
        result[key] = time;
    }
    const from = z.iso.date().safeParse(terms.availableFrom);
    const until = z.iso.date().safeParse(terms.availableUntil);
    if (from.success && until.success && from.data < until.data) {
      result.availableFrom = from.data;
      result.availableUntil = until.data;
    }
  }
  return result;
}
export const contentCheckSchema = z
  .object({
    title: fields.title.default(''),
    description: fields.description.default(''),
  })
  .strict();

@Controller('v1/listings')
export class ListingController {
  constructor(private readonly listings: Listings) {}
  @Post('content-check')
  @HttpCode(200)
  @Header('Cache-Control', 'private, no-store')
  checkContent(@CurrentActor() actor: Actor, @Body() body: unknown) {
    listingSeller(actor);
    const fields = parse(contentCheckSchema, body);
    const category = contentCategory(fields);
    const message = category
      ? contentMessage(category)
      : listingTextError(fields);
    return message ? { blocked: true, message } : { blocked: false };
  }
  @Post() async create(
    @CurrentActor() actor: Actor,
    @Body() body: unknown,
    @Headers('idempotency-key') key: unknown,
  ) {
    return listingWithExternalMedia(
      await this.listings.create(actor, body, key),
    );
  }
  @Get()
  @Header('Cache-Control', 'private, no-store')
  mine(@CurrentActor() actor: Actor, @Query() query: unknown) {
    return this.listings.mine(actor, query);
  }
  @Get('personal-stats')
  @Header('Cache-Control', 'private, no-store')
  personalStats(@CurrentActor() actor: Actor) {
    return this.listings.personalStats(actor);
  }
  @Get('summary') summary(
    @CurrentActor() actor: Actor,
    @Query('status') status?: string,
  ) {
    return this.listings.summary(actor, status);
  }
  @Public()
  @Get(':id/public')
  @Header('Cache-Control', 'private, no-store')
  public(@Param('id') id: string) {
    return this.listings.published(id);
  }
  @Get(':id') async get(@CurrentActor() actor: Actor, @Param('id') id: string) {
    return listingWithExternalMedia(await this.listings.privateGet(actor, id));
  }
  @Get(':id/manage')
  @HttpCode(204)
  @Header('Cache-Control', 'private, no-store')
  async canManage(
    @CurrentActor() actor: Actor,
    @Param('id') id: string,
    @Res({ passthrough: true }) response: Response,
  ) {
    listingSeller(actor);
    const listing = await this.listings.privateGet(actor, id);
    response.setHeader(
      'X-Raui-Listing-Owner',
      String(listing.seller_id === actor.id),
    );
  }
  @Patch(':id') async patch(
    @CurrentActor() actor: Actor,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    return listingWithExternalMedia(await this.listings.patch(actor, id, body));
  }
  @Patch(':id/price') async changePrice(
    @CurrentActor() actor: Actor,
    @Param('id') id: string,
    @Body() body: unknown,
    @Headers('idempotency-key') key: unknown,
  ) {
    return listingWithExternalMedia(
      await this.listings.changePrice(actor, parse(uuid, id), body, key),
    );
  }
  @Get(':id/active-edit')
  @Header('Cache-Control', 'private, no-store')
  activeEdit(@CurrentActor() actor: Actor, @Param('id') id: string) {
    return this.listings.activeEdit(actor, parse(uuid, id));
  }
  @Patch(':id/active-edit') saveActiveEdit(
    @Req() req: Request,
    @CurrentActor() actor: Actor,
    @Param('id') id: string,
    @Body() body: unknown,
    @Headers('idempotency-key') key: unknown,
  ) {
    return this.listings.saveActiveEdit(
      actor,
      parse(uuid, id),
      body,
      key,
      trustedRequestIp(req),
    );
  }
  @Delete(':id/active-edit')
  @HttpCode(204)
  cancelActiveEdit(
    @CurrentActor() actor: Actor,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    return this.listings.cancelActiveEdit(actor, parse(uuid, id), body);
  }
  @Delete(':id') remove(
    @CurrentActor() actor: Actor,
    @Param('id') id: string,
    @Body() body: unknown,
    @Headers('idempotency-key') key: unknown,
  ) {
    return this.listings.remove(actor, parse(uuid, id), body, key);
  }
  @Post(':id/confirm-availability') async confirmAvailability(
    @CurrentActor() actor: Actor,
    @Param('id') id: string,
    @Body() body: unknown,
    @Headers('idempotency-key') key: unknown,
  ) {
    return this.listings.confirmAvailability(actor, parse(uuid, id), body, key);
  }
  @Post(':id/renew') async renew(
    @Req() req: Request,
    @CurrentActor() actor: Actor,
    @Param('id') id: string,
    @Body() body: unknown,
    @Headers('idempotency-key') key: unknown,
  ) {
    return listingWithExternalMedia(
      await this.listings.renew(
        actor,
        parse(uuid, id),
        body,
        key,
        trustedRequestIp(req),
      ),
    );
  }
  @Post(':id/transitions') async transition(
    @Req() req: Request,
    @CurrentActor() actor: Actor,
    @Param('id') id: string,
    @Body() body: unknown,
    @Headers('idempotency-key') key: unknown,
  ) {
    return listingWithExternalMedia(
      await this.listings.transition(
        actor,
        parse(uuid, id),
        body,
        key,
        trustedRequestIp(req),
      ),
    );
  }
  @Get(':id/source') source(
    @CurrentActor() actor: Actor,
    @Param('id') id: string,
  ) {
    return this.listings.source(actor, id);
  }
  @Get(':id/history') history(
    @CurrentActor() actor: Actor,
    @Param('id') id: string,
  ) {
    return this.listings.history(actor, parse(uuid, id));
  }
}
@Module({
  imports: [
    ListingAccessModule,
    PublicationQuotaModule,
    PropertiesModule,
    OrganizationsModule,
    MediaModule,
  ],
  controllers: [
    ListingController,
    ListingFormDraftController,
    ListingContactController,
    ListingQualityController,
  ],
  providers: [
    Listings,
    ListingFormDrafts,
    ListingContacts,
    ListingQualityReports,
    Idempotency,
  ],
  exports: [Listings],
})
export class ListingsModule {}
