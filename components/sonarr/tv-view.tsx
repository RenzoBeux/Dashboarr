import { memo, useState, useMemo, useCallback, useEffect } from "react";
import {
  View,
  Text,
  ScrollView,
  RefreshControl,
  type RefreshControlProps,
} from "react-native";
import { useRouter } from "expo-router";
import {
  Search,
  Tv,
  Eye,
  EyeOff,
  Trash2,
  Info,
  ScanSearch,
} from "lucide-react-native";
import { Icon } from "@/components/ui/icon";
import {
  ScreenWrapper,
  useScreenBottomPadding,
} from "@/components/common/screen-wrapper";
import { useArrIssues } from "@/components/services/arr-issues";
import { QuickReturnBar } from "@/components/common/quick-return-bar";
import {
  InListSearch,
  ScreenScrollProvider,
  useScreenScroll,
} from "@/components/common/screen-scroll";
import { FolderImportButton } from "@/components/services/folder-import-button";
import { sonarrArrQueueAdapter } from "@/lib/arr-queue-adapters/sonarr";
import { EmptyState } from "@/components/ui/empty-state";
import { ErrorBanner } from "@/components/common/error-banner";
import { FilterChip } from "@/components/ui/filter-chip";
import {
  ActionSheet,
  type ActionSheetAction,
} from "@/components/ui/action-sheet";
import { ConfirmModal } from "@/components/common/confirm-modal";
import { ArrDeleteConfirm } from "@/components/common/arr-delete-confirm";
import { toastError } from "@/components/ui/toast";
import { FilterSortSheet } from "@/components/common/filter-sort-sheet";
import { useLibraryTagFilter } from "@/hooks/use-library-tag-filter";
import { tagLabelResolver } from "@/lib/library-tags";
import {
  MonitoredLibraryGrid,
  MONITOR_FILTER_OPTIONS,
  type MonitorFilter,
} from "@/components/common/monitored-library-grid";
import { useSortStore, type SeriesSortKey } from "@/store/sort-store";
import { SkeletonCardContent } from "@/components/ui/skeleton";
import {
  useSonarrSeries,
  useSonarrQueue,
  useSonarrTags,
  useSonarrCalendar,
  sonarrCalendarKey,
  useSearchForSeries,
  useSearchForEpisodes,
  useSearchAllMissingEpisodes,
  useToggleSeriesMonitored,
  useDeleteSeries,
} from "@/hooks/use-sonarr";
import {
  BAR_KIND_COLOR,
  cornerColorFor,
  sonarrBarKind,
  sonarrBarProgress,
  sonarrIsMissing,
  sonarrEpisodeBarKind,
  queueActivityMap,
} from "@/lib/arr-poster-status";
import { useServiceHealth } from "@/hooks/use-service-health";
import { useInstanceTarget } from "@/hooks/use-instance-target";
import { useRefreshOnDownloadComplete } from "@/hooks/use-refresh-on-download-complete";
import { useHeldThroughSettle } from "@/hooks/use-arr-downloading-keys";
import { usePullToRefresh } from "@/components/common/pull-to-refresh";
import { CalendarEventRow } from "@/components/common/calendar-event-row";
import { isSeasonPremiere, PREMIERE_BADGE } from "@/lib/season-premiere";
import { useUiScale } from "@/hooks/use-ui-scale";
import { useModalFlow } from "@/hooks/use-modal-flow";
import {
  airDateKey,
  formatEpisodeCode,
  getDateOffset,
  relativeDate,
  localDateKey,
} from "@/lib/utils";
import { mediumHaptic } from "@/lib/haptics";
import type { SonarrSeries, SonarrCalendarEntry } from "@/lib/types";
import { useAppTheme } from "@/hooks/use-app-theme";
import { groupBy } from "@/lib/group-by";
import { LibraryToolbar, ToolbarIconButton } from "@/components/common/library-toolbar";
import { LibrarySearchField } from "@/components/common/library-search-field";
import { FilterTokenRow } from "@/components/common/filter-token-row";
import { librarySortIcon } from "@/components/common/library-sort-icon";
import { choiceToken, filterTokens, tagToken } from "@/lib/library-filter-tokens";
import { ArrLibraryListRow } from "@/components/common/arr-library-list-row";
import { useLibraryView } from "@/hooks/use-library-view";
import { useLibrarySearch } from "@/hooks/use-library-search";
import { useLibrarySearchFilter, combineFilters } from "@/hooks/use-library-search-filter";
import type { LibraryViewMode } from "@/store/library-view-store";

