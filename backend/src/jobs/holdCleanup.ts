import { env } from '../config/env';
import { cleanupExpiredHolds } from '../services/hold.service';

let timer: NodeJS.Timeout | null = null;

export function startHoldCleanupJob(): void {
  if (timer) return;
  const intervalMs = env.HOLD_CLEANUP_INTERVAL_SECONDS * 1000;

  timer = setInterval(async () => {
    try {
      const deleted = await cleanupExpiredHolds();
      if (deleted > 0) {
        console.log(`[holdCleanup] Removed ${deleted} expired slot hold(s).`);
      }
    } catch (err) {
      console.error('[holdCleanup] Failed to purge expired holds:', err);
    }
  }, intervalMs);

  timer.unref();
}

export function stopHoldCleanupJob(): void {
  if (timer) {
    clearInterval(timer);
    timer = null;
  }
}
