import { Text, View } from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import { History, Search, Tv } from "lucide-react-native";
import { BackHeader } from "@/components/common/back-header";
import { ErrorBanner } from "@/components/common/error-banner";
import { ExpandableText } from "@/components/common/expandable-text";
import { MediaActionBar } from "@/components/common/media-action-bar";
import { useRefreshSpinner } from "@/components/common/pull-to-refresh";
import { ReleaseSearchSheet } from "@/components/common/release-search-sheet";
import { ScreenWrapper } from "@/components/common/screen-wrapper";
import { Badge } from "@/components/ui/badge";
import { SectionLabel } from "@/components/ui/section-label";
import { Skeleton } from "@/components/ui/skeleton";
import { useModalFlow } from "@/hooks/use-modal-flow";
import {
  useSearchForEpisodes,
  useSonarrEpisode,
  useSonarrSeriesById,
} from "@/hooks/use-sonarr";
import { airDateKey, formatEpisodeCode, relativeDate } from "@/lib/utils";

export default function EpisodeDetailScreen() {
  const { id, instanceId } = useLocalSearchParams<{
    id: string;
    instanceId?: string;
  }>();
  const router = useRouter();
  const { data: episode, isLoading, error, refetch } = useSonarrEpisode(
    Number(id),
    instanceId,
  );
  const { data: series } = useSonarrSeriesById(
    episode?.series ? 0 : (episode?.seriesId ?? 0),
    instanceId,
  );
  const { refreshing, onRefresh } = useRefreshSpinner(refetch);
  const search = useSearchForEpisodes(instanceId);
  const flow = useModalFlow<{ search: void }>();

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
  return (
    <>
      <ScreenWrapper refreshing={refreshing} onRefresh={onRefresh}>
        <BackHeader title={episode.series?.title ?? series?.title ?? "Episode"} />
        <View className="mb-5 gap-2">
          <Text className="text-primary text-sm font-semibold">{code}</Text>
          <Text className="text-zinc-100 text-2xl font-bold">{episode.title}</Text>
          <Text className="text-zinc-400 text-sm">
            {airDate ? relativeDate(airDate) : "Air date to be announced"}
          </Text>
          <View className="self-start">
            <Badge
              label={episode.hasFile ? "Downloaded" : "No file"}
              variant={episode.hasFile ? "success" : "default"}
            />
          </View>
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
    </>
  );
}
