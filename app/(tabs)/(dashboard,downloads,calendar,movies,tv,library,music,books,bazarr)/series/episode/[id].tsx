import { useMemo } from "react";
import { Text, View } from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import { Bookmark, Captions, History, Search, Trash2, Tv } from "lucide-react-native";
import { BackHeader } from "@/components/common/back-header";
import { ConfirmModal } from "@/components/common/confirm-modal";
import { ErrorBanner } from "@/components/common/error-banner";
import { ExpandableText } from "@/components/common/expandable-text";
import { MediaActionBar } from "@/components/common/media-action-bar";
import { useRefreshSpinner } from "@/components/common/pull-to-refresh";
import { ReleaseSearchSheet } from "@/components/common/release-search-sheet";
import { ScreenWrapper } from "@/components/common/screen-wrapper";
import { useSeriesSubtitles } from "@/components/subtitles/use-series-subtitles";
import { Badge, type BadgeVariant } from "@/components/ui/badge";
import { SectionLabel } from "@/components/ui/section-label";
import { Skeleton } from "@/components/ui/skeleton";
import { toastError } from "@/components/ui/toast";
import { useInstanceTarget } from "@/hooks/use-instance-target";
import { useRefreshOnDownloadComplete } from "@/hooks/use-refresh-on-download-complete";
import { useModalFlow } from "@/hooks/use-modal-flow";
import {
  useDeleteEpisodeFile,
  useSearchForEpisodes,
  useSonarrEpisode,
  useSonarrEpisodeFiles,
  useSonarrQueue,
  useSonarrSeriesById,
  useToggleEpisodeMonitored,
} from "@/hooks/use-sonarr";
import { HELD_QUEUE_LABEL, queueActivityMap, sonarrEpisodeBarKind, type PosterBarKind } from "@/lib/arr-poster-status";
import type { SonarrEpisodeFile } from "@/lib/types";
import { airDateKey, formatBytes, formatEpisodeCode, relativeDate } from "@/lib/utils";

const STATUS_BADGES: Partial<Record<PosterBarKind, { label: string; variant: BadgeVariant }>> = {
  purple: { label: "Downloading", variant: "downloading" },
  success: { label: "Downloaded", variant: "success" },
  default: { label: "Unmonitored", variant: "default" },
  danger: { label: "Missing", variant: "missing" },
  primary: { label: "Upcoming", variant: "info" },
};

