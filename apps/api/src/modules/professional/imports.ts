import {
  BadRequestException,
  Body,
  Controller,
  Headers,
  Injectable,
  Module,
  Param,
  Post,
  Get,
  Query,
  Patch,
  ConflictException,
  ForbiddenException,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { z } from 'zod';
import { randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import {
  Actor,
  CurrentActor,
  Idempotency,
  AdminOnly,
  parse,
  uuid,
  seller,
  verified,
  hash,
} from '../../common/security';
import { Audit, AuditModule } from '../audit/audit';
import { Database, Sql } from '../database/database';
import {
  Organizations,
  OrganizationsModule,
} from '../organizations/organizations';
import { Catalog, CatalogModule, validateAttributes } from '../catalog/catalog';
import { Properties, PropertiesModule } from '../properties/properties';
import {
  importItem,
  importInput,
  feedConfig,
  cadence,
  nextDue,
  normalizedFingerprint,
} from './contracts';
import { FeedFetcher, HttpsFeedFetcher } from './feed-fetch';
import { parseFeed } from './feed-parser';
import { FeedLinkError } from './feed-link-error';
import { compareFeedRun } from './feed-run-comparison';
import { Geocoder, GeoModule } from '../geo/geo';
import { FeedGeocoding } from './feed-geocoding';
import { TrustedFeedSources } from './trusted-feed-sources';
import { FeedPhotos, type PreparedFeedPhoto } from './feed-photos';
import { parkingSale } from '../trust/publication-policy';
import { FeedPhotoFetcher } from './feed-photos-fetch';
import { StorageModule } from '../media/storage';
import {
  listingContactPhoneRequired,
  selectDefaultListingPhone,
} from '../listings/contact-settings';
import {
  PublicationQuotaModule,
  PublicationQuotas,
} from '../listings/publication-quota';
import {
  ListingPublicationModule,
  ListingPublications,
} from '../listings/publication-service';
interface Feed {
  id: string;
  organization_id: string | null;
  created_by: string;
  version: number;
  publication_approved_at: Date | null;
  last_apply_run_id: string | null;
  active: boolean;
  schedule_cron: string | null;
  format: string;
  transport: {
    kind: string;
    linkSlot?: boolean;
    url?: string;
    provider?: 'yandex' | 'avito' | 'cian' | 'domclick';
  };
  mapping: Record<string, string>;
}
interface Job {
  run_id: string;
  feed_id: string;
  organization_id: string | null;
  requested_by: string;
  mode: 'apply' | 'dry_run';
  payload: unknown[] | null;
  lease_token: string;
  attempts: number;
  source_hash?: string | null;
  source_version?: number | null;
}
interface RecordRow {
  external_reference: string;
  listing_id: string;
  property_id: string;
  source_id: string;
  fingerprint: string | null;
}
const approvedRun = (job: Job) =>
  job.mode === 'apply' && job.source_version != null;
const itemCounts = `SELECT count(*)::int AS total,
  count(*) FILTER(WHERE status IN ('upserted','valid'))::int AS valid,
  count(*) FILTER(WHERE status IN ('invalid','quarantined'))::int AS quarantined,
  count(*) FILTER(WHERE publication_result='created')::int AS created,
  count(*) FILTER(WHERE publication_result='updated')::int AS updated,
  count(*) FILTER(WHERE publication_result='unchanged')::int AS unchanged
  FROM professional_import_items WHERE run_id=$1`;
const pages = z
  .object({
    after: uuid.optional(),
    limit: z.coerce.number().int().min(1).max(100).default(20),
  })
  .strict();
@Injectable()
export class ProfessionalImports {
  private nextCleanup = 0;
  constructor(
    private readonly db: Database,
    private readonly organizations: Organizations,
    private readonly audit: Audit,
    private readonly idem: Idempotency,
    private readonly catalog: Catalog,
    private readonly properties: Properties,
    private readonly fetcher: FeedFetcher,
    private readonly geocoder: Geocoder,
    private readonly trustedSources: TrustedFeedSources,
    private readonly photos: FeedPhotos,
    private readonly publication: ListingPublications,
    private readonly quotas: PublicationQuotas,
  ) {}
  async permission(
    actor: Actor,
    organization: string | null,
    feedId: string,
    manage = false,
    sql: Sql = this.db.pool,
    admin = false,
  ) {
    if (admin) {
      verified(actor);
      if (actor.role !== 'admin') throw new ForbiddenException();
    } else if (organization === null) {
      seller(actor);
      if (actor.role !== 'agent') throw new ForbiddenException();
    } else
      await this.organizations.permission(
        actor,
        parse(uuid, organization),
        manage,
        sql,
      );
    const [feed] = await this.db.rows<Feed>(
      'SELECT * FROM professional_feed_definitions WHERE id=$1 AND organization_id IS NOT DISTINCT FROM $2::uuid AND ($2::uuid IS NOT NULL OR created_by=$3 OR $4)',
      [parse(uuid, feedId), organization, actor.id, admin],
      sql,
    );
    if (!feed) throw new NotFoundException();
    return feed;
  }
  async apply(
    actor: Actor,
    organizationId: string,
    feedId: string,
    body: unknown,
    key: unknown,
    mode: 'apply' | 'dry_run' = 'apply',
  ) {
    const input = parse(importInput, body);
    seller(actor);
    if (Buffer.byteLength(JSON.stringify(input)) > 2_000_000)
      throw new BadRequestException('Import exceeds 2 MB');
    return this.idem.run(
      actor,
      `professional.feed.${mode}:${feedId}`,
      key,
      input,
      async (sql) => {
        const feed = await this.permission(
          actor,
          organizationId,
          feedId,
          true,
          sql,
        );
        if (!feed.active) throw new ConflictException('Feed disabled');
        if (mode === 'apply' && feed.publication_approved_at)
          throw new ConflictException('Approved sources apply their saved URL');
        const [run] = await this.db.rows<{ id: string }>(
          'INSERT INTO professional_import_runs(feed_id,organization_id,requested_by,mode,status,stats) VALUES($1,$2,$3,$4,\'running\',\'{"stage":"queued"}\') RETURNING id',
          [feed.id, feed.organization_id, actor.id, mode],
          sql,
        );
        await sql.query(
          'INSERT INTO professional_import_jobs(run_id,payload) VALUES($1,$2)',
          [run!.id, JSON.stringify(input.items)],
        );
        await this.audit.record(
          sql,
          actor.id,
          'professional.feed.queued',
          'professional_import_run',
          run!.id,
          { feedId, mode, count: input.items.length },
        );
        return { runId: run!.id, status: 'queued' };
      },
      (sql) => this.permission(actor, organizationId, feedId, true, sql),
    );
  }
  async enqueueLinkPreview(
    sql: Sql,
    actor: Actor,
    organizationId: string | null,
    feedId: string,
    sourceHash: string,
  ) {
    const [run] = await this.db.rows<{ id: string }>(
      `INSERT INTO professional_import_runs(feed_id,organization_id,requested_by,mode,status,stats,source_version,created_at)
       SELECT id,$2,$3,'dry_run','running',$4,version,clock_timestamp() FROM professional_feed_definitions WHERE id=$1 RETURNING id`,
      [
        feedId,
        organizationId,
        actor.id,
        JSON.stringify({ stage: 'queued', sourceHash }),
      ],
      sql,
    );
    await sql.query('INSERT INTO professional_import_jobs(run_id) VALUES($1)', [
      run!.id,
    ]);
    await this.audit.record(
      sql,
      actor.id,
      'professional.feed.queued',
      'professional_import_run',
      run!.id,
      { feedId, mode: 'dry_run', source: 'url' },
    );
    return { runId: run!.id, status: 'queued' };
  }
  async configure(
    actor: Actor,
    org: string | null,
    id: string,
    body: unknown,
    admin = false,
  ) {
    seller(actor);
    const input = parse(feedConfig, body);
    return this.db.transaction(async (sql) => {
      await this.permission(actor, org, id, true, sql, admin);
      const [feed] = await this.db.rows(
        `UPDATE professional_feed_definitions SET active=$2,version=version+1,updated_at=now(),
           publication_approved_at=CASE WHEN $2 THEN publication_approved_at END,
           publication_approved_by=CASE WHEN $2 THEN publication_approved_by END
         WHERE id=$1 AND version=$3 RETURNING id,active,version`,
        [id, input.active, input.version],
        sql,
      );
      if (!feed) throw new ConflictException('Stale feed version');
      await this.audit.record(
        sql,
        actor.id,
        'professional.feed.configured',
        'professional_feed',
        id,
        { ...input, admin },
      );
      return feed;
    });
  }
  async logs(
    actor: Actor,
    org: string | null,
    id: string,
    query: unknown,
    admin = false,
  ) {
    await this.permission(actor, org, id, false, this.db.pool, admin);
    const q = parse(pages, query);
    return this.db.rows(
      'SELECT r.id,r.mode,r.status,r.stats,r.error,r.created_at,r.finished_at,j.state AS job_state,j.attempts,j.available_at,j.last_error FROM professional_import_runs r LEFT JOIN professional_import_jobs j ON j.run_id=r.id WHERE r.feed_id=$1 AND ($2::uuid IS NULL OR r.id>$2) ORDER BY r.id LIMIT $3',
      [id, q.after ?? null, q.limit],
    );
  }
  async items(
    actor: Actor,
    org: string | null,
    id: string,
    runId: string,
    query: unknown,
  ) {
    await this.permission(actor, org, id);
    const q = parse(
      z
        .object({
          after: z.string().max(200).optional(),
          errorsOnly: z.enum(['true', 'false']).optional(),
          limit: z.coerce.number().int().min(1).max(200).default(50),
        })
        .strict(),
      query,
    );
    return this.db.rows(
      `SELECT i.external_reference, CASE WHEN i.errors @> '[{"code":"duplicate"}]'
              THEN left(btrim(i.payload->>'externalReference'),200) END AS duplicate_reference,
              i.property_id,i.listing_id,i.status,i.publication_result,i.errors FROM professional_import_items i
       JOIN professional_import_runs r ON r.id=i.run_id WHERE i.run_id=$1 AND r.feed_id=$2 AND
       ($3::text IS NULL OR i.external_reference>$3) AND (NOT $5::boolean OR i.status IN ('invalid','quarantined'))
       ORDER BY i.external_reference LIMIT $4`,
      [
        parse(uuid, runId),
        id,
        q.after ?? null,
        q.limit,
        q.errorsOnly === 'true',
      ],
    );
  }
  async report(actor: Actor, org: string | null, id: string, runId: string) {
    await this.permission(actor, org, id);
    const [run] = await this.db.rows(
      `SELECT id,status,stats-'sourceHash' AS stats,error FROM professional_import_runs
       WHERE feed_id=$1 AND id=$2`,
      [id, parse(uuid, runId)],
    );
    if (!run) throw new NotFoundException();
    return run;
  }
  async comparison(
    actor: Actor,
    org: string | null,
    id: string,
    runId: string,
    query: unknown,
  ) {
    const feed = await this.permission(actor, org, id);
    return compareFeedRun(this.db, feed, runId, query);
  }
  async retry(
    actor: Actor,
    org: string | null,
    id: string,
    runId: string,
    admin = false,
  ) {
    seller(actor);
    return this.db.transaction(async (sql) => {
      await this.permission(actor, org, id, true, sql, admin);
      // Serialize retries with scheduling and approval changes so a later delivery always wins.
      await sql.query(
        'SELECT id FROM professional_feed_definitions WHERE id=$1 FOR UPDATE',
        [id],
      );
      const [row] = await this.db.rows(
        `UPDATE professional_import_jobs j SET state='pending',attempts=0,available_at=now(),last_error=NULL
         FROM professional_import_runs r JOIN professional_feed_definitions f ON f.id=r.feed_id
         WHERE r.id=j.run_id AND j.run_id=$1 AND r.feed_id=$2 AND j.state='dead'
         AND (j.payload IS NOT NULL OR NOT EXISTS (
           SELECT 1 FROM professional_import_items i WHERE i.run_id=j.run_id))
         AND (r.mode<>'apply' OR r.source_version IS NULL OR
              (f.active AND f.publication_approved_at IS NOT NULL AND f.version=r.source_version AND f.last_apply_run_id=r.id))
         RETURNING j.run_id`,
        [parse(uuid, runId), id],
        sql,
      );
      if (!row)
        throw new ConflictException(
          'Retry requires a failed import with a current source',
        );
      await sql.query(
        "UPDATE professional_import_runs SET status='running',error=NULL,finished_at=NULL WHERE id=$1",
        [runId],
      );
      await this.audit.record(
        sql,
        actor.id,
        'professional.feed.retry',
        'professional_import_run',
        runId,
        { admin },
      );
      return row;
    });
  }
  async schedule() {
    return this.db.transaction(async (sql) => {
      const feeds = await this.db.rows<Feed>(
        `SELECT f.* FROM professional_feed_definitions f WHERE f.active AND (f.schedule_cron IS NOT NULL OR f.publication_approved_at IS NOT NULL)
          AND f.transport->>'kind'='https' AND f.next_run_at<=now() AND NOT EXISTS(SELECT 1 FROM professional_import_jobs j JOIN professional_import_runs r ON r.id=j.run_id WHERE r.feed_id=f.id AND j.state IN ('pending','running')) ORDER BY f.next_run_at LIMIT 10 FOR UPDATE SKIP LOCKED`,
        [],
        sql,
      );
      for (const feed of feeds) {
        if (feed.publication_approved_at) {
          await this.trustedSources.enqueue(sql, feed);
          continue;
        }
        try {
          cadence(feed.schedule_cron!);
        } catch {
          await sql.query(
            'UPDATE professional_feed_definitions SET active=false,version=version+1 WHERE id=$1',
            [feed.id],
          );
          await this.audit.record(
            sql,
            null,
            'professional.feed.schedule_rejected',
            'professional_feed',
            feed.id,
          );
          continue;
        }
        const [run] = await this.db.rows<{ id: string }>(
          "INSERT INTO professional_import_runs(feed_id,organization_id,requested_by,mode,status,stats) VALUES($1,$2,$3,'apply','running','{\"stage\":\"queued\"}') RETURNING id",
          [feed.id, feed.organization_id, feed.created_by],
          sql,
        );
        await sql.query(
          'INSERT INTO professional_import_jobs(run_id) VALUES($1)',
          [run!.id],
        );
        await sql.query(
          'UPDATE professional_feed_definitions SET next_run_at=$2 WHERE id=$1',
          [feed.id, nextDue(feed.schedule_cron!)],
        );
        await this.audit.record(
          sql,
          null,
          'professional.feed.scheduled',
          'professional_import_run',
          run!.id,
          { feedId: feed.id },
        );
      }
      return feeds.length;
    });
  }
  async once() {
    if (Date.now() >= this.nextCleanup) {
      this.nextCleanup = Date.now() + 60_000;
      await this.photos.cleanup();
      // Dead deliveries retain their private snapshot only while it can be resumed.
      await this.db.pool.query(`WITH obsolete AS (
        SELECT j.run_id FROM professional_import_jobs j
        JOIN professional_import_runs r ON r.id=j.run_id
        JOIN professional_feed_definitions f ON f.id=r.feed_id
        WHERE j.state='dead' AND j.payload IS NOT NULL AND r.source_version IS NOT NULL
          AND (r.stats->>'sourceHash' IS DISTINCT FROM encode(sha256(convert_to(f.transport->>'url','UTF8')),'hex')
          OR (r.mode='apply' AND (NOT f.active OR f.publication_approved_at IS NULL
              OR f.version<>r.source_version OR f.last_apply_run_id IS DISTINCT FROM r.id)))
        ORDER BY j.run_id LIMIT 48 FOR UPDATE OF j SKIP LOCKED)
        UPDATE professional_import_jobs j SET payload=NULL FROM obsolete WHERE j.run_id=obsolete.run_id`);
    }
    await this.schedule();
    const job = await this.db.transaction(async (sql) => {
      const [j] = await this.db.rows<Job>(
        "SELECT j.*,r.feed_id,r.organization_id,r.requested_by,r.mode,r.source_version,r.stats->>'sourceHash' AS source_hash FROM professional_import_jobs j JOIN professional_import_runs r ON r.id=j.run_id JOIN professional_feed_definitions f ON f.id=r.feed_id WHERE j.state IN ('pending','running') AND j.available_at<=now() AND (j.lease_until IS NULL OR j.lease_until<now()) AND NOT EXISTS(SELECT 1 FROM professional_import_jobs prior JOIN professional_import_runs pr ON pr.id=prior.run_id WHERE pr.feed_id=r.feed_id AND prior.state IN ('pending','running') AND (pr.created_at,pr.id)<(r.created_at,r.id)) ORDER BY j.available_at,j.run_id LIMIT 1 FOR UPDATE OF j,f SKIP LOCKED",
        [],
        sql,
      );
      if (!j) return null;
      const lease = randomUUID();
      await sql.query(
        "UPDATE professional_import_jobs SET state='running',attempts=attempts+1,lease_token=$2,lease_until=now()+interval '60 seconds' WHERE run_id=$1",
        [j.run_id, lease],
      );
      return { ...j, lease_token: lease, attempts: j.attempts + 1 };
    });
    if (!job) return false;
    try {
      const [actor] = await this.db.rows<Actor>(
        "SELECT id,role,email_verified_at,phone_verified_at,'worker' AS session_id FROM users WHERE id=$1 AND active",
        [job.requested_by],
      );
      if (!actor) throw new ForbiddenException();
      seller(actor);
      const feed = await this.permission(
        actor,
        job.organization_id,
        job.feed_id,
        true,
      );
      if (
        !feed.active ||
        (approvedRun(job) &&
          (!feed.publication_approved_at ||
            feed.version !== job.source_version ||
            feed.last_apply_run_id !== job.run_id))
      )
        throw new ForbiddenException();
      if (job.source_hash && hash(feed.transport.url ?? '') !== job.source_hash)
        throw new ConflictException('Feed URL changed');
      const [progress] = await this.db.rows<{ completed: string[] }>(
        `UPDATE professional_import_jobs j SET lease_until=now()+interval '60 seconds'
         WHERE j.run_id=$1 AND j.lease_token=$2 AND j.lease_until>now()
         RETURNING ARRAY(SELECT i.external_reference FROM professional_import_items i WHERE i.run_id=j.run_id) AS completed`,
        [job.run_id, job.lease_token],
      );
      if (!progress) return true;
      const processed = new Set(progress.completed);
      // A partial delivery from an older worker may have lost its snapshot.
      // A fresh download would mix two revisions in the same report.
      if (job.payload === null && processed.size)
        throw new ConflictException('Import snapshot unavailable');
      const payload =
        job.payload ??
        parseFeed(
          await this.fetcher.fetch(feed.transport.url!, feed.format),
          feed.format,
          feed.mapping,
          feed.transport.provider,
        );
      if (job.payload === null) {
        const saved = await this.db.pool.query(
          'UPDATE professional_import_jobs SET payload=$3 WHERE run_id=$1 AND lease_token=$2 AND lease_until>now()',
          [job.run_id, job.lease_token, JSON.stringify(payload)],
        );
        if (!saved.rowCount) return true;
      }
      const seen = new Set<string>();
      const geo = new FeedGeocoding(this.geocoder);
      for (let i = 0; i < payload.length; i++) {
        const raw = payload[i];
        const rawReference = importItem.shape.externalReference.safeParse(
          raw && typeof raw === 'object' && 'externalReference' in raw
            ? raw.externalReference
            : undefined,
        );
        const reference = rawReference.success
          ? rawReference.data
          : `invalid:${i}`;
        const identity =
          feed.transport.provider === 'cian'
            ? reference.toLowerCase()
            : reference;
        const duplicate = seen.has(identity);
        seen.add(identity);
        const logKey = duplicate
          ? `duplicate:${i}:${hash(reference)}`
          : reference;
        if (processed.has(logKey)) continue;
        const resolved =
          feed.format === 'xml' && feed.transport.kind === 'https' && !duplicate
            ? await geo.resolve(raw)
            : { row: raw };
        if (approvedRun(job)) {
          await this.processApproved(
            job,
            actor,
            feed,
            resolved.row,
            logKey,
            duplicate,
            resolved.message,
          );
        } else
          await this.process(
            job,
            actor,
            feed,
            resolved.row,
            logKey,
            duplicate,
            resolved.message,
          );
      }
      await this.db.transaction(async (sql) => {
        const result = await sql.query(
          "UPDATE professional_import_jobs SET state='done',lease_token=NULL,lease_until=NULL,last_error=NULL,payload=CASE WHEN $3 THEN NULL ELSE payload END WHERE run_id=$1 AND lease_token=$2 AND lease_until>now() RETURNING run_id",
          [job.run_id, job.lease_token, Boolean(job.source_hash)],
        );
        if (!result.rowCount) return;
        const [summary] = await this.db.rows<{
          total: number;
          valid: number;
          quarantined: number;
          created: number;
          updated: number;
          unchanged: number;
        }>(itemCounts, [job.run_id], sql);
        const { total, valid, quarantined } = summary!;
        const counts = approvedRun(job)
          ? summary!
          : { total, valid, quarantined };
        await sql.query(
          'UPDATE professional_import_runs SET status=$2,stats=$3,error=NULL,finished_at=now() WHERE id=$1',
          [
            job.run_id,
            quarantined ? 'quarantined' : 'succeeded',
            JSON.stringify(counts),
          ],
        );
        await this.audit.record(
          sql,
          actor.id,
          job.mode === 'dry_run'
            ? 'professional.feed.dry_run'
            : 'professional.feed.applied',
          'professional_import_run',
          job.run_id,
          counts,
        );
      });
    } catch (failure) {
      const changed =
        failure instanceof ConflictException &&
        failure.message === 'Feed URL changed';
      const missingSnapshot =
        failure instanceof ConflictException &&
        failure.message === 'Import snapshot unavailable';
      const invalid = failure instanceof BadRequestException;
      const permanent =
        missingSnapshot ||
        Boolean(
          job.source_hash &&
          (changed || invalid || failure instanceof ForbiddenException),
        );
      const code = missingSnapshot
        ? 'snapshot_unavailable'
        : !job.source_hash
          ? 'import_failed'
          : changed
            ? 'source_changed'
            : failure instanceof FeedLinkError
              ? failure.code
              : invalid
                ? 'invalid_feed'
                : failure instanceof ForbiddenException
                  ? 'access_revoked'
                  : 'source_unavailable';
      await this.db.transaction(async (sql) => {
        const result = await sql.query(
          `UPDATE professional_import_jobs SET state=CASE WHEN $3::boolean OR attempts>=5 THEN 'dead' ELSE 'pending' END,
           lease_token=NULL,lease_until=NULL,last_error=$4,
           payload=CASE WHEN $3::boolean THEN NULL ELSE payload END,
           available_at=now()+interval '1 second'*LEAST(3600,30*power(2,attempts))
           WHERE run_id=$1 AND lease_token=$2 AND lease_until>now() RETURNING state`,
          [job.run_id, job.lease_token, permanent, code],
        );
        if (result.rows[0]?.state === 'dead') {
          if (approvedRun(job)) {
            const [counts] = await this.db.rows(itemCounts, [job.run_id], sql);
            await sql.query(
              'UPDATE professional_import_runs SET stats=stats||$2::jsonb WHERE id=$1',
              [job.run_id, JSON.stringify(counts)],
            );
          }
          await sql.query(
            "UPDATE professional_import_runs SET status='failed',error=$2,finished_at=now() WHERE id=$1",
            [job.run_id, code],
          );
          await this.audit.record(
            sql,
            null,
            'professional.feed.dead',
            'professional_import_run',
            job.run_id,
          );
        }
      });
    }
    return true;
  }
  private async processApproved(
    job: Job,
    actor: Actor,
    feed: Feed,
    raw: unknown,
    key: string,
    duplicate: boolean,
    coordinateError?: string,
  ) {
    const item = importItem.safeParse(raw);
    let images: PreparedFeedPhoto[] = [];
    let issue: string | undefined;
    if (item.success && !duplicate && !coordinateError) {
      try {
        images = await this.photos.prepare(
          item.data.photos ?? [],
          async () => {
            const { rowCount: held } = await this.db.pool.query(
              `UPDATE professional_import_jobs j SET lease_until=now()+interval '60 seconds' FROM professional_feed_definitions f
             WHERE j.run_id=$1 AND j.lease_token=$2 AND j.lease_until>now() AND f.id=$3 AND f.version=$4 AND f.publication_approved_at IS NOT NULL`,
              [job.run_id, job.lease_token, feed.id, job.source_version],
            );
            if (!held) throw new ForbiddenException();
          },
          {
            feedId: feed.id,
            externalReference: item.data.externalReference,
            foldReference: feed.transport.provider === 'cian',
          },
          parkingSale(item.data.categoryCode, item.data.dealType),
        );
      } catch (e) {
        if (!(
          e instanceof BadRequestException ||
          e instanceof ServiceUnavailableException
        ))
          throw e;
        issue =
          'Не удалось принять изображения. Проверьте ссылки, формат и доступ к фотографиям.';
      }
    }
    try {
      await this.process(
        job,
        actor,
        feed,
        raw,
        key,
        duplicate,
        coordinateError,
        images,
        issue,
      );
    } finally {
      await this.photos.release(images);
    }
  }
  async process(
    job: Job,
    actor: Actor,
    feed: Feed,
    raw: unknown,
    logKey: string,
    duplicate: boolean,
    coordinateError?: string,
    prepared: PreparedFeedPhoto[] = [],
    photoIssue?: string,
  ) {
    await this.db.transaction(async (sql) => {
      const [held] = await this.db.rows(
        'SELECT run_id FROM professional_import_jobs WHERE run_id=$1 AND lease_token=$2 AND lease_until>now() FOR UPDATE',
        [job.run_id, job.lease_token],
        sql,
      );
      if (!held) throw new ConflictException('Import lease expired');
      await sql.query(
        "UPDATE professional_import_jobs SET lease_until=now()+interval '60 seconds' WHERE run_id=$1",
        [job.run_id],
      );
      await this.permission(actor, feed.organization_id, feed.id, true, sql);
      const [enabled] = await this.db.rows<{
        publication_approved_at: Date | null;
      }>(
        `SELECT f.publication_approved_at FROM professional_feed_definitions f WHERE f.id=$1 AND f.active AND (
          $2::integer IS NULL OR (f.version=$2 AND f.publication_approved_at IS NOT NULL AND f.last_apply_run_id=$3
          AND EXISTS(SELECT 1 FROM users u WHERE u.id=$4 AND u.active AND u.registration_approval_state='approved'
            AND u.email_verified_at IS NOT NULL AND u.phone_verified_at IS NOT NULL AND u.role IN ('agent','agency','developer')))) FOR SHARE OF f`,
        [
          feed.id,
          approvedRun(job) ? job.source_version : null,
          job.run_id,
          actor.id,
        ],
        sql,
      );
      if (!enabled) throw new ForbiddenException();
      if (
        job.mode === 'apply' &&
        !approvedRun(job) &&
        enabled.publication_approved_at
      )
        throw new ForbiddenException();
      const [done] = await this.db.rows(
        'SELECT external_reference FROM professional_import_items WHERE run_id=$1 AND external_reference=$2',
        [job.run_id, logKey],
        sql,
      );
      if (done) return;
      await sql.query('SAVEPOINT feed_row');
      let listingId: string | null = null,
        propertyId: string | null = null;
      let status: string;
      let publicationResult: 'created' | 'updated' | 'unchanged' | null = null;
      let errors: unknown[] = [];
      try {
        if (duplicate)
          throw new BadRequestException('Duplicate external reference');
        const item = parse(importItem, raw);
        const publishing = approvedRun(job);
        if (photoIssue) throw new BadRequestException(photoIssue);
        validateAttributes(
          await this.catalog.definitions(item.categoryCode, sql),
          item.attributes,
          false,
          item.categoryCode,
        );
        await sql.query(
          'SELECT pg_advisory_xact_lock(hashtextextended($1,0))',
          [
            `${feed.id}:${feed.transport.provider === 'cian' ? item.externalReference.toLowerCase() : item.externalReference}`,
          ],
        );
        const records = await this.db.rows<RecordRow>(
          `SELECT * FROM professional_feed_records WHERE feed_id=$1 AND
           ${feed.transport.provider === 'cian' ? 'lower(external_reference)=lower($2)' : 'external_reference=$2'} LIMIT 2`,
          [feed.id, item.externalReference],
          sql,
        );
        if (records.length > 1)
          throw new ConflictException('Ambiguous source identifier');
        const record = records[0];
        if (publishing) {
          const oldSeller = record
            ? await this.db.rows<{ seller_id: string }>(
                'SELECT seller_id FROM listings WHERE id=$1',
                [record.listing_id],
                sql,
              )
            : [];
          await this.quotas.lockSeller(
            sql,
            oldSeller[0]?.seller_id ?? actor.id,
          );
        }
        const fingerprint = normalizedFingerprint(
          publishing
            ? {
                ...item,
                externalReference:
                  record?.external_reference ?? item.externalReference,
                photos: prepared.map((p) => ({
                  kind: p.kind,
                  sha256: p.sha256,
                })),
              }
            : item,
        );
        if (!publishing && record?.fingerprint === fingerprint) {
          listingId = record.listing_id;
          propertyId = record.property_id;
          status = job.mode === 'dry_run' ? 'valid' : 'upserted';
        } else {
          if (record) {
            const [existing] = await this.db.rows<{
              status: string;
              category_code: string;
              attributes: unknown;
              formatted: string;
              locality: string;
              district: string | null;
              longitude: number;
              latitude: number;
              organization_id: string | null;
              seller_id: string;
            }>(
              `SELECT l.status,l.organization_id,l.seller_id,p.category_code,p.attributes,a.formatted,a.locality,a.district,ST_X(a.point) AS longitude,ST_Y(a.point) AS latitude FROM listings l JOIN properties p ON p.id=l.property_id JOIN addresses a ON a.id=p.address_id WHERE l.id=$1 AND l.source_id=$2 FOR UPDATE OF l,p`,
              [record.listing_id, record.source_id],
              sql,
            );
            if (
              !existing ||
              existing.organization_id !== feed.organization_id ||
              (feed.organization_id === null &&
                existing.seller_id !== feed.created_by)
            )
              throw new ForbiddenException('Source mismatch');
            const publiclyManaged =
              publishing || (job.mode === 'dry_run' && feed.transport.linkSlot);
            if (
              !['draft', 'paused', 'rejected'].includes(existing.status) &&
              !(publiclyManaged && existing.status === 'published')
            )
              throw new ConflictException(
                'Pause listing before importing changes',
              );
            if (
              existing.category_code !== item.categoryCode ||
              !isDeepStrictEqual(existing.attributes, item.attributes) ||
              existing.formatted !== item.address.formatted ||
              existing.locality !== item.address.locality ||
              (existing.district ?? undefined) !== item.address.district ||
              existing.longitude !== item.address.longitude ||
              existing.latitude !== item.address.latitude
            )
              throw new ConflictException(
                'Use versioned Property workflow for physical changes',
              );
          }
          if (job.mode === 'dry_run') status = 'valid';
          else {
            if (record) {
              listingId = record.listing_id;
              propertyId = record.property_id;
              if (!publishing) {
                const [before] = await this.db.rows(
                  'SELECT * FROM listings WHERE id=$1',
                  [listingId],
                  sql,
                );
                const [after] = await this.db.rows(
                  "UPDATE listings SET title=$2,price=$3,description=$4,deal_type=$5,status='draft',version=version+1,updated_at=now() WHERE id=$1 RETURNING *",
                  [
                    listingId,
                    item.title,
                    item.price,
                    item.description,
                    item.dealType,
                  ],
                  sql,
                );
                await this.audit.history(
                  sql,
                  actor.id,
                  listingId,
                  'professional.feed.updated',
                  before!,
                  after!,
                );
              }
            } else {
              propertyId = (
                await this.properties.createWithSql(
                  actor,
                  {
                    ...(feed.organization_id
                      ? { organizationId: feed.organization_id }
                      : {}),
                    category: item.categoryCode,
                    address: item.address,
                    attributes: item.attributes,
                  },
                  sql,
                )
              ).id;
              const [source] = await this.db.rows<{ id: string }>(
                "INSERT INTO listing_sources(kind,organization_id,external_reference,metadata,personal_feed_owner_id) VALUES('feed',$1,$2,$3,$4) RETURNING id",
                [
                  feed.organization_id,
                  `${feed.id}:${hash(item.externalReference)}`,
                  JSON.stringify({
                    feedId: feed.id,
                    externalReference: item.externalReference,
                    lastRunId: job.run_id,
                  }),
                  feed.organization_id === null ? feed.created_by : null,
                ],
                sql,
              );
              const [listing] = await this.db.rows<{
                id: string;
                seller_id: string;
              }>(
                'INSERT INTO listings(property_id,source_id,seller_id,organization_id,deal_type,title,price,description) VALUES($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id,seller_id',
                [
                  propertyId,
                  source!.id,
                  actor.id,
                  feed.organization_id,
                  item.dealType,
                  item.title,
                  item.price,
                  item.description,
                ],
                sql,
              );
              listingId = listing!.id;
              if (publishing) await selectDefaultListingPhone(sql, listing!);
              await this.audit.history(
                sql,
                actor.id,
                listingId,
                'professional.feed.created',
                {},
                listing!,
              );
              await sql.query(
                'INSERT INTO professional_feed_records(feed_id,external_reference,listing_id,property_id,source_id) VALUES($1,$2,$3,$4,$5)',
                [
                  feed.id,
                  item.externalReference,
                  listingId,
                  propertyId,
                  source!.id,
                ],
              );
            }
            if (publishing) {
              const mediaChanged = await this.photos.replace(
                sql,
                listingId,
                prepared,
              );
              const result = await this.publication.publishFromFeed(sql, {
                listingId,
                feedId: feed.id,
                actorId: actor.id,
                runId: job.run_id,
                mediaChanged,
                offer: {
                  title: item.title,
                  description: item.description,
                  price: item.price,
                  dealType: item.dealType,
                },
              });
              publicationResult = result === 'published' ? 'created' : result;
            }
            await sql.query(
              'UPDATE professional_feed_records SET fingerprint=$3,last_run_id=$4 WHERE feed_id=$1 AND external_reference=$2',
              [
                feed.id,
                record?.external_reference ?? item.externalReference,
                fingerprint,
                job.run_id,
              ],
            );
            status = 'upserted';
          }
        }
      } catch (e) {
        await sql.query('ROLLBACK TO SAVEPOINT feed_row');
        status = job.mode === 'dry_run' ? 'invalid' : 'quarantined';
        listingId = null;
        propertyId = null;
        if (!(
          e instanceof BadRequestException ||
          e instanceof ConflictException ||
          e instanceof ForbiddenException
        ))
          throw e;
        const parsed = importItem.safeParse(raw);
        const response =
          e instanceof BadRequestException ? e.getResponse() : null;
        if (duplicate)
          errors = [
            {
              code: 'duplicate',
              message: 'Идентификатор повторяется в этой выгрузке.',
            },
          ];
        else if (
          photoIssue ||
          e.message ===
            '1 to 21 ready photos and no pending/failed media required'
        )
          errors = [
            {
              code: 'media',
              field: 'photos',
              message:
                photoIssue ??
                'Для публикации нужна хотя бы одна обработанная фотография объекта. Проверьте фотографии в выгрузке.',
            },
          ];
        else if (!parsed.success) {
          const labels: Record<string, string> = {
            externalReference: 'идентификатор объявления',
            title: 'заголовок',
            price: 'цену',
            dealType: 'тип сделки',
            categoryCode: 'категорию',
            description: 'описание',
            attributes: 'характеристики',
            address: 'адрес',
            'address.locality': 'населённый пункт',
            'address.formatted': 'адрес',
            'address.latitude': 'широту',
            'address.longitude': 'долготу',
          };
          errors = parsed.error.issues.slice(0, 12).map((issue) => {
            const field = issue.path.join('.');
            if (
              issue.code === 'custom' &&
              (field === 'title' || field === 'description')
            )
              return { code: 'validation', field, message: issue.message };
            return Object.hasOwn(labels, field)
              ? {
                  code: 'validation',
                  field,
                  message: 'Проверьте ' + labels[field] + '.',
                }
              : {
                  code: 'validation',
                  message: 'Проверьте поля объявления и их значения.',
                };
          });
          if (coordinateError) {
            errors = errors.filter(
              (error) =>
                !(
                  typeof error === 'object' &&
                  error !== null &&
                  'field' in error &&
                  (error.field === 'address.latitude' ||
                    error.field === 'address.longitude')
                ),
            );
            errors.push({
              code: 'coordinates',
              field: 'address',
              message: coordinateError,
            });
          }
        } else if (
          response &&
          typeof response === 'object' &&
          'code' in response &&
          response.code === listingContactPhoneRequired
        )
          errors = [
            {
              code: 'validation',
              field: 'contact',
              message:
                'Проверьте подтверждённый контактный номер автора в профиле.',
            },
          ];
        else if (e instanceof ConflictException)
          errors = [
            {
              code: 'conflict',
              message:
                e.message === 'Ambiguous source identifier'
                  ? 'В источнике уже есть несколько объявлений с этим идентификатором. Обратитесь к администратору.'
                  : e.message === 'Pause listing before importing changes'
                    ? 'Приостановите объявление перед обновлением.'
                    : e.message ===
                        'Use versioned Property workflow for physical changes'
                      ? 'Характеристики объекта изменились. Проверьте адрес и параметры.'
                      : 'Проверьте статус объявления и условия публикации.',
            },
          ];
        else if (e instanceof ForbiddenException)
          errors = [
            {
              code: 'forbidden',
              message: 'Источник объявления не совпадает с текущей выгрузкой.',
            },
          ];
        else if (e.message === 'Inactive or unknown category')
          errors = [
            {
              code: 'validation',
              field: 'categoryCode',
              message: 'Выберите доступную категорию объекта.',
            },
          ];
        else
          errors = [
            {
              code: 'validation',
              field: 'attributes',
              message: 'Проверьте характеристики объекта для этой категории.',
            },
          ];
      }
      await sql.query('RELEASE SAVEPOINT feed_row');
      await sql.query(
        'INSERT INTO professional_import_items(run_id,external_reference,property_id,listing_id,status,payload,errors,publication_result) VALUES($1,$2,$3,$4,$5,$6,$7,$8)',
        [
          job.run_id,
          logKey,
          propertyId,
          listingId,
          status,
          JSON.stringify(
            raw && typeof raw === 'object' && 'photos' in raw
              ? { ...raw, photos: undefined }
              : raw,
          ),
          JSON.stringify(errors),
          publicationResult,
        ],
      );
    });
  }
  async adminOrganization(actor: Actor, id: string) {
    verified(actor);
    if (actor.role !== 'admin') throw new ForbiddenException();
    const [feed] = await this.db.rows<{ organization_id: string | null }>(
      'SELECT organization_id FROM professional_feed_definitions WHERE id=$1',
      [parse(uuid, id)],
    );
    if (!feed) throw new NotFoundException();
    return feed.organization_id;
  }
}
@Controller('v1/organizations/:organizationId/feeds/:feedId')
export class ProfessionalImportsController {
  constructor(private readonly imports: ProfessionalImports) {}
  @Post('apply') apply(
    @CurrentActor() a: Actor,
    @Param('organizationId') o: string,
    @Param('feedId') id: string,
    @Body() b: unknown,
    @Headers('idempotency-key') k: unknown,
  ) {
    return this.imports.apply(a, o, id, b, k);
  }
  @Patch() configure(
    @CurrentActor() a: Actor,
    @Param('organizationId') o: string,
    @Param('feedId') id: string,
    @Body() b: unknown,
  ) {
    return this.imports.configure(a, o, id, b);
  }
  @Get('runs') logs(
    @CurrentActor() a: Actor,
    @Param('organizationId') o: string,
    @Param('feedId') id: string,
    @Query() q: unknown,
  ) {
    return this.imports.logs(a, o, id, q);
  }
  @Get('runs/:runId') report(
    @CurrentActor() a: Actor,
    @Param('organizationId') o: string,
    @Param('feedId') id: string,
    @Param('runId') r: string,
  ) {
    return this.imports.report(a, o, id, r);
  }
  @Get('runs/:runId/comparison') comparison(
    @CurrentActor() actor: Actor,
    @Param('organizationId') org: string,
    @Param('feedId') feed: string,
    @Param('runId') run: string,
    @Query() query: unknown,
  ) {
    return this.imports.comparison(actor, org, feed, run, query);
  }
  @Get('runs/:runId/items') items(
    @CurrentActor() a: Actor,
    @Param('organizationId') o: string,
    @Param('feedId') id: string,
    @Param('runId') r: string,
    @Query() q: unknown,
  ) {
    return this.imports.items(a, o, id, r, q);
  }
  @Post('runs/:runId/retry') retry(
    @CurrentActor() a: Actor,
    @Param('organizationId') o: string,
    @Param('feedId') id: string,
    @Param('runId') r: string,
  ) {
    return this.imports.retry(a, o, id, r);
  }
}
@Controller('v1/admin/integrations/feeds')
@AdminOnly()
export class ProfessionalAdminController {
  constructor(
    private readonly imports: ProfessionalImports,
    private readonly sources: TrustedFeedSources,
  ) {}
  @Get() list(@CurrentActor() a: Actor, @Query('after') after?: string) {
    return this.sources.list(a, after);
  }
  @Patch(':id/trust') trust(
    @CurrentActor() actor: Actor,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    return this.sources.set(actor, id, body);
  }
  @Patch(':id') async configure(
    @CurrentActor() a: Actor,
    @Param('id') id: string,
    @Body() b: unknown,
  ) {
    return this.imports.configure(
      a,
      await this.imports.adminOrganization(a, id),
      id,
      b,
      true,
    );
  }
  @Get(':id/runs') async logs(
    @CurrentActor() a: Actor,
    @Param('id') id: string,
    @Query() q: unknown,
  ) {
    return this.imports.logs(
      a,
      await this.imports.adminOrganization(a, id),
      id,
      q,
      true,
    );
  }
  @Post(':id/runs/:runId/retry') async retry(
    @CurrentActor() a: Actor,
    @Param('id') id: string,
    @Param('runId') r: string,
  ) {
    return this.imports.retry(
      a,
      await this.imports.adminOrganization(a, id),
      id,
      r,
      true,
    );
  }
}
@Module({
  imports: [
    OrganizationsModule,
    CatalogModule,
    PropertiesModule,
    AuditModule,
    GeoModule,
    StorageModule,
    PublicationQuotaModule,
    ListingPublicationModule,
  ],
  controllers: [ProfessionalImportsController, ProfessionalAdminController],
  providers: [
    ProfessionalImports,
    TrustedFeedSources,
    FeedPhotos,
    FeedPhotoFetcher,
    Idempotency,
    { provide: FeedFetcher, useClass: HttpsFeedFetcher },
  ],
  exports: [ProfessionalImports],
})
export class ProfessionalImportsModule {}
