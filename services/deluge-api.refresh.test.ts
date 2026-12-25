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
import { delugeTorrentsQuery } from "@/hooks/use-deluge";
import type { UnifiedTorrent } from "@/lib/torrent-adapter";
import { delugeClearSession } from "@/services/deluge-api";
import { useConfigStore } from "@/store/config-store";

// Polls the list through the shared query against a small fake Deluge, which
// answers the filters, counts and id lists the way core/filtermanager.py does.
const ID = "deluge-refresh-uuid";

interface FakeTorrent {
  name: string;
  state: string;
  progress: number;
  label: string;
  download_payload_rate: number;
  upload_payload_rate: number;
}

let server: Map<string, FakeTorrent>;
let requests: string[];
let failNext: string | undefined;
let client: QueryClient;
let now: number;

const fake = (name: string, state: string, rest: Partial<FakeTorrent> = {}): FakeTorrent => ({
  name,
  state,
  progress: state === "Downloading" ? 50 : 100,
  label: "",
  download_payload_rate: 0,
  upload_payload_rate: 0,
  ...rest,
});

const isActive = (t: FakeTorrent) => t.download_payload_rate > 0 || t.upload_payload_rate > 0;

function answer(method: string, params: any[]): unknown {
  if (method === "auth.login" || method === "web.connected") return true;
  if (method === "core.get_filter_tree") {
    requests.push("counts");
    const counts = new Map([
      ["All", server.size],
      ["Active", [...server.values()].filter(isActive).length],
      ["Downloading", 0],
      ["Seeding", 0],
      ["Paused", 0],
    ]);
    for (const t of server.values()) counts.set(t.state, (counts.get(t.state) ?? 0) + 1);
    return { state: [...counts] };
  }
  const [filter, keys] = params as [{ id?: string[]; state?: string }, string[]];
  const kind = filter.id
    ? `ids:${filter.id.join(",")}`
    : filter.state === "Active"
      ? "active"
      : keys.length === 1
        ? "states"
        : "all";
  requests.push(kind);
  if (failNext === kind) {
    failNext = undefined;
    throw new Error("network down");
  }
  const entries = [...server].filter(
    ([hash, t]) => (!filter.id || filter.id.includes(hash)) && (!filter.state || isActive(t)),
  );
  return Object.fromEntries(
    entries.map(([hash, t]) => [hash, keys.length === 1 ? { state: t.state } : { ...t }]),
  );
}

/** One poll `ms` after the previous one. Returns what was asked of Deluge. */
async function poll(ms = 5000): Promise<string[]> {
  now += ms;
  requests = [];
  await client.fetchQuery({ ...delugeTorrentsQuery(ID), staleTime: 0, retry: false });
  return requests;
}

const list = () => client.getQueryData<UnifiedTorrent[]>(delugeTorrentsQuery(ID).queryKey) ?? [];
const find = (hash: string) => list().find((t) => t.hash === hash);

