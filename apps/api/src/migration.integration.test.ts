import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import {
  copyFile,
  mkdir,
  readdir,
  readFile,
  writeFile,
} from 'node:fs/promises';
import { resolve } from 'node:path';
import { commercialInfrastructureLabels } from '@raui/types/product';
import { Pool } from 'pg';
import { migrate } from './modules/database/migrate';
const baseline = 'ff0094589a2835304ff994053e69daca276bb3ed';
const quote = (value: string) => '"' + value.replaceAll('"', '""') + '"';
test('Populated upgrade from the pinned historical commit through current migrations preserves facts, ledger, PostGIS and sequence identity', async () => {
  assert.ok(process.env.TEST_DATABASE_URL?.includes('/raui_test_'));
  const pool = new Pool({ connectionString: process.env.TEST_DATABASE_URL });
  try {
    const directory = resolve(
      process.env.LOCAL_PRIVATE_DIR!,
      'master-migrations',
    );
    await mkdir(directory, { recursive: true });
    const names = (await readdir('migrations'))
      .filter((name) => /^00[1-9]_|^01[01]_/.test(name))
      .sort();
    assert.equal(names.length, 11);
    for (const name of names) {
      const original = execFileSync('git', [
        'show',
        `${baseline}:apps/api/migrations/${name}`,
      ]);
      assert.deepEqual(
        await readFile('migrations/' + name),
        original,
        `Immutable baseline ${name}`,
      );
      await writeFile(resolve(directory, name), original);
    }
    await migrate(pool, directory);
    const user = randomUUID(),
      address = randomUUID(),
      property = randomUUID(),
      source = randomUUID(),
      listing = randomUUID(),
      savedSearch = randomUUID();
    await pool.query(
      "INSERT INTO users(id,email,password_hash,display_name,role,email_verified_at,phone,phone_verified_at) VALUES($1,'upgrade@example.test','fixture-only','RC upgrade','owner',now(),'+70000000001',now())",
      [user],
    );
    await pool.query(
      "INSERT INTO addresses(id,formatted,locality,point) VALUES($1,'RC fixture','Москва',ST_SetSRID(ST_MakePoint(37.6,55.7),4326))",
      [address],
    );
    await pool.query(
      "INSERT INTO properties(id,created_by,category_code,address_id,attributes) VALUES($1,$2,'apartment',$3,'{\"area\":50}')",
      [property, user, address],
    );
    await pool.query(
      "INSERT INTO listing_sources(id,kind) VALUES($1,'direct')",
      [source],
    );
    await pool.query(
      "INSERT INTO listings(id,property_id,source_id,seller_id,deal_type,price,title,status,published_at) VALUES($1,$2,$3,$4,'sale',10000000,'RC upgrade','published',now())",
      [listing, property, source, user],
    );
    await pool.query(
      "INSERT INTO audit_events(actor_id,action,entity_type,entity_id) VALUES($1,'rc.fixture','listing',$2)",
      [user, listing],
    );
    await pool.query(
      'INSERT INTO ai_budget_days(day,reserved_micros,spent_micros,uncertain_micros) VALUES(CURRENT_DATE,13,17,19)',
    );
    await pool.query(
      "INSERT INTO ai_usage(capability,mode,reason,attempts,latency_ms,cost_micros,input_tokens,output_tokens,prompt_version,model_version,rule_version,cost_basis,unknown_cost_attempts,uncertain_micros) VALUES('search','ai','fixture',1,1,17,2,3,'fixture','fixture','fixture','reported_only',1,19)",
    );
    await pool.query(
      "UPDATE search_jobs SET updated_at=now()-interval '10 minutes' WHERE listing_id=$1",
      [listing],
    );
    await pool.query(
      'INSERT INTO listing_history(listing_id,actor_id,event,after_data) VALUES($1,$2,\'created\',\'{"fixture":"upgrade"}\')',
      [listing, user],
    );
    await pool.query(
      'INSERT INTO notification_preferences(user_id,in_app,email,sms,push,transactional) VALUES($1,false,true,false,true,false)',
      [user],
    );
    await pool.query(
      `INSERT INTO saved_searches(id,user_id,name,definition,subscription_enabled)
       VALUES($1,$2,'Legacy search','{"q":"Москва"}',true)`,
      [savedSearch, user],
    );
    const organization = randomUUID(),
      feed = randomUUID(),
      applicant = randomUUID();
    await pool.query(
      "INSERT INTO organizations(id,name,kind,created_by) VALUES($1,'Upgrade agency','agency',$2)",
      [organization, user],
    );
    await pool.query(
      "INSERT INTO memberships(organization_id,user_id,role) VALUES($1,$2,'owner')",
      [organization, user],
    );
    await pool.query(
      "INSERT INTO professional_feed_definitions(id,organization_id,name,format,mapping,created_by) VALUES($1,$2,'Legacy export','xml','{\"sku\":\"id\"}',$3)",
      [feed, organization, user],
    );
    await pool.query(
      "INSERT INTO users(id,email,password_hash,display_name,role,email_verified_at) VALUES($1,'email-upgrade@example.test','fixture-only','Email upgrade','buyer',now())",
      [applicant],
    );
    const thread = randomUUID();
    await pool.query(
      'INSERT INTO inquiry_threads(id,listing_id,buyer_id,seller_id) VALUES($1,$2,$3,$4)',
      [thread, listing, applicant, user],
    );
    await pool.query(
      `INSERT INTO inquiry_messages(thread_id,sender_id,body,created_at) VALUES
        ($1,$2,'Previously unread','2026-01-03T00:00:00Z'),
        ($1,$2,'Previously read','2026-01-02T00:00:00Z'),
        ($1,$2,'No legacy notification','2026-01-01T00:00:00Z')`,
      [thread, applicant],
    );
    const oldMessages = (
      await pool.query(
        `INSERT INTO notifications(user_id,thread_id,kind,created_at,read_at) VALUES
          ($1,$2,'message','2026-01-03T00:00:00Z',NULL),
          ($1,$2,'message','2026-01-02T00:00:00Z','2026-01-03T00:00:00Z')
        RETURNING id::text,read_at`,
        [user, thread],
      )
    ).rows;
    const emptyAdditiveTables = [
      'draft_photo_refusals',
      'account_placement_packages',
      'account_notebook_notes',
      'account_wallet_entries',
      'admin_visitor_first_seen',
      'auth_social_flows',
      'auth_social_identities',
      'auth_social_profiles',
      'organization_email_invitations',
      'bonus_promotion_activations',
      'early_participant_keys',
      'early_participants',
      'email_sign_in_challenges',
      'email_sign_in_failures',
      'inquiry_message_reports',
      'launch_interest',
      'legacy_registration_accounts',
      'listing_active_edits',
      'listing_contact_phones',
      'listing_daily_candidates',
      'listing_daily_items',
      'listing_daily_runs',
      'listing_form_drafts',
      'listing_policy_events',
      'listing_media_retirements',
      'listing_notes',
      'listing_subscriptions',
      'moderation_scope_approvals',
      'newsletter_consent_events',
      'organization_invitations',
      'organization_offices',
      'password_recovery_codes',
      'phone_otp_challenges',
      'phone_otp_send_events',
      'phone_sign_in_challenges',
      'portal_feedback',
      'prism_events',
      'prism_feedback',
      'professional_certificates',
      'professional_feed_link_drafts',
      'professional_photo_cleanup',
      'professional_review_appeals',
      'professional_review_replies',
      'prohibited_listing_images',
      'realtor_client_notes',
      'realtor_client_selections',
      'registration_document_acceptances',
      'registration_listing_rule_acceptances',
      'registration_processing_consents',
      'saved_search_publications',
      'seller_contact_phone_challenges',
      'sms_notificore_outbox',
      'staff_permission_grants',
      'staff_totp_factors',
      'support_tickets',
    ];
    const snapshot = async () => {
      const tables = (
        await pool.query<{ tablename: string }>(
          "SELECT tablename FROM pg_tables WHERE schemaname='public' AND NOT (tablename = ANY($1::text[])) ORDER BY tablename",
          [
            [
              ...emptyAdditiveTables,
              'attribute_definitions',
              'bonus_promotion_balances',
              'prism_settings',
              'listing_activity_totals',
              'professional_reviews',
              'public_professional_profiles',
              'public_professional_regions',
              'realtor_client_objects',
              'realtor_client_profiles',
              'registration_approval_requests',
              'schema_migrations',
              'seller_contact_phones',
              'subscription_visibility_generations',
            ],
          ],
        )
      ).rows;
      const legacyRows: Record<string, string> = {
        media:
          "to_jsonb(t)-'upload_batch_id'-'upload_batch_position'-'upload_batch_at'",
        listings: "to_jsonb(t)-'deleted_at'-'availability_confirmed_at'",
        search_jobs: "to_jsonb(t)-'enqueued_at'",
        addresses: "to_jsonb(t)-'region_code'-'coordinates_unconfirmed'",
        listing_sources: "to_jsonb(t)-'personal_feed_owner_id'",
        users:
          "to_jsonb(t)-'public_id'-'registration_approval_state'-'phone_sign_in_enrolled_at'-'contact_mode'-'family_name'-'patronymic'",
        notifications:
          "to_jsonb(t)-'listing_id'-'subscription_version'-'listing_version'-'dedupe_key'-'payload'-'captured_frequency'-'daily_run_id'-'ticket_id'",
        inquiry_messages: "to_jsonb(t)-'recipient_read_at'",
        notification_preferences: "to_jsonb(t)-'inquiry_cities'",
        memberships:
          "to_jsonb(t)-'first_name'-'last_name'-'work_phone'-'work_email'-'office_id'",
        professional_feed_definitions:
          "to_jsonb(t)-'publication_approved_at'-'publication_approved_by'-'last_apply_run_id'-'cabinet_name'",
        sessions:
          "to_jsonb(t)-'staff_totp_factor_id'-'staff_assured_until'-'password_change_until'",
        saved_searches:
          "to_jsonb(t)-'subscription_enabled'-'subscription_generation'-'subscription_since'-'subscription_cursor'-'subscription_due_at'",
      };
      const facts = [];
      for (const { tablename } of tables) {
        const data = legacyRows[tablename] ?? 'to_jsonb(t)';
        const rows = (
          await pool.query(
            `SELECT ${data} AS data FROM public.${quote(tablename)} t ORDER BY (${data})::text`,
          )
        ).rows;
        facts.push({
          table: tablename,
          count: rows.length,
          hash: createHash('sha256').update(JSON.stringify(rows)).digest('hex'),
        });
      }
      const sequences = [];
      for (const config of (
        await pool.query(
          "SELECT sequencename,data_type::text,start_value,min_value,max_value,increment_by,cycle,cache_size FROM pg_sequences WHERE schemaname='public' AND sequencename NOT IN ('users_public_id_seq','listing_daily_candidates_id_seq','subscription_visibility_generation_seq','saved_search_publication_dispatch_order','newsletter_consent_events_id_seq','listing_policy_events_id_seq') ORDER BY sequencename",
        )
      ).rows) {
        const state = (
          await pool.query(
            `SELECT last_value::text,is_called FROM public.${quote(config.sequencename)}`,
          )
        ).rows[0];
        sequences.push({ ...config, ...state });
      }
      return {
        facts,
        sequences,
        geometry: (
          await pool.query(
            "SELECT encode(ST_AsEWKB(point),'hex') AS ewkb,ST_SRID(point) AS srid,PostGIS_Version() AS version FROM addresses ORDER BY id",
          )
        ).rows,
      };
    };
    const attributes = async () =>
      (
        await pool.query<{
          category_code: string;
          code: string;
          name: string;
          required: boolean;
          kind: string;
          options: string[];
        }>('SELECT * FROM attribute_definitions ORDER BY category_code, code')
      ).rows;
    const baselineAttributes = await attributes();
    const before = await snapshot();
    const ledger = (
      await pool.query('SELECT * FROM schema_migrations ORDER BY name')
    ).rows;
    const through053 = (await readdir('migrations')).filter(
      (name) =>
        /^\d{3}_.*\.sql$/.test(name) &&
        Number(name.slice(0, 3)) > 11 &&
        Number(name.slice(0, 3)) <= 53,
    );
    assert.equal(through053.length, 42);
    for (const name of through053)
      await copyFile(resolve('migrations', name), resolve(directory, name));
    await migrate(pool, directory);
    assert.deepEqual(await snapshot(), before);

    const legacyProfile = randomUUID();
    const legacyAgentProfile = randomUUID();
    await pool.query(
      "INSERT INTO public_professional_profiles(id,agent_id,display_name) VALUES($1,$2,'Legacy agent profile')",
      [legacyAgentProfile, user],
    );
    await pool.query(
      `INSERT INTO public_professional_profiles(id,agency_id,display_name,published_at)
       VALUES($1,$2,'Legacy professional profile','2026-01-03T00:00:00Z')`,
      [legacyProfile, organization],
    );
    await pool.query(
      "INSERT INTO public_professional_regions(profile_id,region_code) VALUES($1,'moscow')",
      [legacyProfile],
    );
    const insertReview = (author: string, text: string) =>
      pool.query(
        `INSERT INTO professional_reviews(profile_id,author_id,author_name,rating,body)
         VALUES($1,$2,'Legacy professional review',4,$3) RETURNING *`,
        [legacyProfile, author, text],
      );
    const legacyReview = (
      await insertReview(applicant, 'Legacy written review')
    ).rows[0];
    await assert.rejects(
      insertReview(user, ''),
      /professional_reviews_body_check/,
    );
    await pool.query(
      "UPDATE users SET registration_approval_state='pending' WHERE id=$1",
      [applicant],
    );
    const request = (
      await pool.query(
        'INSERT INTO registration_approval_requests(user_id) VALUES($1) RETURNING *',
        [applicant],
      )
    ).rows[0];
    const attributesAt053 = await attributes();
    const originalLine = (await readdir('migrations'))
      .filter(
        (name) =>
          /^\d+_.+\.sql$/.test(name) && Number(name.split('_')[0]) <= 142,
      )
      .sort();
    assert.equal(originalLine.length, 140);
    for (const name of originalLine)
      await copyFile(resolve('migrations', name), resolve(directory, name));
    await migrate(pool, directory);
    const ledgerRows = async () =>
      (await pool.query('SELECT * FROM schema_migrations ORDER BY name')).rows;
    const lineage = await ledgerRows();
    assert.equal(lineage.length, 140);
    await migrate(pool);
    const upgradedLine = await ledgerRows();
    assert.deepEqual(upgradedLine.slice(0, 140), lineage);
    assert.deepEqual(
      upgradedLine.slice(140).map((entry) => entry.name),
      [
        '143_listing_photo_upload_order.sql',
        '144_draft_photo_refusals.sql',
        '145_country_utility_details.sql',
      ],
    );
    await migrate(pool);
    assert.deepEqual(await ledgerRows(), upgradedLine);

    const legacyConfirmation = await pool.query(
      'SELECT availability_confirmed_at FROM listings WHERE id=$1',
      [listing],
    );
    assert.deepEqual(legacyConfirmation.rows, [
      { availability_confirmed_at: null },
    ]);
    assert.deepEqual(
      (
        await pool.query(
          'SELECT display_name,experience_years FROM public_professional_profiles WHERE id=$1',
          [legacyAgentProfile],
        )
      ).rows,
      [{ display_name: 'Legacy agent profile', experience_years: null }],
    );
    assert.deepEqual(
      (
        await pool.query('SELECT * FROM professional_reviews WHERE id=$1', [
          legacyReview.id,
        ])
      ).rows,
      [legacyReview],
    );
    await assert.rejects(
      insertReview(user, 'x'.repeat(2001)),
      /professional_reviews_body_check/,
    );
    await assert.rejects(
      insertReview(user, ' '),
      /professional_reviews_body_check/,
    );
    const ratingOnly = (await insertReview(user, '')).rows[0];
    assert.equal(ratingOnly.body, '');
    assert.equal(ratingOnly.state, 'pending');
    assert.deepEqual(
      (
        await pool.query(
          `SELECT agency_id,display_name,published_at,name_last,name_first,name_middle,region_code
           FROM public_professional_profiles p JOIN public_professional_regions r ON r.profile_id=p.id
           WHERE p.id=$1`,
          [legacyProfile],
        )
      ).rows,
      [
        {
          agency_id: organization,
          display_name: 'Legacy professional profile',
          published_at: new Date('2026-01-03T00:00:00Z'),
          name_last: null,
          name_first: null,
          name_middle: null,
          region_code: 'moscow',
        },
      ],
    );
    const upgradedLedger = (
      await pool.query('SELECT * FROM schema_migrations ORDER BY name')
    ).rows;
    const allMigrations = (await readdir('migrations'))
      .filter((name) => /^\d+_.+\.sql$/.test(name))
      .sort();
    const expectedLedger = await Promise.all(
      allMigrations.map(async (name) => ({
        name,
        checksum: createHash('sha256')
          .update(await readFile(resolve('migrations', name)))
          .digest('hex'),
      })),
    );
    assert.deepEqual(
      upgradedLedger.map(({ name, checksum }) => ({ name, checksum })),
      expectedLedger,
    );
    for (const [index, name] of [
      [13, '014_user_public_id.sql'],
      [14, '015_staff_permissions.sql'],
      [15, '016_registration_approval.sql'],
      [16, '017_phone_otp.sql'],
      [17, '018_listing_subscriptions.sql'],
      [18, '019_listing_subscription_inbox.sql'],
      [19, '020_listing_subscription_daily.sql'],
      [20, '021_subscription_visibility_revisions.sql'],
      [21, '022_legacy_housing_filters.sql'],
      [22, '023_rental_search_terms.sql'],
      [23, '024_commercial_property_type.sql'],
      [24, '025_commercial_search_attributes.sql'],
      [25, '026_rental_utilities_search.sql'],
      [26, '027_short_rental_guest_capacity.sql'],
      [27, '028_short_rental_availability.sql'],
      [28, '029_public_professional_profiles.sql'],
      [29, '030_required_kitchen_area.sql'],
      [30, '031_countryside_listing_fields.sql'],
      [31, '032_required_commercial_type.sql'],
      [32, '033_commercial_automatic_gates.sql'],
      [33, '034_staff_totp.sql'],
      [34, '035_phone_sign_in.sql'],
      [35, '036_phone_sign_in_enrollment.sql'],
      [36, '037_personal_xml_sources.sql'],
      [37, '038_trusted_xml_publication.sql'],
      [38, '039_listing_form_drafts.sql'],
      [39, '040_seller_contact_settings.sql'],
      [40, '041_portal_feedback.sql'],
      [41, '042_professional_profile_image.sql'],
      [42, '043_email_sign_in.sql'],
      [43, '044_session_password_change.sql'],
      [44, '045_launch_interest.sql'],
      [45, '046_support_tickets.sql'],
      [46, '047_early_participants.sql'],
      [47, '048_organization_invitations.sql'],
      [48, '049_listing_publication_term.sql'],
      [49, '050_cabinet_listing_removal.sql'],
      [50, '051_professional_directory.sql'],
      [51, '052_public_listing_events.sql'],
      [52, '053_professional_reviews.sql'],
      [53, '054_automatic_email_registration.sql'],
      [54, '055_agency_offices.sql'],
      [55, '056_listing_building_features.sql'],
      [56, '057_support_ticket_notifications.sql'],
      [57, '058_professional_feed_link_drafts.sql'],
      [58, '059_registration_document_acceptances.sql'],
      [59, '060_legacy_registration_accounts.sql'],
      [60, '061_community_registration_count.sql'],
      [61, '062_professional_about.sql'],
    ] as const) {
      assert.equal(upgradedLedger[index].name, name);
    }
    assert.deepEqual(
      (
        await pool.query('SELECT contact_mode,phone FROM users WHERE id=$1', [
          user,
        ])
      ).rows,
      [{ contact_mode: 'messages', phone: '+70000000001' }],
    );
    assert.deepEqual(
      (
        await pool.query(
          'SELECT phone FROM seller_contact_phones WHERE user_id=$1',
          [user],
        )
      ).rows,
      [{ phone: '+70000000001' }],
    );
    assert.deepEqual(
      (
        await pool.query(
          'SELECT kind,identity,generation::text FROM subscription_visibility_generations ORDER BY kind,identity',
        )
      ).rows,
      [
        {
          kind: 'membership',
          identity: organization + ':' + user,
          generation: '0',
        },
        { kind: 'organization', identity: organization, generation: '0' },
        ...[user, applicant]
          .sort()
          .map((identity) => ({ kind: 'seller', identity, generation: '0' })),
      ],
    );
    assert.deepEqual(
      (
        await pool.query(
          'SELECT kind, organization_id, personal_feed_owner_id FROM listing_sources WHERE id=$1',
          [source],
        )
      ).rows,
      [{ kind: 'direct', organization_id: null, personal_feed_owner_id: null }],
    );
    const identity = (
      await pool.query('SELECT public_id::text FROM users WHERE id=$1', [user])
    ).rows[0];
    assert.match(identity.public_id, /^[1-9][0-9]*$/);
    assert.equal(
      (
        await pool.query(
          'SELECT registration_approval_state FROM users WHERE id=$1',
          [user],
        )
      ).rows[0].registration_approval_state,
      'approved',
    );
    assert.deepEqual(
      (await pool.query('SELECT * FROM registration_approval_requests')).rows,
      [{ ...request, approved_by_email: false }],
    );
    assert.equal(
      (
        await pool.query(
          'SELECT registration_approval_state FROM users WHERE id=$1',
          [applicant],
        )
      ).rows[0].registration_approval_state,
      'pending',
    );
    assert.deepEqual(
      (
        await pool.query(
          'SELECT first_name,last_name,work_phone,work_email,office_id FROM memberships WHERE organization_id=$1 AND user_id=$2',
          [organization, user],
        )
      ).rows,
      [
        {
          first_name: null,
          last_name: null,
          work_phone: null,
          work_email: null,
          office_id: null,
        },
      ],
    );
    assert.equal(
      (
        await pool.query(
          'SELECT cabinet_name FROM professional_feed_definitions WHERE id=$1',
          [feed],
        )
      ).rows[0].cabinet_name,
      null,
    );
    await assert.rejects(
      pool.query(
        'UPDATE users SET registration_approval_state=$2 WHERE id=$1',
        [user, 'invalid'],
      ),
      /registration_approval_state_check/,
    );
    assert.equal(upgradedLedger[12].name, '013_region_search.sql');
    assert.equal(upgradedLedger[11].name, '012_search_queue_observability.sql');
    await migrate(pool);
    assert.deepEqual(
      (await pool.query('SELECT * FROM schema_migrations ORDER BY name')).rows,
      upgradedLedger,
    );
    assert.deepEqual(await snapshot(), before);
    assert.deepEqual(
      (
        await pool.query(
          'SELECT listing_id, recorded_views FROM listing_activity_totals ORDER BY listing_id',
        )
      ).rows,
      (
        await pool.query(
          "SELECT listing_id, count(*) AS recorded_views FROM analytics_events WHERE kind='view' GROUP BY listing_id ORDER BY listing_id",
        )
      ).rows,
    );
    assert.deepEqual(
      (
        await pool.query(
          'SELECT last_value::text, is_called FROM listing_policy_events_id_seq',
        )
      ).rows,
      [{ last_value: '1', is_called: false }],
    );
    assert.deepEqual(
      (await pool.query('SELECT singleton,enabled FROM prism_settings')).rows,
      [{ singleton: true, enabled: true }],
    );
    for (const table of emptyAdditiveTables) {
      assert.equal(
        (await pool.query(`SELECT count(*)::int AS count FROM ${quote(table)}`))
          .rows[0].count,
        0,
        `Additive table ${table} starts empty`,
      );
    }
    assert.deepEqual(
      (await pool.query('SELECT user_id,balance FROM bonus_promotion_balances'))
        .rows,
      [{ user_id: user, balance: 10000 }],
    );
    assert.deepEqual(
      (
        await pool.query(
          `SELECT subscription_enabled,subscription_generation,subscription_since,subscription_cursor,subscription_due_at
           FROM saved_searches WHERE id=$1`,
          [savedSearch],
        )
      ).rows,
      [
        {
          subscription_enabled: false,
          subscription_generation: 0,
          subscription_since: null,
          subscription_cursor: null,
          subscription_due_at: null,
        },
      ],
    );
    assert.deepEqual(
      (
        await pool.query(
          'SELECT last_value::text,is_called FROM saved_search_publication_dispatch_order',
        )
      ).rows,
      [{ last_value: '1', is_called: false }],
    );
    const profiles = (
      await pool.query<{
        id: string;
        agent_id: string;
        buyer_id: string;
        manual_name: string | null;
      }>('SELECT id,agent_id,buyer_id,manual_name FROM realtor_client_profiles')
    ).rows;
    assert.equal(profiles.length, 1);
    assert.deepEqual(profiles, [
      {
        id: profiles[0]!.id,
        agent_id: user,
        buyer_id: applicant,
        manual_name: null,
      },
    ]);
    assert.deepEqual(
      (
        await pool.query(
          'SELECT profile_id,listing_id,status,version FROM realtor_client_objects',
        )
      ).rows,
      [
        {
          profile_id: profiles[0]!.id,
          listing_id: listing,
          status: 'new',
          version: 1,
        },
      ],
    );
    assert.deepEqual(
      (
        await pool.query(
          'SELECT user_id,inquiry_cities FROM notification_preferences',
        )
      ).rows,
      [{ user_id: user, inquiry_cities: [] }],
    );
    assert.equal(
      (
        await pool.query(
          'SELECT 1 FROM sessions WHERE staff_totp_factor_id IS NOT NULL OR staff_assured_until IS NOT NULL LIMIT 1',
        )
      ).rowCount,
      0,
    );
    const upgradedAttributes = await attributes();
    const apartments = [
      'apartment',
      'room',
      'aparthotel',
      'new_build',
      'secondary',
    ];
    const houses = ['house', 'townhouse'];
    const land = [...houses, 'land'];
    const residential = [...apartments, ...houses];
    const expectedAttributes = attributesAt053.map((row) => {
      if (row.category_code === 'commercial') {
        if (row.code === 'commercial_property_type')
          return {
            ...row,
            options: [
              ...row.options,
              'Общепит',
              'Гостиница',
              'Стрит-ритейл',
              'Помещение в БЦ',
            ],
          };
        if (row.code === 'commercial_building_class')
          return { ...row, options: [...row.options, 'C+'] };
      }
      if (row.code === 'land_status' && land.includes(row.category_code)) {
        return {
          ...row,
          options: [
            ...new Set([
              ...row.options,
              'Фермерское хозяйство',
              'ДНП',
              'Земля промназначения',
            ]),
          ],
        };
      }
      if (
        row.category_code === 'commercial' &&
        row.code === 'commercial_finish'
      ) {
        return {
          ...row,
          options: [
            ...new Set([
              ...row.options,
              'Офисная отделка',
              'Требуется капитальный ремонт',
              'Требуется косметический ремонт',
            ]),
          ],
        };
      }
      return row;
    });
    const addAttributes = (
      categories: string[],
      fields: [code: string, name: string, kind: string, options?: string[]][],
    ) => {
      for (const category_code of categories) {
        for (const [code, name, kind, options = []] of fields) {
          expectedAttributes.push({
            category_code,
            code,
            name,
            kind,
            required: false,
            options,
          });
        }
      }
    };
    addAttributes(residential, [
      ['window_view', 'Вид из окон', 'string'],
      ['security', 'Охрана', 'boolean'],
      ['kitchen_furniture', 'Мебель на кухне', 'boolean'],
      ['room_furniture', 'Мебель в комнатах', 'boolean'],
      ['air_conditioning', 'Кондиционер', 'boolean'],
      ['dishwasher', 'Посудомоечная машина', 'boolean'],
    ]);
    const roomFields: [string, string, string][] = [
      ['room_details', 'Площади и планировка комнат', 'string'],
      ['living_area', 'Жилая площадь, м²', 'number'],
      ['kitchen_area', 'Площадь кухни, м²', 'number'],
    ];
    for (const field of roomFields) {
      addAttributes(
        residential.filter(
          (category) =>
            !expectedAttributes.some(
              (row) => row.category_code === category && row.code === field[0],
            ),
        ),
        [field],
      );
    }
    addAttributes(apartments, [
      ['intercom', 'Домофон', 'boolean'],
      ['concierge', 'Консьерж', 'boolean'],
      ['gated_territory', 'Закрытая территория', 'boolean'],
    ]);
    addAttributes(
      ['apartment', 'new_build', 'secondary'],
      [
        ['balcony_count', 'Балконы', 'number'],
        ['loggia_count', 'Лоджии', 'number'],
      ],
    );
    addAttributes(land, [
      ['electricity', 'Электричество', 'boolean'],
      ['gas_supply', 'Газ', 'boolean'],
      ['water_supply', 'Водоснабжение', 'boolean'],
      ['sewerage', 'Канализация', 'boolean'],
    ]);
    addAttributes(houses, [
      ['heating', 'Отопление', 'boolean'],
      ['garage_on_site', 'Гараж', 'boolean'],
      ['bathhouse', 'Баня', 'boolean'],
      ['swimming_pool', 'Бассейн', 'boolean'],
    ]);
    addAttributes(
      attributesAt053
        .filter((row) => row.code === 'metro')
        .map((row) => row.category_code),
      [
        ['metro_transit_minutes', 'До метро на транспорте, мин', 'number'],
        ['additional_metro', 'Дополнительная станция метро', 'string'],
        [
          'additional_metro_walk_minutes',
          'До дополнительной станции пешком, мин',
          'number',
        ],
        [
          'additional_metro_transit_minutes',
          'До дополнительной станции на транспорте, мин',
          'number',
        ],
      ],
    );
    addAttributes(
      ['apartment', 'secondary', 'new_build'],
      [
        ['metro_3', 'Третья станция метро или МЦД', 'string'],
        ['metro_3_walk_minutes', 'До третьей станции пешком, мин', 'number'],
        [
          'metro_3_transit_minutes',
          'До третьей станции на транспорте, мин',
          'number',
        ],
        ['metro_4', 'Четвёртая станция метро или МЦД', 'string'],
        ['metro_4_walk_minutes', 'До четвёртой станции пешком, мин', 'number'],
        [
          'metro_4_transit_minutes',
          'До четвёртой станции на транспорте, мин',
          'number',
        ],
      ],
    );
    addAttributes(
      ['room'],
      [
        ['rooms_in_apartment', 'Комнат в квартире', 'number'],
        ['rooms_for_rent', 'Комнат в аренду', 'number'],
        ['room_area', 'Площадь комнаты, м²', 'number'],
      ],
    );
    addAttributes(
      ['new_build'],
      [
        [
          'new_build_completion_status',
          'Статус сдачи',
          'enum',
          ['under_construction', 'completed'],
        ],
        ['new_build_completion_year', 'Плановый год сдачи', 'number'],
        ['new_build_completion_quarter', 'Плановый квартал сдачи', 'number'],
        [
          'new_build_finish',
          'Отделка новостройки',
          'enum',
          ['none', 'pre_fine', 'fine', 'fine_with_furniture'],
        ],
        [
          'new_build_sale_contract',
          'Вид договора',
          'enum',
          [
            'participation',
            'housing_cooperative',
            'assignment',
            'preliminary',
            'investment',
          ],
        ],
      ],
    );
    addAttributes(houses, [
      ['terrace', 'Терраса', 'boolean'],
      [
        'country_house_use',
        'Назначение дома',
        'enum',
        ['seasonal', 'permanent'],
      ],
      [
        'country_house_material',
        'Материал дома',
        'enum',
        [
          'brick',
          'wood',
          'monolithic',
          'panel',
          'frame',
          'aerated_concrete',
          'gas_silicate',
          'foam_concrete',
        ],
      ],
      [
        'country_heating_type',
        'Тип отопления',
        'enum',
        [
          'central_gas',
          'coal',
          'stove',
          'fireplace',
          'electric',
          'autonomous_gas',
          'diesel',
          'solid_fuel_boiler',
          'none',
        ],
      ],
      ['country_bedroom_count', 'Количество спален', 'number'],
      ['country_indoor_bathroom', 'Санузел в доме', 'boolean'],
    ]);
    addAttributes(land, [
      [
        'country_gas_source',
        'Газоснабжение',
        'enum',
        ['connected', 'connection_possible', 'gasholder', 'none'],
      ],
    ]);
    addAttributes(
      ['parking'],
      [
        [
          'parking_unit_type',
          'Тип объекта',
          'enum',
          ['garage', 'parking_space', 'box'],
        ],
        [
          'parking_facility_type',
          'Вид паркинга',
          'enum',
          ['ground', 'multilevel', 'underground'],
        ],
        [
          'parking_status',
          'Статус',
          'enum',
          ['owned', 'cooperative', 'negotiable'],
        ],
        ['electricity', 'Электричество', 'boolean'],
        ['water_supply', 'Водоснабжение', 'boolean'],
        ['heating', 'Отопление', 'boolean'],
        ['fire_suppression', 'Пожаротушение', 'boolean'],
      ],
    );
    addAttributes(
      ['commercial'],
      [
        [
          'commercial_building_use',
          'Назначение здания',
          'enum',
          [
            'business_center',
            'office_building',
            'administrative_building',
            'mixed_use',
            'flexible_use',
            'residential_building',
            'mansion',
            'warehouse',
            'shopping_center',
            'standalone',
            'street_retail',
          ],
        ],
        ['commercial_access', 'Доступ', 'enum', ['open', 'passes']],
        ['commercial_has_parking', 'Парковка на объекте', 'boolean'],
        ['furniture', 'Мебель', 'boolean'],
      ],
    );
    addAttributes(
      ['commercial'],
      Object.entries(commercialInfrastructureLabels).map(([code, name]) => [
        code,
        name,
        'boolean',
      ]),
    );
    const doorWidths = ['cm_65_69', 'cm_70_79', 'cm_80_plus'];
    addAttributes(
      ['apartment', 'secondary', 'new_build'],
      [
        [
          'accessible_building_entrance',
          'Безбарьерный вход в подъезд',
          'boolean',
        ],
        ['accessible_unit_entrance', 'Безбарьерный вход в квартиру', 'boolean'],
        ['accessible_elevator_90cm', 'Лифт с проёмом от 90 см', 'boolean'],
        ['accessibility_lift_platform', 'Подъёмная платформа', 'boolean'],
        ['entrance_door_width', 'Ширина входной двери', 'enum', doorWidths],
        [
          'bathroom_door_width',
          'Ширина двери в санузел',
          'enum',
          ['cm_62_64', ...doorWidths],
        ],
        [
          'interior_door_width',
          'Ширина межкомнатных дверей',
          'enum',
          ['cm_62_64', ...doorWidths],
        ],
      ],
    );
    addAttributes(
      residential.filter((category) => category !== 'room'),
      [['bathroom_area', 'Площадь санузлов, м²', 'number']],
    );
    addAttributes(
      ['land'],
      [
        [
          'land_category',
          'Категория земли',
          'enum',
          [
            'settlement',
            'agricultural',
            'industrial',
            'protected',
            'forest',
            'water',
            'reserve',
          ],
        ],
        [
          'land_access',
          'Подъезд к участку',
          'enum',
          ['asphalt', 'gravel', 'dirt', 'none'],
        ],
        [
          'land_shape',
          'Форма участка',
          'enum',
          ['rectangular', 'square', 'irregular', 'other'],
        ],
        ['bathhouse', 'Баня', 'boolean'],
        ['swimming_pool', 'Бассейн', 'boolean'],
        ['terrace', 'Терраса', 'boolean'],
        ['security', 'Охрана', 'boolean'],
      ],
    );
    addAttributes(land, [
      ['barbecue', 'Мангал', 'boolean'],
      ['gazebo', 'Беседка', 'boolean'],
      ['fence', 'Забор', 'boolean'],
    ]);
    addAttributes(
      ['parking'],
      [
        ['security', 'Охрана', 'boolean'],
        ['ventilation', 'Вентиляция', 'boolean'],
      ],
    );
    addAttributes(
      ['commercial'],
      [
        ['commercial_center_name', 'Название центра', 'string'],
        [
          'commercial_wall_material',
          'Материал стен',
          'enum',
          [
            'Кирпич',
            'Монолит',
            'Монолит-кирпич',
            'Панели',
            'Блоки',
            'Металл',
            'Дерево',
            'Сэндвич-панели',
            'Другой',
          ],
        ],
        ['commercial_workplaces', 'Рабочих мест', 'number'],
        ['commercial_room_count', 'Помещений', 'number'],
        ['commercial_legal_address', 'Юридический адрес', 'boolean'],
        ['commercial_power_kw', 'Электрическая мощность, кВт', 'number'],
        ['commercial_showcase', 'Витринные окна', 'boolean'],
        ['commercial_front_line', 'Первая линия', 'boolean'],
        ['commercial_water_points', 'Мокрых точек', 'number'],
        ['commercial_loading', 'Зона погрузки', 'boolean'],
        ['commercial_hotel_rooms', 'Номеров в гостинице', 'number'],
        ['commercial_ventilation', 'Вентиляция и вытяжка', 'boolean'],
        ['commercial_equipped', 'Оборудование в комплекте', 'boolean'],
        ['commercial_tenants', 'Есть действующие арендаторы', 'boolean'],
        ['commercial_business_kind', 'Вид бизнеса', 'string'],
        ['commercial_business_assets', 'Что входит в сделку', 'string'],
        ['land_area', 'Площадь участка, м²', 'number'],
      ],
    );
    addAttributes(
      ['parking'],
      [
        ['parking_inspection_pit', 'Смотровая яма', 'boolean'],
        ['parking_pass', 'Въезд по пропуску', 'boolean'],
      ],
    );
    for (const row of expectedAttributes.filter(
      (item) =>
        item.category_code === 'land' &&
        [
          'land_category',
          'land_status',
          'land_access',
          'land_shape',
          'electricity',
          'water_supply',
          'sewerage',
          'gas_supply',
        ].includes(item.code),
    ))
      if (
        !expectedAttributes.some(
          (item) =>
            item.code === row.code && item.category_code === 'commercial',
        )
      )
        expectedAttributes.push({
          ...row,
          category_code: 'commercial',
          required: false,
        });
    addAttributes(
      ['apartment'],
      [
        ['ramp', 'Пандус', 'boolean'],
        ['garbage_chute', 'Мусоропровод', 'boolean'],
        ['barrier', 'Шлагбаум', 'boolean'],
        ['car_free_yard', 'Двор без машин', 'boolean'],
        ['bathtub', 'Ванна', 'boolean'],
        ['shower', 'Душевая кабина', 'boolean'],
        ['landline', 'Стационарный телефон', 'boolean'],
        [
          'apartment_layout',
          'Планировка квартиры',
          'enum',
          ['Изолированная', 'Смежная', 'Смешанная', 'Свободная'],
        ],
      ],
    );
    addAttributes(
      ['house', 'townhouse', 'land'],
      [
        [
          'water_source',
          'Источник воды',
          'enum',
          ['Центральная', 'Скважина', 'Колодец'],
        ],
        [
          'sewerage_type',
          'Тип канализации',
          'enum',
          ['Центральная', 'Септик', 'Выгребная яма'],
        ],
      ],
    );
    assert.equal(
      (
        await pool.query(
          'SELECT count(*)::int AS n FROM media WHERE num_nonnulls(upload_batch_id, upload_batch_at, upload_batch_position) > 0',
        )
      ).rows[0].n,
      0,
    );
    const keyed = (rows: typeof upgradedAttributes) =>
      new Map(rows.map((row) => [row.category_code + '.' + row.code, row]));
    assert.deepEqual(keyed(upgradedAttributes), keyed(expectedAttributes));
    for (const field of baselineAttributes) {
      const expected = { ...field };
      if (
        field.code === 'kitchen_area' &&
        ['apartment', 'aparthotel', 'new_build', 'secondary'].includes(
          field.category_code,
        )
      )
        expected.required = true;
      if (field.code === 'area') {
        if (field.category_code === 'land')
          expected.name = 'Площадь участка, м²';
        if (['house', 'townhouse'].includes(field.category_code))
          expected.name = 'Площадь дома, м²';
      }
      assert.deepEqual(
        upgradedAttributes.find(
          (candidate) =>
            candidate.category_code === field.category_code &&
            candidate.code === field.code,
        ),
        expected,
        `Preserved attribute ${field.category_code}.${field.code}`,
      );
    }
    const preserved = (
      await pool.query(
        'SELECT id::text,read_at,ticket_id,listing_id,subscription_version,listing_version,dedupe_key,payload FROM notifications WHERE user_id=$1 ORDER BY id',
        [user],
      )
    ).rows;
    assert.deepEqual(
      preserved.map(({ id, read_at }) => ({ id, read_at })),
      oldMessages,
    );
    assert.deepEqual(
      (
        await pool.query(
          'SELECT body,recipient_read_at IS NULL AS unread FROM inquiry_messages WHERE thread_id=$1 ORDER BY created_at DESC',
          [thread],
        )
      ).rows,
      [
        { body: 'Previously unread', unread: true },
        { body: 'Previously read', unread: false },
        { body: 'No legacy notification', unread: false },
      ],
    );
    for (const row of preserved)
      for (const field of [
        'ticket_id',
        'listing_id',
        'subscription_version',
        'listing_version',
        'dedupe_key',
        'payload',
      ])
        assert.equal(row[field], null);
    await assert.rejects(
      pool.query(
        "INSERT INTO notifications(user_id,kind) VALUES($1,'message')",
        [user],
      ),
      /notifications_shape_check/,
    );
    await assert.rejects(
      pool.query(
        "INSERT INTO notifications(user_id,kind,listing_id,listing_version,subscription_version,dedupe_key,payload) VALUES($1,'subscription.listing.availability',$2,1,NULL,'invalid','{}')",
        [user, listing],
      ),
      /notifications_shape_check/,
    );
    const otherUser = randomUUID();
    await pool.query(
      "INSERT INTO users(id,email,password_hash,display_name,role) VALUES($1,$2,'fixture-only','Other upgrade','buyer')",
      [otherUser, `${otherUser}@example.test`],
    );
    const subscriptionInsert =
      'INSERT INTO notifications(user_id,kind,listing_id,listing_version,subscription_version,dedupe_key,payload) VALUES($1,$2,$3,$4,$5,$6,$7)';
    const neutral = {
      listingId: listing,
      listingVersion: 1,
      subscriptionVersion: 1,
      event: { kind: 'availability', available: false },
    };
    const args = [
      user,
      'subscription.listing.availability',
      listing,
      1,
      1,
      'upgrade-event',
      neutral,
    ];
    await pool.query(subscriptionInsert, args);
    await assert.rejects(
      pool.query(subscriptionInsert, args),
      /notifications_subscription_dedupe/,
    );
    await pool.query(subscriptionInsert, [otherUser, ...args.slice(1)]);
    await pool.query(subscriptionInsert, [
      ...args.slice(0, 5),
      'another-upgrade-event',
      neutral,
    ]);
    for (const invalid of [
      [user, 'subscription.listing.unknown', listing, 1, 1, 'unknown', neutral],
      [
        user,
        'subscription.listing.availability',
        listing,
        null,
        1,
        'null',
        neutral,
      ],
      [
        user,
        'subscription.listing.availability',
        listing,
        0,
        1,
        'zero',
        neutral,
      ],
    ])
      await assert.rejects(
        pool.query(subscriptionInsert, invalid),
        /notifications_shape_check/,
      );
    await assert.rejects(
      pool.query(
        "INSERT INTO notifications(user_id,thread_id,kind,listing_id) VALUES($1,$2,'message',$3)",
        [user, thread, listing],
      ),
      /notifications_shape_check/,
    );
    const nextNotification = (
      await pool.query(
        "INSERT INTO notifications(user_id,thread_id,kind) VALUES($1,$2,'message') RETURNING id::text",
        [user, thread],
      )
    ).rows[0];
    assert.ok(BigInt(nextNotification.id) > BigInt(oldMessages.at(-1)!.id));

    assert.deepEqual(
      (
        await pool.query('SELECT * FROM schema_migrations ORDER BY name')
      ).rows.slice(0, 11),
      ledger,
    );
    const legacyAddress = await pool.query(
      'SELECT region_code, coordinates_unconfirmed FROM addresses WHERE id=$1',
      [address],
    );
    assert.deepEqual(legacyAddress.rows, [
      { region_code: null, coordinates_unconfirmed: false },
    ]);
    // Exercise the generated flag separately from the unchanged historical facts.
    const location = await pool.connect();
    try {
      await location.query('BEGIN');
      const cleared = await location.query(
        'UPDATE addresses SET point=NULL WHERE id=$1 RETURNING coordinates_unconfirmed',
        [address],
      );
      assert.deepEqual(cleared.rows, [{ coordinates_unconfirmed: true }]);
      const restored = await location.query(
        'UPDATE addresses SET point=ST_SetSRID(ST_MakePoint(37.6,55.7),4326) WHERE id=$1 RETURNING coordinates_unconfirmed',
        [address],
      );
      assert.deepEqual(restored.rows, [{ coordinates_unconfirmed: false }]);
    } finally {
      try {
        await location.query('ROLLBACK');
      } finally {
        location.release();
      }
    }
    assert.equal(
      (
        await pool.query(
          'SELECT region_code FROM public_search_listings WHERE id=$1',
          [listing],
        )
      ).rows[0].region_code,
      null,
    );
    const queue = (
      await pool.query(
        'SELECT enqueued_at=updated_at AS preserved FROM search_jobs WHERE listing_id=$1',
        [listing],
      )
    ).rows[0];
    assert.equal(queue.preserved, true);
    const revisionBefore = (
      await pool.query(
        'SELECT revision::text FROM search_jobs WHERE listing_id=$1',
        [listing],
      )
    ).rows[0].revision;
    await pool.query('UPDATE addresses SET region_code=$2 WHERE id=$1', [
      address,
      'moscow',
    ]);
    assert.equal(
      (
        await pool.query(
          'SELECT region_code FROM public_search_listings WHERE id=$1',
          [listing],
        )
      ).rows[0].region_code,
      'moscow',
    );
    const revisionAfter = (
      await pool.query(
        'SELECT revision::text FROM search_jobs WHERE listing_id=$1',
        [listing],
      )
    ).rows[0].revision;
    assert.ok(BigInt(revisionAfter) > BigInt(revisionBefore));
    await assert.rejects(
      pool.query('UPDATE addresses SET region_code=$2 WHERE id=$1', [
        address,
        '../moscow',
      ]),
    );
    await assert.rejects(pool.query('UPDATE audit_events SET action=action'));
    await assert.rejects(pool.query('DELETE FROM audit_events'));
    await assert.rejects(
      pool.query('UPDATE listing_history SET event=event'),
      /History is append-only/,
    );
    await assert.rejects(
      pool.query('DELETE FROM listing_history'),
      /History is append-only/,
    );
    const next = (
      await pool.query(
        "INSERT INTO audit_events(actor_id,action,entity_type,entity_id) VALUES($1,'rc.after-upgrade','listing',$2) RETURNING id",
        [user, listing],
      )
    ).rows[0];
    assert.ok(BigInt(next.id) > 1n);

    const approve = async () =>
      (
        await pool.query(
          'SELECT approve_registration_by_email($1) AS changed',
          [applicant],
        )
      ).rows[0].changed;
    assert.equal(await approve(), true);
    assert.equal(await approve(), false);
    const decided = (
      await pool.query(
        'SELECT * FROM registration_approval_requests WHERE id=$1',
        [request.id],
      )
    ).rows[0];
    assert.ok(decided.resolved_at instanceof Date);
    assert.deepEqual(decided, {
      ...request,
      state: 'approved',
      approved_by_email: true,
      resolved_at: decided.resolved_at,
    });
    assert.equal(
      (
        await pool.query(
          'SELECT registration_approval_state FROM users WHERE id=$1',
          [applicant],
        )
      ).rows[0].registration_approval_state,
      'approved',
    );
    assert.equal(
      (
        await pool.query(
          'SELECT 1 FROM registration_document_acceptances WHERE user_id=$1',
          [applicant],
        )
      ).rowCount,
      0,
    );
    assert.deepEqual(
      (
        await pool.query(
          "SELECT actor_id,data FROM audit_events WHERE action='auth.registration.approved_by_email' AND entity_id=$1",
          [applicant],
        )
      ).rows,
      [{ actor_id: null, data: { requestId: request.id } }],
    );
  } finally {
    await pool.end();
  }
});
