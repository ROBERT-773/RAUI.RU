import {
  listingSubscriptionSchema,
  listingSubscriptionDisableSchema,
} from '../modules/product/subscription-contract';
import { savedSearchSubscriptionInput } from '../modules/product/saved-search-delivery';
import { moderationFinding } from '../modules/admin/moderation-findings';
import { longRentDurationSchema } from './long-rent-duration';
import { commercialLeaseTypeOpenApi } from './commercial-lease-type';
import {
  commercialRentalProperties,
  rentalPaymentProperties,
  shortRentTimeProperties,
} from './manual-listing';
import { roomAttributesOpenApi } from './room-attributes';
import { publicNewBuildFactsSchema } from './new-build-facts';
import { aiRequest, flagRequest } from '../modules/ai/contracts';
import { trustDecision, duplicateDecision } from '../modules/trust/trust';
import {
  professionalService,
  professionalSpecialization,
  professionalAgencyProfileInput,
  professionalExperienceYears,
  professionalNameParts,
  professionalProfileInput,
  professionalProfileVersion,
  professionalPublicationInput,
} from '../modules/professional/directory';
import {
  certificateDocument,
  professionalCertificateInput,
  professionalCertificateVisibility,
} from '../modules/professional/certificate-files';
import {
  professionalAppealDecision,
  professionalOwnerAppeal,
  professionalOwnerReply,
  professionalReviewInput,
  professionalReviewDecision,
} from '../modules/professional/reviews';
import { launchInterestInput } from '../modules/product/launch-interest-contract';
import { inquiryPreferenceChanges } from '../modules/product/inquiry-preferences';
import { walletResponse } from '../modules/commerce/account-wallet';
import {
  emailInvitationInput,
  emailInvitationList,
  emailInvitationPreview,
  emailInvitationRegistration,
  emailInvitationStatus,
  emailInvitationToken,
  emailInvitationValidation,
} from '../modules/organizations/email-invitations';
import {
  bonusActivationResponse,
  bonusConflictResponse,
  bonusCreditsResponse,
  bonusPromotionInput,
  bonusTariffsResponse,
} from '../modules/commerce/bonus-promotion';
import {
  analyticsEvent,
  firstVisitInput,
} from '../modules/analytics/analytics';
import {
  apartmentPriceInput,
  apartmentPriceResponse,
} from '../modules/analytics/apartment-prices';
import {
  emailSignInRequestSchema,
  emailSignInConfirmSchema,
  emailSignInRequestResultSchema,
} from '../modules/auth/email-sign-in';
import {
  emailVerificationProof,
  emailVerificationRequest,
} from '../modules/auth/email-verification';
import {
  phoneSignInConfirmSchema,
  phoneSignInDeliverySchema,
  phoneSignInRequestSchema,
} from '../modules/auth/phone-sign-in';
import { staffLoginConfirmSchema } from '../modules/auth/staff-sign-in';
import {
  recoveryCodeConfirmation,
  recoveryCodePassword,
  recoveryCodeRequest,
} from '../modules/auth/password-recovery';
import {
  socialLinkInput,
  socialRegistrationInput,
} from '../modules/auth/social-sign-in';
import { socialProviderNames } from '../modules/auth/social-sign-in-providers';
import {
  feedInput,
  feedLinkInput,
  feedDraftInput,
  feedProvider,
  feedConfig,
  importInput,
} from '../modules/professional/contracts';
import {
  orderInput,
  placementInput,
  campaignInput,
  promotionInput,
  advertisingEventInput,
} from '../modules/commerce/commerce';
import { comparisonResponse } from '../modules/professional/feed-run-comparison';
import { featureInput } from '../modules/commerce/features';
import {
  searchSchema,
  searchWithoutCursorSchema,
} from '../modules/search/contracts';
import { districtLookupItem } from '../modules/search/geography';
import { geoLayersInput, geoLayersResponse } from '../modules/geo/layers';
import { z } from 'zod';
import {
  registrationProcessingConsentResponse,
  sessionAcceptanceSchema,
} from '../modules/auth/registration-acceptance';
import {
  newsletterConsentInput,
  newsletterConsentResponse,
} from '../modules/auth/newsletter-consent';
import type {
  OpenAPIObject,
  SchemaObject,
  ParameterObject,
  ReferenceObject,
} from '@nestjs/swagger';
import {
  emailChangeSchema,
  pendingEmailActionSchema,
  emailChangeConfirmSchema,
} from '../modules/auth/email-change';
import {
  registerSchema,
  changePasswordSchema,
  changeAccountRoleSchema,
  registerWithPhoneSchema,
  phoneSignInEnrollmentSchema,
  loginSchema,
  staffPasswordSchema,
  passwordSchema,
} from '../modules/auth/auth';
import {
  activeEditUploadSchema,
  mediaKindInput,
  photoRotationInput,
  draftUploadSchema,
} from '../modules/media/media';
import { photoOrderInput } from '../modules/media/photo-order';
import { photoScenes } from '../modules/media/photo-scene';
import {
  createSchema,
  propertyAttributesSchema,
} from '../modules/properties/properties';
import {
  buildingCompletionFields,
  buildingCompletionResponse,
  buildingCompletionUpdate,
} from '../modules/properties/structures';
import {
  activeEditFields,
  activeEditReference,
  activeListingEditSchema,
  createListingSchema,
  patchListingSchema,
  fields,
  contentCheckSchema,
  transitions,
} from '../modules/listings/listings';
import { listingExternalMedia } from '../modules/listings/external-media';
import {
  savedListingForm,
  draftPage,
  removeListingForm,
  saveListingForm,
} from '../modules/listings/form-drafts';
import { listingDraftLimit } from '../modules/listings/draft-limit';
import {
  addressSchema,
  publishedEditAddressSchema,
  reverseAddressInput,
  reverseAddressResponse,
} from '../modules/geo/geo';
import {
  stationRoutesInput,
  stationRoutesResponse,
  travelTimeSchema,
  travelAreaResponseSchema,
  travelCoverageSchema,
} from '../modules/geo/travel-time';
import { moderatorScopes, staffPermissionChange, uuid } from './security';
import {
  contactModeSchema,
  contactSettingsPatchSchema,
  contactPhoneRequestSchema,
  contactPhoneVerifySchema,
  contactSettingsSchema,
  contactPhoneRequestResultSchema,
} from '../modules/auth/contact-settings';
import { listingContactSelectionSchema } from '../modules/listings/contact-settings';
import {
  ticketInput,
  ticketTopics,
  ticketReceipt,
  ticketAnswer,
} from '../modules/product/support';
import { feedbackInput } from '../modules/product/feedback';
import {
  messageReportDecision,
  reportMessageInput,
} from '../modules/product/message-reports';
import { claimInput } from '../modules/product/early-participant';
import { professionalImageInput } from '../modules/professional/profile-image';
import {
  adminDirectorySearchSchema,
  adminListingDirectorySearchSchema,
  adminListingSearchResultSchema,
  adminUserSearchResultSchema,
} from '../modules/admin/directory-search';
import { adminPasswordResetInput } from '../modules/auth/admin-password-reset';
import {
  staffTotpCodeInput,
  staffTotpEnrollmentInput,
} from '../modules/auth/staff-totp-controller';
const object = (shape: z.ZodRawShape) => z.object(shape).strict();
const supportTicketStatus = z.strictObject({
  id: uuid,
  topic: ticketTopics,
  message: z.string(),
  listingId: uuid.nullable(),
  createdAt: z.iso.datetime(),
  reply: z.string().nullable(),
  repliedAt: z.iso.datetime().nullable(),
});
const adminSupportTicket = supportTicketStatus.extend({
  author: object({
    displayName: z.string(),
    role: z.enum(['buyer', 'owner', 'agent', 'agency', 'developer', 'admin']),
  }).nullable(),
});
const deskSupportTicket = adminSupportTicket.extend({
  listing: object({
    title: z.string(),
    price: z.number().nullable(),
    dealType: z.enum(['sale', 'long_rent', 'short_rent']),
    address: z.string(),
    author: z.string(),
    photoId: uuid.nullable(),
  })
    .nullable()
    .optional(),
});
const version = z.number().int().positive();
const metricCount = z.number().int().nonnegative();
const dayCounts = object({ yesterday: metricCount, previous: metricCount });
const todayCounts = object({
  today: metricCount,
  previousToSameTime: metricCount,
});
const overviewResponse = object({
  asOf: z.iso.datetime(),
  yesterday: z.iso.date(),
  previous: z.iso.date(),
  moderation: object({
    listings: metricCount,
    reviews: metricCount,
  }).nullable(),
  registrationsPending: metricCount.nullable(),
  administration: object({
    sections: z.array(
      object({
        category: z.string(),
        categoryCode: z.string(),
        sale: metricCount,
        longRent: metricCount,
        shortRent: metricCount,
        published: metricCount,
      }),
    ),
    newAccounts: todayCounts,
    newListings: todayCounts,
    newBrowsers: object({
      today: metricCount,
      previousToSameTime: metricCount.nullable(),
      since: z.iso.datetime(),
    }),
    visitors: z.union([
      object({ status: z.literal('available'), counts: dayCounts }),
      object({ status: z.enum(['unconfigured', 'unavailable']) }),
    ]),
    unansweredSupport: metricCount,
    unreadSupport: metricCount,
    notificationsWaiting: metricCount,
    notificationsFailed: metricCount,
    sms: object({
      gateway: z.enum(['available', 'disabled', 'unconfigured']),
      accepted: metricCount,
      unavailable: metricCount,
      unknown: metricCount,
      pending: metricCount,
    }),
  }).nullable(),
});
const directoryAttributes = {
  services: z.array(professionalService),
  specializations: z.array(professionalSpecialization),
  districts: z.array(object({ regionCode: z.string(), name: z.string() })),
  publicInn: z.string().nullable(),
  websiteUrl: z.string().nullable(),
};
const reputation = {
  rating: z.number().min(1).max(5).nullable(),
  reviewCount: z
    .number()
    .int()
    .nonnegative()
    .describe('Approved ratings, including ratings without text.'),
  writtenReviewCount: z
    .number()
    .int()
    .nonnegative()
    .describe('Approved ratings with a written review.'),
};
const publicReputation = {
  ...reputation,
  rating: reputation.rating.describe(
    'Average approved rating, or null when the profile hides its rating.',
  ),
  reviewCount: reputation.reviewCount.describe(
    'Approved ratings, or only written reviews when the profile hides its rating.',
  ),
};
const reviewRow = {
  id: uuid,
  rating: z.number().int().min(1).max(5),
  text: z.string(),
  authorName: z.string(),
  createdAt: z.string(),
};
const publicReviewReply = object({
  text: z.string(),
  createdAt: z.iso.datetime({ offset: true }),
});
const ownerReviewRow = {
  ...reviewRow,
  ownerReply: publicReviewReply.extend({ version }).nullable(),
  appeal: object({
    state: z.enum(['pending', 'dismissed', 'removed']),
    reason: z.string(),
    explanation: z.string().nullable(),
    createdAt: z.iso.datetime({ offset: true }),
    decidedAt: z.iso.datetime({ offset: true }).nullable(),
  }).nullable(),
};
const reviewPageParameter: ParameterObject = {
  name: 'page',
  in: 'query',
  schema: { type: 'integer', minimum: 1, maximum: 999999999, default: 1 },
};
const feedDraftSummary = object({
  provider: feedProvider,
  host: z.string(),
  revision: uuid,
  name: z.string().nullable(),
});
const linkSummary = object({
  id: uuid,
  name: z.string().nullable().optional(),
  provider: feedProvider,
  host: z.string(),
  active: z.boolean(),
  trusted: z.boolean(),
  lastApplyRunId: uuid.nullable(),
  nextRunAt: z.iso.datetime().nullable(),
  lastSuccessAt: z.iso.datetime().nullable(),
});
const linkRun = object({
  id: uuid,
  status: z.enum(['running', 'succeeded', 'quarantined', 'failed']),
  stats: z.object({
    stage: z.string().optional(),
    total: z.number().optional(),
    valid: z.number().optional(),
    quarantined: z.number().optional(),
    created: z.number().optional(),
    updated: z.number().optional(),
    unchanged: z.number().optional(),
  }),
  error: z
    .string()
    .nullable()
    .describe(
      'Safe failure code. feed_provider_mismatch_<provider> identifies the detected format (generic for unmapped XML); feed_host_not_approved requires administrator approval. snapshot_unavailable means a partial run from an older worker must be replaced by a new check.',
    ),
});
const linkItem = object({
  external_reference: z.string(),
  duplicate_reference: z.string().nullable(),
  property_id: uuid.nullable(),
  listing_id: uuid.nullable(),
  status: z.string(),
  publication_result: z.enum(['created', 'updated', 'unchanged']).nullable(),
  errors: z.array(
    z.object({
      code: z.string(),
      message: z.string(),
      field: z.string().optional(),
    }),
  ),
});
const feedReads: Record<string, z.ZodType> = {};
const adminFeedRow = object({
  id: uuid,
  name: z.string(),
  organization_id: uuid.nullable(),
  ownerName: z.string(),
  active: z.boolean(),
  version,
  next_run_at: z.string().nullable(),
  provider: feedProvider.nullable(),
  host: z.string().nullable(),
  trustEligible: z.boolean(),
  trusted: z.boolean(),
});
const adminFeeds = '/v1/admin/integrations/feeds';
feedReads['get ' + adminFeeds] = z.array(adminFeedRow);
feedReads['patch ' + adminFeeds + '/{id}/trust'] = adminFeedRow;
for (const prefix of [
  '/v1/organizations/{organizationId}/feeds',
  '/v1/account/feeds',
]) {
  feedReads['post ' + prefix + '/link'] = object({
    feed: linkSummary,
    preview: object({ runId: uuid, status: z.literal('queued') }),
  });
  feedReads['get ' + prefix + '/links'] = z.array(
    linkSummary.extend({ lastRunId: uuid.nullable() }),
  );
  feedReads['get ' + prefix + '/{feedId}/runs/{runId}'] = linkRun;
  feedReads['get ' + prefix + '/{feedId}/runs/{runId}/comparison'] =
    comparisonResponse;
  feedReads['get ' + prefix + '/{feedId}/runs/{runId}/items'] =
    z.array(linkItem);
}
const name = z.string().min(1).max(200);
const publicContact = object({
  messagesAllowed: z.boolean(),
  phones: z.array(z.string()).max(2),
});
const listingContactSettings = object({
  publicationContactReady: z.boolean().optional(),
  publicationPhoneRequired: z.boolean().optional(),
  mode: contactModeSchema,
  canEdit: z.boolean(),
  phones: z.array(object({ id: uuid, phone: z.string() })).max(3),
  selectedPhoneIds: z.array(uuid).max(2),
});
const activeEditRevision = object({
  id: uuid,
  version,
  status: z.enum(['draft', 'pending']),
  listingVersion: version,
  propertyVersion: version,
  fields: activeEditFields,
  moderationCaseId: uuid.nullable(),
});
const activeEditMediaState = z.enum([
  'queued',
  'processing',
  'ready',
  'failed',
]);
const activeEditMediaKind = z.enum(['photo', 'floor_plan']);
const publicListingMedia = z.array(
  object({
    id: uuid,
    kind: z.enum(['photo', 'floor_plan']),
    scene: z
      .enum(photoScenes)
      .describe('Only present on a photo with a recognized scene.')
      .optional(),
    variants: z.record(
      z.string(),
      object({
        width: z.number().int().positive(),
        height: z.number().int().positive(),
        mime: z.string(),
        url: z.string(),
      }),
    ),
  }),
);
const activeEditMediaUpload = object({
  id: uuid,
  state: activeEditMediaState,
  kind: activeEditMediaKind.optional(),
});
const reviewImages = z.array(
  activeEditMediaUpload.extend({
    kind: activeEditMediaKind,
    rotation: z.number().int(),
    vehicleConfidence: z
      .number()
      .min(0.5)
      .max(1)
      .describe(
        'Informational only. Never a reason to block or queue a listing.',
      )
      .optional(),
  }),
);
const moderationMaterials = z.union([
  object({
    caseId: uuid,
    findings: z.array(moderationFinding).optional(),
    listingVersion: version,
    canDecide: z.boolean(),
    activeEdit: z.literal(true).optional(),
    listing: object({
      id: uuid,
      title: z.string(),
      description: z.string(),
      price: z.number().nullable(),
      deal_type: z.enum(['sale', 'long_rent', 'short_rent']),
      version,
      terms: z.record(z.string(), z.unknown()).optional(),
      externalMedia: listingExternalMedia,
    }),
    property: object({
      id: uuid,
      category_code: z.string(),
      attributes: z.record(z.string(), z.unknown()),
      address: z.string(),
      originalAddress: z.string().optional(),
      proposedAddress: publishedEditAddressSchema.optional(),
    }),
    complaints: z.array(z.string()).nullable(),
    media: reviewImages,
  }),
  object({
    caseId: uuid,
    listingVersion: version,
    canDecide: z.boolean(),
    reviewScope: z.enum(['photo', 'text', 'both']),
    findings: z.array(moderationFinding).optional(),
    listing: object({
      id: uuid,
      title: z.string(),
      description: z.string(),
      version,
      price: z.number().nullable().optional(),
      deal_type: z.enum(['sale', 'long_rent', 'short_rent']).optional(),
    }),
    property: object({ attributes: object({}), address: z.string() }),
    media: reviewImages,
  }),
]);
const activeEditResponses: Record<
  string,
  { description: string; schema: z.ZodType }
