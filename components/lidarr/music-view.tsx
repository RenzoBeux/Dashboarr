import { memo, useState, useMemo, useEffect } from "react";
import {
  View,
  Text,
  Pressable,
  ScrollView,
  RefreshControl,
  type RefreshControlProps,
} from "react-native";
import { useRouter } from "expo-router";
import { Search, Disc3, Mic2, Eye, EyeOff, Trash2, Info, ScanSearch } from "lucide-react-native";
import { Icon } from "@/components/ui/icon";
import { ScreenWrapper, useScreenBottomPadding } from "@/components/common/screen-wrapper";
import { ServiceHeader } from "@/components/common/service-header";
import { useArrIssues } from "@/components/services/arr-issues";
import { QuickReturnBar } from "@/components/common/quick-return-bar";
import { ScreenScrollProvider, useScreenScroll } from "@/components/common/screen-scroll";
import { lidarrArrQueueAdapter } from "@/lib/arr-queue-adapters/lidarr";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/empty-state";
import { ErrorBanner } from "@/components/common/error-banner";
import { FilterChip } from "@/components/ui/filter-chip";
import { ActionSheet, type ActionSheetAction } from "@/components/ui/action-sheet";
import { FilterSortButton } from "@/components/common/filter-sort-button";
import { FilterSortSheet } from "@/components/common/filter-sort-sheet";
import { useLibraryTagFilter } from "@/hooks/use-library-tag-filter";
import { tagLabelResolver } from "@/lib/library-tags";
import { ConfirmModal } from "@/components/common/confirm-modal";
import { ArrDeleteConfirm } from "@/components/common/arr-delete-confirm";
import { toastError } from "@/components/ui/toast";
import {
  MonitoredLibraryGrid,
  MONITOR_FILTER_OPTIONS,
  type MonitorFilter,
} from "@/components/common/monitored-library-grid";
import { useSortStore, SORT_DEFAULTS, type ArtistsSortKey } from "@/store/sort-store";
import { SkeletonCardContent } from "@/components/ui/skeleton";
import { ICON } from "@/lib/constants";
import {
  useLidarrArtists,
  useLidarrQueue,
  useLidarrTags,
  useLidarrWantedMissing,
  useSearchArtist,
  useSearchAlbums,
  useSearchAllMissingAlbums,
  useToggleArtistMonitored,
  useToggleAlbumMonitored,
  useDeleteArtist,
} from "@/hooks/use-lidarr";
import { useServiceHealth } from "@/hooks/use-service-health";
import { usePullToRefresh } from "@/components/common/pull-to-refresh";
import { useUiScale } from "@/hooks/use-ui-scale";
import { useModalFlow } from "@/hooks/use-modal-flow";
import { mediumHaptic } from "@/lib/haptics";
import {
  BAR_KIND_COLOR,
  cornerColorFor,
  lidarrArtistBarKind,
  lidarrArtistBarProgress,
  lidarrArtistIsMissing,
  lidarrAlbumBarKind,
  lidarrAlbumIsMissing,
  queueActivityMap,
  queueTimeCaption,
} from "@/lib/arr-poster-status";
import type { LidarrArtist, LidarrAlbum, LidarrQueueItem } from "@/lib/types";
import { useAppTheme } from "@/hooks/use-app-theme";

// MonitoredLibraryGrid keys on `title`; Lidarr artists use `artistName`, so we
// project a `title` field on before handing them to the grid.
type ArtistItem = LidarrArtist & { title: string };

type Tab = "library" | "queue" | "wanted";

type PendingDelete = { id: number; title: string; withFiles: boolean };

const SORT_OPTIONS: { key: ArtistsSortKey; label: string }[] = [
  { key: "added-desc", label: "Recently Added" },
  { key: "title-asc", label: "Name: A → Z" },
  { key: "title-desc", label: "Name: Z → A" },
  { key: "size-desc", label: "Size: Largest First" },
];

function compareArtists(a: ArtistItem, b: ArtistItem, sort: ArtistsSortKey): number {
  switch (sort) {
    case "added-desc":
      return new Date(b.added).getTime() - new Date(a.added).getTime();
    case "title-asc":
      return (a.sortName || a.title).localeCompare(b.sortName || b.title);
    case "title-desc":
      return (b.sortName || b.title).localeCompare(a.sortName || a.title);
    case "size-desc":
      return (b.statistics?.sizeOnDisk ?? 0) - (a.statistics?.sizeOnDisk ?? 0);
  }
}

