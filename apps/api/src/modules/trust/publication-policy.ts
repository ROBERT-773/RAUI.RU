import {
  ForbiddenException,
  ServiceUnavailableException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { isIP } from 'node:net';
import type { ActiveEditMedia } from '../listings/active-edit-media';
import type { Listing } from '../listings/access';
import type { Audit } from '../audit/audit';
import type { Sql } from '../database/database';
import { prohibitedText, type ProhibitedCategory } from './prohibited-text';

export type ImageViolation =
  | 'explicit_image'
  | 'prohibited_image'
  | 'off_topic'
  | 'person'
  | 'vehicle'
  | 'extremism';
type Operation = 'submission' | 'edit' | 'renewal' | 'upload' | 'edit_upload';
type Category = ProhibitedCategory | ImageViolation;
const labels: Record<ProhibitedCategory, string> = {
  extremism: 'терроризм и экстремизм',
  weapons: 'оружие',
  drugs: 'наркотики',
  adult_services: 'интимные услуги',
  gambling: 'азартные игры',
  pyramid: 'финансовые пирамиды',
};
const trustedBanks = new Set(
  (process.env.TRUST_PARTNER_BANK_HOSTS ?? '')
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean),
);

export function contentCategory(data: {
  title: string;
  description: string;
  terms?: Record<string, unknown>;
}) {
  const values = [
    data.title,
    data.description,
    ...Object.values(data.terms ?? {}).filter((v) => typeof v === 'string'),
  ];
  return prohibitedText(values.join('\n'), trustedBanks);
}
export function contentMessage(category: ProhibitedCategory) {
  return (
    'Объявление отклонено. Публикация материалов по теме «' +
    labels[category] +
    '» запрещена правилами портала. Соблюдайте законодательство РФ.'
  );
}
export const imageMessage =
  'Фотография нарушает правила портала (запрещенный контент)';
export const vehicleMessage =
  'На фотографии обнаружен автомобиль. Снимки автомобилей допустимы только при продаже гаража или парковочного места.';
export const unrelatedMessage =
  'Фотография не относится к недвижимости. Загрузите фото квартиры';
export function parkingSale(category: string, deal: string) {
  return category === 'parking' && deal === 'sale';
}
export async function allowedVehicle(sql: Sql, listing: Listing) {
  const { rows } = await sql.query<{ category_code: string }>(
    'SELECT category_code FROM properties WHERE id=$1 FOR SHARE',
    [listing.property_id],
  );
  return !!rows[0] && parkingSale(rows[0].category_code, listing.deal_type);
}
export const peopleMessage =
  'Пожалуйста, загрузите фото без людей. Объявления с людьми на фото отклоняются. Это правило создано для защиты вашей приватности и безопасности.';

export async function confirmedImage(sql: Sql, hashes: (string | null)[]) {
  const fingerprints = hashes.filter((s): s is string => !!s);
  if (!fingerprints.length) return null;
  const { rows } = await sql.query<{ category: ProhibitedCategory }>(
    'SELECT category FROM prohibited_listing_images WHERE content_sha256=ANY($1::text[]) ORDER BY reviewed_at,content_sha256 LIMIT 1',
    [fingerprints],
  );
  return rows[0]?.category ?? null;
}

export async function listingViolation(
  sql: Sql,
  listing: Listing,
  edit?: { id?: string | undefined; selection?: ActiveEditMedia | undefined },
) {
  const category = contentCategory(listing);
  if (category) return category;
  const selection = edit?.selection;
  const allowedIds = selection
    ? [...selection.photoIds, ...(selection.floorPlanIds ?? [])]
    : null;
  const { rows } = await sql.query<{ category: ProhibitedCategory }>(
    `SELECT b.category FROM media m JOIN prohibited_listing_images b ON b.content_sha256=m.content_sha256
      WHERE (m.listing_id=$1 OR (m.active_edit_id=$2 AND m.active_edit_discarded_at IS NULL))
      AND (($3::uuid[] IS NULL AND m.listing_id=$1) OR m.id=ANY($3::uuid[])
        OR ($4 AND m.listing_id=$1 AND m.kind='floor_plan'))
      ORDER BY m.id LIMIT 1`,
    [
      listing.id,
      edit?.id ?? null,
      allowedIds,
      selection?.floorPlanIds === undefined,
    ],
  );
  return rows[0]?.category ?? null;
}

// Serialize decisions across different listings/sessions, before taking listing locks.
export async function lockSubmitter(sql: Sql, actorId: string) {
  const { rows } = await sql.query(
    'SELECT id FROM users WHERE id=$1 AND active FOR UPDATE',
    [actorId],
  );
  if (!rows.length) throw new ForbiddenException('Аккаунт заблокирован.');
}

