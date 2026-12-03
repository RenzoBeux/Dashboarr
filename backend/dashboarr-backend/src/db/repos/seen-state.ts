import { getDb } from "../client.js";

/**
 * Persists poller state + cross-source dedupe keys.
 * Key conventions:
 *   - `qbt:hashes:downloading`          → JSON-encoded array of torrent hashes currently downloading
 *   - `radarr:<instance>:history:seen`  → JSON-encoded array of imported-history record IDs already announced
 *   - `sonarr:<instance>:history:seen`  → JSON-encoded array of imported-history record IDs already announced
 *   - `radarr|sonarr:<instance>:history:grabbed:seen` → same, for "grabbed" history records (#464)
 *   - `overseerr:pending:ids`           → JSON-encoded array of request IDs in pending
 *   - `cleanuparr:<instance>:events:<EventType>` → `{ ids, newest }` of the last events page seen (#486)
 *   - `health:<serviceId>:online`       → "1" or "0"
 *   - `event:<source>:<type>:<extId>`   → "1" once an event has been dispatched
 *     (grab keys hold the occurrence time instead, see claimEventOccurrence)
 */

export function getState<T>(key: string): T | null {
  const row = getDb()
    .prepare<[string], { value: string }>("SELECT value FROM seen_state WHERE key = ?")
    .get(key);
  if (!row) return null;
  try {
    return JSON.parse(row.value) as T;
  } catch {
    return null;
  }
}

/** Like getState, but also returns when the row was last written. */
export function getStateEntry<T>(key: string): { value: T; updatedAt: number } | null {
  const row = getDb()
    .prepare<[string], { value: string; updated_at: number }>(
      "SELECT value, updated_at FROM seen_state WHERE key = ?",
    )
    .get(key);
  if (!row) return null;
  try {
    return { value: JSON.parse(row.value) as T, updatedAt: row.updated_at };
  } catch {
    return null;
  }
}

export function setState(key: string, value: unknown): void {
  getDb()
    .prepare(
      `INSERT INTO seen_state (key, value, updated_at)
       VALUES (?, ?, ?)
       ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
    )
    .run(key, JSON.stringify(value), Date.now());
}

export function deleteState(key: string): void {
  getDb().prepare("DELETE FROM seen_state WHERE key = ?").run(key);
}

/**
 * Atomic "claim" for event dedupe. Returns true if this is the first time we've
 * seen this key — callers should only dispatch the push when `true`.
 */
export function claimEvent(key: string): boolean {
  const result = getDb()
    .prepare(
      `INSERT INTO seen_state (key, value, updated_at)
       VALUES (?, '1', ?)
       ON CONFLICT(key) DO NOTHING`,
    )
    .run(key, Date.now());
  return result.changes === 1;
}

/**
 * Claim for an event known by several keys (#464: an import is known by its
 * downloadId and by its imported file ids, and either source may lack one).
 * Claims every key, and is true only when none was claimed before, so a later
 * sighting through any one of them counts as the same event.
 */
export function claimEventKeys(keys: readonly string[]): boolean {
  const db = getDb();
  return db.transaction(() => {
    let fresh = true;
    for (const key of keys) {
      if (!claimEvent(key)) fresh = false;
    }
    return fresh;
  })();
}

/**
 * Claim for an event that can recur under the same key (#464: the same
 * torrent grabbed again after a delete). The row holds the occurrence time
 * last claimed; another occurrence within `windowMs` of it is the same event
 * seen again (false), anything further apart is a new one and re-claims the
 * key (true).
 */
export function claimEventOccurrence(key: string, at: number, windowMs: number): boolean {
  const db = getDb();
  return db.transaction(() => {
    const row = db
      .prepare<[string], { value: string }>("SELECT value FROM seen_state WHERE key = ?")
      .get(key);
    const last = row ? Number(row.value) : NaN;
    if (Number.isFinite(last) && Math.abs(at - last) <= windowMs) return false;
    setState(key, at);
    return true;
  })();
}
