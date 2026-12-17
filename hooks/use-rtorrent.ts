import { queryOptions, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useInstanceTarget } from "@/hooks/use-instance-target";
import { POLLING_INTERVALS } from "@/lib/constants";
import type { RtorrentList } from "@/lib/rtorrent-list";
import {
  getRtorrentGlobalStats,
  readRtorrentList,
  setRtorrentGlobalLimits,
} from "@/services/rtorrent-api";
import { useConfigStore } from "@/store/config-store";

// Shared rtorrent query/mutation hooks. Kept in their own module (not the
// adapter) so the speed-limits sheet can import them without a cycle through
// lib/torrent-adapters/rtorrent.ts (which imports the sheet's control).

function listSource(instanceId: string): string {
  const store = useConfigStore.getState();
  return JSON.stringify([
    store.getActiveUrl("rtorrent", instanceId),
    store.getInstance("rtorrent", instanceId)?.rpcPath ?? "",
    store.instanceSecrets[instanceId]?.username ?? "",
  ]);
}

const selectTorrents = (list: RtorrentList) => list.torrents;

// The torrent list, shared by the Downloads tab and the dashboard card. Polls
// build on the cached answer; an invalidated one (after a pull-to-refresh, pause,
// delete, … or a failed poll) is read in full.
export function rtorrentTorrentsQuery(instanceId: string | null) {
  return queryOptions({
    queryKey: ["rtorrent", instanceId, "torrents", "all"],
    queryFn: ({ client, queryKey }) => {
      const state = client.getQueryState<RtorrentList>(queryKey);
      return readRtorrentList(
        listSource(instanceId ?? ""),
        instanceId ?? undefined,
        state?.isInvalidated ? undefined : state?.data,
      );
    },
    select: selectTorrents,
    refetchInterval: POLLING_INTERVALS.activeTorrents,
  });
}

export function useRtorrentGlobalStats(instanceId?: string) {
  const { instanceId: id, enabled } = useInstanceTarget("rtorrent", instanceId);
  return useQuery({
    queryKey: ["rtorrent", id, "globalStats"],
    queryFn: () => getRtorrentGlobalStats(id ?? undefined),
    refetchInterval: POLLING_INTERVALS.transferSpeed,
    enabled: enabled && !!id,
  });
}

// The adapter surface is bytes/s (qBittorrent parity); rtorrent's setters are
// KiB/s, so convert here.
export function useSetRtorrentGlobalLimits(instanceId?: string) {
  const queryClient = useQueryClient();
  const { instanceId: id } = useInstanceTarget("rtorrent", instanceId);
  return useMutation({
    mutationFn: (limits: { dl?: number; up?: number }) =>
      setRtorrentGlobalLimits(
        {
          dlKib: limits.dl !== undefined ? Math.round(limits.dl / 1024) : undefined,
          upKib: limits.up !== undefined ? Math.round(limits.up / 1024) : undefined,
        },
        id ?? undefined,
      ),
    onSuccess: () =>
      queryClient.invalidateQueries({ queryKey: ["rtorrent", id, "globalStats"] }),
  });
}
