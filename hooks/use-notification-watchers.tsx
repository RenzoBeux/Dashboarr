import { useEffect, useRef } from "react";
import {
  useDownloadingTorrentsForWatcher,
} from "@/hooks/use-qbittorrent";
import { useTransmissionTorrentsForWatcher } from "@/hooks/use-transmission";
import { useDelugeTorrentsForWatcher } from "@/hooks/use-deluge";
import { getTorrents } from "@/services/qbittorrent-api";
import { useRadarrHistory } from "@/hooks/use-radarr";
import { useSonarrHistory } from "@/hooks/use-sonarr";
import { useServiceHealth } from "@/hooks/use-service-health";
import { useOverseerrRequests } from "@/hooks/use-overseerr";
import { useSeerrCapabilities } from "@/hooks/use-seerr-capabilities";
import { seerrAuthMode, seerrUsesSession } from "@/lib/seerr-auth";
import { useSabHistory } from "@/hooks/use-sabnzbd";
import { useNzbgetHistory } from "@/hooks/use-nzbget";
import { useConfigStore } from "@/store/config-store";
import { useBackendStore } from "@/store/backend-store";
import type { ServiceId } from "@/lib/constants";
import { useEnabledInstances } from "@/hooks/use-instance-target";
import { sendLocalNotification } from "@/lib/notifications";
import { offlineAlert, type OfflineInstance } from "@/lib/offline-alert";
import { shouldNotifyForInstance } from "@/lib/notification-categories";
import {
  diffGrabRecords,
  radarrGrabNotices,
  radarrGrabRelease,
  sonarrGrabNotices,
  sonarrGrabRelease,
  type GrabNotice,
  type GrabWatchState,
} from "@/lib/arr-grab-format";
import { urlBlock } from "@/lib/http-client";
import { toast } from "@/components/ui/toast";
import type {
  QBTorrent,
  TorrentState,
  SonarrHistoryRecord,
  RadarrHistoryRecord,
} from "@/lib/types";
import type { UnifiedTorrent } from "@/lib/torrent-adapter";

// Categories Radarr/Sonarr set on jobs they manage. The arr-specific watchers
// already notify on those, so the download-client watchers skip them to avoid
// double-firing.
const MANAGED_CATEGORIES = new Set(["radarr", "sonarr", "tv-sonarr"]);

function isManagedByArr(category: string): boolean {
  return MANAGED_CATEGORIES.has(category.toLowerCase());
}

// Post-download states. `pausedUP`/`stoppedUP` cover qBT 4.x and 5.x naming.
// Excluding pausedDL/stoppedDL here is what stops a pause from being mistaken
// for a completion.
const COMPLETED_STATES: TorrentState[] = [
  "uploading",
  "pausedUP",
  "stoppedUP",
  "queuedUP",
  "stalledUP",
  "checkingUP",
  "forcedUP",
];

function isCompletedState(state: TorrentState): boolean {
  return COMPLETED_STATES.includes(state);
}

// Used by the watcher children to decide whether to fire local notifications.
// All four conditions must be met: notifications hydrated + globally enabled
// + the per-kind toggle on + no backend currently pushing.
interface BaseGate {
  hydrated: boolean;
  enabled: boolean;
  backendActive: boolean;
}

/**
 * Renders one watcher child per (kind, enabled instance) pair so each
 * instance owns its own polling cadence and previous-state ref. Children all
 * return null — they exist purely to scope hooks per instance, which the
 * single-effect approach can't do without breaking the rules of hooks.
 *
 * Must be rendered inside a QueryClientProvider.
 */
