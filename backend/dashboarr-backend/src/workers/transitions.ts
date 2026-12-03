import { getState, setState } from "../db/repos/seen-state.js";
import { loadNotificationSettings } from "../db/repos/config.js";
import { getEnv } from "../env.js";
import { dispatchPush } from "../push/dispatcher.js";
import {
  buildRadarrHistoryGrabEvents,
  buildSonarrHistoryGrabEvents,
} from "../push/grab-format.js";
import { importDedupe } from "../push/import-dedupe.js";
import type { TorrentState, QBTorrent } from "../services/qbittorrent.js";
import type { TransmissionTorrent } from "../services/transmission.js";
import type { DelugeTorrent } from "../services/deluge.js";
import type { SabHistorySlot } from "../services/sabnzbd.js";
import type { NzbgetHistoryItem } from "../services/nzbget.js";
import type { NotificationCategory, QbtMutedCategories } from "../types.js";
import type { RadarrHistoryRecord } from "../services/radarr.js";
import type { SonarrHistoryRecord } from "../services/sonarr.js";
import type { OverseerrRequest } from "../services/overseerr.js";
import type {
  CleanuparrEventItem,
  CleanuparrWatchedEventType,
} from "../services/cleanuparr.js";
import { planCleanuparrPushes, type CleanuparrSnapshot } from "./cleanuparr-events.js";

/**
 * State-transition logic ported from
 * C:\Users\renzi\Documents\Proyectos\Dashboarr\hooks\use-notification-watchers.ts
 *
 * Core invariant: persist the new state **before** dispatching so a crash
 * between "saw change" and "pushed" won't re-fire after restart.
 *
 * Multi-instance: every seen_state key and every push dedupeKey is namespaced
 * by the source instance UUID. Two Radarrs grabbing the same movie produce
 * two distinct dedupe keys (one per instance), so a user with both linked
 * still gets a push from each rather than one silently swallowing the other.
 */

const DOWNLOADING_STATES: readonly TorrentState[] = [
  "downloading",
  "metaDL",
  "stalledDL",
  "queuedDL",
  "forcedDL",
  "allocating",
  "checkingDL",
];

// Post-download states. `pausedUP`/`stoppedUP` cover qBT 4.x and 5.x naming.
// Excluded on purpose: pausedDL/stoppedDL (paused mid-download), error/
// missingFiles/unknown (failures), and transient states like moving/
// checkingResumeData — they resolve into one of the buckets above on the next
// poll.
const COMPLETED_STATES: readonly TorrentState[] = [
  "uploading",
  "pausedUP",
  "stoppedUP",
  "queuedUP",
  "stalledUP",
  "checkingUP",
  "forcedUP",
];

function isDownloading(state: TorrentState): boolean {
  return DOWNLOADING_STATES.includes(state);
}

function isCompleted(state: TorrentState): boolean {
  return COMPLETED_STATES.includes(state);
}

/**
 * Per-instance push title formatting. When a kind has multiple instances,
 * prefix the instance name so the user can tell "Radarr Home" from "Radarr
 * Seedbox" without opening the app. Single-instance setups stay terse.
 */
function instancePrefix(instanceName: string, multipleOfKind: boolean): string {
  return multipleOfKind ? `${instanceName}: ` : "";
}

// ---------------- qBittorrent ----------------

/** Categories that Radarr/Sonarr set on torrents they manage. */
const MANAGED_CATEGORIES = new Set(["radarr", "sonarr", "tv-sonarr"]);

function isManagedByArr(category: string): boolean {
  return MANAGED_CATEGORIES.has(category.toLowerCase());
}

/**
 * Issue #310: user-configured mute list, per qBittorrent instance. Matching is
 * exact and case-sensitive (names are picked from the server's own category
 * list; qBittorrent treats "Movies" and "movies" as distinct). "" mutes
 * uncategorized torrents.
 */
export function isQbtCategoryMuted(
  map: QbtMutedCategories | undefined,
  instanceId: string,
  category: string | undefined,
): boolean {
  const muted = map?.[instanceId];
  if (!muted || muted.length === 0) return false;
  return muted.includes(category ?? "");
}