// Wanted albums are always shown newest-release-first; the grid still needs a
// comparator, so this one ignores the (fixed) sort key.
function compareAlbumsByRelease(a: LidarrAlbum, b: LidarrAlbum): number {
  const at = a.releaseDate ? new Date(a.releaseDate).getTime() : 0;
  const bt = b.releaseDate ? new Date(b.releaseDate).getTime() : 0;
  return bt - at;
}

function albumYear(album: LidarrAlbum): string {
  if (!album.releaseDate) return album.artist?.artistName ?? "";
  const y = new Date(album.releaseDate).getFullYear();
  return Number.isFinite(y) ? String(y) : album.artist?.artistName ?? "";
}

// Lidarr (Music) library/queue/wanted view. Extracted into a component so it can
// render standalone in the Music tab. `embedded` drops the screen chrome so a
// future combined pager could host it. Mirrors MoviesView.
export const MusicView = memo(function MusicView({
  topSlot,
  embedded = false,
}: {
  topSlot?: React.ReactNode;
  embedded?: boolean;
}) {
  const [tab, setTab] = useState<Tab>("library");
  const theme = useAppTheme();
  const [monitorFilter, setMonitorFilter] = useState<MonitorFilter>("monitored");
  const sort = useSortStore((s) => s.music);
  const setSort = useSortStore((s) => s.setMusic);
  const [filterSortOpen, setFilterSortOpen] = useState(false);
  const tagFilter = useLibraryTagFilter("lidarr");
  // Sheet data only — visibility lives in the flow. Deliberately never cleared
  // so sheet content stays correct during the dismiss animation.
  const [sheetArtist, setSheetArtist] = useState<ArtistItem | null>(null);
  const [sheetAlbum, setSheetAlbum] = useState<LidarrAlbum | null>(null);
  const router = useRouter();
  const { data: healthData } = useServiceHealth();
  const { refreshing, onRefresh } = usePullToRefresh([["lidarr"]]);
  const bottomPadding = useScreenBottomPadding();
  const uiScale = useUiScale();
  const scroll = useScreenScroll();
  const issues = useArrIssues({
    healthServiceId: "lidarr",
    queueAdapter: lidarrArrQueueAdapter,
    serviceName: "Lidarr",
    scroll,
    headerVariant: "plain",
  });
  // Each tab is its own list, starting at the top.
  const resetScroll = scroll.reset;
  useEffect(() => resetScroll(), [tab, resetScroll]);

  const searchArtistMutation = useSearchArtist();
  const searchAlbumsMutation = useSearchAlbums();
  const searchMissing = useSearchAllMissingAlbums();
  const toggleArtist = useToggleArtistMonitored();
  const toggleAlbum = useToggleAlbumMonitored();
  const deleteMutation = useDeleteArtist();

  // All modal sequencing (sheet → confirm, sheet → navigation) goes through
  // the flow — see hooks/use-modal-flow.ts.
  const flow = useModalFlow<{
    artistActions: void;
    albumActions: void;
    confirmMissing: void;
    confirmDelete: PendingDelete;
  }>();

  const lidarrHealth = healthData?.find((s) => s.id === "lidarr");

  const artistActions: ActionSheetAction[] = useMemo(() => {
    if (!sheetArtist) return [];
    const artist = sheetArtist;
    return [
      {
        label: "Search",
        icon: <Icon icon={Search} size={18} color="#a1a1aa" />,
        onPress: () => searchArtistMutation.mutate(artist.id),
      },
      {
        label: artist.monitored ? "Unmonitor" : "Monitor",
        icon: artist.monitored ? (
          <Icon icon={EyeOff} size={18} color="#a1a1aa" />
        ) : (
          <Icon icon={Eye} size={18} color="#a1a1aa" />
        ),
        onPress: () =>
          toggleArtist.mutate({ artistId: artist.id, monitored: !artist.monitored }),
      },
      {
        label: "Open Details",
        icon: <Icon icon={Info} size={18} color="#a1a1aa" />,
        onPress: () => flow.whenClear(() => router.push(`/artist/${artist.id}`)),
      },
      {
        label: "Delete",
        icon: <Icon icon={Trash2} size={18} color="#ef4444" />,
        variant: "danger",
        onPress: () =>
          flow.open("confirmDelete", { id: artist.id, title: artist.title, withFiles: false }),
      },
      {
        label: "Delete + Files",
        icon: <Icon icon={Trash2} size={18} color="#ef4444" />,
        variant: "danger",
        onPress: () =>
          flow.open("confirmDelete", { id: artist.id, title: artist.title, withFiles: true }),
      },
    ];
  }, [sheetArtist, searchArtistMutation, toggleArtist, flow, router]);

  const albumActions: ActionSheetAction[] = useMemo(() => {
    if (!sheetAlbum) return [];
    const album = sheetAlbum;
    return [
      {
        label: "Search",
        icon: <Icon icon={Search} size={18} color="#a1a1aa" />,
        onPress: () => searchAlbumsMutation.mutate([album.id]),
      },
      {
        label: album.monitored ? "Unmonitor" : "Monitor",
        icon: album.monitored ? (
          <Icon icon={EyeOff} size={18} color="#a1a1aa" />
        ) : (
          <Icon icon={Eye} size={18} color="#a1a1aa" />
        ),
        onPress: () =>
          toggleAlbum.mutate({
            albumId: album.id,
            artistId: album.artistId,
            monitored: !album.monitored,
          }),
      },
      {
        label: "Open Details",
        icon: <Icon icon={Info} size={18} color="#a1a1aa" />,
        onPress: () => flow.whenClear(() => router.push(`/album/${album.id}`)),
      },
    ];
  }, [sheetAlbum, searchAlbumsMutation, toggleAlbum, flow, router]);

  const openArtistSheet = (artist: ArtistItem) => {
    mediumHaptic();
    setSheetArtist(artist);
    flow.open("artistActions");
  };
  const openAlbumSheet = (album: LidarrAlbum) => {
    mediumHaptic();
    setSheetAlbum(album);
    flow.open("albumActions");
  };

  const handleSearchMissing = () => {
    mediumHaptic();
    flow.open("confirmMissing");
  };

  const pendingDelete = flow.payload("confirmDelete");

  // Horizontal padding comes from ScreenWrapper's px-4; only vertical padding
  // here. pt = 0.5rem, matched at runtime so accessibility scale applies.
  const contentContainerStyle = {
    paddingTop: 7 * uiScale,
    paddingBottom: bottomPadding,
  };

  const refreshCtl = (
    <RefreshControl
      refreshing={refreshing}
      onRefresh={onRefresh}
      tintColor="#3b82f6"
      colors={["#3b82f6"]}
      progressBackgroundColor={theme.surface}
    />
  );

  // The title row: in the list header, and again in the bar that comes back
  // when scrolling up.
  const toolbar = (
    <View className="flex-row items-center justify-between">
      <ServiceHeader name="Music" online={lidarrHealth?.online} serviceId="lidarr" />
      <View className="flex-row items-center">
        {issues.headerButton}
        {tab === "wanted" && (
          <Pressable
            onPress={handleSearchMissing}
            disabled={searchMissing.isPending}
            className="p-2 active:opacity-70"
            accessibilityLabel="Search all missing albums"
          >
            <Icon icon={ScanSearch} size={ICON.LG} color="#a1a1aa" />
          </Pressable>
        )}
        <Pressable
          onPress={() => router.push("/artist/search")}
          className="p-2 active:opacity-70"
          accessibilityLabel="Add artist"
        >
          <Icon icon={Search} size={ICON.LG} color="#a1a1aa" />
        </Pressable>
      </View>
    </View>
  );

  const header = (
    <>
      {topSlot}
      <View onLayout={scroll.onTitleLayout}>{toolbar}</View>

      {issues.banners}

      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerClassName="gap-2"
        className="mb-4"
      >
        {(["library", "queue", "wanted"] as Tab[]).map((t) => (
          <FilterChip
            key={t}
            label={t.charAt(0).toUpperCase() + t.slice(1)}
            selected={tab === t}
            onPress={() => setTab(t)}
          />
        ))}
      </ScrollView>

      {tab === "library" && (
        <View className="mb-4">
          <FilterSortButton
            summary={[
              MONITOR_FILTER_OPTIONS.find((f) => f.value === monitorFilter)
                ?.label ?? "",
              tagFilter.summary,
              SORT_OPTIONS.find((o) => o.key === sort)?.label ?? "",
            ]
              .filter(Boolean)
              .join(" · ")}
            onPress={() => setFilterSortOpen(true)}
            active={
              monitorFilter !== "monitored" ||
              sort !== SORT_DEFAULTS.music ||
              tagFilter.active
            }
          />
        </View>
      )}
    </>
  );

  const body = (
    <>
      <ScreenScrollProvider value={scroll.onScroll}>
        <View className="flex-1">
          {tab === "library" && (
            <ArtistLibrary
              monitorFilter={monitorFilter}
              sort={sort}
              tagFilter={tagFilter.predicate}
              onLongPress={openArtistSheet}
              listHeader={header}
              refreshControl={refreshCtl}
              contentContainerStyle={contentContainerStyle}
            />
          )}
          {tab === "wanted" && (
            <AlbumWanted
              onLongPress={openAlbumSheet}
              listHeader={header}
              refreshControl={refreshCtl}
              contentContainerStyle={contentContainerStyle}
            />
          )}
          {tab === "queue" && (
            <ScrollView
              className="flex-1"
              contentContainerStyle={contentContainerStyle}
              refreshControl={refreshCtl}
              showsVerticalScrollIndicator={false}
              onScroll={scroll.onScroll}
              scrollEventThrottle={16}
            >
              {header}
              <AlbumQueue />
            </ScrollView>
          )}
          <QuickReturnBar visible={scroll.titleVisible}>{toolbar}</QuickReturnBar>
        </View>
      </ScreenScrollProvider>

      {issues.modals}

      <ActionSheet
        {...flow.bind("artistActions")}
        title={sheetArtist?.title}
        actions={artistActions}
      />

      <ActionSheet
        {...flow.bind("albumActions")}
        title={sheetAlbum?.title}
        subtitle={sheetAlbum?.artist?.artistName}
        actions={albumActions}
      />

      <FilterSortSheet
        visible={filterSortOpen}
        onClose={() => setFilterSortOpen(false)}
        title="Filter & sort artists"
        filterOptions={MONITOR_FILTER_OPTIONS.map((f) => ({
          key: f.value,
          label: f.label,
        }))}
        filterValue={monitorFilter}
        onFilterChange={setMonitorFilter}
        extraSections={tagFilter.section ? [tagFilter.section] : undefined}
        sortOptions={SORT_OPTIONS.map((o) => ({ key: o.key, label: o.label }))}
        sortValue={sort}
        onSortChange={setSort}
      />

      <ConfirmModal
        {...flow.bind("confirmMissing")}
        title="Search Missing Albums"
        message="Lidarr will search every monitored missing album in your library. This can queue a lot of grabs at once."
        icon={ScanSearch}
        confirmLabel="Search"
        onConfirm={() => {
          flow.close();
          searchMissing.mutate();
        }}
      />

      <ArrDeleteConfirm
        {...flow.bind("confirmDelete")}
        kind="lidarr"
        title={pendingDelete?.withFiles ? "Delete artist + files?" : "Delete artist?"}
        message={
          pendingDelete
            ? pendingDelete.withFiles
              ? `Remove "${pendingDelete.title}" from Lidarr and delete files from disk. This can't be undone.`
              : `Remove "${pendingDelete.title}" from Lidarr. Files on disk will be kept.`
            : ""
        }
        confirmLabel={pendingDelete?.withFiles ? "Delete + Files" : "Delete"}
        onConfirm={({ addExclusion }) => {
          if (pendingDelete) {
            deleteMutation.mutate(
              {
                id: pendingDelete.id,
                deleteFiles: pendingDelete.withFiles,
                addExclusion,
              },
              { onError: (err) => toastError("Failed to delete artist", err) },
            );
          }
          flow.close();
        }}
      />
    </>
  );

  return embedded ? (
    <View className="flex-1 px-4">{body}</View>
  ) : (
    <ScreenWrapper scrollable={false}>{body}</ScreenWrapper>
  );
});

