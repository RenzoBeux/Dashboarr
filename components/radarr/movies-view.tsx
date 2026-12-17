import { memo, useState, useMemo, useCallback, useEffect } from "react";
import {
  View,
  Text,
  ScrollView,
  RefreshControl,
  type RefreshControlProps,
} from "react-native";
import { useRouter } from "expo-router";
import { Search, Film, Eye, EyeOff, Trash2, Info, ScanSearch } from "lucide-react-native";
import { Icon } from "@/components/ui/icon";
import { ScreenWrapper, useScreenBottomPadding } from "@/components/common/screen-wrapper";
import { useArrIssues } from "@/components/services/arr-issues";
import { QuickReturnBar } from "@/components/common/quick-return-bar";
import {
  InListSearch,
  ScreenScrollProvider,
  useScreenScroll,
} from "@/components/common/screen-scroll";
import { FolderImportButton } from "@/components/services/folder-import-button";
import { radarrArrQueueAdapter } from "@/lib/arr-queue-adapters/radarr";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/empty-state";
import { ErrorBanner } from "@/components/common/error-banner";
import { FilterChip } from "@/components/ui/filter-chip";
import { ActionSheet, type ActionSheetAction } from "@/components/ui/action-sheet";
import { FilterSortSheet } from "@/components/common/filter-sort-sheet";
import { ConfirmModal } from "@/components/common/confirm-modal";
import {
  ArrDeleteConfirm,
  type ArrDeleteChoice,
} from "@/components/common/arr-delete-confirm";
import { toastError } from "@/components/ui/toast";
import {
  MonitoredLibraryGrid,
  MONITOR_FILTER_OPTIONS,
  type MonitorFilter,
} from "@/components/common/monitored-library-grid";
import { useSortStore, type MoviesSortKey } from "@/store/sort-store";

import { SkeletonCardContent } from "@/components/ui/skeleton";
import { formatRuntime } from "@/lib/utils";
import { useLibraryTagFilter } from "@/hooks/use-library-tag-filter";
import { tagLabelResolver } from "@/lib/library-tags";
import {
  useRadarrMovies,
  useRadarrQueue,
  useWantedMissing,
  useSearchForMovie,
  useSearchAllMissingMovies,
  useToggleMovieMonitored,
  useDeleteMovie,
  useRadarrTags,
} from "@/hooks/use-radarr";
import { useServiceHealth } from "@/hooks/use-service-health";
import { usePullToRefresh } from "@/components/common/pull-to-refresh";
import { useUiScale } from "@/hooks/use-ui-scale";
import { useModalFlow } from "@/hooks/use-modal-flow";
import { mediumHaptic } from "@/lib/haptics";
import {
  BAR_KIND_COLOR,
  cornerColorFor,
  radarrBarKind,
  radarrIsMissing,
  DOWNLOAD_INDICATOR_COLOR,
  isHeldQueueRecord,
  queueActivityMap,
  queueTimeCaption,
} from "@/lib/arr-poster-status";
import { ProgressBar } from "@/components/ui/progress-bar";
import { radarrReleaseTime } from "@/lib/radarr-release-date";
import type { RadarrMovie, RadarrQueueItem } from "@/lib/types";
import { useAppTheme } from "@/hooks/use-app-theme";
import { LibraryToolbar, ToolbarIconButton } from "@/components/common/library-toolbar";
import { LibrarySearchField } from "@/components/common/library-search-field";
import { FilterTokenRow } from "@/components/common/filter-token-row";
import { librarySortIcon } from "@/components/common/library-sort-icon";
import { choiceToken, filterTokens, tagToken } from "@/lib/library-filter-tokens";
import { ArrLibraryListRow } from "@/components/common/arr-library-list-row";
import { useLibraryView } from "@/hooks/use-library-view";
import { useLibrarySearch } from "@/hooks/use-library-search";
import { useLibrarySearchFilter } from "@/hooks/use-library-search-filter";
import type { LibraryViewMode } from "@/store/library-view-store";

type MovieSheetTarget =
  | { kind: "movie"; item: RadarrMovie }
  | { kind: "queue"; item: RadarrQueueItem }
  | null;

type Tab = "library" | "queue" | "wanted";

type DeleteIntent = {
  id: number;
  title: string;
  withFiles: boolean;
};

