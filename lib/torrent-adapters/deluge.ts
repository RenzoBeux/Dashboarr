import { useMemo } from "react";
import {
  useQuery,
  useMutation,
  useQueryClient,
  type UseQueryResult,
} from "@tanstack/react-query";
import { useInstanceTarget } from "@/hooks/use-instance-target";
import {
  delugeTorrentsQuery,
  invalidateDelugeTorrents,
  useDelugeGlobalStats,
} from "@/hooks/use-deluge";
import { POLLING_INTERVALS } from "@/lib/constants";
import {
  getDelugeGlobalStats,
  pauseDelugeTorrents,
  resumeDelugeTorrents,
  removeDelugeTorrents,
  addDelugeTorrent,
  addDelugeTorrentFile,
} from "@/services/deluge-api";
import { DelugeSpeedLimitsControl } from "@/components/deluge/speed-limits-control";
import { applyFilterSort } from "@/lib/torrent-adapters/client-filter-sort";
import { readTorrentFileBase64 } from "@/lib/torrent-file";
import { TORRENT_ADD_MUTATION_KEY } from "@/lib/torrent-adapter";
import type {
  AddTorrentInput,
  TorrentAdapter,
  TorrentGlobalStats,
  TorrentListFilter,
  TorrentListResult,
  UnifiedTorrent,
} from "@/lib/torrent-adapter";

// Deluge's core.get_torrents_status has no server-side paging or sort, so the
// list mirrors rtorrent/Transmission (whole library + client-side
// applyFilterSort). The detail screen and per-torrent ratio limits mirror
// Transmission. What Deluge does NOT have is a turtle mode (no alt-speed
// anywhere in its core) or qBittorrent-style categories — its Label plugin is
// optional, single-valued and has to pre-create every label, so it stays out of
// the category filter the same way rtorrent's custom1 does.
export const delugeTorrentAdapter: TorrentAdapter = {
  serviceId: "deluge",
  displayName: "Deluge",
  capabilities: {
    altSpeed: false, // Deluge has no alt-speed/turtle mode
    shareLimits: true, // per-torrent stop_at_ratio / stop_ratio / remove_at_ratio
    serverSidePaging: false, // get_torrents_status returns everything at once
    perTorrentFiles: true, // files + file_progress + trackers → detail screen
    globalSpeedLimits: true, // core config max_download_speed / max_upload_speed
    categories: false, // labels are an optional plugin, not categories
  },

  // Pin the source instance in the route so a row opened from the multi-
  // instance dashboard widget queries and mutates the server it came from,
  // not whichever Deluge is currently active.
  detailRoute: (hash, instanceId) =>
    instanceId
      ? `/deluge/${hash}?instanceId=${encodeURIComponent(instanceId)}`
      : `/deluge/${hash}`,

  useTorrents: (opts: TorrentListFilter, instanceId?: string): TorrentListResult => {
    const queryClient = useQueryClient();
    const { instanceId: id, enabled } = useInstanceTarget("deluge", instanceId);
    const query = delugeTorrentsQuery(id);
    const q = useQuery({
      ...query,
      refetchInterval: POLLING_INTERVALS.activeTorrents,
      enabled: enabled && !!id,
    });
    const torrents = useMemo(
      () => (q.data ? applyFilterSort(q.data, opts) : []),
      [q.data, opts.filter, opts.sort],
    );
    return {
      torrents,
      isLoading: q.isLoading,
      isRefetching: q.isRefetching,
      error: (q.error as Error) ?? null,
      hasNextPage: false,
      isFetchingNextPage: false,
      isFetchNextPageError: false,
      fetchNextPage: () => {},
      // Invalidate instead of q.refetch(), so a pull-to-refresh reads everything.
      refetch: () => queryClient.invalidateQueries({ queryKey: query.queryKey }),
    };
  },

  // Deluge's labels come from an optional plugin and are not qBittorrent-style
  // categories, so the category filter is never shown.
  useCategories: (): string[] => [],

  useGlobalStats: (instanceId?: string): UseQueryResult<TorrentGlobalStats> =>
    useDelugeGlobalStats(instanceId),

  globalStatsQueryOptions: (instanceId: string) => ({
    queryKey: ["deluge", instanceId, "globalStats"],
    queryFn: () => getDelugeGlobalStats(instanceId) as Promise<unknown>,
    refetchInterval: POLLING_INTERVALS.transferSpeed,
    select: (raw: unknown): TorrentGlobalStats => raw as TorrentGlobalStats,
  }),

  torrentsQueryOptions: (instanceId: string) => ({
    ...delugeTorrentsQuery(instanceId),
    refetchInterval: POLLING_INTERVALS.activeTorrents,
    select: (raw: unknown): UnifiedTorrent[] => raw as UnifiedTorrent[],
  }),

  usePauseTorrent: (instanceId?: string) => {
    const queryClient = useQueryClient();
    const { instanceId: id } = useInstanceTarget("deluge", instanceId);
    return useMutation({
      mutationFn: (hashes: string[]) => pauseDelugeTorrents(hashes, id ?? undefined),
      onSuccess: () => invalidateDelugeTorrents(queryClient, id),
    });
  },

  useResumeTorrent: (instanceId?: string) => {
    const queryClient = useQueryClient();
    const { instanceId: id } = useInstanceTarget("deluge", instanceId);
    return useMutation({
      mutationFn: (hashes: string[]) => resumeDelugeTorrents(hashes, id ?? undefined),
      onSuccess: () => invalidateDelugeTorrents(queryClient, id),
    });
  },

  useDeleteTorrent: (instanceId?: string) => {
    const queryClient = useQueryClient();
    const { instanceId: id } = useInstanceTarget("deluge", instanceId);
    return useMutation({
      mutationFn: ({
        hashes,
        deleteFiles = false,
      }: {
        hashes: string[];
        deleteFiles?: boolean;
      }) => removeDelugeTorrents(hashes, deleteFiles, id ?? undefined),
      onSuccess: () => invalidateDelugeTorrents(queryClient, id),
    });
  },

  useAddTorrent: (instanceId?: string) => {
    const queryClient = useQueryClient();
    const { instanceId: id } = useInstanceTarget("deluge", instanceId);
    return useMutation({
      mutationKey: TORRENT_ADD_MUTATION_KEY,
      mutationFn: async ({ uri, file, label, savePath }: AddTorrentInput) => {
        if (file) {
          const content = await readTorrentFileBase64(file.uri);
          return addDelugeTorrentFile(
            file.name,
            content,
            { label, savePath },
            id ?? undefined,
          );
        }
        return addDelugeTorrent(uri, { label, savePath }, id ?? undefined);
      },
      onSuccess: () => invalidateDelugeTorrents(queryClient, id),
    });
  },

  // Deluge has no categories (capabilities.categories is false), so this is
  // never surfaced — it exists only to satisfy the adapter contract.
  useSetCategory: () =>
    useMutation({
      mutationFn: async (_vars: { hashes: string[]; category: string }) => {
        throw new Error("Categories are not supported on Deluge");
      },
    }),

  SpeedLimitsControl: DelugeSpeedLimitsControl,
};
