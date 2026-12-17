import {
  radarrBarKind,
  radarrIsMissing,
  sonarrBarKind,
  sonarrEpisodeBarKind,
  sonarrBarProgress,
  sonarrIsMissing,
  cornerColorFor,
  downloadIndicator,
  DOWNLOAD_INDICATOR_COLOR,
  BAR_KIND_COLOR,
} from "@/lib/arr-poster-status";
import { binderyBookBarKind, binderyBookIsMissing } from "@/lib/arr-poster-status";
import {
  lidarrArtistBarProgress,
  lidarrArtistIsMissing,
  lidarrArtistTrackCounts,
} from "@/lib/arr-poster-status";
import {
  HELD_QUEUE_LABEL,
  departedHolds,
  isHeldQueueRecord,
  queueActivityMap,
  queueEtaLabel,
  queueTimeCaption,
} from "@/lib/arr-poster-status";
import type {
  RadarrMovie,
  SonarrSeries,
  BinderyBook,
  LidarrArtist,
  LidarrArtistStatistics,
} from "@/lib/types";

function series(over: Partial<SonarrSeries>): SonarrSeries {
  return {
    status: "continuing",
    monitored: true,
    episodeCount: 0,
    episodeFileCount: 0,
    ...over,
  } as SonarrSeries;
}

function movie(over: Partial<RadarrMovie>): RadarrMovie {
  return {
    status: "released",
    monitored: true,
    hasFile: false,
    isAvailable: false,
    ...over,
  } as RadarrMovie;
}

describe("downloadIndicator", () => {
  it("downloading wins over hasFile (issue #207)", () => {
    expect(downloadIndicator(false, true)).toBe("downloading");
    expect(downloadIndicator(true, true)).toBe("downloading");
  });

  it("hasFile and not downloading → downloaded", () => {
    expect(downloadIndicator(true, false)).toBe("downloaded");
  });

  it("neither → pending", () => {
    expect(downloadIndicator(false, false)).toBe("pending");
  });

  it("downloading reuses the exact poster-bar purple", () => {
    // Guards the promise that a single item reads the same color in the grid
    // and on the detail/calendar row.
    expect(DOWNLOAD_INDICATOR_COLOR.downloading).toBe(BAR_KIND_COLOR.purple);
    expect(DOWNLOAD_INDICATOR_COLOR.downloaded).toBe(BAR_KIND_COLOR.success);
  });
});

describe("sonarrEpisodeBarKind", () => {
  const NOW = Date.parse("2026-06-19T00:00:00Z");
  const PAST = "2026-06-01T00:00:00Z";
  const FUTURE = "2026-07-01T00:00:00Z";

  it("downloading wins over everything (issue #207/#217)", () => {
    expect(
      sonarrEpisodeBarKind({ hasFile: false, monitored: true, airDateUtc: PAST }, true, NOW),
    ).toBe("purple");
  });

  it("has file → green", () => {
    expect(
      sonarrEpisodeBarKind({ hasFile: true, monitored: true, airDateUtc: PAST }, false, NOW),
    ).toBe("success");
  });

  it("monitored + aired + missing → red (matches the grid; fixes #217)", () => {
    expect(
      sonarrEpisodeBarKind({ hasFile: false, monitored: true, airDateUtc: PAST }, false, NOW),
    ).toBe("danger");
  });

  it("monitored + not yet aired → blue (upcoming, not alarming)", () => {
    expect(
      sonarrEpisodeBarKind({ hasFile: false, monitored: true, airDateUtc: FUTURE }, false, NOW),
    ).toBe("primary");
  });

  it("unmonitored + missing → gray", () => {
    expect(
      sonarrEpisodeBarKind({ hasFile: false, monitored: false, airDateUtc: PAST }, false, NOW),
    ).toBe("default");
  });

  it("no air date → treated as not aired (blue)", () => {
    expect(
      sonarrEpisodeBarKind({ hasFile: false, monitored: true }, false, NOW),
    ).toBe("primary");
  });
});