function ArtistLibrary({
  monitorFilter,
  sort,
  tagFilter,
  onLongPress,
  listHeader,
  refreshControl,
  contentContainerStyle,
}: {
  monitorFilter: MonitorFilter;
  sort: ArtistsSortKey;
  tagFilter: ((item: { tags?: number[] }) => boolean) | undefined;
  onLongPress: (artist: ArtistItem) => void;
  listHeader: React.ReactElement;
  refreshControl: React.ReactElement<RefreshControlProps>;
  contentContainerStyle: React.ComponentProps<typeof MonitoredLibraryGrid>["contentContainerStyle"];
}) {
  const { data: artists, isLoading, error } = useLidarrArtists();
  const { data: queue } = useLidarrQueue();
  const { data: tags } = useLidarrTags();
  const router = useRouter();

  // Absent = not queued; "held" = only delay-profile holds, drawn dashed (#484).
  const activity = useMemo(
    () => queueActivityMap(queue?.records, (r) => r.artistId),
    [queue],
  );

  // Undefined until the first load, so the grid can tell it from empty.
  const items: ArtistItem[] | undefined = useMemo(
    () => artists?.map((a) => ({ ...a, title: a.artistName })),
    [artists],
  );

  const renderTags = useMemo(() => tagLabelResolver<ArtistItem>(tags), [tags]);

  return (
    <MonitoredLibraryGrid
      data={items}
      isLoading={isLoading}
      error={error}
      monitorFilter={monitorFilter}
      extraFilter={tagFilter}
      isMissing={lidarrArtistIsMissing}
      sort={sort}
      compare={compareArtists}
      serviceId="lidarr"
      placeholderIcon={Mic2}
      nounPlural="artists"
      renderFooter={(a) => {
        const count = a.statistics?.albumCount ?? 0;
        return `${count} album${count === 1 ? "" : "s"}`;
      }}
      renderTags={renderTags}
      posterStatus={(a) => ({
        barColor: BAR_KIND_COLOR[lidarrArtistBarKind(a, activity.has(a.id))],
        cornerColor: cornerColorFor(a.status),
        progress: lidarrArtistBarProgress(a),
        held: activity.get(a.id) === "held",
      })}
      onItemPress={(a) => router.push(`/artist/${a.id}`)}
      onItemLongPress={onLongPress}
      ListHeaderComponent={listHeader}
      refreshControl={refreshControl}
      contentContainerStyle={contentContainerStyle}
    />
  );
}

