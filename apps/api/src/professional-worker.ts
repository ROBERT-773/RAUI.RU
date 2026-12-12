import 'reflect-metadata';
import { releaseDailyInbox } from './modules/product/subscription-daily';
import {
  SavedSearchEmail,
  SavedSearchEmailModule,
} from './modules/product/saved-search-email';
import { expirePublications } from './modules/listings/publication-expiry';
import { ListingAccess } from './modules/listings/access';
import { Database } from './modules/database/database';
import { Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import {
  ProfessionalImports,
  ProfessionalImportsModule,
} from './modules/professional/imports';
import { Audit, AuditModule } from './modules/audit/audit';
import { DatabaseModule } from './modules/database/database';
import {
  NotificationWorker,
  NotificationWorkerModule,
} from './modules/professional/notifications';

@Module({
  imports: [
    DatabaseModule,
    AuditModule,
    NotificationWorkerModule,
    SavedSearchEmailModule,
    ProfessionalImportsModule,
  ],
})
class ProfessionalWorkerModule {}

async function run() {
  const app = await NestFactory.createApplicationContext(
    ProfessionalWorkerModule,
    {
      logger: ['error'],
    },
  );
  const worker = app.get(NotificationWorker),
    imports = app.get(ProfessionalImports);
  const savedSearches = app.get(SavedSearchEmail);
  let stopping = false;

  process.on('SIGTERM', () => {
    stopping = true;
  });
  process.on('SIGINT', () => {
    stopping = true;
  });

  try {
    do {
      const expired = await expirePublications(
        app.get(Database),
        app.get(Audit),
      );
      const daily = await releaseDailyInbox(
        app.get(Database),
        app.get(ListingAccess),
      );
      const saved = await savedSearches.once();
      const worked = await worker.once();
      const imported = await imports.once();
      if (process.argv.includes('--once')) break;
      if (!worked && !imported && !daily && !expired && !saved)
        await new Promise((resolve) => setTimeout(resolve, 1000));
    } while (!stopping);
  } finally {
    await app.close();
  }
}

void run().catch(() => {
  console.error('professional_worker_failed');
  process.exitCode = 1;
});