const SORT_OPTIONS: { key: MoviesSortKey; label: string }[] = [
  { key: "added-desc", label: "Added: Newest First" },
  { key: "added-asc", label: "Added: Oldest First" },
  { key: "next-airing-asc", label: "Next Airing" },
  { key: "title-asc", label: "Title: A → Z" },
  { key: "title-desc", label: "Title: Z → A" },
  { key: "year-desc", label: "Year: Newest First" },
  { key: "year-asc", label: "Year: Oldest First" },
  { key: "release-desc", label: "Release Date: Newest First" },
  { key: "release-asc", label: "Release Date: Oldest First" },
  { key: "size-desc", label: "Size: Largest First" },
  { key: "size-asc", label: "Size: Smallest First" },
  { key: "duration-desc", label: "Duration: Longest First" },
  { key: "duration-asc", label: "Duration: Shortest First" },
];

function nextReleaseTime(m: RadarrMovie): number | null {
  const times = [m.inCinemas, m.digitalRelease, m.physicalRelease]
    .filter((d): d is string => Boolean(d))
    .map((d) => new Date(d).getTime())
    .filter((t) => Number.isFinite(t));
  if (!times.length) return null;
  const now = Date.now();
  const future = times.filter((t) => t >= now);
  if (future.length) return Math.min(...future);
  return Math.max(...times);
}

// Poster footer: year plus duration when Radarr knows the runtime (0 = unknown).
function movieFooter(m: RadarrMovie): string {
  return m.runtime ? `${m.year} · ${formatRuntime(m.runtime)}` : String(m.year);
}

function compareMovies(a: RadarrMovie, b: RadarrMovie, sort: MoviesSortKey): number {
  switch (sort) {
    case "added-desc":
      return new Date(b.added).getTime() - new Date(a.added).getTime();
    case "added-asc":
      return new Date(a.added).getTime() - new Date(b.added).getTime();
    case "title-asc":
      return (a.sortTitle || a.title).localeCompare(b.sortTitle || b.title);
    case "title-desc":
      return (b.sortTitle || b.title).localeCompare(a.sortTitle || a.title);
    case "year-desc":
      return b.year - a.year;
    case "year-asc":
      return a.year - b.year;
    case "release-desc":
    case "release-asc": {
      const aT = radarrReleaseTime(a);
      const bT = radarrReleaseTime(b);
      if (aT === null && bT === null)
        return (a.sortTitle || a.title).localeCompare(b.sortTitle || b.title);
      if (aT === null) return 1;
      if (bT === null) return -1;
      return sort === "release-desc" ? bT - aT : aT - bT;
    }
    case "size-desc":
      return (b.sizeOnDisk ?? 0) - (a.sizeOnDisk ?? 0);
    case "size-asc":
      return (a.sizeOnDisk ?? 0) - (b.sizeOnDisk ?? 0);
    case "duration-desc":
    case "duration-asc": {
      // Radarr reports 0 for unknown runtime — sort those last either way.
      const aR = a.runtime || 0;
      const bR = b.runtime || 0;
      if (!aR && !bR)
        return (a.sortTitle || a.title).localeCompare(b.sortTitle || b.title);
      if (!aR) return 1;
      if (!bR) return -1;
      return sort === "duration-desc" ? bR - aR : aR - bR;
    }
    case "next-airing-asc": {
      const aT = nextReleaseTime(a);
      const bT = nextReleaseTime(b);
      if (aT === null && bT === null)
        return (a.sortTitle || a.title).localeCompare(b.sortTitle || b.title);
      if (aT === null) return 1;
      if (bT === null) return -1;
      const now = Date.now();
      const aFuture = aT >= now;
      const bFuture = bT >= now;
      if (aFuture && !bFuture) return -1;
      if (!aFuture && bFuture) return 1;
      return aFuture ? aT - bT : bT - aT;
    }
  }
}

