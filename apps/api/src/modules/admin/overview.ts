import { Controller, Get, Header, Injectable } from '@nestjs/common';
import type {
  StaffTodayCounts,
  StaffListingSection,
  StaffOverviewDto,
} from '@raui/types/core';
import {
  Actor,
  CurrentActor,
  StaffPermissionOnly,
} from '../../common/security';
import { loadConfig, phoneOtpCapability } from '../../config';
import { Database } from '../database/database';
import { newVisitorsReport } from './metrika-report';

type AdministrationMetrics = NonNullable<StaffOverviewDto['administration']>;
type Operations = Pick<
  AdministrationMetrics,
  | 'unansweredSupport'
  | 'unreadSupport'
  | 'notificationsWaiting'
  | 'notificationsFailed'
>;

@Injectable()
export class StaffOverviewMetrics {
  constructor(private readonly db: Database) {}

  async overview(actor: Actor): Promise<StaffOverviewDto> {
    const admin = actor.role === 'admin';
    const grants = actor.grantedStaffPermissions ?? [];
    const result = await this.db.transaction(async (sql) => {
      await sql.query(
        'SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY',
      );
      const [snapshot] = await this.db.rows<{
        stamp: Date;
        today: string;
        yesterday: string;
        previous: string;
        moderation: StaffOverviewDto['moderation'];
        registrationsPending: number | null;
      }>(
        `
        SELECT now() AS stamp, day::text AS today, (day-1)::text AS yesterday, (day-2)::text AS previous,
          CASE WHEN $1 THEN jsonb_build_object(
            'listings',(SELECT count(*) FROM moderation_cases WHERE state IN ('pending','pending_edit')),
            'reviews',(SELECT count(*) FROM professional_reviews WHERE state='pending')
          ) END AS moderation,
          CASE WHEN $2 THEN (SELECT count(*)::int FROM registration_approval_requests WHERE state='pending')
          END AS "registrationsPending"
        FROM (SELECT (now() AT TIME ZONE 'Europe/Moscow')::date AS day) dates`,
        [
          admin || grants.includes('moderation.read'),
          admin || grants.includes('registration.read'),
        ],
        sql,
      );
      const {
        stamp,
        today,
        yesterday,
        previous,
        moderation,
        registrationsPending,
      } = snapshot!;
      const base = {
        asOf: stamp.toISOString(),
        yesterday,
        previous,
        moderation,
        registrationsPending,
      };
      if (!admin) return { ...base, administration: null };

      const sections = await this.db.rows<StaffListingSection>(
        `
        SELECT c.code AS "categoryCode", c.name AS category, count(l.id) FILTER (WHERE l.deal_type='sale')::int AS sale,
          count(l.id) FILTER (WHERE l.deal_type='long_rent')::int AS "longRent",
          count(l.id) FILTER (WHERE l.deal_type='short_rent')::int AS "shortRent",
          count(l.id) FILTER (WHERE l.status='published')::int AS published
        FROM categories c LEFT JOIN properties p ON p.category_code=c.code
        LEFT JOIN listings l ON l.property_id=p.id GROUP BY c.code,c.name ORDER BY c.name,c.code`,
        [],
        sql,
      );
      const dayBounds = [yesterday, today].map(
        (day) => day + 'T00:00:00+03:00',
      );
      const [browsers] = await this.db.rows<{
        today: number;
        previousToSameTime: number | null;
        since: Date;
      }>(
        `
        SELECT m.applied_at AS since, count(v.first_seen_at) FILTER (WHERE v.first_seen_at>=$2)::int AS today,
          CASE WHEN m.applied_at<=$1 THEN count(v.first_seen_at) FILTER
            (WHERE v.first_seen_at<$2 AND v.first_seen_at<=now()-interval '24 hours')::int
          END AS "previousToSameTime"
        FROM schema_migrations m LEFT JOIN admin_visitor_first_seen v ON v.first_seen_at>=$1 AND v.first_seen_at<=now()
        WHERE m.name='074_admin_visitor_first_seen.sql' GROUP BY m.applied_at`,
        dayBounds,
        sql,
      );
      const [activity] = await this.db.rows<{
        newListings: StaffTodayCounts;
        newAccounts: StaffTodayCounts;
      }>(
        `
        SELECT (SELECT jsonb_build_object('previousToSameTime',count(*) FILTER (WHERE created_at<=now()-interval '24 hours'),
                  'today',count(*) FILTER (WHERE created_at>=$2))
                FROM listings WHERE created_at>=$1 AND created_at<=now()) AS "newListings",
               (SELECT jsonb_build_object('previousToSameTime',count(*) FILTER (WHERE created_at<=now()-interval '24 hours'),
                  'today',count(*) FILTER (WHERE created_at>=$2))
                FROM users WHERE created_at>=$1 AND created_at<=now()) AS "newAccounts"`,
        dayBounds,
        sql,
      );
      const [operations] = await this.db.rows<Operations>(
        `
        SELECT (SELECT count(*)::int FROM support_tickets WHERE reply IS NULL) AS "unansweredSupport",
          (SELECT count(*)::int FROM notifications WHERE user_id=$1 AND kind='support.ticket'
            AND read_at IS NULL) AS "unreadSupport",
          count(*) FILTER (WHERE status IN ('pending','running'))::int AS "notificationsWaiting",
          count(*) FILTER (WHERE status='dead')::int AS "notificationsFailed"
        FROM notification_deliveries WHERE status IN ('pending','running','dead')`,
        [actor.id],
        sql,
      );
      const [sms] = await this.db.rows<
        Omit<AdministrationMetrics['sms'], 'gateway'>
      >(
        `
        SELECT count(*) FILTER (WHERE dispatch_state='accepted')::int AS accepted,
          count(*) FILTER (WHERE dispatch_state='unavailable')::int AS unavailable,
          count(*) FILTER (WHERE dispatch_state='unknown')::int AS unknown,
          count(*) FILTER (WHERE dispatch_state='pending')::int AS pending
        FROM (SELECT dispatch_state FROM phone_otp_challenges WHERE created_at>=$1 AND created_at<$2
          UNION ALL SELECT dispatch_state FROM phone_sign_in_challenges WHERE created_at>=$1 AND created_at<$2
        ) requests`,
        dayBounds,
        sql,
      );
      return {
        ...base,
        administration: {
          sections,
          ...activity!,
          ...operations!,
          sms: sms!,
          newBrowsers: { ...browsers!, since: browsers!.since.toISOString() },
        },
      };
    });
    if (!result.administration) return { ...result, administration: null };
    const config = loadConfig();
    return {
      ...result,
      administration: {
        ...result.administration,
        sms: {
          ...result.administration.sms,
          gateway: phoneOtpCapability(config).reason,
        },
        visitors: await newVisitorsReport(
          config.METRIKA_REPORT_TOKEN,
          result.yesterday,
          result.previous,
        ),
      },
    };
  }
}

@Controller('v1/admin')
export class StaffOverviewController {
  constructor(private readonly metrics: StaffOverviewMetrics) {}

  @Get('overview')
  @Header('Cache-Control', 'private, no-store')
  @StaffPermissionOnly('moderation.read', 'registration.read')
  overview(@CurrentActor() actor: Actor) {
    return this.metrics.overview(actor);
  }
}
