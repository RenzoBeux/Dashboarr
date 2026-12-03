import type { PushEvent } from "../types.js";

/**
 * Dedupe keys for a "Movie downloaded" / "Episode downloaded" push, shared by
 * the Radarr/Sonarr Download webhook and the history poller's
 * "downloadFolderImported" records (#464), so a user with the webhook's On
 * File Import ticked and the poller running gets one push instead of two.
 *
 * An import is known by two ids, and upstream fills each from the same import
 * event in both sources:
 * - its downloadId. One per release, so a Sonarr season pack, which imports
 *   (and fires the webhook) once per file, still pushes once. The key is the
 *   poller's original one, so imports announced before stay claimed.
 * - its imported file id (`episodeFile.id` / `movieFile.id` on the webhook,
 *   `data.fileId` on the history record). It matches the two sources when one
 *   of them has no downloadId: a manual import's webhook carries none, while
 *   its history record may get one from the grab.
 * The dispatcher claims every key, and a sighting under any of them counts as
 * the same import.
 *
 * Backends up to 1.11.1 claimed the webhook's sighting as
 * `<kind>:webhook:<namespace>:<downloadId>`, or by movie / episode id
 * (`legacyItemIds`, from the poller) when it had no downloadId. Those are
 * checked as legacy keys, so an import announced just before an upgrade
 * doesn't push again after it.
 *
 * `namespace` is the instance id, or "any" when the webhook can't tell which
 * instance sent it (several instances and no `?instance=`); that case can't
 * match the poller and may still push twice. Null when the import has neither
 * id, and the caller keeps its own fallback key.
 */
export function importDedupe(
  kind: "radarr" | "sonarr",
  namespace: string,
  downloadId: string | undefined,
  fileIds: readonly (number | string | undefined)[],
  legacyItemIds: readonly (number | undefined)[] = [],
): Pick<PushEvent, "dedupeKey" | "dedupeAliases" | "dedupeLegacyKeys"> | null {
  const keys = [
    ...(downloadId ? [`${kind}:${namespace}:downloaded:${downloadId}`] : []),
    ...[...new Set(fileIds.filter((id) => id !== undefined && id !== "").map(String))].map(
      (id) => `${kind}:${namespace}:file:${id}`,
    ),
  ];
  const [dedupeKey, ...dedupeAliases] = keys;
  if (!dedupeKey) return null;
  const dedupeLegacyKeys = [
    ...(downloadId ? [downloadId] : []),
    ...legacyItemIds.filter((id) => id !== undefined),
  ].map((id) => `${kind}:webhook:${namespace}:${id}`);
  return {
    dedupeKey,
    ...(dedupeAliases.length > 0 ? { dedupeAliases } : {}),
    ...(dedupeLegacyKeys.length > 0 ? { dedupeLegacyKeys } : {}),
  };
}
