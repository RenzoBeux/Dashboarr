import { act, type ReactElement } from "react";
import {
  QueryClient,
  QueryClientContext,
  QueryClientProvider,
  type UseQueryResult,
} from "@tanstack/react-query";
import { createScreenQueryClient, type ScreenQueryClient } from "@/lib/screen-query-client";
import {
  useRadarrLibrary,
  useRadarrMovies,
  useToggleMovieMonitored,
  useWantedMissing,
} from "@/hooks/use-radarr";
import { useSonarrLibrary, useSonarrSeries } from "@/hooks/use-sonarr";
import { useLidarrArtists, useLidarrLibrary, useLidarrWantedMissing } from "@/hooks/use-lidarr";
import { useBinderyAuthors, useBinderyLibrary, useBinderyWanted } from "@/hooks/use-bindery";
import { useBazarrMovieLibrary, useBazarrSeriesLibrary } from "@/hooks/use-bazarr-library";
import { create, type TestRoot } from "@/lib/testing/test-renderer";

// The real hooks, services and screen client over a fake server.

jest.mock("@/hooks/use-instance-target", () => ({
  useInstanceTarget: (_kind: string, instanceId?: string) => ({
    instanceId: instanceId ?? "main",
    enabled: true,
  }),
}));
jest.mock("@/components/ui/toast", () => ({ toast: jest.fn(), toastError: jest.fn() }));
jest.mock("@/lib/http-client", () => ({
  serviceRequest: (service: string, path: string, options: { params?: Record<string, unknown> }) =>
    mockServer(service, path, options?.params ?? {}),
}));

/** Titles in the list, and entries in the history. */
let titles = 0;
let events = 0;
let latency = 0;
let checksFail = false;
let listsFail = false;
let fullLoads = 0;
let checks = 0;

function mockServer(service: string, path: string, params: Record<string, unknown>) {
  // Reads and writes of a single movie, by the toggle.
  if (/\/\d+$/.test(path)) return Promise.resolve({ id: 1 });
  const small = [params.pageSize, params.length, params.limit].includes(1);
  if (small) checks += 1;
  else fullLoads += 1;
  const fails = () => (small ? checksFail : listsFail);
  // What the server had when the request came in.
  const count = path.includes("history") ? events : titles;
  const rows = Array.from({ length: small ? Math.min(1, count) : count }, (_, i) => ({
    id: small ? count : i,
    title: `Title ${i}`,
    parsed_timestamp: `#${count}`,
  }));
  return new Promise((resolve, reject) => {
    setTimeout(
      () =>
        fails()
          ? reject(new Error("Server error"))
          : resolve(
              /^\/(movie|series|artist)$/.test(path) && service !== "bazarr"
                ? rows
                : { records: rows, totalRecords: count, items: rows, data: rows, total: count },
            ),
      latency,
    );
  });
}

const MINUTE = 60_000;
let client: QueryClient;
let screen: ScreenQueryClient;
let root: TestRoot;
let shown: UseQueryResult<unknown>;
let toggle: ReturnType<typeof useToggleMovieMonitored>;
let renders = 0;

type ListHook = () => UseQueryResult<unknown>;

function View({ useList }: { useList: ListHook }) {
  const { data, isLoading, error } = useList();
  shown = { data, isLoading, error } as typeof shown;
  renders += 1;
  return null;
}
function Toggle() {
  toggle = useToggleMovieMonitored();
  return null;
}

const tree = (view: ReactElement | null) => (
  <QueryClientProvider client={client}>
    <Toggle />
    <QueryClientContext.Provider value={screen.client}>{view}</QueryClientContext.Provider>
  </QueryClientProvider>
);
const pass = (ms: number) => act(() => jest.advanceTimersByTimeAsync(ms));
const render = async (view: ReactElement | null) => {
  await act(async () => {
    if (root) root.update(tree(view));
    else root = create(tree(view));
    await jest.advanceTimersByTimeAsync(0);
  });
  // Enough for a check and a load, one after the other.
  await pass(100);
};
const counted = async (ms: number) => {
  const before = { fullLoads, checks };
  await pass(ms);
  return { fullLoads: fullLoads - before.fullLoads, checks: checks - before.checks };
};