interface QbtSnapshot {
  [hash: string]: { name: string; state: TorrentState };
}

export async function diffQbTorrents(
  instanceId: string,
  instanceName: string,
  multipleOfKind: boolean,
  torrents: QBTorrent[],
): Promise<void> {
  const key = `qbt:${instanceId}:hashes:downloading`;
  const prev = getState<QbtSnapshot>(key);
  const next: QbtSnapshot = {};
  for (const t of torrents) {
    next[t.hash] = { name: t.name, state: t.state };
  }

  // Persist first, dispatch after.
  setState(key, next);

  if (!prev) return;

  const prefix = instancePrefix(instanceName, multipleOfKind);

  // Lazily loaded on the first completion so the common no-transition poll
  // never touches notification settings.
  let mutedMap: QbtMutedCategories | undefined | null = null;

  for (const t of torrents) {
    const before = prev[t.hash];
    if (before && isDownloading(before.state) && isCompleted(t.state)) {
      // Skip notification for torrents managed by Radarr/Sonarr — those
      // services send their own, more informative notifications.
      if (isManagedByArr(t.category)) continue;

      // User-muted categories skip before dispatchPush so the dedupe key is
      // never claimed for a suppressed event.
      if (mutedMap === null) {
        mutedMap = loadNotificationSettings().qbtMutedCategories;
      }
      if (isQbtCategoryMuted(mutedMap, instanceId, t.category)) continue;

      await dispatchPush({
        category: "torrentCompleted",
        title: `${prefix}Download complete`,
        body: t.name,
        data: { type: "torrent", hash: t.hash, instanceId },
        dedupeKey: `qbt:${instanceId}:completed:${t.hash}`,
      });
    }
  }
}

// ---------------- Transmission ----------------

// Transmission `status`: 3 = queued to download, 4 = downloading. percentDone is
// the authoritative completion signal (a torrent that finishes and immediately
// stops becomes status 0, so status alone can't tell "done" from "paused").
function isTransmissionDownloading(t: { status: number; percentDone: number }): boolean {
  return t.percentDone < 1 && (t.status === 3 || t.status === 4);
}
function isTransmissionCompleted(t: { percentDone: number }): boolean {
  return t.percentDone >= 1;
}

interface TransmissionSnapshot {
  [hash: string]: { name: string; status: number; percentDone: number };
}

export async function diffTransmissionTorrents(
  instanceId: string,
  instanceName: string,
  multipleOfKind: boolean,
  torrents: TransmissionTorrent[],
): Promise<void> {
  const key = `transmission:${instanceId}:hashes:downloading`;
  const prev = getState<TransmissionSnapshot>(key);
  const next: TransmissionSnapshot = {};
  for (const t of torrents) {
    next[t.hash] = { name: t.name, status: t.status, percentDone: t.percentDone };
  }

  // Persist first, dispatch after.
  setState(key, next);
  if (!prev) return;

  const prefix = instancePrefix(instanceName, multipleOfKind);

  for (const t of torrents) {
    const before = prev[t.hash];
    if (before && isTransmissionDownloading(before) && isTransmissionCompleted(t)) {
      // Skip torrents managed by Radarr/Sonarr — those services notify
      // themselves. Transmission carries the *arr name as a label, not category.
      if (isManagedByArr(t.labels[0] ?? "")) continue;

      await dispatchPush({
        category: "torrentCompleted",
        title: `${prefix}Download complete`,
        body: t.name,
        data: { type: "transmission", hash: t.hash, instanceId },
        dedupeKey: `transmission:${instanceId}:completed:${t.hash}`,
      });
    }
  }
}

// ---------------- Deluge ----------------

// Deluge `progress` is 0-100, NOT a 0-1 fraction — the single easiest thing to
// get wrong when mirroring the Transmission block above. `state` is a
// capitalised string from a fixed vocabulary; "Downloading" covers both a live
// transfer and a stalled one (Deluge has no Stalled state), and a torrent that
// finishes and immediately stops becomes "Paused", so progress is the
// authoritative completion signal.
const DELUGE_PROGRESS_COMPLETE = 100;