function AlbumQueue() {
  const { data: queue, isLoading, error } = useLidarrQueue();
  const router = useRouter();

  if (isLoading) return <SkeletonCardContent rows={3} />;
  if (error) {
    return <ErrorBanner error={error} title="Failed to load queue" />;
  }
  if (!queue?.records.length) {
    return <EmptyState title="Queue empty" message="No albums downloading" />;
  }

  return (
    <View className="gap-2">
      {queue.records.map((item: LidarrQueueItem) => {
        // "ETA ..." for a real download, "Delayed ..." for a release Lidarr is
        // still holding (delay profile, #484).
        const caption = queueTimeCaption(item);
        return (
          <Card
            key={item.id}
            onPress={() => item.albumId && router.push(`/album/${item.albumId}`)}
          >
            <View className="flex-row items-center justify-between">
              <Text className="text-zinc-200 text-sm flex-1" numberOfLines={1}>
                {item.album?.title || item.title}
              </Text>
              <Badge label={item.quality.quality.name} />
            </View>
            {item.artist?.artistName ? (
              <Text className="text-zinc-500 text-xs mt-1" numberOfLines={1}>
                {item.artist.artistName}
              </Text>
            ) : null}
            {caption ? (
              <Text className="text-zinc-500 text-xs mt-1">{caption}</Text>
            ) : null}
          </Card>
        );
      })}
    </View>
  );
}

