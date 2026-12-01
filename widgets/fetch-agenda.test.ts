import type { SonarrCalendarEntry } from "@/lib/types";

// fetchAgenda's partial flag (#477): when some enabled instance didn't
// contribute, an empty agenda must not read as "nothing releasing".

const mockStore = {
  hydrated: true,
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
jest.mock("@/store/storage", () => ({ getJSON: () => null, setJSON: () => {} }));
jest.mock("@/services/sonarr-api", () => ({
  getCalendar: (...args: unknown[]) => mockSonarr(...args),
}));
jest.mock("@/services/radarr-api", () => ({
  getCalendar: (...args: unknown[]) => mockRadarr(...args),
}));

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
