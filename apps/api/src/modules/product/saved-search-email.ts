import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Get,
  Injectable,
  Module,
  NotFoundException,
  Param,
  Post,
} from '@nestjs/common';
import { CurrentActor, parse, uuid, type Actor } from '../../common/security';
import { Database } from '../database/database';
import { Search, SearchModule } from '../search/search';
import { searchSchema } from '../search/contracts';
import {
  savedSearchEmailKind,
  savedSearchSubscriptionInput,
} from './saved-search-delivery';

const searchable = searchSchema.omit({ cursor: true });
const batchSize = 50;
const listingsPerEmail = 5;
const fields = `s.subscription_enabled AS enabled, s.version,
  (u.active AND u.email_verified_at IS NOT NULL AND COALESCE(p.email,false)) AS "emailAvailable"`;
const fromOwner = `FROM saved_searches s JOIN users u ON u.id=s.user_id
  LEFT JOIN notification_preferences p ON p.user_id=u.id
  WHERE s.id=$1 AND s.user_id=$2`;

type Subscription = {
  enabled: boolean;
  version: number;
  emailAvailable: boolean;
};
type Work = {
  id: string;
  user_id: string;
  definition: unknown;
  subscription_generation: number;
  since: string;
  cursor: string;
  lease: string;
};
type Publication = {
  listing_id: string;
  listing_version: number;
  position: string;
  expired_wait: boolean;
};

export function completedPublications(
  candidates: Publication[],
  waitingIds: string[],
) {
  const waiting = new Set(waitingIds);
  const firstWaiting = candidates.findIndex(
    ({ listing_id, expired_wait }) => waiting.has(listing_id) && !expired_wait,
  );
  return firstWaiting === -1 ? candidates : candidates.slice(0, firstWaiting);
}

@Injectable()
export class SavedSearchEmail {
  constructor(
    private readonly db: Database,
    private readonly search: Search,
  ) {}

  async get(actor: Actor, id: unknown) {
    const [row] = await this.db.rows<Subscription>(
      `SELECT ${fields} ${fromOwner}`,
      [parse(uuid, id), actor.id],
    );
    if (!row) throw new NotFoundException();
    return row;
  }

  async set(actor: Actor, id: unknown, body: unknown) {
    const searchId = parse(uuid, id);
    const { version, enabled } = parse(savedSearchSubscriptionInput, body);
    return this.db.transaction(async (sql) => {
      const [row] = await this.db.rows<Subscription & { definition: unknown }>(
        `SELECT ${fields}, s.definition ${fromOwner} FOR UPDATE OF s`,
        [searchId, actor.id],
        sql,
      );
      if (!row) throw new NotFoundException();
      if (row.version !== version)
        throw new ConflictException(
          'Сохранённый поиск изменился. Обновите страницу.',
        );
      if (enabled === row.enabled)
        return { enabled, version, emailAvailable: row.emailAvailable };
      if (enabled) {
        if (!row.emailAvailable)
          throw new BadRequestException(
            'Подтвердите email и включите уведомления по почте в настройках аккаунта.',
          );
        const definition = parse(searchable, row.definition);
        if (definition.travelTime)
          throw new BadRequestException(
            'Рассылка для поиска по времени в пути пока недоступна.',
          );
        await this.search.validatePolygon(definition);
      }
      const [updated] = await this.db.rows<{ version: number }>(
        `UPDATE saved_searches SET subscription_enabled=$3,version=version+1,
           subscription_generation=subscription_generation+1,
           subscription_since=CASE WHEN $3 THEN statement_timestamp() END,
           subscription_cursor=CASE WHEN $3 THEN
             COALESCE((SELECT max(dispatch_order) FROM saved_search_publications),0) END,
           subscription_due_at=CASE WHEN $3 THEN statement_timestamp()+interval '15 minutes' END
         WHERE id=$1 AND user_id=$2 RETURNING version`,
        [searchId, actor.id, enabled],
        sql,
      );
      return {
        enabled,
        version: updated!.version,
        emailAvailable: row.emailAvailable,
      };
    });
  }

