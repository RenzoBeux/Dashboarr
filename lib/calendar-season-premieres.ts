import { sonarrEpisodeBarKind } from "@/lib/arr-poster-status";
import { isSeasonPremiere } from "@/lib/season-premiere";
import type { SonarrCalendarEntry, SonarrSeries } from "@/lib/types";

export interface CalendarSeasonSource {
  date: string;
  instanceId: string;
}

interface PremiereEpisode {
  index: number;
  entry: SonarrCalendarEntry;
}

export interface CalendarSeasonPremiere {
  key: string;
  seriesKey: string;
  date: string;
  instanceId: string;
  seriesId: number;
  seasonNumber: number;
  episodes: PremiereEpisode[];
  totalEpisodeCount: number | undefined;
}

export function seasonEpisodeCount(
  series: Pick<SonarrSeries, "seasons"> | undefined,
  seasonNumber: number,
): number | undefined {
  const total = series?.seasons?.find((season) => season.seasonNumber === seasonNumber)
    ?.statistics?.totalEpisodeCount;
  return typeof total === "number" && Number.isInteger(total) && total > 0 ? total : undefined;
}

export function findCalendarSeasonPremiereCandidates<T extends CalendarSeasonSource>(
  items: readonly T[],
  getEpisode: (item: T) => SonarrCalendarEntry | undefined,
): CalendarSeasonPremiere[] {
  const candidates = new Map<string, CalendarSeasonPremiere>();
  items.forEach((item, index) => {
    const entry = getEpisode(item);
    if (!entry || entry.seasonNumber < 1) return;

    const { instanceId, date } = item;
    const { seriesId, seasonNumber } = entry;
    const key = JSON.stringify([instanceId, seriesId, seasonNumber, date]);
    const existing = candidates.get(key);
    if (existing) {
      existing.episodes.push({ index, entry });
      existing.totalEpisodeCount ??= seasonEpisodeCount(entry.series, seasonNumber);
    } else {
      candidates.set(key, {
        key,
        date,
        seriesKey: JSON.stringify([instanceId, seriesId]),
        instanceId,
        seriesId,
        seasonNumber,
        episodes: [{ index, entry }],
        totalEpisodeCount: seasonEpisodeCount(entry.series, seasonNumber),
      });
    }
  });

  return Array.from(candidates.values()).filter(({ episodes }) => {
    if (episodes.length < 2) return false;
    episodes.sort((a, b) => a.entry.episodeNumber - b.entry.episodeNumber);
    return isSeasonPremiere(episodes[0].entry) && episodes.every(
      ({ entry }, index) => entry.episodeNumber === index + 1,
    );
  });
}

export type CalendarDisplayRow<T> = { item: T } | { premiere: CalendarSeasonPremiere };

export function collapseCalendarSeasonPremieres<T>(
  items: readonly T[],
  candidates: readonly CalendarSeasonPremiere[],
  seriesDetails: ReadonlyMap<string, SonarrSeries>,
): CalendarDisplayRow<T>[] {
  const anchors = new Map<number, CalendarSeasonPremiere>();
  const grouped = new Set<number>();
  for (const candidate of candidates) {
    const { seriesKey, seasonNumber, episodes, totalEpisodeCount } = candidate;
    const expected = totalEpisodeCount ?? seasonEpisodeCount(seriesDetails.get(seriesKey), seasonNumber);
    if (episodes.length !== expected) continue;

    // Stay in the original list position even when Sonarr returns E02 first.
    const indices = episodes.map(({ index }) => index);
    anchors.set(Math.min(...indices), candidate);
    indices.forEach((index) => grouped.add(index));
  }

  return items.flatMap<CalendarDisplayRow<T>>((item, index) => {
    const premiere = anchors.get(index);
    if (premiere) return [{ premiere }];
    return grouped.has(index) ? [] : [{ item }];
  });
}

export function calendarSeasonStatus(
  premiere: CalendarSeasonPremiere,
  downloadingKeys: ReadonlySet<string | number>,
  heldKeys: ReadonlySet<string>,
) {
  let hasFile = true;
  let downloading = false;
  let allDownloadsHeld = true;
  let monitored = false;
  for (const { entry } of premiere.episodes) {
    hasFile &&= entry.hasFile;
    monitored ||= !entry.hasFile && entry.monitored;
    const key = `${premiere.instanceId}:${entry.id}`;
    if (downloadingKeys.has(key)) {
      downloading = true;
      allDownloadsHeld &&= heldKeys.has(key);
    }
  }
  const barKind = sonarrEpisodeBarKind({
    hasFile,
    monitored,
    airDateUtc: premiere.episodes[0].entry.airDateUtc,
  }, downloading);
  return { hasFile, downloading, held: downloading && allDownloadsHeld, barKind };
}
