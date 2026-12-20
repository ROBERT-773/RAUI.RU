import { requireFreeListingDraftSlot } from './draft-limit';
import { requireValidPartnerCommission } from './partner-commission';
import { requireListingText } from '../trust/listing-text';
import { cabinetSearchClause } from './cabinet-search';
import {
  Body,
  ConflictException,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  HttpCode,
  Injectable,
  NotFoundException,
  Param,
  Put,
  Query,
} from '@nestjs/common';
import { z } from 'zod';
import {
  cleanListingAttributes,
  apartmentRentalTerms,
  listingCategories,
  isListingScenario,
  shortRentTimeKeys,
  LISTING_DESCRIPTION_LIMIT,
} from '@raui/types/product';
import {
  commercialRentalFields,
  commercialRentalProperties,
  rentalPaymentProperties,
  rentalPartnerProperties,
  shortRentTimeProperties,
  manualDeal,
  manualTermIssues,
} from '../../common/manual-listing';
import {
  Actor,
  CurrentActor,
  isApprovedAgent,
  pendingSellerInventory,
  parse,
  listingSeller,
  uuid,
} from '../../common/security';
import {
  hasLongRentDurationScope,
  longRentDurationTermsOpenApi,
  optionalLongRentDuration,
} from '../../common/long-rent-duration';
import {
  commercialLeaseTypeOpenApi,
  readCommercialLeaseType,
} from '../../common/commercial-lease-type';
import { validNewBuildSaleContract } from '../../common/new-build-facts';
import { Database } from '../database/database';

const key = z.string().min(1).max(64);
const text = z.string().max(2000);
const listingFormObject = z
  .object({
    step: z.number().int().min(0).max(3),
    category: z.union([z.literal(''), z.enum(listingCategories)]),
    deal: z.union([z.literal(''), manualDeal]),
    region: z.string().max(100),
    organizationId: z.string().max(100),
    locality: text,
    district: z.string().max(100).optional(),
    address: text,
    longitude: z.string().max(100),
    latitude: z.string().max(100),
    addressScope: z.enum(['manual', 'city-cleared']).optional(),
    coordinatesFromSuggestion: z.boolean().optional(),
    addressSource: z.literal('openstreetmap').optional(),
    houseAutofill: z
      .partialRecord(
        z.enum([
          'building_year',
          'building_type',
          'floors',
          'metro',
          'metro_walk_minutes',
        ]),
        z.string().max(150),
      )
      .optional(),
    attributes: z
      .record(key, z.string().max(LISTING_DESCRIPTION_LIMIT))
      .refine((v) => Object.keys(v).length <= 100)
      .refine((v) =>
        Object.entries(v).every(
          ([name, value]) => name === 'description' || value.length <= 2000,
        ),
      )
      .meta({
        properties: {
          description: { type: 'string', maxLength: LISTING_DESCRIPTION_LIMIT },
        },
        additionalProperties: { type: 'string', maxLength: 2000 },
      }),
    externalMedia: z
      .object({
        videoUrl: text.optional(),
        virtualTourUrl: text.optional(),
      })
      .strict()
      .optional(),
    title: text,
    price: z.string().max(100),
    terms: z
      .record(key, z.union([text, z.number(), z.boolean()]))
      .refine((v) => Object.keys(v).length <= 100)
      .refine(
        (v) => commercialRentalFields.safeParse(v).success,
        'Проверьте условия коммерческой аренды.',
      )
      .refine(
        (terms) =>
          optionalLongRentDuration.safeParse(terms.longRentDuration).success,
        { path: ['longRentDuration'], message: 'Invalid rental duration' },
      )
      .meta({
        properties: {
          ...longRentDurationTermsOpenApi.properties,
          ...commercialRentalProperties,
          ...rentalPaymentProperties,
          ...rentalPartnerProperties,
          ...shortRentTimeProperties,
          commercialLeaseType: commercialLeaseTypeOpenApi,
        },
      }),
  })
  .strict();