describe("sonarrBarKind", () => {
  it("downloading wins over everything", () => {
    expect(
      sonarrBarKind(series({ status: "ended", monitored: false }), true),
    ).toBe("purple");
  });

  it("ended + complete → success", () => {
    expect(
      sonarrBarKind(series({ status: "ended", episodeCount: 10, episodeFileCount: 10 }), false),
    ).toBe("success");
  });

  it("continuing + complete → primary", () => {
    expect(
      sonarrBarKind(
        series({ status: "continuing", episodeCount: 10, episodeFileCount: 10 }),
        false,
      ),
    ).toBe("primary");
  });

  it("missing + monitored → danger", () => {
    expect(
      sonarrBarKind(
        series({ monitored: true, episodeCount: 10, episodeFileCount: 4 }),
        false,
      ),
    ).toBe("danger");
  });

  it("missing + unmonitored → warning", () => {
    expect(
      sonarrBarKind(
        series({ monitored: false, episodeCount: 10, episodeFileCount: 4 }),
        false,
      ),
    ).toBe("warning");
  });

  it("zero episodes counts as complete", () => {
    expect(
      sonarrBarKind(series({ status: "continuing", episodeCount: 0, episodeFileCount: 0 }), false),
    ).toBe("primary");
    expect(
      sonarrBarKind(series({ status: "ended", episodeCount: 0, episodeFileCount: 0 }), false),
    ).toBe("success");
  });

  it("prefers statistics over top-level counts", () => {
    const s = series({
      status: "continuing",
      monitored: true,
      episodeCount: 0,
      episodeFileCount: 0,
      statistics: {
        seasonCount: 1,
        episodeCount: 10,
        episodeFileCount: 3,
        totalEpisodeCount: 10,
        sizeOnDisk: 0,
        percentOfEpisodes: 30,
      },
    });
    expect(sonarrBarKind(s, false)).toBe("danger");
  });
});

describe("sonarrBarProgress", () => {
  it("empty series (no countable episodes) is treated as 100%", () => {
    expect(sonarrBarProgress(series({ episodeCount: 0, episodeFileCount: 0 }))).toBe(100);
  });

  it("aired-but-undownloaded reads 0% — gray track, not a solid bar (issue #171)", () => {
    expect(sonarrBarProgress(series({ episodeCount: 10, episodeFileCount: 0 }))).toBe(0);
  });

  it("partially downloaded reads the percentage", () => {
    expect(sonarrBarProgress(series({ episodeCount: 10, episodeFileCount: 5 }))).toBe(50);
  });

  it("prefers statistics over top-level counts", () => {
    const s = series({
      episodeCount: 0,
      episodeFileCount: 0,
      statistics: {
        seasonCount: 1,
        episodeCount: 8,
        episodeFileCount: 2,
        totalEpisodeCount: 8,
        sizeOnDisk: 0,
        percentOfEpisodes: 25,
      },
    });
    expect(sonarrBarProgress(s)).toBe(25);
  });
});

describe("radarrBarKind", () => {
  it("downloading → purple", () => {
    expect(radarrBarKind(movie({ hasFile: true, monitored: true }), true)).toBe("purple");
  });

  it("downloaded + monitored → success", () => {
    expect(radarrBarKind(movie({ hasFile: true, monitored: true }), false)).toBe("success");
  });

  it("downloaded + unmonitored → default", () => {
    expect(radarrBarKind(movie({ hasFile: true, monitored: false }), false)).toBe("default");
  });

  it("deleted (no file) → inverse", () => {
    expect(
      radarrBarKind(movie({ status: "deleted", hasFile: false, monitored: true }), false),
    ).toBe("inverse");
  });

  it("available + monitored, no file → danger", () => {
    expect(
      radarrBarKind(movie({ isAvailable: true, monitored: true, hasFile: false }), false),
    ).toBe("danger");
  });

  it("unmonitored, no file → warning", () => {
    expect(
      radarrBarKind(movie({ monitored: false, hasFile: false, isAvailable: false }), false),
    ).toBe("warning");
  });

  it("monitored, unreleased, no file → primary", () => {
    expect(
      radarrBarKind(movie({ monitored: true, hasFile: false, isAvailable: false }), false),
    ).toBe("primary");
  });
});

