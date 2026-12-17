import { act, type ReactElement } from "react";
import { focusManager, useQuery } from "@tanstack/react-query";
import { queryClient } from "@/lib/query-client";
import { fetchAgenda } from "@/widgets/fetch-agenda";
import { useWidgetRefresh } from "./use-widget-refresh";

jest.mock("@/store/config-store", () => ({
  useConfigStore: (select: (s: { hydrated: boolean }) => unknown) => select({ hydrated: true }),
}));
jest.mock("@/widgets/fetch-agenda", () => ({ fetchAgenda: jest.fn(async () => ({})) }));
jest.mock("@/widgets/ios-widget", () => ({ publishIosWidgetSnapshot: jest.fn() }));
jest.mock("@/widgets/calendar-widget", () => ({ CalendarWidget: () => null }));
jest.mock("@/widgets/widget-task-handler", () => ({ resolveScheme: () => "dark" }));
jest.mock("@/widgets/widget-sources", () => ({ subscribeToWidgetSources: () => () => {} }));
jest.mock("react-native-android-widget", () => ({ requestWidgetUpdate: jest.fn(async () => {}) }));

// A devDependency without type declarations.
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { create } = require("react-test-renderer") as {
  create: (element: ReactElement) => { unmount: () => void };
};

const pushes = fetchAgenda as jest.Mock;
const CALENDAR = ["radarr", "r1", "calendar"];

function Refresh({ calendar, poll }: { calendar: boolean; poll: number | false }) {
  useWidgetRefresh();
  useQuery(
    {
      queryKey: calendar ? CALENDAR : ["radarr", "r1", "queue"],
      queryFn: async () => [],
      refetchInterval: poll,
    },
    queryClient,
  );
  return null;
}

describe("the home screen widget", () => {
  let root: { unmount: () => void };
  const pass = (ms: number) => act(() => jest.advanceTimersByTimeAsync(ms));

  async function start(calendar: boolean, poll: number | false) {
    await act(async () => {
      root = create(<Refresh calendar={calendar} poll={poll} />);
    });
    // Past the first two pushes: on mount, and when the data turns stale (5 s),
    // which iOS holds back until a minute after the first.
    await pass(70_000);
    pushes.mockClear();
  }

  beforeEach(() => jest.useFakeTimers());
  afterEach(() => {
    act(() => root.unmount());
    focusManager.setFocused(undefined);
    queryClient.clear();
    jest.useRealTimers();
  });

  it("keeps getting updates while the calendar is on a hidden, unpolled screen", async () => {
    await start(true, false);
    await pass(600_000);
    expect(pushes).toHaveBeenCalledTimes(5);
  });

  it("gets no extra updates while the calendar polls", async () => {
    await start(true, 60_000);
    await pass(600_000);
    expect(pushes).toHaveBeenCalledTimes(10);
  });

  it("gets none without a calendar, or with the app in the background", async () => {
    await start(false, false);
    await pass(600_000);
    expect(pushes).not.toHaveBeenCalled();
    act(() => root.unmount());

    await start(true, false);
    focusManager.setFocused(false);
    await pass(600_000);
    expect(pushes).not.toHaveBeenCalled();
  });
});