function isDelugeDownloading(t: { state: string; progress: number }): boolean {
  return t.progress < DELUGE_PROGRESS_COMPLETE && t.state === "Downloading";
}
function isDelugeCompleted(t: { state: string; progress: number }): boolean {
  // Deluge forces progress to 100 whenever the state is Error, so an errored
  // torrent would otherwise read as a completed download and push a false
  // "Download complete".
  return t.state !== "Error" && t.progress >= DELUGE_PROGRESS_COMPLETE;
}

interface DelugeSnapshot {
  [hash: string]: { name: string; state: string; progress: number };
}

export async function diffDelugeTorrents(
  instanceId: string,
  instanceName: string,
  multipleOfKind: boolean,
  torrents: DelugeTorrent[],
): Promise<void> {
  const key = `deluge:${instanceId}:hashes:downloading`;
  const prev = getState<DelugeSnapshot>(key);
  const next: DelugeSnapshot = {};
  for (const t of torrents) {
    next[t.hash] = { name: t.name, state: t.state, progress: t.progress };
  }

  // Persist first, dispatch after.
  setState(key, next);
  if (!prev) return;

  const prefix = instancePrefix(instanceName, multipleOfKind);

  for (const t of torrents) {
    const before = prev[t.hash];
    if (before && isDelugeDownloading(before) && isDelugeCompleted(t)) {
      // Skip torrents managed by Radarr/Sonarr — those services notify
      // themselves. Deluge carries the *arr name as a Label-plugin label.
      if (isManagedByArr(t.label)) continue;

      await dispatchPush({
        category: "torrentCompleted",
        title: `${prefix}Download complete`,
        body: t.name,
        data: { type: "deluge", hash: t.hash, instanceId },
        dedupeKey: `deluge:${instanceId}:completed:${t.hash}`,
      });
    }
  }
}

// ---------------- Usenet (SABnzbd, NZBGet) ----------------

interface UsenetSnapshot {
  ids: string[];
}

/**
 * Identifies which fields a Usenet client's history items expose so the
 * generic completion-diff can pull out the id, name, completion check, and
 * "managed by an *arr service" check without knowing the concrete shape.
 */
interface UsenetDiffSpec<T> {
  /** Short prefix for the dedupe key (e.g. "sab", "nzbget"). */
  serviceKey: string;
  /**
   * Builds the seen_state key. SAB shipped with `sab:${id}:nzo:history`; this
   * stays parameterized so we can match that exactly and not re-fire every
   * history item on backend upgrade.
   */
  seenStateKey: (instanceId: string) => string;
  /** Notification category toggle the user can enable/disable. */
  notificationCategory: NotificationCategory;
  /** `data.type` shipped to the device — drives the deep-link router. */
  payloadType: string;
  /** `data` field name carrying the per-item id. */
  payloadIdKey: string;
  getId: (item: T) => string;
  getName: (item: T) => string;
  getCategory: (item: T) => string;
  isCompleted: (item: T) => boolean;
}

async function diffUsenetCompletionSet<T>(
  spec: UsenetDiffSpec<T>,
  instanceId: string,
  instanceName: string,
  multipleOfKind: boolean,
  items: T[],
): Promise<void> {
  const key = spec.seenStateKey(instanceId);
  const prev = getState<UsenetSnapshot>(key);
  const currentIds = items.map((i) => spec.getId(i));

  // Persist first, dispatch after — a crash between snapshot and push must not
  // re-fire on restart.
  setState(key, { ids: currentIds });

  if (!prev) return;
  const prevSet = new Set(prev.ids);
  const prefix = instancePrefix(instanceName, multipleOfKind);

  for (const item of items) {
    const id = spec.getId(item);
    if (prevSet.has(id)) continue;
    if (!spec.isCompleted(item)) continue;
    if (isManagedByArr(spec.getCategory(item))) continue;

    await dispatchPush({
      category: spec.notificationCategory,
      title: `${prefix}Download complete`,
      body: spec.getName(item),
      data: {
        type: spec.payloadType,
        [spec.payloadIdKey]: id,
        instanceId,
      },
      dedupeKey: `${spec.serviceKey}:${instanceId}:completed:${id}`,
    });
  }
}

