/**
 * Dedupe key for a "Movie downloaded" / "Episode downloaded" push, shared by
 * the Radarr/Sonarr Download webhook and the history poller's
 * "downloadFolderImported" records (#464). Upstream fills both from the same
 * import event's DownloadId, so a user with the webhook's On File Import
 * ticked and the poller running gets one push instead of two. The same key
 * also collapses a Sonarr season pack, which imports (and fires the webhook)
 * once per file under one downloadId.
 *
 * It is the poller's original key, so imports announced before the webhook
 * started using it stay claimed. `namespace` is the instance id, or "any" when
 * the webhook can't tell which instance sent it (several instances and no
 * `?instance=`); that case can't match the poller and may still push twice.
 * Without a downloadId the two sources share no identity, so each keeps its
 * own fallback key.
 */
export function importDedupeKey(
  kind: "radarr" | "sonarr",
  namespace: string,
  downloadId: string,
): string {
  return `${kind}:${namespace}:downloaded:${downloadId}`;
}
