import { useState, useMemo, useEffect, useRef } from "react";
import { View, Text, Pressable, ScrollView } from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import {
  ChevronRight,
  Check,
  Search,
  Trash2,
  Bookmark,
  MoreHorizontal,
  Award,
  Tv,
  Film,
  Circle,
  FolderTree,
  FolderSync,
  Pencil,
  Captions,
} from "lucide-react-native";
import { Icon } from "@/components/ui/icon";
import { toastError } from "@/components/ui/toast";
import { ScreenWrapper } from "@/components/common/screen-wrapper";
import { BackHeader } from "@/components/common/back-header";
import { ErrorBanner } from "@/components/common/error-banner";
import { MediaDetailHero } from "@/components/common/media-detail-hero";
import { MediaDetailSkeleton } from "@/components/common/media-detail-skeleton";
import {
  ArrDeleteConfirm,
  type ArrDeleteChoice,
} from "@/components/common/arr-delete-confirm";
import {
  MediaActionBar,
  type MediaActionItem,
} from "@/components/common/media-action-bar";
import { ReleaseSearchSheet } from "@/components/common/release-search-sheet";
import { MediaStatsStrip } from "@/components/common/media-stats-strip";
import { ExpandableText } from "@/components/common/expandable-text";
import { RequestedByBlock } from "@/components/overseerr/requested-by-block";
import { Badge } from "@/components/ui/badge";
import { ProgressBar } from "@/components/ui/progress-bar";
import { StatusFill } from "@/components/ui/status-fill";
import { ActionSheet, type ActionSheetAction } from "@/components/ui/action-sheet";
import { ConfirmModal } from "@/components/common/confirm-modal";
import {
  useSonarrSeriesById,
  useSonarrEpisodes,
  useSonarrEpisodeFiles,
  useSonarrQueue,
  useSearchForSeries,
  useToggleSeriesMonitored,
  useDeleteSeries,
  useSonarrQualityProfiles,
  useUpdateSeriesFields,
  useSonarrRootFolders,
  useUpdateSeriesRootFolder,
  useSonarrTags,
  useRescanSeries,
} from "@/hooks/use-sonarr";
import { SERIES_TYPE_OPTIONS } from "@/components/sonarr/add-series-sheet";
import { SeriesOptionsSheet } from "@/components/sonarr/series-options-sheet";
import { formatBytes, formatEpisodeCode } from "@/lib/utils";
import { useServiceImage } from "@/hooks/use-service-image";
import { formatTagSummary } from "@/lib/arr-tag-input";
import { imdbTitleUrl, openExternalUrl } from "@/lib/external-links";
import { useModalFlow } from "@/hooks/use-modal-flow";
import {
  BAR_KIND_COLOR,
  HELD_QUEUE_LABEL,
  queueActivityMap,
} from "@/lib/arr-poster-status";
import type { SonarrEpisodeFile, SonarrSeries } from "@/lib/types";
import { SectionLabel } from "@/components/ui/section-label";
import { SeasonAccordion } from "@/components/sonarr/season-accordion";
import { useSeriesSubtitles } from "@/components/subtitles/use-series-subtitles";
import { SubtitlesSectionLabel } from "@/components/subtitles/subtitles-card";

type DeleteMode = "keep" | "withFiles";

