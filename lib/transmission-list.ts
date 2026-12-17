import { POLLING_INTERVALS } from "@/lib/constants";
import type { UnifiedTorrent } from "@/lib/torrent-adapter";

// Transmission answers `ids: "recently-active"` with the torrents that changed
// in the last 60 seconds plus the ids of the ones removed in that time. These
// helpers decide when that answer is enough to bring an earlier list up to date.

// Below the server's 60 s, which it counts in whole seconds.
const CHANGES_WINDOW_MS = 45_000;

// `id` is only valid until Transmission restarts. `removed` is made of these.
export interface TransmissionListTorrent extends UnifiedTorrent {
  id: number;
}

export interface TransmissionTorrentList {
  torrents: TransmissionListTorrent[];
  // Session token the answer belongs to. Transmission picks a new one at every
  // start (and hourly), so the same token means the same running server.
  sessionId: string | undefined;
  requestedAt: number;
  fullListAt: number;
}

export interface TransmissionChanges {
  torrents: TransmissionListTorrent[];
  removed: number[] | undefined;
  sessionId: string | undefined;
}

// Date.now() can jump backwards, so an age below zero counts as too old.
function isYoungerThan(timestamp: number, maxAge: number, now: number): boolean {
  const age = now - timestamp;
  return age >= 0 && age < maxAge;
}

export function canRequestChanges(base: TransmissionTorrentList, now: number): boolean {
  return (
    !!base.sessionId &&
    isYoungerThan(base.requestedAt, CHANGES_WINDOW_MS, now) &&
    // Some edits made by another client never count as recent activity: labels before
    // Transmission 4.1, and which files of a torrent are wanted (its progress).
    isYoungerThan(base.fullListAt, POLLING_INTERVALS.torrentFullList, now)
  );
}

/**
 * The base list with the changes applied, or null when they don't fit it and the
 * full list is needed. `now` is the time the answer arrived: one that took too
 * long no longer reaches back to the base list.
 */
export function applyChanges(
  base: TransmissionTorrentList,
  changes: TransmissionChanges,
  requestedAt: number,
  now: number,
): TransmissionTorrentList | null {
  if (!changes.removed || changes.sessionId !== base.sessionId) return null;
  if (!isYoungerThan(base.requestedAt, CHANGES_WINDOW_MS, now)) return null;

  const byId = new Map(base.torrents.map((t) => [t.id, t]));
  for (const id of changes.removed) byId.delete(id);
  for (const t of changes.torrents) byId.set(t.id, t);
  return { ...base, torrents: [...byId.values()], requestedAt };
}