export function NotificationWatchers() {
  // Notification settings now live on the config store; hydration is bundled
  // into useConfigStore.hydrate() so the toggles can't read defaults before
  // AsyncStorage has been loaded into the in-memory cache.
  const hydrated = useConfigStore((s) => s.hydrated);
  const settings = useConfigStore((s) => s.notificationSettings);
  const enabled = settings.enabled;

  // When a backend is paired AND currently reachable, defer notifications to
  // it so the user doesn't get double-notified (one local, one push). If the
  // backend goes offline (2 consecutive /health failures), `backendActive`
  // flips back to false and local watchers take over again.
  const backendActive = useBackendStore(
    (s) => s.hydrated && !!s.sharedSecret && !!s.url && s.isHealthy,
  );

  const gate: BaseGate = { hydrated, enabled, backendActive };

  const qbInstances = useEnabledInstances("qbittorrent");
  const transmissionInstances = useEnabledInstances("transmission");
  const delugeInstances = useEnabledInstances("deluge");
  const sabInstances = useEnabledInstances("sabnzbd");
  const nzbgetInstances = useEnabledInstances("nzbget");
  const radarrInstances = useEnabledInstances("radarr");
  const sonarrInstances = useEnabledInstances("sonarr");
  const overseerrInstances = useEnabledInstances("overseerr");

  // Per-instance `active` consults the override map first, then the global
  // category toggle. shouldNotifyForInstance already short-circuits on the
  // master `enabled` flag.
  const liveActive = (cat: Parameters<typeof shouldNotifyForInstance>[0], id: string) =>
    !backendActive && hydrated && shouldNotifyForInstance(cat, id, settings);

  return (
    <>
      {qbInstances.map((inst) => (
        <QbDownloadWatcher
          key={inst.id}
          instanceId={inst.id}
          active={liveActive("torrentCompleted", inst.id)}
        />
      ))}
      {transmissionInstances.map((inst) => (
        <TransmissionDownloadWatcher
          key={inst.id}
          instanceId={inst.id}
          active={liveActive("torrentCompleted", inst.id)}
        />
      ))}
      {delugeInstances.map((inst) => (
        <DelugeDownloadWatcher
          key={inst.id}
          instanceId={inst.id}
          active={liveActive("torrentCompleted", inst.id)}
        />
      ))}
      {sabInstances.map((inst) => (
        <SabnzbdHistoryWatcher
          key={inst.id}
          instanceId={inst.id}
          active={liveActive("sabnzbdCompleted", inst.id)}
        />
      ))}
      {nzbgetInstances.map((inst) => (
        <NzbgetHistoryWatcher
          key={inst.id}
          instanceId={inst.id}
          active={liveActive("nzbgetCompleted", inst.id)}
        />
      ))}
      {radarrInstances.map((inst) => (
        <RadarrHistoryWatcher
          key={inst.id}
          instanceId={inst.id}
          active={liveActive("radarrDownloaded", inst.id)}
          grabActive={liveActive("radarrGrabbed", inst.id)}
        />
      ))}
      {sonarrInstances.map((inst) => (
        <SonarrHistoryWatcher
          key={inst.id}
          instanceId={inst.id}
          active={liveActive("sonarrDownloaded", inst.id)}
          grabActive={liveActive("sonarrGrabbed", inst.id)}
        />
      ))}
      {overseerrInstances.map((inst) => (
        <OverseerrRequestWatcher
          key={inst.id}
          instanceId={inst.id}
          active={liveActive("overseerrNewRequest", inst.id)}
        />
      ))}
      {/* ServiceHealthWatcher fans out across every kind itself, so it
          consults the override map per-instance inside the effect — see
          implementation below. */}
      <ServiceHealthWatcher gate={gate} settings={settings} />
    </>
  );
}

