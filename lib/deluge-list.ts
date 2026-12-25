import type { UnifiedTorrent } from "@/lib/torrent-adapter";

// Pure helpers for refreshDelugeTorrents (services/deluge-api.ts), which updates
// a cached torrent list from small answers instead of reading all of it again.

/** `state` of core.get_filter_tree: how many torrents are in each state. */
export type DelugeStateCounts = [state: string, count: number][];

// An errored torrent shows its error message as the label, not its state.
function stateOf(t: UnifiedTorrent): string {
  return t.status === "errored" ? "Error" : t.statusLabel;
}

/** Transferring, or in a state that moves on by itself: re-read on every poll. */
export function isBusy(t: UnifiedTorrent): boolean {
  if (t.dlSpeed > 0 || t.upSpeed > 0) return true;
  switch (t.status) {
    case "downloading":
    case "stalled":
    case "checking":
    case "other": // Moving
      return true;
    default:
      return false;
  }
}

/** Whether the list has as many torrents in each state as Deluge counts. */
export function matchesStateCounts(
  torrents: UnifiedTorrent[],
  counts: DelugeStateCounts | undefined,
): boolean {
  if (!Array.isArray(counts)) return false;
  const own = new Map<string, number>([["All", torrents.length]]);
  for (const t of torrents) {
    const state = stateOf(t);
    own.set(state, (own.get(state) ?? 0) + 1);
  }
  // "Active" counts transfers, not a state: it overlaps the others.
  return counts.every(([state, n]) => state === "Active" || (own.get(state) ?? 0) === n);
}

/** Hashes that are new or whose state differs from the list. */
export function changedHashes(
  torrents: UnifiedTorrent[],
  states: Record<string, { state?: string }>,
): string[] {
  const known = new Map(torrents.map((t) => [t.hash, stateOf(t)]));
  return Object.keys(states).filter((hash) => known.get(hash) !== states[hash]?.state);
}

/**
 * Put re-read torrents into the list, keeping its order. Deluge leaves unknown
 * hashes out of its answer, so one we asked for and didn't get back is gone.
 */
export function mergeTorrents(
  torrents: UnifiedTorrent[],
  fresh: UnifiedTorrent[],
  asked: string[] = [],
): UnifiedTorrent[] {
  const byHash = new Map(torrents.map((t) => [t.hash, t]));
  const found = new Set(fresh.map((t) => t.hash));
  for (const hash of asked) if (!found.has(hash)) byHash.delete(hash);
  for (const t of fresh) byHash.set(t.hash, t);
  return [...byHash.values()];
}
