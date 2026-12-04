import { useState, type ReactElement } from "react";
import { View } from "react-native";
import { useQueries } from "@tanstack/react-query";
import { CalendarEventRow } from "@/components/common/calendar-event-row";
import {
  calendarSeasonStatus,
  collapseCalendarSeasonPremieres,
  findCalendarSeasonPremiereCandidates,
  type CalendarDisplayRow,
  type CalendarSeasonPremiere,
  type CalendarSeasonSource,
} from "@/lib/calendar-season-premieres";
import { BAR_KIND_COLOR } from "@/lib/arr-poster-status";
import { POLLING_INTERVALS } from "@/lib/constants";
import { lightHaptic } from "@/lib/haptics";
import { PREMIERE_BADGE } from "@/lib/season-premiere";
import type { SonarrCalendarEntry, SonarrSeries } from "@/lib/types";
import { getSeriesById } from "@/services/sonarr-api";

export function useCalendarSeasonRows<T extends CalendarSeasonSource>(
  items: readonly T[],
  getEpisode: (item: T) => SonarrCalendarEntry | undefined,
): CalendarDisplayRow<T>[] {
  const candidates = findCalendarSeasonPremiereCandidates(items, getEpisode);

  // Sonarr's v3 calendar embeds a basic series resource. SeriesController
  // supplies the full season counts on the series detail endpoint. Only the
  // series with a possible same-day premiere need that extra cached lookup.
  const requests = Array.from(new Map(
    candidates.filter((candidate) => candidate.totalEpisodeCount === undefined)
      .map((candidate) => [candidate.seriesKey, candidate]),
  ).values());
  const details = useQueries({
    queries: requests.map(({ instanceId, seriesId }) => ({
      queryKey: ["sonarr", instanceId, "series", seriesId],
      queryFn: () => getSeriesById(seriesId, instanceId),
      staleTime: POLLING_INTERVALS.calendar,
      refetchInterval: POLLING_INTERVALS.calendar,
    })),
  });
  const seriesDetails = new Map<string, SonarrSeries>();
  details.forEach((result, index) => {
    if (result.data) seriesDetails.set(requests[index].seriesKey, result.data);
  });
  return collapseCalendarSeasonPremieres(items, candidates, seriesDetails);
}

export function CalendarDayEvents<T>({
  items,
  rows,
  downloadingKeys,
  heldKeys,
  children: renderItem,
}: {
  items: readonly T[];
  rows: readonly CalendarDisplayRow<T>[];
  downloadingKeys: ReadonlySet<string | number>;
  heldKeys: ReadonlySet<string>;
  children: (item: T) => ReactElement;
}) {

  return (
    <View className="gap-2">
      {rows.map((row) => "premiere" in row ? (
        <CalendarSeasonRow
          key={row.premiere.key}
          premiere={row.premiere}
          status={calendarSeasonStatus(row.premiere, downloadingKeys, heldKeys)}
        >
          {() => row.premiere.episodes.map(({ index }) => renderItem(items[index]))}
        </CalendarSeasonRow>
      ) : renderItem(row.item))}
    </View>
  );
}

function CalendarSeasonRow({ premiere, status, children }: {
  premiere: CalendarSeasonPremiere;
  status: ReturnType<typeof calendarSeasonStatus>;
  children: () => ReactElement[];
}) {
  const [expanded, setExpanded] = useState(false);
  const { seasonNumber, episodes } = premiere;
  const { series } = episodes[0].entry;
  return (
    <View className="gap-2">
      <CalendarEventRow
        images={series.images}
        service="sonarr"
        title={series.title}
        subtitle={`Season ${seasonNumber} · Episodes 1–${episodes.length}`}
        badge={PREMIERE_BADGE}
        hasFile={status.hasFile}
        downloading={status.downloading}
        held={status.held}
        barColor={BAR_KIND_COLOR[status.barKind]}
        expanded={expanded}
        onPress={() => {
          lightHaptic();
          setExpanded((current) => !current);
        }}
      />
      {expanded ? <View className="gap-2 pl-3">{children()}</View> : null}
    </View>
  );
}