describe("delugeTorrentsQuery", () => {
  const originalFetch = global.fetch;
  let restore: Record<string, unknown>;

  beforeAll(() => {
    const state = useConfigStore.getState();
    restore = {
      demoMode: state.demoMode,
      serviceInstances: state.serviceInstances,
      instanceSecrets: state.instanceSecrets,
    };
    useConfigStore.setState({
      demoMode: false,
      serviceInstances: {
        ...state.serviceInstances,
        deluge: [
          {
            id: ID,
            enabled: true,
            name: "Deluge",
            localUrl: "http://deluge.local:8112",
            remoteUrl: "",
            useRemote: false,
          },
        ],
      },
      instanceSecrets: { ...state.instanceSecrets, [ID]: { password: "hunter2" } },
    } as any);
  });

  afterAll(() => {
    useConfigStore.setState(restore as any);
  });

  beforeEach(async () => {
    now = 1_700_000_000_000;
    jest.spyOn(Date, "now").mockImplementation(() => now);
    global.fetch = jest.fn(async (_url, init) => {
      const { method, params } = JSON.parse(init.body);
      const result = answer(method, params);
      return {
        ok: true,
        status: 200,
        headers: new Headers(),
        json: async () => ({ result, error: null, id: 1 }),
      };
    }) as any;
    failNext = undefined;
    server = new Map();
    for (let i = 0; i < 200; i++) server.set(`idle${i}`, fake(`Idle ${i}`, "Seeding"));
    server.set("up", fake("Up", "Seeding", { upload_payload_rate: 10 }));
    server.set("down", fake("Down", "Downloading", { download_payload_rate: 20 }));
    delugeClearSession();
    client = new QueryClient();
    expect(await poll()).toEqual(["all"]);
    expect(list()).toHaveLength(202);
    expect(await poll()).toContain("states");
  });

  afterEach(() => {
    client.clear();
    jest.restoreAllMocks();
    global.fetch = originalFetch;
  });

  it("asks only for active torrents and counts while nothing else changes", async () => {
    server.get("down")!.progress = 60;
    expect((await poll()).sort()).toEqual(["active", "counts"]);
    expect(find("down")?.progress).toBe(0.6);
    expect(list()).toHaveLength(202);
  });

  it("re-reads a torrent that stopped transferring", async () => {
    server.set("up", fake("Up", "Seeding"));
    expect(await poll()).toContain("ids:up");
    expect(find("up")?.upSpeed).toBe(0);
    expect(await poll()).not.toContain("ids:up");
  });

  it("shows a finished download as seeding and drops a removed one", async () => {
    server.set("down", fake("Down", "Seeding"));
    await poll();
    expect(find("down")).toMatchObject({ status: "seeding", progress: 1 });

    server.set("down", fake("Down", "Downloading"));
    await poll();
    server.delete("down");
    await poll();
    expect(find("down")).toBeUndefined();
  });

  it("finds idle torrents that were added, removed or paused elsewhere", async () => {
    server.delete("idle0");
    server.set("idle1", fake("Idle 1", "Paused"));
    server.set("new", fake("New", "Downloading"));
    expect(await poll()).toEqual(expect.arrayContaining(["states", "ids:idle1,new"]));
    expect(find("idle0")).toBeUndefined();
    expect(find("idle1")?.status).toBe("paused");
    expect(find("new")?.status).toBe("stalled");
  });

  it("finds changes that cancel out in the counts within a minute", async () => {
    server.delete("idle0");
    server.set("new", fake("New", "Seeding"));
    expect(await poll()).not.toContain("states");
    expect(await poll(60_000)).toContain("states");
    expect(find("idle0")).toBeUndefined();
    expect(find("new")).toBeDefined();
  });

  it("compares the states once after a full read that came too early", async () => {
    server.set("idle1", fake("Idle 1", "Paused"));
    await client.invalidateQueries({ queryKey: ["deluge", ID, "torrents"] });
    expect(await poll()).toEqual(["all"]);
    // Requested before that read, applied after it. The counts stay the same.
    server.set("idle1", fake("Idle 1", "Seeding"));
    server.set("idle2", fake("Idle 2", "Paused"));
    await poll();
    expect(find("idle1")?.status).toBe("seeding");
    expect(find("idle2")?.status).toBe("paused");
  });

  it("reads everything again after five minutes", async () => {
    server.get("idle0")!.label = "tv";
    await poll();
    expect(find("idle0")?.label).toBe("");
    expect(await poll(300_000)).toEqual(["all"]);
    expect(find("idle0")?.label).toBe("tv");
  });

  it("reads everything after an invalidation and after a failed poll", async () => {
    await client.invalidateQueries({ queryKey: ["deluge", ID, "torrents"] });
    expect(await poll()).toEqual(["all"]);

    failNext = "active";
    await expect(poll()).rejects.toThrow("network down");
    expect(list()).toHaveLength(202);
    expect(await poll()).toEqual(["all"]);
  });

  it("reads everything after the session was cleared or the server was swapped", async () => {
    delugeClearSession(ID);
    expect(await poll()).toEqual(["all"]);

    server = new Map([...server].map(([hash, t]) => [`other-${hash}`, t]));
    server.set("other-extra", fake("Extra", "Seeding"));
    expect((await poll()).at(-1)).toBe("all");
    expect(list()).toHaveLength(203);
    expect(find("idle0")).toBeUndefined();
  });

  it("still reads everything after the phone's clock was set back", async () => {
    server.get("idle0")!.label = "tv";
    now -= 3_600_000;
    // As the interval does: fetchQuery would take data from the future for fresh.
    const query = client.getQueryCache().find({ queryKey: delugeTorrentsQuery(ID).queryKey })!;
    requests = [];
    await query.fetch();
    expect(requests).toEqual(["all"]);
    expect(find("idle0")?.label).toBe("tv");
  });

  it("reads a small or mostly busy library in full every time", async () => {
    for (const t of server.values()) t.upload_payload_rate = 5;
    await poll(300_001);
    expect(await poll()).toEqual(["all"]);

    // Idle, so only the size asks for a full read.
    server = new Map([...server].slice(0, 100));
    for (const t of server.values()) t.upload_payload_rate = 0;
    await poll();
    expect(await poll()).toEqual(["all"]);
  });
});