const SAB_DIFF: UsenetDiffSpec<SabHistorySlot> = {
  serviceKey: "sab",
  // Pre-refactor key shape — keep verbatim so existing snapshots still match.
  seenStateKey: (id) => `sab:${id}:nzo:history`,
  notificationCategory: "sabnzbdCompleted",
  payloadType: "sabnzbd",
  payloadIdKey: "nzoId",
  getId: (s) => s.nzo_id,
  getName: (s) => s.name,
  getCategory: (s) => s.category,
  isCompleted: (s) => s.status === "Completed",
};

const NZBGET_DIFF: UsenetDiffSpec<NzbgetHistoryItem> = {
  serviceKey: "nzbget",
  seenStateKey: (id) => `nzbget:${id}:history`,
  notificationCategory: "nzbgetCompleted",
  payloadType: "nzbget",
  payloadIdKey: "nzbId",
  getId: (h) => String(h.NZBID),
  getName: (h) => h.NZBName,
  getCategory: (h) => h.Category,
  // History `Status` is "SUCCESS/ALL", "FAILURE/PAR", "WARNING/HEALTH", etc.
  // SUCCESS and WARNING both mean the file landed; FAILURE/DELETED do not.
  isCompleted: (h) => {
    const head = h.Status.split("/")[0];
    return head === "SUCCESS" || head === "WARNING";
  },
};

export async function diffSabHistory(
  instanceId: string,
  instanceName: string,
  multipleOfKind: boolean,
  slots: SabHistorySlot[],
): Promise<void> {
  await diffUsenetCompletionSet(SAB_DIFF, instanceId, instanceName, multipleOfKind, slots);
}

export async function diffNzbgetHistory(
  instanceId: string,
  instanceName: string,
  multipleOfKind: boolean,
  items: NzbgetHistoryItem[],
): Promise<void> {
  await diffUsenetCompletionSet(NZBGET_DIFF, instanceId, instanceName, multipleOfKind, items);
}

// ---------------- Radarr ----------------

function radarrDisplayTitle(r: RadarrHistoryRecord): string {
  if (r.movie?.title) {
    return r.movie.year ? `${r.movie.title} (${r.movie.year})` : r.movie.title;
  }
  return r.sourceTitle ?? "";
}

// Diffs Radarr's /history endpoint for newly-imported releases. We only
// announce records with eventType "downloadFolderImported" — the queue can
// shed items for many non-success reasons (delay profile, manual removal,
// internal state transitions), so queue disappearance is not a reliable
// success signal.
export async function diffRadarrHistory(
  instanceId: string,
  instanceName: string,
  multipleOfKind: boolean,
  records: RadarrHistoryRecord[],
): Promise<void> {
  const key = `radarr:${instanceId}:history:seen`;
  const prev = getState<number[]>(key);

  const imported = records.filter((r) => r.eventType === "downloadFolderImported");
  const currentIds = imported.map((r) => r.id);

  setState(key, currentIds);
  if (!prev) return;

  const prevSet = new Set(prev);
  const prefix = instancePrefix(instanceName, multipleOfKind);

  for (const r of imported) {
    if (prevSet.has(r.id)) continue;
    await dispatchPush({
      category: "radarrDownloaded",
      title: `${prefix}Movie downloaded`,
      body: radarrDisplayTitle(r),
      data: { type: "radarr", movieId: r.movieId ?? r.movie?.id, instanceId },
      ...(importDedupe("radarr", instanceId, r.downloadId, [r.data?.fileId], [r.movieId ?? r.movie?.id]) ?? {
        dedupeKey: `radarr:${instanceId}:history:${r.id}`,
      }),
    });
  }
}