// Movies (Radarr) library/queue/wanted view. Extracted from the standalone
// Movies tab so it can also render inside the combined Library tab. `topSlot`
// renders above the service header (used by the standalone tab); `embedded`
// drops the screen chrome (SafeAreaView + demo banner) so the Library pager can
// own a single fixed safe-area + segmented control and just page this content.
export const MoviesView = memo(function MoviesView({
  topSlot,
  embedded = false,
}: {
  topSlot?: React.ReactNode;
  embedded?: boolean;
}) {
  const [tab, setTab] = useState<Tab>("library");
  const theme = useAppTheme();
  const [monitorFilter, setMonitorFilter] = useState<MonitorFilter>("monitored");
  const sort = useSortStore((s) => s.movies);
  const setSort = useSortStore((s) => s.setMovies);
  const [filterSortOpen, setFilterSortOpen] = useState(false);
  const tagFilter = useLibraryTagFilter("radarr");
  const [sheetTarget, setSheetTarget] = useState<MovieSheetTarget>(null);
  // In-library search and list/poster view (the shared library toolbar).
  const search = useLibrarySearch();
  const view = useLibraryView("radarr", "poster");
  // Non-default filters as removable tokens under the search field. The sort
  // has none: it hides nothing, and it is remembered between launches.
  const tokens = filterTokens([
    choiceToken({
      key: "monitor",
      value: monitorFilter,
      defaultValue: "monitored",
      options: MONITOR_FILTER_OPTIONS,
      reset: () => setMonitorFilter("monitored"),
    }),
    tagToken(tagFilter.summary, tagFilter.section?.onClear),
  ]);
  // "Show all" under a search: widen every filter, keep the sort.
  const showAll = useCallback(() => {
    setMonitorFilter("all");
    tagFilter.section?.onClear?.();
  }, [tagFilter.section]);
  const router = useRouter();
  const { data: healthData } = useServiceHealth();
  const { refreshing, onRefresh } = usePullToRefresh([["radarr"]]);
  const bottomPadding = useScreenBottomPadding();
  const uiScale = useUiScale();
  const scroll = useScreenScroll({ hasSearch: tab === "library" });
  const issues = useArrIssues({
    healthServiceId: "radarr",
    queueAdapter: radarrArrQueueAdapter,
    serviceName: "Radarr",
    scroll,
  });
  // Each tab is its own list, starting at the top; so are posters and rows.
  const resetScroll = scroll.reset;
  useEffect(() => resetScroll(), [tab, view.mode, resetScroll]);

  const searchMutation = useSearchForMovie();
  const searchMissing = useSearchAllMissingMovies();
  const toggleMonitor = useToggleMovieMonitored();
  const deleteMutation = useDeleteMovie();

  const radarrHealth = healthData?.find((s) => s.id === "radarr");

  // All modal sequencing (sheet → confirm, sheet → details push) goes through
  // the flow — see hooks/use-modal-flow.ts.
  const flow = useModalFlow<{
    actions: void;
    searchMissing: void;
    confirmDelete: DeleteIntent;
  }>();

  const sheetMovie: RadarrMovie | undefined =
    sheetTarget?.kind === "movie"
      ? sheetTarget.item
      : sheetTarget?.kind === "queue"
        ? sheetTarget.item.movie
        : undefined;

  const actions: ActionSheetAction[] = useMemo(() => {
    if (!sheetMovie) return [];
    const movie = sheetMovie;
    return [
      {
        label: "Search",
        icon: <Icon icon={Search} size={18} color="#a1a1aa" />,
        onPress: () => searchMutation.mutate(movie.id),
      },
      {
        label: movie.monitored ? "Unmonitor" : "Monitor",
        icon: movie.monitored ? (
          <Icon icon={EyeOff} size={18} color="#a1a1aa" />
        ) : (
          <Icon icon={Eye} size={18} color="#a1a1aa" />
        ),
        onPress: () =>
          toggleMonitor.mutate({ movieId: movie.id, monitored: !movie.monitored }),
      },
      {
        label: "Open Details",
        icon: <Icon icon={Info} size={18} color="#a1a1aa" />,
        onPress: () => flow.whenClear(() => router.push(`/movie/${movie.id}`)),
      },
      {
        label: "Delete",
        icon: <Icon icon={Trash2} size={18} color="#ef4444" />,
        variant: "danger",
        onPress: () =>
          flow.open("confirmDelete", {
            id: movie.id,
            title: movie.title,
            withFiles: false,
          }),
      },
      {
        label: "Delete + Files",
        icon: <Icon icon={Trash2} size={18} color="#ef4444" />,
        variant: "danger",
        onPress: () =>
          flow.open("confirmDelete", {
            id: movie.id,
            title: movie.title,
            withFiles: true,
          }),
      },
    ];
  }, [sheetMovie, searchMutation, toggleMonitor, router, flow]);

  const openMovieSheet = (movie: RadarrMovie) => {
    mediumHaptic();
    setSheetTarget({ kind: "movie", item: movie });
    flow.open("actions");
  };
  const openQueueSheet = (item: RadarrQueueItem) => {
    if (!item.movie) return;
    mediumHaptic();
    setSheetTarget({ kind: "queue", item });
    flow.open("actions");
  };

  const pendingDelete = flow.payload("confirmDelete");
  const confirmDelete = ({ addExclusion }: ArrDeleteChoice) => {
    if (!pendingDelete) return;
    flow.close();
    deleteMutation.mutate(
      {
        id: pendingDelete.id,
        deleteFiles: pendingDelete.withFiles,
        addExclusion,
      },
      { onError: (err) => toastError("Failed to delete movie", err) },
    );
  };

  const handleSearchMissing = () => {
    mediumHaptic();
    flow.open("searchMissing");
  };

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
    <LibraryToolbar
      title="Movies"
      serviceId="radarr"
      online={radarrHealth?.online}
      actions={
        <>
          {issues.headerButton}
          <FolderImportButton service="radarr" />
          {tab === "wanted" && (
            <ToolbarIconButton
              icon={ScanSearch}
              label="Search all missing movies"
              onPress={handleSearchMissing}
              disabled={searchMissing.isPending}
            />
          )}
          <ToolbarIconButton
            icon={Search}
            label="Add movie"
            onPress={() => router.push("/movie/search")}
          />
        </>
      }
      view={tab === "library" ? { mode: view.mode, onToggle: view.toggle } : undefined}
    />
  );

  // The search and filter field, in the same two places.
  const searchField = (onFocusChange?: (focused: boolean) => void) => (
    <LibrarySearchField
      query={search.query}
      onQuery={search.setQuery}
      onFocusChange={onFocusChange}
      accessibilityLabel="Search your movies"
      filter={{
        onPress: () => setFilterSortOpen(true),
        activeCount: tokens.length,
        sort: {
          icon: librarySortIcon(sort),
          label: SORT_OPTIONS.find((o) => o.key === sort)?.label ?? sort,
        },
      }}
    />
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
            // Leaving the library closes its search, like the Bazarr tab's
            // segments; re-tapping the current tab is not a switch.
            onPress={() => {
              if (t === tab) return;
              setTab(t);
              search.reset();
            }}
          />
        ))}
      </ScrollView>

      {tab === "library" && (
        <>
          <InListSearch scroll={scroll}>{searchField()}</InListSearch>
          <FilterTokenRow tokens={tokens} />
        </>
      )}
    </>
  );

  const body = (
    <>
      <ScreenScrollProvider value={scroll.onScroll}>
        <View className="flex-1">
          {tab === "library" && (
            <MovieLibrary
              monitorFilter={monitorFilter}
              sort={sort}
              query={search.applied}
              mode={view.mode}
              tagFilter={tagFilter.predicate}
              onShowAll={showAll}
              onLongPress={openMovieSheet}
              listHeader={header}
              refreshControl={refreshCtl}
              contentContainerStyle={contentContainerStyle}
            />
          )}
          {tab === "wanted" && (
            <MovieWanted
              onLongPress={openMovieSheet}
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
              <MovieQueue onLongPress={openQueueSheet} />
            </ScrollView>
          )}
          <QuickReturnBar visible={scroll.titleVisible} onHeight={scroll.onBarHeight}>
            {toolbar}
            {tab === "library" && searchField(scroll.setTypingInBar)}
          </QuickReturnBar>
        </View>
      </ScreenScrollProvider>

      {issues.modals}

      <ActionSheet
        {...flow.bind("actions")}
        title={sheetMovie?.title}
        subtitle={sheetMovie ? String(sheetMovie.year) : undefined}
        actions={actions}
      />

      <FilterSortSheet
        visible={filterSortOpen}
        onClose={() => setFilterSortOpen(false)}
        title="Filter & sort movies"
        filterOptions={MONITOR_FILTER_OPTIONS.map((f) => ({
          key: f.value,
          label: f.label,
        }))}
        filterValue={monitorFilter}
        onFilterChange={setMonitorFilter}
        sortOptions={SORT_OPTIONS.map((o) => ({ key: o.key, label: o.label }))}
        extraSections={tagFilter.section ? [tagFilter.section] : undefined}
        sortValue={sort}
        onSortChange={setSort}
      />

      <ConfirmModal
        {...flow.bind("searchMissing")}
        title="Search Missing Movies"
        message="Radarr will search every monitored missing movie in your library. This can queue a lot of grabs at once."
        icon={ScanSearch}
        confirmLabel="Search"
        onConfirm={() => {
          flow.close();
          searchMissing.mutate();
        }}
      />

      <ArrDeleteConfirm
        {...flow.bind("confirmDelete")}
        kind="radarr"
        title={pendingDelete?.withFiles ? "Delete movie + files?" : "Delete movie?"}
        message={
          pendingDelete
            ? pendingDelete.withFiles
              ? `Remove "${pendingDelete.title}" from Radarr and delete files from disk. This can't be undone.`
              : `Remove "${pendingDelete.title}" from Radarr. Files on disk will be kept.`
            : ""
        }
        confirmLabel={pendingDelete?.withFiles ? "Delete + Files" : "Delete"}
        onConfirm={confirmDelete}
      />
    </>
  );

  return embedded ? (
    <View className="flex-1 px-4">{body}</View>
  ) : (
    <ScreenWrapper scrollable={false}>{body}</ScreenWrapper>
  );
});

