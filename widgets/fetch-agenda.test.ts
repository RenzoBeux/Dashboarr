import type { SonarrCalendarEntry } from "@/lib/types";

// fetchAgenda's partial flag (#477): when some enabled instance didn't
// contribute, an empty agenda must not read as "nothing releasing".

const mockStore = {
  hydrated: true,
  demoMode: false,
  hydrate: jest.fn(),
  setIsVpnActive: jest.fn(),
  autoSwitchNetwork: false,
  treatVpnAsHome: false,
  setNetworkAwayFromHome: jest.fn(),
  instances: {} as Record<string, { id: string }[]>,
  urls: {} as Record<string, string>,
  getEnabledInstances: (kind: string) => mockStore.instances[kind] ?? [],
  getActiveUrl: (_kind: string, id: string) => mockStore.urls[id] ?? "",
};
const mockSonarr = jest.fn();
const mockRadarr = jest.fn();

jest.mock("@/store/config-store", () => ({
  useConfigStore: { getState: () => mockStore },
}));
jest.mock("@/lib/vpn", () => ({ detectVpnActive: () => false }));
const mockStorage = new Map<string, unknown>();
jest.mock("@/store/storage", () => ({
  getJSON: (key: string) => mockStorage.get(key),
  getString: (key: string) => mockStorage.has(key) ? JSON.stringify(mockStorage.get(key)) : undefined,
  deleteKey: (key: string) => { mockStorage.delete(key); },
  setJSON: (key: string, value: unknown) => { mockStorage.set(key, value); },
}));
jest.mock("@/services/sonarr-api", () => ({
  getCalendar: (...args: unknown[]) => mockSonarr(...args),
}));
jest.mock("@/services/radarr-api", () => ({
  getCalendar: (...args: unknown[]) => mockRadarr(...args),
}));

const { discardLegacyWidgetAgenda, getWidgetSources, reconcileWidgetSources, setWidgetSource } = require("@/widgets/widget-sources") as typeof import("@/widgets/widget-sources");
const { fetchAgenda } = require("@/widgets/fetch-agenda") as typeof import("@/widgets/fetch-agenda");

function tomorrowNoon(): string {
  const d = new Date();
  d.setDate(d.getDate() + 1);
  d.setHours(12, 0, 0, 0);
  return d.toISOString();
}

const episode = {
  id: 1,
  seriesId: 12,
  seasonNumber: 1,
  episodeNumber: 2,
  title: "Half Loop",
  airDateUtc: tomorrowNoon(),
  hasFile: false,
  monitored: true,
  series: { title: "Severance", images: [] },
} as unknown as SonarrCalendarEntry;

beforeEach(() => {
  mockStorage.clear();
  mockStore.demoMode = false;
  mockStore.instances = { sonarr: [{ id: "s1" }], radarr: [{ id: "r1" }] };
  mockStore.urls = { s1: "https://sonarr.example", r1: "https://radarr.example" };
  mockSonarr.mockReset();
  mockRadarr.mockReset();
});

describe("fetchAgenda partial results", () => {
  it("flags Sonarr failing while Radarr has nothing", async () => {
    mockSonarr.mockRejectedValue(new Error("502"));
    mockRadarr.mockResolvedValue([]);
    expect(await fetchAgenda()).toEqual({ state: "empty", items: [], partial: true });
  });

  it("doesn't flag an empty agenda every instance answered", async () => {
    mockSonarr.mockResolvedValue([]);
    mockRadarr.mockResolvedValue([]);
    expect(await fetchAgenda()).toEqual({ state: "empty", items: [], partial: false });
  });

  it("flags an instance with no URL on this network", async () => {
    mockStore.urls = { r1: "https://radarr.example" };
    mockRadarr.mockResolvedValue([]);
    expect(await fetchAgenda()).toEqual({ state: "empty", items: [], partial: true });
    expect(mockSonarr).not.toHaveBeenCalled();
  });

  it("keeps what the answering instance returned", async () => {
    mockSonarr.mockResolvedValue([episode]);
    mockRadarr.mockRejectedValue(new Error("timeout"));
    const vm = await fetchAgenda();
    expect(vm.state).toBe("ok");
    expect(vm.partial).toBe(true);
    expect(vm.items.map((i) => i.id)).toEqual(["ep-s1-1"]);
  });

  it("reports every instance failing as an error, as before", async () => {
    mockSonarr.mockRejectedValue(new Error("502"));
    mockRadarr.mockRejectedValue(new Error("502"));
    expect((await fetchAgenda()).state).toBe("error");
  });
});

