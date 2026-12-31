import { createApp } from './app';
import { closePool, queryRows } from './config/database';
import { env } from './config/env';
import { startHoldCleanupJob, stopHoldCleanupJob } from './jobs/holdCleanup';

async function bootstrap() {
  // Verify DB connectivity before accepting requests
  await queryRows('SELECT 1 AS ready');
  console.log(`[server] Connected to SQL database (${env.DB_HOST}:${env.DB_PORT}/${env.DB_NAME})`);

  const app = createApp();
  const server = app.listen(env.PORT, () => {
    console.log(`[server] SlotGrid API listening on http://localhost:${env.PORT}`);
    startHoldCleanupJob();
  });

  const shutdown = async (signal: string) => {
    console.log(`[server] Received ${signal}, shutting down gracefully...`);
    stopHoldCleanupJob();
    server.close(async () => {
      await closePool();
      process.exit(0);
    });
    setTimeout(() => process.exit(1), 10_000).unref();
  };

  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}

bootstrap().catch((err) => {
  console.error('[server] Fatal startup error:', err);
  process.exit(1);
});
