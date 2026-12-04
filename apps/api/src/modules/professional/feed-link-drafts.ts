import {
  Body,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  Header,
  HttpCode,
  Injectable,
  Param,
  Put,
} from '@nestjs/common';
import { Actor, CurrentActor, parse, uuid } from '../../common/security';
import { Database } from '../database/database';
import { feedDraftInput, feedProvider } from './contracts';
import { parseFeedAddress } from './feed-fetch';

function authorize(actor: Actor) {
  if (
    !actor.email_verified_at ||
    !['agent', 'agency', 'developer'].includes(actor.role)
  )
    throw new ForbiddenException();
}

@Injectable()
export class FeedLinkDrafts {
  constructor(private readonly db: Database) {}

  list(actor: Actor) {
    authorize(actor);
    return this.db.rows(
      'SELECT provider, host, name, revision FROM professional_feed_link_drafts WHERE owner_id=$1 ORDER BY provider',
      [actor.id],
    );
  }

  async save(actor: Actor, body: unknown) {
    authorize(actor);
    const input = parse(feedDraftInput, body);
    if (input.ownerId !== actor.id) throw new ForbiddenException();
    // Validate the address syntax now. Approved hosts and import rights are checked when the owner requests a preview.
    const url = parseFeedAddress(input.url);
    const [draft] = await this.db.rows(
      `INSERT INTO professional_feed_link_drafts AS d(owner_id,provider,url,host,name)
       VALUES ($1,$2,$3,$4,$5) ON CONFLICT (owner_id,provider) DO UPDATE
       SET url=EXCLUDED.url,host=EXCLUDED.host,name=EXCLUDED.name,
           revision=CASE WHEN d.url=EXCLUDED.url AND d.name IS NOT DISTINCT FROM EXCLUDED.name THEN d.revision ELSE gen_random_uuid() END
       RETURNING provider,host,name,revision`,
      [actor.id, input.provider, url.href, url.hostname, input.name ?? null],
    );
    return draft;
  }

  async remove(actor: Actor, provider: string, revision: string) {
    authorize(actor);
    await this.db.rows(
      'DELETE FROM professional_feed_link_drafts WHERE owner_id=$1 AND provider=$2 AND revision=$3',
      [actor.id, parse(feedProvider, provider), parse(uuid, revision)],
    );
  }
}

@Controller('v1/account/feeds/drafts')
export class FeedLinkDraftsController {
  constructor(private readonly drafts: FeedLinkDrafts) {}
  @Get()
  @Header('Cache-Control', 'private, no-store')
  list(@CurrentActor() actor: Actor) {
    return this.drafts.list(actor);
  }
  @Put()
  @Header('Cache-Control', 'private, no-store')
  save(@CurrentActor() actor: Actor, @Body() body: unknown) {
    return this.drafts.save(actor, body);
  }
  @Delete(':provider/:revision')
  @HttpCode(204)
  remove(
    @CurrentActor() actor: Actor,
    @Param('provider') provider: string,
    @Param('revision') revision: string,
  ) {
    return this.drafts.remove(actor, provider, revision);
  }
}