export const listingForm = listingFormObject
  .superRefine(({ deal, category, terms, attributes }, context) => {
    // The first step can be autosaved before a category or deal is selected.
    if (!deal || !category) {
      for (const key of apartmentRentalTerms)
        if (terms[key] !== undefined)
          context.addIssue({
            code: 'custom',
            path: ['terms', key],
            message: 'Выберите долгосрочную аренду квартиры.',
          });
      if (terms.commissionPayer !== undefined)
        context.addIssue({
          code: 'custom',
          path: ['terms', 'commissionPayer'],
          message: 'Выберите долгосрочную аренду жилья.',
        });
      for (const key of shortRentTimeKeys)
        if (terms[key] !== undefined)
          context.addIssue({
            code: 'custom',
            path: ['terms', key],
            message:
              'Время заезда и выезда доступно только при посуточной аренде жилья.',
          });
      return;
    }
    if (!isListingScenario(deal, category)) {
      context.addIssue({
        code: 'custom',
        path: ['deal'],
        message: 'Тип сделки недоступен для этого объекта.',
      });
      return;
    }
    const visible = cleanListingAttributes(deal, category, attributes);
    for (const key of Object.keys(attributes)) {
      if (key !== 'description' && !Object.hasOwn(visible, key))
        context.addIssue({
          code: 'custom',
          path: ['attributes', key],
          message: 'Характеристика недоступна для этого объекта.',
        });
    }
    for (const [key, message] of Object.entries(
      manualTermIssues(deal, category, terms, false),
    ))
      context.addIssue({ code: 'custom', path: ['terms', key], message });
  })
  .refine(
    ({ terms, deal, category }) =>
      terms.commercialLeaseType === undefined ||
      readCommercialLeaseType(terms.commercialLeaseType, deal, category) !==
        undefined,
    {
      path: ['terms', 'commercialLeaseType'],
      message: 'Lease type applies to long-term commercial rentals',
    },
  )
  .refine(
    ({ terms, deal, category }) =>
      terms.longRentDuration === undefined ||
      hasLongRentDurationScope(deal, category),
    {
      path: ['terms', 'longRentDuration'],
      message: 'Rental duration applies to long-term rentals',
    },
  )
  .refine(
    ({ attributes, deal, category }) =>
      validNewBuildSaleContract(
        deal,
        category,
        attributes.new_build_sale_contract || undefined,
      ),
    {
      path: ['attributes', 'new_build_sale_contract'],
      message: 'A new-build contract requires a primary-market sale',
    },
  );

const draftVersion = z.number().int().min(1).max(2147483647);
export const savedListingForm = z.object({
  id: uuid,
  version: draftVersion,
  form: listingForm,
  updated_at: z.iso.datetime(),
});
export const saveListingForm = z
  .object({
    accountUserId: uuid.optional(),
    version: draftVersion.or(z.literal(0)),
    form: listingForm,
  })
  .strict();
export const listingFormReference = z
  .object({ id: uuid, version: draftVersion })
  .strict();
const pageSize = z.coerce.number().int().min(1).max(100).default(20);
export const removeListingForm = z.object({ version: draftVersion }).strict();
const cursor = z
  .string()
  .regex(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{6}Z\|[0-9a-f-]{36}$/)
  .refine((s) => {
    const [date, id] = s.split('|');
    return (
      z.iso.datetime().safeParse(date).success && uuid.safeParse(id).success
    );
  });
export const listingDraftSummary = savedListingForm.extend({
  updated_at: z.iso.datetime(),
  form: listingFormObject
    .pick({
      step: true,
      category: true,
      deal: true,
      locality: true,
      address: true,
      title: true,
      price: true,
    })
    .extend({
      attributes: z.object({
        area: z.string().optional(),
        floor: z.string().optional(),
      }),
    }),
});
export const draftPage = z.object({
  items: z.array(listingDraftSummary),
  next: z.string().nullable(),
});
type SavedForm = z.infer<typeof savedListingForm>;
const savedTime = `to_char(updated_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`;

export const personalForm = "coalesce(form->>'organizationId','')=''";
export function pendingFormFilter(actor: Actor) {
  return pendingSellerInventory(actor) ? 'AND ' + personalForm : '';
}

