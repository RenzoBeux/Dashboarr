import type { QueryFunctionContext } from "@tanstack/react-query";
import { POLLING_INTERVALS } from "@/lib/constants";
import { getArrHistoryHead } from "@/services/arr-signature";
import { getHistory as getRadarrHistory } from "@/services/radarr-api";
import { getHistory as getSonarrHistory } from "@/services/sonarr-api";
import type { RadarrHistory, SonarrHistory } from "@/lib/types";

/**
 * The shared `["sonarr"/"radarr", id, "history"]` cache entry: the newest 50
 * records, read by the notification watchers, the torrent posters and the
 * Recently Downloaded card. Every producer goes through here, see
 * lib/arr-queue-query.ts.
 *
 * Each record embeds a whole movie or series, so the page is a few hundred KB.
 * A poll reads the newest record and the total, and downloads the page only when
 * they don't fit the cached one. The embedded title is as old as the page.
 */
const HISTORY_PAGE_SIZE = 50;

async function readIfChanged<T extends RadarrHistory | SonarrHistory>(
  serviceId: "radarr" | "sonarr",
  instanceId: string | undefined,
  { client, queryKey }: QueryFunctionContext,
  readPage: () => Promise<T>,
): Promise<T> {
  const cached = client.getQueryState<T>(queryKey);
  // Invalidated: a pull-to-refresh, a new URL or a failed read. Read in full.
  if (cached?.data && !cached.isInvalidated) {
    const page = cached.data;
    // After a failed check the full read decides, and its error is the one shown.
    const unchanged = await getArrHistoryHead(serviceId, instanceId)
      .then(
        ({ totalRecords, records: [newest] }) =>
          totalRecords === page.totalRecords &&
          // Anywhere on the page: entries of the same moment have no fixed order.
          (!newest || page.records.some((r) => r.id === newest.id)),
      )
      .catch(() => false);
    if (unchanged) return page;
  }
  return readPage();
}

export function radarrHistoryQuery(instanceId?: string) {
  return {
    queryKey: ["radarr", instanceId, "history"] as const,
    queryFn: (context: QueryFunctionContext) =>
      readIfChanged("radarr", instanceId, context, () =>
        getRadarrHistory(1, HISTORY_PAGE_SIZE, instanceId),
      ),
    refetchInterval: POLLING_INTERVALS.queue,
  };
}

export function sonarrHistoryQuery(instanceId?: string) {
  return {
    queryKey: ["sonarr", instanceId, "history"] as const,
    queryFn: (context: QueryFunctionContext) =>
      readIfChanged("sonarr", instanceId, context, () =>
        getSonarrHistory(1, HISTORY_PAGE_SIZE, instanceId),
      ),
    refetchInterval: POLLING_INTERVALS.queue,
  };
}