beforeEach(() => {
  jest.useFakeTimers();
  [titles, events, latency, fullLoads, checks, renders] = [3, 10, 0, 0, 0, 0];
  checksFail = listsFail = false;
  client = new QueryClient({
    defaultOptions: { queries: { staleTime: 5000, gcTime: 300_000, retry: false } },
  });
  screen = createScreenQueryClient(client, true);
});
afterEach(async () => {
  act(() => root.unmount());
  root = undefined as never;
  client.clear();
  // A cancelled request still sets a timer; keep it a fake one.
  await jest.advanceTimersByTimeAsync(0);
  jest.useRealTimers();
});

const VIEWS: [string, ListHook, number, () => void][] = [
  ["Radarr library", () => useRadarrLibrary(), 1, () => events++],
  ["Sonarr library", () => useSonarrLibrary(), 1, () => events++],
  ["Lidarr library", () => useLidarrLibrary(), 1, () => events++],
  ["Bindery library", () => useBinderyLibrary({ sort: "az" }), 1, () => titles++],
  ["Bazarr movies", () => useBazarrMovieLibrary("main"), 2, () => events++],
  ["Bazarr movies (a movie added)", () => useBazarrMovieLibrary("main"), 2, () => titles++],
  ["Bazarr series", () => useBazarrSeriesLibrary("main"), 2, () => events++],
  ["Bazarr series (an episode wanted)", () => useBazarrSeriesLibrary("main"), 2, () => titles++],
  ["Radarr Wanted", () => useWantedMissing(), 1, () => titles++],
  ["Lidarr Wanted", () => useLidarrWantedMissing(), 1, () => titles++],
  ["Bindery Wanted", () => useBinderyWanted(), 1, () => titles++],
];

describe.each(VIEWS)("%s", (_name, useList, checkSize, change) => {
  it("checks every minute and reloads once after a change", async () => {
    await render(<View useList={useList} />);
    expect({ fullLoads, checks }).toEqual({ fullLoads: 1, checks: checkSize });
    expect(await counted(5 * MINUTE)).toEqual({ fullLoads: 0, checks: 5 * checkSize });

    change();
    expect((await counted(MINUTE)).fullLoads).toBe(1);
    expect((await counted(5 * MINUTE)).fullLoads).toBe(0);
  });
});

const library = <View useList={() => useRadarrLibrary()} />;