export default function SeriesDetailScreen() {
  const { id, instanceId, subtitlesEpisode } = useLocalSearchParams<{
    id: string;
    instanceId?: string;
    // Opens that episode's subtitles sheet (links from Bazarr history).
    subtitlesEpisode?: string;
  }>();
  const {
    data: series,
    isLoading,
    error,
  } = useSonarrSeriesById(Number(id), instanceId);
  const router = useRouter();
  const {
    data: episodes,
    isLoading: episodesLoading,
    error: episodesError,
    refetch: refetchEpisodes,
  } = useSonarrEpisodes(Number(id), instanceId);
  const { data: episodeFiles } = useSonarrEpisodeFiles(Number(id), instanceId);
  const { data: queue } = useSonarrQueue(instanceId);
  const toggleSeries = useToggleSeriesMonitored(instanceId);
  const searchSeries = useSearchForSeries(instanceId);
  const deleteSeries = useDeleteSeries(instanceId);
  const { data: qualityProfiles } = useSonarrQualityProfiles(instanceId);
  const updateProfile = useUpdateSeriesFields(instanceId);
  const { data: rootFolders } = useSonarrRootFolders(instanceId);
  const updateRootFolder = useUpdateSeriesRootFolder(instanceId);
  const { data: tags } = useSonarrTags(instanceId);
  const rescan = useRescanSeries(instanceId);

  const [optionsVisible, setOptionsVisible] = useState(false);

  // All modal sequencing (sheet → confirm, sheet → sheet, confirm → pop) goes
  // through the flow — see hooks/use-modal-flow.ts.
  const flow = useModalFlow<{
    actions: void;
    quality: void;
    rootFolder: void;
    moveFiles: string; // payload: the picked root folder path
    confirmDelete: DeleteMode;
    search: void;
    confirmSeriesSearch: void;
    interactiveSeason: void;
    interactiveEpisode: number;
  }>();

  const episodeFileMap = useMemo(() => {
    const map = new Map<number, SonarrEpisodeFile>();
    episodeFiles?.forEach((f) => map.set(f.id, f));
    return map;
  }, [episodeFiles]);

  // Bazarr subtitles, when a Bazarr instance serves this Sonarr; renders
  // nothing otherwise.
  const subtitles = useSeriesSubtitles({
    instanceId,
    series,
    episodes,
    episodeFileMap,
  });

  // Open the episode sheet once, as soon as Bazarr's episodes are in.
  const openedFromLink = useRef(false);
  useEffect(() => {
    if (openedFromLink.current || !subtitlesEpisode || !subtitles.linked) return;
    openedFromLink.current = true;
    subtitles.openEpisode(Number(subtitlesEpisode));
  }, [subtitlesEpisode, subtitles.linked, subtitles.openEpisode]);

  // Episodes currently grabbing/downloading, so the per-episode spine, the
  // season bars and the series Progress block can read purple — mirroring the
  // poster grid (issue #207). The queue is the shared global query (first 100
  // records, same cache the TV list uses); episode ids are unique so the
  // per-episode lookup is exact, and the series-level state keys by seriesId.
  // "held" (only delay-profile holds, nothing downloading yet) draws dashed
  // (#484); absent means not queued.
  const episodeActivity = useMemo(
    () => queueActivityMap(queue?.records, (r) => r.episodeId),
    [queue],
  );
  const seriesActivity = useMemo(
    () => queueActivityMap(queue?.records, (r) => r.seriesId),
    [queue],
  );

  const poster = series?.images.find((i) => i.coverType === "poster");
  const fanart = series?.images.find((i) => i.coverType === "fanart");
  const { src: posterUrl, onError: onPosterError } = useServiceImage(
    poster,
    "sonarr",
  );
  const { src: fanartUrl, onError: onFanartError } = useServiceImage(
    fanart,
    "sonarr",
  );

  if (isLoading) {
    return <MediaDetailSkeleton showSeasonList />;
  }
  if (error) {
    return (
      <ScreenWrapper>
        <BackHeader />
        <ErrorBanner
          error={error}
          title="Failed to load series"
          className="mt-4"
        />
      </ScreenWrapper>
    );
  }
  if (!series) {
    return (
      <ScreenWrapper>
        <BackHeader />
        <Text className="text-zinc-400 text-center mt-10">
          Series not found
        </Text>
      </ScreenWrapper>
    );
  }

  const seasonCount =
    series.statistics?.seasonCount ??
    series.seasons.filter((s) => s.seasonNumber > 0).length ??
    0;

  const qualityProfileName = qualityProfiles?.find(
    (p) => p.id === series.qualityProfileId,
  )?.name;

  const tagLabels =
    series.tags
      ?.map((tagId) => tags?.find((t) => t.id === tagId)?.label)
      .filter((label): label is string => !!label) ?? [];

  const imdbUrl = imdbTitleUrl(series.imdbId);

  const handleToggleMonitor = () => {
    toggleSeries.mutate({ seriesId: series.id, monitored: !series.monitored });
  };

  const confirmDelete = ({ addExclusion }: ArrDeleteChoice) => {
    const mode = flow.payload("confirmDelete");
    if (!mode) return;
    flow.close();
    deleteSeries.mutate(
      {
        id: series.id,
        deleteFiles: mode === "withFiles",
        addExclusion,
      },
      {
        // flow.back() pops only once the confirm has fully dismissed.
        onSuccess: () => flow.back(),
        onError: (err) => toastError("Failed to delete show", err),
      },
    );
  };

  const actions: MediaActionItem[] = [
    {
      key: "monitor",
      icon: Bookmark,
      label: series.monitored ? "Monitored" : "Monitor",
      active: series.monitored,
      loading: toggleSeries.isPending,
      onPress: handleToggleMonitor,
    },
    {
      key: "quality",
      icon: Award,
      label: qualityProfileName ?? "Quality",
      loading: updateProfile.isPending,
      onPress: () => flow.open("quality"),
      disabled: !qualityProfiles || qualityProfiles.length === 0,
    },
    {
      key: "search",
      icon: Search,
      label: "Search",
      loading: searchSeries.isPending,
      onPress: () => flow.open("search"),
    },
    ...(imdbUrl
      ? [
          {
            key: "imdb",
            icon: Film,
            label: "IMDb",
            onPress: () => openExternalUrl(imdbUrl),
          },
        ]
      : []),
    {
      key: "more",
      icon: MoreHorizontal,
      label: "More",
      onPress: () => flow.open("actions"),
    },
  ];

  const stats = buildSeriesStats(series);
  const selectedSeasonNumber = flow.payload("interactiveEpisode");
  const openReleases = (target: { seasonNumber: number } | { episodeId: number }) =>
    flow.whenClear(() =>
      router.push({
        pathname: "/series/releases/[id]",
        params: {
          id: series.id,
          ...target,
          ...(instanceId ? { instanceId } : {}),
        },
      }),
    );

  const interactiveEpisodeActions: ActionSheetAction[] = [];
  if (selectedSeasonNumber !== undefined) {
    interactiveEpisodeActions.push({
      label: "Search Entire Season",
      subtitle: "Browse releases, including season packs",
      onPress: () => openReleases({ seasonNumber: selectedSeasonNumber }),
    });

    if (episodes) {
      interactiveEpisodeActions.push(
        ...episodes
          .filter((episode) => episode.seasonNumber === selectedSeasonNumber)
          .sort((a, b) => a.episodeNumber - b.episodeNumber)
          .map((episode) => ({
            label: formatEpisodeCode(episode.seasonNumber, episode.episodeNumber),
            subtitle: episode.title,
            onPress: () => openReleases({ episodeId: episode.id }),
          })),
      );
    } else if (episodesError) {
      interactiveEpisodeActions.push({
        label: "Retry loading episodes",
        onPress: () => {
          void refetchEpisodes();
          flow.open("interactiveEpisode", selectedSeasonNumber);
        },
      });
    } else if (episodesLoading) {
      interactiveEpisodeActions.push({
        label: "Loading episodes…",
        disabled: true,
        onPress: () => {},
      });
    }
  }

  return (
    <>
      <ScreenWrapper edgeToEdge>
        <MediaDetailHero
          backdropUrl={fanartUrl}
          posterUrl={posterUrl}
          onBackdropError={onFanartError}
          onPosterError={onPosterError}
          title={series.title}
          metaLine={buildSeriesMeta(series)}
          ratings={series.ratings}
          posterFallbackIcon={Tv}
          badges={
            <>
              <Badge
                label={`${seasonCount} Season${seasonCount !== 1 ? "s" : ""}`}
                variant="default"
              />
              {series.certification ? (
                <Badge label={series.certification} variant="default" />
              ) : null}
            </>
          }
        />

        <View className="px-4 mt-6">
          <MediaActionBar actions={actions} className="mb-4" />

          <MediaStatsStrip stats={stats} className="mb-5" />

          <RequestedByBlock
            tmdbId={series.tmdbId}
            mediaType="tv"
            source={{ kind: "sonarr", instanceId }}
          />

          <EpisodeProgressBlock
            series={series}
            downloading={seriesActivity.has(Number(id))}
            held={seriesActivity.get(Number(id)) === "held"}
          />

          <AboutBlock
            series={series}
            onPressRoot={
              rootFolders && rootFolders.length > 0
                ? () => flow.open("rootFolder")
                : undefined
            }
          />

          <OptionsBlock
            series={series}
            tagsRow={tags ? formatTagSummary(tagLabels) : undefined}
            onPress={() => setOptionsVisible(true)}
          />

          {series.overview ? (
            <View className="mb-5">
              <SectionLabel>Overview</SectionLabel>
              <ExpandableText text={series.overview} numberOfLines={4} />
            </View>
          ) : null}

          {series.genres && series.genres.length > 0 ? (
            <View className="mb-5">
              <SectionLabel>Genres</SectionLabel>
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerClassName="gap-2"
              >
                {series.genres.map((g) => (
                  <Badge key={g} label={g} variant="default" />
                ))}
              </ScrollView>
            </View>
          ) : null}

          {tagLabels.length > 0 ? (
            <View className="mb-5">
              <SectionLabel>Tags</SectionLabel>
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerClassName="gap-2"
              >
                {tagLabels.map((label) => (
                  <Badge key={label} label={label} variant="info" />
                ))}
              </ScrollView>
            </View>
          ) : null}

          {subtitles.coverageCard && subtitles.bazarrId ? (
            <View className="mb-5">
              <SubtitlesSectionLabel bazarrId={subtitles.bazarrId} />
              {subtitles.coverageCard}
            </View>
          ) : null}

          <View className="mb-2">
            <SectionLabel>Seasons</SectionLabel>
            <View className="gap-2">
              {series.seasons
                .sort((a, b) => b.seasonNumber - a.seasonNumber)
                .map((season) => (
                  <SeasonAccordion
                    key={season.seasonNumber}
                    seriesId={series.id}
                    instanceId={instanceId}
                    season={season}
                    episodes={episodes?.filter(
                      (ep) => ep.seasonNumber === season.seasonNumber,
                    )}
                    episodeFileMap={episodeFileMap}
                    episodeActivity={episodeActivity}
                    episodeLanguages={subtitles.episodeLanguages}
                    subtitleGaps={subtitles.gapsBySeason.get(season.seasonNumber) ?? 0}
                    onOpenSubtitles={subtitles.linked ? subtitles.openEpisode : undefined}
                    onSearchMissingSubtitles={
                      subtitles.linked
                        ? () => subtitles.onSearchSeason(season.seasonNumber)
                        : undefined
                    }
                  />
                ))}
            </View>
          </View>
        </View>
      </ScreenWrapper>

      <ActionSheet
        {...flow.bind("actions")}
        title={series.title}
        actions={[
          // Picks up episode files copied into the series folder by hand
          // (#470). Non-destructive, so no confirm.
          {
            label: "Rescan folder",
            subtitle: series.path,
            icon: <Icon icon={FolderSync} size={18} color="#a1a1aa" />,
            disabled: rescan.isPending,
            onPress: () => rescan.mutate(series.id),
          },
          ...(subtitles.linked
            ? [
                {
                  label: "Search missing subtitles",
                  subtitle:
                    subtitles.seriesGaps > 0
                      ? `${subtitles.seriesGaps} episode${subtitles.seriesGaps === 1 ? "" : "s"} missing a language`
                      : "Nothing missing",
                  icon: <Icon icon={Captions} size={18} color="#a1a1aa" />,
                  disabled: subtitles.seriesGaps === 0,
                  onPress: subtitles.onSearchSeries,
                },
              ]
            : []),
          {
            label: "Delete Show",
            icon: <Icon icon={Trash2} size={18} color="#ef4444" />,
            variant: "danger",
            onPress: () => flow.open("confirmDelete", "keep"),
          },
          {
            label: "Delete Show + Files",
            icon: <Icon icon={Trash2} size={18} color="#ef4444" />,
            variant: "danger",
            onPress: () => flow.open("confirmDelete", "withFiles"),
          },
        ]}
      />

      <ActionSheet
        {...flow.bind("quality")}
        title="Quality Profile"
        subtitle={series.title}
        actions={(qualityProfiles ?? []).map((p) => ({
          label: p.name,
          icon: (
            <Icon
              icon={p.id === series.qualityProfileId ? Check : Circle}
              size={18}
              color={p.id === series.qualityProfileId ? "#60a5fa" : "#71717a"}
            />
          ),
          onPress: () => {
            if (p.id === series.qualityProfileId) return;
            updateProfile.mutate({
              seriesId: series.id,
              fields: { qualityProfileId: p.id },
              errorLabel: "Failed to update quality profile",
            });
          },
        }))}
      />

      <SeriesOptionsSheet
        visible={optionsVisible}
        onClose={() => setOptionsVisible(false)}
        series={series}
        instanceId={instanceId}
      />

      <ActionSheet
        {...flow.bind("rootFolder")}
        title="Root Folder"
        subtitle={series.title}
        actions={(rootFolders ?? []).map((f) => ({
          label: `${f.path}  ·  ${formatBytes(f.freeSpace)} free`,
          icon: (
            <Icon
              icon={f.path === series.rootFolderPath ? Check : Circle}
              size={18}
              color={f.path === series.rootFolderPath ? "#60a5fa" : "#71717a"}
            />
          ),
          onPress: () => {
            if (f.path === series.rootFolderPath) return;
            flow.open("moveFiles", f.path);
          },
        }))}
      />

      <ActionSheet
        {...flow.bind("moveFiles")}
        title="Move existing files?"
        subtitle={flow.payload("moveFiles") ?? ""}
        actions={[
          {
            label: "Move existing files",
            icon: <Icon icon={FolderTree} size={18} color="#60a5fa" />,
            onPress: () => {
              const path = flow.payload("moveFiles");
              if (!path) return;
              updateRootFolder.mutate({
                seriesId: series.id,
                rootFolderPath: path,
                moveFiles: true,
              });
            },
          },
          {
            label: "Keep files in place",
            icon: <Icon icon={Circle} size={18} color="#71717a" />,
            onPress: () => {
              const path = flow.payload("moveFiles");
              if (!path) return;
              updateRootFolder.mutate({
                seriesId: series.id,
                rootFolderPath: path,
                moveFiles: false,
              });
            },
          },
        ]}
      />

      <ArrDeleteConfirm
        {...flow.bind("confirmDelete")}
        kind="sonarr"
        title={
          flow.payload("confirmDelete") === "withFiles"
            ? "Delete show + files?"
            : "Delete show?"
        }
        message={
          flow.payload("confirmDelete") === "withFiles"
            ? `Remove "${series.title}" from Sonarr and delete all episode files from disk. This can't be undone.`
            : `Remove "${series.title}" from Sonarr. Files on disk will be kept.`
        }
        confirmLabel={
          flow.payload("confirmDelete") === "withFiles"
            ? "Delete + Files"
            : "Delete"
        }
        onConfirm={confirmDelete}
      />

      <ReleaseSearchSheet
        {...flow.bind("search")}
        subtitle={series.title}
        automaticHint="Search for all monitored episodes"
        interactiveHint={series.seasons.length ? "Choose a season or episode" : "No seasons available"}
        interactiveDisabled={series.seasons.length === 0}
        onAutomaticSearch={() => flow.open("confirmSeriesSearch")}
        onInteractiveSearch={() => flow.open("interactiveSeason")}
      />

      <ActionSheet
        {...flow.bind("interactiveSeason")}
        title="Choose a Season"
        subtitle={series.title}
        actions={[...series.seasons]
          .sort((a, b) => b.seasonNumber - a.seasonNumber)
          .map(({ seasonNumber }) => ({
            label: seasonNumber === 0 ? "Specials" : `Season ${seasonNumber}`,
            onPress: () => flow.open("interactiveEpisode", seasonNumber),
          }))}
      />

      <ActionSheet
        {...flow.bind("interactiveEpisode")}
        title={selectedSeasonNumber === 0 ? "Specials" : `Season ${selectedSeasonNumber}`}
        subtitle={series.title}
        actions={interactiveEpisodeActions}
      />

      <ConfirmModal
        {...flow.bind("confirmSeriesSearch")}
        title="Search for releases?"
        message={`Sonarr will search your indexers for all monitored episodes of "${series.title}" and automatically download the best matches.`}
        icon={Search}
        confirmLabel="Search"
        onConfirm={() => {
          searchSeries.mutate(series.id);
          flow.close();
        }}
      />

      {subtitles.modals}
    </>
  );
}

