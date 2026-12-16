import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { loadConfig } from './config';
import { configure } from './bootstrap';
import type { Request, Response, NextFunction } from 'express';
import { checkPostgres, initialSchemaReady } from './dependencies';
import { Database } from './modules/database/database';
async function bootstrap() {
  const config = loadConfig();
  const app = await NestFactory.create(AppModule, { bodyParser: false });
  configure(app);
  app.enableShutdownHooks();
  const db = app.get(Database);
  if (!(await db.pool.warmUp())) console.warn('database_warmup_incomplete');
  const ready = initialSchemaReady(() => checkPostgres(db));
  app.use('/v1', async (_req: Request, res: Response, next: NextFunction) => {
    if (await ready()) return next();
    res.status(503).set('Retry-After', '3').json({
      message:
        'Сервис временно недоступен. Попробуйте ещё раз через несколько секунд.',
    });
  });
  await app.listen(config.API_PORT, '127.0.0.1');
}
void bootstrap().catch(() => {
  console.error(
    'API startup failed. Check environment configuration and service availability.',
  );
  process.exitCode = 1;
});