  async once() {
    const [work] = await this.db.rows<Work>(
      `WITH next AS (
         SELECT s.id FROM saved_searches s
         JOIN users u ON u.id=s.user_id AND u.active AND u.email_verified_at IS NOT NULL
         JOIN notification_preferences p ON p.user_id=u.id AND p.email
         WHERE s.subscription_enabled AND s.subscription_due_at<=statement_timestamp()
         ORDER BY s.subscription_due_at,s.id LIMIT 1 FOR UPDATE OF s SKIP LOCKED
       ) UPDATE saved_searches s SET subscription_due_at=statement_timestamp()+interval '5 minutes'
       FROM next WHERE s.id=next.id RETURNING s.id,s.user_id,s.definition,s.subscription_generation,
       s.subscription_since::text AS since,s.subscription_cursor::text AS cursor,s.subscription_due_at::text AS lease`,
    );
    if (!work) return false;
    try {
      await this.admitPublications();
      await this.scan(work);
    } catch {
      // The persisted claim timeout makes the same cursor retryable.
      console.error('saved_search_scan_failed');
    }
    return true;
  }

  private async admitPublications() {
    // Allocate the cursor only to committed publications. Serialize the short admission query,
    // so a dispatcher cannot advance past a publication assigned by an uncommitted dispatcher.
    await this.db.rows(
      `WITH gate AS MATERIALIZED (
         SELECT pg_try_advisory_xact_lock(hashtextextended('raui:saved-search:admit',0)) AS held
       ), ready AS (
         SELECT p.listing_id FROM saved_search_publications p, gate
         WHERE gate.held AND p.dispatch_order IS NULL
           AND p.published_at>(SELECT min(subscription_since) FROM saved_searches WHERE subscription_enabled)
           AND p.published_at<=statement_timestamp()-interval '2 minutes'
         ORDER BY p.published_at,p.listing_id LIMIT 500
       ) UPDATE saved_search_publications p
         SET dispatch_order=nextval('saved_search_publication_dispatch_order')
         FROM ready WHERE p.listing_id=ready.listing_id AND p.dispatch_order IS NULL`,
    );
  }

  private async scan(work: Work) {
    const definition = parse(searchable, work.definition);
    const candidates = await this.db.rows<Publication>(
      `SELECT p.listing_id,l.version AS listing_version,p.dispatch_order::text AS position,
              (p.published_at<statement_timestamp()-interval '2 days') AS expired_wait
       FROM saved_search_publications p JOIN listings l ON l.id=p.listing_id
       WHERE p.published_at>$1 AND p.dispatch_order>$2
       ORDER BY p.dispatch_order LIMIT $3`,
      [work.since, work.cursor, batchSize],
    );
    const { matched, waiting } = await this.search.savedSearchMatches(
      definition,
      candidates.map((candidate) => candidate.listing_id),
    );
    const completed = completedPublications(candidates, waiting);
    const matchedIds = new Set(matched);
    const matches = completed.filter(({ listing_id }) =>
      matchedIds.has(listing_id),
    );
    const delivery = matches.slice(0, listingsPerEmail);
    const overflow = matches.length > delivery.length;
    const last = (overflow ? delivery : completed).at(-1);
    await this.db.transaction(async (sql) => {
      const changed = await sql.query(
        `UPDATE saved_searches SET subscription_cursor=COALESCE($4,subscription_cursor),
           subscription_due_at=statement_timestamp()+CASE
             WHEN $5 THEN interval '1 minute' ELSE interval '15 minutes' END
         WHERE id=$1 AND subscription_enabled AND subscription_generation=$2 AND subscription_due_at=$3`,
        [
          work.id,
          work.subscription_generation,
          work.lease,
          last?.position,
          !overflow && candidates.length === batchSize,
        ],
      );
      if (!changed.rowCount || !last || !delivery.length) return;
      await sql.query(
        `INSERT INTO notification_deliveries(user_id,channel,kind,dedupe_key,payload)
         VALUES($1,'email',$2,$3,$4) ON CONFLICT(user_id,channel,dedupe_key) DO NOTHING`,
        [
          work.user_id,
          savedSearchEmailKind,
          `saved-search:${work.id}:${work.subscription_generation}:${last.position}`,
          JSON.stringify({
            searchId: work.id,
            generation: work.subscription_generation,
            listings: delivery.map(({ listing_id, listing_version }) => ({
              id: listing_id,
              version: listing_version,
            })),
          }),
        ],
      );
    });
  }
}

@Controller('v1/account/saved-searches/:id/subscription')
export class SavedSearchEmailController {
  constructor(private readonly subscriptions: SavedSearchEmail) {}

  @Get() get(@CurrentActor() actor: Actor, @Param('id') id: string) {
    return this.subscriptions.get(actor, id);
  }

  @Post() set(
    @CurrentActor() actor: Actor,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    return this.subscriptions.set(actor, id, body);
  }
}

@Module({
  imports: [SearchModule],
  controllers: [SavedSearchEmailController],
  providers: [SavedSearchEmail],
  exports: [SavedSearchEmail],
})
export class SavedSearchEmailModule {}