// --- qBittorrent: torrent downloading → completed ---
// We only fetch torrents currently in a downloading state (a small slice
// even on huge libraries). When a hash leaves that set, we do a targeted
// verification fetch by hash to disambiguate completion (notify) from
// pause/delete (don't notify). The watcher query stays fully disabled
// unless notifications are on, qBT is enabled, completions are wanted,
// and the backend isn't already pushing — so the cost is zero at rest.
function QbDownloadWatcher({
  instanceId,
  active,
}: {
  instanceId: string;
  active: boolean;
}) {
  const { data: downloading } = useDownloadingTorrentsForWatcher(active, instanceId);
  const prevDownloading = useRef<Map<string, QBTorrent>>(new Map());
  // v42 (#310): user-muted categories for this instance. Exact, case-sensitive
  // names; "" mutes uncategorized torrents.
  const mutedList = useConfigStore(
    (s) => s.notificationSettings.qbtMutedCategories?.[instanceId],
  );

  // Reset the baseline whenever the watcher goes inactive so the next active
  // poll doesn't compare against a stale snapshot from before the gap.
  useEffect(() => {
    if (!active) prevDownloading.current = new Map();
  }, [active]);

  useEffect(() => {
    if (!active) return;
    if (!Array.isArray(downloading)) return;

    const currMap = new Map(downloading.map((t) => [t.hash, t]));
    const prev = prevDownloading.current;
    prevDownloading.current = currMap;

    const departed: QBTorrent[] = [];
    for (const [hash, t] of prev) {
      if (!currMap.has(hash)) departed.push(t);
    }
    if (departed.length === 0) return;

    // Disappearance from the downloading set could mean the torrent was
    // paused, deleted, or actually completed — verify with one targeted
    // fetch before notifying.
    void (async () => {
      try {
        const list = await getTorrents(
          { hashes: departed.map((t) => t.hash) },
          instanceId,
        );
        const freshByHash = new Map(list.map((t) => [t.hash, t]));
        const muted = new Set(mutedList ?? []);
        for (const t of departed) {
          const fresh = freshByHash.get(t.hash);
          if (fresh && isCompletedState(fresh.state)) {
            // Prefer the fresh fetch's category (it may have changed since the
            // torrent entered the downloading snapshot).
            if (muted.has(fresh.category ?? t.category ?? "")) continue;
            sendLocalNotification({
              title: "Download complete",
              body: t.name,
              data: { type: "torrent", hash: t.hash, instanceId },
            });
          }
        }
      } catch {
        // Best-effort — if verification fails, skip the notification rather
        // than risk a false positive.
      }
    })();
  }, [downloading, active, instanceId, mutedList]);

  return null;
}

// --- Transmission: torrent downloading → completed ---
// torrent-get can't filter by status server-side, so we poll the full library
// (gated by `active`, and sharing the downloads screen's query key so it
// dedupes) and track the downloading subset client-side. When a hash leaves
// that subset we look it up in the SAME payload: now seeding / 100% → notify;
// paused or gone → skip. No second fetch needed (unlike qBittorrent, whose
// watcher only sees the downloading slice).
function isTransmissionDownloading(t: UnifiedTorrent): boolean {
  return t.status === "downloading" || t.status === "stalled";
}
function isTransmissionCompleted(t: UnifiedTorrent): boolean {
  return t.status === "seeding" || t.progress >= 1;
}
function TransmissionDownloadWatcher({
  instanceId,
  active,
}: {
  instanceId: string;
  active: boolean;
}) {
  const { data: torrents } = useTransmissionTorrentsForWatcher(active, instanceId);
  const prevDownloading = useRef<Map<string, UnifiedTorrent>>(new Map());

  useEffect(() => {
    if (!active) prevDownloading.current = new Map();
  }, [active]);

  useEffect(() => {
    if (!active) return;
    if (!Array.isArray(torrents)) return;

    const byHash = new Map(torrents.map((t) => [t.hash, t]));
    const currentDownloading = new Map(
      torrents.filter(isTransmissionDownloading).map((t) => [t.hash, t]),
    );
    const prev = prevDownloading.current;
    prevDownloading.current = currentDownloading;

    for (const [hash, t] of prev) {
      if (currentDownloading.has(hash)) continue;
      const now = byHash.get(hash);
      if (!now) continue; // deleted, not completed
      if (!isTransmissionCompleted(now)) continue; // paused mid-download → skip
      // Skip torrents managed by Radarr/Sonarr — they send their own, more
      // informative notifications (label, not category, on Transmission).
      if (isManagedByArr(t.label)) continue;
      sendLocalNotification({
        title: "Download complete",
        body: now.name,
        data: { type: "transmission", hash, instanceId },
      });
    }
  }, [torrents, active, instanceId]);

  return null;
}