function MovieLibrary({
  monitorFilter,
  sort,
  query,
  mode,
  tagFilter,
  onShowAll,
  onLongPress,
  listHeader,
  refreshControl,
  contentContainerStyle,
}: {
  monitorFilter: MonitorFilter;
  sort: MoviesSortKey;
  query: string;
  mode: LibraryViewMode;
  tagFilter: ((item: { tags?: number[] }) => boolean) | undefined;
  onShowAll: () => void;
  onLongPress: (movie: RadarrMovie) => void;
  listHeader: React.ReactElement;
  refreshControl: React.ReactElement<RefreshControlProps>;
  contentContainerStyle: React.ComponentProps<typeof MonitoredLibraryGrid>["contentContainerStyle"];
}) {
  const { data: movies, isLoading, error } = useRadarrMovies();
  const { data: queue } = useRadarrQueue();
  const { data: tags } = useRadarrTags();
  const router = useRouter();

  // Absent = not queued; "held" = only delay-profile holds, drawn dashed (#484).
  const activity = useMemo(
    () => queueActivityMap(queue?.records, (r) => r.movieId),
    [queue],
  );

  // Map once per tag-list change: the detail screens' per-item .find() would
  // run for every visible cell on every render here.
  const renderTags = useMemo(() => tagLabelResolver<RadarrMovie>(tags), [tags]);

  // In-library search narrows the list without reordering it.
  const searchFilter = useLibrarySearchFilter(movies, query);
  const statusOf = (m: RadarrMovie) => ({
    barColor: BAR_KIND_COLOR[radarrBarKind(m, activity.has(m.id))],
    cornerColor: cornerColorFor(m.status),
    held: activity.get(m.id) === "held",
  });

  return (
    <MonitoredLibraryGrid
      data={movies}
      isLoading={isLoading}
      error={error}
      monitorFilter={monitorFilter}
      extraFilter={tagFilter}
      search={{
        filter: searchFilter,
        query,
        onShowAll,
        addSearch: {
          service: "Radarr",
          onPress: (q) =>
            router.push({ pathname: "/movie/search", params: { q } }),
        },
      }}
      mode={mode}
      renderRow={(m) => (
        <ArrLibraryListRow
          images={m.images}
          serviceId="radarr"
          placeholderIcon={Film}
          title={m.title}
          footer={movieFooter(m)}
          tags={renderTags(m)}
          status={statusOf(m)}
          onPress={() => router.push(`/movie/${m.id}`)}
          onLongPress={() => onLongPress(m)}
        />
      )}
      isMissing={radarrIsMissing}
      sort={sort}
      compare={compareMovies}
      serviceId="radarr"
      placeholderIcon={Film}
      nounPlural="movies"
      renderFooter={movieFooter}
      renderTags={renderTags}
      posterStatus={statusOf}
      onItemPress={(m) => router.push(`/movie/${m.id}`)}
      onItemLongPress={onLongPress}
      ListHeaderComponent={listHeader}
      refreshControl={refreshControl}
      contentContainerStyle={contentContainerStyle}
    />
  );
}