type SeriesSheetTarget =
  | { kind: "series"; item: SonarrSeries }
  | { kind: "calendar"; item: SonarrCalendarEntry }
  | null;

type Tab = "library" | "calendar";

type SeriesStatusFilter = "all" | "continuing" | "ended" | "upcoming" | "deleted";

const STATUS_FILTER_OPTIONS: { key: SeriesStatusFilter; label: string }[] = [
  { key: "all", label: "All" },
  { key: "continuing", label: "Continuing" },
  { key: "ended", label: "Ended" },
  { key: "upcoming", label: "Upcoming" },
  { key: "deleted", label: "Deleted" },
];

const SORT_OPTIONS: { key: SeriesSortKey; label: string }[] = [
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
];

function compareSeries(
  a: SonarrSeries,
  b: SonarrSeries,
  sort: SeriesSortKey,
): number {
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
      // Series premiere date is the natural "release date" for TV.
      const aT = a.firstAired ? new Date(a.firstAired).getTime() : null;
      const bT = b.firstAired ? new Date(b.firstAired).getTime() : null;
      if (aT === null && bT === null)
        return (a.sortTitle || a.title).localeCompare(b.sortTitle || b.title);
      if (aT === null) return 1;
      if (bT === null) return -1;
      return sort === "release-desc" ? bT - aT : aT - bT;
    }
    case "size-desc":
    case "size-asc": {
      const aSize = a.statistics?.sizeOnDisk ?? a.sizeOnDisk ?? 0;
      const bSize = b.statistics?.sizeOnDisk ?? b.sizeOnDisk ?? 0;
      return sort === "size-desc" ? bSize - aSize : aSize - bSize;
    }
    case "next-airing-asc": {
      const aT = a.nextAiring ? new Date(a.nextAiring).getTime() : null;
      const bT = b.nextAiring ? new Date(b.nextAiring).getTime() : null;
      if (aT === null && bT === null)
        return (a.sortTitle || a.title).localeCompare(b.sortTitle || b.title);
      if (aT === null) return 1;
      if (bT === null) return -1;
      return aT - bT;
    }
  }
}

