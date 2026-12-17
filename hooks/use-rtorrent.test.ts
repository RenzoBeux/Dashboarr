// Drives the shared torrent-list query against a fake rtorrent that answers real
// XML, to pin down when a poll is the small request and when it is the full list.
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
jest.mock("@/lib/http-client", () => ({ serviceRequest: jest.fn() }));

import { QueryClient } from "@tanstack/react-query";
import { rtorrentTorrentsQuery } from "@/hooks/use-rtorrent";
import { serviceRequest } from "@/lib/http-client";
import { useConfigStore } from "@/store/config-store";

interface FakeTorrent {
  hash: string;
  active?: boolean;
  complete?: boolean;
  downRate?: number;
  label?: string;
  // Server-side "started/stopped/added in the last 45 s".
  recent?: boolean;
}

const xmlArray = (values: string[]) =>
  `<value><array><data>${values.join("")}</data></array></value>`;
const i8 = (n: number) => `<value><i8>${n}</i8></value>`;
const s = (v: string) => `<value><string>${v}</string></value>`;
const response = (value: string) =>
  `<?xml version="1.0"?><methodResponse><params><param>${value}</param></params></methodResponse>`;

const row = ({ hash, active = true, complete = true, downRate = 0, label = "" }: FakeTorrent) =>
  xmlArray([
    s(hash), s(hash), i8(100), i8(complete ? 100 : 40), i8(complete ? 100 : 40),
    i8(complete ? 0 : 60), i8(downRate), i8(0), i8(active ? 1 : 0), i8(active ? 1 : 0),
    i8(complete ? 1 : 0), i8(0), i8(0), i8(0), s(""), s(label), s("/d"), s("/d/x"), i8(1),
  ]);

const FAULT =
  "<value><struct><member><name>faultCode</name><value><i4>-506</i4></value></member>" +
  "<member><name>faultString</name><value><string>not defined</string></value></member>" +
  "</struct></value>";

let torrents: FakeTorrent[];
let hasFiltered: boolean;
let offline: boolean;
let requests: ("full" | "small")[];
let client: QueryClient;
let now: number;

const options = { ...rtorrentTorrentsQuery("rt-1"), staleTime: 0, retry: false };

async function poll(ms = 5000) {
  now += ms;
  requests = [];
  const list = await client.fetchQuery(options);
  return list.torrents;
}

beforeEach(() => {
  now = 1_000_000;
  jest.spyOn(Date, "now").mockImplementation(() => now);
  torrents = [
    { hash: "A1" },
    { hash: "B2", active: false },
    { hash: "C3", complete: false, downRate: 10 },
  ];
  hasFiltered = true;
  offline = false;
  requests = [];
  client = new QueryClient();
  (serviceRequest as jest.Mock).mockImplementation(async (_id, _path, { body }) => {
    if (offline) throw new Error("offline");
    if (body.includes("<methodName>d.multicall2</methodName>")) {
      requests.push("full");
      return response(xmlArray(torrents.map(row)));
    }
    requests.push("small");
    const changed = torrents.filter(
      (t) => t.recent || t.downRate || (t.active !== false && t.complete === false),
    );
    return response(
      xmlArray([
        xmlArray([i8(torrents.length)]),
        hasFiltered ? xmlArray([xmlArray(changed.map(row))]) : FAULT,
      ]),
    );
  });
});

afterEach(() => {
  client.clear();
  jest.restoreAllMocks();
});

it("reads everything once, then only what changed", async () => {
  expect(await poll()).toHaveLength(3);
  expect(requests).toEqual(["full"]);

  torrents[2].downRate = 20;
  torrents[1] = { hash: "B2", active: true, recent: true };
  torrents.push({ hash: "D4", complete: false, recent: true });
  const list = await poll();
  expect(requests).toEqual(["small"]);
  expect(list.map((t) => [t.hash, t.status, t.dlSpeed])).toEqual([
    ["A1", "seeding", 0],
    ["B2", "seeding", 0],
    ["C3", "downloading", 20],
    ["D4", "stalled", 0],
  ]);
});

it("notices a removed torrent in the same poll", async () => {
  await poll();
  torrents.shift();
  expect((await poll()).map((t) => t.hash)).toEqual(["B2", "C3"]);
  expect(requests).toEqual(["small", "full"]);
});

it("reads everything again at least every five minutes", async () => {
  await poll();
  torrents[0].label = "tv";
  const seen: string[] = [];
  for (let i = 0; i < 60; i++) {
    const list = await poll();
    seen.push(`${requests.join()}:${list[0].label}`);
  }
  expect(seen).toEqual([...Array(59).fill("small:"), "full:tv"]);
});

it("reads everything after an invalidation, a break or an error", async () => {
  await poll();
  await client.invalidateQueries({ queryKey: options.queryKey });
  await poll();
  expect(requests).toEqual(["full"]);

  await poll(60_000);
  expect(requests).toEqual(["full"]);

  offline = true;
  await expect(poll()).rejects.toThrow("offline");
  offline = false;
  await poll();
  expect(requests).toEqual(["full"]);
  await poll();
  expect(requests).toEqual(["small"]);
});

it("doesn't build on a list from another URL, path or login", async () => {
  const set = (inst: object, secrets: object, url = "http://rt.test") =>
    useConfigStore.setState({
      getActiveUrl: () => url,
      getInstance: () => ({ id: "rt-1", ...inst }) as never,
      instanceSecrets: { "rt-1": secrets } as never,
    });
  set({}, {});
  await poll();
  await poll();
  expect(requests).toEqual(["small"]);
  set({ rpcPath: "/xmlrpc" }, {});
  await poll();
  expect(requests).toEqual(["full"]);
  set({ rpcPath: "/xmlrpc" }, { username: "other" });
  await poll();
  expect(requests).toEqual(["full"]);
  set({ rpcPath: "/xmlrpc" }, { username: "other" }, "http://rt2.test");
  await poll();
  expect(requests).toEqual(["full"]);
});

it("stays on full reads when the server doesn't know the small request", async () => {
  hasFiltered = false;
  await poll();
  expect(await poll()).toHaveLength(3);
  expect(requests).toEqual(["small", "full"]);
  await poll();
  expect(requests).toEqual(["full"]);
});