> = {
  'get /v1/listings/{id}/active-edit': {
    description:
      'Current private edit revision and permission to propose a verified address for this published listing.',
    schema: object({
      revision: activeEditRevision.nullable(),
      addressChangeAllowed: z.boolean(),
    }),
  },
  'patch /v1/listings/{id}/active-edit': {
    description:
      'Private draft, proposed revision queued for review, or changes applied immediately to the existing public listing.',
    schema: object({
      state: z.enum(['draft', 'pending', 'applied']),
      listing: z
        .object({ id: uuid, version, status: z.literal('published') })
        .passthrough(),
      revision: activeEditRevision.nullable(),
    }),
  },
  'post /v1/media': {
    description: 'Queued image or its existing match in the editable listing.',
    schema: activeEditMediaUpload,
  },
  'post /v1/media/active-edit/{id}': {
    description:
      'Staged image in the authenticated author’s private edit draft.',
    schema: activeEditMediaUpload,
  },
  'get /v1/media/active-edit/{id}': {
    description:
      'Images staged in the authenticated author’s private edit draft, ordered by upload time and ID.',
    schema: z.array(
      activeEditMediaUpload.extend({
        kind: activeEditMediaKind,
        rotation: z.number().int(),
        scene: z.string().nullable(),
        sceneStatus: z.enum(['pending', 'done']).nullable(),
        variants: z.record(
          z.string(),
          object({
            width: z.number().int(),
            height: z.number().int(),
            mime: z.string(),
          }),
        ),
        created_at: z.iso.datetime(),
      }),
    ),
  },
  'delete /v1/media/active-edit/{id}/{mediaId}': {
    description:
      'Discard the addressed staged image from the private draft, or confirm that it was already absent.',
    schema: object({ ok: z.literal(true) }),
  },
};
const contactResponses: Record<string, z.ZodType> = {
  'get /v1/account/contact-settings': contactSettingsSchema,
  'patch /v1/account/contact-settings': contactSettingsSchema,
  'post /v1/account/contact-phones': contactSettingsSchema,
  'post /v1/account/contact-phones/request': contactPhoneRequestResultSchema,
  'post /v1/account/contact-phones/verify': contactSettingsSchema,
  'delete /v1/account/contact-phones/{id}': contactSettingsSchema,
  'get /v1/listings/{id}/contact-settings': listingContactSettings,
  'put /v1/listings/{id}/contact-settings': listingContactSettings,
  'put /v1/media/listing/{id}/photo-order': z.object({
    version: z.number().int().positive(),
  }),
  'put /v1/media/listing/{id}/photo/{photoId}/rotation': z.object({
    version: z.number().int().positive(),
  }),
  'put /v1/media/listing/{id}/file/{mediaId}/kind': z.object({
    version: z.number().int().positive(),
  }),
  'get /v1/account/feeds/drafts': z.array(feedDraftSummary),
  'put /v1/account/feeds/drafts': feedDraftSummary,
  'get /v1/listings/{id}/public/contact': publicContact,
};
const bodyContracts: Record<string, z.ZodType> = {
  'post /v1/listings/content-check': contentCheckSchema,
  'post /v1/admin/search/users': adminDirectorySearchSchema,
  'post /v1/admin/users/{id}/password-reset': adminPasswordResetInput,
  'post /v1/admin/search/listings': adminListingDirectorySearchSchema,
  'put /v1/search/professional-profile/image': professionalImageInput,
  'put /v1/search/professional-profile/agency/{id}/image':
    professionalImageInput,
  'post /v1/account/feedback': feedbackInput,
  'post /v1/support/tickets': ticketInput,
  'post /v1/support/tickets/status': ticketReceipt,
  'post /v1/account/early-participant': claimInput,
  'post /v1/admin/support/{id}/reply': ticketAnswer,
  'patch /v1/account/contact-settings': contactSettingsPatchSchema,
  'post /v1/account/contact-phones': contactPhoneRequestSchema,
  'post /v1/account/contact-phones/request': contactPhoneRequestSchema,
  'post /v1/account/contact-phones/verify': contactPhoneVerifySchema,
  'put /v1/listings/{id}/contact-settings': listingContactSelectionSchema,
  'post /v1/auth/staff-totp/enroll': staffTotpEnrollmentInput,
  'post /v1/auth/staff-totp/activate': staffTotpCodeInput,
  'post /v1/auth/staff-totp/confirm': staffTotpCodeInput,
  'post /v1/ai/assist': aiRequest,
  'patch /v1/admin/ai/features/{code}': flagRequest,
  'post /v1/trust/listings/{id}/scan': object({}),
  'post /v1/admin/trust/listings/{id}/decision': trustDecision,
  'post /v1/admin/trust/candidates/{id}/decision': duplicateDecision,
  'post /v1/analytics/events': analyticsEvent,
  'post /v1/analytics/public-events': analyticsEvent,
  'post /v1/analytics/first-visit': firstVisitInput,
  'post /v1/analytics/apartment-prices': apartmentPriceInput,
  'post /v1/launch-interest': launchInterestInput,
  'post /v1/search/professionals/{id}/reviews': professionalReviewInput,
  'post /v1/admin/professional-reviews/{id}/decision':
    professionalReviewDecision,
  'patch /v1/account/professional-reviews/{profileId}/{reviewId}/reply':
    professionalOwnerReply,
  'post /v1/account/professional-reviews/{profileId}/{reviewId}/appeal':
    professionalOwnerAppeal,
  'post /v1/admin/professional-review-appeals/{reviewId}/decision':
    professionalAppealDecision,
  'post /v1/organizations/{organizationId}/feeds': feedInput,
  'post /v1/organizations/{organizationId}/feeds/link': feedLinkInput,
  'post /v1/account/feeds/link': feedLinkInput,
  'put /v1/account/feeds/drafts': feedDraftInput,
  'put /v1/account/listing-drafts/{id}': saveListingForm,
  'delete /v1/account/listing-drafts/{id}': removeListingForm,
  'post /v1/organizations/{organizationId}/feeds/{feedId}/dry-run': importInput,
  'post /v1/organizations/{organizationId}/feeds/{feedId}/apply': importInput,
  'patch /v1/organizations/{organizationId}/feeds/{feedId}': feedConfig,
  'patch /v1/admin/integrations/feeds/{id}': feedConfig,
  'patch /v1/admin/integrations/feeds/{id}/trust': object({
    version,
    trusted: z.boolean(),
  }),
  'post /v1/partner/feeds/{id}/apply': importInput,
  'post /v1/organizations/{organizationId}/professional/portfolios': object({
    name: z.string().trim().min(2).max(120),
  }),
  'post /v1/organizations/{organizationId}/professional/portfolios/{portfolioId}/listings':
    object({ listingIds: z.array(uuid).min(1).max(200) }),
  'post /v1/organizations/{organizationId}/professional/listings/bulk-pause':
    object({ listingIds: z.array(uuid).min(1).max(200) }),
  'post /v1/partner/listings/bulk-pause': object({
    listingIds: z.array(uuid).min(1).max(200),
  }),
  'post /v1/organizations/{organizationId}/professional/partner-clients':
    object({
      name: z.string().trim().min(2).max(120),
      scopes: z
        .array(z.enum(['listings:read', 'listings:write', 'feeds:write']))
        .min(1)
        .max(10),
      expiresAt: z.iso.datetime().optional(),
      requestsPerMinute: z.number().int().min(1).max(1000).default(60),
    }),
  'patch /v1/notifications/preferences': object({
    email: z.boolean(),
    push: z.boolean(),
    transactional: z.boolean(),
  }),
  'post /v1/commerce/orders': orderInput,
  'post /v1/account/promotion-credits/activate': bonusPromotionInput,
  'post /v1/commerce/ads/placements': placementInput,
  'post /v1/commerce/ads/campaigns': campaignInput,
  'post /v1/commerce/ads/campaigns/{id}/events': advertisingEventInput,
  'post /v1/commerce/promotions': promotionInput,
  'patch /v1/commerce/features/{code}': featureInput,
  'patch /v1/commerce/promotions/{code}/{version}': object({
    enabled: z.boolean(),
  }),
  'post /v1/commerce/promotions/activate': object({
    listingId: uuid,
    code: z.string().min(2).max(64),
    version: z.number().int().positive(),
    paymentOrderId: uuid.optional(),
    startsAt: z.iso.datetime().optional(),
  }),

  'post /v1/geo/layers': geoLayersInput,
  'post /v1/geo/reverse-geocode': reverseAddressInput,
  'post /v1/geo/travel-time': travelTimeSchema,
  'post /v1/geo/travel-time/stations': stationRoutesInput,
  'post /v1/search': searchSchema,
  'post /v1/search/map': searchSchema,
  'post /v1/search/selection': object({
    ids: z.array(uuid).min(1).max(2000),
    definition: searchSchema,
  }),
  'post /v1/account/collections/{kind}': object({ listingId: uuid }),
  'post /v1/account/saved-searches': object({
    name: z.string().min(1).max(100),
    definition: searchWithoutCursorSchema,
  }),
  'patch /v1/account/saved-searches/{id}': object({
    name: z.string().min(1).max(100),
    definition: searchWithoutCursorSchema,
  }),
  'post /v1/account/saved-searches/{id}/subscription':
    savedSearchSubscriptionInput,
  'post /v1/account/inquiries/{id}': object({
    body: z.string().min(1).max(4000),
  }),
  'post /v1/account/threads/{id}/messages': object({
    body: z.string().min(1).max(4000),
  }),
  'post /v1/account/threads/{thread}/messages/{message}/report':
    reportMessageInput,
  'post /v1/admin/message-reports/{id}/decision': messageReportDecision,
  'post /v1/account/listing-subscriptions/{id}': listingSubscriptionSchema,
  'post /v1/account/listing-subscriptions/{id}/disable':
    listingSubscriptionDisableSchema,
  'patch /v1/account/preferences': object({
    in_app: z.boolean().optional(),
    email: z.boolean().optional(),
    sms: z.boolean().optional(),
    push: z.boolean().optional(),
  }),
  'patch /v1/account/inquiry-preferences': inquiryPreferenceChanges,

  'patch /v1/admin/users/{id}/permissions': staffPermissionChange,
  'post /v1/auth/register': registerSchema,
  'post /v1/auth/social/register': socialRegistrationInput,
  'post /v1/auth/social/profile/link': socialLinkInput,
  'patch /v1/auth/newsletter-consent': newsletterConsentInput,
  'post /v1/auth/document-acceptance': sessionAcceptanceSchema,
  'post /v1/auth/login': loginSchema,
  'post /v1/auth/staff-sign-in/password': staffPasswordSchema,
  'post /v1/auth/staff-sign-in/sms': phoneSignInRequestSchema,
  'post /v1/auth/staff-sign-in/sms/confirm': phoneSignInConfirmSchema,
  'post /v1/auth/staff-sign-in/confirm': staffLoginConfirmSchema,
  'post /v1/auth/phone-sign-in': phoneSignInRequestSchema,
  'post /v1/auth/email-sign-in': emailSignInRequestSchema,
  'post /v1/auth/email-sign-in/confirm': emailSignInConfirmSchema,
  'post /v1/auth/phone-sign-in/confirm': phoneSignInConfirmSchema,
  'post /v1/auth/phone-sign-in/delivery': phoneSignInDeliverySchema,
  'post /v1/auth/phone-sign-in/register': registerWithPhoneSchema,
  'post /v1/auth/phone-sign-in/enroll': phoneSignInEnrollmentSchema,
  'post /v1/auth/verification/phone': object({
    phone: z.string().regex(/^\+7[0-9]{10}$/),
  }),
  'post /v1/auth/verification/phone/otp': object({
    phone: z.string().regex(/^\+7[0-9]{10}$/),
  }),
  'post /v1/auth/verification/phone/otp/confirm': object({
    challengeId: uuid,
    code: z.string().regex(/^[0-9]{6}$/),
  }),
  'post /v1/auth/verification/phone/confirm': object({
    token: z.string().regex(/^[A-Za-z0-9_-]{43}$/),
  }),
  'post /v1/auth/verification/email/confirm': object({
    token: z.string().regex(/^[A-Za-z0-9_-]{43}$/),
  }),
  'post /v1/auth/verification/email/otp': emailVerificationRequest,
  'post /v1/auth/verification/email/otp/confirm': emailVerificationProof,
  'post /v1/auth/password-reset': object({ email: z.email().max(254) }),
  'post /v1/auth/password-reset/code': recoveryCodeRequest,
  'post /v1/auth/password-reset/code/verify': recoveryCodeConfirmation,
  'post /v1/auth/password-reset/code/confirm': recoveryCodePassword,
  'post /v1/auth/role': changeAccountRoleSchema,
  'post /v1/auth/password': changePasswordSchema,
  'post /v1/auth/email-change': emailChangeSchema,
  'post /v1/auth/email-change/resend': pendingEmailActionSchema,
  'delete /v1/auth/email-change': pendingEmailActionSchema,
  'post /v1/auth/email-change/confirm': emailChangeConfirmSchema,
  'post /v1/auth/password-reset/confirm': object({
    token: z.string().regex(/^[A-Za-z0-9_-]{43}$/),
    password: passwordSchema,
  }),
  'post /v1/organizations': object({
    name: z.string().min(2).max(200),
    kind: z.enum(['agency', 'developer']),
  }),
  'patch /v1/organizations/{id}/name': object({
    name: z.string().trim().min(2).max(200),
  }),
  'patch /v1/organizations/{id}/offices': object({
    id: uuid.optional(),
    name: z.string().trim().min(1).max(120),
    address: z.string().trim().min(3).max(350),
  }),
  'patch /v1/organizations/{id}/members/{memberId}/profile': object({
    firstName: z.string().trim().min(1).max(100),
    lastName: z.string().trim().min(1).max(100),
    phone: z.string().min(7).max(25),
    email: z.email().max(254),
    officeId: uuid.nullable(),
  }),
  'post /v1/organizations/{id}/invitations': object({
    userId: uuid,
    role: z.enum(['admin', 'member']),
  }),
  'post /v1/organizations/{id}/email-invitations': emailInvitationInput,
  'post /v1/auth/organization-email-invitations/validate': emailInvitationToken,
  'post /v1/auth/organization-email-invitations/register':
    emailInvitationRegistration,
  'post /v1/me/organization-email-invitations/preview': emailInvitationToken,
  'post /v1/me/organization-email-invitations/accept': emailInvitationToken,
  'patch /v1/organizations/{id}/members': object({
    userId: uuid,
    role: z.enum(['admin', 'member']),
    active: z.boolean(),
  }),
  'post /v1/properties': createSchema,
  'patch /v1/properties/{id}': object({
    version,
    attributes: propertyAttributesSchema.optional(),
    address: addressSchema
      .optional()
      .describe(
        'Only an administrator may correct the address after a listing has been created.',
      ),
  }),
  'post /v1/listings': createListingSchema,
  'patch /v1/listings/{id}': patchListingSchema,
  'post /v1/listings/{id}/renew': object({ version }),
  'post /v1/listings/{id}/confirm-availability': object({ version }),
  'patch /v1/listings/{id}/price': object({ version, price: fields.price }),
  'patch /v1/listings/{id}/active-edit': activeListingEditSchema,
  'delete /v1/listings/{id}/active-edit': activeEditReference,
  'delete /v1/listings/{id}': object({ version }),
  'post /v1/listings/{id}/transitions': object({
    version,
    status: z.enum([
      'draft',
      'processing',
      'moderation',
      'paused',
      'archived',
      'sold',
      'rented',
    ]),
  }),
  'post /v1/media': draftUploadSchema,
  'post /v1/media/active-edit/{id}': activeEditUploadSchema,
  'put /v1/media/listing/{id}/photo-order': photoOrderInput,
  'put /v1/media/listing/{id}/photo/{photoId}/rotation': photoRotationInput,
  'put /v1/media/listing/{id}/file/{mediaId}/kind': mediaKindInput,
  'post /v1/structures/complexes': object({
    organizationId: uuid,
    name,
    address: addressSchema,
  }),
  'post /v1/structures/buildings': object({
    organizationId: uuid,
    name,
    address: addressSchema,
    complexId: uuid.optional(),
    ...buildingCompletionFields,
  }),
  'patch /v1/structures/buildings/{id}': buildingCompletionUpdate,
  'post /v1/structures/sections': object({
    buildingId: uuid,
    name: z.string().min(1).max(100),
  }),
  'post /v1/structures/floors': object({
    sectionId: uuid,
    number: z.number().int().min(-10).max(200),
  }),
  'post /v1/admin/moderation/{id}/decision': object({
    decision: z.enum(['approve', 'reject']),
    reason: z.string().min(3).max(2000),
    section: z
      .enum(['property', 'description', 'price', 'contacts', 'photos'])
      .optional(),
  }),
  'post /v1/admin/registration-approvals/{id}/decision': object({
    decision: z.enum(['approve', 'reject']),
    reason: z.string().trim().min(3).max(2000),
  }),
  'patch /v1/admin/users/{id}': object({
    active: z.boolean().optional(),
    role: z
      .enum(['buyer', 'owner', 'agent', 'agency', 'developer', 'admin'])
      .optional(),
  }),
  'patch /v1/admin/organizations/{id}': object({ active: z.boolean() }),
  'put /v1/categories/{code}/attributes': object({
    code: z.string().regex(/^[a-z][a-z0-9_]{0,49}$/),
    name: z.string().min(1).max(100),
    kind: z.enum(['string', 'number', 'boolean', 'enum']),
    required: z.boolean(),
    options: z.array(z.string().max(100)).max(100).default([]),
  }),
};
const anonymousOperations = new Set(
  `get /health
get /health/ready
get /v1/categories
get /v1/categories/{code}/attributes
get /v1/listings/{id}/public
get /v1/listings/{id}/public/contact
get /v1/commerce/bonus-tariffs
get /v1/media/{id}/{variant}
post /v1/support/tickets
post /v1/support/tickets/status
get /v1/search/sitemap
get /v1/search/sitemap/partitions
get /v1/search/locations
get /v1/search/projects
get /v1/search/recent
post /v1/analytics/public-events
post /v1/analytics/first-visit
post /v1/analytics/apartment-prices
post /v1/launch-interest
get /v1/search/professionals/{id}/reviews
get /v1/search/region-counts
get /v1/search/countryside
get /v1/search/countryside/inventory
get /v1/search/professional-agency-options
get /v1/search/professionals
get /v1/search/professionals/{id}
get /v1/search/professionals/{id}/team
get /v1/search/professionals/{id}/image/{imageId}
get /v1/search/professionals/{id}/certificates/{cert}
post /v1/search
post /v1/search/selection
post /v1/search/map
post /v1/geo/layers
get /v1/geo/catalogue-addresses
post /v1/geo/travel-time
post /v1/commerce/webhook
post /v1/auth/register
post /v1/auth/social/register
get /v1/auth/social/capabilities
get /v1/auth/social/profile
get /v1/auth/social/profile-avatar
post /v1/auth/social/{provider}/start
get /v1/auth/social/{provider}/callback
post /v1/auth/login
post /v1/auth/staff-sign-in/password
post /v1/auth/staff-sign-in/sms
post /v1/auth/staff-sign-in/sms/confirm
post /v1/auth/staff-sign-in/confirm
get /v1/auth/phone-sign-in/capabilities
get /v1/auth/community-count
get /v1/auth/email-sign-in/capabilities
get /v1/auth/password-reset/capabilities
post /v1/auth/email-sign-in
post /v1/auth/email-sign-in/confirm
post /v1/auth/organization-email-invitations/validate
post /v1/auth/organization-email-invitations/register
post /v1/auth/phone-sign-in
post /v1/auth/phone-sign-in/confirm
post /v1/auth/phone-sign-in/delivery
post /v1/auth/phone-sign-in/register
post /v1/auth/verification/email/confirm
post /v1/auth/password-reset
post /v1/auth/password-reset/code
post /v1/auth/password-reset/code/verify
post /v1/auth/password-reset/code/confirm
post /v1/auth/password-reset/confirm`.split('\n'),
);
const pendingRegistrationEmail: SchemaObject = {
  type: 'object',
  required: ['id', 'email', 'resendAt', 'expiresAt'],
  properties: {
    id: { type: 'string', format: 'uuid' },
    email: { type: 'string', format: 'email' },
    resendAt: { type: 'string', format: 'date-time' },
    expiresAt: { type: 'string', format: 'date-time' },
  },
};
const partnerOperations = new Set(
  `get /v1/partner/listings
post /v1/partner/feeds/{id}/apply
post /v1/partner/listings/bulk-pause`.split('\n'),
);
const idempotentOperations = new Set(
  `post /v1/auth/verification/phone/otp
post /v1/auth/verification/email/otp
post /v1/auth/staff-sign-in/sms
post /v1/auth/phone-sign-in
post /v1/auth/email-sign-in
post /v1/auth/password-reset/code
post /v1/organizations
post /v1/properties
post /v1/listings
post /v1/listings/{id}/renew
post /v1/listings/{id}/confirm-availability
patch /v1/listings/{id}/price
patch /v1/listings/{id}/active-edit
delete /v1/listings/{id}
post /v1/listings/{id}/transitions
post /v1/media
post /v1/media/active-edit/{id}
post /v1/structures/complexes
post /v1/structures/buildings
patch /v1/structures/buildings/{id}
post /v1/structures/sections
post /v1/structures/floors
post /v1/admin/media-jobs/{id}/retry
post /v1/admin/moderation/{id}/decision
post /v1/admin/registration-approvals/{id}/decision
post /v1/trust/listings/{id}/scan
post /v1/admin/trust/listings/{id}/decision
post /v1/admin/trust/candidates/{id}/decision
post /v1/organizations/{organizationId}/feeds
post /v1/organizations/{organizationId}/feeds/link
post /v1/account/feeds/link
post /v1/organizations/{organizationId}/feeds/{feedId}/dry-run
post /v1/organizations/{organizationId}/feeds/{feedId}/apply
post /v1/organizations/{organizationId}/professional/portfolios
post /v1/organizations/{organizationId}/professional/portfolios/{portfolioId}/listings
post /v1/organizations/{organizationId}/professional/listings/bulk-pause
post /v1/organizations/{organizationId}/professional/partner-clients
post /v1/partner/feeds/{id}/apply
post /v1/partner/listings/bulk-pause
post /v1/commerce/orders
post /v1/account/promotion-credits/activate
post /v1/commerce/ads/campaigns/{id}/events
post /v1/commerce/reconciliation/{id}/retry
post /v1/commerce/promotions/activate
post /v1/commerce/ads/placements
post /v1/commerce/ads/campaigns
post /v1/commerce/promotions
patch /v1/commerce/promotions/{code}/{version}`.split('\n'),
);
const httpMethods = new Set([
  'get',
  'put',
  'post',
  'delete',
  'options',
  'head',
  'patch',
  'trace',
]);
export function enrichOpenApi(document: OpenAPIObject) {
  document.components ??= {};
  document.components.securitySchemes ??= {};
  document.components.securitySchemes.partner = {
    type: 'apiKey',
    in: 'header',
    name: 'X-Partner-Token',
    description: 'Organization-scoped server-side partner token',
  };
  for (const [path, methods] of Object.entries(document.paths))
    for (const [method, operation] of Object.entries(methods)) {
      if (
        !httpMethods.has(method) ||
        !operation ||
        typeof operation !== 'object'
      )
        continue;
      const operationId = `${method} ${path}`;
      operation.security = anonymousOperations.has(operationId)
        ? []
        : partnerOperations.has(operationId)
          ? [{ partner: [] }]
          : [{ bearer: [] }, { cookie: [] }];
      const schema = bodyContracts[`${method} ${path}`];
      if (schema)
        operation.requestBody = {
          required: true,
          content: {
            'application/json': {
              schema: z.toJSONSchema(schema, {
                io: 'input',
                unrepresentable: 'any',
              }) as SchemaObject,
            },
          },
        };
      const isListingInquiry =
        operationId === 'post /v1/account/inquiries/{id}';
      const allowsOptionalIdempotency =
        isListingInquiry ||
        operationId === 'post /v1/account/threads/{id}/messages';
      const commerceKey =
        path.startsWith('/v1/commerce/') ||
        operationId === 'post /v1/account/promotion-credits/activate';
      if (idempotentOperations.has(operationId) || allowsOptionalIdempotency)
        operation.parameters = [
          ...(operation.parameters ?? []).filter(
            (parameter: ParameterObject | ReferenceObject) =>
              !(
                'in' in parameter &&
                parameter.in === 'header' &&
                parameter.name.toLowerCase() === 'idempotency-key'
              ),
          ),
          {
            in: 'header',
            name: 'Idempotency-Key',
            required: !allowsOptionalIdempotency,
            ...(allowsOptionalIdempotency && {
              description:
                'Reuse the same key for a retry of the same message.',
            }),
            schema: {
              type: 'string',
              minLength: 8,
              maxLength: commerceKey ? 128 : 100,
              pattern: commerceKey
                ? '^[A-Za-z0-9._:-]{8,128}$'
                : '^[A-Za-z0-9_-]{8,100}$',
            },
          },
        ];
      if (operationId === 'post /v1/commerce/webhook')
        operation.parameters = [
          ...(operation.parameters ?? []).filter(
            (parameter: ParameterObject | ReferenceObject) =>
              !(
                'in' in parameter &&
                parameter.in === 'header' &&
                parameter.name.toLowerCase() === 'x-payment-signature'
              ),
          ),
          {
            in: 'header',
            name: 'X-Payment-Signature',
            required: true,
            schema: { type: 'string' },
          },
        ];
      operation.responses = {
        ...operation.responses,
        '400': { description: 'Validation error' },
        '401': { description: 'Authentication required' },
        '403': { description: 'Authorization/CSRF failure' },
        '409': { description: 'Conflict/stale version' },
        '429': { description: 'Rate limit' },
        '503': {
          description: 'Dependency unavailable or commercial feature disabled',
        },
      };
      if (
        [
          'post /v1/auth/email-change',
          'post /v1/auth/email-change/resend',
        ].includes(operationId)
      ) {
        operation.responses['201'] = {
          description: 'Confirmation sent to the new address',
          content: { 'application/json': { schema: pendingRegistrationEmail } },
        };
        operation.responses['429'] = {
          description: 'Too many confirmation requests',
        };
      }
      if (operationId === 'post /v1/auth/verification/email/confirm') {
        operation.responses['201'] = {
          description:
            'Registration email verified or owner session required to confirm a new address',
          content: {
            'application/json': {
              schema: {
                oneOf: [
                  {
                    type: 'object',
                    required: ['ok'],
                    properties: { ok: { type: 'boolean', enum: [true] } },
                  },
                  {
                    type: 'object',
                    required: ['requiresEmailChangeConfirmation'],
                    properties: {
                      requiresEmailChangeConfirmation: {
                        type: 'boolean',
                        enum: [true],
                      },
                    },
                  },
                ],
              },
            },
          },
        };
      }
      if (operationId === 'get /v1/account/threads') {
        operation.parameters = [
          {
            in: 'query',
            name: 'direction',
            schema: { type: 'string', enum: ['incoming'] },
            description:
              'Incoming limits the list to inquiries addressed to the signed-in seller. Omitting it returns all threads the account participates in.',
          },
          {
            in: 'query',
            name: 'after',
            schema: { type: 'string', format: 'uuid' },
            description:
              'Cursor returned by the previous page in this direction.',
          },
          {
            in: 'query',
            name: 'limit',
            schema: { type: 'integer', minimum: 1, maximum: 50, default: 20 },
          },
        ];
        operation.responses['200'] = {
          description:
            'Incoming inquiries are ordered by creation time and thread ID, newest first. Other threads are ordered by thread ID.',
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['items', 'cursor'],
                properties: {
                  cursor: { type: 'string', format: 'uuid', nullable: true },
                  items: {
                    type: 'array',
                    items: {
                      type: 'object',
                      required: ['id', 'listing_id', 'created_at'],
                      properties: {
                        id: { type: 'string', format: 'uuid' },
                        listing_id: { type: 'string', format: 'uuid' },
                        created_at: { type: 'string', format: 'date-time' },
                        listing_title: {
                          type: 'string',
                          nullable: true,
                          description:
                            'Null when the listing is no longer publicly visible.',
                        },
                        counterpart_name: { type: 'string', nullable: true },
                        counterpart_role: {
                          type: 'string',
                          enum: ['buyer', 'seller'],
                        },
                        last_message_at: {
                          type: 'string',
                          format: 'date-time',
                          description:
                            'Thread creation time when there are no messages.',
                        },
                        last_message_preview: {
                          type: 'string',
                          nullable: true,
                          description:
                            'Excerpt of the latest message if it has not been hidden.',
                        },
                      },
                    },
                  },
                },
              },
            },
          },
        };
      }
      if (operationId === 'get /v1/auth/password-reset/capabilities') {
        operation.responses['200'] = {
          description:
            'Configured recovery channels, independent of the account',
          headers: {
            'Cache-Control': {
              schema: { type: 'string', example: 'no-store' },
            },
          },
          content: {
            'application/json': {
              schema: z.toJSONSchema(
                z.strictObject({
                  smsAvailable: z.boolean(),
                  emailAvailable: z.boolean(),
                  resetLinkAvailable: z.boolean(),
                }),
              ) as SchemaObject,
            },
          },
        };
      }
      if (operationId === 'post /v1/auth/staff-sign-in/sms') {
        operation.responses['201'] = {
          description:
            'Uniform SMS receipt. Delivery is limited to a verified phone on an eligible staff account. An active authenticator is required only when staff TOTP is enabled.',
          content: {
            'application/json': {
              schema: z.toJSONSchema(
                z.strictObject({
                  challengeId: z.uuid(),
                  expiresAt: z.iso.datetime(),
                  resendAfter: z.iso.datetime(),
                  delivery: z.literal('unknown'),
                }),
              ) as SchemaObject,
            },
          },
        };
      }
      if (
        operationId === 'post /v1/auth/phone-sign-in/delivery' ||
        operationId === 'get /v1/auth/verification/phone/otp/{id}/delivery'
      ) {
        operation.responses['200'] = {
          description:
            'Queue status for the same browser and number or the signed-in challenge owner. Accepted is a provider acknowledgement, not proof of receipt.',
          content: {
            'application/json': {
              schema: z.toJSONSchema(
                z.object({
                  delivery: z.enum(['unknown', 'accepted', 'unavailable']),
                  deliveryError: z
                    .enum([
                      'invalid_number',
                      'insufficient_balance',
                      'temporarily_unavailable',
                    ])
                    .optional(),
                }),
              ) as SchemaObject,
            },
          },
        };
        operation.responses['404'] = {
          description:
            'Status missing, expired or not tied to this browser or owner.',
        };
      }
      if (operationId === 'post /v1/auth/phone-sign-in') {
        operation.responses['201'] = {
          description:
            'Challenge receipt. deliveryStatus=true enables optional delivery polling without resending.',
          content: {
            'application/json': {
              schema: z.toJSONSchema(
                z.object({
                  challengeId: z.uuid(),
                  expiresAt: z.iso.datetime(),
                  resendAfter: z.iso.datetime(),
                  delivery: z.enum(['unknown', 'accepted', 'unavailable']),
                  deliveryStatus: z.literal(true).optional(),
                }),
              ) as SchemaObject,
            },
          },
        };
      }
      if (
        [
          'post /v1/auth/phone-sign-in',
          'post /v1/auth/phone-sign-in/confirm',
          'post /v1/auth/phone-sign-in/enroll',
          'post /v1/auth/staff-sign-in/sms',
          'post /v1/auth/staff-sign-in/sms/confirm',
          'post /v1/auth/verification/phone/otp/confirm',
        ].includes(operationId)
      ) {
        operation.responses['429'] = {
          description:
            'SMS verification locks the destination for fifteen minutes after three failed code checks. Requests can also exceed a send limit.',
          headers: {
            'Retry-After': { schema: { type: 'integer', minimum: 1 } },
          },
        };
      }
      if (operationId === 'get /v1/auth/verification/email/capabilities') {
        operation.responses['200'] = {
          description:
            'Availability of current-address email verification by code',
          content: {
            'application/json': {
              schema: z.toJSONSchema(
                z.strictObject({ otpAvailable: z.boolean() }),
              ) as SchemaObject,
            },
          },
        };
      }
      if (
        operationId === 'post /v1/auth/verification/email/otp' ||
        operationId === 'post /v1/auth/verification/email/otp/confirm'
      ) {
        const request = path.endsWith('/otp');
        operation.responses['201'] = {
          description: request
            ? 'Ten-minute code sent to the current account email. Reuse the same key on retry.'
            : 'Current email verified in the session that requested the code.',
          content: {
            'application/json': {
              schema: z.toJSONSchema(
                request
                  ? emailSignInRequestResultSchema
                  : z.strictObject({ verified: z.literal(true) }),
              ) as SchemaObject,
            },
          },
        };
        operation.responses['400'] = {
          description: request
            ? 'Invalid request or idempotency key'
            : 'Invalid, exhausted or expired code',
        };
        operation.responses['409'] = {
          description: 'Account changed, email changed or already verified',
        };
        operation.responses['429'] = {
          description: 'Address or IP request budget exhausted',
          headers: {
            'Retry-After': { schema: { type: 'integer', minimum: 1 } },
          },
        };
        operation.responses['503'] = {
          description: 'Email verification by code unavailable',
        };
      }
      if (
        operationId === 'post /v1/auth/email-sign-in' ||
        operationId === 'get /v1/auth/email-sign-in/capabilities'
      ) {
        const request = operationId.startsWith('post');
        operation.responses[request ? '201' : '200'] = {
          description: request
            ? 'Uniform receipt for an address, including idempotent retries'
            : 'Availability of email-code login',
          content: {
            'application/json': {
              schema: z.toJSONSchema(
                request
                  ? emailSignInRequestResultSchema
                  : z.strictObject({ available: z.boolean() }),
              ) as SchemaObject,
            },
          },
        };
        if (request) {
          operation.responses['409'] = {
            description: 'Idempotency key already used for another address',
          };
          operation.responses['429'] = {
            description: 'Address or IP request budget exhausted',
            headers: {
              'Retry-After': {
                description: 'Seconds until next address attempt, when present',
                schema: { type: 'integer' },
              },
            },
          };
          operation.responses['503'] = {
            description:
              'Email sign-in disabled, unconfigured, or unavailable before recipient delivery. A retry with the same key preserves a known delivery failure.',
          };
        }
      }
      if (operationId.startsWith('post /v1/auth/password-reset/code')) {
        const request = path.endsWith('/code');
        const verify = path.endsWith('/verify');
        const response = request
          ? z.strictObject({
              challengeId: z.uuid(),
              expiresAt: z.iso.datetime(),
              resendAfter: z.iso.datetime(),
            })
          : verify
            ? z.strictObject({
                resetToken: recoveryCodePassword.shape.resetToken,
              })
            : z.strictObject({ ok: z.literal(true) });
        operation.responses['201'] = {
          description: request
            ? 'Uniform recovery receipt for a verified destination; does not confirm delivery.'
            : verify
              ? 'Short-lived password reset grant bound to the browser key.'
              : 'Password updated and existing sessions revoked.',
          content: {
            'application/json': {
              schema: z.toJSONSchema(response) as SchemaObject,
            },
          },
        };
        operation.responses['429'] = {
          description:
            'Recovery cooldown, request limit, or the fifteen-minute verification lock after three incorrect codes.',
          headers: {
            'Retry-After': { schema: { type: 'integer', minimum: 1 } },
          },
        };
      }
      if (operationId === 'get /v1/auth/social/capabilities') {
        operation.responses['200'] = {
          description: 'Social providers configured for public sign-in.',
          content: {
            'application/json': {
              schema: z.toJSONSchema(
                z.strictObject({
                  providers: z.array(z.enum(socialProviderNames)),
                }),
              ) as SchemaObject,
            },
          },
        };
      }
      if (operationId === 'get /v1/auth/social/profile') {
        operation.responses['200'] = {
          description:
            'Short-lived verified profile bound to the browser and, after sign-in, its account.',
          content: {
            'application/json': {
              schema: z.toJSONSchema(
                z.strictObject({
                  profile: z
                    .strictObject({
                      provider: z.enum(socialProviderNames),
                      givenName: z.string().nullable(),
                      familyName: z.string().nullable(),
                      displayName: z.string().nullable(),
                      avatarPath: z
                        .literal('/api/v1/auth/social/profile-avatar')
                        .nullable(),
                      suggestedEmail: z.email().nullable(),
                      linked: z.boolean(),
                    })
                    .nullable(),
                }),
              ) as SchemaObject,
            },
          },
        };
      }
      if (operationId === 'get /v1/auth/social/profile-avatar') {
        operation.responses['200'] = {
          description:
            'Private WebP image from the currently verified profile.',
          content: {
            'image/webp': { schema: { type: 'string', format: 'binary' } },
          },
        };
      }
      if (
        operationId === 'post /v1/admin/search/users' ||
        operationId === 'post /v1/admin/search/listings'
      ) {
        const users = path.endsWith('/users');
        operation.description = users
          ? 'Administrator-only search by public ID, email, name or full phone number. Submit personal information in the JSON body. Only an exact phone match is returned in matchedPhone.'
          : 'Administrator-only search by listing ID, title or address, or exact seller public ID with by=seller, across listing statuses. A public link is available only for an eligible published listing.';
        delete operation.responses['201'];
        operation.responses['200'] = {
          description:
            'Results in UUID order and the cursor for the next page, if present.',
          headers: {
            'Cache-Control': {
              schema: { type: 'string', example: 'no-store' },
            },
          },
          content: {
            'application/json': {
              schema: z.toJSONSchema(
                users
                  ? adminUserSearchResultSchema
                  : adminListingSearchResultSchema,
              ) as SchemaObject,
            },
          },
        };
      }
      if (contactResponses[operationId]) {
        operation.responses[method === 'post' ? '201' : '200'] = {
          description: path.endsWith('/public/contact')
            ? 'Current message permission and explicitly selected contact phones in display order. A guest can read contacts only for a public listing.'
            : path.endsWith('/feeds/drafts')
              ? 'Private feed draft metadata for the signed-in owner. Full URLs are never returned.'
              : 'Current contact settings for the authorized account or listing editor.',
          headers: {
            'Cache-Control': {
              schema: { type: 'string', example: 'private, no-store' },
            },
          },
          content: {
            'application/json': {
              schema: z.toJSONSchema(
                contactResponses[operationId],
              ) as SchemaObject,
            },
          },
        };
      }
      if (path === '/v1/auth/newsletter-consent') {
        operation.responses['200'] = {
          description:
            'The signed-in account newsletter choice for its current address. Eligibility also requires a verified address.',
          headers: {
            'Cache-Control': {
              schema: { type: 'string', example: 'no-store' },
            },
          },
          content: {
            'application/json': {
              schema: z.toJSONSchema(newsletterConsentResponse) as SchemaObject,
            },
          },
        };
      }
      if (path === '/v1/auth/profile/registration-processing-consent') {
        operation.responses['200'] = {
          description:
            'Whether the signed-in account has active optional registration processing consent. Withdrawal does not change account access, document acknowledgment, or newsletter consent.',
          headers: {
            'Cache-Control': {
              schema: { type: 'string', example: 'no-store' },
            },
          },
          content: {
            'application/json': {
              schema: z.toJSONSchema(
                registrationProcessingConsentResponse,
              ) as SchemaObject,
            },
          },
        };
      }
      const activeEditResponse = activeEditResponses[operationId];
      if (operationId === 'post /v1/listings/content-check') {
        operation.responses['200'] = {
          description: 'Private preview, no publication attempt or strike.',
          content: {
            'application/json': {
              schema: z.toJSONSchema(
                object({
                  blocked: z.boolean(),
                  message: z.string().optional(),
                }),
              ) as SchemaObject,
            },
          },
        };
      }
      if (
        [
          'post /v1/listings',
          'patch /v1/listings/{id}',
          'put /v1/account/listing-drafts/{id}',
        ].includes(operationId)
      ) {
        operation.responses['422'] = {
          description:
            'Listing text failed validation. No strike or change was persisted.',
          content: {
            'application/json': {
              schema: z.toJSONSchema(
                object({
                  code: z.literal('LISTING_TEXT_INVALID'),
                  message: z.string(),
                  accountBlocked: z.literal(false),
                }),
              ) as SchemaObject,
            },
          },
        };
      }
      if (
        [
          'post /v1/listings/{id}/transitions',
          'patch /v1/listings/{id}/active-edit',
          'post /v1/listings/{id}/renew',
          'post /v1/media',
          'post /v1/media/active-edit/{id}',
        ].includes(operationId)
      ) {
        const upload = path.startsWith('/v1/media');
        operation.responses['422'] = {
          description:
            'A text validation failure carries no strike. Replay a committed policy refusal with the original idempotency key.',
          content: {
            'application/json': {
              schema: z.toJSONSchema(
                object({
                  code: upload
                    ? z.enum([
                        'PROHIBITED_IMAGE',
                        'PERSON_IN_IMAGE',
                        'NOT_REAL_ESTATE',
                      ])
                    : z.enum(['PROHIBITED_CONTENT', 'LISTING_TEXT_INVALID']),
                  message: z.string(),
                  accountBlocked: z.boolean(),
                  status: z.literal('rejected').optional(),
                  version: z.number().int().positive().optional(),
                }),
              ) as SchemaObject,
            },
          },
        };
        if (upload)
          operation.responses['503'] = {
            description: 'Image review unavailable. No upload persisted.',
          };
      }
      if (activeEditResponse) {
        operation.responses[method === 'post' ? '201' : '200'] = {
          description: activeEditResponse.description,
          ...(method === 'get' && {
            headers: {
              'Cache-Control': {
                schema: { type: 'string', example: 'private, no-store' },
              },
            },
          }),
          content: {
            'application/json': {
              schema: z.toJSONSchema(activeEditResponse.schema) as SchemaObject,
            },
          },
        };
      }
      if (operationId === 'delete /v1/listings/{id}/active-edit') {
        operation.responses['204'] = {
          description:
            'Private edit draft cancelled. The published listing is unchanged.',
        };
      }
      if (
        [
          'get /v1/account/early-participant',
          'post /v1/account/early-participant',
        ].includes(operationId)
      ) {
        delete operation.responses['201'];
        operation.responses['200'] = {
          description:
            'Authenticated account early-registration benefits status',
          content: {
            'application/json': {
              schema: z.toJSONSchema(
                object({ status: z.enum(['none', 'available', 'confirmed']) }),
              ) as SchemaObject,
            },
          },
        };
        operation.responses['503'] = {
          description: 'Benefits registry temporarily unavailable',
        };
      }
      if (operationId === 'post /v1/account/feedback') {
        operation.description =
          'An authenticated account submits a private suggestion. Leading and trailing whitespace is removed. Retries with the same requestId and trimmed message return the original id.';
        operation.responses['201'] = {
          description: 'Recorded suggestion or identical retry',
          content: {
            'application/json': {
              schema: z.toJSONSchema(object({ id: uuid })) as SchemaObject,
            },
          },
        };
        operation.responses['409'] = {
          description:
            'This account already used requestId with a different message (feedback_request_conflict).',
        };
      }
      if (operationId === 'post /v1/support/tickets') {
        operation.security = [{}, { bearer: [] }, { cookie: [] }];
        operation.responses['401'] = {
          description:
            'Authentication required for listing complaints or invalid session.',
        };
        operation.responses['403'] = {
          description:
            'Invalid CSRF token or OWN_LISTING_COMPLAINT when the seller reports their own listing.',
        };
        operation.description =
          'The complaint topic requires a signed-in account. Guests may submit other support topics anonymously. A valid session associates the new ticket with the signed-in account. Cookie authentication requires the same Origin and X-CSRF-Token as other session writes. Repeating a receipt never changes its recorded author.';
      }
      if (
        operationId === 'get /v1/admin/support' ||
        operationId === 'get /v1/admin/support/{id}' ||
        operationId === 'post /v1/support/tickets/status'
      ) {
        const isQueue = operationId === 'get /v1/admin/support';
        const isPublicStatus =
          operationId === 'post /v1/support/tickets/status';
        operation.description = isPublicStatus
          ? 'Reads the ticket and reply using the private receipt. The response omits account identity.'
          : 'Administrators see all tickets. Staff with support.complaints can view complaint and ownership tickets, support.chat grants access to the other topics. Author contains the linked account’s current display name and role, or null when no account is linked.';
        if (isQueue)
          operation.parameters = [
            {
              name: 'after',
              in: 'query',
              schema: { type: 'string', format: 'uuid' },
            },
            {
              name: 'topic',
              in: 'query',
              schema: { type: 'string', enum: [...ticketTopics.options] },
            },
            {
              name: 'view',
              in: 'query',
              schema: { type: 'string', enum: ['desk'] },
              description:
                'Include answered tickets and public complaint listing previews, newest first.',
            },
          ];
        operation.responses[isPublicStatus ? '201' : '200'] = {
          description: isQueue
            ? 'Support tickets in the authorized topics'
            : 'Support ticket',
          headers: {
            'Cache-Control': {
              schema: { type: 'string', example: 'private, no-store' },
            },
          },
          content: {
            'application/json': {
              schema: z.toJSONSchema(
                isQueue
                  ? object({
                      items: z.array(deskSupportTicket),
                      nextCursor: uuid.nullable(),
                    })
                  : isPublicStatus
                    ? supportTicketStatus
                    : adminSupportTicket,
              ) as SchemaObject,
            },
          },
        };
        if (!isQueue)
          operation.responses['404'] = { description: 'Ticket not found.' };
      }
      if (operationId === 'post /v1/admin/support/{id}/reply') {
        operation.description =
          'An administrator or a staff member with the matching topic grant can answer a ticket once. The server verifies the active grant again before saving.';
      }
      if (operationId === 'get /v1/admin/feedback') {
        operation.description =
          'Administrator only. Newest first, with UUID as the tie-breaker. Delegated moderation permissions do not grant access.';
        operation.parameters = [
          {
            in: 'query',
            name: 'cursor',
            required: false,
            description:
              'Pass the opaque nextCursor returned by the previous page. It retains its position after deletion of that suggestion.',
            schema: { type: 'string', minLength: 64, maxLength: 64 },
          },
          {
            in: 'query',
            name: 'limit',
            required: false,
            schema: { type: 'integer', minimum: 1, maximum: 100, default: 25 },
          },
        ];
        operation.responses['200'] = {
          description:
            'Private suggestions with public account IDs. nextCursor is null on the last page.',
          content: {
            'application/json': {
              schema: z.toJSONSchema(
                object({
                  items: z.array(
                    object({
                      id: uuid,
                      message: z.string(),
                      createdAt: z.iso.datetime(),
                      authorId: z.string().regex(/^[1-9]\d*$/),
                    }),
                  ),
                  nextCursor: z.string().length(64).nullable(),
                }),
              ) as SchemaObject,
            },
          },
        };
      }
      if (
        operationId === 'patch /v1/account/contact-settings' ||
        operationId === 'delete /v1/account/contact-phones/{id}'
      ) {
        operation.responses['409'] = {
          description:
            'The change would leave a published or submitted listing without its last phone in calls-only mode. The owner can select a replacement before retrying.',
        };
      }
      if (operationId === 'put /v1/listings/{id}/contact-settings') {
        operation.responses['409'] = {
          description:
            'Another edit changed the selection since expectedPhoneIds. Reload the current selection and confirm the intended numbers.',
        };
      }
      if (operationId === 'post /v1/account/contact-phones') {
        operation.responses['409'] = {
          description:
            'The number is already the primary phone or both additional contact slots are in use.',
        };
      }
      if (allowsOptionalIdempotency)
        operation.responses['409'] = {
          description: 'The same key was already used for a different message.',
        };
      if (isListingInquiry) {
        operation.responses['403'] = {
          description:
            'Forbidden, invalid CSRF, or LISTING_MESSAGES_DISABLED when the seller accepts only calls on the listing.',
        };
      }
      if (operationId === 'get /v1/listings/{id}/manage') {
        delete operation.responses['200'];
        operation.responses['204'] = {
          description:
            'The verified seller may manage this listing through the cabinet.',
          headers: {
            'X-Raui-Listing-Owner': {
              description: 'Whether the current actor is the listing seller.',
              schema: { type: 'boolean' },
            },
          },
        };
      }
      if (operationId === 'get /v1/listings') {
        const metroMinutes = {
          oneOf: [{ type: 'number' }, { type: 'string', nullable: true }],
        };
        operation.parameters = [
          {
            in: 'query',
            name: 'q',
            description: 'Address or title substring, or a full listing UUID',
            schema: { type: 'string', maxLength: 200 },
          },
          {
            in: 'query',
            name: 'deal',
            schema: { type: 'string', enum: ['sale', 'rent'] },
          },
          {
            in: 'query',
            name: 'status',
            schema: {
              type: 'string',
              enum: [
                'draft',
                'processing',
                'moderation',
                'published',
                'paused',
                'rejected',
                'archived',
                'sold',
                'rented',
              ],
            },
          },
          {
            in: 'query',
            name: 'after',
            schema: { type: 'string', format: 'uuid' },
          },
          {
            in: 'query',
            name: 'limit',
            schema: { type: 'integer', minimum: 1, maximum: 100, default: 20 },
          },
        ];
        operation.responses['200'] = {
          description:
            'Accessible cabinet listings with property details and metro stations. Missing address context is null and no stations are represented by an empty array.',
          content: {
            'application/json': {
              schema: {
                type: 'array',
                items: {
                  type: 'object',
                  required: [
                    'id',
                    'address',
                    'area',
                    'floor',
                    'rooms',
                    'floors',
                    'living_area',
                    'unpublished_at',
                    'cabinet_locality',
                    'cabinet_latitude',
                    'cabinet_longitude',
                    'cabinet_metro',
                    'photo_ids',
                    'daily_views',
                  ],
                  properties: {
                    id: { type: 'string', format: 'uuid' },
                    address: { type: 'string' },
                    category_code: { type: 'string' },
                    room_area: { type: 'string', nullable: true },
                    area: { type: 'string', nullable: true },
                    floor: { type: 'string', nullable: true },
                    rooms: { type: 'string', nullable: true },
                    floors: { type: 'string', nullable: true },
                    living_area: { type: 'string', nullable: true },
                    unpublished_at: {
                      type: 'string',
                      format: 'date-time',
                      nullable: true,
                      description:
                        'End of the latest publication, capped at its expiry even if the worker runs late. Null for active listings or when no end can be established.',
                    },
                    cabinet_locality: { type: 'string', nullable: true },
                    cabinet_latitude: { type: 'number', nullable: true },
                    cabinet_longitude: { type: 'number', nullable: true },
                    cabinet_metro: {
                      type: 'array',
                      maxItems: 4,
                      description:
                        'Stations in the order saved on the property.',
                      items: {
                        type: 'object',
                        required: ['name', 'walk_minutes', 'transit_minutes'],
                        properties: {
                          name: { type: 'string' },
                          walk_minutes: metroMinutes,
                          transit_minutes: metroMinutes,
                        },
                      },
                    },
                    cover_photo_id: {
                      type: 'string',
                      format: 'uuid',
                      nullable: true,
                      description: 'First ready photo with a small variant.',
                    },
                    photo_ids: {
                      type: 'array',
                      items: { type: 'string', format: 'uuid' },
                      description:
                        'Ready photos with a small variant in display order, cover first. Empty when none are available.',
                    },
                    views: {
                      type: 'integer',
                      minimum: 0,
                      description: 'Recorded views over the last 14 days',
                    },
                    daily_views: {
                      type: 'array',
                      nullable: true,
                      minItems: 14,
                      maxItems: 14,
                      items: { type: 'integer', minimum: 0 },
                      description:
                        'Daily view counts in UTC, oldest first through today. Days without views are zero. Null without access to the listing report.',
                    },
                    contact_reveals: {
                      type: 'integer',
                      minimum: 0,
                      description:
                        'Recorded contact requests over the last 14 days',
                    },
                    recorded_views: {
                      type: 'integer',
                      minimum: 0,
                      nullable: true,
                      description:
                        'Author-only views from retained history and subsequent activity.',
                    },
                    lifetime_inquiries: {
                      type: 'integer',
                      minimum: 0,
                      nullable: true,
                      description:
                        'Author-only number of unique buyer threads.',
                    },
                    recorded_favorite_additions: {
                      type: 'integer',
                      minimum: 0,
                      nullable: true,
                      description:
                        'Author-only favorite additions since tracking began.',
                    },
                    recorded_call_clicks: {
                      type: 'integer',
                      minimum: 0,
                      nullable: true,
                      description:
                        'Author-only telephone-link activations since tracking began.',
                    },
                  },
                  additionalProperties: true,
                },
              },
            },
          },
        };
      }
      if (operationId === 'post /v1/listings/{id}/confirm-availability') {
        operation.summary =
          'Confirm availability as the author without republishing the listing';
        operation.responses['201'] = {
          description: 'Availability confirmed by author',
          content: {
            'application/json': {
              schema: z.toJSONSchema(
                object({
                  availabilityConfirmedAt: z.iso.datetime(),
                }),
              ) as SchemaObject,
            },
          },
        };
        operation.responses['409'] = {
          description: 'Stale version or inactive listing',
        };
      }
      if (operationId === 'post /v1/listings/{id}/renew') {
        operation.summary = 'Refresh an active listing for 30 days from now';
        operation.responses['409'] = {
          description: 'Stale version, expired term or inactive listing',
        };
      }
      if (operationId === 'get /v1/listings/personal-stats') {
        const count = z.number().int().nonnegative();
        const statusCounts = Object.fromEntries(
          Object.keys(transitions).map((status) => [status, count]),
        );
        const schema = object({
          windowDays: z.literal(14),
          listings: count,
          views: count,
          reveals: count,
          leads: count.describe('New inquiry threads over the same period'),
          statuses: object(statusCounts),
          daily: z
            .array(
              object({
                date: z.iso.date(),
                views: count,
                reveals: count,
                leads: count,
                publishedListings: count
                  .nullable()
                  .describe(
                    'Personal listings with an active publication at the end of that UTC date, or at request time for today. Null when the historical publication record is incomplete.',
                  ),
              }),
            )
            .length(14),
        });
        operation.responses['200'] = {
          description:
            'Signed-in agent’s personal listings and unfinished personal forms by current cabinet status. Views, contact reveals and new inquiry threads cover 14 UTC calendar dates including today. Daily counts are ordered oldest to newest, with zeros for days without activity.',
          content: {
            'application/json': {
              schema: z.toJSONSchema(schema) as SchemaObject,
            },
          },
        };
      }
      if (operationId === 'get /v1/listings/summary') {
        const count = { type: 'integer', minimum: 0 } as const;
        operation.responses['200'] = {
          description:
            'Accessible listings across all statuses plus the caller’s unfinished personal forms. Agents can read these counts with an incomplete profile. Pending sellers can read their own personal inventory only. Approved agencies with a verified email can read them before phone verification. Rent includes long-term and short-term offers.',
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: [
                  'total',
                  'sale',
                  'rent',
                  'active',
                  'drafts',
                  'removed',
                  'archived',
                  'needsAction',
                ],
                properties: {
                  total: count,
                  sale: count,
                  rent: count,
                  active: count,
                  drafts: count,
                  removed: count,
                  archived: count,
                  needsAction: count,
                },
                additionalProperties: false,
              },
            },
          },
        };
      }
      if (operationId === 'get /v1/account/listing-marks') {
        operation.responses['200'] = {
          description:
            'Personal bookmarks and notes. Only the listing author receives private counts.',
          content: {
            'application/json': {
              schema: z.toJSONSchema(
                z.array(
                  z.object({
                    id: uuid,
                    favorite: z.boolean(),
                    note: z.string().nullable(),
                    ownerMetrics: z
                      .object({
                        favorites: z.number().int(),
                        contactReveals: z.number().int(),
                      })
                      .nullable(),
                  }),
                ),
              ) as SchemaObject,
            },
          },
        };
      }
      if (
        operationId === 'get /v1/account/listing-drafts' ||
        operationId === 'get /v1/account/listing-drafts/page' ||
        operationId === 'get /v1/account/listing-drafts/{id}' ||
        operationId === 'put /v1/account/listing-drafts/{id}'
      ) {
        operation.responses['200'] = {
          description:
            method === 'get'
              ? 'Unfinished listing forms saved by the signed-in seller'
              : 'Saved form with its current version',
          content: {
            'application/json': {
              schema: z.toJSONSchema(
                path.endsWith('/page')
                  ? draftPage
                  : path.endsWith('/{id}')
                    ? savedListingForm
                    : z.array(savedListingForm),
              ) as SchemaObject,
            },
          },
        };
        if (method === 'put')
          operation.responses['404'] = {
            description:
              'No form draft owned by this seller with the requested ID',
          };
      }
      if (
        operationId === 'put /v1/account/listing-drafts/{id}' ||
        operationId === 'post /v1/listings' ||
        operationId === 'patch /v1/listings/{id}' ||
        operationId === 'post /v1/listings/{id}/transitions'
      ) {
        operation.responses['409'] = {
          description: `Version or state conflict, or a seller would exceed ${listingDraftLimit} saved drafts across unfinished forms and draft listings. Edits and identical retries of existing drafts do not consume another slot.`,
          content: {
            'application/json': {
              examples: {
                draftLimitExceeded: {
                  value: {
                    code: 'LISTING_DRAFT_LIMIT_EXCEEDED',
                    limit: listingDraftLimit,
                  },
                },
              },
            },
          },
        };
      }
      if (operationId === 'patch /v1/structures/buildings/{id}') {
        operation.responses['200'] = {
          description: 'Updated planned date, explicit status, and version',
          content: {
            'application/json': {
              schema: z.toJSONSchema(
                buildingCompletionResponse,
              ) as SchemaObject,
            },
          },
        };
        operation.responses['404'] = { description: 'Building missing' };
        operation.responses['409'] = {
          description: 'Stale building version or reused idempotency key',
        };
      }
      if (operationId === 'get /v1/account/listing-drafts/page') {
        operation.description =
          'Personal unfinished form summaries. Approved agencies with a verified email can read this page before phone verification.';
        operation.parameters = [
          ...(operation.parameters ?? []),
          ...['q', 'deal', 'status', 'after'].map((name) => ({
            in: 'query',
            name,
            schema: { type: 'string' as const },
          })),
          {
            in: 'query',
            name: 'limit',
            schema: { type: 'integer', minimum: 1, maximum: 100, default: 20 },
          },
        ];
      }
      if (operationId === 'delete /v1/account/listing-drafts/{id}') {
        operation.responses['204'] = {
          description: 'Unfinished draft deleted',
        };
        operation.responses['404'] = {
          description: 'No draft owned by this seller with this ID',
        };
        operation.responses['409'] = {
          description: 'Draft changed or already linked to a listing',
        };
      }
      if (feedReads[operationId]) {
        if (path === adminFeeds)
          operation.parameters = [
            ...(operation.parameters ?? []),
            {
              in: 'query',
              name: 'after',
              description:
                'Exclusive source ID; each page contains at most 100 rows.',
              schema: { type: 'string', format: 'uuid' },
            },
          ];
        if (path === adminFeeds + '/{id}/trust')
          operation.responses['409'] = {
            description:
              'Stale source version or source is ineligible for approval. Reload the source list before another decision.',
          };
        if (method === 'post' && path.endsWith('/link'))
          operation.responses['400'] = {
            description:
              'Invalid feed link. A valid HTTPS address on a host that needs administrator approval returns code feed_host_not_approved.',
          };
        operation.responses[method === 'post' ? '201' : '200'] = {
          description:
            method === 'post'
              ? 'Saved link and queued preview'
              : path.startsWith(adminFeeds)
                ? 'Administrative feed trust status'
                : 'XML source or import report',
          content: {
            'application/json': {
              schema: z.toJSONSchema(feedReads[operationId]!) as SchemaObject,
            },
          },
        };
        if (path.endsWith('/comparison')) {
          operation.description =
            'Compares this successful managed XML publication with the preceding successful publication of the same source version. A missing row records file membership only. Prices are historical RUB amounts. Counts cover all changes before filtering.';
          operation.parameters = [
            ...(operation.parameters ?? []),
            {
              in: 'query',
              name: 'limit',
              schema: {
                type: 'integer',
                minimum: 1,
                maximum: 100,
                default: 20,
              },
            },
            {
              in: 'query',
              name: 'kind',
              schema: {
                type: 'string',
                enum: ['added', 'missing', 'returned', 'price_changed'],
              },
            },
            {
              in: 'query',
              name: 'after',
              description:
                'Opaque cursor returned for the same report and filter.',
              schema: { type: 'string', maxLength: 4096 },
            },
          ];
        }
        if (path.endsWith('/items'))
          operation.parameters = [
            ...(operation.parameters ?? []),
            { in: 'query', name: 'errorsOnly', schema: { type: 'boolean' } },
            {
              in: 'query',
              name: 'limit',
              schema: {
                type: 'integer',
                minimum: 1,
                maximum: 200,
                default: 50,
              },
            },
            {
              in: 'query',
              name: 'after',
              schema: { type: 'string', maxLength: 200 },
            },
          ];
      }
      if (operationId === 'get /v1/listings/{id}/history') {
        const historyWindow =
          'The 200 most recent listing events at most, returned in ascending event ID order.';
        operation.description = historyWindow;
        operation.responses['200'] = { description: historyWindow };
      }
      if (operationId === 'get /v1/listings/{id}/public') {
        operation.responses['200'] = {
          description: 'Published listing with any declared public deal terms',
          content: {
            'application/json': {
              schema: {
                type: 'object',
                properties: {
                  newBuild: z.toJSONSchema(
                    publicNewBuildFactsSchema,
                  ) as SchemaObject,
                  houseOffer: { type: 'string', enum: ['whole', 'part'] },
                  commercialLeaseType: commercialLeaseTypeOpenApi,
                  bonusHighlightUntil: {
                    type: 'string',
                    format: 'date-time',
                    description:
                      'Present while the current publication is highlighted using promotion bonuses.',
                  },
                  property: {
                    type: 'object',
                    properties: {
                      region_code: {
                        type: 'string',
                        nullable: true,
                        description:
                          'Configured region of the public property address.',
                      },
                      district: { type: 'string', nullable: true },
                      attributes: { type: 'object', ...roomAttributesOpenApi },
                    },
                  },
                  contact: z.toJSONSchema(publicContact) as SchemaObject,
                  availabilityConfirmedAt: {
                    type: 'string',
                    format: 'date-time',
                  },
                  version: { type: 'integer', minimum: 1 },
                  sellerType: {
                    type: 'string',
                    enum: ['owner', 'agent', 'agency', 'developer', 'other'],
                    description:
                      'Public advertiser type, including when no public profile is visible.',
                  },
                  professionals: {
                    type: 'array',
                    maxItems: 2,
                    items: {
                      type: 'object',
                      required: [
                        'id',
                        'name',
                        'kind',
                        'imageId',
                        'showRating',
                        'activeListings',
                        ...Object.keys(publicReputation),
                      ],
                      properties: {
                        id: { type: 'string', format: 'uuid' },
                        name: { type: 'string' },
                        kind: { type: 'string', enum: ['agent', 'agency'] },
                        showRating: { type: 'boolean' },
                        activeListings: {
                          type: 'integer',
                          minimum: 0,
                          description:
                            'Active public listings in this profile across all regions and deals.',
                        },
                        ...Object.fromEntries(
                          Object.entries(publicReputation).map(
                            ([key, value]) => [
                              key,
                              z.toJSONSchema(value) as SchemaObject,
                            ],
                          ),
                        ),
                        registeredMonth: {
                          type: 'string',
                          pattern: '^[0-9]{4}-(0[1-9]|1[0-2])$',
                          nullable: true,
                          description:
                            'Registration month of the publicly listed agent.',
                        },
                        imageId: {
                          type: 'string',
                          format: 'uuid',
                          nullable: true,
                        },
                      },
                    },
                  },
                  media: z.toJSONSchema(publicListingMedia) as SchemaObject,
                  externalMedia: z.toJSONSchema(
                    listingExternalMedia,
                  ) as SchemaObject,
                  contactName: { type: 'string', maxLength: 100 },
                  clientCommission: {
                    type: 'object',
                    required: ['type', 'amount'],
                    properties: {
                      type: { type: 'string', enum: ['percent', 'fixed'] },
                      amount: { type: 'number', minimum: 0 },
                    },
                  },
                  saleTerms: {
                    type: 'object',
                    additionalProperties: false,
                    properties: {
                      saleType: {
                        type: 'string',
                        enum: ['direct', 'alternative'],
                      },
                      ownershipPeriod: {
                        type: 'string',
                        enum: ['Менее 3 лет', 'От 3 до 5 лет', 'Более 5 лет'],
                      },
                      ownerCount: { type: 'string', enum: ['1', '2', '3+'] },
                      registeredResidents: {
                        type: 'string',
                        enum: ['0', '1', '2', '3+'],
                      },
                      negotiable: { type: 'boolean' },
                    },
                  },
                  partnerCommission: {
                    type: 'object',
                    required: ['type', 'amount'],
                    additionalProperties: false,
                    properties: {
                      type: { type: 'string', enum: ['percent', 'fixed'] },
                      amount: {
                        type: 'number',
                        exclusiveMinimum: 0,
                        multipleOf: 0.01,
                      },
                    },
                  },
                  rentalTerms: {
                    type: 'object',
                    additionalProperties: false,
                    properties: {
                      ...commercialRentalProperties,
                      ...shortRentTimeProperties,
                      deposit: {
                        type: 'number',
                        minimum: 0,
                        maximum: 999999999,
                      },
                      ...rentalPaymentProperties,
                      childrenPolicy: { type: 'string', enum: ['Да', 'Нет'] },
                      petsPolicy: { type: 'string', enum: ['Да', 'Нет'] },
                      smokingPolicy: { type: 'string', enum: ['Да', 'Нет'] },
                      longRentDuration: z.toJSONSchema(
                        longRentDurationSchema.describe(
                          'Included only when specified for a long-term rental.',
                        ),
                      ) as SchemaObject,
                      availableFrom: { type: 'string', format: 'date' },
                      availableUntil: { type: 'string', format: 'date' },
                      guestCapacity: {
                        type: 'integer',
                        minimum: 1,
                        maximum: 9999,
                      },
                      minimumNights: {
                        type: 'integer',
                        minimum: 1,
                        maximum: 365,
                      },
                    },
                  },
                },
              },
            },
          },
        };
      }
      if (
        [
          'get /v1/auth/verification/phone/capabilities',
          'post /v1/auth/verification/phone/otp',
          'post /v1/auth/verification/phone/otp/confirm',
        ].includes(operationId)
      ) {
        operation.description =
          'Own-account phone verification for active pending or approved accounts; private, no-store. Contact verification never grants registration approval.';
        const json = (schema: SchemaObject, description: string) => ({
          description,
          content: { 'application/json': { schema } },
        });
        const strict = (
          properties: Record<string, SchemaObject>,
        ): SchemaObject => ({
          type: 'object',
          additionalProperties: false,
          required: Object.keys(properties),
          properties,
        });
        if (method === 'get') {
          operation.responses['200'] = json(
            strict({
              numericOtp: strict({
                available: { type: 'boolean' },
                reason: {
                  type: 'string',
                  enum: ['available', 'disabled', 'unconfigured'],
                },
              }),
              legacyToken: strict({
                available: { type: 'boolean', enum: [true] },
              }),
            }),
            'Configuration availability, never proof of provider health or SMS delivery',
          );
        } else if (path.endsWith('/confirm')) {
          operation.responses['201'] = json(
            strict({ verified: { type: 'boolean', enum: [true] } }),
            'Phone verified after committed contact update',
          );
          operation.responses['400'] = {
            description:
              'Invalid, wrong-user, consumed or expired challenge: phone_otp_invalid. No attempt count is exposed.',
          };
          operation.responses['409'] = {
            description:
              'Claimed phone unavailable: phone_otp_contact_unavailable. No account details are exposed.',
          };
        } else {
          const receipt = strict({
            challengeId: { type: 'string', format: 'uuid' },
            expiresAt: { type: 'string', format: 'date-time' },
            resendAfter: { type: 'string', format: 'date-time' },
            delivery: {
              type: 'string',
              enum: ['accepted', 'unavailable', 'unknown'],
            },
          });
          receipt.properties!.deliveryStatus = {
            type: 'boolean',
            enum: [true],
          };
          operation.responses['201'] = json(
            receipt,
            'Durable challenge allocation. deliveryStatus=true enables optional status polling. Replay causes no new dispatch.',
          );
          operation.responses['409'] = {
            description: 'Idempotency key reused with a different phone',
          };
          operation.responses['429'] = {
            ...json(
              {
                oneOf: [
                  strict({
                    code: { type: 'string', enum: ['phone_otp_rate_limited'] },
                    limitReason: {
                      type: 'string',
                      enum: ['cooldown', 'hourly', 'daily'],
                    },
                    message: { type: 'string' },
                    retryAfterSeconds: { type: 'integer', minimum: 1 },
                  }),
                  strict({
                    code: { type: 'string', enum: ['phone_otp_locked'] },
                    message: { type: 'string' },
                    retryAfterSeconds: { type: 'integer', minimum: 1 },
                  }),
                ],
              },
              'Cooldown, rolling send quota or verification lock',
            ),
            headers: {
              'Retry-After': {
                schema: { type: 'integer', minimum: 1 },
                description: 'Seconds until retry',
              },
            },
          };
          operation.responses['503'] = {
            description:
              'Numeric OTP disabled or unconfigured: phone_otp_unavailable. No challenge, send event or dispatch is created.',
          };
        }
      }
      if (operationId === 'get /v1/commerce/bonus-tariffs') {
        operation.responses['200'] = {
          description:
            'Public bonus promotion catalogue. No account data or payment information.',
          content: {
            'application/json': {
              schema: z.toJSONSchema(bonusTariffsResponse) as SchemaObject,
            },
          },
        };
      }
      if (operationId === 'get /v1/account/wallet') {
        operation.parameters = [
          {
            in: 'query',
            name: 'before',
            required: false,
            schema: { type: 'string', format: 'uuid' },
          },
        ];
        operation.responses['200'] = {
          description:
            'Own posted balance, private transaction history and granted placement packages. Amounts are decimal strings in kopeks.',
          content: {
            'application/json': {
              schema: z.toJSONSchema(walletResponse) as SchemaObject,
            },
          },
        };
      }
      if (
        operationId === 'get /v1/account/promotion-credits' ||
        operationId === 'post /v1/account/promotion-credits/activate'
      ) {
        const read = method === 'get';
        operation.responses[read ? '200' : '201'] = {
          description: read
            ? 'Gift credits and current listing promotions for the approved seller.'
            : 'A promotion paid with gift credits, with its active period or bump cooldown.',
          headers: {
            'Cache-Control': {
              schema: { type: 'string', example: 'private, no-store' },
            },
          },
          content: {
            'application/json': {
              schema: z.toJSONSchema(
                read ? bonusCreditsResponse : bonusActivationResponse,
              ) as SchemaObject,
            },
          },
        };
        if (!read)
          operation.responses['409'] = {
            description:
              'Insufficient credits, an ineligible listing, an active promotion, or unavailable showcase capacity.',
            content: {
              'application/json': {
                schema: z.toJSONSchema(bonusConflictResponse) as SchemaObject,
              },
            },
          };
      }
      if (
        operationId === 'get /v1/account/notifications' ||
        operationId === 'post /v1/account/notifications/{id}/read'
      ) {
        const decimalId: SchemaObject = {
          type: 'string',
          pattern: '^[1-9][0-9]{0,18}$',
          description:
            'Exact positive PostgreSQL bigint decimal string, at most 9223372036854775807; never a JavaScript number',
        };
        operation.description =
          'Owned account inbox. Support ticket references and unreadSupportCount are visible only to current authorized administrators. Message behavior is preserved. Immediate in-app subscription rows require current consent/channel/preferences, subscription version and latest full-public listing state; unavailable events are neutral. Daily digest is not implemented. Authorization is point-in-time; already received content cannot be recalled.';
        if (method === 'get') {
          const common: Record<string, SchemaObject> = {
            id: decimalId,
            read_at: { type: 'string', format: 'date-time', nullable: true },
            created_at: { type: 'string', format: 'date-time' },
          };
          const shape = (
            properties: Record<string, SchemaObject>,
            optional: string[] = [],
          ): SchemaObject => ({
            type: 'object',
            additionalProperties: false,
            required: Object.keys(properties).filter(
              (name) => !optional.includes(name),
            ),
            properties,
          });
          const priceEvent = shape({
            kind: { type: 'string', enum: ['price_drop'] },
            previousPriceMinor: {
              type: 'integer',
              minimum: 1,
              maximum: Number.MAX_SAFE_INTEGER,
            },
            priceMinor: {
              type: 'integer',
              minimum: 1,
              maximum: Number.MAX_SAFE_INTEGER,
            },
          });
          const availabilityEvent = shape({
            kind: { type: 'string', enum: ['availability'] },
            available: { type: 'boolean' },
          });
          operation.parameters = [
            {
              in: 'query',
              name: 'cursor',
              required: false,
              schema: decimalId,
              description:
                'Exclusive last scanned raw id. An empty filtered page may still have a cursor.',
            },
            {
              in: 'query',
              name: 'limit',
              required: false,
              schema: { type: 'integer', minimum: 1, maximum: 50, default: 20 },
            },
          ];
          operation.responses['200'] = {
            description: 'Safe current inbox rows and advancing raw cursor',
            content: {
              'application/json': {
                schema: shape(
                  {
                    items: {
                      type: 'array',
                      items: {
                        oneOf: [
                          shape({
                            ...common,
                            kind: { type: 'string', enum: ['support.ticket'] },
                            ticket_id: { type: 'string', format: 'uuid' },
                          }),
                          shape({
                            ...common,
                            kind: { type: 'string', enum: ['message'] },
                            thread_id: { type: 'string', format: 'uuid' },
                          }),
                          shape({
                            ...common,
                            kind: {
                              type: 'string',
                              enum: ['subscription.listing.price_drop'],
                            },
                            listing_id: { type: 'string', format: 'uuid' },
                            event: priceEvent,
                          }),
                          shape({
                            ...common,
                            kind: {
                              type: 'string',
                              enum: ['subscription.listing.availability'],
                            },
                            listing_id: { type: 'string', format: 'uuid' },
                            event: availabilityEvent,
                          }),
                        ],
                      },
                    },
                    cursor: { ...decimalId, nullable: true },
                    unreadSupportCount: {
                      type: 'integer',
                      minimum: 0,
                      description:
                        'Unread support ticket notifications owned by this administrator across all pages.',
                    },
                  },
                  ['unreadSupportCount'],
                ),
              },
            },
          };
        } else {
          operation.parameters = [
            ...(operation.parameters ?? []).filter(
              (parameter: ParameterObject | ReferenceObject) =>
                !(
                  'name' in parameter &&
                  parameter.name === 'id' &&
                  parameter.in === 'path'
                ),
            ),
            { name: 'id', in: 'path', required: true, schema: decimalId },
          ];
          operation.responses['404'] = {
            description:
              'Notification not owned or no longer eligible; read state unchanged',
          };
          operation.responses['201'] = {
            description:
              'Eligible notification marked read; repeated reads are idempotent',
          };
        }
      }
      if (path === '/v1/account/saved-searches/{id}/subscription') {
        operation.description =
          'Email opt-in for one owned saved search. The initial result set is never emailed. Editing the saved filters turns the subscription off.';
        operation.parameters = [
          ...(operation.parameters ?? []).filter(
            (parameter: ParameterObject | ReferenceObject) =>
              !(
                'name' in parameter &&
                parameter.in === 'path' &&
                parameter.name === 'id'
              ),
          ),
          {
            name: 'id',
            in: 'path',
            required: true,
            schema: { type: 'string', format: 'uuid' },
          },
        ];
        const status = operationId.startsWith('get ') ? '200' : '201';
        operation.responses[status] = {
          description:
            'Current opt-in, owned search version and verified email channel availability',
          content: {
            'application/json': {
              schema: {
                type: 'object',
                additionalProperties: false,
                required: ['enabled', 'version', 'emailAvailable'],
                properties: {
                  enabled: { type: 'boolean' },
                  version: { type: 'integer', minimum: 1 },
                  emailAvailable: { type: 'boolean' },
                },
              },
            },
          },
        };
        operation.responses['404'] = {
          description: 'Saved search does not exist for the current account',
        };
        if (status === '201') {
          operation.responses['400'] = {
            description:
              'Unsupported saved filters, invalid input, or verified email channel unavailable',
          };
          operation.responses['409'] = {
            description: 'Saved search version has changed',
          };
        }
      }
      if (path === '/v1/organizations/{id}/activity' && method === 'get') {
        operation.description =
          'UTC daily activity for the requested organization. Requires active membership. Null views or reveals indicate dates outside event retention.';
        operation.parameters = [
          ...(operation.parameters ?? []),
          {
            in: 'query',
            name: 'period',
            schema: {
              type: 'string',
              enum: ['1', '7', '14', '30', '180', '365', 'all'],
              default: '7',
            },
          },
          {
            in: 'query',
            name: 'offset',
            description:
              'Days before the current date. Must be zero for all history.',
            schema: { type: 'integer', minimum: 0, maximum: 3650, default: 0 },
          },
        ];
        operation.responses = {
          ...operation.responses,
          '200': {
            description: 'Report dates, recorded activity and event retention',
            content: {
              'application/json': {
                schema: z.toJSONSchema(
                  object({
                    retentionDays: z.number().int().positive(),
                    daily: z.array(
                      object({
                        date: z.iso.date(),
                        views: z.number().int().nonnegative().nullable(),
                        reveals: z.number().int().nonnegative().nullable(),
                        placements: z.number().int().nonnegative(),
                      }),
                    ),
                  }),
                ) as SchemaObject,
              },
            },
          },
        };
      }
      if (path.startsWith('/v1/account/listing-subscriptions')) {
        operation.description =
          'Own-account listing subscriptions. Favorites do not imply consent. Saving preferences does not establish delivery; worker/channel configuration and current preferences govern notifications.';
        if (path.includes('{id}')) {
          operation.parameters = [
            ...(operation.parameters ?? []).filter(
              (parameter: ParameterObject | ReferenceObject) =>
                !(
                  'name' in parameter &&
                  parameter.name === 'id' &&
                  parameter.in === 'path'
                ),
            ),
            {
              name: 'id',
              in: 'path',
              required: true,
              schema: { type: 'string', format: 'uuid' },
            },
          ];
          operation.responses['404'] = {
            description:
              'Listing unavailable for subscription, or subscription not owned by current account',
          };
        }
        if (operationId === 'get /v1/account/listing-subscriptions/{id}') {
          operation.responses['200'] = {
            description:
              'Own saved settings including a disabled subscription, or version zero for a first subscription.',
            content: {
              'application/json': {
                schema: {
                  oneOf: [
                    {
                      type: 'object',
                      required: ['version'],
                      additionalProperties: false,
                      properties: { version: { type: 'integer', enum: [0] } },
                    },
                    {
                      type: 'object',
                      required: [
                        'version',
                        'enabled',
                        'events',
                        'channels',
                        'frequency',
                      ],
                      properties: {
                        version: { type: 'integer', minimum: 1 },
                        enabled: { type: 'boolean' },
                        events: {
                          type: 'array',
                          items: {
                            type: 'string',
                            enum: ['price_drop', 'availability'],
                          },
                        },
                        channels: {
                          type: 'array',
                          items: { type: 'string', enum: ['in_app', 'email'] },
                        },
                        frequency: {
                          type: 'string',
                          enum: ['immediate', 'daily'],
                        },
                      },
                    },
                  ],
                },
              },
            },
          };
        }
        if (operationId === 'post /v1/account/listing-subscriptions/{id}') {
          operation.description +=
            ' Version zero (also the default for older clients) creates once. Editing or explicitly resuming a subscription requires its current version.';
          operation.responses['409'] = {
            description:
              'Preferences have changed. Reload the form and confirm the settings again.',
          };
        }
        if (path.endsWith('/disable')) {
          operation.responses['409'] = {
            description:
              'Stale subscription version; reload current preferences',
          };
          operation.responses['201'] = {
            description:
              'Subscription disabled for current account. After successful disable, no new transport attempts for the previous subscription start. Messages already accepted by the provider cannot be recalled.',
          };
        }
      }
      if (operationId === 'patch /v1/organizations/{id}/members')
        operation.description =
          'Organization owner/admin membership management. New and inactive members must accept an invitation before activation. Deactivation preserves the stored role, removes organization access and permanently revokes active partner clients created by that member. Reactivation does not restore prior credentials; reactivation or any role change revokes legacy active clients. Create a new partner client explicitly after the membership change.';
      if (
        !path.endsWith('/register') &&
        (path.includes('/email-invitations') ||
          path.includes('/organization-email-invitations'))
      ) {
        const validation = path.endsWith('/validate');
        const schema = validation
          ? emailInvitationValidation
          : method === 'get'
            ? emailInvitationList
            : path.endsWith('/preview')
              ? emailInvitationPreview
              : emailInvitationStatus;
        const status = validation || method === 'get' ? '200' : '201';
        operation.responses[status] = {
          description: validation
            ? 'Whether the emailed token is still eligible for onboarding. No recipient or agency data is returned.'
            : 'Private agency email invitation status for the manager or verified recipient.',
          content: {
            'application/json': {
              schema: z.toJSONSchema(schema) as SchemaObject,
            },
          },
        };
      }
      if (operationId === 'get /v1/account/publication-quota') {
        const required = [
          'applies',
          'limit',
          'publishedObjects',
          'remaining',
          'monthly',
        ];
        operation.description =
          'Own-account informational capacity. Owners may have one published listing across all sources; drafts and nonpublic offers consume no active slot. Each transition into publication counts toward three publications per Moscow calendar month. Existing over-limit publications are preserved. This snapshot does not reserve publication capacity.';
        operation.responses['200'] = {
          description:
            'Current owner capacity, or null quota fields for other roles',
          content: {
            'application/json': {
              schema: {
                oneOf: [
                  {
                    type: 'object',
                    additionalProperties: false,
                    required,
                    properties: {
                      applies: { type: 'boolean', enum: [true] },
                      limit: { type: 'integer', enum: [1] },
                      publishedObjects: { type: 'integer', minimum: 0 },
                      remaining: {
                        type: 'integer',
                        minimum: 0,
                        maximum: 1,
                        description:
                          'Effective capacity constrained by both unexpired active publications and the Moscow calendar month.',
                      },
                      monthly: {
                        type: 'object',
                        additionalProperties: false,
                        required: ['limit', 'used', 'remaining', 'resetsAt'],
                        properties: {
                          limit: { type: 'integer', enum: [3] },
                          used: { type: 'integer', minimum: 0 },
                          remaining: {
                            type: 'integer',
                            minimum: 0,
                            maximum: 3,
                          },
                          resetsAt: {
                            type: 'string',
                            format: 'date-time',
                            description:
                              'First instant of the next Moscow calendar month, in UTC.',
                          },
                        },
                      },
                    },
                  },
                  {
                    type: 'object',
                    additionalProperties: false,
                    required,
                    properties: {
                      applies: { type: 'boolean', enum: [false] },
                      limit: { type: 'integer', nullable: true, enum: [null] },
                      publishedObjects: {
                        type: 'integer',
                        nullable: true,
                        enum: [null],
                      },
                      remaining: {
                        type: 'integer',
                        nullable: true,
                        enum: [null],
                      },
                      monthly: { type: 'object', nullable: true, enum: [null] },
                    },
                  },
                ],
              },
            },
          },
        };
      }
      if (operationId === 'post /v1/admin/moderation/{id}/decision') {
        operation.responses['409'] = {
          description:
            'Stale case/version or owner publication quota exceeded. A quota denial leaves the current case pending; staff may retry after capacity is released.',
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['statusCode', 'message'],
                properties: {
                  statusCode: { type: 'integer', enum: [409] },
                  message: { type: 'string' },
                  code: {
                    type: 'string',
                    enum: ['OWNER_PUBLICATION_QUOTA_EXCEEDED'],
                  },
                  error: { type: 'string' },
                },
              },
            },
          },
        };
      }
      const staffFirstFactor =
        operationId === 'post /v1/auth/staff-sign-in/password' ||
        operationId === 'post /v1/auth/staff-sign-in/sms/confirm';
      if (
        staffFirstFactor ||
        [
          'post /v1/auth/register',
          'post /v1/auth/social/register',
          'post /v1/auth/phone-sign-in/register',
          'post /v1/auth/login',
          'post /v1/auth/staff-sign-in/confirm',
          'post /v1/auth/email-sign-in/confirm',
          'post /v1/auth/organization-email-invitations/register',
          'post /v1/auth/password',
          'get /v1/auth/me',
        ].includes(operationId)
      ) {
        if (operationId === 'post /v1/auth/email-sign-in/confirm')
          operation.responses['428'] = {
            description:
              'A proven code for a new email requires a name and acceptance of the current registration documents. Retry the same code with displayName and acceptance.',
          };
        const userSchema: SchemaObject = {
          type: 'object',
          required: [
            'id',
            'public_id',
            'email',
            'display_name',
            'role',
            'active',
            'registration_approval_state',
            'documentsAccepted',
            ...(operationId === 'get /v1/auth/me'
              ? ['listing_contact_ready']
              : []),
          ],
          additionalProperties: false,
          properties: {
            id: { type: 'string', format: 'uuid' },
            public_id: {
              type: 'string',
              pattern: '^[1-9][0-9]*$',
              description:
                'Permanent numeric identifier, encoded as a string; not an authentication secret',
            },
            email: { type: 'string', format: 'email' },
            display_name: { type: 'string' },
            family_name: { type: 'string', maxLength: 60 },
            patronymic: { type: 'string', maxLength: 60 },
            documentsAccepted: { type: 'boolean' },
            role: {
              type: 'string',
              enum: ['buyer', 'owner', 'agent', 'agency', 'developer', 'admin'],
            },
            active: { type: 'boolean' },
            registration_approval_state: {
              type: 'string',
              enum: ['pending', 'approved', 'rejected'],
            },
            registration_approval_reason: { type: 'string', nullable: true },
            staffReadPermissions: {
              type: 'array' as const,
              items: {
                type: 'string' as const,
                enum: [
                  'moderation.read',
                  'registration.read',
                  ...moderatorScopes,
                ],
              },
              description:
                'Delegated queue navigation for this account. Each queue checks the current permission and any required second factor.',
            },
            phone_sign_in_enrolled_at: {
              type: 'string',
              format: 'date-time',
              nullable: true,
            },
            phone: { type: 'string', nullable: true },
            email_verified_at: {
              type: 'string',
              format: 'date-time',
              nullable: true,
            },
            phone_verified_at: {
              type: 'string',
              format: 'date-time',
              nullable: true,
            },
            created_at: { type: 'string', format: 'date-time' },
            updated_at: { type: 'string', format: 'date-time' },
            ...(operationId === 'get /v1/auth/me'
              ? {
                  listing_contact_ready: { type: 'boolean' as const },
                  registrationAutoApproveEmail: { type: 'boolean' as const },
                  registrationPhoneRequired: { type: 'boolean' as const },
                  canChangeRole: { type: 'boolean' as const },
                  twoFactorEnabled: { type: 'boolean' as const, enum: [false] },
                  pendingEmailChange: {
                    ...pendingRegistrationEmail,
                    nullable: true,
                  },
                  passwordChangeMode: {
                    type: 'string' as const,
                    enum: ['current-password', 'recent-code', 'recovery-link'],
                  },
                }
              : {}),
          },
        };
        const passwordRegistration = operationId === 'post /v1/auth/register';
        const invitedRegistration =
          operationId ===
          'post /v1/auth/organization-email-invitations/register';
        const registration =
          passwordRegistration ||
          operationId === 'post /v1/auth/social/register' ||
          operationId === 'post /v1/auth/phone-sign-in/register';
        operation.responses[operationId.startsWith('post') ? '201' : '200'] = {
          description: staffFirstFactor
            ? 'An HttpOnly staff session cookie and a CSRF token by default. When staff TOTP is required this returns only a five-minute, single-use ticket for staff-sign-in/confirm.'
            : invitedRegistration
              ? 'Pending account session for the address in a valid agency invitation. Agency access requires SMS verification and acceptance.'
              : registration
                ? 'New account session in an HttpOnly cookie with its CSRF token.'
                : 'Account identity; public_id is informational only',
          content: {
            'application/json': {
              schema: staffFirstFactor
                ? {
                    oneOf: [
                      {
                        type: 'object',
                        additionalProperties: false,
                        required: ['user', 'csrfToken'],
                        properties: {
                          user: userSchema,
                          csrfToken: { type: 'string' },
                        },
                      },
                      z.toJSONSchema(
                        z.strictObject({
                          ticket: staffLoginConfirmSchema.shape.ticket,
                        }),
                      ) as SchemaObject,
                    ],
                  }
                : registration ||
                    invitedRegistration ||
                    operationId === 'post /v1/auth/login' ||
                    operationId === 'post /v1/auth/staff-sign-in/confirm' ||
                    operationId === 'post /v1/auth/password' ||
                    operationId === 'post /v1/auth/email-sign-in/confirm'
                  ? {
                      type: 'object',
                      required: [
                        'user',
                        'csrfToken',
                        ...(registration ? ['verificationDelivery'] : []),
                        ...(passwordRegistration
                          ? (userSchema.required ?? [])
                          : []),
                      ],
                      properties: {
                        ...(passwordRegistration ? userSchema.properties : {}),
                        ...(registration
                          ? {
                              verificationDelivery: {
                                type: 'string' as const,
                                enum: ['accepted', 'unavailable'],
                              },
                            }
                          : {}),
                        user: userSchema,
                        csrfToken: { type: 'string' },
                        ...(operationId === 'post /v1/auth/login'
                          ? {
                              sessionToken: {
                                type: 'string',
                                description: 'Bearer transport only',
                              },
                            }
                          : {}),
                      },
                    }
                  : userSchema,
            },
          },
        };
      }
      if (operationId === 'get /v1/search/recent') {
        operation.description =
          'Recent manually placed non-developer listings with photos and up to three live bonus showcase listings. Both use the requested region without cross-region fallback.';
        operation.responses['200'] = {
          description: 'Recent listings plus the optional promoted showcase.',
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['items'],
                properties: {
                  items: { type: 'array', items: { type: 'object' } },
                  showcase: {
                    type: 'array',
                    maxItems: 3,
                    items: { type: 'object' },
                  },
                },
              },
            },
          },
        };
        operation.parameters = [
          {
            name: 'regionCode',
            in: 'query',
            schema: { type: 'string' },
            description: 'Optional region of recently published listings.',
          },
        ];
      }
      if (operationId === 'get /v1/admin/overview') {
        operation.responses['200'] = {
          description:
            'Current staff queues by read grant. Administrators also see inventory across all statuses and current support and delivery queues. New listings, accounts and consenting browsers compare today with yesterday up to the same Moscow time. Browser comparison is null until covered. Metrika compares the last two complete Moscow dates. SMS statuses describe sign-in and primary verification requests created yesterday.',
          content: {
            'application/json': {
              schema: z.toJSONSchema(overviewResponse) as SchemaObject,
            },
          },
        };
      }
      if (operationId === 'get /v1/admin/moderation') {
        operation.description =
          'Pending publication, complaint and listing-edit cases ordered by creation time and case ID. A listing-edit case has state pending_edit and its own active_edit_id. Specialists with moderation.photo or moderation.text see only current, non-complaint submissions awaiting their part of the review. Their search is restricted to the visible fields.';
        operation.parameters = [
          {
            name: 'q',
            in: 'query',
            schema: { type: 'string', maxLength: 200 },
            description:
              'Exact listing or case ID, or a literal address or title substring.',
          },
          {
            name: 'after',
            in: 'query',
            schema: { type: 'string', format: 'uuid' },
            description: 'Continue after this case in queue order.',
          },
          {
            name: 'limit',
            in: 'query',
            schema: { type: 'integer', minimum: 1, maximum: 100, default: 100 },
          },
        ];
      }
      if (operationId === 'get /v1/admin/moderation/{id}/materials') {
        operation.description =
          'Full materials for an administrator or staff with moderation.read. canDecide reflects the current reviewer’s decision permission for this listing. For activeEdit cases, the listing and media describe the proposed revision while the published listing remains visible. A relocation includes property.originalAddress and property.proposedAddress. listing.externalMedia contains submitted video and tour links. Specialists get reviewScope and only their assigned content. Price and address require both photo and text scopes. Excludes private contacts, storage keys and authentication data.';
        operation.responses['200'] = {
          description: 'Review materials for the current case version.',
          headers: {
            'Cache-Control': {
              schema: { type: 'string', example: 'private, no-store' },
            },
          },
          content: {
            'application/json': {
              schema: z.toJSONSchema(moderationMaterials) as SchemaObject,
            },
          },
        };
      }
      if (operationId === 'post /v1/admin/users/{id}/password-reset') {
        operation.description =
          'Administrator only. Send a single-use 15-minute link to the active user’s verified email. Both expected fields are preconditions. Only the email on file is used. The existing password and sessions remain valid until confirmation. Requests are audited and throttled per recipient.';
        delete operation.responses['201'];
        operation.responses['200'] = {
          description: 'Mail provider accepted the reset request.',
          headers: {
            'Cache-Control': {
              schema: { type: 'string', example: 'no-store' },
            },
          },
          content: {
            'application/json': {
              schema: z.toJSONSchema(
                z.strictObject({ accepted: z.literal(true) }),
              ) as SchemaObject,
            },
          },
        };
        operation.responses['404'] = { description: 'User not found' };
        operation.responses['409'] = {
          description:
            'Administrator identity or recipient details changed, or email is not eligible',
        };
        operation.responses['429'] = {
          description:
            'Rate limit. Allow one minute between links and at most five requests per hour per recipient.',
          headers: {
            'Retry-After': { schema: { type: 'integer', minimum: 1 } },
          },
        };
        operation.responses['503'] = {
          description: 'Verification delivery unavailable',
        };
      }
      if (operationId === 'get /v1/admin/users') {
        operation.parameters = [
          {
            name: 'after',
            in: 'query',
            schema: { type: 'string', format: 'uuid' },
          },
          {
            name: 'staff',
            in: 'query',
            schema: { type: 'boolean' },
            description: 'Only administrators and delegated staff.',
          },
          {
            name: 'email',
            in: 'query',
            schema: { type: 'string', format: 'email' },
            description: 'Exact email, case-insensitive.',
          },
        ];
      }
      if (operationId === 'post /v1/admin/moderation/{id}/decision') {
        operation.description =
          'A specialist approval is recorded against this listing version. A partial response returns status=moderation and waitingFor=photo or text. The second approval still requires all publication checks. Rejection resolves the case.';
      }
      if (operationId.endsWith('/v1/admin/users/{id}/permissions')) {
        operation.description =
          'Administrators can grant or revoke a single permission, or replace the four moderator scopes atomically. Legacy moderation rights remain until explicitly revoked. Registration grants are untouched by bulk changes. Each change requires an audit reason and preserves account roles.';
      }
      if (path.startsWith('/v1/admin/registration-approvals')) {
        operation.description =
          method === 'post'
            ? 'Administrator or registration.decide staff: audited idempotent decision on pending registration; approval requires both verified contacts and active applicant. Authorization is rechecked before replay. No self-review.'
            : 'Administrator or registration.read staff: private registration queue and contact evidence; excludes credentials, tokens and sessions.';
      }
      if (
        operationId ===
          'get /v1/admin/moderation/{id}/media/{mediaId}/{variant}' ||
        operationId === 'get /v1/media/active-edit/{id}/{mediaId}/{variant}'
      ) {
        const draft = path.startsWith('/v1/media/active-edit/');
        operation.description = draft
          ? 'The authenticated draft author can preview a ready, nondiscarded staged image. No public access or storage keys.'
          : 'Administrator or staff with moderation.read may inspect ready images belonging to the current pending moderation case, including staged revision images. Staff with moderation.photo may inspect only images in their scoped queue. No public access or storage keys.';
        operation.parameters = [
          ...(operation.parameters ?? []).filter(
            (p: ParameterObject | ReferenceObject) =>
              !('name' in p && p.name === 'variant'),
          ),
          {
            name: 'variant',
            in: 'path',
            required: true,
            schema: {
              type: 'string',
              enum: ['thumb', 'small', 'large', 'avif'],
            },
          },
        ];
        operation.responses['200'] = {
          description: draft
            ? 'Ready image for the author’s private edit draft; private, no-store'
            : 'Ready image for the current pending moderation case; private, no-store',
          ...(draft && {
            headers: {
              'Cache-Control': {
                schema: { type: 'string', example: 'private, no-store' },
              },
            },
          }),
          content: {
            'image/webp': { schema: { type: 'string', format: 'binary' } },
            'image/avif': { schema: { type: 'string', format: 'binary' } },
          },
        };
        operation.responses['404'] = {
          description: draft
            ? 'Private edit draft or matching ready image not found'
            : 'Current pending case or matching ready image not found',
        };
      }
      if (operationId === 'get /v1/auth/community-count') {
        operation.responses['200'] = {
          description:
            'Historical registrations, deduplicated against portal accounts',
          content: {
            'application/json': {
              schema: z.toJSONSchema(
                z.strictObject({ count: z.int().nonnegative() }),
              ) as SchemaObject,
            },
          },
        };
      }
      if (operationId === 'post /v1/auth/role') {
        operation.responses['201'] = {
          description: 'Current account type',
          content: {
            'application/json': {
              schema: z.toJSONSchema(
                changeAccountRoleSchema.pick({ role: true }),
              ) as SchemaObject,
            },
          },
        };
        operation.responses['409'] = {
          description: 'The account or its role changed',
        };
      }
      if (operationId === 'post /v1/auth/document-acceptance') {
        operation.responses['201'] = {
          description:
            'Current signed-in account accepted these document versions; replay preserves the original server timestamp.',
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['documentsAccepted'],
                properties: {
                  documentsAccepted: { type: 'boolean', enum: [true] },
                },
              },
            },
          },
        };
        operation.responses['409'] = {
          description:
            'Signed-in identity changed. Reload the current account before accepting.',
        };
      }
      if (path.startsWith('/v1/auth/staff-totp/')) {
        operation.security = [{ bearer: [] }, { cookie: [] }];
        operation.responses['403'] = {
          description: 'Staff identity, code or session rejected',
        };
        operation.responses['429'] = {
          description: 'Too many verification attempts',
        };
        operation.responses['503'] = {
          description: 'Staff second factor unavailable',
        };
        if (operationId === 'get /v1/auth/staff-totp/status') {
          operation.responses['200'] = {
            description:
              'Uncached staff verification status for the current session',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  required: [
                    'enrolled',
                    'assuredUntil',
                    'available',
                    'required',
                  ],
                  properties: {
                    enrolled: { type: 'boolean' },
                    assuredUntil: {
                      type: 'string',
                      format: 'date-time',
                      nullable: true,
                    },
                    available: { type: 'boolean' },
                    required: { type: 'boolean' },
                  },
                },
              },
            },
          };
        } else if (operationId === 'post /v1/auth/staff-totp/enroll') {
          operation.responses['201'] = {
            description:
              'Uncached TOTP enrollment secret for the current session',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  required: ['secret', 'expiresAt'],
                  properties: {
                    secret: { type: 'string', pattern: '^[A-Z2-7]{32}$' },
                    expiresAt: { type: 'string', format: 'date-time' },
                  },
                },
              },
            },
          };
          operation.responses['409'] = {
            description: 'Enrollment unavailable',
          };
        } else {
          delete operation.responses['201'];
          operation.responses['204'] = {
            description: 'Current session verified',
          };
        }
      }
      if (operationId === 'get /v1/auth/last-login') {
        operation.responses['200'] = {
          description:
            'Most recent active session of the signed-in user. Device and trusted IP are null when unavailable, including for legacy sessions.',
          content: {
            'application/json': {
              schema: {
                type: 'object',
                additionalProperties: false,
                required: ['created_at', 'current', 'device', 'ip'],
                properties: {
                  created_at: { type: 'string', format: 'date-time' },
                  current: {
                    type: 'boolean',
                    description: 'Whether this is the requesting session.',
                  },
                  device: { type: 'string', nullable: true, maxLength: 80 },
                  ip: { type: 'string', nullable: true, maxLength: 45 },
                },
              },
            },
          },
        };
        operation.responses['401'] = {
          description: 'Active session required.',
        };
      }
      if (operationId === 'post /v1/auth/logout-all') {
        operation.responses['201'] = {
          description:
            'All sessions of the signed-in user revoked, including the current session. Session cookie cleared.',
          content: {
            'application/json': {
              schema: z.toJSONSchema(
                z.strictObject({ ok: z.literal(true) }),
              ) as SchemaObject,
            },
          },
        };
        operation.responses['401'] = {
          description: 'Active session required.',
        };
        operation.responses['403'] = {
          description: 'Invalid origin or CSRF token for a cookie session.',
        };
      }
      if (operationId === 'get /v1/auth/csrf') {
        operation.security = [{ cookie: [] }];
        operation.responses['200'] = {
          description:
            'Uncached cookie-session CSRF token; not an authentication token',
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['csrfToken'],
                additionalProperties: false,
                properties: {
                  csrfToken: { type: 'string', pattern: '^[A-Za-z0-9_-]{43}$' },
                },
              },
            },
          },
        };
      }
      if (
        [
          '/v1/search/professional-profile',
          '/v1/search/professional-profile/agency/{id}',
          '/v1/search/professional-profile/publication',
          '/v1/search/professional-profile/agency/{id}/publication',
        ].includes(path) &&
        (method === 'get' || method === 'patch')
      ) {
        const publication = path.endsWith('/publication');
        const agency = path.includes('/agency/');
        if (!agency)
          operation.description =
            'Personal profile for an agent or the approved active owner of an active agency. Owners publish separately through /publication. No change of account role or company identity.';
        if (method === 'patch') {
          const input = publication
            ? professionalPublicationInput
            : agency
              ? professionalAgencyProfileInput
              : professionalProfileInput;
          operation.requestBody = {
            required: true,
            description: publication
              ? 'Sets visibility on an existing profile. Publishing requires a saved work region. Pass expectedProfileVersion to protect concurrent edits and expectedImageId to check the reviewed portrait or logo (null when absent). Withdrawing ignores expectedImageId.'
              : 'Saves profile details. Omitted visibility is preserved. New profiles are private by default. Pass expectedProfileVersion from the last read, or null to create only. Omit for legacy unconditional saves.',
            content: {
              'application/json': {
                schema: z.toJSONSchema(input) as SchemaObject,
              },
            },
          };
          operation.responses['400'] = {
            description:
              'Invalid input or no work region for a public profile.',
          };
          operation.responses['409'] = {
            description: publication
              ? 'A stale version or a changed image on publication returns code professional_profile_changed. Review the current profile before retrying.'
              : 'A stale expectedProfileVersion returns code professional_profile_changed. Read the current profile before retrying.',
          };
        }
        operation.responses['403'] = {
          description:
            'Profile permission or publication requirements are missing.',
        };
        if (publication)
          operation.responses['404'] = {
            description: 'Save the profile before changing its visibility.',
          };
        const profile = object({
          id: uuid,
          profileVersion: professionalProfileVersion,
          imageId: uuid.nullable(),
          name: z.string(),
          nameParts: agency ? z.null() : professionalNameParts.nullable(),
          ...(agency
            ? {}
            : { experienceYears: professionalExperienceYears.optional() }),
          regionCodes: z.array(z.string()),
          published: z.boolean(),
          certificates: z.array(uuid),
          certificateDocuments: z.array(certificateDocument),
          showRating: z.boolean(),
          allowChat: z.boolean(),
          officeAddresses: z.array(z.string()),
          about: z.string(),
          ...directoryAttributes,
          ...reputation,
        });
        operation.responses['200'] = {
          description:
            method === 'get'
              ? 'Current editable profile, if created.'
              : publication
                ? 'Saved profile with the requested visibility.'
                : 'Saved profile.',
          content: {
            'application/json': {
              schema: z.toJSONSchema(
                method === 'get'
                  ? object({ profile: profile.nullable() })
                  : profile,
              ) as SchemaObject,
            },
          },
        };
      }
      if (
        path.startsWith('/v1/search/professional') &&
        path.includes('/certificates')
      ) {
        if (method === 'get') {
          operation.responses['200'] = {
            description:
              'Certificate bytes. PDF is sent as a fixed-name attachment.',
            headers: {
              'Content-Disposition': {
                schema: {
                  type: 'string',
                  example: 'attachment; filename="certificate.pdf"',
                },
              },
              'Cache-Control': {
                schema: { type: 'string', example: 'private, no-store' },
              },
            },
            content: {
              'image/webp': { schema: { type: 'string', format: 'binary' } },
              'application/pdf': {
                schema: { type: 'string', format: 'binary' },
              },
            },
          };
        } else {
          if (method === 'post' || method === 'patch') {
            operation.requestBody = {
              required: true,
              content: {
                'application/json': {
                  schema: z.toJSONSchema(
                    method === 'post'
                      ? professionalCertificateInput
                      : professionalCertificateVisibility,
                  ) as SchemaObject,
                },
              },
            };
          }
          operation.responses[method === 'post' ? '201' : '200'] = {
            description:
              method === 'post'
                ? 'New private certificate.'
                : method === 'patch'
                  ? 'Certificate visibility.'
                  : 'Certificate removed or already absent.',
            content: {
              'application/json': {
                schema: z.toJSONSchema(
                  method === 'delete'
                    ? object({ removed: z.literal(true) })
                    : certificateDocument,
                ) as SchemaObject,
              },
            },
          };
        }
        operation.responses['404'] = {
          description: 'Certificate or profile unavailable for this request.',
        };
      }
      if (
        path.startsWith('/v1/search/professional') &&
        path.includes('/image')
      ) {
        if (method === 'get') {
          operation.responses['200'] = {
            description: 'Current profile picture; private, no-store.',
            content: {
              'image/webp': { schema: { type: 'string', format: 'binary' } },
            },
          };
        } else {
          operation.responses['200'] = {
            description:
              method === 'put' ? 'Saved picture version.' : 'Picture removed.',
            content: {
              'application/json': {
                schema: z.toJSONSchema(
                  object({ imageId: method === 'put' ? uuid : z.null() }),
                ) as SchemaObject,
              },
            },
          };
          operation.responses['409'] = {
            description:
              'The picture has changed. Reload the profile before editing again.',
          };
        }
        if (method === 'put')
          operation.responses['400'] = {
            description: 'Invalid image or upload parameters.',
          };
        if (path.startsWith('/v1/search/professional-profile/'))
          operation.responses['403'] = {
            description:
              'Editing requires permission for the specified profile. Personal images belong to an agent or an approved active agency owner.',
          };
        operation.responses['404'] = {
          description: 'Requested profile or image version is unavailable.',
        };
      }
      if (
        path.endsWith('/reviews') ||
        path.includes('/admin/professional-reviews')
      ) {
        if (method === 'get')
          operation.parameters = [
            ...(operation.parameters ?? []),
            reviewPageParameter,
          ];
        const staff = path.includes('/admin/');
        if (!staff)
          operation.description =
            method === 'post'
              ? 'Submit one rating for moderation. An omitted or blank text is saved as a rating without a written review.'
              : 'Page of approved written reviews. The profile controls whether the public response includes its overall rating and count of all ratings.';
        const result =
          method === 'post'
            ? object({
                id: uuid,
                state: z.enum(['pending', 'approved', 'rejected']),
              })
            : staff
              ? object({
                  page: version,
                  hasMore: z.boolean(),
                  items: z
                    .array(
                      object({
                        ...reviewRow,
                        profileId: uuid,
                        profileName: z.string(),
                      }),
                    )
                    .max(25),
                })
              : object({
                  page: version,
                  hasMore: z.boolean(),
                  ...publicReputation,
                  items: z
                    .array(
                      object({
                        ...reviewRow,
                        text: z.string().min(1).max(2000),
                        ownerReply: publicReviewReply.nullable(),
                      }),
                    )
                    .max(10),
                });
        operation.responses[method === 'post' && !staff ? '201' : '200'] = {
          description: 'Professional reviews',
          content: {
            'application/json': {
              schema: z.toJSONSchema(result) as SchemaObject,
            },
          },
        };
      }
      if (
        path.startsWith('/v1/account/professional-reviews/') ||
        path.startsWith('/v1/admin/professional-review-appeals')
      ) {
        const ownerList =
          path === '/v1/account/professional-reviews/{profileId}';
        const staffList = path === '/v1/admin/professional-review-appeals';
        if (ownerList || staffList)
          operation.parameters = [
            ...(operation.parameters ?? []),
            reviewPageParameter,
          ];
        operation.description = staffList
          ? 'Pending review appeals for authorized staff, excluding cases where the staff member has a conflict of interest.'
          : 'Private review and appeal information for the authorized profile owner or moderator.';
        const item = object(ownerReviewRow);
        const result = ownerList
          ? object({
              page: version,
              hasMore: z.boolean(),
              ...reputation,
              items: z.array(item).max(10),
            })
          : staffList
            ? object({
                page: version,
                hasMore: z.boolean(),
                canDecide: z.boolean(),
                items: z
                  .array(
                    item.extend({
                      profileId: uuid,
                      profileName: z.string(),
                    }),
                  )
                  .max(25),
              })
            : item;
        const status = path.endsWith('/appeal') ? '201' : '200';
        operation.responses[status] = {
          description: 'Private review information',
          content: {
            'application/json': {
              schema: z.toJSONSchema(result) as SchemaObject,
            },
          },
        };
        if (!staffList)
          operation.responses['404'] = {
            description: 'The profile or review is unavailable.',
          };
        if (method === 'patch' || method === 'post')
          operation.responses['409'] = {
            description:
              method === 'patch'
                ? 'The reply changed, the review was removed, or this is a rating without text (professional_review_text_required).'
                : 'The current appeal no longer matches the requested change.',
          };
      }
      if (operationId === 'get /v1/search/professionals/{id}') {
        operation.parameters = [
          ...(operation.parameters ?? []),
          { name: 'regionCode', in: 'query', schema: { type: 'string' } },
          {
            name: 'deal',
            in: 'query',
            description:
              'Filter public listings by sale or rental. Rent includes both long and short terms.',
            schema: { type: 'string', enum: ['sale', 'rent'] },
          },
          {
            name: 'page',
            in: 'query',
            schema: {
              type: 'integer',
              minimum: 1,
              maximum: 999999999,
              default: 1,
            },
          },
        ];
        operation.responses['200'] = {
          description: 'Published professional profile and its work regions',
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: [
                  'id',
                  'name',
                  'kind',
                  'agencies',
                  'regionCodes',
                  'imageId',
                  'certificates',
                  'certificateDocuments',
                  'listings',
                  'listingDeals',
                  'listingPortfolioCount',
                  'listingCount',
                  'listingPageCount',
                  'listingCountsByRegion',
                  ...Object.keys(directoryAttributes),
                  ...Object.keys(publicReputation),
                ],
                properties: {
                  id: { type: 'string', format: 'uuid' },
                  name: { type: 'string' },
                  kind: { type: 'string', enum: ['agent', 'agency'] },
                  experienceYears: z.toJSONSchema(
                    professionalExperienceYears.describe(
                      'Self-reported whole years of experience. Present only on agent profiles.',
                    ),
                  ) as SchemaObject,
                  agencies: {
                    type: 'array',
                    description:
                      'Visible agency affiliations for a published agent.',
                    items: z.toJSONSchema(
                      object({ id: uuid, name: z.string() }),
                    ) as SchemaObject,
                  },
                  regionCodes: { type: 'array', items: { type: 'string' } },
                  imageId: { type: 'string', format: 'uuid', nullable: true },
                  certificates: {
                    type: 'array',
                    items: { type: 'string', format: 'uuid' },
                  },
                  certificateDocuments: z.toJSONSchema(
                    z.array(
                      certificateDocument.extend({
                        published: z.literal(true),
                      }),
                    ),
                  ) as SchemaObject,
                  listingDeals: {
                    type: 'array',
                    uniqueItems: true,
                    maxItems: 2,
                    description:
                      'Deal groups in the full public portfolio, regardless of the current selection.',
                    items: { type: 'string', enum: ['sale', 'rent'] },
                  },
                  listingPortfolioCount: {
                    type: 'integer',
                    minimum: 0,
                    description:
                      'Total active public listings in the full portfolio, regardless of the current selection.',
                  },
                  listingCount: {
                    type: 'integer',
                    minimum: 0,
                    description:
                      'Total matching listings across all regions for the chosen deal filter.',
                  },
                  listingPageCount: {
                    type: 'integer',
                    minimum: 0,
                    description:
                      'Pages of matching listings in the selected region, or all regions when omitted.',
                  },
                  ...Object.fromEntries(
                    Object.entries({
                      ...directoryAttributes,
                      ...publicReputation,
                    }).map(([key, value]) => [
                      key,
                      z.toJSONSchema(value) as SchemaObject,
                    ]),
                  ),
                  listingCountsByRegion: {
                    type: 'object',
                    description: 'Counts by region for the chosen deal filter.',
                    additionalProperties: { type: 'integer', minimum: 0 },
                  },
                  listings: {
                    type: 'array',
                    maxItems: 12,
                    items: { type: 'object' },
                  },
                },
              },
            },
          },
        };
        operation.responses['404'] = {
          description: 'Public profile not found',
        };
      }
      if (operationId === 'get /v1/search/professionals/{id}/team') {
        operation.parameters = [
          ...(operation.parameters ?? []),
          {
            name: 'q',
            in: 'query',
            schema: { type: 'string', maxLength: 100 },
          },
          reviewPageParameter,
        ];
        operation.responses['200'] = {
          description:
            'Up to twelve published agents who are active agency members. All query terms match the public name in any order.',
          content: {
            'application/json': {
              schema: z.toJSONSchema(
                object({
                  items: z
                    .array(
                      object({
                        id: uuid,
                        name: z.string(),
                        kind: z.literal('agent'),
                        imageId: uuid.nullable(),
                        ...publicReputation,
                      }),
                    )
                    .max(12),
                  total: z
                    .number()
                    .int()
                    .nonnegative()
                    .describe('All visible members of the agency'),
                  matched: z
                    .number()
                    .int()
                    .nonnegative()
                    .describe('Visible members matching the name filter'),
                  page: version,
                  hasMore: z.boolean(),
                }),
              ) as SchemaObject,
            },
          },
        };
        operation.responses['404'] = {
          description: 'Published agency profile not found.',
        };
      }
      if (operationId === 'get /v1/search/professional-agency-options') {
        operation.parameters = [
          {
            name: 'q',
            in: 'query',
            schema: { type: 'string', maxLength: 120 },
          },
          reviewPageParameter,
        ];
        operation.responses['200'] = {
          description:
            'Up to twelve published agencies from all regions, ordered by public name and profile ID.',
          content: {
            'application/json': {
              schema: z.toJSONSchema(
                object({
                  items: z
                    .array(object({ id: uuid, name: z.string() }))
                    .max(12),
                  hasMore: z.boolean(),
                }),
              ) as SchemaObject,
            },
          },
        };
      }
      if (operationId === 'get /v1/search/professionals') {
        operation.parameters = [
          {
            name: 'regionCode',
            in: 'query',
            required: false,
            schema: { type: 'string' },
          },
          {
            name: 'kind',
            in: 'query',
            schema: { type: 'string', enum: ['agent', 'agency'] },
          },
          {
            name: 'agency',
            in: 'query',
            description:
              'Public agency profile ID. Filters active members in agent mode only.',
            schema: { type: 'string', format: 'uuid' },
          },
          {
            name: 'page',
            in: 'query',
            schema: {
              type: 'integer',
              minimum: 1,
              maximum: 999999999,
              default: 1,
            },
          },
          {
            name: 'q',
            in: 'query',
            schema: { type: 'string', maxLength: 120 },
          },
          {
            name: 'service',
            in: 'query',
            schema: { type: 'string', enum: professionalService.options },
          },
          {
            name: 'specialization',
            in: 'query',
            schema: {
              type: 'string',
              enum: professionalSpecialization.options,
            },
          },
          {
            name: 'district',
            in: 'query',
            schema: { type: 'string', maxLength: 100 },
          },
        ];
        operation.responses['200'] = {
          description:
            'Up to twelve published profiles per professional type in the selected region',
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['items', 'hasMore', 'counts'],
                properties: {
                  hasMore: { type: 'boolean' },
                  agencyFilter: z.toJSONSchema(
                    object({ id: uuid, name: z.string() })
                      .nullable()
                      .describe(
                        'Shown for an agent agency filter. Null if the public agency is unavailable.',
                      ),
                  ) as SchemaObject,
                  counts: {
                    type: 'object',
                    required: ['agent', 'agency'],
                    properties: {
                      agent: { type: 'integer', minimum: 0 },
                      agency: { type: 'integer', minimum: 0 },
                    },
                  },
                  items: {
                    type: 'array',
                    maxItems: 24,
                    items: {
                      type: 'object',
                      required: ['id', 'name', 'kind'],
                      properties: {
                        ...Object.fromEntries(
                          Object.entries({
                            ...directoryAttributes,
                            ...publicReputation,
                          }).map(([key, value]) => [
                            key,
                            z.toJSONSchema(value) as SchemaObject,
                          ]),
                        ),
                        imageId: z.toJSONSchema(
                          uuid.nullable(),
                        ) as SchemaObject,
                        certificates: {
                          type: 'array',
                          items: { type: 'string', format: 'uuid' },
                        },
                        certificateDocuments: z.toJSONSchema(
                          z.array(
                            certificateDocument.extend({
                              published: z.literal(true),
                            }),
                          ),
                        ) as SchemaObject,
                        listingCount: { type: 'integer', minimum: 0 },
                        experienceYears: z.toJSONSchema(
                          professionalExperienceYears.describe(
                            'Self-reported whole years of experience. Present only in full agent results.',
                          ),
                        ) as SchemaObject,
                        reviewExcerpt: {
                          type: 'string',
                          maxLength: 160,
                          nullable: true,
                          description:
                            'Short text from the newest approved written review. Only present in kind-scoped results.',
                        },
                        agencies: {
                          type: 'array',
                          maxItems: 2,
                          description:
                            'Public agency affiliations, with the selected agency first when filtering. Only present in agent results.',
                          items: z.toJSONSchema(
                            object({ id: uuid, name: z.string() }),
                          ) as SchemaObject,
                        },
                        agencyCount: {
                          type: 'integer',
                          minimum: 0,
                          description:
                            'All distinct public agency affiliations. Only present in agent results.',
                        },
                        id: { type: 'string', format: 'uuid' },
                        name: { type: 'string' },
                        kind: { type: 'string', enum: ['agent', 'agency'] },
                      },
                    },
                  },
                },
              },
            },
          },
        };
      }
      if (operationId === 'get /v1/search/countryside') {
        operation.parameters = [
          {
            name: 'path',
            in: 'query',
            required: false,
            schema: { type: 'string', maxLength: 400, default: '/' },
          },
        ];
        const link = {
          type: 'object',
          required: ['key', 'name'],
          properties: { key: { type: 'string' }, name: { type: 'string' } },
        };
        operation.responses['200'] = {
          description: 'Countryside directory and its geographic hierarchy',
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: [
                  'key',
                  'title',
                  'regionCode',
                  'category',
                  'areaName',
                  'cityName',
                  'breadcrumbs',
                  'children',
                  'shared',
                ],
                properties: {
                  key: { type: 'string' },
                  title: { type: 'string' },
                  regionCode: { type: ['string', 'null'] },
                  category: { type: ['string', 'null'] },
                  areaName: { type: ['string', 'null'] },
                  cityName: { type: ['string', 'null'] },
                  shared: { type: 'boolean' },
                  breadcrumbs: { type: 'array', items: link },
                  children: { type: 'array', items: link },
                },
              },
            },
          },
        };
        operation.responses['404'] = {
          description: 'Unknown countryside area',
        };
      }
      if (operationId === 'get /v1/search/countryside/inventory') {
        operation.responses['200'] = {
          description: 'Countryside areas with eligible public sale listings',
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['paths'],
                properties: {
                  paths: { type: 'array', items: { type: 'string' } },
                },
              },
            },
          },
        };
      }
      if (operationId === 'get /v1/search/region-counts') {
        operation.responses['200'] = {
          description: 'Published listing counts by configured region',
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['items', 'totals'],
                properties: {
                  totals: {
                    type: 'object',
                    required: ['sale', 'longRent'],
                    properties: {
                      sale: { type: 'integer', minimum: 0 },
                      longRent: { type: 'integer', minimum: 0 },
                    },
                  },
                  items: {
                    type: 'array',
                    items: {
                      type: 'object',
                      required: [
                        'code',
                        'count',
                        'apartmentsForSale',
                        'apartmentsForRent',
                      ],
                      properties: {
                        code: { type: 'string' },
                        count: { type: 'integer', minimum: 0 },
                        apartmentsForSale: { type: 'integer', minimum: 0 },
                        apartmentsForRent: { type: 'integer', minimum: 0 },
                      },
                    },
                  },
                },
              },
            },
          },
        };
      }
      if (
        operationId === 'post /v1/search' ||
        operationId === 'post /v1/search/selection'
      ) {
        operation.responses['201'] = {
          description:
            'Public search page. Each item includes photoCount and ordered small photo previews (media). Private, pending and floor-plan images are excluded.',
          content: {
            'application/json': {
              schema: {
                type: 'object',
                properties: {
                  items: {
                    type: 'array',
                    items: {
                      type: 'object',
                      properties: {
                        newBuild: z.toJSONSchema(
                          publicNewBuildFactsSchema,
                        ) as SchemaObject,
                        houseOffer: { type: 'string', enum: ['whole', 'part'] },
                        commercialLeaseType: commercialLeaseTypeOpenApi,
                        seller_type: { type: 'string' },
                        availabilityConfirmedAt: {
                          type: 'string',
                          format: 'date-time',
                          description:
                            'Explicit confirmation by the advertiser. Omitted if not confirmed.',
                        },
                        rentalTerms: {
                          type: 'object',
                          additionalProperties: false,
                          properties: {
                            deposit: {
                              type: 'number',
                              minimum: 0,
                              maximum: 999999999,
                            },
                            ...rentalPaymentProperties,
                          },
                        },
                        moveInAmount: {
                          type: 'number',
                          description:
                            'Rubles due at move-in including exact prepaid rent, deposit and tenant commission. Omitted if incomplete.',
                        },
                        noCommission: {
                          type: 'boolean',
                          description:
                            'Whether the tenant pays no commission. Omitted if unknown.',
                        },
                        photoCount: { type: 'integer', minimum: 0 },
                        bonusHighlightUntil: {
                          type: 'string',
                          format: 'date-time',
                        },
                        media: {
                          type: 'array',
                          items: {
                            type: 'object',
                            required: ['id', 'url'],
                            properties: {
                              id: { type: 'string', format: 'uuid' },
                              url: { type: 'string' },
                            },
                          },
                        },
                      },
                    },
                  },
                },
              },
            },
          },
        };
      }
      if (operationId === 'get /v1/analytics/listings/{id}') {
        const count = { type: 'integer', minimum: 0 };
        const date = { type: 'string', format: 'date' };
        const last14Days = { type: 'string', enum: ['last-14-UTC-days'] };
        const allTime = { type: 'string', enum: ['all-time'] };
        operation.summary = 'Get private statistics for a listing you sell';
        operation.parameters = [
          {
            in: 'path',
            name: 'id',
            required: true,
            schema: { type: 'string', format: 'uuid' },
          },
        ];
        operation.responses['200'] = {
          description:
            'Seller-only aggregate results. The period is the current UTC date and the previous 13 calendar dates. Both ends are included, even when no events were recorded.',
          headers: {
            'Cache-Control': {
              schema: { type: 'string', enum: ['private, no-store'] },
            },
          },
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: [
                  'schemaVersion',
                  'windowDays',
                  'period',
                  'metricWindows',
                  'daily',
                  'totals',
                  'contactConversion',
                  'privacy',
                  'promotionEffect',
                ],
                properties: {
                  schemaVersion: { type: 'integer', enum: [1] },
                  windowDays: { type: 'integer', enum: [14] },
                  period: {
                    type: 'object',
                    required: ['startDate', 'endDate'],
                    properties: { startDate: date, endDate: date },
                  },
                  metricWindows: {
                    type: 'object',
                    required: [
                      'views',
                      'contacts',
                      'favorites',
                      'leads',
                      'messages',
                    ],
                    properties: {
                      views: last14Days,
                      contacts: last14Days,
                      favorites: { type: 'string', enum: ['current'] },
                      leads: allTime,
                      messages: allTime,
                    },
                  },
                  daily: {
                    type: 'array',
                    description:
                      'Only dates with recorded view or contact events. Missing dates have zero recorded events.',
                    items: {
                      type: 'object',
                      required: [
                        'day',
                        'views',
                        'unique_views',
                        'contact_reveals',
                        'promoted_views',
                      ],
                      properties: {
                        day: {
                          type: 'string',
                          format: 'date-time',
                          description:
                            'UTC midnight for the calendar date of the stored events.',
                        },
                        views: count,
                        unique_views: {
                          ...count,
                          description:
                            'Authenticated views deduplicated by pseudonym within each day.',
                        },
                        contact_reveals: count,
                        promoted_views: count,
                      },
                    },
                  },
                  totals: {
                    type: 'object',
                    required: [
                      'favorites',
                      'leads',
                      'messages',
                      'views',
                      'contactReveals',
                    ],
                    properties: {
                      favorites: {
                        ...count,
                        description: 'Current saves in favorites.',
                      },
                      leads: {
                        ...count,
                        description: 'All-time inquiry threads.',
                      },
                      messages: {
                        ...count,
                        description:
                          'All-time buyer messages in inquiry threads.',
                      },
                      views: {
                        ...count,
                        description: 'Recorded views within the period.',
                      },
                      contactReveals: {
                        ...count,
                        description:
                          'Recorded contact reveals within the period.',
                      },
                    },
                  },
                  contactConversion: {
                    type: 'number',
                    minimum: 0,
                    nullable: true,
                    description:
                      'Contact reveals divided by views within the period. Null when no views were recorded.',
                  },
                  privacy: { type: 'string' },
                  promotionEffect: { type: 'string' },
                },
              },
            },
          },
        };
        operation.responses['404'] = { description: 'Listing not found.' };
      }
      if (operationId === 'post /v1/analytics/apartment-prices') {
        operation.responses['201'] = {
          description:
            'Aggregate asking-price range for comparable sale apartments. Offers below the privacy threshold return only the nearby search definition and date.',
          content: {
            'application/json': {
              schema: z.toJSONSchema(apartmentPriceResponse) as SchemaObject,
            },
          },
        };
      }
      if (operationId === 'post /v1/geo/layers') {
        operation.responses['201'] = {
          description:
            'Available point categories in the viewport, up to 200 selected points, and available boundaries. Omit categories for all points or send [] for availability only.',
          content: {
            'application/json': {
              schema: z.toJSONSchema(geoLayersResponse) as SchemaObject,
            },
          },
        };
      }
      if (operationId === 'get /v1/geo/geocode') {
        operation.parameters = [
          {
            name: 'q',
            in: 'query',
            required: true,
            schema: { type: 'string', minLength: 3, maxLength: 300 },
          },
          {
            name: 'address',
            in: 'query',
            schema: { type: 'string', minLength: 3, maxLength: 300 },
          },
          {
            name: 'locality',
            in: 'query',
            schema: { type: 'string', maxLength: 100 },
          },
          { name: 'regionCode', in: 'query', schema: { type: 'string' } },
        ];
        operation.responses['200'] = {
          description:
            'Address suggestions for the listing editor. District and building details may be unavailable.',
          content: {
            'application/json': {
              schema: z.toJSONSchema(
                z.array(
                  addressSchema
                    .extend({
                      district: addressSchema.shape.district.nullable(),
                      regionCode: addressSchema.shape.regionCode.nullable(),
                      source: z.string().optional(),
                      houseHints: z
                        .record(z.string(), z.union([z.string(), z.number()]))
                        .optional(),
                      attribution: z.string().optional(),
                      attributionUrl: z.string().optional(),
                    })
                    .loose(),
                ),
              ) as SchemaObject,
            },
          },
        };
      }
      if (operationId === 'post /v1/geo/reverse-geocode') {
        operation.responses['200'] = {
          description:
            'Up to three nearby numbered houses to confirm. An empty array indicates no nearby address in the supported sources.',
          content: {
            'application/json': {
              schema: z.toJSONSchema(reverseAddressResponse) as SchemaObject,
            },
          },
        };
      }
      if (operationId === 'post /v1/geo/travel-time') {
        operation.responses['201'] = {
          description:
            'Reachable area from the supplied point along the configured road network',
          content: {
            'application/json': {
              schema: z.toJSONSchema(travelAreaResponseSchema) as SchemaObject,
            },
          },
        };
        operation.responses['422'] = {
          description: 'No routable network for this origin and mode',
        };
        operation.responses['503'] = {
          description: 'Routing service unavailable',
        };
      }
      if (operationId === 'post /v1/geo/travel-time/stations') {
        operation.responses['201'] = {
          description:
            'One result per target, in request order. Null means the mode returned no verified route, was unavailable, or the target was outside the eight-kilometre search radius.',
          content: {
            'application/json': {
              schema: z.toJSONSchema(stationRoutesResponse) as SchemaObject,
            },
          },
        };
      }
      if (operationId === 'get /v1/geo/catalogue-addresses') {
        operation.parameters = [
          {
            name: 'q',
            in: 'query',
            required: true,
            schema: { type: 'string', minLength: 3, maxLength: 150 },
          },
          { name: 'regionCode', in: 'query', schema: { type: 'string' } },
          {
            name: 'locality',
            in: 'query',
            schema: { type: 'string', maxLength: 100 },
          },
        ];
        operation.responses['200'] = {
          description:
            'Addresses from the configured public geocoder or currently public listings',
          content: {
            'application/json': {
              schema: z.toJSONSchema(
                z
                  .array(
                    addressSchema.pick({
                      formatted: true,
                      locality: true,
                      latitude: true,
                      longitude: true,
                    }),
                  )
                  .max(12),
              ) as SchemaObject,
            },
          },
        };
      }
      if (operationId === 'post /v1/search/map') {
        operation.responses['201'] = {
          description:
            'Map markers for eligible public listings in the requested area',
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['markers', 'matched', 'truncated'],
                properties: {
                  infrastructureAvailable: {
                    type: 'boolean',
                    description:
                      'Present when the local OSM index contains supported points. The layers endpoint gives actual categories in the viewport.',
                  },
                  travelTimeAvailable: {
                    type: 'boolean',
                    description:
                      'Present when the configured road routing service is available',
                  },
                  travelCoverage: z.toJSONSchema(
                    travelCoverageSchema,
                  ) as SchemaObject,
                  travelArea: z.toJSONSchema(
                    travelAreaResponseSchema,
                  ) as SchemaObject,
                  markers: {
                    type: 'array',
                    items: {
                      type: 'object',
                      required: [
                        'id',
                        'count',
                        'longitude',
                        'latitude',
                        'minPrice',
                        'listingIds',
                      ],
                      properties: {
                        id: { type: 'string', format: 'uuid' },
                        count: { type: 'integer', minimum: 1 },
                        longitude: { type: 'number' },
                        latitude: { type: 'number' },
                        minPrice: { type: 'number' },
                        listingIds: {
                          type: 'array',
                          items: { type: 'string', format: 'uuid' },
                        },
                      },
                    },
                  },
                  matched: { type: 'integer', minimum: 0 },
                  truncated: { type: 'boolean' },
                  extent: {
                    type: 'array',
                    nullable: true,
                    minItems: 4,
                    maxItems: 4,
                    items: { type: 'number' },
                    description:
                      'West, south, east, north of all eligible listings before clustering. Null when empty or truncated. A single location has equal lower and upper coordinates.',
                  },
                },
              },
            },
          },
        };
      }
      if (operationId === 'get /v1/search/locations') {
        operation.parameters = [
          {
            name: 'kind',
            in: 'query',
            required: true,
            schema: { type: 'string', enum: ['city', 'metro', 'district'] },
          },
          {
            name: 'q',
            in: 'query',
            schema: { type: 'string', maxLength: 100 },
          },
          {
            name: 'regionCode',
            in: 'query',
            description: 'Required for district lookup.',
            schema: { type: 'string' },
          },
          {
            name: 'locality',
            in: 'query',
            schema: { type: 'string', maxLength: 150 },
          },
        ];
        operation.responses['200'] = {
          description:
            'City or metro names, or exact district pairs with their region code.',
          content: {
            'application/json': {
              schema: z.toJSONSchema(
                object({
                  items: z.union([
                    z.array(z.string()),
                    z.array(districtLookupItem),
                  ]),
                }),
              ) as SchemaObject,
            },
          },
        };
      }
      if (operationId === 'get /v1/search/projects') {
        operation.parameters = [
          {
            name: 'kind',
            in: 'query',
            required: true,
            schema: { type: 'string', enum: ['developer', 'complex'] },
          },
          {
            name: 'q',
            in: 'query',
            schema: { type: 'string', maxLength: 100 },
          },
          { name: 'regionCode', in: 'query', schema: { type: 'string' } },
          ...['id', 'developerId'].map((name) => ({
            name,
            in: 'query',
            schema: { type: 'string' as const, format: 'uuid' },
          })),
        ];
        operation.responses['200'] = {
          description:
            'Developers or residential complexes with public apartment offers',
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['items'],
                properties: {
                  items: {
                    type: 'array',
                    maxItems: 12,
                    items: {
                      type: 'object',
                      required: ['id', 'name', 'locality', 'regionCode'],
                      properties: {
                        id: { type: 'string', format: 'uuid' },
                        name: { type: 'string' },
                        locality: { type: 'string' },
                        regionCode: { type: 'string', nullable: true },
                        developerId: { type: 'string', format: 'uuid' },
                        developerName: { type: 'string' },
                      },
                    },
                  },
                },
              },
            },
          },
        };
      }
      if (
        [
          'get /v1/search/sitemap',
          'get /v1/search/sitemap/partitions',
        ].includes(operationId)
      ) {
        operation.parameters = [
          ...(operation.parameters ?? []).filter(
            (parameter: ParameterObject | ReferenceObject) =>
              !(
                'in' in parameter &&
                parameter.in === 'query' &&
                parameter.name === 'scope'
              ),
          ),
          {
            in: 'query',
            name: 'scope',
            required: false,
            schema: {
              type: 'string',
              enum: ['listings', 'professionals'],
              default: 'listings',
            },
            description:
              'Public listings or distinct published agent and agency profiles. Use the same scope for partitions and pages.',
          },
        ];
      }
      if (operationId === 'get /v1/search/sitemap') {
        operation.parameters = [
          ...(operation.parameters ?? []).filter(
            (parameter: ParameterObject | ReferenceObject) =>
              !(
                'in' in parameter &&
                parameter.in === 'query' &&
                (parameter.name === 'after' || parameter.name === 'limit')
              ),
          ),
          {
            in: 'query',
            name: 'after',
            required: false,
            description:
              'Exclusive UUID cursor from the selected scope. Each page contains at most 49,999 eligible records.',
            schema: { type: 'string', format: 'uuid' },
          },
          {
            in: 'query',
            name: 'limit',
            required: false,
            description:
              'Maximum results for an HTML catalog page. XML partitions keep the default size.',
            schema: {
              type: 'integer',
              minimum: 1,
              maximum: 49999,
              default: 49999,
            },
          },
        ];
        operation.responses['200'] = {
          description: 'Public sitemap page for the selected scope',
          content: {
            'application/json': {
              schema: {
                type: 'array',
                maxItems: 49999,
                items: {
                  type: 'object',
                  required: ['id', 'published_at'],
                  properties: {
                    id: { type: 'string', format: 'uuid' },
                    published_at: { type: 'string', format: 'date-time' },
                  },
                },
              },
            },
          },
        };
      }
      if (
        method === 'post' &&
        [
          '/v1/auth/verification/phone',
          '/v1/auth/verification/phone/confirm',
          '/v1/auth/verification/phone/otp',
          '/v1/auth/verification/phone/otp/confirm',
        ].includes(path)
      ) {
        const conflict = operation.responses['409'];
        if (conflict && 'description' in conflict) {
          conflict.description +=
            '. contact_phone_required means replacing the primary number would remove the last number for a calls-only listing. Choose a replacement on that listing or enable messages before retrying.';
        }
      }
      if (operationId === 'get /v1/search/sitemap/partitions') {
        operation.responses['200'] = {
          description: 'Live keyset boundaries; not a cross-request snapshot',
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['pageSize', 'cursors'],
                properties: {
                  pageSize: { type: 'integer', enum: [49999] },
                  hasCountryside: {
                    type: 'boolean',
                    description:
                      'Whether a public countryside sale is available; returned only for the listings scope.',
                  },
                  hasProfiles: {
                    type: 'boolean',
                    enum: [false],
                    description:
                      'Present when the professionals scope has no published profiles.',
                  },
                  cursors: {
                    type: 'array',
                    minItems: 1,
                    items: { type: 'string', format: 'uuid', nullable: true },
                  },
                },
              },
            },
          },
        };
      }
    }
  return document;
}