describe("radarrIsMissing", () => {
  it("monitored + available + no file → missing", () => {
    expect(
      radarrIsMissing(movie({ monitored: true, isAvailable: true, hasFile: false })),
    ).toBe(true);
  });

  it("unreleased (not available) → not missing — the point of #265", () => {
    expect(
      radarrIsMissing(movie({ monitored: true, isAvailable: false, hasFile: false })),
    ).toBe(false);
  });

  it("downloaded → not missing", () => {
    expect(
      radarrIsMissing(movie({ monitored: true, isAvailable: true, hasFile: true })),
    ).toBe(false);
  });

  it("unmonitored → not missing", () => {
    expect(
      radarrIsMissing(movie({ monitored: false, isAvailable: true, hasFile: false })),
    ).toBe(false);
  });
});

describe("sonarrIsMissing", () => {
  it("monitored with undownloaded aired episodes → missing", () => {
    expect(
      sonarrIsMissing(series({ monitored: true, episodeCount: 10, episodeFileCount: 4 })),
    ).toBe(true);
  });

  it("fully downloaded → not missing", () => {
    expect(
      sonarrIsMissing(series({ monitored: true, episodeCount: 10, episodeFileCount: 10 })),
    ).toBe(false);
  });

  it("zero countable episodes → treated complete, not missing", () => {
    expect(
      sonarrIsMissing(series({ monitored: true, episodeCount: 0, episodeFileCount: 0 })),
    ).toBe(false);
  });

  it("unmonitored → not missing", () => {
    expect(
      sonarrIsMissing(series({ monitored: false, episodeCount: 10, episodeFileCount: 4 })),
    ).toBe(false);
  });

  it("prefers statistics over top-level counts", () => {
    const s = series({
      monitored: true,
      episodeCount: 0,
      episodeFileCount: 0,
      statistics: {
        seasonCount: 1,
        episodeCount: 10,
        episodeFileCount: 3,
        totalEpisodeCount: 10,
        sizeOnDisk: 0,
        percentOfEpisodes: 30,
      },
    });
    expect(sonarrIsMissing(s)).toBe(true);
  });
});

describe("cornerColorFor", () => {
  it("ended → red", () => {
    expect(cornerColorFor("ended")).toBe("#ef4444");
  });
  it("deleted → gray", () => {
    expect(cornerColorFor("deleted")).toBe("#71717a");
  });
  it("other statuses → null", () => {
    expect(cornerColorFor("continuing")).toBeNull();
    expect(cornerColorFor("released")).toBeNull();
    expect(cornerColorFor("inCinemas")).toBeNull();
  });
});

function book(over: Partial<BinderyBook>): BinderyBook {
  return {
    id: 1,
    foreignBookId: "OL1W",
    authorId: 1,
    title: "A Book",
    monitored: true,
    status: "wanted",
    ...over,
  };
}

describe("binderyBookBarKind", () => {
  it("reads purple while the book is downloading, whatever its stored status", () => {
    expect(binderyBookBarKind(book({ status: "wanted" }), true)).toBe("purple");
    expect(binderyBookBarKind(book({ status: "imported" }), true)).toBe("purple");
  });

  it("reads green once the file has landed", () => {
    expect(binderyBookBarKind(book({ status: "downloaded" }), false)).toBe("success");
    expect(binderyBookBarKind(book({ status: "imported" }), false)).toBe("success");
  });

  it("reads red for a monitored book that is still missing", () => {
    expect(binderyBookBarKind(book({ status: "wanted", monitored: true }), false)).toBe("danger");
  });

  it("reads amber for an unmonitored book", () => {
    expect(binderyBookBarKind(book({ status: "wanted", monitored: false }), false)).toBe("warning");
    expect(binderyBookBarKind(book({ status: "skipped", monitored: false }), false)).toBe("warning");
  });
});

describe("binderyBookIsMissing", () => {
  it("mirrors the danger branch exactly, so the filter and the red bar agree", () => {
    for (const status of ["wanted", "downloading", "skipped"] as const) {
      for (const monitored of [true, false]) {
        const b = book({ status, monitored });
        const isDanger = binderyBookBarKind(b, false) === "danger";
        expect(binderyBookIsMissing(b)).toBe(isDanger);
      }
    }
  });

  it("never flags a book whose file is present", () => {
    expect(binderyBookIsMissing(book({ status: "downloaded" }))).toBe(false);
    expect(binderyBookIsMissing(book({ status: "imported" }))).toBe(false);
  });
});