// Diffs the same /history page for new "grabbed" records (#464). Its own seen
// key keeps the grab baseline independent of the import one above, so the
// first poll after upgrading only seeds it (no backlog of old grabs). The
// dedupe key matches the Grab webhook's (see push/grab-format.ts), so a user
// with both sources gets one push.
export async function diffRadarrGrabs(
  instanceId: string,
  instanceName: string,
  multipleOfKind: boolean,
  records: RadarrHistoryRecord[],
): Promise<void> {
  const key = `radarr:${instanceId}:history:grabbed:seen`;
  const prev = getState<number[]>(key);

  const grabbed = records.filter((r) => r.eventType === "grabbed");
  setState(key, grabbed.map((r) => r.id));
  if (!prev) return;

  const prevSet = new Set(prev);
  const fresh = grabbed.filter((r) => !prevSet.has(r.id));
  const prefix = instancePrefix(instanceName, multipleOfKind);
  for (const event of buildRadarrHistoryGrabEvents(fresh, instanceId, prefix)) {
    await dispatchPush(event);
  }
}

// ---------------- Sonarr ----------------

function sonarrDisplayTitle(r: SonarrHistoryRecord): string {
  if (r.series?.title && r.episode) {
    const ep = `S${String(r.episode.seasonNumber ?? 0).padStart(2, "0")}E${String(r.episode.episodeNumber ?? 0).padStart(2, "0")}`;
    const epTitle = r.episode.title ? ` - ${r.episode.title}` : "";
    return `${r.series.title} ${ep}${epTitle}`;
  }
  if (r.series?.title) return r.series.title;
  return r.sourceTitle ?? "";
}

// Diffs Sonarr's /history endpoint for newly-imported releases. See the
// Radarr equivalent above for why we no longer diff /queue (Sonarr's Delay
// Profile and other internal transitions cause queue items to disappear
// without being imported, which previously fired false-positive notifications).
export async function diffSonarrHistory(
  instanceId: string,
  instanceName: string,
  multipleOfKind: boolean,
  records: SonarrHistoryRecord[],
): Promise<void> {
  const key = `sonarr:${instanceId}:history:seen`;
  const prev = getState<number[]>(key);

  const imported = records.filter((r) => r.eventType === "downloadFolderImported");
  const currentIds = imported.map((r) => r.id);

  setState(key, currentIds);
  if (!prev) return;

  const prevSet = new Set(prev);
  const prefix = instancePrefix(instanceName, multipleOfKind);
  // A 1.11.1 webhook keyed an import without a downloadId by its file's first
  // episode, so each record checks every episode of its file.
  const fileEpisodes = new Map<string, number[]>();
  for (const r of imported) {
    const fileId = r.data?.fileId;
    if (fileId && r.episodeId !== undefined) {
      fileEpisodes.set(fileId, [...(fileEpisodes.get(fileId) ?? []), r.episodeId]);
    }
  }

  for (const r of imported) {
    if (prevSet.has(r.id)) continue;
    const episodeIds = (r.data?.fileId && fileEpisodes.get(r.data.fileId)) || [r.episodeId];
    await dispatchPush({
      category: "sonarrDownloaded",
      title: `${prefix}Episode downloaded`,
      body: sonarrDisplayTitle(r),
      data: { type: "sonarr", seriesId: r.seriesId ?? r.series?.id, instanceId },
      ...(importDedupe("sonarr", instanceId, r.downloadId, [r.data?.fileId], episodeIds) ?? {
        dedupeKey: `sonarr:${instanceId}:history:${r.id}`,
      }),
    });
  }
}

// Sonarr counterpart of diffRadarrGrabs. Sonarr writes one "grabbed" record
// per episode, so a season pack is grouped into a single push by release.
export async function diffSonarrGrabs(
  instanceId: string,
  instanceName: string,
  multipleOfKind: boolean,
  records: SonarrHistoryRecord[],
): Promise<void> {
  const key = `sonarr:${instanceId}:history:grabbed:seen`;
  const prev = getState<number[]>(key);

  const grabbed = records.filter((r) => r.eventType === "grabbed");
  setState(key, grabbed.map((r) => r.id));
  if (!prev) return;

  const prevSet = new Set(prev);
  const fresh = grabbed.filter((r) => !prevSet.has(r.id));
  const prefix = instancePrefix(instanceName, multipleOfKind);
  for (const event of buildSonarrHistoryGrabEvents(fresh, instanceId, prefix)) {
    await dispatchPush(event);
  }
}

