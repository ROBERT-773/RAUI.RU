import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile, readdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { createServer } from 'node:net';
import { readdirSync, readlinkSync, readFileSync } from 'node:fs';

// Exact immutable migration set in this source revision; update only when a new
// migration is added. A truncated manifest must not bless an incomplete image.
export const migrationNames = [
  '001_core.sql',
  '002_search_product.sql',
  '003_commerce.sql',
  '004_commerce_reconciliation.sql',
  '005_professional_integrations.sql',
  '006_professional_workflows.sql',
  '007_partner_clients.sql',
  '008_professional_operations.sql',
  '009_ai_trust_analytics.sql',
  '010_analytics_identity_and_trust_geo.sql',
  '011_ai_reported_cost.sql',
  '012_search_queue_observability.sql',
  '013_region_search.sql',
  '014_user_public_id.sql',
  '015_staff_permissions.sql',
  '016_registration_approval.sql',
  '017_phone_otp.sql',
  '018_listing_subscriptions.sql',
  '019_listing_subscription_inbox.sql',
  '020_listing_subscription_daily.sql',
  '021_subscription_visibility_revisions.sql',
  '022_legacy_housing_filters.sql',
  '023_rental_search_terms.sql',
  '024_commercial_property_type.sql',
  '025_commercial_search_attributes.sql',
  '026_rental_utilities_search.sql',
  '027_short_rental_guest_capacity.sql',
  '028_short_rental_availability.sql',
  '029_public_professional_profiles.sql',
  '030_required_kitchen_area.sql',
  '031_countryside_listing_fields.sql',
  '032_required_commercial_type.sql',
  '033_commercial_automatic_gates.sql',
  '034_staff_totp.sql',
  '035_phone_sign_in.sql',
  '036_phone_sign_in_enrollment.sql',
  '037_personal_xml_sources.sql',
  '038_trusted_xml_publication.sql',
  '039_listing_form_drafts.sql',
  '040_seller_contact_settings.sql',
  '041_portal_feedback.sql',
  '042_professional_profile_image.sql',
  '043_email_sign_in.sql',
  '044_session_password_change.sql',
  '045_launch_interest.sql',
  '046_support_tickets.sql',
  '047_early_participants.sql',
  '048_organization_invitations.sql',
  '049_listing_publication_term.sql',
  '050_cabinet_listing_removal.sql',
  '051_professional_directory.sql',
  '052_public_listing_events.sql',
  '053_professional_reviews.sql',
  '054_automatic_email_registration.sql',
  '055_agency_offices.sql',
  '056_listing_building_features.sql',
  '057_support_ticket_notifications.sql',
  '058_professional_feed_link_drafts.sql',
  '059_registration_document_acceptances.sql',
  '060_legacy_registration_accounts.sql',
  '061_community_registration_count.sql',
  '062_professional_about.sql',
  '063_contact_mode_default.sql',
  '064_optional_contact_phone_verification.sql',
  '065_agency_website.sql',
  '066_listing_manual_photo_order.sql',
  '067_realtor_clients.sql',
  '068_registration_email_change.sql',
  '069_inquiry_notification_cities.sql',
  '070_account_wallet_packages.sql',
  '071_listing_email_contact.sql',
  '072_support_ticket_author.sql',
  '073_staff_sign_in.sql',
  '074_admin_visitor_first_seen.sql',
  '075_listing_property_amenities.sql',
  '076_listing_photo_rotation.sql',
  '077_manual_submission_auto_review.sql',
  '078_private_listing_notes.sql',
  '079_listing_complaint_reviews.sql',
  '080_listing_metro_routes.sql',
  '081_listing_favorite_count.sql',
  '082_rental_amenities.sql',
  '083_saved_search_email.sql',
  '084_listing_active_edits.sql',
  '085_active_edit_media.sql',
  '086_listing_room_details.sql',
  '087_listing_balcony_counts.sql',
  '088_inquiry_message_reports.sql',
  '089_listing_project_search.sql',
  '090_index_countryside_land_area.sql',
  '091_listing_additional_metro.sql',
  '092_bonus_promotion_credits.sql',
  '093_newsletter_consents.sql',
  '094_registration_processing_consents.sql',
  '095_listing_photo_scenes.sql',
  '096_search_public_photos.sql',
  '097_listing_media_retirement.sql',
  '098_inquiry_message_reads.sql',
  '099_unread_notification_page.sql',
  '100_realtor_client_selections.sql',
  '101_realtor_client_notes.sql',
  '102_account_notebook_notes.sql',
  '103_support_reply_notifications.sql',
  '104_professional_review_responses.sql',
  '105_professional_profile_name.sql',
  '106_professional_rating_without_text.sql',
  '107_professional_certificate_documents.sql',
  '108_professional_agent_experience.sql',
  '109_listing_activity_totals.sql',
  '110_room_offer_attributes.sql',
  '111_building_completion_status.sql',
  '112_new_build_search_facts.sql',
  '113_country_house_search_attributes.sql',
  '114_index_house_offer.sql',
  '115_new_build_sale_contract.sql',
  '116_country_property_details.sql',
  '117_parking_search_attributes.sql',
  '118_commercial_office_attributes.sql',
  '119_apartment_accessibility.sql',
  '120_commercial_infrastructure.sql',
  '121_index_additional_search_attributes.sql',
  '122_organization_email_invitations.sql',
  '123_professional_name_privacy.sql',
  '124_social_sign_in.sql',
  '125_password_recovery_codes.sql',
  '126_phone_otp_ip_limit.sql',
  '127_shared_sms_proof_limits.sql',
  '128_email_invitation_onboarding.sql',
  '129_notificore_sms_outbox.sql',
  '130_registration_listing_rules.sql',
  '131_session_login_details.sql',
  '132_listing_content_policy.sql',
  '133_staff_review_scopes.sql',
  '134_listing_bathroom_area.sql',
  '135_land_and_parking_attributes.sql',
  '136_listing_scenarios.sql',
  '137_manual_listing_details.sql',
  '138_prism.sql',
  '141_optional_listing_point.sql',
  '142_listing_availability.sql',
  '143_listing_photo_upload_order.sql',
  '144_draft_photo_refusals.sql',
  '145_country_utility_details.sql',
];
export async function verifyMigrationPackage(root) {
  const directory = resolve(root, 'apps/api/migrations');
  assert.deepEqual(
    (await readdir(directory)).filter((name) => name.endsWith('.sql')).sort(),
    migrationNames,
    'Complete migration SQL package required',
  );
  const rows = (await readFile(resolve(root, 'migration-sha256.txt'), 'utf8'))
    .trim()
    .split('\n');
  const digests = [];
  const files = [];
  for (const row of rows) {
    const match = row.match(
      /^([a-f0-9]{64})\s+(apps\/api\/migrations\/\d+_[a-z0-9_]+\.sql)$/,
    );
    assert.ok(match, 'Invalid migration checksum manifest');
    const [, hash, file] = match;
    digests.push(file.slice('apps/api/migrations/'.length) + '|' + hash);
    files.push(file.replace('apps/api/migrations/', ''));
    assert.equal(
      createHash('sha256')
        .update(await readFile(resolve(root, file)))
        .digest('hex'),
      hash,
      'Migration checksum mismatch',
    );
  }
  assert.deepEqual(
    files.sort(),
    migrationNames,
    'Complete nonduplicate migration checksum manifest required',
  );
  assert.equal(
    createHash('sha256').update(digests.sort().join('\n')).digest('hex'),
    'd8b661b4d332fca30df1812ed5cf25a2d0056cffba96124354091de679e53c04',
    'Migration set must match the reviewed source revision',
  );
}
export async function assertLocalPortsFree(ports) {
  const reserved = [];
  try {
    for (const port of ports) {
      const server = createServer();
      await new Promise((done, reject) => {
        server.once('error', reject);
        server.listen(port, '127.0.0.1', done);
      });
      reserved.push(server);
    }
  } catch {
    throw Error(
      'Local runtime ports unavailable; do not start fixtures against existing services',
    );
  } finally {
    await Promise.all(
      reserved.map((server) => new Promise((done) => server.close(done))),
    );
  }
}
export async function cleanupRuntimeResources(actions) {
  const failures = [];
  for (const [name, action] of actions) {
    try {
      await action();
    } catch {
      failures.push(name);
    }
  }
  if (failures.length)
    throw Error(`Runtime cleanup failed: ${failures.join(', ')}`);
}

export function ownsListeningPort(port, pid = 1) {
  try {
    const inodes = new Set(
      readdirSync(`/proc/${pid}/fd`).flatMap((name) => {
        try {
          return [
            readlinkSync(`/proc/${pid}/fd/${name}`).match(
              /^socket:\[(\d+)\]$/,
            )?.[1],
          ];
        } catch {
          return [];
        }
      }),
    );
    return readFileSync('/proc/net/tcp', 'utf8')
      .split('\n')
      .slice(1)
      .map((row) => row.trim().split(/\s+/))
      .some(
        (row) =>
          row[3] === '0A' &&
          parseInt(row[1]?.split(':')[1], 16) === port &&
          inodes.has(row[9]),
      );
  } catch {
    return false;
  }
}
