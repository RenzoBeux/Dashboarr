import {
  calendarSeasonStatus,
  collapseCalendarSeasonPremieres,
  findCalendarSeasonPremiereCandidates,
} from "./calendar-season-premieres";
import type { SonarrCalendarEntry, SonarrSeries } from "./types";

const date = "2026-12-04";
const series = (totalEpisodeCount?: number) => ({
  title: "A series",
  seasons: [{
    seasonNumber: 1,
    statistics: totalEpisodeCount === undefined ? undefined : { totalEpisodeCount },
  }],
}) as SonarrSeries;

function episode(episodeNumber: number, options: {
  date?: string;
  instanceId?: string;
  seriesId?: number;
  seasonNumber?: number;
  total?: number;
} = {}) {
  return {
    date: options.date ?? date,
    instanceId: options.instanceId ?? "regular",
    entry: {
      id: episodeNumber,
      seriesId: options.seriesId ?? 42,
      seasonNumber: options.seasonNumber ?? 1,
      episodeNumber,
      series: series(options.total),
    } as SonarrCalendarEntry,
  };
}

const movie = { date, instanceId: "radarr", entry: undefined };
const getEpisode = (item: ReturnType<typeof episode> | typeof movie) => item.entry;

describe("same-day season premieres", () => {
  it("places a verified new season at its first list position and sorts its episodes", () => {
    const items = [episode(3, { total: 3 }), movie, episode(1, { total: 3 }), episode(2, { total: 3 })];
    const [candidate] = findCalendarSeasonPremiereCandidates(items, getEpisode);
    const rows = collapseCalendarSeasonPremieres(items, [candidate], new Map());

    expect(rows).toEqual([{ premiere: candidate }, { item: movie }]);
    expect(candidate.episodes.map(({ index }) => index)).toEqual([2, 3, 0]);
  });

  it("needs a confirmed total before replacing the individual episode rows", () => {
    const items = [episode(1), episode(2)];
    const [candidate] = findCalendarSeasonPremiereCandidates(items, getEpisode);
    const individualRows = items.map((item) => ({ item }));
    expect(collapseCalendarSeasonPremieres(items, [candidate], new Map())).toEqual(individualRows);
    expect(collapseCalendarSeasonPremieres(items, [candidate], new Map([
      [candidate.seriesKey, series(3)],
    ]))).toEqual(individualRows);
    expect(collapseCalendarSeasonPremieres(items, [candidate], new Map([
      [candidate.seriesKey, series(2)],
    ]))).toEqual([{ premiere: candidate }]);
  });

  it.each([
    [episode(1), episode(2, { date: "2026-12-05" })],
    [episode(1), episode(2, { instanceId: "4k" })],
    [episode(1), episode(2, { seriesId: 43 })],
    [episode(1), episode(2, { seasonNumber: 2 })],
    [episode(1, { seasonNumber: 0 }), episode(2, { seasonNumber: 0 })],
    [episode(1), episode(3)],
    [episode(1), episode(2), episode(2)],
    [episode(2), episode(3)],
  ])("leaves split, special, incomplete or non-premiere episodes independent (%#)", (...items) => {
    expect(findCalendarSeasonPremiereCandidates(items, getEpisode)).toEqual([]);
  });
});


it("keeps a season purple when queued and uses held only when all queued episodes are held", () => {
  const items = [episode(1, { total: 2 }), episode(2, { total: 2 })];
  const [premiere] = findCalendarSeasonPremiereCandidates(items, getEpisode);
  const queued = new Set(["regular:1", "regular:2"]);
  expect(calendarSeasonStatus(premiere, queued, new Set(["regular:1"]))).toMatchObject({
    downloading: true, held: false, barKind: "purple",
  });
  expect(calendarSeasonStatus(premiere, queued, queued)).toMatchObject({
    downloading: true, held: true, barKind: "purple",
  });
  expect(calendarSeasonStatus(premiere, new Set(["4k:1"]), queued)).toMatchObject({
    downloading: false, held: false,
  });
});
