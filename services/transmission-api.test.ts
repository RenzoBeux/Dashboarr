// Mock the storage layer before importing anything that pulls in the config
// store (http-client → config-store → storage.ts → AsyncStorage/SecureStore),
// which aren't available in the jest-expo node environment.
jest.mock("@react-native-async-storage/async-storage", () => ({
  __esModule: true,
  default: {
    getItem: jest.fn(async () => null),
    setItem: jest.fn(async () => {}),
    removeItem: jest.fn(async () => {}),
    getAllKeys: jest.fn(async () => []),
    multiGet: jest.fn(async () => []),
    multiSet: jest.fn(async () => {}),
    multiRemove: jest.fn(async () => {}),
  },
}));
jest.mock("expo-secure-store", () => ({
  getItemAsync: jest.fn(async () => null),
  setItemAsync: jest.fn(async () => {}),
  deleteItemAsync: jest.fn(async () => {}),
}));

import { QueryClient } from "@tanstack/react-query";
import { resetDigestSessions } from "@/lib/http-auth";
import type { UnifiedTorrent } from "@/lib/torrent-adapter";
import { transmissionTorrentsQueryOptions } from "@/hooks/use-transmission";
import { useConfigStore } from "@/store/config-store";
import {
  getTransmissionTorrents,
  getTransmissionGlobalStats,
  getTransmissionSession,
  getTransmissionTorrent,
  addTransmissionTorrentFile,
} from "@/services/transmission-api";

// Exercises the full Transmission read path end-to-end in demo mode: the api
// builds the JSON-RPC body, the demo router (lib/demo-data.ts) dispatches off the
// method name and returns the `arguments` payload, and rawToUnified normalizes
// the camelCase torrent fields into the shared UnifiedTorrent shape.
describe("transmission-api (demo mode)", () => {
  beforeAll(() => {
    useConfigStore.setState({ demoMode: true });
  });
  afterAll(() => {
    useConfigStore.setState({ demoMode: false });
  });

  it("lists and normalizes the demo torrents", async () => {
    const { torrents } = await getTransmissionTorrents();
    expect(torrents).toHaveLength(3);

    const [downloading, seeding, paused] = torrents;

    expect(downloading.name).toContain("Ubuntu");
    expect(downloading.status).toBe("downloading");
    expect(downloading.sizeBytes).toBe(5_400_000_000);
    expect(downloading.dlSpeed).toBe(5_400_000);
    expect(downloading.progress).toBeCloseTo(0.4, 5);
    expect(downloading.ratio).toBeCloseTo(0.12, 5);
    expect(downloading.label).toBe("linux-isos");

    // status 6 → seeding, percentDone 1 → progress 1
    expect(seeding.status).toBe("seeding");
    expect(seeding.progress).toBe(1);

    // status 0 (stopped) → paused
    expect(paused.status).toBe("paused");
  });

  it("reads global stats and converts kB/s limits to bytes/s (kB = 1000)", async () => {
    const stats = await getTransmissionGlobalStats();
    expect(stats.dlSpeed).toBe(5_400_000);
    expect(stats.upSpeed).toBe(1_100_000);
    expect(stats.dlTotalLifetime).toBe(850_000_000_000);
    expect(stats.upTotalLifetime).toBe(420_000_000_000);
    // speed-limit-down-enabled is false → no download limit.
    expect(stats.dlLimit).toBe(0);
    // speed-limit-up 500 kB/s enabled, turtle off → 500 * 1000 bytes/s.
    expect(stats.upLimit).toBe(500_000);
  });

  it("reads the session (speed limits + turtle state)", async () => {
    const session = await getTransmissionSession();
    expect(session.speedLimitUp).toBe(500);
    expect(session.speedLimitUpEnabled).toBe(true);
    expect(session.speedLimitDownEnabled).toBe(false);
    expect(session.altSpeedEnabled).toBe(false);
    expect(session.altSpeedDown).toBe(100);
  });

  it("loads a single torrent's detail with files and trackers", async () => {
    const detail = await getTransmissionTorrent(
      "0000000000000000000000000000000000000a01",
    );
    expect(detail).not.toBeNull();
    expect(detail?.torrent.name).toContain("Ubuntu");
    expect(detail?.files).toHaveLength(1);
    expect(detail?.files[0]?.name).toContain("ubuntu");
    expect(detail?.files[0]?.length).toBe(5_400_000_000);
    expect(detail?.trackers[0]?.host).toBe("torrent.ubuntu.com");
    expect(detail?.trackers[0]?.seederCount).toBe(1240);
    // global seed-ratio mode in the fixture
    expect(detail?.seedRatioMode).toBe(0);
  });
});