// --- Deluge: torrent downloading → completed ---
// Same shape as the Transmission watcher: core.get_torrents_status has no
// server-side status filter, so we poll the full library (gated by `active`,
// sharing the downloads screen's query key so it dedupes) and track the
// downloading subset client-side. When a hash leaves that subset we look it up
// in the SAME payload: now seeding / 100% → notify; paused or gone → skip.
function isDelugeDownloading(t: UnifiedTorrent): boolean {
  return t.status === "downloading" || t.status === "stalled";
}
function isDelugeCompleted(t: UnifiedTorrent): boolean {
  return t.status === "seeding" || t.progress >= 1;
}
function DelugeDownloadWatcher({
  instanceId,
  active,
}: {
  instanceId: string;
  active: boolean;
}) {
  const { data: torrents } = useDelugeTorrentsForWatcher(active, instanceId);
  const prevDownloading = useRef<Map<string, UnifiedTorrent>>(new Map());

  useEffect(() => {
    if (!active) prevDownloading.current = new Map();
  }, [active]);

  useEffect(() => {
    if (!active) return;
    if (!Array.isArray(torrents)) return;

    const byHash = new Map(torrents.map((t) => [t.hash, t]));
    const currentDownloading = new Map(
      torrents.filter(isDelugeDownloading).map((t) => [t.hash, t]),
    );
    const prev = prevDownloading.current;
    prevDownloading.current = currentDownloading;

    for (const [hash, t] of prev) {
      if (currentDownloading.has(hash)) continue;
      const now = byHash.get(hash);
      if (!now) continue; // deleted, not completed
      if (!isDelugeCompleted(now)) continue; // paused mid-download → skip
      // Skip torrents managed by Radarr/Sonarr — they send their own, more
      // informative notifications. Deluge carries the *arr name as a label
      // (Label plugin), not a category.
      if (isManagedByArr(t.label)) continue;
      sendLocalNotification({
        title: "Download complete",
        body: now.name,
        data: { type: "deluge", hash, instanceId },
      });
    }
  }, [torrents, active, instanceId]);

  return null;
}

// --- SABnzbd: new history entries with status=Completed ---
// Per-instance: each enabled SAB instance gets its own watcher with isolated
// previous-id snapshot, so a completion on instance A doesn't get muted by
// the same nzo_id appearing on instance B.
function SabnzbdHistoryWatcher({
  instanceId,
  active,
}: {
  instanceId: string;
  active: boolean;
}) {
  const { data: sabHistory } = useSabHistory(20, instanceId, active);
  const prevSabHistoryIds = useRef<Set<string> | null>(null);

  useEffect(() => {
    if (!active) {
      prevSabHistoryIds.current = null;
      return;
    }
    if (!sabHistory) return;
    const prev = prevSabHistoryIds.current;
    const currentIds = new Set(sabHistory.slots.map((s) => s.nzo_id));
    if (prev !== null) {
      for (const slot of sabHistory.slots) {
        if (prev.has(slot.nzo_id)) continue;
        if (slot.status !== "Completed") continue;
        if (isManagedByArr(slot.category)) continue;
        sendLocalNotification({
          title: "Download complete",
          body: slot.name,
          data: { type: "sabnzbd", nzoId: slot.nzo_id, instanceId },
        });
      }
    }
    prevSabHistoryIds.current = currentIds;
  }, [sabHistory, active, instanceId]);

  return null;
}

