import { act, type ReactElement } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useRadarrHistory } from "@/hooks/use-radarr";
import { useSonarrHistory } from "@/hooks/use-sonarr";
import type { RadarrHistory } from "@/lib/types";

// The real hooks and services over a fake server.

jest.mock("@/hooks/use-instance-target", () => ({
  useInstanceTarget: (_kind: string, instanceId: string) => ({ instanceId, enabled: true }),
}));
jest.mock("@/components/ui/toast", () => ({}));
jest.mock("@/lib/http-client", () => ({
  serviceRequest: async (
    service: string,
    _path: string,
    { params, instanceId }: { params: { pageSize: number }; instanceId: string },
  ) => mockServer(`${service}/${instanceId}`, params.pageSize),
}));

// A devDependency without type declarations.
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { create } = require("react-test-renderer") as {
  create: (element: ReactElement) => {
    update: (element: ReactElement) => void;
    unmount: () => void;
  };
};

/** Entry ids per server, newest first, as the server sorts them. */
let servers: Record<string, number[]>;
let requests: string[];
let failing: ("check" | "page")[];

function mockServer(server: string, pageSize: number) {
  const kind = pageSize === 1 ? "check" : "page";
  requests.push(kind);
  if (failing.includes(kind)) throw new Error(`${kind} failed`);
  const ids = servers[server];
  return {
    page: 1,
    pageSize,
    totalRecords: ids.length,
    records: ids.slice(0, pageSize).map((id) => ({ id, eventType: "grabbed", movie: { id } })),
  };
}

const POLL = 30_000;
let client: QueryClient;
let root: ReturnType<typeof create>;
let shown: { data?: Pick<RadarrHistory, "records">; error: unknown };
let renders: number;

const HOOKS = { radarr: useRadarrHistory, sonarr: useSonarrHistory };
function Watcher({ service, instanceId }: { service: "radarr" | "sonarr"; instanceId: string }) {
  const { data, error } = HOOKS[service](instanceId);
  shown = { data, error };
  renders += 1;
  return null;
}
async function render(service: "radarr" | "sonarr" = "radarr", instanceId = "home") {
  const tree = (
    <QueryClientProvider client={client}>
      <Watcher service={service} instanceId={instanceId} />
    </QueryClientProvider>
  );
  await act(async () => {
    if (root) root.update(tree);
    else root = create(tree);
  });
  await pass(100);
}
const pass = (ms: number) => act(() => jest.advanceTimersByTimeAsync(ms));
/** The requests sent during `ms`. */
async function sent(ms = POLL) {
  requests = [];
  await pass(ms);
  return requests;
}
const ids = () => shown.data?.records.map((r) => r.id);

beforeEach(() => {
  jest.useFakeTimers();
  servers = { "radarr/home": [3, 2, 1], "sonarr/home": [3, 2, 1], "radarr/cabin": [3, 2, 1] };
  requests = [];
  failing = [];
  renders = 0;
  client = new QueryClient({
    defaultOptions: { queries: { staleTime: 5000, gcTime: 300_000, retry: false } },
  });
});
afterEach(async () => {
  act(() => root.unmount());
  root = undefined as never;
  client.clear();
  await jest.advanceTimersByTimeAsync(0);
  jest.useRealTimers();
});

describe.each(["radarr", "sonarr"] as const)("%s history", (service) => {
  it("only sends the small request while nothing changed", async () => {
    await render(service);
    expect(requests).toEqual(["page"]);
    const before = { data: shown.data, renders };
    expect(await sent(3 * POLL)).toEqual(["check", "check", "check"]);
    expect(shown.data).toBe(before.data);
    expect(renders).toBe(before.renders);
  });

  it("reads the page once, in the same poll, when an entry is new", async () => {
    await render(service);
    servers[`${service}/home`].unshift(4);
    expect(await sent()).toEqual(["check", "page"]);
    expect(ids()).toEqual([4, 3, 2, 1]);
    expect(await sent()).toEqual(["check"]);
  });
});

it("notices a new entry that replaces a deleted one, and a deletion", async () => {
  await render();
  servers["radarr/home"] = [4, 3, 2];
  expect(await sent()).toEqual(["check", "page"]);
  servers["radarr/home"] = [4, 2];
  expect(await sent()).toEqual(["check", "page"]);
  expect(ids()).toEqual([4, 2]);
});

it("accepts entries of the same moment in another order", async () => {
  await render();
  servers["radarr/home"] = [2, 3, 1];
  expect(await sent()).toEqual(["check"]);
});

it("works with an empty history", async () => {
  servers["radarr/home"] = [];
  await render();
  expect(await sent()).toEqual(["check"]);
  servers["radarr/home"] = [1];
  expect(await sent()).toEqual(["check", "page"]);
});

it("reads in full after a pull-to-refresh or a URL change", async () => {
  await render();
  requests = [];
  // The same call the config store makes when an instance's URL is edited. The
  // new server may well have the same newest id and total.
  await act(async () => void client.invalidateQueries({ queryKey: ["radarr", "home"] }));
  await pass(100);
  expect(requests).toEqual(["page"]);
  expect(await sent()).toEqual(["check"]);
});

it("reads in full for another instance and once the cached page is gone", async () => {
  await render();
  requests = [];
  await render("radarr", "cabin");
  expect(requests).toEqual(["page"]);

  // "home" is garbage collected meanwhile.
  await pass(6 * 60_000);
  requests = [];
  await render("radarr", "home");
  expect(requests).toEqual(["page"]);
});

it("falls back to the full read when the check fails", async () => {
  await render();
  failing = ["check"];
  servers["radarr/home"].unshift(4);
  expect(await sent()).toEqual(["check", "page"]);
  expect(ids()).toEqual([4, 3, 2, 1]);
  expect(shown.error).toBeNull();
});

it("shows the full read's error, keeps the page and reads in full again", async () => {
  await render();
  failing = ["check", "page"];
  await pass(POLL);
  expect(shown.error).toEqual(new Error("page failed"));
  expect(ids()).toEqual([3, 2, 1]);
  failing = [];
  expect(await sent()).toEqual(["page"]);
  expect(shown.error).toBeNull();
});