function artist(stats: Partial<LidarrArtistStatistics>): LidarrArtist {
  return {
    status: "continuing",
    monitored: true,
    statistics: {
      trackFileCount: 0,
      trackCount: 0,
      totalTrackCount: 0,
      sizeOnDisk: 0,
      ...stats,
    },
  } as LidarrArtist;
}

describe("lidarrArtistTrackCounts", () => {
  it("counts wanted tracks (trackCount), not every track of every album (issue #383)", () => {
    // New artist, one of ten albums left monitored, nothing downloaded yet.
    const a = artist({ trackFileCount: 0, trackCount: 12, totalTrackCount: 120 });
    expect(lidarrArtistTrackCounts(a)).toEqual({ have: 0, total: 12 });
  });

  it("that album fully downloaded reads complete, not 12/120", () => {
    const a = artist({ trackFileCount: 12, trackCount: 12, totalTrackCount: 120 });
    expect(lidarrArtistTrackCounts(a)).toEqual({ have: 12, total: 12 });
    expect(lidarrArtistIsMissing(a)).toBe(false);
  });

  it("missing statistics read as 0/0", () => {
    const a = { status: "continuing", monitored: true } as LidarrArtist;
    expect(lidarrArtistTrackCounts(a)).toEqual({ have: 0, total: 0 });
  });
});

describe("lidarrArtistBarProgress", () => {
  it("derives from the same wanted-track counts as the detail screen", () => {
    const a = artist({ trackFileCount: 6, trackCount: 12, totalTrackCount: 120 });
    expect(lidarrArtistBarProgress(a)).toBe(50);
  });

  it("nothing wanted and nothing on disk reads as complete", () => {
    const a = artist({ trackFileCount: 0, trackCount: 0, totalTrackCount: 120 });
    expect(lidarrArtistBarProgress(a)).toBe(100);
  });
});

// Issue #484: a release the *arr is still holding (delay profile / download
// client unavailable) is appended to /queue like any download, and only its
// `status` tells it apart.
describe("isHeldQueueRecord", () => {
  it("matches the two pending-release statuses, case-insensitively", () => {
    expect(isHeldQueueRecord({ status: "delay" })).toBe(true);
    expect(isHeldQueueRecord({ status: "Delay" })).toBe(true);
    expect(isHeldQueueRecord({ status: "downloadClientUnavailable" })).toBe(true);
    expect(isHeldQueueRecord({ status: "DownloadClientUnavailable" })).toBe(true);
  });

  it("leaves everything the download client already has alone", () => {
    // Queued/paused in the client are real downloads: they stay solid.
    for (const status of ["downloading", "queued", "paused", "completed", "warning", "failed"]) {
      expect(isHeldQueueRecord({ status })).toBe(false);
    }
  });

  it("treats a missing status as not held", () => {
    expect(isHeldQueueRecord({})).toBe(false);
    expect(isHeldQueueRecord({ status: null })).toBe(false);
  });
});

describe("queueActivityMap", () => {
  const delay = (id: number | undefined) => ({ id, status: "delay" });
  const live = (id: number | undefined) => ({ id, status: "downloading" });

  it("marks an item held when its only record is held", () => {
    const map = queueActivityMap([delay(1), live(2)], (r) => r.id);
    expect(map.get(1)).toBe("held");
    expect(map.get(2)).toBe("active");
    expect(map.has(3)).toBe(false);
  });

  it("an active record wins over a held one, in either order", () => {
    expect(queueActivityMap([delay(1), live(1)], (r) => r.id).get(1)).toBe("active");
    expect(queueActivityMap([live(1), delay(1)], (r) => r.id).get(1)).toBe("active");
  });

  it("stays held when every record for the item is held", () => {
    const map = queueActivityMap(
      [delay(1), { id: 1, status: "downloadClientUnavailable" }],
      (r) => r.id,
    );
    expect(map.get(1)).toBe("held");
  });

  it("skips records without a key", () => {
    const map = queueActivityMap([live(undefined), delay(1)], (r) => r.id);
    expect([...map.keys()]).toEqual([1]);
  });

  it("handles a missing or empty queue", () => {
    expect(queueActivityMap(undefined, () => 1).size).toBe(0);
    expect(queueActivityMap([], () => 1).size).toBe(0);
  });
});