// --- NZBGet: new history entries appear (success only, per backend diff
// semantics: SUCCESS and WARNING both count as delivered) ---
function NzbgetHistoryWatcher({
  instanceId,
  active,
}: {
  instanceId: string;
  active: boolean;
}) {
  const { data: history } = useNzbgetHistory(20, instanceId, active);
  const prevIds = useRef<Set<number> | null>(null);

  useEffect(() => {
    if (!active) {
      prevIds.current = null;
      return;
    }
    if (!history) return;
    const prev = prevIds.current;
    const currentIds = new Set(history.map((h) => h.NZBID));
    if (prev !== null) {
      for (const item of history) {
        if (prev.has(item.NZBID)) continue;
        const head = item.Status.split("/")[0];
        if (head !== "SUCCESS" && head !== "WARNING") continue;
        if (isManagedByArr(item.Category)) continue;
        sendLocalNotification({
          title: "Download complete",
          body: item.NZBName,
          data: { type: "nzbget", nzbId: String(item.NZBID), instanceId },
        });
      }
    }
    prevIds.current = currentIds;
  }, [history, active, instanceId]);

  return null;
}

function radarrHistoryDisplayTitle(r: RadarrHistoryRecord): string {
  if (r.movie?.title) {
    return r.movie.year ? `${r.movie.title} (${r.movie.year})` : r.movie.title;
  }
  return r.sourceTitle ?? "";
}

function sonarrHistoryDisplayTitle(r: SonarrHistoryRecord): string {
  if (r.series?.title && r.episode) {
    const ep = `S${String(r.episode.seasonNumber ?? 0).padStart(2, "0")}E${String(r.episode.episodeNumber ?? 0).padStart(2, "0")}`;
    const epTitle = r.episode.title ? ` - ${r.episode.title}` : "";
    return `${r.series.title} ${ep}${epTitle}`;
  }
  if (r.series?.title) return r.series.title;
  return r.sourceTitle ?? "";
}

// --- Radarr / Sonarr: new `grabbed` history record appears (#464) ---
// Runs on the same page-1 history the import watchers below already poll (one
// query per instance), so grab notifications cost no extra request. Sonarr
// writes one record per episode of a grab, possibly across two polls;
// diffGrabRecords keeps a season pack to one notice while a later re-grab of
// the same release still raises its own.
function useGrabNotifications<R extends { id: number; eventType: string; date?: string }>(
  records: R[] | undefined,
  active: boolean,
  instanceId: string,
  releaseOf: (r: R) => string,
  toNotices: (fresh: R[], instanceId: string) => GrabNotice[],
) {
  const state = useRef<GrabWatchState | null>(null);

  useEffect(() => {
    if (!active) {
      state.current = null;
      return;
    }
    if (!Array.isArray(records)) return;
    const { fresh, next } = diffGrabRecords(state.current, records, releaseOf);
    state.current = next;
    for (const notice of toNotices(fresh, instanceId)) {
      sendLocalNotification(notice);
    }
  }, [records, active, instanceId, releaseOf, toNotices]);
}

// --- Radarr: new `downloadFolderImported` history record appears ---
// Queue diffing produced false positives (delay-profile holds, internal state
// transitions); history records are immutable and explicit about completion.
// `grabActive` adds the grab diff on the same query.
function RadarrHistoryWatcher({
  instanceId,
  active,
  grabActive,
}: {
  instanceId: string;
  active: boolean;
  grabActive: boolean;
}) {
  const { data: history } = useRadarrHistory(instanceId, active || grabActive);
  const prevIds = useRef<Set<number> | null>(null);
  useGrabNotifications(history?.records, grabActive, instanceId, radarrGrabRelease, radarrGrabNotices);

  useEffect(() => {
    if (!active) {
      prevIds.current = null;
      return;
    }
    if (!Array.isArray(history?.records)) return;
    const imported = history.records.filter(
      (r) => r.eventType === "downloadFolderImported",
    );
    const currentIds = new Set(imported.map((r) => r.id));
    const prev = prevIds.current;
    if (prev !== null) {
      for (const r of imported) {
        if (prev.has(r.id)) continue;
        sendLocalNotification({
          title: "Movie downloaded",
          body: radarrHistoryDisplayTitle(r),
          data: {
            type: "radarr",
            movieId: r.movieId ?? r.movie?.id,
            historyId: r.id,
            instanceId,
          },
        });
      }
    }
    prevIds.current = currentIds;
  }, [history, active, instanceId]);

  return null;
}

