import {
  getAllWantedMissing,
  getRadarrPoster,
  removeFromQueue,
  forceImportQueueItem,
} from "@/services/radarr-api";
import type { RadarrQueue, RadarrWantedMissing } from "@/lib/types";
import type { ArrQueueAdapter } from "@/lib/arr-queue-adapter";
import { fetchRadarrQueue } from "@/lib/arr-queue-query";
import { isHeldQueueRecord, queueEtaLabel } from "@/lib/arr-poster-status";
import {
  queueImportBlocked,
  queueIssueMessages,
  queueIssueSeverity,
  queueStatusLabel,
} from "@/lib/arr-queue-issues";

export const radarrArrQueueAdapter: ArrQueueAdapter = {
  serviceId: "radarr",
  displayName: "Radarr",
  listRoute: "/(tabs)/movies",
  emptyQueueLabel: "No movies in queue",
  badgeColor: "rgba(37, 99, 235, 0.9)",
  mediaType: "movie",

  queueQueryKey: (instanceId) => ["radarr", instanceId, "queue"] as const,
  // Shares the full wanted/missing cache entry with useWantedMissing and
  // StillPendingCard so filtering by isAvailable does not double-fetch.
  wantedQueryKey: (instanceId) => ["radarr", instanceId, "wanted", "all"] as const,

  // Same key + args as useRadarrQueue, so the widget shares its cache entry.
  fetchQueue: (instanceId) => fetchRadarrQueue(instanceId),

  toItems: (data, instanceId) =>
    ((data as RadarrQueue).records ?? []).map((item) => {
      // Movie ids aren't globally unique across instances, so the detail link
      // carries the source instance id — the detail screen queries that
      // instance instead of the user's currently-active Radarr.
      const movieId = item.movie?.id ?? item.movieId;
      return {
        id: item.id,
        posterUrl: getRadarrPoster(item.movie?.images),
        title: item.movie?.title || item.title,
        subtitle: queueEtaLabel(item),
        qualityLabel: item.quality.quality.name,
        progress: item.size > 0 ? (item.size - item.sizeleft) / item.size : 0,
        held: isHeldQueueRecord(item),
        detailPath: movieId
          ? `/movie/${movieId}?instanceId=${instanceId}`
          : null,
        releaseTitle: item.title,
        severity: queueIssueSeverity(item),
        statusLabel: queueStatusLabel(item),
        messages: queueIssueMessages(item),
        downloadId: item.downloadId,
        canForceImport: queueImportBlocked(item) && !!item.downloadId,
      };
    }),

  // Radarr's /wanted/missing includes monitored movies that have not been
  // released yet (isAvailable: false). Walk the full list (cached under the
  // shared ["radarr", id, "wanted", "all"] key) and count only available movies
  // so unreleased titles don't show a Missing badge or block hide-when-empty.
  fetchWanted: (instanceId) => getAllWantedMissing(instanceId),
  wantedCount: (data) =>
    ((data as RadarrWantedMissing).records ?? []).filter((m) => m.isAvailable)
      .length,

  removeFromQueue: (instanceId, queueId, opts) =>
    removeFromQueue(queueId, opts, instanceId),

  forceImport: (instanceId, downloadId) =>
    forceImportQueueItem(downloadId, instanceId),

  supportsManualImport: true,
};
