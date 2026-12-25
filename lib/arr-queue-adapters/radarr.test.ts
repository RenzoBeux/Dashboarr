jest.mock("@/store/config-store", () => ({
  useConfigStore: { getState: () => ({}) },
}));

const mockGetAllWantedMissing = jest.fn();
jest.mock("@/services/radarr-api", () => {
  const actual = jest.requireActual("@/services/radarr-api");
  return {
    ...actual,
    getAllWantedMissing: (...args: unknown[]) => mockGetAllWantedMissing(...args),
  };
});

import { radarrArrQueueAdapter } from "@/lib/arr-queue-adapters/radarr";
import type { RadarrMovie, RadarrWantedMissing } from "@/lib/types";

function makeWantedMovie(id: number, isAvailable: boolean): RadarrMovie {
  return {
    id,
    title: `Movie ${id}`,
    sortTitle: `movie ${id}`,
    year: 2026,
    tmdbId: 1000 + id,
    overview: "",
    monitored: true,
    hasFile: false,
    isAvailable,
    status: isAvailable ? "released" : "announced",
    added: "2026-01-01T00:00:00Z",
    sizeOnDisk: 0,
    images: [],
    ratings: {},
    runtime: 120,
    qualityProfileId: 1,
    rootFolderPath: "/movies",
  };
}

describe("radarrArrQueueAdapter wanted missing badge", () => {
  beforeEach(() => {
    mockGetAllWantedMissing.mockReset();
  });

  it("shares the full wanted/missing cache key and walks all pages", async () => {
    const response: RadarrWantedMissing = {
      page: 1,
      pageSize: 100,
      totalRecords: 0,
      records: [],
    };
    mockGetAllWantedMissing.mockResolvedValue(response);

    expect(radarrArrQueueAdapter.wantedQueryKey("home")).toEqual([
      "radarr",
      "home",
      "wanted",
      "all",
    ]);

    const result = await radarrArrQueueAdapter.fetchWanted("home");
    expect(mockGetAllWantedMissing).toHaveBeenCalledWith("home");
    expect(result).toBe(response);
  });

  it("returns 0 when wanted/missing only contains unreleased movies", () => {
    const data: RadarrWantedMissing = {
      page: 1,
      pageSize: 100,
      totalRecords: 2,
      records: [makeWantedMovie(1, false), makeWantedMovie(2, false)],
    };

    expect(radarrArrQueueAdapter.wantedCount(data)).toBe(0);
  });

  it("counts only released/available movies in wanted/missing", () => {
    const data: RadarrWantedMissing = {
      page: 1,
      pageSize: 100,
      totalRecords: 3,
      records: [
        makeWantedMovie(1, false),
        makeWantedMovie(2, true),
        makeWantedMovie(3, true),
      ],
    };

    expect(radarrArrQueueAdapter.wantedCount(data)).toBe(2);
  });

  it("handles missing or empty records safely", () => {
    expect(
      radarrArrQueueAdapter.wantedCount({
        page: 1,
        pageSize: 0,
        totalRecords: 0,
        records: [],
      }),
    ).toBe(0);
    expect(radarrArrQueueAdapter.wantedCount({} as RadarrWantedMissing)).toBe(0);
  });
});