function AlbumWanted({
  onLongPress,
  listHeader,
  refreshControl,
  contentContainerStyle,
}: {
  onLongPress: (album: LidarrAlbum) => void;
  listHeader: React.ReactElement;
  refreshControl: React.ReactElement<RefreshControlProps>;
  contentContainerStyle: React.ComponentProps<
    typeof MonitoredLibraryGrid
  >["contentContainerStyle"];
}) {
  const { data: wanted, isLoading, error } = useLidarrWantedMissing();
  const { data: queue } = useLidarrQueue();
  const router = useRouter();

  // Absent = not queued; "held" = only delay-profile holds, drawn dashed (#484).
  const activity = useMemo(
    () => queueActivityMap(queue?.records, (r) => r.albumId),
    [queue],
  );

  const count = wanted?.totalRecords ?? 0;
  const header = (
    <>
      {listHeader}
      {!isLoading && (
        <View className="mb-4">
          <Text className="text-zinc-400 text-sm">
            {count} missing {count === 1 ? "album" : "albums"}
          </Text>
        </View>
      )}
    </>
  );

  return (
    <MonitoredLibraryGrid
      data={wanted?.records}
      isLoading={isLoading}
      error={error}
      monitorFilter="all"
      isMissing={lidarrAlbumIsMissing}
      sort="release-desc"
      compare={compareAlbumsByRelease}
      serviceId="lidarr"
      posterCoverType="cover"
      placeholderIcon={Disc3}
      nounPlural="missing albums"
      renderFooter={(album) => albumYear(album)}
      posterStatus={(album) => ({
        barColor: BAR_KIND_COLOR[lidarrAlbumBarKind(album, activity.has(album.id))],
        cornerColor: null,
        held: activity.get(album.id) === "held",
      })}
      onItemPress={(album) => router.push(`/album/${album.id}`)}
      onItemLongPress={onLongPress}
      ListHeaderComponent={header}
      refreshControl={refreshControl}
      contentContainerStyle={contentContainerStyle}
    />
  );
}
