import { POLLING_INTERVALS } from "@/lib/constants";
import type { UnifiedTorrent } from "@/lib/torrent-adapter";
import { isYoungerThan } from "@/lib/utils";

// rTorrent has no "what changed since" request. The repeated read therefore asks
// only for torrents that are doing something or changed state recently (see
// CHANGED_FILTER in services/rtorrent-api.ts) plus the torrent count, and lays
// them over the last answer here. Anything that doesn't add up means a full read.

export interface RtorrentList {
  torrents: UnifiedTorrent[];
  // Server and user the list came from; a list is never merged across sources.
  source: string;
  // When the last read started, and the last full one (ms).
  readAt: number;
  fullAt: number;
  // This server rejected the small request (rTorrent before 0.9.8).
  fullOnly: boolean;
}

// After a longer gap (app in the background) the small request could miss a
// change. Leaves room for a slow full read (15 s timeout) plus the 5 s interval.
const MAX_GAP_MS = 25_000;

export function canReadChanges(prev: RtorrentList, source: string, now: number): boolean {
  return (
    !prev.fullOnly &&
    prev.source === source &&
    isYoungerThan(prev.readAt, MAX_GAP_MS, now) &&
    // Labels, paths and tracker messages of idle torrents need a full read.
    isYoungerThan(prev.fullAt, POLLING_INTERVALS.torrentFullList, now)
  );
}

// Returns null when the answer can't be explained by `changed` alone.
export function mergeRtorrentChanges(
  prev: UnifiedTorrent[],
  changed: UnifiedTorrent[],
  count: number,
): UnifiedTorrent[] | null {
  const pending = new Map(changed.map((t) => [t.hash, t]));
  const out: UnifiedTorrent[] = [];
  for (const t of prev) {
    const update = pending.get(t.hash);
    if (update) {
      pending.delete(t.hash);
      out.push(update);
    } else if (t.status === "seeding" || t.status === "paused") {
      // Idle now; a rate left over from the last answer has run out.
      out.push(t.dlSpeed || t.upSpeed ? { ...t, dlSpeed: 0, upSpeed: 0, eta: -1 } : t);
    } else {
      // Unfinished and checking torrents are always in the answer, so this one
      // finished, stopped or was removed without us seeing its new state.
      return null;
    }
  }
  out.push(...pending.values());
  // A different count means a torrent was removed.
  return out.length === count ? out : null;
}