export default function EpisodeDetailScreen() {
  const { id, instanceId } = useLocalSearchParams<{
    id: string;
    instanceId?: string;
  }>();
  const router = useRouter();
  const { instanceId: targetId } = useInstanceTarget("sonarr", instanceId);
  const { data: episode, isLoading, error, refetch } = useSonarrEpisode(
    Number(id),
    instanceId,
  );
  const { data: seriesDetails } = useSonarrSeriesById(
    episode?.series ? 0 : (episode?.seriesId ?? 0),
    instanceId,
  );
  const series = episode?.series ?? seriesDetails;
  const { data: episodeFiles, refetch: refetchFiles } = useSonarrEpisodeFiles(
    episode?.hasFile && !episode.episodeFile ? episode.seriesId : 0,
    instanceId,
  );
  const episodeFile = episode?.hasFile
    ? episode.episodeFile ?? episodeFiles?.find((file) => file.id === episode.episodeFileId)
    : undefined;
  const episodeFileId = episode?.hasFile ? episodeFile?.id ?? episode.episodeFileId : undefined;
  const subtitleEpisodes = useMemo(() => episode ? [episode] : undefined, [episode]);
  const episodeFileMap = useMemo(() => {
    const files = new Map<number, SonarrEpisodeFile>();
    if (episodeFile) files.set(episodeFile.id, episodeFile);
    return files;
  }, [episodeFile]);
  const subtitles = useSeriesSubtitles({ instanceId, series, episodes: subtitleEpisodes, episodeFileMap });

  const { data: queue, refetch: refetchQueue } = useSonarrQueue(instanceId);
  const activity = useMemo(
    () => queueActivityMap(queue?.records, (record) => record.episodeId).get(Number(id)),
    [queue, id],
  );
  const queued = useMemo(() => new Set(activity ? [Number(id)] : []), [activity, id]);
  const downloading = useRefreshOnDownloadComplete(queued, [
    ["sonarr", targetId, "episodes", "detail", Number(id)],
  ]).has(Number(id));
  const { refreshing, onRefresh } = useRefreshSpinner(() => Promise.all([
    refetch(),
    refetchQueue(),
    ...(episode?.hasFile && !episode.episodeFile ? [refetchFiles()] : []),
  ]));
  const search = useSearchForEpisodes(instanceId);
  const monitor = useToggleEpisodeMonitored(instanceId);
  const deleteFile = useDeleteEpisodeFile(instanceId);
  const flow = useModalFlow<{ search: void; deleteFile: void }>();

  if (!episode) {
    return (
      <ScreenWrapper refreshing={refreshing} onRefresh={onRefresh}>
        <BackHeader title="Episode" />
        {isLoading ? (
          <Skeleton height={112} borderRadius={12} />
        ) : error ? (
          <ErrorBanner error={error} title="Failed to load episode" />
        ) : (
          <Text className="text-zinc-400 text-center mt-10">Episode not found</Text>
        )}
      </ScreenWrapper>
    );
  }

  const code = formatEpisodeCode(episode.seasonNumber, episode.episodeNumber);
  const airDate = airDateKey(episode);
  const params = instanceId ? { instanceId } : {};
  const status = activity === "held"
    ? { label: HELD_QUEUE_LABEL, variant: "held" as const }
    : STATUS_BADGES[sonarrEpisodeBarKind(episode, downloading)];
  return (
    <>
      <ScreenWrapper refreshing={refreshing} onRefresh={onRefresh}>
        <BackHeader title={series?.title ?? "Episode"} />
        <View className="mb-5 gap-2">
          <Text className="text-primary text-sm font-semibold">{code}</Text>
          <Text className="text-zinc-100 text-2xl font-bold">{episode.title}</Text>
          <Text className="text-zinc-400 text-sm">
            {airDate ? relativeDate(airDate) : "Air date to be announced"}
          </Text>
          {status ? <Badge {...status} className="self-start" /> : null}
        </View>

        <MediaActionBar
          className="mb-5"
          actions={[
            {
              key: "search",
              icon: Search,
              label: "Search",
              loading: search.isPending,
              onPress: () => flow.open("search"),
            },
            {
              key: "monitor",
              icon: Bookmark,
              label: episode.monitored ? "Monitored" : "Monitor",
              active: episode.monitored,
              loading: monitor.isPending,
              onPress: () => monitor.mutate(
                { episodeId: episode.id, monitored: !episode.monitored },
                { onError: (error) => toastError("Couldn't update monitoring", error) },
              ),
            },
            {
              key: "series",
              icon: Tv,
              label: "Series",
              onPress: () =>
                router.push({
                  pathname: "/series/[id]",
                  params: { ...params, id: episode.seriesId },
                }),
            },
            {
              key: "history",
              icon: History,
              label: "History",
              onPress: () =>
                router.push({
                  pathname: "/series/history/[id]",
                  params: { ...params, id: episode.id, title: code },
                }),
            },
          ]}
        />

        {subtitles.hasEpisode(episode.id) || episodeFileId ? (
          <MediaActionBar
            className="mb-5"
            actions={[
              ...(subtitles.hasEpisode(episode.id) ? [{
                key: "subtitles",
                icon: Captions,
                label: "Subtitles",
                onPress: () => subtitles.openEpisode(episode.id),
              }] : []),
              ...(episodeFileId ? [{
                key: "delete-file",
                icon: Trash2,
                label: "Delete File",
                loading: deleteFile.isPending,
                onPress: () => flow.open("deleteFile"),
              }] : []),
            ]}
          />
        ) : null}

        {episodeFile ? (
          <View className="mb-5">
            <SectionLabel>Episode File</SectionLabel>
            <Text className="text-zinc-300 text-sm">
              {[episodeFile.quality?.quality?.name, formatBytes(episodeFile.size)].filter(Boolean).join(" · ")}
            </Text>
          </View>
        ) : null}

        {episode.overview ? (
          <View>
            <SectionLabel>Overview</SectionLabel>
            <ExpandableText text={episode.overview} numberOfLines={4} />
          </View>
        ) : null}
      </ScreenWrapper>

      <ReleaseSearchSheet
        {...flow.bind("search")}
        subtitle={`${code} — ${episode.title}`}
        onAutomaticSearch={() => search.mutate([episode.id])}
        onInteractiveSearch={() =>
          flow.whenClear(() =>
            router.push({
              pathname: "/series/releases/[id]",
              params: { ...params, id: episode.seriesId, episodeId: episode.id },
            }),
          )
        }
      />
      <ConfirmModal
        {...flow.bind("deleteFile")}
        title="Delete Episode File"
        message={`Delete the file for ${code}? The episode stays in the library and will be marked missing.`}
        icon={Trash2}
        tone="danger"
        confirmLabel="Delete"
        onConfirm={() => {
          flow.close();
          if (episodeFileId) deleteFile.mutate(episodeFileId);
        }}
      />
      {subtitles.modals}
    </>
  );
}
