import { HttpException, Injectable, Module } from '@nestjs/common';
import { Database } from '../database/database';
import { Audit } from '../audit/audit';
import { Trust, TrustModule } from './trust';
import { RULE_VERSION } from '../ai/contracts';
import {
  ListingPublicationModule,
  ListingPublications,
} from '../listings/publication-service';
import {
  PublicationQuotaModule,
  PublicationQuotas,
} from '../listings/publication-quota';
import {
  Organizations,
  OrganizationsModule,
} from '../organizations/organizations';
import type { Listing } from '../listings/access';
import type { RuleFinding } from './rules';
import { listingTextError } from './listing-text';
import {
  confirmedImage,
  contentCategory,
  contentMessage,
} from './publication-policy';

const fixes: Record<string, { reason: string; section: string }> = {
  invalid_price: { reason: 'Укажите цену больше нуля.', section: 'price' },
  missing_title: {
    reason: 'Введите заголовок длиной не менее трёх символов.',
    section: 'description',
  },
};
@Injectable()
export class AutomaticModeration {
  constructor(
    private readonly db: Database,
    private readonly trust: Trust,
    private readonly quotas: PublicationQuotas,
    private readonly organizations: Organizations,
    private readonly publications: ListingPublications,
    private readonly audit: Audit,
  ) {}

  async once() {
    return this.db.transaction(async (sql) => {
      const [candidate] = await this.db.rows<{
        id: string;
        listing_id: string;
        seller_id: string;
        property_id: string;
      }>(
        `SELECT c.id,c.listing_id,l.seller_id,l.property_id FROM moderation_cases c
         JOIN listings l ON l.id=c.listing_id AND l.status='moderation' AND l.version=c.listing_version
         JOIN users u ON u.id=l.seller_id AND u.role IN ('agent','agency') AND u.active
         JOIN listing_sources s ON s.id=l.source_id AND s.organization_id IS NOT DISTINCT FROM l.organization_id
         LEFT JOIN organizations o ON o.id=l.organization_id
         WHERE c.state='pending' AND c.auto_checked_at IS NULL
           AND ((s.kind='direct' AND l.organization_id IS NULL AND u.role='agent') OR (s.kind='agency' AND o.kind='agency'))
           AND EXISTS(SELECT 1 FROM trust_assessments a WHERE a.listing_id=l.id AND a.listing_version=l.version AND a.rule_version=$1)
         ORDER BY c.created_at,c.id LIMIT 1`,
        [RULE_VERSION],
        sql,
      );
      if (!candidate) return false;
      // Use the same seller, property, listing and case lock order as staff decisions.
      await sql.query('SAVEPOINT automatic_decision');
      try {
        const seller = await this.quotas.lockSeller(
          sql,
          candidate.seller_id,
          true,
        );
        await sql.query('SELECT id FROM properties WHERE id=$1 FOR UPDATE', [
          candidate.property_id,
        ]);
        const [listing] = await this.db.rows<Listing>(
          'SELECT * FROM listings WHERE id=$1 FOR UPDATE',
          [candidate.listing_id],
          sql,
        );
        const [pending] = await this.db.rows(
          `SELECT id FROM moderation_cases WHERE id=$1 AND state='pending'
          AND auto_checked_at IS NULL AND listing_version=$2 FOR UPDATE`,
          [candidate.id, listing?.version],
          sql,
        );
        if (
          !pending ||
          !listing ||
          listing.status !== 'moderation' ||
          listing.seller_id !== seller.id ||
          listing.property_id !== candidate.property_id
        )
          return true;
        const [source] = await this.db.rows<{ kind: string }>(
          `SELECT kind FROM listing_sources WHERE id=$1
          AND organization_id IS NOT DISTINCT FROM $2::uuid FOR SHARE`,
          [listing.source_id, listing.organization_id],
          sql,
        );
        const eligible =
          ['agent', 'agency'].includes(seller.role) &&
          (listing.organization_id
            ? source?.kind === 'agency' &&
              (
                await this.organizations.permission(
                  seller,
                  listing.organization_id,
                  false,
                  sql,
                )
              ).kind === 'agency'
            : source?.kind === 'direct' && seller.role === 'agent');
        const snapshot = await this.trust.snapshot(listing.id, sql);
        const [assessment] = await this.db.rows<{ findings: RuleFinding[] }>(
          'SELECT findings FROM trust_assessments WHERE listing_id=$1 AND listing_version=$2 AND fact_hash=$3 AND rule_version=$4',
          [listing.id, listing.version, snapshot.factHash, RULE_VERSION],
          sql,
        );
        if (eligible && assessment) {
          const violation =
            contentCategory(listing) ??
            (await confirmedImage(
              sql,
              snapshot.media.map((asset) => asset.content_sha256),
            ));
          const block = assessment.findings.find(
            (f) => f.severity === 'block' && Object.hasOwn(fixes, f.code),
          );
          const unfinished =
            /\[(?:уточнить|вставить|указать|заполнить)(?:\s[^\]\n]{0,80})?\]/iu.test(
              snapshot.description,
            );
          const textIssue = violation
            ? contentMessage(violation)
            : listingTextError(listing);
          const fix = textIssue
            ? { reason: textIssue, section: 'description' }
            : block
              ? fixes[block.code]
              : unfinished
                ? {
                    reason:
                      'В описании осталась подсказка в квадратных скобках. Замените её сведениями об объекте.',
                    section: 'description',
                  }
                : undefined;
          if (fix) {
            await sql.query(
              "UPDATE listings SET status='rejected',version=version+1,updated_at=now() WHERE id=$1",
              [listing.id],
            );
            await this.audit.history(
              sql,
              null,
              listing.id,
              'moderation.decided',
              { status: 'moderation' },
              {
                status: 'rejected',
                caseId: candidate.id,
                ...fix,
                automatic: true,
              },
            );
            await sql.query(
              "UPDATE moderation_cases SET state='rejected',reason=$2,resolved_at=now() WHERE id=$1",
              [candidate.id, fix.reason],
            );
          } else if (!assessment.findings.length) {
            const reason = 'Объявление прошло автоматическую проверку.';
            await this.publications.approveModerated(
              sql,
              listing,
              seller,
              null,
              candidate.id,
              reason,
            );
            await sql.query(
              "UPDATE moderation_cases SET state='approved',reason=$2,resolved_at=now() WHERE id=$1",
              [candidate.id, reason],
            );
          }
        }
      } catch (error) {
        if (!(error instanceof HttpException) || error.getStatus() >= 500)
          throw error;
        await sql.query('ROLLBACK TO SAVEPOINT automatic_decision');
      }
      await sql.query(
        'UPDATE moderation_cases SET auto_checked_at=now() WHERE id=$1',
        [candidate.id],
      );
      return true;
    });
  }
}
@Module({
  imports: [
    TrustModule,
    PublicationQuotaModule,
    OrganizationsModule,
    ListingPublicationModule,
  ],
  providers: [AutomaticModeration],
  exports: [AutomaticModeration],
})
export class AutomaticModerationModule {}
