import { act, useState, type ReactElement } from "react";
import { Modal } from "react-native";
import { Tabs, router } from "expo-router";
import { ExpoRoot } from "expo-router/build/ExpoRoot";
import { inMemoryContext } from "expo-router/build/testing-library/context-stubs";
import {
  QueryClient,
  QueryClientProvider,
  useInfiniteQuery,
  useQueries,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { ScreenQueries } from "@/components/navigation/screen-queries";
import { AppStack } from "@/components/navigation/app-stack";
import { SHARED_TAB_LAYOUT, listAppRouteFiles } from "@/lib/testing/app-route-files";

// The real router, the app's real shared tab layout and the real QueryClient,
// over a small route tree: a dashboard tab with a detail screen, a settings tab.

jest.mock("@/hooks/use-stack-screen-options", () => ({
  useStackScreenOptions: () => ({ headerShown: false }),
}));

// A devDependency without type declarations.
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { create } = require("react-test-renderer") as {
  create: (element: ReactElement) => { unmount: () => void };
};

const tabLayoutFile = listAppRouteFiles().find((f) => SHARED_TAB_LAYOUT.test(f))!;
// eslint-disable-next-line @typescript-eslint/no-require-imports
const TabStackLayout = require(`../../app/${tabLayoutFile}`).default;

const ROOTS: ReadonlySet<string> = new Set(["(tabs)"]);

/** A server that counts its requests. */
let latency = 0;
const requests: Record<string, number> = {};
const fetchFrom = (name: string) => () => {
  requests[name] = (requests[name] ?? 0) + 1;
  const answer = `${name} #${requests[name]}`;
  return new Promise<string>((resolve) => setTimeout(() => resolve(answer), latency));
};

// Every value a screen showed, "loading" while it has none.
const shown: Record<string, string[]> = {};
function show(name: string, data: string | undefined) {
  const list = (shown[name] ??= []);
  const value = data ?? "loading";
  if (list[list.length - 1] !== value) list.push(value);
}
const last = (name: string) => shown[name][shown[name].length - 1];

let openModal: (open: boolean) => void;
let showPage: (visible: boolean) => void;
let screenClient: QueryClient;

function Dashboard() {
  const [open, setOpen] = useState(false);
  openModal = setOpen;
  const [pageVisible, setPageVisible] = useState(true);
  showPage = setPageVisible;
  screenClient = useQueryClient();
  const speed = useQuery({
    queryKey: ["speed"],
    queryFn: fetchFrom("speed"),
    refetchInterval: 2000,
  });
  show("dashboard", speed.data);
  const [queue] = useQueries({
    queries: [{ queryKey: ["queue"], queryFn: fetchFrom("queue"), refetchInterval: 30_000 }],
  });
  show("queue", queue.data);
  useInfiniteQuery({
    queryKey: ["log"],
    queryFn: fetchFrom("log"),
    initialPageParam: 0,
    getNextPageParam: () => null,
    refetchInterval: () => 5000,
  });
  useQuery({ queryKey: ["health"], queryFn: fetchFrom("health"), refetchInterval: 2000 });
  useQuery({ queryKey: ["shared"], queryFn: fetchFrom("shared"), refetchInterval: 2000 });
  // Like a lookup in Radarr's library: no interval, and stale after the default 5 s.
  useQuery({ queryKey: ["library"], queryFn: fetchFrom("library") });
  // Like the calendar: stale long before its next poll.
  useQuery({ queryKey: ["slow"], queryFn: fetchFrom("slow"), refetchInterval: 60_000 });
  return (
    <>
      <Modal visible={open}>
        <Sheet />
      </Modal>
      <ScreenQueries visible={pageVisible}>
        <Page />
      </ScreenQueries>
    </>
  );
}

// Like one page of the Library pager.
function Page() {
  useQuery({ queryKey: ["page"], queryFn: fetchFrom("page"), refetchInterval: 2000 });
  return null;
}

function Sheet() {
  useQuery({ queryKey: ["sheet"], queryFn: fetchFrom("sheet"), refetchInterval: 2000 });
  return null;
}

function Detail() {
  useQuery({ queryKey: ["detail"], queryFn: fetchFrom("detail"), refetchInterval: 2000 });
  useQuery({ queryKey: ["shared"], queryFn: fetchFrom("shared"), refetchInterval: 5000 });
  return null;
}

function RootWatcher() {
  useQuery({ queryKey: ["health"], queryFn: fetchFrom("health"), refetchInterval: 10_000 });
  return null;
}

// Stands for a badge in the tab bar, which lives in the tabs layout.
function TabsLayout() {
  useQuery({ queryKey: ["badge"], queryFn: fetchFrom("badge"), refetchInterval: 2000 });
  return (
    <Tabs screenOptions={{ headerShown: false }}>
      <Tabs.Screen name="(dashboard)" />
      <Tabs.Screen name="(settings)" />
    </Tabs>
  );
}

let client: QueryClient;
function RootLayout() {
  return (
    <QueryClientProvider client={client}>
      <RootWatcher />
      <AppStack popToRootNames={ROOTS} screenOptions={{ headerShown: false }} />
    </QueryClientProvider>
  );
}

const routes = inMemoryContext({
  _layout: RootLayout,
  "(tabs)/_layout": TabsLayout,
  "(tabs)/(dashboard,settings)/_layout": {
    default: TabStackLayout,
    unstable_settings: {
      dashboard: { anchor: "dashboard" },
      settings: { anchor: "settings" },
    },
  },
  "(tabs)/(dashboard)/dashboard": Dashboard,
  "(tabs)/(dashboard)/detail": Detail,
  "(tabs)/(settings)/settings": () => null,
  editor: () => null,
});

const pass = (ms: number) => act(() => jest.advanceTimersByTimeAsync(ms));
const go = (action: () => void) =>
  act(async () => {
    action();
    await jest.advanceTimersByTimeAsync(0);
  });

/** Requests per query during `ms`. */
async function count(ms: number) {
  const before = { ...requests };
  await pass(ms);
  return Object.fromEntries(
    Object.entries(requests)
      .map(([name, n]) => [name, n - (before[name] ?? 0)] as const)
      .filter(([, n]) => n > 0),
  );
}

describe("a hidden screen's polling", () => {
  let root: { unmount: () => void };

  async function start(location = "/dashboard") {
    for (const record of [requests, shown]) for (const key in record) delete record[key];
    client = new QueryClient({ defaultOptions: { queries: { staleTime: 5000, gcTime: 300_000 } } });
    await act(async () => {
      root = create(<ExpoRoot context={routes} location={location} />);
      await jest.advanceTimersByTimeAsync(0);
    });
    await pass(500);
  }

  beforeAll(() => {
    process.env.EXPO_ROUTER_IMPORT_MODE = "sync";
  });
  beforeEach(() => {
    jest.useFakeTimers();
    latency = 0;
  });
  afterEach(() => {
    act(() => root.unmount());
    client.clear();
    jest.useRealTimers();
  });

  const HIDERS: [string, () => void, () => void][] = [
    ["a screen pushed on top", () => router.push("/detail"), () => router.back()],
    ["another tab", () => router.navigate("/settings"), () => router.navigate("/dashboard")],
    ["a root screen over the tabs", () => router.push("/editor"), () => router.back()],
  ];

  // A 2 s poll in 60 s.
  const FULL_SPEED = 30;

  it("runs at full speed while the screen is visible", async () => {
    await start();
    const visible = await count(60_000);
    expect(visible).toMatchObject({ speed: FULL_SPEED, shared: FULL_SPEED, queue: 2, log: 12 });
  });

  it.each(HIDERS)("stops behind %s and catches up once on return", async (_name, hide, back) => {
    await start();
    await go(hide);
    await pass(500);
    const hidden = await count(60_000);
    for (const name of ["speed", "queue", "log", "slow"]) expect(hidden).not.toHaveProperty(name);

    latency = 100;
    const oldData = last("dashboard");
    shown.dashboard = [oldData];
    const before = { ...requests };
    await go(back);
    for (const name of ["speed", "queue", "log", "slow"]) {
      expect(requests[name] - before[name]).toBe(1);
    }
    await pass(500);
    // The old data stayed until the new data was in.
    expect(shown.dashboard).toEqual([oldData, `speed #${requests.speed}`]);
    latency = 0;
    await pass(5000);
    expect((await count(60_000)).speed).toBe(FULL_SPEED);
  });

  it("doesn't reload a query without an interval on return, however stale", async () => {
    await start();
    await go(() => router.navigate("/settings"));
    await pass(120_000);
    await go(() => router.navigate("/dashboard"));
    await pass(1000);
    expect(requests.library).toBe(1);
  });

  it("catches up only once the interval has passed, not when the data is stale", async () => {
    await start();
    await go(() => router.navigate("/settings"));
    await pass(50_000);
    await go(() => router.navigate("/dashboard"));
    await pass(1000);
    // 50 s old: stale after 5 s, but not due until 60 s.
    expect(requests.slow).toBe(1);

    await go(() => router.navigate("/settings"));
    await pass(10_000);
    await go(() => router.navigate("/dashboard"));
    await pass(1000);
    expect(requests.slow).toBe(2);
  });

  it("leaves a root watcher on the same key and the tab bar alone", async () => {
    await start();
    await go(() => router.navigate("/settings"));
    await pass(500);
    // The watcher's own 10 s, not the dashboard's 2 s.
    expect(await count(60_000)).toEqual({ health: 6, badge: FULL_SPEED });
  });

  it("polls a shared query at the visible screen's interval", async () => {
    await start();
    await go(() => router.push("/detail"));
    await pass(500);
    expect(await count(60_000)).toMatchObject({ shared: 12, detail: FULL_SPEED });
  });

  it("keeps the data of a screen hidden for longer than gcTime", async () => {
    await start();
    await go(() => router.navigate("/settings"));
    await pass(400_000);
    shown.dashboard = [];
    shown.queue = [];
    await go(() => router.navigate("/dashboard"));
    await pass(500);
    expect(shown.dashboard).toContain(`speed #${requests.speed}`);
    expect([...shown.dashboard, ...shown.queue]).not.toContain("loading");
  });

  it("goes on behind a modal, and in it", async () => {
    await start();
    await go(() => openModal(true));
    await pass(500);
    expect(await count(60_000)).toMatchObject({ speed: FULL_SPEED, sheet: FULL_SPEED });
  });

  it("stops a page out of view on a visible screen, and both behind another tab", async () => {
    await start();
    expect((await count(60_000)).page).toBe(FULL_SPEED);
    await go(() => showPage(false));
    await pass(500);
    const paged = await count(60_000);
    expect(paged).not.toHaveProperty("page");
    expect(paged.speed).toBe(FULL_SPEED);

    const before = requests.page;
    await go(() => showPage(true));
    expect(requests.page - before).toBe(1);
    await go(() => router.navigate("/settings"));
    await pass(500);
    expect(await count(60_000)).not.toHaveProperty("page");
  });

  it("still refetches a hidden screen when its data is invalidated", async () => {
    await start();
    await go(() => router.push("/detail"));
    await pass(500);
    const before = { ...requests };
    // Through either client: they share one cache.
    await go(() => void screenClient.invalidateQueries({ queryKey: ["library"] }));
    expect(requests.library - before.library).toBe(1);
    await go(() => void client.invalidateQueries({ queryKey: ["speed"] }));
    expect(requests.speed - before.speed).toBe(1);
    await pass(100);
    expect(last("dashboard")).toBe(`speed #${requests.speed}`);
    expect(await count(10_000)).not.toHaveProperty("speed");
  });

  it("loads but doesn't poll a screen that starts out covered", async () => {
    await start("/detail");
    expect(requests.speed).toBe(1);
    expect(await count(60_000)).not.toHaveProperty("speed");
    await go(() => router.back());
    await pass(500);
    expect((await count(60_000)).speed).toBe(FULL_SPEED);
  });
});
