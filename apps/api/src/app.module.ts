import { OperationsModule } from './modules/operations/operations';
import { AiModule } from './modules/ai/ai';
import { TrustWorkerModule } from './modules/trust/worker';
import { AnalyticsModule } from './modules/analytics/analytics';
import { PrismModule } from './modules/prism/prism';
import { NotificationWorkerModule } from './modules/professional/notifications';
import { SearchModule } from './modules/search/search';
import { GeoLayersModule } from './modules/geo/layers';
import { ProductModule } from './modules/product/product';
import { SavedSearchEmailModule } from './modules/product/saved-search-email';
import { CommerceModule } from './modules/commerce/commerce';
import { ProfessionalFeedsModule } from './modules/professional/feeds';
import { ProfessionalPlatformModule } from './modules/professional/platform';
import { ProfessionalImportsModule } from './modules/professional/imports';
import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { HealthController } from './health.controller';
import { Dependencies } from './dependencies';
import { DatabaseModule } from './modules/database/database';
import { AuditModule } from './modules/audit/audit';
import { AuthModule } from './modules/auth/auth';
import { SocialSignInModule } from './modules/auth/social-sign-in';
import { OrganizationsModule } from './modules/organizations/organizations';
import { OrganizationEmailInvitationsModule } from './modules/organizations/email-invitations';
import { PropertiesModule } from './modules/properties/properties';
import { StructuresModule } from './modules/properties/structures';
import { CatalogModule } from './modules/catalog/catalog';
import { GeoModule } from './modules/geo/geo';
import { MediaModule } from './modules/media/media';
import { ListingsModule } from './modules/listings/listings';
import { AdminModule } from './modules/admin/admin';
import { RateGuard, SessionGuard } from './common/security';
@Module({
  imports: [
    DatabaseModule,
    OperationsModule,
    AuditModule,
    AuthModule,
    SocialSignInModule,
    OrganizationsModule,
    OrganizationEmailInvitationsModule,
    PropertiesModule,
    StructuresModule,
    CatalogModule,
    GeoModule,
    MediaModule,
    ListingsModule,
    AdminModule,
    SearchModule,
    ProductModule,
    SavedSearchEmailModule,
    GeoLayersModule,
    CommerceModule,
    ProfessionalFeedsModule,
    ProfessionalPlatformModule,
    ProfessionalImportsModule,
    NotificationWorkerModule,
    AiModule,
    TrustWorkerModule,
    AnalyticsModule,
    PrismModule,
  ],
  controllers: [HealthController],
  providers: [
    Dependencies,
    { provide: APP_GUARD, useClass: RateGuard },
    { provide: APP_GUARD, useClass: SessionGuard },
  ],
})
export class AppModule {}