function add4kInstances() {
  mockStore.instances.sonarr.push({ id: "s4k" });
  mockStore.instances.radarr.push({ id: "r4k" });
  mockStore.urls.s4k = "https://sonarr-4k.example";
  mockStore.urls.r4k = "https://radarr-4k.example";
  mockSonarr.mockResolvedValue([episode]);
  mockRadarr.mockResolvedValue([]);
}

describe("widget sources", () => {
  it("includes all enabled instances by default and can pin each service independently", async () => {
    add4kInstances();
    expect((await fetchAgenda()).items.map((item) => item.id)).toEqual(["ep-s1-1", "ep-s4k-1"]);
    mockSonarr.mockClear();
    mockRadarr.mockClear();
    setWidgetSource("sonarr", ["s1"]);
    setWidgetSource("radarr", ["r4k"]);

    const result = await fetchAgenda();
    expect(result.items.map((item) => item.id)).toEqual(["ep-s1-1"]);
    expect(result.partial).toBe(false);
    expect(mockSonarr.mock.calls.map((args) => args[3])).toEqual(["s1"]);
    expect(mockRadarr.mock.calls.map((args) => args[3])).toEqual(["r4k"]);
  });

  it("only falls back to a cached agenda built from the same instances", async () => {
    add4kInstances();
    await fetchAgenda();
    mockSonarr.mockRejectedValue(new Error("502"));
    mockRadarr.mockRejectedValue(new Error("502"));
    expect((await fetchAgenda()).items).toHaveLength(2);

    setWidgetSource("sonarr", ["s1"]);
    expect(await fetchAgenda()).toEqual({ state: "error", items: [] });
  });

  it("does not publish deselected data from a request that was in flight", async () => {
    add4kInstances();
    let resolve4k!: (value: SonarrCalendarEntry[]) => void;
    mockSonarr.mockImplementation((_start, _end, _opts, id) => id === "s4k"
      ? new Promise<SonarrCalendarEntry[]>((resolve) => { resolve4k = resolve; })
      : Promise.resolve([episode]));
    const pending = fetchAgenda();
    setWidgetSource("sonarr", ["s1"]);
    resolve4k([episode]);
    expect((await pending).items.map((item) => item.id)).toEqual(["ep-s1-1"]);
  });

  it("keeps real widget preferences and cached results separate from Demo Mode", async () => {
    add4kInstances();
    setWidgetSource("sonarr", ["s1"]);
    await fetchAgenda();
    mockStore.demoMode = true;
    expect((await fetchAgenda()).items).toHaveLength(2);
    mockStore.demoMode = false;
    mockSonarr.mockRejectedValue(new Error("502"));
    mockRadarr.mockRejectedValue(new Error("502"));
    expect((await fetchAgenda()).items.map((item) => item.id)).toEqual(["ep-s1-1"]);
  });

  it("clears the pre-selection cache and prunes only missing source IDs", () => {
    mockStorage.set("widget.calendar.lastAgenda", [episode]);
    discardLegacyWidgetAgenda();
    expect(mockStorage.has("widget.calendar.lastAgenda")).toBe(false);

    setWidgetSource("sonarr", ["deleted", "disabled"]);
    reconcileWidgetSources({ sonarr: [{ id: "disabled" }], radarr: [] });
    expect(getWidgetSources()).toEqual({ sonarr: ["disabled"], radarr: "all" });
    reconcileWidgetSources({ sonarr: [], radarr: [] });
    expect(getWidgetSources()).toEqual({ sonarr: [], radarr: "all" });
  });
});
