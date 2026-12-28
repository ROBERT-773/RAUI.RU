import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { Module } from '@nestjs/common';
import { DatabaseModule } from './modules/database/database';
import { AuditModule } from './modules/audit/audit';
import { MediaWorker, WorkerModule } from './modules/media/worker';
import { configureMediaWorkerImages } from './modules/media/worker-runtime';
@Module({ imports: [DatabaseModule, AuditModule, WorkerModule] })
class WorkerApp {}
async function main() {
  configureMediaWorkerImages();
  const app = await NestFactory.createApplicationContext(WorkerApp);
  const worker = app.get(MediaWorker);
  let stopping = false;
  process.once('SIGTERM', () => {
    stopping = true;
  });
  process.once('SIGINT', () => {
    stopping = true;
  });
  // Only add a second consumer during bursts. Each claim uses SKIP LOCKED
  // and its own lease. Outside bursts keep the previous idle cadence.
  let busyUntil = 0;
  const consume = async (second: boolean) => {
    try {
      while (!stopping) {
        if (second && Date.now() >= busyUntil) {
          await new Promise((resolve) => setTimeout(resolve, 250));
          continue;
        }
        if (await worker.once()) {
          busyUntil = Date.now() + 1800;
          continue;
        }
        await new Promise((resolve) =>
          setTimeout(resolve, Date.now() < busyUntil ? 250 : 1000),
        );
      }
    } catch (error) {
      stopping = true;
      throw error;
    }
  };
  const results = await Promise.allSettled([consume(false), consume(true)]);
  await app.close();
  for (const result of results)
    if (result.status === 'rejected') throw result.reason;
}
void main().catch(() => {
  console.error('media_worker_failed');
  process.exitCode = 1;
});