// The one interaction the http-client tests cannot cover: Transmission checks
// HTTP auth before its CSRF layer, so a Digest realm in front of it means the
// 401 handshake and the 409 session-id replay have to compose (#352).
describe("transmission-api (Digest + CSRF)", () => {
  const ID = "transmission-digest-uuid";
  const URL = "http://tr-digest.local:9091";
  let originalFetch: typeof global.fetch;
  let fetchSpy: jest.Mock;

  function challenge() {
    return {
      ok: false,
      status: 401,
      statusText: "Unauthorized",
      headers: new Headers({
        "www-authenticate":
          'Digest realm="transmission", algorithm=MD5, nonce="n1", qop="auth"',
      }),
      json: async () => {
        throw new Error("not json");
      },
      text: async () => "",
      clone() {
        return this;
      },
    };
  }

  function csrf() {
    return {
      ok: false,
      status: 409,
      statusText: "Conflict",
      headers: new Headers({ "x-transmission-session-id": "sid-1" }),
      json: async () => ({}),
      text: async () => "",
      clone() {
        return this;
      },
    };
  }

  function sessionOk() {
    return {
      ok: true,
      status: 200,
      statusText: "OK",
      headers: new Headers({ "content-type": "application/json" }),
      json: async () => ({ result: "success", arguments: {} }),
      text: async () => "",
      clone() {
        return this;
      },
    };
  }

  const headerOf = (call: any[], name: string) =>
    (call[1].headers as Headers).get(name) ?? "";

  let restore: Record<string, unknown>;

  beforeAll(() => {
    const state = useConfigStore.getState();
    // Capture what we are about to overwrite: this block installs a real
    // (non-demo) instance into the shared Zustand store, and without the
    // matching afterAll any test appended after it would inherit one.
    restore = {
      demoMode: state.demoMode,
      serviceInstances: state.serviceInstances,
      instanceSecrets: state.instanceSecrets,
      activeInstance: state.activeInstance,
    };
    useConfigStore.setState({
      demoMode: false,
      serviceInstances: {
        ...state.serviceInstances,
        transmission: [
          {
            id: ID,
            enabled: true,
            name: "Transmission",
            localUrl: URL,
            remoteUrl: "",
            useRemote: false,
          },
        ],
      },
      instanceSecrets: {
        ...state.instanceSecrets,
        [ID]: { username: "u", password: "p" },
      },
      activeInstance: { ...state.activeInstance, transmission: ID },
    } as any);
  });

  afterAll(() => {
    useConfigStore.setState(restore as any);
  });

  beforeEach(() => {
    originalFetch = global.fetch;
    fetchSpy = jest.fn();
    global.fetch = fetchSpy as any;
    // Module state shared with every other suite in the process.
    resetDigestSessions();
  });

  afterEach(() => {
    global.fetch = originalFetch;
  });

  it("answers the Digest challenge, then replays with the CSRF session id", async () => {
    fetchSpy
      .mockResolvedValueOnce(challenge())
      .mockResolvedValueOnce(csrf())
      .mockResolvedValueOnce(sessionOk());

    await expect(getTransmissionSession()).resolves.toBeDefined();
    expect(fetchSpy).toHaveBeenCalledTimes(3);

    // 1: Basic, refused. 2: Digest answer, met with the CSRF challenge.
    expect(headerOf(fetchSpy.mock.calls[0], "authorization")).toMatch(/^Basic /);
    expect(headerOf(fetchSpy.mock.calls[1], "authorization")).toContain("nc=00000001");
    expect(headerOf(fetchSpy.mock.calls[1], "x-transmission-session-id")).toBe("");

    // 3: the replay keeps the authentication AND carries the session id, with
    // the nonce reused rather than re-challenged.
    const replay = fetchSpy.mock.calls[2];
    expect(headerOf(replay, "authorization")).toMatch(/^Digest /);
    expect(headerOf(replay, "authorization")).toContain("nc=00000002");
    expect(headerOf(replay, "x-transmission-session-id")).toBe("sid-1");
  });

  // Runs after the Digest test on purpose: it leaves the session id cached, so
  // the fetch stub answers by request shape instead of a fixed sequence.
  it("add-file sends torrent-add with metainfo (base64) instead of filename", async () => {
    fetchSpy.mockImplementation(async (_url: string, init: RequestInit) => {
      const h = init.headers as Headers;
      if (!(h.get("authorization") ?? "").startsWith("Digest ")) return challenge();
      if (!h.get("x-transmission-session-id")) return csrf();
      return sessionOk();
    });

    await addTransmissionTorrentFile("ZDg6YW5ub3VuY2Vl", {
      label: "movies",
      savePath: "/data",
    });
    const last = fetchSpy.mock.calls[fetchSpy.mock.calls.length - 1];
    const body = JSON.parse(last[1].body as string);
    expect(body.method).toBe("torrent-add");
    expect(body.arguments).toEqual({
      metainfo: "ZDg6YW5ub3VuY2Vl",
      paused: false,
      "download-dir": "/data",
      labels: ["movies"],
    });
    expect(body.arguments.filename).toBeUndefined();
  });

  // What the list query sends: the shared options from hooks/use-transmission,
  // on a real query cache, against a stubbed server.
  describe("torrent list polling", () => {
    const KEY = ["transmission", ID, "torrents", "all"];
    const raw = (id: number, status: number) => ({ id, hashString: `h${id}`, name: `t${id}`, status });
    let client: QueryClient;
    let sid: string;
    let requests: string[];
    let changes: Record<string, unknown>;

    const poll = () => client.fetchQuery({ ...transmissionTorrentsQueryOptions(ID), retry: false });
    const statuses = (list: { torrents: UnifiedTorrent[] }) =>
      list.torrents.map((t) => `${t.hash}:${t.status}`);

    beforeEach(() => {
      client = new QueryClient();
      sid = "run-1";
      requests = [];
      changes = { torrents: [raw(2, 6)], removed: [1] };
      fetchSpy.mockImplementation(async (_url: string, init: RequestInit) => {
        if ((init.headers as Headers).get("x-transmission-session-id") !== sid) {
          return { ...csrf(), headers: new Headers({ "x-transmission-session-id": sid }) };
        }
        const { ids } = JSON.parse(init.body as string).arguments;
        requests.push(ids ?? "all");
        const args = ids ? changes : { torrents: [raw(1, 4), raw(2, 4)] };
        return { ...sessionOk(), json: async () => ({ result: "success", arguments: args }) };
      });
    });
    afterEach(() => client.clear());

    it("loads the full list once, then only the changes", async () => {
      expect(statuses(await poll())).toEqual(["h1:stalled", "h2:stalled"]);
      expect(statuses(await poll())).toEqual(["h2:seeding"]);
      expect(requests).toEqual(["all", "recently-active"]);
    });

    it("loads the full list after an invalidation", async () => {
      await poll();
      await client.invalidateQueries({ queryKey: KEY });
      await poll();
      expect(requests).toEqual(["all", "all"]);
    });

    it("loads the full list after a failed poll", async () => {
      await poll();
      fetchSpy.mockRejectedValueOnce(new TypeError("Network request failed"));
      await expect(poll()).rejects.toThrow();
      await poll();
      expect(requests).toEqual(["all", "all"]);
    });

    it("discards the changes and loads the full list when Transmission restarted", async () => {
      await poll();
      sid = "run-2";
      expect(statuses(await poll())).toEqual(["h1:stalled", "h2:stalled"]);
      expect(requests).toEqual(["all", "recently-active", "all"]);
    });

    it("loads the full list when the answer has no removed list", async () => {
      await poll();
      changes = { torrents: [] };
      expect(statuses(await poll())).toEqual(["h1:stalled", "h2:stalled"]);
      expect(requests).toEqual(["all", "recently-active", "all"]);
    });
  });
});