function buildSeriesMeta(series: SonarrSeries): string {
  const parts: string[] = [];
  if (series.year) parts.push(String(series.year));
  if (series.network) parts.push(series.network);
  return parts.join(" · ");
}

function buildSeriesStats(series: SonarrSeries) {
  const have = series.episodeFileCount;
  const total = series.totalEpisodeCount;
  const sizeOnDisk = series.statistics?.sizeOnDisk ?? series.sizeOnDisk;
  const firstAiredYear = series.firstAired
    ? new Date(series.firstAired).getFullYear()
    : null;
  return [
    { label: "Status", value: capitalize(series.status) },
    { label: "Episodes", value: total > 0 ? `${have}/${total}` : "—" },
    { label: "Size", value: sizeOnDisk > 0 ? formatBytes(sizeOnDisk) : "—" },
    { label: "Aired", value: firstAiredYear ? String(firstAiredYear) : "—" },
  ];
}

function capitalize(s: string): string {
  if (!s) return "";
  return s.charAt(0).toUpperCase() + s.slice(1);
}

function formatReleaseDate(iso?: string): string {
  if (!iso) return "Unknown";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "Unknown";
  return d.toLocaleDateString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}

function EpisodeProgressBlock({
  series,
  downloading,
  held,
}: {
  series: SonarrSeries;
  downloading: boolean;
  held: boolean;
}) {
  const have = series.episodeFileCount;
  const total = series.totalEpisodeCount;
  if (!total) return null;
  const ratio = total > 0 ? have / total : 0;
  const missing = total - have;
  const allDownloaded = missing === 0;
  // Purple wins while a grab is in flight, exactly like the poster bar; the
  // proportional fill still tracks downloaded/total so progress stays readable.
  // Inline hex (not Tailwind classes) so the status color can't be dropped by
  // the build and stays in lockstep with every other indicator (issue #207).
  const accent = downloading
    ? BAR_KIND_COLOR.purple
    : allDownloaded
      ? BAR_KIND_COLOR.success
      : BAR_KIND_COLOR.primary;
  return (
    <View className="mb-5">
      <SectionLabel>Progress</SectionLabel>
      <View className="rounded-2xl bg-surface border border-border overflow-hidden flex-row">
        <StatusFill
          className="w-1"
          color={accent}
          held={downloading && held}
          vertical
        />
        <View className="flex-1 p-4">
          <View className="flex-row items-end justify-between mb-2.5">
            <Text className="text-zinc-100 text-2xl font-bold">
              {have}
              <Text className="text-zinc-500 text-base font-medium">
                {" "}
                / {total}
              </Text>
            </Text>
            <Text
              className="text-sm font-semibold"
              style={{ color: accent }}
            >
              {Math.round(ratio * 100)}%
            </Text>
          </View>
          <ProgressBar
            progress={ratio}
            fillColor={accent}
            held={downloading && held}
          />
          <Text
            className="text-xs mt-2.5"
            style={{
              color: downloading || allDownloaded ? accent : "#71717a",
            }}
          >
            {downloading
              ? held
                ? `${HELD_QUEUE_LABEL}, not downloading yet`
                : "Downloading…"
              : allDownloaded
                ? "All episodes downloaded"
                : `${missing} episode${missing !== 1 ? "s" : ""} missing`}
          </Text>
        </View>
      </View>
    </View>
  );
}