// --- Sonarr: new `downloadFolderImported` history record appears ---
function SonarrHistoryWatcher({
  instanceId,
  active,
  grabActive,
}: {
  instanceId: string;
  active: boolean;
  grabActive: boolean;
}) {
  const { data: history } = useSonarrHistory(instanceId, active || grabActive);
  const prevIds = useRef<Set<number> | null>(null);
  useGrabNotifications(history?.records, grabActive, instanceId, sonarrGrabRelease, sonarrGrabNotices);

  useEffect(() => {
    if (!active) {
      prevIds.current = null;
      return;
    }
    if (!Array.isArray(history?.records)) return;
    const imported = history.records.filter(
      (r) => r.eventType === "downloadFolderImported",
    );
    const currentIds = new Set(imported.map((r) => r.id));
    const prev = prevIds.current;
    if (prev !== null) {
      for (const r of imported) {
        if (prev.has(r.id)) continue;
        sendLocalNotification({
          title: "Episode downloaded",
          body: sonarrHistoryDisplayTitle(r),
          data: {
            type: "sonarr",
            seriesId: r.seriesId ?? r.series?.id,
            historyId: r.id,
            instanceId,
          },
        });
      }
    }
    prevIds.current = currentIds;
  }, [history, active, instanceId]);

  return null;
}

// --- Service health: any instance online → offline ---
// Per-instance: fire one notification per (kind, instance) that goes offline.
// The instance name lands in the body so multi-instance setups can tell
// "Radarr (4K) is offline" from "Radarr (1080p) is offline".
//
// Receives the full settings object (not a pre-resolved boolean) so it can
// consult per-instance "serviceOffline" overrides — different instances of
// the same kind can opt in or out independently.
function ServiceHealthWatcher({
  gate,
  settings,
}: {
  gate: BaseGate;
  settings: import("@/store/config-store").NotificationSettings;
}) {
  const { data: health } = useServiceHealth();
  // Offline alerts are GLOBAL: you're notified about any configured instance
  // going down regardless of which workspace is active — matching the
  // completion/import/request watchers above, so a drop on a server that lives
  // on another dashboard still reaches you. Tapping the alert jumps to a
  // workspace that has the instance attached (activateDashboardForInstance in
  // app/_layout.tsx). The usable-URL guard below still suppresses false
  // "offline" alerts for an instance with no reachable URL on this network.
  const prevHealth = useRef<Map<string, boolean> | null>(null);

  useEffect(() => {
    if (gate.backendActive) return;
    if (!gate.hydrated || !gate.enabled) return;
    if (!Array.isArray(health)) return;
    const prev = prevHealth.current;
    const store = useConfigStore.getState();
    const currentMap = new Map<string, boolean>();
    const wentOffline: OfflineInstance[] = [];
    for (const kind of health) {
      for (const inst of kind.instances) {
        const key = `${kind.id}:${inst.instanceId}`;
        // kind.id is widened to string on ServiceHealthStatus but is always
        // a ServiceId here (results are built from SERVICE_IDS).
        const kindId = kind.id as ServiceId;
        const url = store.getActiveUrl(kindId, inst.instanceId);
        // An "offline" reached without contacting the server says nothing
        // about the server: the current network has no URL to reach it on
        // (leaving home resolves a local-only server to "", see getActiveUrl),
        // or a guard skipped the probe (a LAN address off Wi-Fi, or a VPN-only
        // Remote URL with no VPN up, #394). Don't alert on it, and don't
        // record it either: keep the last real verdict, otherwise a server
        // that dies while the VPN is off never alerts once the VPN is back,
        // because the recorded "offline" hides the online→offline transition.
        // Every block counts, not only the VPN one: a private tunnel address
        // trips the LAN guard right after a reconnect too. A failure not yet
        // confirmed (lib/health-confirm.ts) waits the same way.
        const suppressed =
          !inst.online &&
          (inst.unconfirmed ||
            !url ||
            urlBlock(url, store.getInstance(kindId, inst.instanceId)) !== null);
        if (suppressed) {
          const last = prev?.get(key);
          if (last !== undefined) currentMap.set(key, last);
          continue;
        }
        currentMap.set(key, inst.online);
        if (prev !== null) {
          const wasOnline = prev.get(key);
          if (
            wasOnline === true &&
            inst.online === false &&
            shouldNotifyForInstance("serviceOffline", inst.instanceId, settings)
          ) {
            wentOffline.push({
              serviceId: kind.id,
              instanceId: inst.instanceId,
              instanceName: inst.instanceName,
            });
          }
        }
      }
    }
    prevHealth.current = currentMap;
    const alert = offlineAlert(wentOffline);
    if (alert) sendLocalNotification(alert);
  }, [health, gate.backendActive, gate.hydrated, gate.enabled, settings]);

  return null;
}