// TV (Sonarr) library/calendar view. Extracted from the standalone TV tab so
// it can also render inside the combined Library tab. `topSlot` renders above
// the service header (used by the standalone tab); `embedded` drops the screen
// chrome (SafeAreaView + demo banner) so the Library pager can own a single
// fixed safe-area + segmented control and just page this content.
export const TvView = memo(function TvView({
  topSlot,
  embedded = false,
}: {
  topSlot?: React.ReactNode;
  embedded?: boolean;
}) {
  const [tab, setTab] = useState<Tab>("library");
  const theme = useAppTheme();
  const [monitorFilter, setMonitorFilter] =
    useState<MonitorFilter>("monitored");
  const [statusFilter, setStatusFilter] = useState<SeriesStatusFilter>("all");
  const sort = useSortStore((s) => s.series);
  const setSort = useSortStore((s) => s.setSeries);
  const [filterSortOpen, setFilterSortOpen] = useState(false);
  const tagFilter = useLibraryTagFilter("sonarr");
  const [sheetTarget, setSheetTarget] = useState<SeriesSheetTarget>(null);
  // In-library search and list/poster view (the shared library toolbar).
  const search = useLibrarySearch();
  const view = useLibraryView("sonarr", "poster");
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
    choiceToken({
      key: "status",
      value: statusFilter,
      defaultValue: "all",
      options: STATUS_FILTER_OPTIONS,
      reset: () => setStatusFilter("all"),
    }),
    tagToken(tagFilter.summary, tagFilter.section?.onClear),
  ]);
  // "Show all" under a search: widen every filter, keep the sort.
  const showAll = useCallback(() => {
    setMonitorFilter("all");
    setStatusFilter("all");
    tagFilter.section?.onClear?.();
  }, [tagFilter.section]);
  // All modal sequencing (sheet → confirm, sheet → push) goes through the
  // flow — see hooks/use-modal-flow.ts.
  const flow = useModalFlow<{
    actions: void;
    searchMissing: void;
    confirmDelete: { id: number; title: string; withFiles: boolean };
  }>();
  const router = useRouter();
  const { data: healthData } = useServiceHealth();
  const { refreshing, onRefresh } = usePullToRefresh([["sonarr"]]);
  const bottomPadding = useScreenBottomPadding();
  const uiScale = useUiScale();
  const scroll = useScreenScroll({ hasSearch: tab === "library" });
  const issues = useArrIssues({
    healthServiceId: "sonarr",
    queueAdapter: sonarrArrQueueAdapter,
    serviceName: "Sonarr",
    scroll,
  });
  // Each tab is its own list, starting at the top; so are posters and rows.
  const resetScroll = scroll.reset;
  useEffect(() => resetScroll(), [tab, view.mode, resetScroll]);

  const searchSeries = useSearchForSeries();
  const searchEpisodes = useSearchForEpisodes();
  const searchMissing = useSearchAllMissingEpisodes();
  const toggleMonitor = useToggleSeriesMonitored();
  const deleteMutation = useDeleteSeries();

  const sonarrHealth = healthData?.find((s) => s.id === "sonarr");

  const actions: ActionSheetAction[] = useMemo(() => {
    if (!sheetTarget) return [];

    if (sheetTarget.kind === "series") {
      const series = sheetTarget.item;
      return [
        {
          label: "Search",
          icon: <Icon icon={Search} size={18} color="#a1a1aa" />,
          onPress: () => searchSeries.mutate(series.id),
        },
        {
          label: series.monitored ? "Unmonitor" : "Monitor",
          icon: series.monitored ? (
            <Icon icon={EyeOff} size={18} color="#a1a1aa" />
          ) : (
            <Icon icon={Eye} size={18} color="#a1a1aa" />
          ),
          onPress: () =>
            toggleMonitor.mutate({
              seriesId: series.id,
              monitored: !series.monitored,
            }),
        },
        {
          label: "Open Details",
          icon: <Icon icon={Info} size={18} color="#a1a1aa" />,
          onPress: () =>
            flow.whenClear(() => router.push(`/series/${series.id}`)),
        },
        {
          label: "Delete",
          icon: <Icon icon={Trash2} size={18} color="#ef4444" />,
          variant: "danger",
          onPress: () =>
            flow.open("confirmDelete", {
              id: series.id,
              title: series.title,
              withFiles: false,
            }),
        },
        {
          label: "Delete + Files",
          icon: <Icon icon={Trash2} size={18} color="#ef4444" />,
          variant: "danger",
          onPress: () =>
            flow.open("confirmDelete", {
              id: series.id,
              title: series.title,
              withFiles: true,
            }),
        },
      ];
    }

    // calendar
    const ep = sheetTarget.item;
    return [
      {
        label: "Search Episode",
        icon: <Icon icon={Search} size={18} color="#a1a1aa" />,
        onPress: () => searchEpisodes.mutate([ep.id]),
      },
      {
        label: "Open Series Details",
        icon: <Icon icon={Info} size={18} color="#a1a1aa" />,
        onPress: () =>
          flow.whenClear(() => router.push(`/series/${ep.seriesId}`)),
      },
    ];
  }, [sheetTarget, searchSeries, searchEpisodes, toggleMonitor, flow, router]);

  const sheetTitle =
    sheetTarget?.kind === "series"
      ? sheetTarget.item.title
      : sheetTarget?.kind === "calendar"
        ? sheetTarget.item.series.title
        : undefined;

  const sheetSubtitle =
    sheetTarget?.kind === "calendar"
      ? `${formatEpisodeCode(
          sheetTarget.item.seasonNumber,
          sheetTarget.item.episodeNumber,
        )} — ${sheetTarget.item.title}`
      : undefined;

  // sheetTarget is left in place on close so the sheet's content stays
  // correct during the dismiss animation.
  const openSeriesSheet = (series: SonarrSeries) => {
    mediumHaptic();
    setSheetTarget({ kind: "series", item: series });
    flow.open("actions");
  };
  const openCalendarSheet = (ep: SonarrCalendarEntry) => {
    mediumHaptic();
    setSheetTarget({ kind: "calendar", item: ep });
    flow.open("actions");
  };

  const handleSearchMissing = () => {
    mediumHaptic();
    flow.open("searchMissing");
  };

  const deleteTarget = flow.payload("confirmDelete");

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
      title="TV Shows"
      serviceId="sonarr"
      online={sonarrHealth?.online}
      actions={
        <>
          {issues.headerButton}
          <FolderImportButton service="sonarr" />
          <ToolbarIconButton
            icon={ScanSearch}
            label="Search all missing episodes"
            onPress={handleSearchMissing}
            disabled={searchMissing.isPending}
          />
          <ToolbarIconButton
            icon={Search}
            label="Add series"
            onPress={() => router.push("/series/search")}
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
      accessibilityLabel="Search your shows"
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
        {(["library", "calendar"] as Tab[]).map((t) => (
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
            <SeriesLibrary
              monitorFilter={monitorFilter}
              statusFilter={statusFilter}
              query={search.applied}
              mode={view.mode}
              tagFilter={tagFilter.predicate}
              sort={sort}
              onShowAll={showAll}
              onLongPress={openSeriesSheet}
              listHeader={header}
              refreshControl={refreshCtl}
              contentContainerStyle={contentContainerStyle}
            />
          )}
          {tab === "calendar" && (
            <ScrollView
              className="flex-1"
              contentContainerStyle={contentContainerStyle}
              refreshControl={refreshCtl}
              showsVerticalScrollIndicator={false}
              onScroll={scroll.onScroll}
              scrollEventThrottle={16}
            >
              {header}
              <CalendarView onLongPress={openCalendarSheet} />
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
        title={sheetTitle}
        subtitle={sheetSubtitle}
        actions={actions}
      />

      <FilterSortSheet
        visible={filterSortOpen}
        onClose={() => setFilterSortOpen(false)}
        title="Filter & sort shows"
        filterOptions={MONITOR_FILTER_OPTIONS.map((f) => ({
          key: f.value,
          label: f.label,
        }))}
        filterValue={monitorFilter}
        onFilterChange={setMonitorFilter}
        extraSections={[
          {
            label: "Status",
            options: STATUS_FILTER_OPTIONS,
            value: statusFilter,
            onChange: (v) => setStatusFilter(v as SeriesStatusFilter),
          },
          // Tags last: it is the section that can outgrow the search threshold,
          // and extras render in array order.
          ...(tagFilter.section ? [tagFilter.section] : []),
        ]}
        sortOptions={SORT_OPTIONS.map((o) => ({ key: o.key, label: o.label }))}
        sortValue={sort}
        onSortChange={setSort}
      />

      <ConfirmModal
        {...flow.bind("searchMissing")}
        title="Search Missing Episodes"
        message="Sonarr will search every monitored missing episode in your library. This can queue a lot of grabs at once."
        icon={ScanSearch}
        confirmLabel="Search"
        onConfirm={() => {
          flow.close();
          searchMissing.mutate();
        }}
      />

      <ArrDeleteConfirm
        {...flow.bind("confirmDelete")}
        kind="sonarr"
        title={deleteTarget?.withFiles ? "Delete show + files?" : "Delete show?"}
        message={
          deleteTarget
            ? deleteTarget.withFiles
              ? `Remove "${deleteTarget.title}" from Sonarr and delete all episode files from disk. This can't be undone.`
              : `Remove "${deleteTarget.title}" from Sonarr. Files on disk will be kept.`
            : ""
        }
        confirmLabel={deleteTarget?.withFiles ? "Delete + Files" : "Delete"}
        onConfirm={({ addExclusion }) => {
          if (!deleteTarget) return;
          flow.close();
          deleteMutation.mutate(
            {
              id: deleteTarget.id,
              deleteFiles: deleteTarget.withFiles,
              addExclusion,
            },
            { onError: (err) => toastError("Failed to delete show", err) },
          );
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

function SeriesLibrary({
  monitorFilter,
  statusFilter,
  query,
  mode,
  tagFilter,
  sort,
  onShowAll,
  onLongPress,
  listHeader,
  refreshControl,
  contentContainerStyle,
}: {
  monitorFilter: MonitorFilter;
  statusFilter: SeriesStatusFilter;
  query: string;
  mode: LibraryViewMode;
  tagFilter: ((item: { tags?: number[] }) => boolean) | undefined;
  sort: SeriesSortKey;
  onShowAll: () => void;
  onLongPress: (series: SonarrSeries) => void;
  listHeader: React.ReactElement;
  refreshControl: React.ReactElement<RefreshControlProps>;
  contentContainerStyle: React.ComponentProps<
    typeof MonitoredLibraryGrid
  >["contentContainerStyle"];
}) {
  const { data: series, isLoading, error } = useSonarrSeries();
  const { data: queue } = useSonarrQueue();
  const { data: tags } = useSonarrTags();
  const router = useRouter();

  // Absent = not queued; "held" = only delay-profile holds, drawn dashed (#484).
  const activity = useMemo(
    () => queueActivityMap(queue?.records, (r) => r.seriesId),
    [queue],
  );

  const statusPredicate = useMemo(
    () =>
      statusFilter === "all"
        ? undefined
        : (s: SonarrSeries) => s.status === statusFilter,
    [statusFilter],
  );

  // In-library search narrows the list without reordering it.
  const searchPredicate = useLibrarySearchFilter(series, query);

  // The grid has ONE extraFilter slot, so status and tags are ANDed here; the
  // search goes in separately so the grid can count what the filters hide.
  // All inputs are memo-stable, so this is too — the grid's `sorted` memo
  // (and with it a full re-sort of the library) survives every render.
  // combineFilters returns a lone predicate as-is, keeping its identity, and
  // `undefined` when none is active, so the empty state still reads "No shows
  // in library" instead of "No shows match filters".
  const extraFilter = useMemo(
    () => combineFilters<SonarrSeries>(statusPredicate, tagFilter),
    [statusPredicate, tagFilter],
  );

  const renderTags = useMemo(() => tagLabelResolver<SonarrSeries>(tags), [tags]);
  const statusOf = (s: SonarrSeries) => ({
    barColor: BAR_KIND_COLOR[sonarrBarKind(s, activity.has(s.id))],
    cornerColor: cornerColorFor(s.status),
    progress: sonarrBarProgress(s),
    held: activity.get(s.id) === "held",
  });

  return (
    <MonitoredLibraryGrid
      data={series}
      isLoading={isLoading}
      error={error}
      monitorFilter={monitorFilter}
      extraFilter={extraFilter}
      search={{
        filter: searchPredicate,
        query,
        onShowAll,
        addSearch: {
          service: "Sonarr",
          onPress: (q) =>
            router.push({ pathname: "/series/search", params: { q } }),
        },
      }}
      isMissing={sonarrIsMissing}
      sort={sort}
      compare={compareSeries}
      serviceId="sonarr"
      placeholderIcon={Tv}
      nounPlural="shows"
      renderFooter={seriesFooter}
      renderTags={renderTags}
      posterStatus={statusOf}
      mode={mode}
      renderRow={(s) => (
        <ArrLibraryListRow
          images={s.images}
          serviceId="sonarr"
          placeholderIcon={Tv}
          title={s.title}
          footer={seriesFooter(s)}
          tags={renderTags(s)}
          status={statusOf(s)}
          onPress={() => router.push(`/series/${s.id}`)}
          onLongPress={() => onLongPress(s)}
        />
      )}
      onItemPress={(s) => router.push(`/series/${s.id}`)}
      onItemLongPress={onLongPress}
      ListHeaderComponent={listHeader}
      refreshControl={refreshControl}
      contentContainerStyle={contentContainerStyle}
    />
  );
}

function CalendarView({
  onLongPress,
}: {
  onLongPress: (ep: SonarrCalendarEntry) => void;
}) {
  const { data: episodes, isLoading, error } = useSonarrCalendar();
  const { data: queue } = useSonarrQueue();
  const { instanceId } = useInstanceTarget("sonarr");
  const router = useRouter();

  // "held" episodes (delay-profile holds) draw dashed (#484). The refresh
  // input below stays every queued id, held or not: only leaving the queue
  // counts as a finished download.
  const episodeActivity = useMemo(
    () => queueActivityMap(queue?.records, (r) => r.episodeId),
    [queue],
  );
  const queuedEpisodeIds = useMemo(
    () => new Set(episodeActivity.keys()),
    [episodeActivity],
  );
  const liveHeldIds = useMemo(
    () =>
      new Set(
        [...episodeActivity]
          .filter(([, state]) => state === "held")
          .map(([id]) => id),
      ),
    [episodeActivity],
  );
  // Still dashed while a hold that just left the queue settles below.
  const heldEpisodeIds = useHeldThroughSettle(queuedEpisodeIds, liveHeldIds);

  // `hasFile` only lives in the calendar payload, which nothing else
  // invalidates — without this an imported episode reverts from purple to red
  // until the 60s poll comes round, instead of turning green (#401). The hook
  // also holds a just-departed episode purple until that refresh lands.
  const downloadingEpisodeIds = useRefreshOnDownloadComplete(queuedEpisodeIds, [
    sonarrCalendarKey(instanceId),
  ]);

  if (isLoading) return <SkeletonCardContent rows={4} />;
  if (error) {
    return <ErrorBanner error={error} title="Failed to load calendar" />;
  }

  // Group by the local day of airDateUtc (parity with the Calendar tab and
  // Sonarr's web UI), bounded back to the visible week — the hook fetches a
  // day extra on each side for timezone boundary airings.
  const todayKey = getDateOffset(0);
  const horizonKey = getDateOffset(7);
  const grouped = groupBy(
    (episodes ?? []).filter((ep) => {
      const key = airDateKey(ep);
      return !!key && key >= todayKey && key <= horizonKey;
    }),
    (ep) => airDateKey(ep)!,
    { sortKeys: (a, b) => a.localeCompare(b) },
  );

  if (grouped.length === 0) {
    return <EmptyState title="Nothing airing this week" />;
  }

  return (
    <View className="gap-4">
      {grouped.map(({ key: date, items: entries }) => {
        const isToday = date === localDateKey();

        return (
          <View key={date}>
            <Text
              className={`text-xs font-semibold mb-2 ${
                isToday ? "text-primary" : "text-zinc-500"
              }`}
            >
              {relativeDate(date)}
            </Text>
            <View className="gap-2">
              {entries.map((ep) => (
                <CalendarEventRow
                  key={ep.id}
                  images={ep.series.images}
                  service="sonarr"
                  title={ep.series.title}
                  subtitle={`${formatEpisodeCode(ep.seasonNumber, ep.episodeNumber)} — ${ep.title}`}
                  badge={isSeasonPremiere(ep) ? PREMIERE_BADGE : undefined}
                  hasFile={ep.hasFile}
                  downloading={downloadingEpisodeIds.has(ep.id)}
                  held={heldEpisodeIds.has(ep.id)}
                  barColor={
                    BAR_KIND_COLOR[
                      sonarrEpisodeBarKind(ep, downloadingEpisodeIds.has(ep.id))
                    ]
                  }
                  onPress={() => router.push(`/series/${ep.seriesId}`)}
                  onLongPress={() => onLongPress(ep)}
                />
              ))}
            </View>
          </View>
        );
      })}
    </View>
  );
}

// Sonarr v3 /series has no top-level seasonCount; read statistics (or count
// non-special seasons), matching app/series/[id].tsx.
function seriesFooter(s: SonarrSeries): string {
  const count =
    s.statistics?.seasonCount ?? s.seasons.filter((x) => x.seasonNumber > 0).length ?? 0;
  return `${count} season${count !== 1 ? "s" : ""}`;
}