export function requireInventoryRead(actor: Actor) {
  if (isApprovedAgent(actor) || pendingSellerInventory(actor)) return;
  if (
    actor.role === 'agency' &&
    actor.registration_approval_state === 'approved' &&
    actor.email_verified_at
  )
    return;
  listingSeller(actor);
}

@Injectable()
export class ListingFormDrafts {
  constructor(private readonly db: Database) {}

  list(actor: Actor, limit?: unknown) {
    listingSeller(actor);
    return this.db.rows<SavedForm>(
      `SELECT id,version,form,${savedTime} AS updated_at FROM listing_form_drafts WHERE owner_id=$1 AND listing_id IS NULL ORDER BY listing_form_drafts.updated_at DESC,id LIMIT $2`,
      [actor.id, parse(pageSize, limit)],
    );
  }

  async page(actor: Actor, query: unknown) {
    requireInventoryRead(actor);
    const { q, deal, category, status, after, limit } = parse(
      z.object({
        q: z.string().trim().max(200).optional(),
        deal: z.enum(['sale', 'rent']).optional(),
        status: z.string().max(32).optional(),
        category: z.string().max(100).optional(),
        after: cursor.optional(),
        limit: pageSize,
      }),
      query,
    );
    if (status && status !== 'draft') return { items: [], next: null };
    const [date, id] = after?.split('|') ?? [];
    const rows = await this.db.rows<
      Omit<z.infer<typeof listingDraftSummary>, 'updated_at'> & {
        stamp: string;
      }
    >(
      `SELECT id, version, ${savedTime} AS stamp,
         jsonb_build_object('step',form->'step','category',form->'category','deal',form->'deal',
           'title',form->'title','address',form->'address','locality',form->'locality','price',form->'price',
           'attributes',jsonb_strip_nulls(jsonb_build_object('area',form#>'{attributes,area}','floor',form#>'{attributes,floor}'))) AS form
       FROM listing_form_drafts WHERE owner_id=$1 AND listing_id IS NULL ${pendingFormFilter(actor)}
         AND ${cabinetSearchClause('$2', 'id', [
           "form->>'address'",
           "form->>'locality'",
           "form->>'title'",
           "form->>'description'",
           "form#>>'{attributes,metro}'",
           "form#>>'{attributes,additional_metro}'",
           "form#>>'{attributes,metro_3}'",
           "form#>>'{attributes,metro_4}'",
         ])}
         AND ($7::text IS NULL OR form->>'category'=$7)
         AND ($3::text IS NULL OR ($3='sale' AND form->>'deal'='sale')
           OR ($3='rent' AND form->>'deal' IN ('long_rent','short_rent')))
         AND ($4::timestamptz IS NULL OR updated_at<$4 OR (updated_at=$4 AND id>$5::uuid))
       ORDER BY updated_at DESC,id LIMIT $6`,
      [
        actor.id,
        q || null,
        deal ?? null,
        date ?? null,
        id ?? null,
        limit + 1,
        category || null,
      ],
    );
    const last = rows[limit - 1];
    return {
      items: rows.slice(0, limit).map(({ id, version, form, stamp }) => ({
        id,
        version,
        form,
        updated_at: stamp,
      })),
      next: rows.length > limit && last ? last.stamp + '|' + last.id : null,
    };
  }

  async get(actor: Actor, id: string) {
    listingSeller(actor);
    const [row] = await this.db.rows<SavedForm>(
      `SELECT id,version,form,${savedTime} AS updated_at FROM listing_form_drafts WHERE owner_id=$1 AND id=$2 AND listing_id IS NULL`,
      [actor.id, id],
    );
    if (!row) throw new NotFoundException('Listing form draft not found');
    return row;
  }

