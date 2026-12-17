import type { ServiceInstanceHealthStatus } from "@/lib/types";

/**
 * One failed health check says little: a phone waking up or a busy connection
 * fails one now and then, for several services at once. A service counts as
 * offline after this many failures in a row, like the backend's
 * OFFLINE_THRESHOLD.
 */
export const OFFLINE_CONFIRMATIONS = 3;

/**
 * Failures further apart than this aren't in a row: checks stop while the app
 * is in the background, and one that failed as the phone went to sleep must
 * not count together with the first ones after it wakes.
 */
export const MAX_FAILURE_GAP_MS = 60_000;

interface Entry {
  fails: number;
  failedAt: number;
  // The last answer from the server itself.
  last: ServiceInstanceHealthStatus | null;
}

/**
 * Holds each instance's last good verdict until a failure is confirmed. With
 * nothing to hold (first check, or the URL or network just changed) the
 * failure shows at once, marked `unconfirmed` so no alert goes out yet.
 *
 * `signature` is everything the probes depend on: verdicts from another
 * network or URL are dropped, never held (#106).
 */
export function createHealthConfirmer() {
  let current: string | null = null;
  const entries = new Map<string, Entry>();

  return {
    /** Call when a round of checks starts. */
    begin(signature: string) {
      if (signature === current) return;
      current = signature;
      entries.clear();
    },

    /**
     * `final`: an offline that repeating can't change (disabled, no URL, or
     * the network guard skipped the check).
     */
    confirm(
      signature: string,
      key: string,
      result: ServiceInstanceHealthStatus,
      final = false,
      now = Date.now(),
    ): ServiceInstanceHealthStatus {
      // A round that outlived its signature must not count for the new one.
      if (signature !== current) return result;
      if (final) {
        entries.delete(key);
        return result;
      }
      if (result.status !== "offline") {
        entries.set(key, { fails: 0, failedAt: 0, last: result });
        return result;
      }
      const entry = entries.get(key) ?? { fails: 0, failedAt: 0, last: null };
      const inARow = now - entry.failedAt <= MAX_FAILURE_GAP_MS;
      // A confirmed offline stays one until the server answers again.
      const confirmed = entry.fails >= OFFLINE_CONFIRMATIONS;
      const fails = inARow || confirmed ? entry.fails + 1 : 1;
      if (fails >= OFFLINE_CONFIRMATIONS) {
        entries.set(key, { fails, failedAt: now, last: null });
        return result;
      }
      entries.set(key, { fails, failedAt: now, last: entry.last });
      return { ...(entry.last ?? result), unconfirmed: true };
    },
  };
}