// --- Overseerr: new pending request ---
function OverseerrRequestWatcher({
  instanceId,
  active,
}: {
  instanceId: string;
  active: boolean;
}) {
  // Without MANAGE_REQUESTS the pending list is the account's OWN requests,
  // so "new request" would only ever announce what this person just asked
  // for (#332). In a sign-in mode, watch only once /auth/me says the account
  // moderates requests; the baseline reset below runs while inactive, so the
  // first fetch after it lands seeds silently instead of firing for every
  // pre-existing request. The admin API key needs no such check (it IS the
  // admin), and must not depend on one: an identity read that fails at cold
  // start while GET /request works would otherwise silence every
  // notification until some Seerr screen happens to refetch it. The query is
  // left unmounted in that mode (and while the toggle is off) so nothing is
  // fetched at launch for it.
  const inst = useConfigStore((s) =>
    (s.serviceInstances.overseerr ?? []).find((i) => i.id === instanceId),
  );
  const sessionMode = seerrUsesSession(seerrAuthMode(inst));
  const caps = useSeerrCapabilities(instanceId, active && sessionMode);
  const effective = active && (!sessionMode || (caps.loaded && caps.canManageRequests));
  const { data: overseerrRequests } = useOverseerrRequests(
    1,
    "pending",
    "added",
    instanceId,
    effective,
  );
  const prevRequestIds = useRef<Set<number> | null>(null);
  const overseerrShapeWarned = useRef(false);

  // Surface a one-shot toast when Overseerr returns a body that isn't shaped
  // like { results: [...] } — usually a reverse-proxy auth challenge or a URL
  // that doesn't actually point at Overseerr. Without this the user just sees
  // empty screens with no clue why.
  useEffect(() => {
    if (overseerrShapeWarned.current) return;
    if (overseerrRequests === undefined) return;
    if (Array.isArray(overseerrRequests?.results)) return;
    overseerrShapeWarned.current = true;
    toast(
      "Seerr returned an unexpected response. Check the URL and API key.",
      "error",
    );
  }, [overseerrRequests]);

  useEffect(() => {
    if (!effective) {
      prevRequestIds.current = null;
      return;
    }
    if (!Array.isArray(overseerrRequests?.results)) return;
    const currentIds = new Set(overseerrRequests.results.map((r) => r.id));
    const prev = prevRequestIds.current;
    if (prev !== null) {
      for (const req of overseerrRequests.results) {
        if (!prev.has(req.id)) {
          sendLocalNotification({
            title: "New request",
            body: `${req.requestedBy.displayName} requested a ${req.media.mediaType}`,
            data: { type: "overseerr", requestId: req.id, instanceId },
          });
        }
      }
    }
    prevRequestIds.current = currentIds;
  }, [overseerrRequests, effective, instanceId]);

  return null;
}