describe("a checked list", () => {
  it("loads nothing on a remount within a minute, and only checks after it", async () => {
    await render(library);
    await render(null);
    expect(await counted(50_000)).toEqual({ fullLoads: 0, checks: 0 });
    await render(library);
    expect({ fullLoads, checks }).toEqual({ fullLoads: 1, checks: 1 });

    await render(null);
    await pass(10_000);
    await render(library);
    expect({ fullLoads, checks }).toEqual({ fullLoads: 1, checks: 2 });
  });

  it("reloads a list older than ten minutes, on screen and on a remount", async () => {
    await render(library);
    expect((await counted(9.5 * MINUTE)).fullLoads).toBe(0);
    expect((await counted(2 * MINUTE)).fullLoads).toBe(1);

    // The next one, though every check fails.
    checksFail = true;
    expect((await counted(11 * MINUTE)).fullLoads).toBe(1);

    // Last loaded 2.5 minutes ago; back on screen when it is 11.5 minutes old.
    await pass(5 * MINUTE);
    await render(null);
    await pass(4 * MINUTE);
    const before = fullLoads;
    await render(library);
    expect(fullLoads - before).toBe(1);
  });

  it("sends nothing while hidden and checks on return", async () => {
    await render(library);
    act(() => screen.setFocused(false));
    events++;
    expect(await counted(5 * MINUTE)).toEqual({ fullLoads: 0, checks: 0 });
    act(() => screen.setFocused(true));
    expect((await counted(100)).fullLoads).toBe(1);

    act(() => screen.setFocused(false));
    await pass(11 * MINUTE);
    act(() => screen.setFocused(true));
    expect((await counted(100)).fullLoads).toBe(1);
  });

  it("catches a change between the signature and the list with one more reload", async () => {
    latency = 150;
    await render(library);
    // The signature is under way, the list not requested yet.
    expect({ checks, fullLoads }).toEqual({ checks: 1, fullLoads: 0 });
    events++;
    await pass(250);
    expect(shown.data).toHaveLength(3);
    expect((await counted(MINUTE + 500)).fullLoads).toBe(1);
    expect((await counted(5 * MINUTE)).fullLoads).toBe(0);
  });

  it("ignores a failed check, and still sees the change later", async () => {
    await render(library);
    const before = shown.data;
    checksFail = true;
    events++;
    expect((await counted(3 * MINUTE)).fullLoads).toBe(0);
    expect(shown).toEqual({ data: before, isLoading: false, error: null });
    checksFail = false;
    expect((await counted(MINUTE)).fullLoads).toBe(1);
  });

  it("gives up on a check that hangs, and loads the list without it", async () => {
    latency = 20_000;
    await render(library);
    await pass(5000);
    expect({ fullLoads, checks }).toEqual({ fullLoads: 1, checks: 1 });
  });

  it("retries a failed reload at the next check and keeps the old list", async () => {
    await render(library);
    listsFail = true;
    events++;
    titles++;
    await pass(MINUTE);
    expect(shown.data).toHaveLength(3);
    listsFail = false;
    await pass(MINUTE);
    expect(shown.data).toHaveLength(4);
    expect((await counted(5 * MINUTE)).fullLoads).toBe(0);
  });

  it("recovers by itself from a failed first load", async () => {
    listsFail = checksFail = true;
    await render(library);
    expect(shown.error).not.toBeNull();
    // No reload, and so no loading skeleton, while the server is down.
    expect((await counted(3 * MINUTE)).fullLoads).toBe(0);
    listsFail = checksFail = false;
    await pass(MINUTE);
    expect(shown.data).toHaveLength(3);
  });

  it("doesn't re-render the view for checks and for a reload with the same answer", async () => {
    await render(library);
    const before = { data: shown.data, renders };
    events++;
    expect((await counted(3 * MINUTE)).fullLoads).toBe(1);
    expect(shown.data).toBe(before.data);
    expect(renders).toBe(before.renders);
  });

  it("reloads at once after a change made in the app and on pull-to-refresh", async () => {
    await render(library);
    await act(async () => toggle.mutate({ movieId: 1, monitored: false }));
    expect((await counted(100)).fullLoads).toBe(1);
    await act(async () => void client.invalidateQueries({ queryKey: ["radarr"] }));
    expect((await counted(100)).fullLoads).toBe(1);
    expect((await counted(5 * MINUTE)).fullLoads).toBe(0);
  });

  it("reloads a list that was only marked stale at the next check, once", async () => {
    await render(library);
    void client.invalidateQueries({ queryKey: ["radarr", "main", "movies"], refetchType: "none" });
    expect((await counted(MINUTE)).fullLoads).toBe(1);
    expect((await counted(5 * MINUTE)).fullLoads).toBe(0);
  });
});

describe("a lookup in a library", () => {
  it.each<[string, ListHook]>([
    ["Radarr", () => useRadarrMovies()],
    ["Sonarr", () => useSonarrSeries()],
    ["Lidarr", () => useLidarrArtists()],
    ["Bindery", () => useBinderyAuthors()],
  ])("never polls or checks (%s)", async (_name, useList) => {
    await render(<View useList={useList} />);
    expect(await counted(30 * MINUTE)).toEqual({ fullLoads: 0, checks: 0 });
    expect({ fullLoads, checks }).toEqual({ fullLoads: 1, checks: 0 });
  });

  it("shares the view's list without disturbing its checks", async () => {
    await render(
      <>
        {library}
        <View useList={() => useRadarrMovies(undefined, true, 5 * MINUTE)} />
      </>,
    );
    expect({ fullLoads, checks }).toEqual({ fullLoads: 1, checks: 1 });
    // The lookup rendered last, so the shared query holds its plain queryFn.
    events++;
    expect((await counted(5 * MINUTE)).fullLoads).toBe(1);
  });

  it("leaves a list without a signature, which the view then loads once more", async () => {
    await render(<View key="lookup" useList={() => useRadarrMovies()} />);
    await render(library);
    expect(fullLoads).toBe(2);
    expect((await counted(5 * MINUTE)).fullLoads).toBe(0);
  });
});