// ---------------- Overseerr ----------------

interface OverseerrSnapshot {
  ids: number[];
}

export async function diffOverseerrPending(
  instanceId: string,
  instanceName: string,
  multipleOfKind: boolean,
  requests: OverseerrRequest[],
): Promise<void> {
  const key = `overseerr:${instanceId}:pending:ids`;
  const prev = getState<OverseerrSnapshot>(key);
  const currentIds = requests.map((r) => r.id);
  setState(key, { ids: currentIds });

  if (!prev) return;
  const prevSet = new Set(prev.ids);

  const prefix = instancePrefix(instanceName, multipleOfKind);

  for (const req of requests) {
    if (!prevSet.has(req.id)) {
      await dispatchPush({
        category: "overseerrNewRequest",
        title: `${prefix}New request`,
        body: `${req.requestedBy.displayName} requested a ${req.media.mediaType}`,
        data: { type: "overseerr", requestId: req.id, instanceId },
        dedupeKey: `overseerr:${instanceId}:new:${req.id}`,
      });
    }
  }
}

// ---------------- Cleanuparr ----------------

// Diffs the newest page of one Cleanuparr event type (#486). The planner in
// cleanuparr-events.ts picks the fresh events and builds the copy. The poller
// keeps running while the category is off (the dispatcher gates it), so the
// baseline never goes stale and turning it on later doesn't push a backlog.
export async function diffCleanuparrEvents(
  instanceId: string,
  instanceName: string,
  multipleOfKind: boolean,
  eventType: CleanuparrWatchedEventType,
  items: CleanuparrEventItem[],
  totalCount?: number,
): Promise<void> {
  const key = `cleanuparr:${instanceId}:events:${eventType}`;
  const prev = getState<CleanuparrSnapshot>(key);
  const plan = planCleanuparrPushes(prev, items, {
    instanceId,
    instanceName,
    multipleOfKind,
    eventType,
    totalCount,
  });

  // Persist first, dispatch after.
  setState(key, plan.next);
  for (const event of plan.pushes) {
    await dispatchPush(event);
  }
}

// ---------------- Service health ----------------

/** Require this many consecutive failed pings before declaring a service offline. */
const OFFLINE_THRESHOLD = getEnv().OFFLINE_THRESHOLD;

interface HealthState {
  online: boolean;
  failCount: number;
}

export async function diffHealth(
  instanceId: string,
  kind: string,
  displayName: string,
  online: boolean,
): Promise<void> {
  const key = `health:${instanceId}:online`;
  const prev = getState<HealthState>(key);

  if (!prev) {
    setState(key, { online, failCount: online ? 0 : 1 });
    return;
  }

  if (online) {
    setState(key, { online: true, failCount: 0 });
    return;
  }

  // Ping failed — increment consecutive failure count
  const failCount = prev.failCount + 1;

  if (failCount >= OFFLINE_THRESHOLD && prev.online) {
    setState(key, { online: false, failCount });
    // displayName is the per-instance name the user configured ("Radarr Home"
    // / "Radarr Seedbox"). For single-instance setups it's typically just the
    // kind name, matching the pre-multi-instance phrasing. No multipleOfKind
    // branching needed.
    await dispatchPush({
      category: "serviceOffline",
      title: "Service offline",
      body: `${displayName} is unreachable`,
      data: { type: "health", serviceId: kind, instanceId },
      dedupeKey: `health:offline:${instanceId}:${Date.now() - (Date.now() % 300000)}`,
      // dedupe window is rounded to 5min buckets so flapping doesn't spam
    });
  } else {
    setState(key, { online: prev.online, failCount });
  }
}