type Refusal = {
  code:
    | 'PROHIBITED_CONTENT'
    | 'PROHIBITED_IMAGE'
    | 'PERSON_IN_IMAGE'
    | 'VEHICLE_IN_IMAGE'
    | 'NOT_REAL_ESTATE';
  message: string;
  accountBlocked: boolean;
  status?: 'rejected';
  version?: number;
};

// The caller owns the actor and listing locks and the idempotency transaction.
export async function refusePublication(
  sql: Sql,
  audit: Audit,
  actorId: string,
  ip: string | undefined,
  listing: Pick<Listing, 'id' | 'status' | 'version'>,
  operation: Operation,
  category: Category,
): Promise<Refusal> {
  const upload = operation === 'upload' || operation === 'edit_upload';
  if (category === 'person')
    return {
      code: 'PERSON_IN_IMAGE',
      message: peopleMessage,
      accountBlocked: false,
    };
  if (category === 'vehicle')
    return {
      code: 'VEHICLE_IN_IMAGE',
      message: vehicleMessage,
      accountBlocked: false,
    };
  if (category === 'off_topic')
    return {
      code: 'NOT_REAL_ESTATE',
      message: unrelatedMessage,
      accountBlocked: false,
    };
  if (!ip || !isIP(ip))
    throw new ServiceUnavailableException(
      'Адрес запроса недоступен. Повторите позже.',
    );
  const previous = await sql.query<{ account_blocked: boolean }>(
    'SELECT account_blocked FROM listing_policy_events WHERE actor_id=$1 ORDER BY id DESC LIMIT 1',
    [actorId],
  );
  // An explicit reactivation after a ban starts a new pair of decisions.
  const accountBlocked = previous.rows[0]?.account_blocked === false;
  await sql.query(
    'INSERT INTO listing_policy_events(actor_id,listing_id,operation,category,client_ip,account_blocked) VALUES($1,$2,$3,$4,$5::inet,$6)',
    [actorId, listing.id, operation, category, ip, accountBlocked],
  );
  if (accountBlocked) {
    await sql.query(
      'UPDATE users SET active=false,updated_at=now() WHERE id=$1',
      [actorId],
    );
    await sql.query(
      'UPDATE sessions SET revoked_at=now() WHERE user_id=$1 AND revoked_at IS NULL',
      [actorId],
    );
    await audit.record(sql, actorId, 'trust.account.blocked', 'user', actorId, {
      operation,
      category,
    });
  }
  const message =
    upload && category === 'extremism'
      ? 'Нарушение: экстремистская символика'
      : category === 'prohibited_image' ||
          category === 'explicit_image' ||
          upload
        ? imageMessage
        : contentMessage(category);
  const refusal: Refusal = {
    code: upload ? 'PROHIBITED_IMAGE' : 'PROHIBITED_CONTENT',
    message,
    accountBlocked,
  };
  if (operation === 'submission' || operation === 'upload') {
    const version = listing.version + 1;
    const updated = await sql.query(
      "UPDATE listings SET status='rejected',version=version+1,updated_at=now() WHERE id=$1 AND version=$2 RETURNING version",
      [listing.id, listing.version],
    );
    if (!updated.rowCount)
      throw new Error('Locked listing changed during policy decision');
    const { rows } = await sql.query<{ id: string }>(
      "INSERT INTO moderation_cases(listing_id,listing_version,state,reason,resolved_at,auto_checked_at) VALUES($1,$2,'rejected',$3,now(),now()) RETURNING id",
      [listing.id, version, message],
    );
    await audit.history(
      sql,
      actorId,
      listing.id,
      'moderation.decided',
      { status: listing.status, version: listing.version },
      {
        status: 'rejected',
        version,
        caseId: rows[0]!.id,
        automatic: true,
        reason: message,
        section: upload ? 'photos' : 'description',
      },
    );
    refusal.status = 'rejected';
    refusal.version = version;
  } else {
    await audit.record(
      sql,
      actorId,
      'trust.publication.rejected',
      'listing',
      listing.id,
      { operation, category },
    );
  }
  return refusal;
}

// Throw only AFTER commit, including a replay of a previously committed refusal.
export function publicationResult<T extends object>(
  result: T,
): Exclude<T, Refusal> {
  if ('code' in result && 'accountBlocked' in result)
    throw new UnprocessableEntityException(result);
  return result as Exclude<T, Refusal>;
}