function AboutBlock({
  series,
  onPressRoot,
}: {
  series: SonarrSeries;
  onPressRoot?: () => void;
}) {
  return (
    <View className="mb-5">
      <SectionLabel>About</SectionLabel>
      <View className="rounded-2xl bg-surface border border-border p-4 gap-2.5">
        {series.firstAired ? (
          <AboutRow
            label="First"
            value={formatReleaseDate(series.firstAired)}
          />
        ) : null}
        <AboutRow
          label="Root"
          value={series.rootFolderPath}
          onPress={onPressRoot}
        />
        <AboutRow label="Added" value={formatReleaseDate(series.added)} />
      </View>
    </View>
  );
}

function AboutRow({
  label,
  value,
  onPress,
}: {
  label: string;
  value: string;
  onPress?: () => void;
}) {
  const content = (
    <>
      <Text className="text-zinc-500 text-[0.65rem] uppercase font-semibold tracking-wider w-14">
        {label}
      </Text>
      <Text
        className="text-zinc-300 text-xs flex-1 ml-2"
        numberOfLines={1}
        ellipsizeMode="middle"
      >
        {value}
      </Text>
      {onPress ? <Icon icon={ChevronRight} size={14} color="#71717a" /> : null}
    </>
  );

  if (onPress) {
    return (
      <Pressable
        onPress={onPress}
        className="flex-row items-center active:opacity-60"
        hitSlop={6}
      >
        {content}
      </Pressable>
    );
  }

  return <View className="flex-row items-center">{content}</View>;
}