function MovieQueue({ onLongPress }: { onLongPress: (item: RadarrQueueItem) => void }) {
  const { data: queue, isLoading, error } = useRadarrQueue();
  const router = useRouter();

  if (isLoading) return <SkeletonCardContent rows={3} />;
  if (error) {
    return <ErrorBanner error={error} title="Failed to load queue" />;
  }
  if (!queue?.records.length) {
    return <EmptyState title="Queue empty" message="No movies downloading" />;
  }

  return (
    <View className="gap-2">
      {queue.records.map((item) => {
        // A release Radarr is still holding (delay profile) never reached the
        // client, so it has no progress to show: draw the whole bar dashed
        // instead of an empty track (#484).
        const held = isHeldQueueRecord(item);
        const caption = queueTimeCaption(item);
        // Downloaded fraction; queue items carry size + sizeleft.
        const progress = held
          ? 1
          : item.size > 0
            ? (item.size - item.sizeleft) / item.size
            : 0;
        // Colour the bar by tracked status, mirroring Sonarr/Radarr: a stalled
        // grab warns amber, a failed one reads red, everything else is the
        // app's purple "downloading" (issue #207 consistency).
        const tracked = (item.trackedDownloadStatus ?? "").toLowerCase();
        const barColor =
          tracked === "error"
            ? BAR_KIND_COLOR.danger
            : tracked === "warning"
              ? BAR_KIND_COLOR.warning
              : DOWNLOAD_INDICATOR_COLOR.downloading;
        return (
          <Card
            key={item.id}
            onPress={() => item.movie && router.push(`/movie/${item.movie.id}`)}
            onLongPress={item.movie ? () => onLongPress(item) : undefined}
          >
            <View className="flex-row items-center justify-between">
              <Text className="text-zinc-200 text-sm flex-1" numberOfLines={1}>
                {item.title}
              </Text>
              <Badge label={item.quality.quality.name} />
            </View>
            <ProgressBar
              progress={progress}
              fillColor={barColor}
              held={held}
              className="mt-2"
            />
            {caption ? (
              <Text className="text-zinc-500 text-xs mt-1">{caption}</Text>
            ) : null}
          </Card>
        );
      })}
    </View>
  );
}