describe("departedHolds", () => {
  const set = (...keys: string[]) => new Set(keys);

  it("remembers a hold that left the queue", () => {
    expect(departedHolds(set(), set("a"), set("b"))).toEqual(set("a"));
  });

  it("does not remember a hold that is still queued", () => {
    expect(departedHolds(set(), set("a"), set("a"))).toEqual(set());
  });

  it("ignores a departed key that was a real download", () => {
    // Previous snapshot queued "a" (held) and "b" (downloading); both left.
    // Only the hold is carried, so "b" settles solid as a finished download.
    expect(departedHolds(set(), set("a"), set())).toEqual(set("a"));
    // "b" alone leaving, with nothing held, carries nothing.
    expect(departedHolds(set(), set(), set("a"))).toEqual(set());
  });

  it("keeps remembering until the key is queued again", () => {
    const first = departedHolds(set(), set("a"), set());
    // Same snapshot again (a re-render): nothing changes.
    expect(departedHolds(first, set(), set())).toEqual(set("a"));
    // Back in the queue (as a real download now): forgotten.
    expect(departedHolds(first, set(), set("a"))).toEqual(set());
  });
});

describe("queueEtaLabel", () => {
  it("is the ETA for a real download", () => {
    expect(queueEtaLabel({ status: "downloading", timeleft: "01:02:03" })).toBe(
      "ETA 01:02:03",
    );
    expect(queueEtaLabel({ status: "queued" })).toBeUndefined();
  });

  it("is nothing once the download is done", () => {
    expect(queueEtaLabel({ status: "completed", timeleft: "00:00:00" })).toBeUndefined();
  });

  it("is never an ETA for a held release", () => {
    // Its timeleft counts down to the grab, not to a finished download.
    expect(queueEtaLabel({ status: "delay", timeleft: "00:42:00" })).toBe(
      HELD_QUEUE_LABEL,
    );
    expect(queueEtaLabel({ status: "downloadClientUnavailable" })).toBe(
      HELD_QUEUE_LABEL,
    );
  });
});

describe("queueTimeCaption", () => {
  it("says when a delay ends, from the raw TimeSpan", () => {
    // Upstream never rounds a pending release's timeleft (ect - UtcNow), so it
    // carries the TimeSpan's 7-digit fraction.
    expect(
      queueTimeCaption({ status: "delay", timeleft: "00:41:59.5123456" }),
    ).toBe("Delayed · starts in 42m");
    expect(
      queueTimeCaption({ status: "delay", timeleft: "1.02:03:04.1234567" }),
    ).toBe("Delayed · starts in 26h 3m");
    expect(queueTimeCaption({ status: "delay", timeleft: "00:00:12" })).toBe(
      "Delayed · starts in 12s",
    );
  });

  it("is just the label when the delay is overdue or unknown", () => {
    // Clamped to zero once the window passed but the next RSS sync hasn't run.
    expect(queueTimeCaption({ status: "delay", timeleft: "00:00:00" })).toBe(
      "Delayed",
    );
    expect(queueTimeCaption({ status: "delay", timeleft: "garbage" })).toBe(
      "Delayed",
    );
    expect(queueTimeCaption({ status: "delay" })).toBe("Delayed");
  });

  it("names the cause of a client-unavailable hold", () => {
    expect(
      queueTimeCaption({ status: "downloadClientUnavailable", timeleft: "00:05:00" }),
    ).toBe("Delayed · download client unavailable");
  });

  it("falls back to the ETA for a real download", () => {
    expect(queueTimeCaption({ status: "downloading", timeleft: "00:10:00" })).toBe(
      "ETA 00:10:00",
    );
    expect(queueTimeCaption({ status: "downloading" })).toBeUndefined();
  });
});