  async remove(actor: Actor, id: string, body: unknown) {
    listingSeller(actor);
    const { version } = parse(removeListingForm, body);
    await this.db.transaction(async (sql) => {
      const [row] = await this.db.rows<{
        listing_id: string | null;
        version: number;
      }>(
        'SELECT listing_id,version FROM listing_form_drafts WHERE owner_id=$1 AND id=$2 FOR UPDATE',
        [actor.id, id],
        sql,
      );
      if (!row) throw new NotFoundException('Listing form draft not found');
      if (row.listing_id || row.version !== version)
        throw new ConflictException(
          'Listing form draft changed or already completed',
        );
      await this.db.rows(
        'DELETE FROM listing_form_drafts WHERE owner_id=$1 AND id=$2',
        [actor.id, id],
        sql,
      );
    });
  }

  save(actor: Actor, id: string, body: unknown) {
    listingSeller(actor);
    const { accountUserId, version, form } = parse(saveListingForm, body);
    if (accountUserId !== undefined && accountUserId !== actor.id)
      throw new ForbiddenException(
        'Учётная запись изменилась. Откройте кабинет заново.',
      );
    if (form.terms.rentalPartnerBonusPercent !== undefined)
      requireValidPartnerCommission(form.terms, form.deal, actor.role);
    requireListingText({
      title: form.title,
      description: form.attributes.description,
    });
    const payload = JSON.stringify(form);
    return this.db.transaction(async (sql) => {
      const findExisting = () =>
        this.db.rows<{ id: string }>(
          'SELECT id FROM listing_form_drafts WHERE id=$1 AND owner_id=$2',
          [id, actor.id],
          sql,
        );
      if (version === 0 && !(await findExisting()).length) {
        try {
          await requireFreeListingDraftSlot(sql, actor.id);
        } catch (failure) {
          if (
            !(failure instanceof ConflictException) ||
            !(await findExisting()).length
          )
            throw failure;
        }
        const [created] = await this.db.rows<SavedForm>(
          `INSERT INTO listing_form_drafts(id,owner_id,form) VALUES($1,$2,$3::jsonb) ON CONFLICT(id) DO NOTHING RETURNING id,version,form,${savedTime} AS updated_at`,
          [id, actor.id, payload],
          sql,
        );
        if (created) return created;
      }
      const [current] = await this.db.rows<
        SavedForm & { same: boolean; listing_id: string | null }
      >(
        `SELECT id,version,form,${savedTime} AS updated_at,listing_id,form=$3::jsonb AS same FROM listing_form_drafts WHERE id=$1 AND owner_id=$2 FOR UPDATE`,
        [id, actor.id, payload],
        sql,
      );
      if (!current) throw new NotFoundException('Listing form draft not found');
      if (current.listing_id)
        throw new ConflictException('Listing form draft already completed');
      if (
        current.same &&
        (current.version === version || current.version === version + 1)
      )
        return {
          id: current.id,
          version: current.version,
          form: current.form,
          updated_at: current.updated_at,
        };
      if (current.version !== version)
        throw new ConflictException('Stale listing form draft version');
      const [updated] = await this.db.rows<SavedForm>(
        `UPDATE listing_form_drafts SET form=$2::jsonb,version=version+1,updated_at=now() WHERE id=$1 RETURNING id,version,form,${savedTime} AS updated_at`,
        [id, payload],
        sql,
      );
      return updated!;
    });
  }
}

@Controller('v1/account/listing-drafts')
export class ListingFormDraftController {
  constructor(private readonly drafts: ListingFormDrafts) {}

  @Get() list(@CurrentActor() actor: Actor, @Query('limit') limit?: string) {
    return this.drafts.list(actor, limit);
  }

  @Get('page') page(@CurrentActor() actor: Actor, @Query() query: unknown) {
    return this.drafts.page(actor, query);
  }

  @Get(':id') get(@CurrentActor() actor: Actor, @Param('id') id: string) {
    return this.drafts.get(actor, parse(uuid, id));
  }

  @Delete(':id')
  @HttpCode(204)
  remove(
    @CurrentActor() actor: Actor,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    return this.drafts.remove(actor, parse(uuid, id), body);
  }

  @Put(':id') save(
    @CurrentActor() actor: Actor,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    return this.drafts.save(actor, parse(uuid, id), body);
  }
}