function MovieWanted({
  onLongPress,
  listHeader,
  refreshControl,
  contentContainerStyle,
}: {
  onLongPress: (movie: RadarrMovie) => void;
  listHeader: React.ReactElement;
  refreshControl: React.ReactElement<RefreshControlProps>;
  contentContainerStyle: React.ComponentProps<
    typeof MonitoredLibraryGrid
  >["contentContainerStyle"];
}) {
  const { data: wanted, isLoading, error } = useWantedMissing();
  const { data: queue } = useRadarrQueue();
  const { data: tags } = useRadarrTags();
  const router = useRouter();

  // Absent = not queued; "held" = only delay-profile holds, drawn dashed (#484).
  const activity = useMemo(
    () => queueActivityMap(queue?.records, (r) => r.movieId),
    [queue],
  );

  // Badges only, no tag filter: the FilterSortButton is gated on the Library
  // tab, so a filter here would silently empty the grid with no way to clear
  // it. /wanted/missing returns full movie resources, so `tags` is present.
  const renderTags = useMemo(() => tagLabelResolver<RadarrMovie>(tags), [tags]);

  const count = wanted?.totalRecords ?? 0;
  const header = (
    <>
      {listHeader}
      {!isLoading && (
        <View className="mb-4">
          <Text className="text-zinc-400 text-sm">
            {count} missing {count === 1 ? "movie" : "movies"}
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
      isMissing={radarrIsMissing}
      sort="title-asc"
      compare={compareMovies}
      serviceId="radarr"
      placeholderIcon={Film}
      nounPlural="missing movies"
      renderFooter={movieFooter}
      renderTags={renderTags}
      posterStatus={(m) => ({
        barColor: BAR_KIND_COLOR[radarrBarKind(m, activity.has(m.id))],
        cornerColor: cornerColorFor(m.status),
        held: activity.get(m.id) === "held",
      })}
      onItemPress={(m) => router.push(`/movie/${m.id}`)}
      onItemLongPress={onLongPress}
      ListHeaderComponent={header}
      refreshControl={refreshControl}
      contentContainerStyle={contentContainerStyle}
    />
  );
}
