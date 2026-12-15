// The Speed Stats totals must not pull qBittorrent's full torrent list on every
// poll: 25 MB each time on a big library, which starved every other request.
const mockStored = new Map<string, unknown>();

jest.mock("react-native", () => ({ Platform: { OS: "android" } }));
jest.mock("@/lib/http-client", () => ({
  buildUrl: jest.requireActual("@/lib/url-builder").buildUrl,
  resolveReachableUrl: () => "http://qb.local",
}));
jest.mock("@/store/config-store", () => ({
  useConfigStore: {
    getState: () => ({
      demoMode: false,
      getInstance: (_kind: string, id: string) => ({ id, enabled: true }),
      getMergedHeaders: () => ({}),
      instanceSecrets: new Proxy({}, { get: () => ({ apiKey: "key" }) }),
    }),
  },
}));
jest.mock("@/store/storage", () => ({
  getSecret: jest.fn(async () => null),
  setSecret: jest.fn(async () => {}),
  deleteSecret: jest.fn(async () => {}),
  getJSON: (key: string) => mockStored.get(key),
  setJSON: (key: string, value: unknown) => void mockStored.set(key, value),
  deleteKey: (key: string) => void mockStored.delete(key),
}));

import { getServerState } from "@/services/qbittorrent-api";
import { resetInstanceSessions } from "@/lib/session-registry";

const flush = () => new Promise((resolve) => setImmediate(resolve));
const json = (body: unknown) => ({
  ok: true,
  status: 200,
  headers: { get: () => "application/json" },
  json: async () => body,
});

let session = 100;
let failFull = false;
let urls: string[] = [];
const fullCount = () => urls.filter((u) => u.includes("/sync/maindata")).length;

const originalFetch = global.fetch;
beforeEach(() => {
  session = 100;
  failFull = false;
  urls = [];
  mockStored.clear();
  global.fetch = jest.fn(async (url: string) => {
    urls.push(url);
    const counters = { dl_info_data: session, up_info_data: session * 2, dl_info_speed: 1, up_info_speed: 2 };
    if (!url.includes("/sync/maindata")) return json(counters);
    if (failFull) throw new Error("busy");
    return json({ server_state: { ...counters, alltime_dl: 1000, alltime_ul: 5000 } });
  }) as unknown as typeof fetch;
});
afterAll(() => {
  global.fetch = originalFetch;
});

describe("getServerState", () => {
  it("asks for the full answer once, then keeps counting from the light one", async () => {
    expect((await getServerState("a")).alltime_dl).toBeNull();
    await flush();
    session = 130;
    expect(await getServerState("a")).toMatchObject({ alltime_dl: 1030, alltime_ul: 5060, dl_info_speed: 1 });
    for (let i = 0; i < 5; i++) await getServerState("a");
    expect(fullCount()).toBe(1);
  });

  it("never asks for it when only the session totals are shown", async () => {
    await getServerState("b", false);
    await flush();
    expect(fullCount()).toBe(0);
  });

  it("waits before asking again after a failure, and keeps the speeds", async () => {
    failFull = true;
    for (let i = 0; i < 3; i++) {
      expect((await getServerState("c")).dl_info_speed).toBe(1);
      await flush();
    }
    expect(fullCount()).toBe(1);
  });

  it("forgets the total when the id comes to stand for another server", async () => {
    await getServerState("d");
    await flush();
    resetInstanceSessions(["d"]);
    expect((await getServerState("d")).alltime_dl).toBeNull();
  });
});