// Sonarr series options (issue #184): series type, season folders,
// monitor-new-seasons. The whole card is one tap target — small per-row
// targets are fiddly on phones — and opens the SeriesOptionsSheet editor.
// The Tags row (#485) is hidden while `tagsRow` is undefined (tag list
// unavailable).
function OptionsBlock({
  series,
  tagsRow,
  onPress,
}: {
  series: SonarrSeries;
  tagsRow?: string;
  onPress: () => void;
}) {
  const typeLabel =
    SERIES_TYPE_OPTIONS.find((o) => o.value === series.seriesType)?.label ??
    capitalize(series.seriesType);
  return (
    <View className="mb-5">
      <SectionLabel>Options</SectionLabel>
      <Pressable
        onPress={onPress}
        className="rounded-2xl bg-surface border border-border p-4 flex-row items-center active:opacity-70"
        accessibilityRole="button"
        accessibilityLabel="Edit series options"
      >
        <View className="flex-1 gap-2.5">
          <OptionRow label="Series Type" value={typeLabel} />
          <OptionRow
            label="Season Folders"
            value={series.seasonFolder ? "Yes" : "No"}
          />
          {/* "Monitor New Seasons" only exists on Sonarr v4+ — hide otherwise. */}
          {series.monitorNewItems != null ? (
            <OptionRow
              label="Monitor New Seasons"
              value={series.monitorNewItems === "all" ? "All Seasons" : "None"}
            />
          ) : null}
          {tagsRow != null ? <OptionRow label="Tags" value={tagsRow} /> : null}
        </View>
        <View className="ml-3 w-9 h-9 rounded-full bg-surface-light items-center justify-center">
          <Icon icon={Pencil} size={16} color="#a1a1aa" />
        </View>
      </Pressable>
    </View>
  );
}

// The label keeps its natural width and the value shrinks to one line: a tag
// summary is user-typed and unbounded, and a flex-1 label would collapse to
// zero width under a long one.
function OptionRow({ label, value }: { label: string; value: string }) {
  return (
    <View className="flex-row items-center">
      <Text className="text-zinc-500 text-[0.65rem] uppercase font-semibold tracking-wider grow">
        {label}
      </Text>
      <Text className="text-zinc-300 text-xs ml-2 shrink" numberOfLines={1}>
        {value}
      </Text>
    </View>
  );
}
